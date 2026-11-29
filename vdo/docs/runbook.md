# Video relay runbook

Last updated: 2026-11-29

Operator runbook for the self-hosted VDO.Ninja deployment that ShowSignal uses
for guest video, served at `vdo.showsignal.app`. It assumes no earlier contact
with the system and contains no secret values.

Commands run from the root of this repository unless a step says "on the host".

## What runs here

VDO.Ninja is a browser-based WebRTC video bridge. A guest opens a link in a
browser, the camera publishes, and OBS receives the picture as a Browser Source.
The guest needs no account and installs nothing.

Three pieces run on one host:

| Piece | What it does | Where |
| --- | --- | --- |
| Front end | The VDO.Ninja web app that guests load | `/var/www/vdo`, served by nginx |
| Handshake server | Lets the browsers in a room find each other (signaling) | `/opt/vdo-signal`, systemd unit `vdo-signal` |
| TURN relay | Relays media when a direct connection fails | `coturn`, port `3478` |

Audio and video travel between the browsers directly. They pass through the
host only when a connection falls back to TURN. The handshake server carries
small text messages and no media.

ShowSignal contains none of this software. A show in ShowSignal points at the
relay through its **Guest video** settings; see
[ShowSignal configuration](../../docs/showsignal-configuration.md).

## System map

| Item | Value |
| --- | --- |
| Host | Ubuntu 24.04, reached over SSH at `SSH_HOST`. It also runs Icecast. |
| Video hostname | `vdo.showsignal.app`, DNS-only record pointing at `SSH_HOST` |
| Chat hostname | `chat.showsignal.app`, reserved for the chat relay (see `chat/README.md`); nothing answers there yet |
| TLS | Let's Encrypt certificate, renewed by certbot |
| Front end root | `/var/www/vdo` |
| Handshake | `wss://vdo.showsignal.app/ws`, proxied to `127.0.0.1:3010` |
| TURN | `turn:<TURN_HOST>:3478` over UDP and TCP, media relay on `49160-49200/udp` |
| Icecast | port `8000`. Not part of this system. The deploy never changes it. |

### Ports

| Port | Purpose |
| --- | --- |
| `80`, `443` | nginx: the front end and the `/ws` upgrade |
| `3478` tcp and udp | TURN |
| `49160-49200` udp | TURN media relay range |
| `3010` | handshake server, localhost only |
| `8000` | Icecast, not part of this system |

## How a guest call flows

1. The guest opens the room link in Chrome and enters the site login.
2. The page loads from nginx and connects to `wss://vdo.showsignal.app/ws`.
3. The handshake server passes connection details between the guest and the
   other people in the room.
4. The browsers try a direct connection. If NAT blocks it, media goes through
   coturn.
5. In OBS, a Browser Source points at the room's scene link and shows the guest.
6. OBS Virtual Camera sends the program picture back into the room, so the
   guest sees and hears the host.

## Repository layout

```text
.env.example                      every setting, without values
vdo/pins.env                      pinned upstream commits
vdo/configs/                      templates, rendered into vdo/build/ at deploy
vdo/scripts/deploy-remote.sh      checks the commit, renders, copies, installs
vdo/scripts/install-remote.sh     runs on the host; safe to repeat
vdo/scripts/healthcheck.sh        verifies the live system
vdo/scripts/set-site-password.sh  rotates the site password
vdo/scripts/mint-turn.sh          mints a short-lived TURN credential
vdo/scripts/patch-*.mjs           patches applied to the upstream code
vdo/docs/runbook.md               this file
```

## Prerequisites

Operator machine: `bash`, `git`, `curl`, `perl`, `openssl`, `node` 20 or later,
and SSH key access to the host as `root` or as a user with passwordless sudo.

Host: Ubuntu 24.04 with `node` 20 or later already installed. The installer
adds `coturn`, `fail2ban`, `nftables`, `nginx`, `certbot`, `git`, and `rsync`.
It stops when Node is missing or older than 20 and does not install a distro
Node over it.

