.PHONY: check lint lint-go lint-web test-web test-go test-integration test-race fuzz

check: lint test-web fuzz test-integration

lint: lint-go lint-web

lint-go:
	@files="$$(gofmt -l cmd internal)" && if [ -n "$$files" ]; then echo "Run gofmt on:"; echo "$$files"; exit 1; fi
	golangci-lint run --build-tags=e2e ./cmd/... ./internal/...

lint-web:
	npm --prefix web run lint
	npm --prefix web run typecheck

test-web:
	npm --prefix web run test:coverage

test-go:
	@test -n "$$TEST_DATABASE_URL" || { echo 'Set TEST_DATABASE_URL or use make test-integration for a temporary database.'; exit 1; }
	go test -race -count=1 -coverprofile=coverage.out ./cmd/... ./internal/...
	@go tool cover -func=coverage.out | tail -1

FUZZTIME ?= 3s
fuzz:
	go test ./internal/pricing -run '^$$' -fuzz '^FuzzQuoteTiers$$' -fuzztime=$(FUZZTIME) -parallel=2
	go test ./internal/importer -run '^$$' -fuzz '^FuzzRublePriceRoundTrip$$' -fuzztime=$(FUZZTIME) -parallel=2

test-integration:
	sh scripts/test-integration.sh

RACE_COUNT ?= 5
test-race:
	RACE_COUNT=$(RACE_COUNT) sh scripts/test-integration.sh race
