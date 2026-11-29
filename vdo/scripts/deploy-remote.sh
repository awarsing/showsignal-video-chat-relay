#!/usr/bin/env bash
# Renders the configs, copies them to the host with the scripts, and runs
# install-remote.sh there. Deploys only a commit that is public on main.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# shellcheck disable=SC1091
source "$SCRIPT_DIR/load-env.sh"

require_vars SSH_HOST SSH_USER VDO_HOSTNAME VDO_LE_EMAIL TURN_REALM TURN_STATIC_SECRET \
  VDO_SITE_PASSWORD VDO_OPERATOR_TOKEN

# AGPL source offer: the deployed front end links to this repository at the
# deployed commit, so that commit has to hold exactly what is deployed and has
# to be reachable from main in the public repository.
if [ -n "$(git -C "$REPO_ROOT" status --porcelain)" ]; then
  printf 'Refusing to deploy: the working tree has uncommitted or untracked changes.\n' >&2
  printf 'Commit them and land the commit on main of %s first.\n' "$RELAY_REPO_URL" >&2
  exit 1
fi
RELAY_COMMIT="$(git -C "$REPO_ROOT" rev-parse --verify 'HEAD^{commit}')"
if ! git -C "$REPO_ROOT" fetch --quiet "$RELAY_REPO_URL" main; then
  printf 'Refusing to deploy: could not fetch main from %s to confirm that %s is public.\n' "$RELAY_REPO_URL" "$RELAY_COMMIT" >&2
  exit 1
fi
if ! git -C "$REPO_ROOT" merge-base --is-ancestor "$RELAY_COMMIT" FETCH_HEAD; then
  printf 'Refusing to deploy: %s is not on main of %s.\n' "$RELAY_COMMIT" "$RELAY_REPO_URL" >&2
  printf 'Push and land it first, so the Source link on the site resolves.\n' >&2
  exit 1
fi

"$SCRIPT_DIR/render-configs.sh" "$RELAY_COMMIT"

REMOTE="$SSH_USER@$SSH_HOST"
REMOTE_TMP="/tmp/showsignal-relay"

ssh_command "$REMOTE" "rm -rf '$REMOTE_TMP' && mkdir -p '$REMOTE_TMP'"
scp_command -r "$VDO_ROOT/build" "$VDO_ROOT/configs" "$VDO_ROOT/scripts" "$REMOTE:$REMOTE_TMP/"

# The settings go through env(1) so they also reach the installer under sudo,
# which drops variables set in front of it.
REMOTE_ENV="REMOTE_TMP='$REMOTE_TMP' RELAY_REPO_URL='$RELAY_REPO_URL' RELAY_COMMIT='$RELAY_COMMIT'"
REMOTE_ENV="$REMOTE_ENV VDO_HOSTNAME='$VDO_HOSTNAME' VDO_WWW_ROOT='$VDO_WWW_ROOT' VDO_LE_EMAIL='$VDO_LE_EMAIL'"
REMOTE_ENV="$REMOTE_ENV VDO_SIGNAL_PORT='$VDO_SIGNAL_PORT' VDO_SIGNAL_COMMIT='$VDO_SIGNAL_COMMIT'"
REMOTE_ENV="$REMOTE_ENV VDO_FRONTEND_COMMIT='$VDO_FRONTEND_COMMIT'"
REMOTE_ENV="$REMOTE_ENV TURN_PORT='$TURN_PORT' TURN_MIN_PORT='$TURN_MIN_PORT' TURN_MAX_PORT='$TURN_MAX_PORT'"

REMOTE_INSTALL="env $REMOTE_ENV bash $REMOTE_TMP/scripts/install-remote.sh"
if [ "$SSH_USER" != "root" ]; then
  REMOTE_INSTALL="sudo $REMOTE_INSTALL"
fi

ssh_command "$REMOTE" "$REMOTE_INSTALL"

printf '\nDeployed %s. Run vdo/scripts/healthcheck.sh to verify.\n' "$RELAY_COMMIT"
