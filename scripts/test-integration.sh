#!/bin/sh
set -eu

# Use a separate Compose project and ephemeral loopback ports for each run.
project="goulash-qa-$(node -p 'require("node:crypto").randomUUID()')"
export GOULASH_PORT=0 POSTGRES_PASSWORD=goulash-ci RABBITMQ_PASSWORD=goulash-ci GOULASH_SECURE_COOKIES=false
compose() {
  docker compose -p "$project" -f compose.yaml -f compose.test.yaml "$@"
}
cleanup() {
  compose down --volumes --rmi local
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

compose up -d --build --wait
pg_address=$(compose port db 5432)
api_address=$(compose port api 8080)
broker_address=$(compose port rabbitmq 5672)
export TEST_AMQP_URL="amqp://goulash:$RABBITMQ_PASSWORD@$broker_address/"
export TEST_DATABASE_URL="postgres://goulash:$POSTGRES_PASSWORD@$pg_address/goulash?sslmode=disable"
make test-go
E2E_DATABASE_URL="$TEST_DATABASE_URL" go test -tags=e2e -count=1 -run '^TestSeedBrowserCatalog$' ./internal/importer
GOULASH_BASE_URL="http://$api_address" npm --prefix web run test:e2e -- --workers=3
