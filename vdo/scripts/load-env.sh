#!/usr/bin/env bash
# Sourced by the other scripts. Loads operator values and the tracked upstream
# pins, applies the documented defaults for non-secret settings, and defines
# the shared helpers.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VDO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$VDO_ROOT/.." && pwd)"

# Reads KEY=VALUE lines without executing the file. Sourcing a shared secrets
# file would run any stray line as a command; a malformed .env.local must not
# be able to abort a deploy. Values are taken literally: no parameter
# expansion, no command substitution. Surrounding quotes are stripped.
ENV_SOURCES=""
load_env_file() {
  local file="$1" line key val
  [ -f "$file" ] || return 0
  ENV_SOURCES="${ENV_SOURCES:+$ENV_SOURCES, }$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    case "$line" in
      ''|'#'*) continue ;;
    esac
    case "$line" in
      export\ *) line="${line#export }" ;;
    esac
    case "$line" in
      *=*) ;;
      *) continue ;;
    esac
    key="${line%%=*}"
    val="${line#*=}"
    case "$key" in
      ''|[0-9]*|*[!A-Za-z0-9_]*) continue ;;
    esac

    case "$val" in
      \"*\")
        # Quoted: keep everything inside the quotes, including # characters.
        val="${val#\"}"
        val="${val%\"}"
        ;;
      \'*\')
        val="${val#\'}"
        val="${val%\'}"
        ;;
      *)
        # Unquoted: an inline " #" starts a comment, as it would in a shell file.
        case "$val" in
          *[[:space:]]"#"*) val="${val%%[[:space:]]#*}" ;;
        esac
        ;;
    esac

    # Trim trailing whitespace.
    while :; do
      case "$val" in
        *[[:space:]]) val="${val%?}" ;;
        *) break ;;
      esac
    done

    export "$key=$val"
  done < "$file"
}

# Operator values live in the workspace .env.local at the platform checkout
# root. A .env at the root of this repo is loaded after it and wins, which is
# useful for a one-off override.
load_env_file "${TTM_PLATFORM_ROOT:-$REPO_ROOT/../..}/.env.local"
load_env_file "$REPO_ROOT/.env"

# The upstream pins are tracked in vdo/pins.env, so the repository commit that
# the Source link names fixes the upstream code as well. A pin set anywhere
# else is refused instead of being overridden without notice.
OPERATOR_SIGNAL_COMMIT="${VDO_SIGNAL_COMMIT:-}"
OPERATOR_FRONTEND_COMMIT="${VDO_FRONTEND_COMMIT:-}"
load_env_file "$VDO_ROOT/pins.env"

refuse_pin_override() {
  local name="$1" operator_value="$2"
  if [ -n "$operator_value" ] && [ "$operator_value" != "${!name}" ]; then
    printf '%s is set outside vdo/pins.env. Remove it from the env files and the environment; a pin changes by commit.\n' "$name" >&2
    exit 1
  fi
}
refuse_pin_override VDO_SIGNAL_COMMIT "$OPERATOR_SIGNAL_COMMIT"
refuse_pin_override VDO_FRONTEND_COMMIT "$OPERATOR_FRONTEND_COMMIT"

if [ -n "$ENV_SOURCES" ]; then
  printf 'env: %s\n' "$ENV_SOURCES" >&2
fi

# Documented defaults for non-secret host settings (see .env.example). The
# hostname, the Let's Encrypt contact, the TURN realm, and every credential
# have no default: the script that needs one names it in require_vars.
SSH_PORT="${SSH_PORT:-22}"
VDO_WWW_ROOT="${VDO_WWW_ROOT:-/var/www/vdo}"
VDO_SIGNAL_PORT="${VDO_SIGNAL_PORT:-3010}"
VDO_SITE_USER="${VDO_SITE_USER:-vdo}"
TURN_PORT="${TURN_PORT:-3478}"
TURN_MIN_PORT="${TURN_MIN_PORT:-49160}"
TURN_MAX_PORT="${TURN_MAX_PORT:-49200}"
RELAY_REPO_URL="${RELAY_REPO_URL:-https://github.com/awarsing/showsignal-video-chat-relay}"

export SSH_HOST SSH_USER SSH_PORT
export VDO_HOSTNAME VDO_WWW_ROOT VDO_SIGNAL_PORT VDO_SIGNAL_COMMIT VDO_FRONTEND_COMMIT VDO_LE_EMAIL
export VDO_SITE_USER VDO_SITE_PASSWORD VDO_OPERATOR_TOKEN
export TURN_HOST TURN_REALM TURN_PORT TURN_MIN_PORT TURN_MAX_PORT TURN_STATIC_SECRET
export RELAY_REPO_URL

require_vars() {
  local missing=0 name
  for name in "$@"; do
    if [ -z "${!name:-}" ]; then
      printf 'Missing required env var: %s\n' "$name" >&2
      missing=1
    fi
  done
  if [ "$missing" -ne 0 ]; then
    printf 'Set these in the workspace .env.local, or in a .env at the root of this repo (see .env.example).\n' >&2
    exit 1
  fi
}

ssh_command() {
  ssh -p "$SSH_PORT" -o StrictHostKeyChecking=accept-new "$@"
}

scp_command() {
  scp -P "$SSH_PORT" -o StrictHostKeyChecking=accept-new "$@"
}
