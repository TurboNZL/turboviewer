import { describe, expect, it } from 'vitest';
import { pickQuality, hslToHex, lookCss, normalizeLook, normalizeTokens, scaledCaptionPx } from '../src/core/look.ts';
import { buildReport } from '../src/core/diagnostics.ts';

const tokens = { bg: '#101014', surface: '#18181d', raised: '#202027', fg: '#f2f2f5', muted: '#a8a8b4', accent: '#8b5cf6', accentFg: '#ffffff', line: '#2a2a33', ctlR: 8, cardR: 12, chipR: 9999, dark: true };

describe('the look on YouTube', () => {
  it('reads the engine HSL token form', () => {
    expect(hslToHex('0 0% 100%')).toBe('#ffffff');
    expect(hslToHex('0 100% 50%')).toBe('#ff0000');
    expect(hslToHex(' 240 100% 50% ')).toBe('#0000ff');
    expect(hslToHex('not a colour')).toBeNull();
  });
  it('turns round-4 settings into the new shape, with the theme on by default', () => {
    const l = normalizeLook({ captions: { size: 150, edge: 'shadow', color: '#ffff00' }, page: { mode: 'off', accent: '#ff4fb8' } });
    expect(l.page).toBe('app');
    expect(l.captions).toMatchObject({ size: 150, edge: 'shadow', color: '#ffff00', bg: '#000000', font: 'default' });
    expect(normalizeLook({ page: 'off' }).page).toBe('off');
    expect(normalizeLook({ captions: { size: 9000, edge: 'bogus', color: 'red' } }).captions).toMatchObject({ size: 300, edge: 'shadow', color: '#ffffff' });
  });
  it('refuses tokens that are not colours', () => {
    expect(normalizeTokens(tokens)).toEqual(tokens);
    expect(normalizeTokens({ ...tokens, bg: 'url(x)' })).toBeNull();
  });
  it('recolours YouTube only when switched on and the theme is known', () => {
    expect(lookCss(normalizeLook({ page: 'app', theme: tokens }))).toContain('--yt-spec-base-background:#101014!important');
    expect(lookCss(normalizeLook({ page: 'off', theme: tokens, captions: { bgOpacity: 75, edge: 'none' } }))).toBe('');
    expect(lookCss(normalizeLook({ page: 'app', captions: { bgOpacity: 75, edge: 'none' } }))).toBe('');
    expect(lookCss(normalizeLook({ captions: { edge: 'outline' } }))).toContain('.ytp-caption-segment');
  });
  it('scales the size YouTube writes on each caption', () => {
    expect(scaledCaptionPx(20, 150)).toBe(30);
    expect(scaledCaptionPx(20, 100)).toBe(20);
    expect(scaledCaptionPx(20, 10)).toBe(10); // clamped to 50%
  });
});

describe('the round-5 diagnostics', () => {
  it('lists each kind of page, unthemed elements and page events, and drops text', () => {
    const md = buildReport({ facts: { version: 'x', probes: { shorts: { path: '/shorts/*', counts: { video: 1 }, tags: { 'ytm-reel-player-renderer': 2, 'Secret Words': 1 }, unthemed: { 'ytm-chip-cloud-renderer': 3, 'bad word!': 1 }, specVars: ['base-background'], look: { themeOnBody: false, captionSize: 150 } } }, events: [{ e: 'unmuted', why: 'muted-at-start' }, { e: 'x', title: 'Some video title! with (punctuation)' }] }, watches: 0, exact: 0, untitled: 0, unknownChannel: 0, accounts: 0, imports: 0, settings: {} });
    expect(md).toContain('## YouTube page probe: shorts');
    expect(md).toContain('ytm-reel-player-renderer ×2');
    expect(md).toContain('ytm-chip-cloud-renderer ×3');
    expect(md).toContain('look themeOnBody: no');
    expect(md).toContain('e=unmuted why=muted-at-start');
    expect(md).not.toContain('Secret');
    expect(md).not.toContain('bad word');
    expect(md).not.toContain('punctuation');
  });
});

import { makeCode, normalizeAddress, normalizeCode } from '../src/core/sync.ts';
describe('LAN sync pairing', () => {
  it('makes long codes that survive retyping', () => {
    const c = makeCode();
    expect(c).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(normalizeCode(c.toLowerCase().replace(/-/g, ' '))).toBe(c);
    expect(normalizeCode('ABCD-EFGH-IJK0')).toBeNull(); // I and 0 are never used
    expect(new Set(Array.from({ length: 50 }, () => makeCode())).size).toBe(50);
  });
  it('only talks to private network addresses', () => {
    expect(normalizeAddress('192.168.1.20')).toBe('http://192.168.1.20:8765');
    expect(normalizeAddress('http://10.0.0.5:9000/')).toBe('http://10.0.0.5:9000');
    expect(normalizeAddress('8.8.8.8')).toBeNull();
    expect(normalizeAddress('example.com')).toBeNull();
    expect(normalizeAddress('192.168.1.300')).toBeNull();
  });
});

describe('video quality', () => {
  it('is kept when valid, auto otherwise', () => { expect(normalizeLook({ quality: 'hd1080' }).quality).toBe('hd1080'); expect(normalizeLook({ quality: 'nope' }).quality).toBe('auto'); expect(normalizeLook(null).quality).toBe('auto'); });
  it('picks the wanted level or the best one below it', () => {
    expect(pickQuality('hd1080', ['hd1080', 'hd720', 'auto'])).toBe('hd1080');
    expect(pickQuality('hd1080', ['hd720', 'large', 'auto'])).toBe('hd720');
    expect(pickQuality('large', ['hd1080', 'hd720'])).toBeNull();
    expect(pickQuality('auto', ['hd720'])).toBeNull();
  });
});
