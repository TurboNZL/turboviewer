#!/usr/bin/env node
// Lucide's icons (ISC) as Android drawables for the native app, the ones the kit does not bring: node scripts/native-icons.mjs <folder of lucide-react>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const lucide = process.argv[2], out = 'native/android/app/src/main/res/drawable', kit = 'native/android/app/src/kit/res/drawable';
const names = ['play', 'pause', 'square-play', 'circle-user-round', 'chart-column', 'bell', 'search', 'x', 'heart', 'message-circle', 'share-2', 'volume-2', 'volume-x', 'maximize', 'minimize', 'captions', 'gauge', 'skip-forward', 'history', 'clock', 'list-video', 'users', 'radio', 'tv', 'qr-code', 'plus', 'refresh-cw', 'rss', 'film', 'ellipsis-vertical', 'ban', 'external-link', 'copy', 'database', 'palette', 'puzzle', 'smartphone', 'send', 'log-in', 'chevron-right', 'save', 'upload', 'thumbs-up', 'reply', 'smile', 'shield', 'picture-in-picture-2', 'filter', 'circle-help', 'flame', 'calendar', 'list-plus', 'eye-off', 'user-round'];
const n = (v) => Number(v ?? 0);
// "22 3 2 3" or "22,3 2,3": the corners in pairs
const corners = (points) => 'M' + points.trim().split(/[\s,]+/).reduce((l, x, i) => (i % 2 ? l[l.length - 1] += ',' + x : l.push(x), l), []).join('L');
const paths = {
  path: (a) => a.d,
  circle: ({ cx, cy, r }) => `M${n(cx) - n(r)},${cy}a${r},${r} 0 1,0 ${2 * n(r)},0a${r},${r} 0 1,0 ${-2 * n(r)},0z`,
  ellipse: ({ cx, cy, rx, ry }) => `M${n(cx) - n(rx)},${cy}a${rx},${ry} 0 1,0 ${2 * n(rx)},0a${rx},${ry} 0 1,0 ${-2 * n(rx)},0z`,
  line: ({ x1, y1, x2, y2 }) => `M${x1},${y1}L${x2},${y2}`,
  polyline: ({ points }) => corners(points),
  polygon: ({ points }) => corners(points) + 'z',
  rect: ({ x, y, width: w, height: h, rx }) => { const r = n(rx); return `M${n(x) + r},${n(y)}h${w - 2 * r}a${r},${r} 0 0,1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0,1 ${-r},${r}h${-(w - 2 * r)}a${r},${r} 0 0,1 ${-r},${-r}v${-(h - 2 * r)}a${r},${r} 0 0,1 ${r},${-r}z`; },
};
mkdirSync(out, { recursive: true });
let made = 0;
for (const name of names) {
  const file = `ic_l_${name.replaceAll('-', '_')}.xml`;
  if (existsSync(join(kit, file))) continue;
  const src = readFileSync(join(lucide, `dist/esm/icons/${name}.js`), 'utf8');
  const nodes = new Function(`return ${/createLucideIcon\("[^"]+", (\[[\s\S]*\])\);/.exec(src)[1]}`)();
  const fill = name === 'play' || name === 'pause' ? ' android:fillColor="#FF000000"' : '';
  const body = nodes.map(([tag, a]) => `    <path android:pathData="${paths[tag](a)}"${fill} android:strokeColor="#FF000000" android:strokeWidth="2" android:strokeLineCap="round" android:strokeLineJoin="round" />`).join('\n');
  writeFileSync(join(out, file), `<!-- lucide "${name}" (ISC), made by scripts/native-icons.mjs -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">\n${body}\n</vector>\n`); made++;
}
console.log(`${made} icons`);
