#!/bin/sh
set -eu

# Use a separate Compose project and ephemeral loopback ports for each run.
# mktemp reserves a name across independent runs; POSIX utilities suffice on the host.
run_dir=$(mktemp -d "${TMPDIR:-/tmp}/goulash-qa-XXXXXXXX")
project=$(basename "$run_dir" | tr '[:upper:]' '[:lower:]')
overlay=compose.test.yaml
export GOULASH_PORT=0 POSTGRES_PASSWORD=goulash-ci RABBITMQ_PASSWORD=goulash-ci GOULASH_SECURE_COOKIES=false
compose() {
  docker compose -p "$project" -f compose.yaml -f "$overlay" "$@"
}
cleanup() {
  compose down --volumes --rmi local
  rmdir "$run_dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

case "${1:-all}" in
  docker)
    overlay=compose.runners.yaml
    compose build api worker go-test web-test
    compose up -d --wait db rabbitmq api worker
    compose run --rm --no-deps go-test
    compose run --rm --no-deps web-test
    exit 0 ;;
  all) compose up -d --build --wait ;;
  race) compose up -d --wait db rabbitmq ;;
  *) echo 'Usage: test-integration.sh [all|docker|race]' >&2; exit 2 ;;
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
