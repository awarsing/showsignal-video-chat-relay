#!/usr/bin/env bash
# Mints a short-lived TURN credential with the operator values loaded.
#
#   vdo/scripts/mint-turn.sh <ttlSeconds> <label>
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
source "$SCRIPT_DIR/load-env.sh"

require_vars TURN_STATIC_SECRET TURN_HOST

exec node "$SCRIPT_DIR/mint-turn.mjs" "$@"
