/** What the player library sends to the phone. Everything here is about real players, so the server only answers people the host has let in. */
export const FIRST_YEAR = 2000;
export const LAST_YEAR = 2027;
export const FORMATS = ['test', 'odi', 't20'] as const;
export type Format = (typeof FORMATS)[number];
export const FORMAT_NAME: Record<Format, string> = { test: 'Tests', odi: 'One-day', t20: 'T20' };
export const SORTS = ['best', 'bat', 'bowl'] as const;
export type Sort = (typeof SORTS)[number];
export type Role = 'batter' | 'bowler' | 'allrounder' | 'keeper';
export const ROLE_NAME: Record<Role, string> = { batter: 'Batter', bowler: 'Bowler', allrounder: 'All-rounder', keeper: 'Wicketkeeper' };
export type Bowls = 'fast' | 'medium' | 'offspin' | 'legspin' | 'orthodox' | 'wrist';

/** One line in a list. bat and bowl are out of 99, for the year and format asked for; null if they weren't playing. */
export interface Row { id: string; name: string; country: string | null; role: Role; bat: number | null; bowl: number | null; guess: boolean }
export interface Rating { year: number; format: Format; bat: number; bowl: number; avg: number; sr: number; bavg: number; econ: number; guess: boolean }
export interface Season {
  year: number; format: Format; level: 'international' | 'club';
  matches: number; innings: number; outs: number; runs: number; balls: number; bowled: number; cost: number; wickets: number; fives: number; caught: number; stumped: number;
}
export interface Split { format: Format; side: 'bat' | 'bowl' | 'out'; what: string; balls: number; runs: number; outs: number }
/** Published totals for a whole career, which can cover far more than we hold ball by ball. */
export interface Career { m?: number; runs?: number; avg?: number; top?: string; wkts?: number; bavg?: number; best?: string }
export const CAREER_NAME = { test: 'Tests', odi: 'ODIs', t20i: 'T20Is', fc: 'First-class', la: 'List A', t20: 'All T20' } as const;
export interface Player {
  id: string; name: string; fullName: string | null; born: string | null; birthPlace: string | null; country: string | null; role: Role;
  hand: 'L' | 'R' | null; arm: 'L' | 'R' | null; bowls: Bowls | null; height: number | null; first: number; last: number;
  career: Partial<Record<keyof typeof CAREER_NAME, Career>>;
  ratings: Rating[]; seasons: Season[]; splits: Split[]; teams: { team: string; level: 'international' | 'club'; from: number; to: number }[];
}
export interface TeamRow { team: string; level: 'international' | 'club' }
export interface SquadRow extends Row { matches: number; sure: boolean }
export interface GroundRow { name: string; city: string; home: string | null; matches: number; spin: number; runs: number; pitch: 'true' | 'lively' | 'turning' }
export interface About { matches: number; players: number; upTo: string; /** the whole library, to keep on a phone */ library?: { v: string; size: number; zipped: number } }

const BOWLS: Record<Bowls, string> = { fast: 'fast', medium: 'medium pace', offspin: 'off spin', legspin: 'leg spin', orthodox: 'left-arm spin', wrist: 'left-arm wrist spin' };
export function styleOf(p: Pick<Player, 'hand' | 'arm' | 'bowls'>): string {
  const bat = p.hand ? `${p.hand === 'L' ? 'Left' : 'Right'}-hand bat` : '';
  const arm = p.arm === 'L' ? 'left-arm' : 'right-arm';
  const bowl = p.bowls ? (p.bowls === 'orthodox' || p.bowls === 'wrist' ? BOWLS[p.bowls] : `${arm} ${BOWLS[p.bowls]}`) : '';
  const both = [bat, bowl].filter(Boolean).join(', ');
  return both ? both[0]!.toUpperCase() + both.slice(1) : '';
}
export const average = (runs: number, outs: number): string => (outs ? (runs / outs).toFixed(1) : '–');
