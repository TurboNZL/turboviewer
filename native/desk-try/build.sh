#!/bin/sh
# The try-out as a web page in native/desk-try/dist (needs wasm-bindgen 0.2.131).
set -e
cd "$(dirname "$0")"
node history.mjs > history.json
cargo build --release --target wasm32-unknown-unknown
rm -rf dist
wasm-bindgen --target web --no-typescript --out-dir dist target/wasm32-unknown-unknown/release/tv-desk-try.wasm
cp index.html dist/
