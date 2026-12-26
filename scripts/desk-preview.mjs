// Pictures of the computer's screens with made-up data: node scripts/desk-preview.mjs <folder> (SCALE=2 for pictures a person will see, UI/THEME for other looks)
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { synth } from '../test/fixtures/synth.mjs';
const { chromium } = createRequire('/usr/lib/node_modules/')('playwright');
const out = resolve(process.argv[2] ?? 'dist/desk-preview'), now = Date.UTC(2026, 11, 9, 20); mkdirSync(out, { recursive: true });
const made = synth({ now }), ask = (l) => l.map(([n, a]) => `${n}\t${JSON.stringify(a)}`).join('\n') + '\n';
const run = spawnSync('cargo', ['run', '-q', '--release', '-p', 'tv-core', '--example', 'ask'], { cwd: 'native', input: ask([['load', { watches: made.exact.filter((w) => w.ts <= now), tz: [[0, 0]] }], ['screen', { name: 'stats', now, kept: {}, app: {} }]]), maxBuffer: 1 << 28 });
if (run.status) throw new Error(String(run.stderr)); const [loaded, stats] = String(run.stdout).trim().split('\n'); console.log(loaded);
await build({ entryPoints: ['src/desk/preview.ts'], bundle: true, format: 'esm', outfile: `${out}/preview.js`, logLevel: 'error' });
writeFileSync(`${out}/index.html`, `<!doctype html><meta charset="utf-8"><title>Preview</title><style>html,body{margin:0;min-height:100%}${readFileSync('node_modules/turbothemes/dist/base.css', 'utf8')}\n${readFileSync('src/desk/desk.css', 'utf8')}</style><body><script>STATS=${stats.replaceAll('<', '\\u003c')}</script><script type="module">${readFileSync(`${out}/preview.js`, 'utf8').replaceAll('</script', '<\\/script')}</script>`);
const W = +(process.env.W ?? 1720), H = +(process.env.H ?? 1000);
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.SCALE ?? 1) });
p.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
// the history's videos do not exist: their pictures are drawn, YouTube is not asked
let drawn = 0; await p.route(/ytimg/, (r) => { const h = (drawn++ * 47) % 360; return r.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 36"><rect width="64" height="36" fill="hsl(${h} 45% 28%)"/><circle cx="${16 + h % 32}" cy="15" r="6" fill="hsl(${h + 40} 80% 75%)"/><path d="M0 26 18 18 36 28 64 20V36H0z" fill="hsl(${h} 50% 14%)"/></svg>` }); });
for (const [name, q, full] of [['home', 'screen=home'], ['watch', 'screen=watch'], ['comments', 'screen=watch&comments'], ['stats', 'screen=stats', true]]) {
  if (full) await p.setViewportSize({ width: W, height: 1230 });
  await p.goto(`file://${out}/index.html?${q}&ui=${process.env.UI ?? 'liquid'}&theme=${process.env.THEME ?? 'blue'}`); await p.waitForTimeout(900); await p.screenshot({ path: `${out}/${name}.png`, }); if (full) await p.setViewportSize({ width: W, height: H });
}
await b.close();
