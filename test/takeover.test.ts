import { describe, it, expect } from 'vitest';
import { goPath } from '../src/extension/takeover-paths.ts';
describe('takeover: where the page inside may send youtube.com', () => {
  it('takes YouTube pages only', () => {
    for (const p of ['/', '/watch?v=abcdefghijk', '/watch?v=abcdefghijk&t=30s', '/shorts', '/shorts/abcdefghijk', '/feed/subscriptions', '/results?search_query=cats', '/@someone', '/playlist?list=PLabcdefghijkl', '/playlist?list=WL', '/results?search_query=a%20b']) expect(goPath(p)).toBe(true);
    for (const p of ['//evil.com', 'https://evil.com/', '/\\evil.com', 'javascript:alert(1)', '/results?search_query=<b>', 42, null]) expect(goPath(p)).toBe(false);
  });
});
