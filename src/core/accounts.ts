import type { Watch } from './model.ts';

/** Filter value that means "watches with no account". Account names cannot start with "~", so it never clashes. */
export const NO_ACCOUNT = '~none';

/** An account label is plain text the user chose ("Main", "Work"); nothing here ever reads Google's own account data. */
export const cleanAccount = (s: string): string => s.replace(/^[~\s]+/, '').trim().slice(0, 40);

export const accountOf = (w: Watch): string => w.account ?? '';

export interface AccountInfo { name: string; count: number }

/** Every account that has watches, biggest first; "" is the watches nobody assigned. */
export function listAccounts(watches: Watch[]): AccountInfo[] {
  const m = new Map<string, number>();
  for (const w of watches) m.set(accountOf(w), (m.get(accountOf(w)) ?? 0) + 1);
  return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** The watches of one account moved to another name ("" clears it). Returns only the changed copies, so they can be stored. */
export function reassign(watches: Watch[], from: (w: Watch) => boolean, to: string): Watch[] {
  const name = cleanAccount(to);
  const out: Watch[] = [];
  for (const w of watches) {
    if (!from(w) || accountOf(w) === name) continue;
    const { account: _old, ...rest } = w;
    out.push(name ? { ...rest, account: name } : rest);
  }
  return out;
}

export const matchesAccount = (w: Watch, filter: string): boolean => filter === 'all' || (filter === NO_ACCOUNT ? !w.account : w.account === filter);
