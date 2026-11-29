# Chat relay

Nothing is deployed from this directory yet.

It will hold ShowSignal's own audience chat service, built on
[Social Stream Ninja](https://github.com/steveseguin/social_stream) and hosted
at `chat.showsignal.app` for paying customers (ShowSignal issue #147). The
ShowSignal-designed chat pages, overlays and any scripts injected into the
upstream pages live here, in this public repository, under the upstream
licence.

ShowSignal connects to a chat service by configuration. A show can use this
hosted service, the public Social Stream service, or one the user runs
themselves.

Social Stream Ninja is licensed under GPL-3.0. When the deployment lands, its
pinned commit goes into [`NOTICE`](../NOTICE) with every change made to it.
