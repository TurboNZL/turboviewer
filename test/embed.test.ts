import { describe, expect, it } from 'vitest';
import { embedAppearance, embedParam, previewPage } from '../src/extension/embed.ts';

describe('page previews for the feedback toolbar', () => {
  it('opens a note’s page where this copy of TurboViewer has it, in the note’s look', () => {
    const pc = (p: string) => previewPage(p, { ui: 'expressive' }, false, '').url, app = (p: string) => previewPage(p, {}, true, 'https://appassets.androidplatform.net/assets/web/stats.html?tab=plugins');
    expect(pc('/watch?v=abc123')).toBe('https://www.youtube.com/watch?v=abc123&tvembed=%7B%22ui%22%3A%22expressive%22%7D');
    expect(new URL(pc('/assets/web/stats.html?tab=app')).searchParams.get('tvtab')).toBe('app');
    expect(new URL(pc('/assets/web/stats.html?tab=home')).pathname).toBe('/');
    expect(new URL(app('/feed/you?tvtab=yt').url).searchParams.get('tab')).toBe('yt');
    expect(new URL(app('/').url).searchParams.get('tab')).toBe('home');
    expect(app('/watch?v=abc123').notes).toHaveLength(1);
  });
  it('takes only plain names from the address, and keeps the rest of the saved look', () => {
    expect(embedParam('?a=1')).toBeNull(); expect(embedParam('?tvembed=nonsense')).toEqual({});
    expect(embedParam('?tvembed=' + encodeURIComponent('{"ui":"liquid","theme":"<x>","other":1}'))).toEqual({ ui: 'liquid' });
    expect(JSON.parse(embedAppearance('{"ui":"a","glass":"real"}', { ui: 'b' }))).toEqual({ ui: 'b', glass: 'real' });
  });
});