DNS: `vdo.showsignal.app` points at the host and is DNS-only in Cloudflare. A
proxied record cannot carry TURN over UDP.

## Settings

Operator values live in the workspace `.env.local` at the platform checkout
root (`$TTM_PLATFORM_ROOT/.env.local`). A `.env` at the root of this repository
is loaded after it and wins, for a one-off override. Neither file is committed.
`.env.example` lists every key.

These keys have no default. A script that needs one stops and names it when it
is missing:

| Key | Used for |
| --- | --- |
| `SSH_HOST`, `SSH_USER` | reaching the host |
| `VDO_HOSTNAME` | the public hostname, `vdo.showsignal.app` |
| `VDO_LE_EMAIL` | the Let's Encrypt contact address |
| `VDO_SITE_PASSWORD` | the shared site login |
| `VDO_OPERATOR_TOKEN` | opening the bare app root |
| `TURN_STATIC_SECRET` | deriving TURN credentials |
| `TURN_REALM` | the coturn `realm` setting, `showsignal.app` |
| `TURN_HOST` | the TURN address in minted links (`mint-turn.sh` only) |

These keys are optional and fall back to the value shown:

| Key | Default |
| --- | --- |
| `SSH_PORT` | `22` |
| `VDO_SITE_USER` | `vdo` |
| `VDO_WWW_ROOT` | `/var/www/vdo` |
| `VDO_SIGNAL_PORT` | `3010` |
| `TURN_PORT` | `3478` |
| `TURN_MIN_PORT`, `TURN_MAX_PORT` | `49160`, `49200` |
| `RELAY_REPO_URL` | `https://github.com/awarsing/showsignal-video-chat-relay` |

The loader reads `KEY=VALUE` lines and never executes the file, so stray prose
or a malformed line cannot run a command. Values are taken literally, with no
`$VAR` expansion and no `$(...)`. Every script prints the files it loaded:

```text
env: /path/threethingsmedia/.env.local, /path/showsignal-video-chat-relay/.env, /path/showsignal-video-chat-relay/vdo/pins.env
```

The upstream commits are not operator settings. They are tracked in
`vdo/pins.env`, and a script stops when an env file sets one to another value.

### Secrets

| Secret | Kept in | Ends up in |
| --- | --- | --- |
| `VDO_SITE_PASSWORD` | workspace `.env.local` | `/etc/nginx/.htpasswd-vdo`, as a hash |
| `TURN_STATIC_SECRET` | workspace `.env.local` | `/etc/turnserver.conf` |
| `VDO_OPERATOR_TOKEN` | workspace `.env.local` | `/etc/nginx/conf.d/vdo-limits.conf` |
| SSH key | operator machine | not copied |

ShowSignal needs the site login and the TURN secret too. It keeps them in the
macOS Keychain; see [ShowSignal configuration](../../docs/showsignal-configuration.md).

```bash
openssl rand -hex 24   # a TURN secret
openssl rand -hex 16   # an operator token
```

Rotating `TURN_STATIC_SECRET` invalidates every guest link issued so far. Use
it when a link has leaked.

## Site login

The whole instance is behind HTTP Basic authentication, so neither the front
end nor `/ws` is usable without the shared login. Everyone who joins a call
enters it once per browser session.

Rotate the password without a full deploy:

```bash
./vdo/scripts/set-site-password.sh 'new-password-here'
```

Then set `VDO_SITE_PASSWORD` to the new value in the workspace `.env.local`, or
the next deploy puts the old password back. Update the site login in each
ShowSignal show that uses the relay.

OBS cannot type into a login prompt, so its Browser Source URL carries the
login:

```text
https://vdo:<site-password>@vdo.showsignal.app/?scene&room=<room>
```

Chromium accepts that form for the first navigation, and the page's `/ws`
request reuses the same login. ShowSignal builds this link itself when a show
has a site login saved.

