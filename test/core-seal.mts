import { execFileSync } from 'node:child_process';
import { makeBackup, seal, unseal } from '../src/core/backup.ts';
const w = { id: 'a', ts: 5, ms: 6, exact: true, videoId: 'v', title: 'é', channel: 'C', channelId: null, kind: 'video', length: null, reached: null, source: 'extension', device: null } as never;
const ask = (lines: [string, unknown][]) => execFileSync(process.argv[2]!, { input: lines.map(([n, a]) => n + '\t' + JSON.stringify(a)).join('\n') + '\n' }).toString().trim().split('\n').map((l) => JSON.parse(l));
const s = JSON.stringify(await seal(makeBackup([w], 1), 'pass é'));
const [, r, wrong, out] = ask([['load', { watches: [] }], ['restore', { text: s, pass: 'pass é' }], ['restore', { text: s, pass: 'no' }], ['backup', { pass: 'x', now: 9 }]]);
const back = await unseal(out, 'x') as { watches: unknown[]; exportedAt: number };
if (r.added !== 1 || !/Wrong passphrase/.test(wrong.error) || JSON.stringify(back.watches) !== JSON.stringify([w]) || back.exportedAt !== 9) throw new Error('sealed backups do not cross: ' + JSON.stringify([r, wrong, back]));
console.log('sealed backups cross both ways');
