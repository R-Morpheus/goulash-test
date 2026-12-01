#!/usr/bin/env bash
set -euo pipefail
host=$(cat /etc/goulash/public-host)
certbot=(docker run --rm -v /etc/letsencrypt:/etc/letsencrypt -v /var/lib/goulash/acme:/webroot certbot/certbot:v5.4.0)
if [[ ${1:-renew} == issue ]]; then
  if [[ $host =~ ^[0-9.]+$ ]]; then target=(--ip-address "$host" --preferred-profile shortlived); else target=(-d "$host"); fi
  "${certbot[@]}" certonly --non-interactive --agree-tos --register-unsafely-without-email --cert-name goulash --keep-until-expiring \
    --webroot -w /webroot "${target[@]}"
else
  "${certbot[@]}" renew --cert-name goulash --non-interactive --quiet
  nginx -t && systemctl reload nginx
fi
