import { describe, expect, it } from 'vitest';
import { tabFor, takenPath } from '../src/extension/takeover-paths.ts';

describe('youtube.com takeover', () => {
  it('takes Home and You only', () => {
    expect(tabFor('/', '')).toBe('home');
    expect(tabFor('/feed/you', '')).toBe('you');
    expect(tabFor('/feed/you', '?tvtab=overview')).toBe('overview');
    expect(tabFor('/feed/you', '?tvtab=../x')).toBe('you');
    expect(tabFor('/watch', '?v=abc')).toBeNull();
    expect(tabFor('/results', '?search_query=a')).toBeNull();
    expect(tabFor('/', '?tv=off')).toBeNull();
    expect(takenPath('/feed/subscriptions')).toBe(false);
  });
});
