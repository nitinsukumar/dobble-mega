import { useEffect, useState } from 'react';
import { getSession } from '../../../web/src/api.ts';
import type { Career } from '../../../shared/innings/career.ts';
import { saveBook, type Ask, type Tabs, type Trouble } from './book.ts';
import { disk } from './disk.ts';
import { ask } from './load.ts';
import { Refused } from './refused.ts';
import type { Keep } from './match.tsx';
import { sendStars } from './stars.ts';

export { SLOTS, type SlotRow } from './book.ts';
/** One saved game: a single match, or a whole career with perhaps a match in progress. */
export interface Save {
  v: 1;
  kind: 'match' | 'career';
  name: string;
  /** minutes played */
  mins: number;
  /** when this version was made: how a phone knows its own save when it sees it again */
  stamp?: string;
  keep?: Keep;
  career?: Career;
}

/** Games used to be kept in localStorage. Anything still there moves over once, and only leaves when it's safely across. */
async function bringOver(user: number) {
  for (let slot = 1; slot <= 5; slot++) {
    try {
      const old = localStorage.getItem(`innings.save.${user}.${slot}`);
      if (!old) continue;
      const to = `save.${user}.held.${slot}`;
      const now = await disk.get(to) as { at: number } | undefined;
      const was = JSON.parse(old) as { at: number };
      if (!now || now.at < was.at) await disk.put(to, was);
      localStorage.removeItem(`innings.save.${user}.${slot}`);
    } catch {
      /* private mode, or it's damaged */
    }
  }
}
/** So two tabs don't talk to the account at once, and each knows when the other has written something down. */
const tabsFor = (user: number): Tabs => {
  const key = `innings.wrote.${user}`;
  const count = () => { try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; } };
  return {
    lock: async <T,>(what: () => Promise<T>): Promise<T> => {
      if (!navigator.locks) return what();
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), 20_000);
      let out: { got: T } | undefined;
      try {
        await navigator.locks.request(`innings.account.${user}`, { signal: stop.signal }, async () => { clearTimeout(timer); out = { got: await what() }; });
      } catch (e) {
        if (stop.signal.aborted && !out) throw new Refused('Another tab is busy with your games.', 0);
        throw e;
      } finally {
        clearTimeout(timer);
      }
      return out!.got;
    },
    count,
    wrote: () => { const n = count() + 1; try { localStorage.setItem(key, String(n)); return n; } catch { return count(); /* private mode: only one tab, then */ } },
  };
};
type Book = ReturnType<typeof saveBook<Save>>;
const books = new Map<number, Book>();
/** The saved games of whoever's signed in. */
export function saves(): Book {
  const user = getSession()?.user.id ?? 0;
  // Never to anyone else's account, if someone else signs in on this phone.
  const mine: Ask = (path, opts) => ((getSession()?.user.id ?? 0) === user ? ask(path, opts) : Promise.reject(new Refused('Someone else is signed in.', 0)));
  let b = books.get(user);
  if (!b) {
    const moved = bringOver(user);
    books.set(user, b = saveBook<Save>(user, { ...disk, all: (start) => moved.then(() => disk.all(start)) }, mine, Date.now, tabsFor(user)));
  }
  return b;
}
/** Sends whatever's waiting, and fetches whatever's new. False if there's no connection. */
export async function sync(): Promise<boolean> {
  const there = await saves().sync();
  if (there) {
    dispatchEvent(new Event('innings-back'));
    await sendStars().catch(() => {});
  }
  return there;
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) void saves().flush(); else if (saves().unsent()) void sync().catch(() => {}); });
  addEventListener('online', () => void sync().catch(() => {}));
  // Being "online" can still mean no way through, so anything waiting is tried again now and then.
  setInterval(() => { if (!document.hidden && getSession() && saves().unsent()) void sync().catch(() => {}); }, 60_000);
}
/** Shows again whenever the saved games change. */
export function useSaves(): { trouble: Trouble; book: Book } {
  const [, again] = useState(0);
  const book = saves();
  useEffect(() => book.watch(() => again((n) => n + 1)), [book]);
  return { trouble: book.trouble(), book };
}
