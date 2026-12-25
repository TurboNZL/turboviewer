# Plugins, version 3

One JavaScript file runs the same on a phone, a computer and a server. This crate is the engine every TurboSuite app embeds; it knows nothing of TurboViewer. `../../plugins/v3/` has the first two (LRCLIB, Genius).

```js
plugin({
  id: 'lrclib', name: 'LRCLIB', version: '1.0.0', api: 3,
  sites: ['lrclib.net'],                       // all it may reach; the app shows this before installing. '*.example.com' is every name under it
  settings: [{ id: 'timed', kind: 'switch', name: 'Only timed lyrics', default: false }],  // switch, text, secret, choice, number: the app draws them
  can: { async lyrics(ask, host) { … } },      // what it does, by name
});
```

- `host.fetch(url, { method, headers, body })` (ok, status, headers.get, text(), json()), `host.wait(ms)`, `host.store.get/set` (256 KB, kept by the app), `host.settings`, `host.app`, `host.log`. `URLSearchParams` is there; no page, no files, no other network.
- What an app can ask so far: `lyrics` {artist, title, album?, duration?} gives {synced, plain, instrumental, source} or null; `songPage` {title, artists} gives {url, title, artist, sure} or null; `searchPage` gives {url}.
- The engine checks each address and each redirect: https, a named site, no port. It stops a plugin after 5 s of its own work, 60 s in all, 48 MB or 40 requests. The app stays up and the plugin can be asked again.
- The app fetches (`Host`), so the engine opens no connection. The `net` feature has a ready one for programs without their own.
- Try one: `cargo run -p turbo-plugins --features net --example ask -- ../plugins/v3/lrclib.js lyrics '{"artist":"…","title":"…"}'`

Pages and toolbars that change an app's own web page stay version 2 (docs/development/PLUGINS.md); a native app draws its own.
