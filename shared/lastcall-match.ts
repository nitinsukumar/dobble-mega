/**
 * The Last Call match reducer: beats, the bell, grace, submissions, speed points and settlement.
 * Fed timestamped events (ms since the match start). The server feeds it monotonic receipt
 * times; Solo feeds it local performance.now() times. Neither ever trusts a claimed score.
 *
 * Each board accepts distinct words until its bell. One eligible draft may finish in grace,
 * after which the board settles and Versus compares each player's first accepted word.
 */
import { BEATS, BEAT_MS, GRACE_MS, SPEED_TIE_MS, boardAt, checkWord, feasiblePrefix, normalize, type WordError } from './lastcall.ts';

export type Seat = 0 | 1;
export type Reject = WordError | 'late' | 'early' | 'over' | 'stale';
export type Ack =
  | { attemptId: string; beat: number; ok: true; word: string; points: number }
  | { attemptId: string; beat: number; ok: false; error: Reject };
export interface Accepted { word: string; points: number; t: number; rescue: boolean }
export interface Settled { beat: number; words: string[][]; points: number[]; speed: Seat | null }

interface SeatState {
  used: Set<string>;
  /** the last draft received for the seat's current beat */
  draft: { beat: number; text: string; t: number } | null;
  /** beats whose grace this seat gave up (moved on, or cleared) */
  relinquished: Set<number>;
  acks: Map<string, Ack>;
}

export interface Match {
  stream: string;
  seats: 1 | 2;
  /** accepted[beat][seat] */
  accepted: Accepted[][][];
  settled: Settled[];
  seat: SeatState[];
}

export function newMatch(stream: string, seats: 1 | 2): Match {
  return {
    stream,
    seats,
    accepted: Array.from({ length: BEATS }, () => Array.from({ length: seats }, () => [])),
    settled: [],
    seat: Array.from({ length: seats }, () => ({ used: new Set<string>(), draft: null, relinquished: new Set<number>(), acks: new Map<string, Ack>() })),
  };
}

export const beatAt = (t: number) => Math.floor(t / BEAT_MS);
const bellOf = (beat: number) => (beat + 1) * BEAT_MS;

const upper = (text: string) => {
  const n = normalize(text);
  return 'word' in n ? n.word : text.toUpperCase();
};

/** A draft update. Only updates received before a beat's bell can make that beat graceable. */
export function noteDraft(m: Match, seat: Seat, beat: number, text: string, t: number): void {
  const s = m.seat[seat];
  const cur = beatAt(t);
  if (beat < 0 || beat >= BEATS) return;
  if (beat === cur) {
    if (s.draft && s.draft.beat < beat) s.relinquished.add(s.draft.beat);
    s.relinquished.add(beat - 1);
    s.draft = { beat, text: upper(text), t };
  } else if (beat < cur) {
    // Arrived at or after that beat's bell: it can never create or extend eligibility.
    // Finishing the frozen prefix is fine; an explicit clear gives the grace up.
    if (text.trim() === '') s.relinquished.add(beat);
  }
}

/** Reconnect: drafts the server never confirmed are dropped, and so is any grace they gave. */
export function forgetDrafts(m: Match, seat: Seat): void {
  m.seat[seat].draft = null;
}

function graceable(m: Match, seat: Seat, beat: number, t: number): string | null {
  const s = m.seat[seat];
  const bell = bellOf(beat);
  if (beat < 0 || beat >= BEATS || t < bell || t >= bell + GRACE_MS) return null;
  if (s.relinquished.has(beat)) return null;
  const d = s.draft;
  if (!d || d.beat !== beat || d.t >= bell) return null;
  return feasiblePrefix(boardAt(m.stream, beat), d.text) ? d.text : null;
}

/** The old beat this seat may still finish at time t, if any (drives "Finishing previous word"). */
export function graceBeat(m: Match, seat: Seat, t: number): number | null {
  const b = beatAt(t) - 1;
  return graceable(m, seat, b, t) !== null ? b : null;
}

export function submitWord(m: Match, seat: Seat, beat: number, attemptId: string, text: string, t: number, words: ReadonlySet<string>): Ack {
  const s = m.seat[seat];
  const cached = s.acks.get(attemptId);
  if (cached) return cached;
  const ack = judge(m, seat, beat, attemptId, text, t, words);
  s.acks.set(attemptId, ack);
  return ack;
}

function judge(m: Match, seat: Seat, beat: number, attemptId: string, text: string, t: number, words: ReadonlySet<string>): Ack {
  const s = m.seat[seat];
  const no = (error: Reject): Ack => ({ attemptId, beat, ok: false, error });
  if (!Number.isInteger(beat) || beat >= BEATS) return no('over');
  if (beat < 0) return no('early');
  const cur = beatAt(t);
  if (beat > cur) return no('early');
  if (beat === cur) {
    s.relinquished.add(beat - 1);
  } else {
    const prefix = beat === cur - 1 ? graceable(m, seat, beat, t) : null;
    if (prefix === null || !upper(text).startsWith(prefix)) return no('late');
  }
  const r = checkWord(boardAt(m.stream, beat), text, s.used, words);
  if (!r.ok) return no(r.error);
  m.accepted[beat][seat].push({ word: r.word, points: r.points, t, rescue: r.rescue });
  s.used.add(r.word);
  if (s.draft?.beat === beat) s.draft = null;
  return { attemptId, beat, ok: true, word: r.word, points: r.points };
}

export const wordPoints = (words: readonly Accepted[]) => words.reduce((n, word) => n + word.points, 0);

/** Settles every beat whose grace has closed by t; returns the beats settled by this call. */
export function settleUntil(m: Match, t: number): Settled[] {
  const out: Settled[] = [];
  for (let i = m.settled.length; i < BEATS && t >= bellOf(i) + GRACE_MS; i++) {
    const acc = m.accepted[i];
    const points = acc.map(wordPoints);
    let speed: Seat | null = null;
    if (m.seats === 2) {
      const [a, b] = acc.map((words) => words[0]);
      if (a && !b) speed = 0;
      else if (b && !a) speed = 1;
      else if (a && b && Math.abs(a.t - b.t) > SPEED_TIE_MS) speed = a.t < b.t ? 0 : 1;
      if (speed !== null) points[speed] += 1;
    }
    const s: Settled = { beat: i, words: acc.map((words) => words.map((a) => a.word)), points, speed };
    m.settled.push(s);
    out.push(s);
  }
  return out;
}

export const totals = (m: Match) => m.settled.reduce((sum, s) => sum.map((v, i) => v + s.points[i]), Array<number>(m.seats).fill(0));
export const isOver = (m: Match) => m.settled.length === BEATS;
export const usedWords = (m: Match, seat: Seat): ReadonlySet<string> => m.seat[seat].used;
