package catalog

import (
	"cmp"
	"context"
	_ "embed"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Store struct {
	Pool *pgxpool.Pool
}

//go:embed migrations/001_catalog.sql
var initialSchema string

func (s Store) Migrate(ctx context.Context) error {
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		// The importer and HTTP server can start at the same time.
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(743105136)"); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "CREATE TABLE IF NOT EXISTS catalog_migrations (version integer PRIMARY KEY)"); err != nil {
			return err
		}
		var applied bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM catalog_migrations WHERE version = 1)").Scan(&applied); err != nil {
			return err
		}
		if applied {
			return nil
		}
		if _, err := tx.Exec(ctx, initialSchema); err != nil {
			return fmt.Errorf("apply catalog migration 1: %w", err)
		}
		_, err := tx.Exec(ctx, "INSERT INTO catalog_migrations(version) VALUES (1)")
		return err
	})
}

func (s Store) Import(ctx context.Context, data ImportData) error {
	supplier := data.Supplier
	if supplier.ID == "" || supplier.Name == "" || supplier.SourceURL == "" || supplier.CheckedAt.IsZero() {
		return errors.New("supplier identity, source and check time are required")
	}
	if len(data.Offers) == 0 {
		return errors.New("refusing to replace catalog with an empty import")
	}
	if supplier.DeliveryScope == "" {
		supplier.DeliveryScope = "unknown"
	}
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		result, err := tx.Exec(ctx, `
			INSERT INTO suppliers(id, name, website, contact_email, delivery_scope, source_url, checked_at)
			VALUES ($1,$2,$3,$4,$5,$6,$7)
			ON CONFLICT (id) DO UPDATE SET name = excluded.name, website = excluded.website,
				contact_email = excluded.contact_email, delivery_scope = excluded.delivery_scope,
				source_url = excluded.source_url, checked_at = excluded.checked_at
			WHERE suppliers.checked_at <= excluded.checked_at`,
			supplier.ID, supplier.Name, supplier.Website, supplier.ContactEmail,
			supplier.DeliveryScope, supplier.SourceURL, supplier.CheckedAt)
		if err != nil {
			return err
		}
		if result.RowsAffected() == 0 {
			return nil // A newer snapshot has already been installed for this supplier.
		}
		ids := make([]string, 0, len(data.Offers))
		seen := make(map[string]bool, len(data.Offers))
		for _, offer := range data.Offers {
			if seen[offer.ID] || offer.SupplierID != supplier.ID {
				return fmt.Errorf("duplicate offer ID or unexpected supplier for %q", offer.ID)
			}
			if err := upsertOffer(ctx, tx, offer); err != nil {
				return fmt.Errorf("import offer %q: %w", offer.ID, err)
			}
			seen[offer.ID] = true
			ids = append(ids, offer.ID)
		}
		_, err = tx.Exec(ctx, "DELETE FROM offers WHERE supplier_id = $1 AND NOT (id = ANY($2::text[]))", supplier.ID, ids)
		return err
	})
}

func upsertOffer(ctx context.Context, tx pgx.Tx, o Offer) error {
	if o.ID == "" || o.Name == "" || o.Category == "" || o.Unit == "" || o.SourceURL == "" || o.CheckedAt.IsZero() {
		return errors.New("offer identity, category, unit, source and check time are required")
	}
	prices := append([]Price{}, o.Prices...)
	slices.SortFunc(prices, func(a, b Price) int {
		return cmp.Compare(a.MinQuantity, b.MinQuantity)
	})
	for i, price := range prices {
		if price.MinQuantity < 0 || math.IsNaN(price.MinQuantity) || math.IsInf(price.MinQuantity, 0) || price.UnitPriceKopecks <= 0 {
			return errors.New("invalid price tier")
		}
		if i > 0 && prices[i-1].MinQuantity == price.MinQuantity {
			return errors.New("duplicate quantity threshold")
		}
	}
	result, err := tx.Exec(ctx, `
		INSERT INTO offers(id,supplier_id,name,search_name,category,search_category,unit,source_url,prices,checked_at,price_list_date)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULLIF($11, '')::date)
		ON CONFLICT (id) DO UPDATE SET name = excluded.name, search_name = excluded.search_name,
			category = excluded.category, search_category = excluded.search_category, unit = excluded.unit,
			source_url = excluded.source_url, prices = excluded.prices, checked_at = excluded.checked_at,
			price_list_date = excluded.price_list_date
		WHERE offers.supplier_id = excluded.supplier_id`,
		o.ID, o.SupplierID, o.Name, searchText(o.Name), o.Category, searchText(o.Category), o.Unit, o.SourceURL,
		prices, o.CheckedAt, o.PriceListDate)
	if err != nil {
		return err
	}
	if result.RowsAffected() != 1 {
		return errors.New("offer ID belongs to another supplier")
	}
	return nil
}

const offerColumns = `o.id, o.supplier_id, o.name, o.category, o.unit, o.source_url,
	coalesce(to_char(o.price_list_date, 'YYYY-MM-DD'), ''), o.prices, o.checked_at`

func scanOffer(row pgx.CollectableRow) (Offer, error) {
	var offer Offer
	err := row.Scan(&offer.ID, &offer.SupplierID, &offer.Name, &offer.Category, &offer.Unit, &offer.SourceURL,
		&offer.PriceListDate, &offer.Prices, &offer.CheckedAt)
	return offer, err
}

func (s Store) GetOffer(ctx context.Context, id string) (Offer, error) {
	rows, err := s.Pool.Query(ctx, "SELECT "+offerColumns+" FROM offers o WHERE o.id = $1", id)
	if err != nil {
		return Offer{}, err
	}
	return pgx.CollectOneRow(rows, scanOffer)
}

func (s Store) GetSupplier(ctx context.Context, id string) (Supplier, error) {
	var supplier Supplier
	err := s.Pool.QueryRow(ctx, `
		SELECT id, name, website, contact_email, delivery_scope, source_url, checked_at
		FROM suppliers WHERE id = $1`, id).Scan(&supplier.ID, &supplier.Name, &supplier.Website,
		&supplier.ContactEmail, &supplier.DeliveryScope, &supplier.SourceURL, &supplier.CheckedAt)
	return supplier, err
}

func (s Store) Search(ctx context.Context, f Filter) ([]Offer, error) {
	if !SupportsDestination(f.Destination) {
		return []Offer{}, nil
	}
	if f.Limit <= 0 || f.Limit > 100 {
		f.Limit = 100
	}
	query := searchText(f.Query)
	category := searchText(f.Category)
	if (strings.TrimSpace(f.Query) != "" && query == "") || (strings.TrimSpace(f.Category) != "" && category == "") {
		return []Offer{}, nil
	}
	rows, err := s.Pool.Query(ctx, `SELECT `+offerColumns+`
		FROM offers o JOIN suppliers s ON s.id = o.supplier_id
		WHERE (strpos(o.search_name, $1) > 0 OR strpos(o.search_category, $1) > 0)
		  AND ($2 = '' OR o.search_category = $2)
		  AND (NOT $3::boolean OR s.delivery_scope = 'RU')
		ORDER BY o.search_name COLLATE "C", o.id
		LIMIT $4`, query, category, strings.TrimSpace(f.Destination) != "", f.Limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, scanOffer)
}
