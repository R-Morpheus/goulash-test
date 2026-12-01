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

case "${1:-all}" in
  all) compose up -d --build --wait ;;
  race) compose up -d --wait db rabbitmq ;;
  *) echo 'Usage: test-integration.sh [all|race]' >&2; exit 2 ;;
esac
pg_address=$(compose port db 5432)
broker_address=$(compose port rabbitmq 5672)
export TEST_AMQP_URL="amqp://goulash:$RABBITMQ_PASSWORD@$broker_address/"
export TEST_DATABASE_URL="postgres://goulash:$POSTGRES_PASSWORD@$pg_address/goulash?sslmode=disable"
if [ "${1:-all}" = race ]; then
  go test -v -race -shuffle=on -cpu=1,4 -count="${RACE_COUNT:-5}" \
    -run '^(TestConcurrent|TestInvalidSnapshotPreservesPreviousCatalog|TestDispatchFailedCommitDoesNotReportSuccess|TestDispatchWorkerResumesInterruptedJob)' \
    ./internal/catalog ./internal/httpapi ./internal/jobs
  exit 0
fi
make test-go
E2E_DATABASE_URL="$TEST_DATABASE_URL" go test -tags=e2e -count=1 -run '^TestSeedBrowserCatalog$' ./internal/importer
api_address=$(compose port api 8080)
GOULASH_BASE_URL="http://$api_address" npm --prefix web run test:e2e -- --workers=3
