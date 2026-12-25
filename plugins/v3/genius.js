// Finds a song's page on Genius (https://genius.com), which holds its lyrics and what they mean. Opens pages; copies nothing from them.
const plain = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/\s*[([](?:feat|ft|featuring|with)\b[^)\]]*[)\]]/g, '').replace(/\s+(?:feat|ft)\.? .*$/, '').replace(/['’`"“”.]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const slug = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/['’`"“”.]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const bare = (t) => String(t || '').replace(/\s*[([](?:feat|ft|featuring|with)\b[^)\]]*[)\]]/i, '').replace(/\s+(?:feat|ft)\.? .*$/i, '').trim() || t;
plugin({
  id: 'genius', name: 'Genius', version: '1.0.0', api: 3, author: 'TurboNZL',
  description: 'Finds a song on Genius and opens its page.',
  sites: ['genius.com'],
  can: {
    // ask: { title, artists: [lead, ...other names] } -> { url, title, artist, sure } or null. sure: false is an address made from the names, not checked
    async songPage(ask, host) {
      const names = (ask.artists || []).filter(Boolean); if (!names.length || !ask.title) return null;
      const guess = () => { const s = `${slug(names[0])}-${slug(bare(ask.title))}-lyrics`.replace(/-+/g, '-').toLowerCase(); return { url: `https://genius.com/${s[0].toUpperCase()}${s.slice(1)}`, title: ask.title, artist: names[0], sure: false }; };
      const r = await host.fetch(`https://genius.com/api/search/song?${new URLSearchParams({ q: `${names[0]} ${bare(ask.title)}`, per_page: 8 })}`, { headers: { Accept: 'application/json' } });
      if (!r.ok) { host.log('Genius answered', r.status); return guess(); }
      const hits = ((await r.json()).response || {}).sections || [], who = new Set(names.map(plain));
      for (const h of hits.flatMap((s) => s.hits || [])) {
        const x = h.result; if (!x || !x.url || (h.type && h.type !== 'song')) continue;
        const by = (x.primary_artist || {}).name || '';
        if (plain(x.title) === plain(ask.title) && who.has(plain(by)) && /^https:\/\/genius\.com\/[^/]+-lyrics$/.test(x.url)) return { url: x.url, title: x.title, artist: by, sure: true };
      }
      return null;
    },
    // the search page in the browser, for a song that was not found
    async searchPage(ask) { return { url: `https://genius.com/search?q=${encodeURIComponent(`${(ask.artists || [])[0] || ''} ${bare(ask.title)}`.trim())}` }; },
  },
});
