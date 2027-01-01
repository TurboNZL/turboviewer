#!/bin/sh
# The test extension in native/desk-try/dist-ext. Run `pnpm build` at the top first (main-desk.js comes from it).
set -e
cd "$(dirname "$0")/.."
sh build.sh
rm -rf dist-ext && mkdir dist-ext
cp ext/manifest.json ext/host.js ../../dist/extension/main-desk.js ../../extension/meta.js ../../extension/ads-rules.json ../../android/app/src/main/assets/adblock.js dist/tv-desk-try.js dist/tv-desk-try_bg.wasm dist-ext/
../../node_modules/.bin/esbuild ext/talk.ts --bundle --format=iife --outfile=dist-ext/talk.js --log-level=warning
node ext/record.build.mjs
../../node_modules/.bin/esbuild ext/acts.ts --bundle --format=iife --outfile=dist-ext/acts.js --log-level=warning
