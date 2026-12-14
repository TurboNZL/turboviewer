// Copies the packaged plugins (plugin.json + the built index.js) from a turboengine-extras checkout into plugins/packaged/, and
// records which commit they came from. A browser extension may only run code inside its own package, so the plugins TurboViewer
// offers ship inside it (src/plugins/host.ts). Usage: node scripts/sync-plugins.mjs <turboengine-extras checkout>
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const extras = process.argv[2];
if (!extras) { console.error('usage: node scripts/sync-plugins.mjs <turboengine-extras checkout>'); process.exit(1); }
const ref = execFileSync('git', ['-C', extras, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
const sources = JSON.parse(readFileSync('plugins/packaged/sources.json', 'utf8'));
for (const p of sources.plugins) {
  const from = join(extras, p.path), to = join('plugins/packaged', p.folder);
  mkdirSync(to, { recursive: true });
  for (const f of ['plugin.json', 'index.js']) copyFileSync(join(from, f), join(to, f));
  p.ref = ref;
  console.log(`${p.folder}: ${JSON.parse(readFileSync(join(to, 'plugin.json'), 'utf8')).version} from ${p.path} @ ${ref}`);
}
writeFileSync('plugins/packaged/sources.json', `${JSON.stringify(sources, null, 2)}\n`);