### Entry points

The bare app root returns 404. The app opens only for a URL that carries an
entry parameter: `?room=` for a room link, `?push=` and `?view=` for the
publisher and viewer frames that the upstream `/speedtest` and `/check` pages
build, or `?director=` for a director room. Any other request for the root
returns 404, so the hostname alone does not show what runs here. The guard runs
in nginx's rewrite phase, before authentication, so a visit to `/` without a
login gets 404 and not 401.

Upstream's utility pages are reachable without the extension (`/speedtest`,
`/monitor?sid=...`): nginx tries the `.html` file before the app shell.

The operator's own way in is
`https://vdo.showsignal.app/?op=<VDO_OPERATOR_TOKEN>`, plus the site login.
Only that exact token opens the root. Changing the token in `.env.local` and
redeploying closes the old URL.

This does not stop a person who has the site login from opening
`?room=anything` and using the instance. See [What is not protected](#what-is-not-protected).

## Source offer

VDO.Ninja and its handshake server are licensed under AGPL-3.0, which requires
offering the source of the running version to the people who use it over the
network. The deployment does that in two places:

- The front end shows a **Source** link in the bottom-left corner. It opens
  this repository at the exact commit that was deployed.
- `https://vdo.showsignal.app/SOURCE.txt` names the same commit and the
  upstream commits. It is behind the site login, like the app.

The link is hidden when the page runs as an OBS Browser Source or is opened as
a scene link, because those views are composited into the program picture.

To keep the link true, `deploy-remote.sh` refuses to deploy when the working
tree has uncommitted or untracked changes, or when `HEAD` is not on `main` of
`RELAY_REPO_URL`. [Source offer](../../docs/source-offer.md) describes the
mechanism and what a fork has to change.

## First deployment

1. Create the DNS-only record for `vdo.showsignal.app` pointing at the host.
2. Set the required keys in the workspace `.env.local` (see [Settings](#settings)).
3. Check out `main` at a commit that is pushed, with a clean working tree.
4. Deploy and verify:

```bash
./vdo/scripts/deploy-remote.sh
./vdo/scripts/healthcheck.sh
```

The deploy can be repeated. It clones upstream at the pinned commits, applies
the patches, installs the configs, requests a certificate when none exists, and
restarts the services. It does not edit Icecast configuration.

### Moving a deployment to a new hostname

The installer writes one nginx site per `VDO_HOSTNAME` and leaves sites for
other hostnames in place. The front end is patched to use the handshake server
at the new hostname, so links on the old hostname stop connecting after the
deploy. To move:

1. Create the DNS-only record for the new hostname.
2. Change `VDO_HOSTNAME` (and `TURN_REALM`, if the domain changes), deploy, and
   run the healthcheck.
3. Change **VDO.Ninja address** in each ShowSignal show that uses the relay.
4. On the host, remove the old site and its certificate:

```bash
rm /etc/nginx/sites-enabled/<old-hostname> /etc/nginx/sites-available/<old-hostname>
nginx -t && systemctl reload nginx
certbot delete --cert-name <old-hostname>
```

## Upgrading upstream

The front end and the handshake server are pinned to commits in
`vdo/pins.env`. To upgrade:

1. Change the pin in `vdo/pins.env` and the same commit in `NOTICE`.
2. Run `pnpm run check`, commit, and land the change on `main`.
3. `./vdo/scripts/deploy-remote.sh`
4. `./vdo/scripts/healthcheck.sh`
5. Make a real call before the next show.

The patches are applied again on every deploy. When upstream moves a line that
a patch looks for, the patch fails and the deploy stops.

## Running a show

ShowSignal makes the links for a show whose **Guest video** settings are
filled in: a guest link, a director link, and the OBS scene link. It mints a
fresh TURN credential each time, so the steps below are for a call set up by
hand, for example a test.

### Mint a TURN credential

```bash
./vdo/scripts/mint-turn.sh 7200 studio
```

The first argument is the lifetime in seconds: use the length of the call plus
about an hour. The second is a label that appears in the TURN user name. The
output holds the user name, the credential, and `vdoParam`, the ready-made
`&turn=` parameter.

### Percent-encode the credential in `turn=`

A `turn=` value has three parts separated by semicolons:

```text
turn=<username>;<credential>;turn:<TURN_HOST>:3478
```

The credential is base64 text and can contain `+`, `/`, and `=`. VDO.Ninja
reads the query string with `URLSearchParams`, which turns a literal `+` into a
space, and coturn then rejects the credential. Percent-encode the credential
before it goes into a link (`+` becomes `%2B`, `/` becomes `%2F`, `=` becomes
`%3D`). `vdoParam` from `mint-turn.sh` is already encoded, and ShowSignal
encodes the links it makes. A link assembled from the raw `credential` field
fails for roughly every third credential, the ones that contain a `+`.

### Links

```text
guest     https://vdo.showsignal.app/?room=<room>&oab=128&proaudio&turn=...
director  https://vdo.showsignal.app/?director=<room>&requireapproval&turn=...
OBS       https://vdo:<site-password>@vdo.showsignal.app/?scene&room=<room>&turn=...
```

1. The host opens the director link first, so approval and the return feed are
   ready when guests arrive.
2. Send each guest the guest link and the site login. The browser asks for the
   login before the room opens; a guest who does not expect the prompt reads it
   as a broken link.
3. With `requireapproval`, the director admits each guest, so a leaked guest
   link does not put a stranger on air.

| Parameter | Purpose |
| --- | --- |
| `room` | room name |
| `director` | opens the room as its director |
| `oab=128` | outbound audio at 128 kbps (the default is 32 kbps) |
| `proaudio` | full-range stereo |
| `turn=...` | this relay, with a freshly minted credential |
| `requireapproval` | the director approves each guest |
| `scene` | the composited view for OBS |

### OBS side

- Add a Browser Source with the OBS scene link at 1920x1080.
- Turn on **Control audio via OBS** so the guest appears in the mixer.
- Send OBS Virtual Camera into the room so the guest sees the program.
- Ask guests to use Chrome and headphones.

## Verification

`./vdo/scripts/healthcheck.sh` checks the system from outside the host:

| Check | Expected | Means |
| --- | --- | --- |
| https-site | 200 | the front end is served with the site login |
| handshake-ws | 101 | `/ws` upgrades and is proxied |
| anonymous-401 | 401 | the instance is not public |
| bare-root-404 | 404 | the app root is not an entry point |
| operator-root-200 | 200 | the operator token opens the root |
| entry-push-200 | 200 | the publisher frame of the speedtest and check pages loads |
| entry-view-200 | 200 | the viewer frame loads |
| speedtest-200 | 200 | `/speedtest` resolves to `speedtest.html` |
| unknown-arg-404 | 404 | an unknown parameter does not open the app |
| source-link | present | the app page links to `RELAY_REPO_URL` at a full commit |
| source-txt-200 | 200 | `/SOURCE.txt` is served with the site login |
| source-txt-anon-401 | 401 | `/SOURCE.txt` is not public |
| source-txt-commit | match | `/SOURCE.txt` names the commit the Source link points to |
| icecast | 200 | Icecast still answers on port 8000 |
| services | active | coturn, vdo-signal, nginx, fail2ban, icecast2 |

It also prints the deployed commit and the days left on the certificate.

## Security model

### TURN credentials expire

coturn runs with `use-auth-secret`. The user name is `<unix-expiry>:<label>`
and the credential is `base64(hmac-sha1(static-auth-secret, username))`. coturn
rejects an expired user name (437) and a wrong credential (401). `total-quota`
and `user-quota` cap the number of relayed sessions.

### Handshake rate limits

nginx allows 8 requests per second per IP address on `/ws`, with a burst of 24
and 24 concurrent connections. Requests over the limit get 429, which is
logged.

### Bans refuse new connections only

fail2ban bans an IP address for 5 minutes after 12 responses of 429 within 60
seconds. The nftables rule matches `ct state new`, so a call that is already
connected keeps working when another person behind the same NAT gets the
address banned. Only new connections are refused.

### What is not protected

- Basic authentication controls access, not identity. The server cannot tell
  apart the people who know the site login.
- The handshake server relays messages for any room name and does not
  authenticate individual users. Rate limits and bans are the only per-client
  controls.
- A guest who joins can record their own side of the call.

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Guest link loads, camera never appears | browser permission, or Safari | ask for Chrome; open the link again |
| Guest connects, no audio in OBS | Browser Source audio is not routed | turn on **Control audio via OBS** |
| "Cannot complete allocation" | TURN unreachable, credential expired, or a `+` in an unencoded credential | make new links; check UDP 3478; see [Percent-encode the credential](#percent-encode-the-credential-in-turn) |
| `/ws` returns 429 | rate limit reached | wait a few seconds; look for a reconnect loop |
| Browser keeps asking for a login | wrong site password, or an OBS URL without the login | run the healthcheck; compare `VDO_SITE_PASSWORD` with what was last deployed |
| Everyone gets 401 after a deploy | the deploy rendered a different password | set `VDO_SITE_PASSWORD` in `.env.local` and redeploy |
| Operator URL returns 404 | `VDO_OPERATOR_TOKEN` changed without a redeploy, or a typo | redeploy; the healthcheck asserts `operator-root-200` |
| Site refuses the connection | the IP address is banned | on the host: `fail2ban-client status nginx-vdo-ws` |
| Guest video is black in OBS | the front end or a patch is broken | redeploy and read the `patch-frontend-*` lines in the output |
| A ban is reported, nothing is blocked | the fail2ban action failed | on the host: `nft list table inet f2b-vdo`; an empty set means no ban is in effect |
| Deploy refuses to start | uncommitted changes, or `HEAD` is not on `main` of the public repository | commit, land on `main`, then deploy |
| `source-link` fails | the front end was replaced without the patch | redeploy |
| Icecast is down | not caused by this system | use the radio runbook; do not change Icecast from here |

### Things that have caused trouble before

- fail2ban needs `backend = polling` for this jail. Ubuntu defaults to the
  systemd journal, which ignores `logpath`; the jail then reports zero failures
  forever.
- fail2ban's stock nftables action cannot express `ct state new`, and a derived
  action can fail while fail2ban still reports the address as banned. Bans go
  through `f2b-vdo-set.sh` for that reason.
- OBS on macOS renders some application captures black (Discord, some
  browsers). Use Window Capture for those sources.

## Incident response

| Situation | Action |
| --- | --- |
| A guest link leaked | rotate `TURN_STATIC_SECRET`, redeploy, update the TURN secret in ShowSignal, make new links |
| The site password leaked | `./vdo/scripts/set-site-password.sh '<new>'`, then update `.env.local` and ShowSignal |
| Someone floods `/ws` | confirm the ban; if it continues, lower the `limit_req` rate in `vdo/configs/nginx.vdo-limits.conf.tmpl` |
| A guest cannot connect at all | check that TURN is reachable before looking at the guest's network |
| The certificate expired | on the host: `certbot renew --nginx`, then run the healthcheck |
| The front end broke after an upgrade | revert the pin commit on `main` and redeploy |

## Known limits

- Signaling is not authenticated per user. The fix is a signed token that the
  handshake server verifies; nginx cannot do it.
- The site login is one shared credential. A room allowlist in nginx would be
  needed to restrict which rooms a person with the login can open.
- The front end is an upstream snapshot with two patches (the handshake server
  address and the Source link), not a fork. The pins move only by commit.
