// Bundles the extension into dist/extension (load that folder as an unpacked extension) and zips it for releases.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const out = 'dist/extension';
rmSync('dist', { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const common = { bundle: true, minify: false, target: 'es2022', sourcemap: false, legalComments: 'none', logLevel: 'info' };
await build({ ...common, entryPoints: { background: 'src/extension/background.ts', stats: 'src/extension/stats.ts' }, outdir: out, format: 'iife' });
await build({ ...common, entryPoints: { content: 'src/extension/content.ts' }, outdir: out, format: 'iife' });
cpSync('src/extension/stats.html', `${out}/stats.html`);
cpSync('src/extension/stats.css', `${out}/stats.css`);
cpSync('extension/rules.json', `${out}/rules.json`);
cpSync('extension/icons', `${out}/icons`, { recursive: true });
const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
manifest.version = process.env.TV_VERSION ?? pkg.version;
writeFileSync(`${out}/manifest.json`, JSON.stringify(manifest, null, 2));
if (process.argv.includes('--zip')) {
  const name = `turboviewer-${manifest.version}-extension.zip`;
  execFileSync('zip', ['-qr', `../${name}`, '.'], { cwd: out });
  console.log(`dist/${name}`);
}
