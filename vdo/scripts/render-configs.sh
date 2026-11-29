#!/usr/bin/env bash
# Renders vdo/configs/*.tmpl into vdo/build/ for the given relay commit.
# deploy-remote.sh calls this after it has checked that the commit is public.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# shellcheck disable=SC1091
source "$SCRIPT_DIR/load-env.sh"

RELAY_COMMIT="${1:?usage: render-configs.sh <relay-commit>}"
if ! [[ "$RELAY_COMMIT" =~ ^[0-9a-f]{40}$ ]]; then
  printf 'render-configs: relay commit must be a full 40-character SHA, got %s\n' "$RELAY_COMMIT" >&2
  exit 1
fi
export RELAY_COMMIT

require_vars VDO_HOSTNAME TURN_REALM TURN_STATIC_SECRET VDO_SITE_PASSWORD VDO_OPERATOR_TOKEN

BUILD_DIR="$VDO_ROOT/build"
mkdir -p "$BUILD_DIR"

# A placeholder whose variable is unset or empty stops the render.
render_template() {
  local input="$1"
  local output="$2"
  perl -pe 's/\$\{([A-Z0-9_]+)\}/length($ENV{$1} \/\/ "") ? $ENV{$1} : die "Missing env $1\n"/ge' "$input" > "$output"
}

render_template "$VDO_ROOT/configs/nginx.vdo.conf.tmpl" "$BUILD_DIR/nginx.vdo.conf"
render_template "$VDO_ROOT/configs/nginx.vdo-bootstrap.conf.tmpl" "$BUILD_DIR/nginx.vdo-bootstrap.conf"
render_template "$VDO_ROOT/configs/nginx.vdo-limits.conf.tmpl" "$BUILD_DIR/vdo-limits.conf"
render_template "$VDO_ROOT/configs/turnserver.conf.tmpl" "$BUILD_DIR/turnserver.conf"
render_template "$VDO_ROOT/configs/vdo-signal.service.tmpl" "$BUILD_DIR/vdo-signal.service"
render_template "$VDO_ROOT/configs/SOURCE.txt.tmpl" "$BUILD_DIR/SOURCE.txt"

# htpasswd for the site password. apr1 is understood by nginx and by openssl
# on macOS and Linux alike.
( umask 077; printf '%s:%s\n' "$VDO_SITE_USER" "$(openssl passwd -apr1 "$VDO_SITE_PASSWORD")" > "$BUILD_DIR/htpasswd-vdo" )
chmod 600 "$BUILD_DIR/turnserver.conf" "$BUILD_DIR/htpasswd-vdo"

printf 'Rendered configs in %s\n' "$BUILD_DIR"
