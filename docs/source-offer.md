# Source offer

VDO.Ninja and its handshake server are licensed under AGPL-3.0. Section 13 of
that licence requires a modified version that people use over a network to
offer those people its source. The video relay deploys modified upstream code
(the patches in `vdo/scripts/`), so each deployment carries the offer itself.

## What a deployment shows

- **Source link.** `vdo/scripts/patch-frontend-source.mjs` adds a small
  fixed-position link labelled **Source** to the bottom-left corner of the
  front end's `index.html`. It points to
  `<RELAY_REPO_URL>/tree/<commit>`, where the commit is the one that was
  deployed.
- **`/SOURCE.txt`.** nginx serves a text file with the same repository URL and
  commit, the upstream repositories at their deployed commits, and the list of
  patches. It is rendered from `vdo/configs/SOURCE.txt.tmpl`.

Both are behind the site login, like the rest of the site, so they reach
exactly the people who can use the app. The repository they point to is public.

The Source link is hidden in two cases: when the page runs as an OBS Browser
Source, and when it is opened as a scene link (`?scene` or `?scn`). Those views
are composited into the program picture, where a link cannot be followed and
would appear in the broadcast. Guest, director, and viewer pages show it.

## Why the linked commit is the deployed code

The repository commit fixes everything that is deployed:

- the config templates, scripts, and patches are files in the commit;
- the upstream commits are pinned in `vdo/pins.env`, which is part of the
  commit, and the scripts stop when an env file sets a pin to another value.

`vdo/scripts/deploy-remote.sh` enforces the rest before it contacts the host:

1. It refuses to deploy when the working tree has uncommitted or untracked
   changes.
2. It fetches `main` from `RELAY_REPO_URL` and refuses to deploy when `HEAD` is
   not an ancestor of it. A commit that exists only locally, or only on a
   branch that will be deleted after a squash merge, would leave the Source
   link pointing at nothing.

It then passes the commit to the config renderer and to the installer on the
host. `vdo/scripts/healthcheck.sh` asserts that the app page carries the link,
that the link points to `RELAY_REPO_URL` at a full commit, and that
`/SOURCE.txt` names the same commit.

## Deploying from a fork

Set `RELAY_REPO_URL` to the public URL of your fork. The Source link and
`/SOURCE.txt` then point to your repository, and the deploy checks your `main`.
The URL has to be an `https` URL with no query string or fragment, and the
repository has to be readable without credentials, or the people using your
deployment cannot follow the link.

If you change an upstream pin, change it in `vdo/pins.env` and in `NOTICE` in
the same commit.
