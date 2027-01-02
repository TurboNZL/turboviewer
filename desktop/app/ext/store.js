// The history and settings are the extension's own, the same the old viewer uses: nothing is moved or copied, so switching back loses nothing.
// Read once when the page starts. Written only as the difference from what was read: what the core never saw is never touched.
const KEYS = ['opens', 'nav', 'look', 'nativeLook', 'thumbs', 'channelPics', 'recordOff', 'device', 'account', 'pairedDevices', 'autoUpdate', 'askOff'];

const db = async (op, ...args) => {
  const r = await chrome.runtime.sendMessage({ type: 'db', op, args });
  if (!r?.ok) throw new Error(r?.error || 'no answer from the extension');
  return r.value;
};

let off = false;
/** Recording switched off in History: what the recorder sees is then not handed to the painter either. */
export const recordOff = () => off;

export async function read() {
  const watches = [];
  for (let off = 0; ; off += 5000) {
    const page = await db('watchesPage', off, 5000);
    for (const w of page.items) watches.push(w);
    if (!page.items.length || off + 5000 >= page.total) break;
  }
  const imports = (await db('getMeta', 'imports', [])) || [];
  const kept = {};
  for (const key of KEYS) {
    const value = await db('getMeta', key, null);
    if (value !== null && value !== undefined) kept[key] = value;
  }
  // the first time: the colour chosen in the old viewer comes along, as it did in the phone app
  const old = kept.nativeLook ? null : await db('getMeta', 'appearance', null);
  if (old?.theme) kept.nativeLook = { style: 'liquid', palette: old.theme, follow: false };
  off = !!kept.recordOff;
  return { watches, imports, kept };
}

let base = null, baseImports = '', queue = Promise.resolve();
/** A watch the recorder made while this page is open: the store has it already, and the core now holds it too. */
export const known = (id) => { base?.set(id, null); };

async function write(one, open) {
  if (one.loaded) return;
  if (one.baseline) {
    base = new Map((one.baseline.watches || []).map((w) => [w.id, JSON.stringify(w)]));
    baseImports = JSON.stringify(one.baseline.imports || []);
    return;
  }
  if (one.open) { await open(one.open); return; }
  if (one.kept) {
    for (const [key, value] of Object.entries(one.kept)) await db('setMeta', key, value);
    if (one.kept.look) await chrome.runtime.sendMessage({ type: 'look-changed' });
    return;
  }
  const h = one.history;
  if (!base || !Array.isArray(h?.watches)) return;
  const next = new Map(h.watches.map((w) => [w.id, JSON.stringify(w)]));
  const changed = h.watches.filter((w) => base.get(w.id) !== next.get(w.id));
  const removed = [...base.keys()].filter((id) => !next.has(id));
  for (let i = 0; i < changed.length; i += 2000) await db('putWatches', changed.slice(i, i + 2000));
  for (let i = 0; i < removed.length; i += 2000) await db('removeWatches', removed.slice(i, i + 2000));
  const imports = JSON.stringify(h.imports || []);
  if (imports !== baseImports) await db('setMeta', 'imports', h.imports || []);
  base = next;
  baseImports = imports;
  if (changed.length || removed.length) await chrome.runtime.sendMessage({ type: 'mirror-soon' });
}

/** What the painter hands over to be kept, in the order it was made. */
export function keep(text, open, failed) {
  for (const one of JSON.parse(text)) {
    if (one.kept && 'recordOff' in one.kept) off = !!one.kept.recordOff;
    queue = queue.then(() => write(one, open)).catch(failed);
  }
}
