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

//go:embed migrations/002_offer_terms.sql
var offerTermsSchema string

//go:embed migrations/003_purchases.sql
var purchaseSchema string

//go:embed migrations/004_candidate_revision.sql
var candidateRevisionSchema string

//go:embed migrations/005_demo_catalog.sql
var demoCatalogSchema string

//go:embed migrations/006_buyer_accounts.sql
var buyerSchema string

//go:embed migrations/007_browser_purchases.sql
var browserPurchaseSchema string

//go:embed migrations/008_dispatch_jobs.sql
var dispatchJobsSchema string

//go:embed migrations/009_large_demo_catalog.sql
var largeDemoCatalogSchema string

//go:embed migrations/010_repeat_purchases.sql
var repeatPurchaseSchema string

//go:embed migrations/011_demo_documents.sql
var demoDocuments string

//go:embed migrations/012_demo_order_counts.sql
var demoOrderCounts string

func (s Store) Migrate(ctx context.Context) error {
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		// The importer and HTTP server can start at the same time.
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(743105136)"); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "CREATE TABLE IF NOT EXISTS catalog_migrations (version integer PRIMARY KEY)"); err != nil {
			return err
		}
		for _, migration := range []struct {
			version int
			sql     string
		}{{1, initialSchema}, {2, offerTermsSchema}, {3, purchaseSchema}, {4, candidateRevisionSchema}, {5, demoCatalogSchema}, {6, buyerSchema}, {7, browserPurchaseSchema}, {8, dispatchJobsSchema}, {9, largeDemoCatalogSchema}, {10, repeatPurchaseSchema}, {11, demoDocuments}, {12, demoOrderCounts}} {
			var applied bool
			if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM catalog_migrations WHERE version = $1)", migration.version).Scan(&applied); err != nil {
				return err
			}
			if applied {
				continue
			}
			if _, err := tx.Exec(ctx, migration.sql); err != nil {
				return fmt.Errorf("apply catalog migration %d: %w", migration.version, err)
			}
			if _, err := tx.Exec(ctx, "INSERT INTO catalog_migrations(version) VALUES ($1)", migration.version); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s Store) Import(ctx context.Context, data ImportData) error {
	supplier := data.Supplier
	if supplier.ID == "" || supplier.Name == "" || supplier.SourceURL == "" || supplier.CheckedAt.IsZero() {
		return errors.New("supplier identity, source and check time are required")
	}
	if profile := supplier.Profile; profile != nil && profile.OrderCount != nil && *profile.OrderCount < 0 {
		return errors.New("supplier order count cannot be negative")
	}
	if len(data.Offers) == 0 {
		return errors.New("refusing to replace catalog with an empty import")
	}
	if supplier.DeliveryScope == "" {
		supplier.DeliveryScope = "unknown"
	}
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		result, err := tx.Exec(ctx, `
			INSERT INTO suppliers(id, name, website, contact_email, delivery_scope, source_url, checked_at, profile)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
			ON CONFLICT (id) DO UPDATE SET name = excluded.name, website = excluded.website,
				contact_email = excluded.contact_email, delivery_scope = excluded.delivery_scope,
				source_url = excluded.source_url, checked_at = excluded.checked_at,
				profile = coalesce(excluded.profile, suppliers.profile)
			WHERE suppliers.checked_at <= excluded.checked_at`,
			supplier.ID, supplier.Name, supplier.Website, supplier.ContactEmail,
			supplier.DeliveryScope, supplier.SourceURL, supplier.CheckedAt, supplier.Profile)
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
		INSERT INTO offers(id,supplier_id,name,search_name,category,search_category,unit,source_url,prices,checked_at,price_list_date,
			pack_quantity,order_note,quote_restriction,quote_on_request_from,terms_urls)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULLIF($11, '')::date,$12,$13,$14,$15,coalesce($16::text[], '{}'))
		ON CONFLICT (id) DO UPDATE SET name = excluded.name, search_name = excluded.search_name,
			category = excluded.category, search_category = excluded.search_category, unit = excluded.unit,
			source_url = excluded.source_url, prices = excluded.prices, checked_at = excluded.checked_at,
			price_list_date = excluded.price_list_date, pack_quantity = excluded.pack_quantity,
			order_note = excluded.order_note, quote_restriction = excluded.quote_restriction,
			quote_on_request_from = excluded.quote_on_request_from, terms_urls = excluded.terms_urls
		WHERE offers.supplier_id = excluded.supplier_id`,
		o.ID, o.SupplierID, o.Name, SearchText(o.Name), o.Category, SearchText(o.Category), o.Unit, o.SourceURL,
		prices, o.CheckedAt, o.PriceListDate, o.PackQuantity, o.OrderNote, o.QuoteRestriction, o.QuoteOnRequestFrom, o.TermsURLs)
	if err != nil {
		return err
	}
	if result.RowsAffected() != 1 {
		return errors.New("offer ID belongs to another supplier")
	}
	return nil
}

const offerColumns = `o.id, o.supplier_id, o.name, o.category, o.unit, o.source_url,
	coalesce(to_char(o.price_list_date, 'YYYY-MM-DD'), ''), o.prices, o.checked_at,
	o.pack_quantity, o.order_note, o.quote_restriction, o.quote_on_request_from, o.terms_urls`

func (offer *Offer) scanFields() []any {
	return []any{&offer.ID, &offer.SupplierID, &offer.Name, &offer.Category, &offer.Unit, &offer.SourceURL,
		&offer.PriceListDate, &offer.Prices, &offer.CheckedAt, &offer.PackQuantity, &offer.OrderNote,
		&offer.QuoteRestriction, &offer.QuoteOnRequestFrom, &offer.TermsURLs}
}

func scanOffer(row pgx.CollectableRow) (Offer, error) {
	var offer Offer
	err := row.Scan(offer.scanFields()...)
	return offer, err
}

func (s Store) GetOffer(ctx context.Context, id string) (Offer, error) {
	rows, err := s.Pool.Query(ctx, "SELECT "+offerColumns+" FROM offers o WHERE o.id = $1", id)
	if err != nil {
		return Offer{}, err
	}
	return pgx.CollectOneRow(rows, scanOffer)
}

const supplierColumns = `s.id, s.name, s.website, s.contact_email, s.delivery_scope, s.source_url, s.checked_at, s.profile`

func (supplier *Supplier) scanFields() []any {
	return []any{&supplier.ID, &supplier.Name, &supplier.Website, &supplier.ContactEmail,
		&supplier.DeliveryScope, &supplier.SourceURL, &supplier.CheckedAt, &supplier.Profile}
}

func (s Store) GetSupplier(ctx context.Context, id string) (Supplier, error) {
	var supplier Supplier
	err := s.Pool.QueryRow(ctx, "SELECT "+supplierColumns+" FROM suppliers s WHERE s.id = $1", id).
		Scan(supplier.scanFields()...)
	return supplier, err
}

func (s Store) Search(ctx context.Context, f Filter) ([]Offer, error) {
	matches, err := s.SearchWithSuppliers(ctx, f)
	if err != nil {
		return nil, err
	}
	offers := make([]Offer, len(matches))
	for i, match := range matches {
		offers[i] = match.Offer
	}
	return offers, nil
}

func (s Store) SearchWithSuppliers(ctx context.Context, f Filter) ([]SupplierOffer, error) {
	offers, _, err := s.SearchPage(ctx, f)
	return offers, err
}

// SearchPage reads one extra record to discover the next page without counting the entire catalog.
func (s Store) SearchPage(ctx context.Context, f Filter) ([]SupplierOffer, *int, error) {
	if f.Limit <= 0 || f.Limit > 100 {
		f.Limit = 100
	}
	offers, err := s.matchingOffers(ctx, f, f.Limit+1)
	if err != nil {
		return nil, nil, err
	}
	if len(offers) > f.Limit {
		next := f.Offset + f.Limit
		return offers[:f.Limit], &next, nil
	}
	return offers, nil, nil
}

// RecommendationCandidates reads the entire matching set in one database snapshot.
func (s Store) RecommendationCandidates(ctx context.Context, f Filter) ([]SupplierOffer, error) {
	if strings.TrimSpace(f.Query) == "" && strings.TrimSpace(f.Category) == "" {
		return []SupplierOffer{}, nil
	}
	return s.matchingOffers(ctx, f, 0)
}

func (s Store) matchingOffers(ctx context.Context, f Filter, pageSize int) ([]SupplierOffer, error) {
	if !SupportsDestination(f.Destination) {
		return []SupplierOffer{}, nil
	}
	query := SearchText(f.Query)
	category := SearchText(f.Category)
	if (strings.TrimSpace(f.Query) != "" && query == "") || (strings.TrimSpace(f.Category) != "" && category == "") {
		return []SupplierOffer{}, nil
	}
	statement := "SELECT " + offerColumns + ", " + supplierColumns + `
		FROM offers o JOIN suppliers s ON s.id = o.supplier_id
		WHERE (strpos(o.search_name, $1) > 0 OR strpos(o.search_category, $1) > 0)
		  AND ($2 = '' OR o.search_category = $2)
		  AND (NOT $3::boolean OR s.delivery_scope = 'RU')
		  AND ($4 = '' OR o.supplier_id = $4)
		  AND ($5 = '' OR o.unit = $5)`
	args := []any{query, category, strings.TrimSpace(f.Destination) != "", f.SupplierID, f.Unit}
	if pageSize > 0 {
		// Only fixed SQL expressions enter ORDER BY. Offer ID breaks the final tie across pages.
		const reviews = `NULLIF(s.profile->'reviews', 'null'::jsonb)`
		const reviewCount = `COALESCE(jsonb_array_length(` + reviews + `), 0) DESC, `
		statement += " ORDER BY "
		switch f.Sort {
		case "rating":
			statement += `(SELECT avg((review->>'rating')::integer) FROM jsonb_array_elements(` + reviews + `) review) DESC NULLS LAST, ` + reviewCount
		case "reviews":
			statement += reviewCount
		case "recent":
			statement += `o.price_list_date DESC NULLS LAST, `
		case "orders":
			statement += `(s.profile->>'orderCount')::bigint DESC NULLS LAST, `
		}
		statement += `o.search_name COLLATE "C", o.id LIMIT $6 OFFSET $7`
		args = append(args, pageSize, f.Offset)
	}
	rows, err := s.Pool.Query(ctx, statement, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (SupplierOffer, error) {
		var m SupplierOffer
		err := row.Scan(append(m.Offer.scanFields(), m.Supplier.scanFields()...)...)
		return m, err
	})
}
