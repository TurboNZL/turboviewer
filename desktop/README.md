# The computer's viewer

TurboViewer on youtube.com, drawn by egui in the page from the same screens as the phone app. Released 1 Jan 2027 in place of the old web screens, which stay in the extension (Settings, "Back to the old viewer", or Alt+Shift+C).

- `app/`: the page's program (WebAssembly) and `ext/`, its scripts. `host.js` starts it, `store.js` keeps history and settings in the same database the old screens use.
- `core/`, `screens/`, `egui-paint/`, `egui-kit/`, `screens.json`: **copies** for now, changed for the computer. Merge them with `native/` and the shared kit; until then a fix to one side is not in the other.
- Build: `node scripts/build.mjs --desk` (needs the `wasm32-unknown-unknown` target and `wasm-bindgen-cli` 0.2.131). `--zip`, as the release runs it, includes it.
- Not in it yet: notifications, plugins, casting, Twitch, Shorts like and comment, some emoji and scripts, screen readers.
- Alt+Shift+M shows pictures a second and the longest pause for each screen.
