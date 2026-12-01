#!/usr/bin/env bash
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo 'Run with sudo on the target VPS.' >&2; exit 1; }
host=${1:?usage: install-host.sh IP-or-domain}
cd "$(dirname "$0")"
source /etc/os-release
case "$ID" in debian|ubuntu) ;; *) echo 'This installer requires Ubuntu or Debian with systemd.' >&2; exit 1;; esac
[[ $host =~ ^([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z0-9-]+$ && ${#host} -le 253 ]]
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y --no-install-recommends nginx ca-certificates curl git openssl util-linux
if ! docker compose version >/dev/null 2>&1; then
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/goulash-docker.asc
  chmod 0644 /etc/apt/keyrings/goulash-docker.asc
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/goulash-docker.asc] https://download.docker.com/linux/%s %s stable\n' \
    "$(dpkg --print-architecture)" "$ID" "$VERSION_CODENAME" > /etc/apt/sources.list.d/goulash-docker.list
  apt-get update -q && apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi
systemctl enable --now docker nginx
install -d -m 0700 /etc/goulash
install -d -m 0755 /opt/goulash/bin /opt/goulash/releases /var/lib/goulash/acme /etc/letsencrypt
if [[ ! -e /etc/goulash/service.env ]]; then
  (umask 077; file=$(mktemp /etc/goulash/service.env.XXXXXX); trap 'rm -f -- "$file"' EXIT
   printf 'POSTGRES_PASSWORD=%s\nRABBITMQ_PASSWORD=%s\nGOULASH_PORT=18084\nGOULASH_SECURE_COOKIES=true\n' \
     "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > "$file"; ln "$file" /etc/goulash/service.env)
fi
printf '%s\n' "$host" > /etc/goulash/public-host
install -m 0755 update.sh certbot.sh import.sh /opt/goulash/bin/
for file in systemd/*; do install -m 0644 "$file" /etc/systemd/system/; done
nginx_site=/etc/nginx/conf.d/goulash.conf
configure_nginx() {
  local backup candidate had_previous=0
  backup=$(mktemp); candidate=$(mktemp /etc/nginx/conf.d/goulash.XXXXXX)
  if [[ -f $nginx_site ]]; then cp -p "$nginx_site" "$backup"; had_previous=1; fi
  sed "s/PUBLIC_HOST/$host/g" "$@" > "$candidate"
  chmod 0644 "$candidate"; mv -f "$candidate" "$nginx_site"
  if nginx -t && systemctl reload nginx; then rm -f "$backup"; return 0; fi
  if [[ $had_previous == 1 ]]; then cp -p "$backup" "$nginx_site"; else rm -f "$nginx_site"; fi
  rm -f "$backup"
  nginx -t && systemctl reload nginx
  return 1
}
# Preserve HTTPS during repeated setup when the certificate is already installed.
if [[ ! -f $nginx_site ]]; then configure_nginx nginx-http.conf; fi
/opt/goulash/bin/certbot.sh issue
configure_nginx nginx-http.conf nginx-https.conf
systemctl daemon-reload
systemctl enable --now goulash-update.timer goulash-import.timer goulash-cert.timer
systemctl start goulash-update.service
