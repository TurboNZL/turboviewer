# The Rust core

`core/` holds TurboViewer's rules (stats, insights, filters, Takeout, imported files, profiles, repairs, backups, linked devices) for the native Android app and the computer's helper. The extension keeps its TypeScript in `src/core` until the helper takes over.

- The host owns storage and the clock. It gives the core the history once (`load`), then asks by name: `call("stats", {filter, now})`. What changed comes back as `changed`, `removed` and `imports`, for the host to write down.
- Local time comes from the host as a table of offsets (`tz`), so an answer is the same on a phone, a computer and in a test.
- `test/vectors.test.ts` writes down the TypeScript's answers for a made-up history (`UPDATE_VECTORS=1` after a deliberate change); `core/tests/vectors.rs` has to give the same ones.
- `test/core-seal.mts <ask binary>` checks that sealed backups open both ways.
