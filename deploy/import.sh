#!/usr/bin/env bash
set -euo pipefail
release=$(readlink -f /opt/goulash/current)
[[ -f $release/compose.yaml ]] || exit 0
GOULASH_IMAGE="goulash-release:${release##*/}" docker compose -p goulash-prod --env-file /etc/goulash/service.env \
  -f "$release/compose.yaml" -f "$release/deploy/compose.production.yaml" exec -T api /goulash import
