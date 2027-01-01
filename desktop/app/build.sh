#!/bin/sh
# The computer's viewer for the extension: `sh build.sh <folder>` writes desk-view.js and desk-view_bg.wasm there (needs wasm-bindgen 0.2.131).
set -e
out=$(mkdir -p "${1:-dist}" && cd "${1:-dist}" && pwd)
cd "$(dirname "$0")"
cargo build --release --target wasm32-unknown-unknown
wasm-bindgen --target web --no-typescript --out-dir "$out" --out-name desk-view target/wasm32-unknown-unknown/release/tv-desk.wasm
