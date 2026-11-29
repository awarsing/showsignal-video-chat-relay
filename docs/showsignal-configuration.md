# ShowSignal configuration

ShowSignal connects to the video relay through settings stored on each show. It
contains no VDO.Ninja code and makes no assumption about which relay it talks
to. This page maps the relay's settings to the fields in a show's **Guest
video** section.

| ShowSignal field | Value for this deployment | Relay setting it comes from |
| --- | --- | --- |
| VDO.Ninja address | `https://vdo.showsignal.app` | `VDO_HOSTNAME` |
| TURN host | `vdo.showsignal.app`, or the host's public IP address | the host that runs coturn |
| TURN port | `3478` | `TURN_PORT` |
| TURN secret | the secret value | `TURN_STATIC_SECRET` |
| Site login, user | `vdo` | `VDO_SITE_USER` |
| Site login, password | the password value | `VDO_SITE_PASSWORD` |

**OBS Browser Source name** and **Link lifetime (hours)** in the same section
are ShowSignal's own settings and have no counterpart on the relay.

ShowSignal keeps the TURN secret and the site login in the macOS Keychain. The
relay's operator keeps the same values in the workspace `.env.local`. When one
of them is rotated on the relay, enter the new value in every show that uses
the relay.

## What ShowSignal does with them

For an episode of a configured show, ShowSignal makes three links to the relay:

```text
guest     <base>/?room=<room>&oab=128&proaudio&turn=...
director  <base>/?director=<room>&requireapproval&turn=...
OBS       https://<user>:<password>@<host>/?scene&room=<room>&turn=...
```

It mints the TURN credential in each link from the TURN secret, with the same
algorithm coturn checks: the user name is `<unix-expiry>:<label>` and the
credential is `base64(hmac-sha1(secret, username))`, percent-encoded in the
link. The relay's nginx accepts all three links, because `room` and `director`
are entry parameters.

## Pointing a show at another relay

Any VDO.Ninja deployment with a coturn relay that uses `use-auth-secret` works.
Enter its address, TURN host, port, and secret. Leave the site login empty when
that relay has none.

## Chat

The chat relay is not built yet. `chat.showsignal.app` is reserved for it; see
[`chat/README.md`](../chat/README.md).
