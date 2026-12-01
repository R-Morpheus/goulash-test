package catalog

import (
	"errors"
	"time"
)

var ErrCandidateConflict = errors.New("candidate has been updated")

type PurchaseInput struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Query       string `json:"query"`
	Destination string `json:"destination"`
	Quantity    int64  `json:"quantity"`
	Unit        string `json:"unit"`
	OfferID     string `json:"offerId"`
}

type Purchase struct {
	ID             string    `json:"id"`
	Name           string    `json:"name"`
	Query          string    `json:"query"`
	Destination    string    `json:"destination"`
	Quantity       int64     `json:"quantity"`
	Unit           string    `json:"unit"`
	CreatedAt      time.Time `json:"createdAt"`
	UpdatedAt      time.Time `json:"updatedAt"`
	DispatchStatus string    `json:"dispatchStatus,omitempty"`
	CandidateCount int64     `json:"candidateCount"`
}

type PurchaseDetail struct {
	Purchase
	Candidates []Candidate `json:"candidates"`
}

type Candidate struct {
	Supplier    Supplier `json:"supplier"`
	Offer       Offer    `json:"offer"`
	Status      string   `json:"status"`
	Note        string   `json:"note"`
	Version     int64    `json:"version"`
	Quantity    int64    `json:"-"`
	Unit        string   `json:"-"`
	Destination string   `json:"-"`
}

type CandidatePatch struct {
	Status  *string `json:"status"`
	Note    *string `json:"note"`
	Version int64   `json:"version"`
}
