// The extension as a test version that lives beside the released one: its own name, extension id, helper entry and data, and it is never offered a release.
// Run after build.mjs (TV_VERSION set), with native/helper-bin filled: node scripts/tryout.mjs  ->  dist/turboviewer-test-<system>.tar.gz and dist/install-test.sh or .ps1
// It goes on TurboNZL/turboui's releases, never on this repository's.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA6RQOo+GihZ4sEQ/ZP17PGyMyW8C3eO1RaN2nuR8A5rTHWVy40646efi2r6cjs/rTvdAh7CPcH44i86+DgYzRsRBWxd/tJxUS/SPg2UxpUCrloYhURjO8duaUEwLDvrEbCYpBqi6VcGEOENDi7/pzOmhJM2AXkLigOugdzBTsqjgTYBYALTOMeg4Id/5ugA/6M11dwE+qWJNvQ+OkSRBSsNpKFEWvA5qjkqwD9uQdQVXnn3YdThu4aW4Pl/SNDVcg0hv3LVLOk89jHGZJMEGTOQyxIgF+AqF3gtkrYQ+cQ0gvX3VMnx8r+UxJp/a4Vol5PGzDYDA0rpIlEAetPyRFUwIDAQAB'; // the public half; the other was never kept
const HOST = 'com.turbonzl.turboviewer', from = 'dist/extension', out = 'dist/tryout';
const idOf = (key) => [...createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
const built = [['linux', 'turboviewer-helper', 'install.sh'], ['windows', 'turboviewer-helper.exe', 'install.ps1']].filter(([, f]) => existsSync(`${from}/native/${f}`));
if (!built.length) throw new Error('No helper in the build: put helper.yml\'s programs in native/helper-bin first.');
rmSync(out, { recursive: true, force: true }); cpSync(from, out, { recursive: true });
const man = JSON.parse(readFileSync(`${out}/manifest.json`, 'utf8')), was = idOf(man.key), id = idOf(KEY);
man.name = 'TurboViewer test'; man.key = KEY; writeFileSync(`${out}/manifest.json`, JSON.stringify(man, null, 2));
let hosts = 0, ids = 0;
for (const f of readdirSync(out).filter((x) => /\.(js|json)$/.test(x) && x !== 'manifest.json')) {
  const t = readFileSync(`${out}/${f}`, 'utf8'); hosts += t.split(HOST).length - 1; ids += t.split(was).length - 1;
  writeFileSync(`${out}/${f}`, t.replaceAll(HOST, HOST + '_test').replaceAll(was, id));
}
if (!hosts || !ids) throw new Error(`The names to change were not found (${hosts} helper, ${ids} id).`);
for (const [os, helper, script] of built) {
  rmSync(`${out}/native`, { recursive: true, force: true }); cpSync(`${from}/native/${helper}`, `${out}/native/${helper}`);
  execFileSync('tar', ['-czf', `dist/turboviewer-test-${os}.tar.gz`, '-C', out, '.']);
  writeFileSync(`dist/${script.replace('.', '-test.')}`, readFileSync(`extension/tryout/${script}`, 'utf8').replaceAll('@ID@', id).replaceAll('@TAG@', process.env.TAG ?? 'turboviewer-desktop-1'));
}
console.log(`${man.name} ${man.version} ${id}: ${built.map((b) => b[0]).join(', ')}`);
