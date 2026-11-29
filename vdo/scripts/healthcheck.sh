#!/usr/bin/env bash
# Verifies the deployment from the operator's machine. Read-only.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
source "$SCRIPT_DIR/load-env.sh"

require_vars SSH_HOST SSH_USER VDO_HOSTNAME VDO_SITE_PASSWORD VDO_OPERATOR_TOKEN

FAILED=0
check() {
  local label="$1" expected="$2" actual="$3"
  if [ "$actual" = "$expected" ]; then
    printf '  PASS  %-22s %s\n' "$label" "$actual"
  else
    printf '  FAIL  %-22s expected %s, got %s\n' "$label" "$expected" "$actual"
    FAILED=1
  fi
}

# curl exits non-zero when a 101 upgrade is torn down at timeout, even though it
# reported the status code. Capture the code, ignore the exit status, and only
# fall back when the value is empty.
http_code() {
  local out
  out="$(curl -s -o /dev/null -m 10 -w '%{http_code}' "$@" || true)"
  printf '%s' "${out:-000}"
}

http_body() {
  curl -s -m 10 "$@" || true
}

RESOLVE="${VDO_HOSTNAME}:443:$SSH_HOST"

SITE="$(http_code --resolve "$RESOLVE" -u "$VDO_SITE_USER:$VDO_SITE_PASSWORD" "https://$VDO_HOSTNAME/?room=_healthcheck")"
ROOT="$(http_code --resolve "$RESOLVE" -u "$VDO_SITE_USER:$VDO_SITE_PASSWORD" "https://$VDO_HOSTNAME/")"
OPERATOR="$(http_code --resolve "$RESOLVE" -u "$VDO_SITE_USER:$VDO_SITE_PASSWORD" "https://$VDO_HOSTNAME/?op=$VDO_OPERATOR_TOKEN")"
ANON="$(http_code --resolve "$RESOLVE" "https://$VDO_HOSTNAME/?room=_healthcheck")"
PUSH="$(http_code --resolve "$RESOLVE" -u "$VDO_SITE_USER:$VDO_SITE_PASSWORD" "https://$VDO_HOSTNAME/?push=_healthcheck")"
VIEW="$(http_code --resolve "$RESOLVE" -u "$VDO_SITE_USER:$VDO_SITE_PASSWORD" "https://$VDO_HOSTNAME/?view=_healthcheck")"
SPEEDTEST="$(http_code --resolve "$RESOLVE" -u "$VDO_SITE_USER:$VDO_SITE_PASSWORD" "https://$VDO_HOSTNAME/speedtest")"
UNKNOWN="$(http_code --resolve "$RESOLVE" -u "$VDO_SITE_USER:$VDO_SITE_PASSWORD" "https://$VDO_HOSTNAME/?nope=_healthcheck")"
WS="$(http_code --http1.1 --resolve "$RESOLVE" -u "$VDO_SITE_USER:$VDO_SITE_PASSWORD" \
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
  -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' "https://$VDO_HOSTNAME/ws")"
ICECAST="$(http_code "http://$SSH_HOST:8000/")"

# AGPL source offer. The app page must carry the Source link to the relay
# repository at a full commit, and /SOURCE.txt must name the same commit.
PAGE="$(http_body --resolve "$RESOLVE" -u "$VDO_SITE_USER:$VDO_SITE_PASSWORD" "https://$VDO_HOSTNAME/?room=_healthcheck")"
SOURCE_HREF="$(sed -n 's/.*<a id="relay-source-link" href="\([^"]*\)".*/\1/p' <<<"$PAGE")"
SOURCE_COMMIT="${SOURCE_HREF#"$RELAY_REPO_URL/tree/"}"
SOURCE_LINK="missing"
if [[ "$SOURCE_HREF" == "$RELAY_REPO_URL/tree/"* && "$SOURCE_COMMIT" =~ ^[0-9a-f]{40}$ ]]; then
  SOURCE_LINK="present"
fi
SOURCE_TXT_CODE="$(http_code --resolve "$RESOLVE" -u "$VDO_SITE_USER:$VDO_SITE_PASSWORD" "https://$VDO_HOSTNAME/SOURCE.txt")"
SOURCE_TXT_ANON="$(http_code --resolve "$RESOLVE" "https://$VDO_HOSTNAME/SOURCE.txt")"
SOURCE_TXT_BODY="$(http_body --resolve "$RESOLVE" -u "$VDO_SITE_USER:$VDO_SITE_PASSWORD" "https://$VDO_HOSTNAME/SOURCE.txt")"
SOURCE_TXT="mismatch"
if [ "$SOURCE_LINK" = "present" ] && grep -qF "$SOURCE_HREF" <<<"$SOURCE_TXT_BODY"; then
  SOURCE_TXT="match"
fi

echo "HTTP checks:"
check https-site 200 "$SITE"
check handshake-ws 101 "$WS"
check anonymous-401 401 "$ANON"
check bare-root-404 404 "$ROOT"
check operator-root-200 200 "$OPERATOR"
check entry-push-200 200 "$PUSH"
check entry-view-200 200 "$VIEW"
check speedtest-200 200 "$SPEEDTEST"
check unknown-arg-404 404 "$UNKNOWN"
check source-link present "$SOURCE_LINK"
check source-txt-200 200 "$SOURCE_TXT_CODE"
check source-txt-anon-401 401 "$SOURCE_TXT_ANON"
check source-txt-commit match "$SOURCE_TXT"
check icecast 200 "$ICECAST"
if [ "$SOURCE_LINK" = "present" ]; then
  printf '  INFO  %-22s %s\n' "deployed-commit" "$SOURCE_COMMIT"
fi

echo "Remote services:"
for unit in coturn vdo-signal nginx fail2ban icecast2; do
  STATE="$(ssh_command "$SSH_USER@$SSH_HOST" "systemctl is-active $unit" 2>/dev/null || echo unknown)"
  check "$unit" active "$STATE"
done

DAYS="$(ssh_command "$SSH_USER@$SSH_HOST" \
  "end=\$(openssl x509 -enddate -noout -in /etc/letsencrypt/live/$VDO_HOSTNAME/fullchain.pem | cut -d= -f2); echo \$(( ( \$(date -d \"\$end\" +%s) - \$(date +%s) ) / 86400 ))" 2>/dev/null || echo unknown)"
printf '  INFO  %-22s %s days\n' "certificate" "$DAYS"

if [ "$FAILED" -ne 0 ]; then
  echo
  echo "One or more checks failed. See vdo/docs/runbook.md#troubleshooting."
  exit 1
fi
echo
echo "All checks passed."
