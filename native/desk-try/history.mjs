// A made-up history for the try-out (test/fixtures/synth.mjs): node native/desk-try/history.mjs > native/desk-try/history.json
import { synth } from '../../test/fixtures/synth.mjs';
const now = Date.UTC(2026, 11, 29, 9);
process.stdout.write(JSON.stringify(synth({ now }).exact.filter((w) => w.ts < now).slice(-900)));
