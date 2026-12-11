import { describe, expect, it } from 'vitest';
import { NO_ACCOUNT, cleanAccount, listAccounts, reassign } from '../src/core/accounts.ts';
import { DEFAULT_FILTER, applyFilter } from '../src/core/filter.ts';
import { groupImports, upsertImport } from '../src/core/imports.ts';
import type { Watch } from '../src/core/model.ts';

const mk = (i: number, o: Partial<Watch> = {}): Watch => ({ id: `w${i}`, ts: i, ms: 60_000, exact: true, videoId: `v${i}`, title: `T${i}`, channel: 'C', channelId: null, kind: 'video', length: 600, reached: null, source: 'extension', device: 'd', ...o });

describe('accounts', () => {
  const all = [mk(1, { account: 'Main' }), mk(2, { account: 'Main' }), mk(3, { account: 'Work', importId: 'f1' }), mk(4)];
  it('counts accounts, unassigned included', () => {
    expect(listAccounts(all)).toEqual([{ name: 'Main', count: 2 }, { name: '', count: 1 }, { name: 'Work', count: 1 }]);
  });
  it('filters by account and by none', () => {
    expect(applyFilter(all, { ...DEFAULT_FILTER, account: 'Main' }).map((w) => w.id)).toEqual(['w1', 'w2']);
    expect(applyFilter(all, { ...DEFAULT_FILTER, account: NO_ACCOUNT }).map((w) => w.id)).toEqual(['w4']);
  });
  it('reassigns only what changes, and clearing removes the field', () => {
    const r = reassign(all, (w) => w.account === 'Main', 'Home');
    expect(r.map((w) => w.account)).toEqual(['Home', 'Home']);
    expect(reassign(all, (w) => w.account === 'Main', 'Main')).toEqual([]);
    expect('account' in reassign(all, (w) => w.id === 'w1', '')[0]!).toBe(false);
    expect(reassign(all, (w) => !w.account, '  ~Me ')[0]!.account).toBe('Me');
  });
  it('cleans names', () => { expect(cleanAccount('~~  x '.padEnd(80, 'y')).length).toBe(40); });
  it('a file keeps its account through a second import of the same file', () => {
    let infos = upsertImport([], { id: 'f1', name: 'a.json', at: 1, kind: 'takeout', account: 'Work' });
    infos = upsertImport(infos, { id: 'f1', name: 'a.json', at: 2, kind: 'takeout' });
    expect(groupImports(all, infos).find((g) => g.id === 'f1')!.account).toBe('Work');
  });
});
