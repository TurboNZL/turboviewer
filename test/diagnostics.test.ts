import { describe, expect, it } from 'vitest';
import { buildReport, parseRepo, reportPath, sendReport } from '../src/core/diagnostics.ts';

const input = { facts: { version: '2026.12.9', sdk: 34, webview: '126.0', nav: ['external https://example.com/*', 'dropped vnd.youtube:'], timings: { firstPage: 812.4, 'bad key!': 1 }, probe: { path: '/watch', counts: { video: 1, 'ytm-pivot-bar-renderer': 1 }, tags: ['ytm-app', 'Secret Title Words'], flags: { ytInitialPlayerResponse: true } } }, watches: 10, exact: 4, untitled: 2, unknownChannel: 1, accounts: 2, imports: 1, settings: { pip: true } };

describe('diagnostics', () => {
  it('reports counts and shapes, drops anything that is not a tag-like word', () => {
    const r = buildReport(input, new Date(2026, 11, 11, 9, 5));
    expect(r).toContain('2026-12-11-0905'); expect(r).toContain('firstPage: 812'); expect(r).toContain('ytm-app');
    expect(r).not.toContain('Secret'); expect(r).not.toContain('bad key');
    expect(r).toContain('unknown channel: 1');
  });
  it('parses repositories', () => { expect(parseRepo('https://github.com/TurboNZL/turbofeedback.git')).toEqual({ owner: 'TurboNZL', repo: 'turbofeedback' }); expect(parseRepo('nope')).toBeNull(); });
  it('puts the file in the app folder', () => { expect(reportPath(new Date(2026, 11, 11, 9, 5))).toBe('turboviewer/2026-12-11-0905/diagnostics.md'); });
  it('sends one authorised PUT and explains refusals', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const ok = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return { ok: true, status: 201 }; }) as unknown as typeof fetch;
    expect(await sendReport('TurboNZL/turbofeedback', ' tok ', 'hi', new Date(2026, 11, 11, 9, 5), ok)).toBe('turboviewer/2026-12-11-0905/diagnostics.md');
    expect(calls[0]!.url).toBe('https://api.github.com/repos/TurboNZL/turbofeedback/contents/turboviewer/2026-12-11-0905/diagnostics.md');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(JSON.parse(calls[0]!.init.body as string).content).toBe(btoa('hi'));
    const no = (async () => ({ ok: false, status: 404 })) as unknown as typeof fetch;
    await expect(sendReport('a/b', 't', 'x', new Date(), no)).rejects.toThrow(/Contents: Read and write/);
    await expect(sendReport('bad', 't', 'x')).rejects.toThrow(/owner\/name/);
  });
});
