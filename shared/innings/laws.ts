import type { Kind } from './match.ts';

/** The rules of the day. Matches carry their own copy, so one that's under way finishes on the rules it started with. */
export interface Laws {
  v: 1;
  /** stretches of a one-day innings: up to this over (of 50, or 20), this many may stand outside the circle */
  ring: [number, number][];
  /** one ball all innings, one from each end, or one from each end until over 34 */
  balls: 'one' | 'two' | 'two-then-one';
  /** which no-balls bring a free hit: none, overstepping, or all of them */
  free: 'none' | 'foot' | 'all';
  /** short balls allowed an over */
  bouncers: number;
  /** wrong reviews allowed an innings, and whether umpire's call lets you keep one */
  reviews: number; keep: boolean;
  /** what a tie leads to: nothing, a bowl-out, one super over and then boundaries, or super overs until someone wins */
  tie: 'tie' | 'bowl-out' | 'count' | 'repeat';
  /** one of five named substitutes may take someone's place */
  impact: boolean;
}
export type Tier = 'country' | 'league' | 'a' | 'club';
export interface When { kind: Kind; year: number; /** of the year; the middle, if nobody says */ day?: number; level?: Tier; comp?: string; knockout?: boolean }

const IPL = 'Indian Premier League';
/**
 * When things changed. Fielding: July 2005 (three powerplays), October 2011 (both later ones between overs 16 and 40), 30 October 2012, July 2015.
 * Which overs the captains chose for the later powerplays is up to them, so these are the usual ones.
 */
export function lawsFor({ kind, year, day = 183, level = 'country', comp = '', knockout = false }: When): Laws {
  const t = year + day / 365;
  const from = (y: number, d: number) => t >= y + d / 365;
  const odi = kind === 'odi';
  const t20 = kind === 't20';
  const big = level === 'country';
  const ring: Laws['ring'] = t20 ? [[6, 2], [20, 5]]
    : !odi ? [[Infinity, 9]]
    : !from(2005, 188) ? [[15, 2], [50, 5]]
    : !from(2008, 274) ? [[20, 2], [50, 5]]
    : !from(2011, 274) ? [[10, 2], [15, 3], [45, 5], [50, 3]]
    : !from(2012, 303) ? [[10, 2], [15, 5], [20, 3], [35, 5], [40, 3], [50, 5]]
    : !from(2015, 186) ? [[10, 2], [35, 4], [40, 3], [50, 4]]
    : [[10, 2], [40, 4], [50, 5]];
  return {
    v: 1, ring,
    balls: !odi ? 'one' : from(2025, 183) ? 'two-then-one' : from(2011, 274) ? 'two' : 'one',
    free: kind === 'test' ? 'none' : from(2015, 186) ? 'all' : (t20 ? year >= 2007 : from(2007, 274)) ? 'foot' : 'none',
    bouncers: kind === 'test' ? 2 : odi ? (from(2012, 303) ? 2 : 1) : comp === IPL && year >= 2024 ? 2 : 1,
    reviews: level === 'league' ? (year >= 2022 ? 2 : year >= 2018 ? 1 : 0) : !big ? 0 : kind === 'test' ? (from(2020, 160) ? 3 : from(2009, 305) ? 2 : 0) : odi ? (from(2020, 160) ? 2 : year >= 2011 ? 1 : 0) : from(2020, 160) ? 2 : from(2017, 274) ? 1 : 0,
    keep: from(2017, 271),
    tie: kind === 'test' ? 'tie' : t20 ? (from(2019, 288) ? 'repeat' : from(2008, 340) ? 'count' : 'bowl-out') : !knockout || year < 2011 ? 'tie' : from(2019, 288) ? 'repeat' : 'count',
    impact: t20 && comp === IPL && year >= 2023,
  };
}
/** How many may stand outside the circle in this over (from 0), in an innings of this many. Rain shortens every stretch alike. */
export function outside(l: Laws, over: number, overs: number): number {
  const all = l.ring.at(-1)![0];
  if (all === Infinity) return l.ring[0]![1];
  return (l.ring.find(([to]) => over < Math.max(1, Math.round((to * overs) / all))) ?? l.ring.at(-1)!)[1];
}
export const bouncersLeft = (l: Laws, sent: number) => Math.max(0, l.bouncers - sent);

// ---------- rain ----------

/** What a side could still make with this many wickets down and all the time in the world, as a share of a full innings. */
const DEPTH = [133.8, 118.5, 102, 84.5, 67, 50.4, 35.1, 22, 11.9, 4.7, 0];
/** Resources left, per cent of a fresh fifty overs. */
export const resources = (overs: number, wickets: number): number => { const f = DEPTH[Math.min(10, wickets)]!; return f ? f * (1 - Math.exp((-3.68 * overs) / f)) : 0; };
/** What the side batting second needs, when one side had more to work with than the other. */
export const revised = (made: number, first: number, second: number): number => Math.floor(second > first ? made + (245 * (second - first)) / 100 : (made * second) / first) + 1;
