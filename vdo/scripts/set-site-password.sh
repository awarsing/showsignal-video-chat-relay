#!/usr/bin/env bash
# Rotate the shared site password on the host. Pass the new password as $1.
# Then set VDO_SITE_PASSWORD to the same value in the workspace .env.local, or
# the next deploy puts the old password back.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
source "$SCRIPT_DIR/load-env.sh"

require_vars SSH_HOST SSH_USER

NEW_PASSWORD="${1:?usage: set-site-password.sh <password>}"
REMOTE="$SSH_USER@$SSH_HOST"

HASH="$(openssl passwd -apr1 "$NEW_PASSWORD")"
printf '%s:%s\n' "$VDO_SITE_USER" "$HASH" | ssh_command "$REMOTE" \
  "cat > /etc/nginx/.htpasswd-vdo.new \
   && chmod 640 /etc/nginx/.htpasswd-vdo.new \
   && chown root:www-data /etc/nginx/.htpasswd-vdo.new \
   && mv /etc/nginx/.htpasswd-vdo.new /etc/nginx/.htpasswd-vdo \
   && systemctl reload nginx"

printf 'Site password rotated for %s.\n' "$VDO_SITE_USER"
printf 'Set VDO_SITE_PASSWORD to the new value in the workspace .env.local so deploys keep it.\n'
