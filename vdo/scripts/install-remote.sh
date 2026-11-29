#!/usr/bin/env bash
# Runs ON the host. Installs or refreshes the VDO.Ninja deployment.
# Never touches icecast2 or port 8000.
set -euo pipefail

: "${REMOTE_TMP:?}"
: "${RELAY_REPO_URL:?}"
: "${RELAY_COMMIT:?}"
: "${VDO_HOSTNAME:?}"
: "${VDO_WWW_ROOT:?}"
: "${VDO_SIGNAL_PORT:?}"
: "${VDO_SIGNAL_COMMIT:?}"
: "${VDO_FRONTEND_COMMIT:?}"
: "${VDO_LE_EMAIL:?}"
: "${TURN_PORT:?}"
: "${TURN_MIN_PORT:?}"
: "${TURN_MAX_PORT:?}"

export DEBIAN_FRONTEND=noninteractive

apt-get update -qq
apt-get install -y -qq coturn fail2ban nftables nginx certbot python3-certbot-nginx curl rsync git ca-certificates >/dev/null

if ! command -v node >/dev/null; then
  echo "node is required (v20+) but was not found. Install Node 24 before deploying." >&2
  exit 1
fi
NODE_MAJOR="$(node -v | sed 's/^v//' | cut -d. -f1)"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "node v$NODE_MAJOR found; v20+ required for the handshake server." >&2
  exit 1
fi

# --- coturn -----------------------------------------------------------------
install -d -m 0755 /var/log/turnserver
chown turnserver:turnserver /var/log/turnserver
install -m 0640 -o root -g turnserver "$REMOTE_TMP/build/turnserver.conf" /etc/turnserver.conf
grep -q '^TURNSERVER_ENABLED=1' /etc/default/coturn || echo 'TURNSERVER_ENABLED=1' >> /etc/default/coturn
sed -i 's/^#TURNSERVER_ENABLED=1/TURNSERVER_ENABLED=1/' /etc/default/coturn
ufw allow "$TURN_PORT/tcp" >/dev/null
ufw allow "$TURN_PORT/udp" >/dev/null
ufw allow "$TURN_MIN_PORT:$TURN_MAX_PORT/udp" >/dev/null
systemctl enable coturn >/dev/null 2>&1
systemctl restart coturn

# --- handshake server -------------------------------------------------------
clone_at() {
  local dir="$1" repo="$2" sha="$3"
  if [ -d "$dir/.git" ] && [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null || true)" = "$sha" ]; then
    echo "  $dir already at $sha"
    return
  fi
  rm -rf "$dir"
  git clone --filter=blob:none --no-checkout -q "$repo" "$dir"
  git -C "$dir" checkout -q "$sha"
}

clone_at /opt/vdo-signal https://github.com/Dishwasha/websocket_server "$VDO_SIGNAL_COMMIT"
( cd /opt/vdo-signal && npm install --no-audit --no-fund --silent express ws cors >/dev/null )
node "$REMOTE_TMP/scripts/patch-signal-server.mjs" /opt/vdo-signal/vdoninja.js "$VDO_SIGNAL_PORT"
install -m 0644 "$REMOTE_TMP/build/vdo-signal.service" /etc/systemd/system/vdo-signal.service
systemctl daemon-reload
systemctl enable vdo-signal >/dev/null 2>&1
systemctl restart vdo-signal

# --- frontend ---------------------------------------------------------------
clone_at /tmp/vdo-frontend https://github.com/steveseguin/vdo.ninja "$VDO_FRONTEND_COMMIT"
mkdir -p "$VDO_WWW_ROOT"
rsync -a --delete --exclude='.git' /tmp/vdo-frontend/ "$VDO_WWW_ROOT"/
node "$REMOTE_TMP/scripts/patch-frontend-wss.mjs" "$VDO_WWW_ROOT/index.html" "wss://$VDO_HOSTNAME/ws"
# AGPL source offer: the Source link in the app and /SOURCE.txt next to it.
node "$REMOTE_TMP/scripts/patch-frontend-source.mjs" "$VDO_WWW_ROOT/index.html" "$RELAY_REPO_URL" "$RELAY_COMMIT"
install -m 0644 "$REMOTE_TMP/build/SOURCE.txt" "$VDO_WWW_ROOT/SOURCE.txt"
chown -R www-data:www-data "$VDO_WWW_ROOT"

# --- nginx ------------------------------------------------------------------
install -m 0644 "$REMOTE_TMP/build/vdo-limits.conf" /etc/nginx/conf.d/vdo-limits.conf
install -m 0640 -o root -g www-data "$REMOTE_TMP/build/htpasswd-vdo" /etc/nginx/.htpasswd-vdo
VHOST="/etc/nginx/sites-available/$VDO_HOSTNAME"
if [ ! -f "/etc/letsencrypt/live/$VDO_HOSTNAME/fullchain.pem" ]; then
  echo "No certificate yet; requesting one via HTTP-01."
  install -m 0644 "$REMOTE_TMP/build/nginx.vdo-bootstrap.conf" "$VHOST"
  ln -sf "$VHOST" "/etc/nginx/sites-enabled/$VDO_HOSTNAME"
  nginx -t
  systemctl reload nginx
  certbot certonly --webroot -w "$VDO_WWW_ROOT" -d "$VDO_HOSTNAME" \
    --agree-tos -m "$VDO_LE_EMAIL" -n
fi
install -m 0644 "$REMOTE_TMP/build/nginx.vdo.conf" "$VHOST"
ln -sf "$VHOST" "/etc/nginx/sites-enabled/$VDO_HOSTNAME"
nginx -t
systemctl reload nginx

# --- fail2ban ---------------------------------------------------------------
install -m 0755 "$REMOTE_TMP/scripts/f2b-vdo-set.sh" /usr/local/bin/f2b-vdo-set.sh
install -m 0644 "$REMOTE_TMP/configs/fail2ban-nginx-vdo-ws.filter" /etc/fail2ban/filter.d/nginx-vdo-ws.conf
install -m 0644 "$REMOTE_TMP/configs/fail2ban-f2b-vdo.action" /etc/fail2ban/action.d/f2b-vdo.conf
install -m 0644 "$REMOTE_TMP/configs/fail2ban-vdo-ws.jail" /etc/fail2ban/jail.d/vdo-ws.local
systemctl enable fail2ban >/dev/null 2>&1
systemctl restart fail2ban

echo
echo "Installed. Services:"
for unit in coturn vdo-signal nginx fail2ban icecast2; do
  printf '  %-12s %s\n' "$unit" "$(systemctl is-active "$unit" 2>/dev/null || echo unknown)"
done
