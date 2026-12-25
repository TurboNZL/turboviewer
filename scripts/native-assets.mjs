#!/usr/bin/env node
// What the native app takes from the web build: only the scripts that run inside YouTube's and Twitch's own pages. Run after scripts/build.mjs.
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
rmSync('dist/native-assets', { recursive: true, force: true }); mkdirSync('dist/native-assets/web', { recursive: true });
for (const f of ['adblock.js', 'meta.js', 'native.js', 'content-android.js', 'twitch-android.js']) copyFileSync(`dist/android-assets/web/${f}`, `dist/native-assets/web/${f}`);
