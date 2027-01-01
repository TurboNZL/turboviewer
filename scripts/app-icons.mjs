#!/usr/bin/env node
// The app's icon files from the owner's artwork (branding/viewer.svg with its dark tile, branding/viewer-mark.svg without): node scripts/app-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const PINK = '#f0479c', TILE = '#141518';
const tile = readFileSync('branding/viewer.svg', 'utf8'), mark = readFileSync('branding/viewer-mark.svg', 'utf8');
const paths = [...mark.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
const [, tx, ty, s] = /translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)/.exec(mark);
if (paths.length !== 2) throw new Error('the mark is no longer a ring and an eye: change this script');

writeFileSync('extension/icons/icon.svg', tile);
writeFileSync('extension/icons/symbol.svg', mark.replaceAll('currentColor', PINK));
writeFileSync('extension/icons/icon-mono.svg', mark);

// the mark as Android paths: placed with (x, y, scale) on the 100-wide artwork's coordinates
const vector = (x, y, k, colour) => `<group android:translateX="${x}" android:translateY="${y}" android:scaleX="${k}" android:scaleY="${k}">
        <path android:fillColor="${colour}" android:fillType="evenOdd" android:pathData="${paths[0]}" />
        <group android:translateX="${tx}" android:translateY="${ty}" android:scaleX="${s}" android:scaleY="${s}">
            <path android:fillColor="${colour}" android:fillType="evenOdd" android:pathData="${paths[1]}" />
        </group>
    </group>`;
const drawable = (size, view, body) => `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="${size}dp" android:height="${size}dp" android:viewportWidth="${view}" android:viewportHeight="${view}">\n    ${body}\n</vector>\n`;
const res = 'android/app/src/main/res';
writeFileSync(`${res}/drawable/ic_launcher_foreground.xml`, drawable(108, 108, vector(18, 18, 0.72, PINK)));
writeFileSync(`${res}/drawable/ic_stat_turboviewer.xml`, drawable(24, 87, vector(-6, -9, 1, '#ffffff')));
writeFileSync(`${res}/values/colors.xml`, readFileSync(`${res}/values/colors.xml`, 'utf8').replace(/(name="ic_launcher_background">)#[0-9a-fA-F]+/, `$1${TILE}`));
// the corner badge of the YouTube and Twitch entries
for (const name of ['ic_entry_youtube_fg', 'ic_entry_twitch_fg']) {
  const file = `${res}/drawable/${name}.xml`, text = readFileSync(file, 'utf8');
  const at = text.indexOf('    <path android:fillColor="#101015"'), made = text.indexOf('    <!-- badge -->');
  const keep = text.slice(0, made >= 0 ? made : at);
  writeFileSync(file, `${keep}    <!-- badge -->\n    <path android:fillColor="${TILE}" android:pathData="M63,72a9,9 0 1,0 18,0a9,9 0 1,0 -18,0Z" />\n    ${vector(64.6, 64.1, 0.15, PINK)}\n</vector>\n`);
}

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ?? '/usr/lib/node_modules/playwright');
const browser = await chromium.launch({ channel: 'chromium', headless: true }), page = await browser.newPage();
// small sizes drop the tile, as before: the mark alone reads better
for (const [size, svg] of [[16, mark], [32, mark], [48, mark], [128, tile], [512, tile]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;color:${PINK}}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  writeFileSync(`extension/icons/icon-${size}.png`, await page.screenshot({ omitBackground: true }));
}
await browser.close();
console.log('icons written');
