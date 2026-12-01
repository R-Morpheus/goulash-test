#!/usr/bin/env bash
set -euo pipefail
root=/opt/goulash
settings=/etc/goulash/service.env
repo=https://github.com/R-Morpheus/goulash-test.git
assets=https://github.com/R-Morpheus/goulash-test/releases/download
exec 9>/run/lock/goulash-deploy.lock
flock -n 9 || exit 0
cd "$root"
sha=$(git ls-remote --exit-code "$repo" refs/heads/main | cut -f1)
[[ $sha =~ ^[0-9a-f]{40}$ ]]
previous=$(readlink -f current || true)
next="$root/releases/$sha"
if [[ $previous == "$next" && -d $next ]]; then exit 0; fi
case "$(uname -m)" in x86_64) arch=amd64;; aarch64|arm64) arch=arm64;; *) echo 'Unsupported CPU architecture' >&2; exit 1;; esac
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
url="$assets/demo-$sha"
code=$(curl -sSL --retry 2 -o "$work/checksums" -w '%{http_code}' "$url/SHA256SUMS")
if [[ $code == 404 ]]; then echo "Waiting for CI release $sha"; exit 0; fi
[[ $code == 200 ]]
asset="goulash-linux-$arch.tar.gz"
curl -fsSL --retry 3 "$url/$asset" -o "$work/$asset"
awk -v asset="$asset" '$2 == asset {print}' "$work/checksums" > "$work/this-image.sha256"
(cd "$work" && sha256sum --strict -c this-image.sha256)
docker load -i "$work/$asset"
docker image inspect "goulash-release:$sha" --format '{{.Id}}' >/dev/null
if [[ ! -d $root/source/.git ]]; then git clone --no-checkout --depth=1 "$repo" "$root/source"; fi
git -C "$root/source" fetch --depth=1 origin "$sha"
if [[ ! -d $next ]]; then
  mkdir -p "$root/releases"; staging=$(mktemp -d "$root/releases/.next.XXXXXX")
  git -C "$root/source" archive "$sha" | tar -xf - -C "$staging"
  mv "$staging" "$next"
fi
start_release() {
  local release=$1
  local -a compose=(docker compose -p goulash-prod --env-file "$settings" -f "$release/compose.yaml" -f "$release/deploy/compose.production.yaml")
  local GOULASH_IMAGE="goulash-release:${release##*/}"
  export GOULASH_IMAGE
  "${compose[@]}" up -d --no-build --wait --wait-timeout 180 || return 1
  curl -fsS --max-time 10 http://127.0.0.1:18084/health/ready >/dev/null || return 1
  for ((try=0; try<10; try++)); do
    if "${compose[@]}" exec -T rabbitmq rabbitmqctl -q list_queues name consumers --timeout 5 | \
       awk '$1 == "goulash.purchase.dispatch.v1" && $2 > 0 { ready=1 } END { exit !ready }'; then return 0; fi
    sleep 2
  done
  echo 'Dispatch worker did not subscribe to its queue' >&2
  return 1
}
if ! (set -e; start_release "$next"); then
  if [[ -d $previous && -f $previous/compose.yaml ]]; then start_release "$previous"; fi
  echo "Release $sha failed readiness" >&2; exit 1
fi
ln -sfn "$next" current.next; mv -Tf current.next current
systemctl start --no-block goulash-import.service
printf 'Deployed %s\n' "$sha"
