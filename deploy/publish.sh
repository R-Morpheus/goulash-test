#!/usr/bin/env bash
set -euo pipefail
: "${GITHUB_SHA:?}" "${GITHUB_REPOSITORY:?}"
tag="demo-$GITHUB_SHA"
# Published assets are immutable for this commit. A retry can finish an interrupted draft.
if [[ $(gh release view "$tag" --json isDraft --jq .isDraft 2>/dev/null || true) == false ]]; then exit 0; fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
for arch in amd64 arm64; do
  docker buildx build --platform "linux/$arch" --tag "goulash-release:$GITHUB_SHA" \
    --output "type=docker,dest=$work/image.tar" .
  gzip -1c "$work/image.tar" > "$work/goulash-linux-$arch.tar.gz"
done
(cd "$work" && sha256sum goulash-linux-*.tar.gz > SHA256SUMS)
if ! gh release view "$tag" >/dev/null 2>&1; then
  gh release create "$tag" --target "$GITHUB_SHA" --title "Демо ${GITHUB_SHA:0:8}" --notes "Сборка, прошедшая make check." --draft
fi
gh release upload "$tag" "$work"/goulash-linux-*.tar.gz "$work/SHA256SUMS" --clobber
gh release edit "$tag" --draft=false
