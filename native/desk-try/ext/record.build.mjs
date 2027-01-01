// Only the recorder out of content.ts: what it imports to restyle YouTube's page adds listeners of its own, so those load as nothing.
import { build } from '../../../node_modules/esbuild/lib/main.js';
await build({
  entryPoints: ['ext/record.ts'], bundle: true, format: 'iife', outfile: 'dist-ext/record.js', logLevel: 'warning',
  plugins: [{ name: 'only-the-recorder', setup(b) { b.onLoad({ filter: /src[\\/]extension[\\/](page-look|tv-off|embed|desktop-own)\.ts$/ }, () => ({ contents: 'export const applyLook = () => {}, desktopOwn = () => {}, watchDesktopOwn = () => {}, tvOff = false, embed = false;', loader: 'js' })); } }],
});
