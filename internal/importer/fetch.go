// Package importer reads public supplier pages into independent catalog snapshots.
package importer

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"time"
)

// fetchHTML bounds the size and duration of each read and stays on the source host.
func fetchHTML(ctx context.Context, address string) ([]byte, error) {
	const maxBytes = 2 << 20
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "GoulashTest/1.0 (supplier catalog importer)")
	req.Header.Set("Accept", "text/html")
	client := &http.Client{
		Timeout: 20 * time.Second,
		CheckRedirect: func(next *http.Request, via []*http.Request) error {
			if next.URL.Scheme != "https" || next.URL.Host != req.URL.Host || len(via) > 3 {
				return fmt.Errorf("unexpected redirect from %s", req.URL.Host)
			}
			return nil
		},
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s returned HTTP %d", address, resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if len(body) > maxBytes {
		return nil, fmt.Errorf("%s exceeds %d bytes", address, maxBytes)
	}
	return body, nil
}
