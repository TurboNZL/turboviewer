// Lyrics from LRCLIB (https://lrclib.net), a free, open lyrics database that needs no key.
plugin({
  id: 'lrclib', name: 'LRCLIB', version: '1.0.0', api: 3, author: 'TurboNZL',
  description: 'Finds lyrics, timed to the song where LRCLIB has them.',
  sites: ['lrclib.net'],
  settings: [{ id: 'timed', kind: 'switch', name: 'Only timed lyrics', hint: 'Leaves out lyrics that cannot scroll along.', default: false }],
  can: {
    // ask: { artist, title, album?, duration? (seconds) } -> { synced, plain, instrumental, source } or null
    async lyrics(ask, host) {
      const words = (r) => !!((r.syncedLyrics || '').trim() || (r.plainLyrics || '').trim());
      const answer = (r) => {
        if (!r || typeof r !== 'object' || (!words(r) && !r.instrumental)) return null;
        const synced = (r.syncedLyrics || '').trim() ? r.syncedLyrics : null, plain = (r.plainLyrics || '').trim() ? r.plainLyrics : null;
        return host.settings.timed && !synced && !r.instrumental ? null : { synced, plain, instrumental: !!r.instrumental, source: 'LRCLIB' };
      };
      const get = async (path, q) => { try { const r = await host.fetch(`https://lrclib.net/api/${path}?${new URLSearchParams(q)}`); return r.ok ? await r.json() : null; } catch { return null; } };
      const song = { artist_name: ask.artist, track_name: ask.title }, one = { ...song };
      if (ask.album) one.album_name = ask.album;
      if (ask.duration > 0) one.duration = Math.round(ask.duration);
      const exact = await get('get', one);
      // LRCLIB also lists instrumental cuts under the same name: "instrumental" is the last resort, unless that is what was asked for
      const asked = /instrumental/i.test(ask.title), good = exact && (!exact.instrumental || asked);
      if (good && (exact.syncedLyrics || '').trim()) return answer(exact);
      const list = await get('search', song);
      if (!Array.isArray(list)) return answer(exact);
      const off = (r) => ask.duration ? Math.abs((r.duration || 0) - ask.duration) : 0, timed = (r) => (r.syncedLyrics ? 1 : 0);
      // lengths within 3 s count as the same recording: then the one with timing wins
      const best = list.filter((r) => r && (words(r) || (r.instrumental && asked))).sort((a, b) => Math.abs(off(a) - off(b)) <= 3 ? timed(b) - timed(a) || off(a) - off(b) : off(a) - off(b))[0];
      if (good && !(best && best.syncedLyrics)) return answer(exact);
      return best && !(ask.duration && best.duration && off(best) > 15) ? answer(best) : answer(exact);
    },
  },
});
