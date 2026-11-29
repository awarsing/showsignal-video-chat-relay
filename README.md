# ShowSignal video and chat relay

Relay services for [ShowSignal](https://showsignal.app): the VDO.Ninja
deployment that carries guest video, and the Social Stream deployment that
will carry audience chat. Three Things Media runs them as the hosted option for
paying ShowSignal customers; anyone can run their own from this repository.

ShowSignal contains no VDO.Ninja or Social Stream code. A show points at a
relay through its settings (an address, a TURN host, and credentials): this
hosted service, the public upstream service, or a relay the user runs. Every
change to the upstream code, including ShowSignal-designed pages and injected
scripts, lives in this public repository under the upstream licences.

| Directory | Contents | Status |
| --- | --- | --- |
| [`vdo/`](vdo/) | VDO.Ninja front end, handshake server, and coturn TURN relay behind nginx | deploys to `vdo.showsignal.app` |
| [`chat/`](chat/) | Social Stream deployment | not built yet; `chat.showsignal.app` is reserved |
| [`docs/`](docs/) | How ShowSignal connects, and how the source offer works | |

## Thanks

This relay exists because of Steve Seguin's work. He wrote
[VDO.Ninja](https://github.com/steveseguin/vdo.ninja) and
[Social Stream Ninja](https://github.com/steveseguin/social_stream) and has
kept them free and open source for years. Because of that, a small show can
bring remote guests and audience chat into OBS without paying for a studio
service, and projects like this one can build on his code in the open.

Thank you, Steve, for building this software and for sharing it with the
open source community.

If these tools help you, consider
[supporting his work](https://github.com/sponsors/steveseguin). ShowSignal and
Three Things Media are not affiliated with or endorsed by Steve Seguin or
VDO.Ninja.

## Deploy the video relay

The operator runbook is [`vdo/docs/runbook.md`](vdo/docs/runbook.md). In short:

1. Set the keys listed in [`.env.example`](.env.example) in the workspace
   `.env.local` at the platform checkout root, or in a `.env` at the root of
   this repository. Neither file is committed.
2. Check out a commit that is on `main` of the public repository, with a clean
   working tree.
3. Run:

```bash
./vdo/scripts/deploy-remote.sh
./vdo/scripts/healthcheck.sh
```

`VDO_HOSTNAME`, `VDO_LE_EMAIL`, `TURN_REALM`, the SSH target, and every
credential have no default. A script stops and names the key when one is
missing.

## What the deploy keeps in place

- The whole site, including the handshake endpoint, is behind a shared site
  login (HTTP Basic).
- The bare app root returns 404. The app opens only for a link that carries an
  entry parameter, or for the operator token.
- Requests to the handshake endpoint are rate limited, and fail2ban bans an
  address that keeps hitting the limit. A ban refuses new connections only, so
  a call in progress is not cut off.
- TURN credentials are derived from a secret and expire.
- Icecast on port 8000 of the same host is never changed, and the healthcheck
  confirms it still answers.

## Licence and source offer

VDO.Ninja and its handshake server are licensed under AGPL-3.0, and so is
everything in this repository, patches included. The text is in
[`LICENSE`](LICENSE); [`NOTICE`](NOTICE) lists the upstream components, their
licences, and the pinned commits. Social Stream, which the chat relay will use,
is licensed under GPL-3.0.

A deployment made from this repository shows a **Source** link in the front end
that opens the repository at the deployed commit, and serves the same
information at `/SOURCE.txt`. [`docs/source-offer.md`](docs/source-offer.md)
explains how, and what to set when you deploy from a fork.

## Development

The repository has no dependencies to install. Its checks run through the Three
Things Media platform's local quality gate, which needs the platform checkout:

```bash
pnpm run check     # fast gate: format, lint, shell and JavaScript syntax, types, tests
pnpm run quality   # full gate, required before landing a change
```

The tests run the shell scripts against an isolated copy of `vdo/` with fixture
settings and stand-ins for `ssh`, `scp`, and `curl`. They do not read the
workspace `.env.local` and do not contact a host.
