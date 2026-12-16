import { describe, it, expect } from 'vitest';
import { shapeOf, tokensIn, pathOf, startCallTrace, CALLS_KEY } from '../src/extension/call-trace.ts';

// synthetic shapes only (made up, not YouTube's real data)
const page = { frameworkUpdates: { mutations: [{ payload: { toolbar: { likeCommand: { action: 'TOKENabcdefghijklmnop123' } } } }] } };
const body = { context: { client: { hl: 'en', visitorData: 'SECRETSECRETSECRET' } }, actions: ['TOKENabcdefghijklmnop123'], commentText: 'my words that are long enough' };

describe('call trace', () => {
  it('keeps key names and lengths, never values or the context', () => {
    const s = JSON.stringify(shapeOf(body));
    expect(s).toContain('"actions":[1,"s24"]');
    expect(s).toContain('"context":"o"');
    expect(s).not.toMatch(/SECRET|TOKEN|my words/);
  });
  it('takes tokens but not typed text', () => {
    expect(tokensIn(body)).toEqual(['TOKENabcdefghijklmnop123']);
  });
  it('finds where a token came from by key names', () => {
    expect(pathOf(page, 'TOKENabcdefghijklmnop123')).toBe('frameworkUpdates.mutations[].payload.toolbar.likeCommand.action');
    expect(pathOf(page, 'nope')).toBe('');
  });
  it('notes a traced fetch call with its source path', async () => {
    const store = new Map<string, string>();
    const fired: string[] = [];
    const w = {
      location: { href: 'https://www.youtube.com/watch?v=x', pathname: '/watch' },
      document: { addEventListener: () => undefined },
      localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } },
      fetch: async () => new Response(JSON.stringify({ actionResults: [{ status: 'STATUS_SUCCEEDED' }] }), { status: 200 }),
    };
    const seen = startCallTrace(w as never, (t, d) => fired.push(t + ' ' + d));
    seen(page);
    await (w.fetch as unknown as (u: string, i: RequestInit) => Promise<Response>)('/youtubei/v1/comment/perform_comment_action?prettyPrint=false', { method: 'POST', body: JSON.stringify(body) });
    await new Promise((r) => setTimeout(r, 20));
    const kept = JSON.parse(store.get(CALLS_KEY) ?? '[]');
    expect(kept).toHaveLength(1);
    expect(kept[0].path).toBe('/youtubei/v1/comment/perform_comment_action');
    expect(kept[0].from).toEqual(['frameworkUpdates.mutations[].payload.toolbar.likeCommand.action']);
    expect(kept[0].status).toBe(200);
    expect(fired[0]).toMatch(/^tv-yt-call /);
    expect(store.get(CALLS_KEY)).not.toMatch(/SECRET|TOKEN|my words|STATUS_SUCCEEDED/);
  });
});
