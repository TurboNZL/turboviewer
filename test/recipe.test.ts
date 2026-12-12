import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { recipeLines, safeValue, shapeText, validateRecipe, wordKey } from '../src/core/recipe.ts';

describe('diagnostics recipe', () => {
  it('the recipe in the repository is valid and keeps every probe', () => {
    const raw = JSON.parse(readFileSync('diagnostics/recipe.json', 'utf8'));
    const r = validateRecipe(raw)!;
    expect(r).not.toBeNull();
    expect(r.probes.length).toBe(raw.probes.length);
    expect(r.probes.length).toBeLessThanOrEqual(40);
  });
  it('drops malformed probes and unknown measures, and caps the size', () => {
    const r = validateRecipe({ version: 2, probes: [{ id: 'ok', measure: 'count', selector: 'video' }, { id: 'Bad Id', measure: 'count', selector: 'a' }, { id: 'x', measure: 'eval', selector: 'a' }, { id: 'long', measure: 'count', selector: 'a'.repeat(500) }, { id: 'noSel', measure: 'count' }, { id: 'fine', measure: 'shape' }] });
    expect(r!.probes.map((p) => p.id)).toEqual(['ok', 'fine']);
    expect(validateRecipe(null)).toBeNull(); expect(validateRecipe({ version: 'x', probes: [] })).toBeNull();
    expect(validateRecipe({ version: 1, probes: Array.from({ length: 80 }, (_, i) => ({ id: `p${String.fromCharCode(97 + (i % 26))}`, measure: 'count', selector: 'a' })) })!.probes).toHaveLength(40);
  });
  it('only field-name-like keys survive in a shape, and ids, titles and names do not', () => {
    expect(wordKey('richItemRenderer')).toBe(true);
    for (const bad of ['dQw4w9WgXcQ', 'UCabcdefghijklmnopqrstuv', 'My Video Title', 'someChannelName_x', 'AbCdEfGhIjK', 'x'.repeat(41)]) expect(wordKey(bad)).toBe(false);
    const shape = JSON.stringify({ contents: { richItemRenderer: { videoId: 'str', 'dQw4w9WgXcQ': 'str', style: 'SHORTS', title: 'Never gonna give you up', n: 3 } }, 'My Secret Title': 1 });
    const text = shapeText(shape);
    expect(text).toContain('richItemRenderer'); expect(text).toContain('SHORTS');
    // a value in capitals (a title like NASA, an id, anything) is never passed on: only YouTube's enum words are
    expect(shapeText(JSON.stringify({ title: 'NASA', style: 'BADGE_STYLE_TYPE_LIVE_NOW', other: 'SECRETVISITORVALUE' }))).toBe('{title: ?, style: BADGE_STYLE_TYPE_LIVE_NOW, other: ?}');
    expect(text).not.toContain('dQw4w9WgXcQ'); expect(text).not.toContain('Never'); expect(text).not.toContain('Secret');
  });
  it('values are numbers, yes/no or words; free text becomes ?', () => {
    expect(safeValue(3)).toBe('3'); expect(safeValue(true)).toBe('yes'); expect(safeValue('yt3.ggpht.com')).toBe('yt3.ggpht.com');
    expect(safeValue('Hello there, this is a title!')).toBe('?'); expect(safeValue({ a1: 'rgb(0, 0, 0)' })).toBe('{a1: rgb(0, 0, 0)}');
    expect(recipeLines('watch', { v: 2, results: { ownerImgCount: 1, 'Bad Id': 5 } })).toEqual(['- recipe v2 results:', '  - ownerImgCount: 1']);
  });
  it('the feed measure needs no selector and prints counts and renderer names', async () => {
    expect(validateRecipe({ version: 2, probes: [{ id: 'feedHome', measure: 'feed', data: 'home' }] })!.probes).toEqual([{ id: 'feedHome', measure: 'feed', data: 'home' }]);
    const { parseFeed, feedInfo } = await import('../src/core/feed.ts');
    const p = parseFeed({ contents: { richGridRenderer: { contents: [{ richItemRenderer: { content: { videoWithContextRenderer: { videoId: 'aaaaaaaaaa1', headline: { simpleText: 'Secret Title' } } } } }] } } });
    const line = recipeLines('home', { v: 2, results: { feedHome: feedInfo(p.cards, p.renderers, p.more, 'initial', 1, 0) } }).join('\n');
    expect(line).toContain('video-with-context-renderer: 1'); expect(line).toContain('rich-grid-renderer: 1'); expect(line).toContain('source: initial');
    expect(line).not.toContain('Secret'); expect(line).not.toContain('aaaaaaaaaa1');
  });
});
