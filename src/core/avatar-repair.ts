import { safeAvatar, type Watch } from './model.ts';

/** Takeout gives a channel's address (its id) but no picture. A channel's page carries its picture as og:image; these helpers pick which channels to ask about
 *  and apply the answers to every watch of the channel. */

/** The picture address in a channel page's HTML, or null (only YouTube's own image hosts are accepted). */
export function ogImageOf(html: string): string | null {
  const m = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(html) ?? /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i.exec(html);
  return m ? safeAvatar(m[1]!.replace(/&amp;/g, '&').replace(/=s\d{3,4}-/, '=s176-')) : null; // the page names a 900 px one
}

/** Reads a page only as far as its og:image: a channel's page is 2.7 MB, with the picture 890 KB in (24 Dec 2026; reading 600 KB found none of them). */
export async function pictureInPage(res: Response, limit = 3_000_000): Promise<string | null> {
  const r = res.body?.getReader(); if (!r) return ogImageOf(await res.text());
  const dec = new TextDecoder(); let tail = '', n = 0;
  try {
    for (;;) {
      const { done, value } = await r.read(); if (done) return ogImageOf(tail);
      n += value.length; tail += dec.decode(value, { stream: true });
      const u = ogImageOf(tail); if (u) return u;
      if (n > limit) return null;
      tail = tail.slice(-2000); // a tag cut by the end of a part is whole in the next look
    }
  } finally { void r.cancel().catch(() => undefined); }
}

/** Channel ids that have watches but no picture on any of them and no earlier answer, most watched first. */
export function channelsToCheck(all: Watch[], known: Record<string, string>): string[] {
  const has = new Set<string>(), count = new Map<string, number>();
  for (const w of all) {
    if (!w.channelId) continue;
    if (w.avatar) has.add(w.channelId);
    count.set(w.channelId, (count.get(w.channelId) ?? 0) + 1);
  }
  return [...count.entries()].filter(([id]) => !has.has(id) && !(id in known) && /^UC[\w-]{22}$/.test(id)).sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/** The watches that gain a picture from the answers (returned changed, ready to store). */
export function applyAvatarAnswers(all: Watch[], known: Record<string, string>): Watch[] {
  return all.filter((w) => !w.avatar && w.channelId && known[w.channelId]).map((w) => ({ ...w, avatar: known[w.channelId!]! }));
}
