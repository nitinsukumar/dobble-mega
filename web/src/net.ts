/**
 * The one WebSocket to the room server. Reconnects on its own, rejoins the
 * room it was in, and keeps an estimate of the server clock so timers line up.
 */
import { useSyncExternalStore } from 'react';
import type { ClientMsg, GameView, Notice, RoomView, ServerMsg } from '../../shared/protocol.ts';
import type { GameEvent } from '../../shared/runner.ts';
import { wsUrl, getSession } from './api.ts';

export interface NetState {
  status: 'idle' | 'connecting' | 'open' | 'closed';
  room: RoomView | null;
  game: GameView | null;
  /** latest game event, with a counter so the same event type twice still re-renders */
  event: { ev: GameEvent; seq: number } | null;
  error: { code: string; message: string; seq: number } | null;
  /** room pop-ups (joins, leaves, host changes), newest last */
  notices: (Notice & { seq: number })[];
  rttMs: number;
}

let state: NetState = { status: 'idle', room: null, game: null, event: null, error: null, notices: [], rttMs: 0 };
const listeners = new Set<() => void>();
let ws: WebSocket | null = null;
let wantRoom: string | null = null;
let retry = 0;
let pingTimer: ReturnType<typeof setInterval> | null = null;
let seq = 0;
/** server time minus local time */
let offset = 0;
let bestRtt = Infinity;

function set(patch: Partial<NetState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const serverNow = () => Date.now() + offset;

export function useNet(): NetState {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );
}

function send(msg: ClientMsg) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  if (!getSession()) return;
  set({ status: 'connecting' });
  const sock = new WebSocket(wsUrl());
  ws = sock;
  sock.onopen = () => {
    retry = 0;
    bestRtt = Infinity;
    set({ status: 'open' });
    for (let i = 0; i < 4; i++) setTimeout(() => send({ t: 'ping', c: Date.now() }), i * 120);
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = setInterval(() => send({ t: 'ping', c: Date.now() }), 5000);
    if (wantRoom) send({ t: 'join', code: wantRoom });
  };
  sock.onmessage = (e) => onMessage(JSON.parse(e.data) as ServerMsg);
  sock.onclose = (e) => {
    if (ws !== sock) return;
    ws = null;
    if (pingTimer) clearInterval(pingTimer);
    set({ status: 'closed' });
    if (e.code === 4001) {
      // signed out or removed from the circle: don't loop
      set({ room: null, game: null, error: { code: 'auth', message: 'You’re signed out. Sign in again to play online.', seq: ++seq } });
      wantRoom = null;
      return;
    }
    if (wantRoom) setTimeout(connect, Math.min(4000, 300 * 2 ** retry++));
  };
}

function onMessage(msg: ServerMsg) {
  switch (msg.t) {
    case 'pong': {
      const now = Date.now();
      const rtt = now - msg.c;
      // Trust the fastest round trip: it has the least queueing noise.
      if (rtt <= bestRtt) {
        bestRtt = rtt;
        offset = msg.s - (msg.c + rtt / 2);
      }
      set({ rttMs: rtt });
      return;
    }
    case 'room':
      wantRoom = msg.room.code;
      set({ room: msg.room, game: msg.room.status === 'lobby' ? null : state.game });
      return;
    case 'game':
      set({ game: msg.game, event: msg.ev ? { ev: msg.ev, seq: ++seq } : state.event });
      return;
    case 'left':
      wantRoom = null;
      set({ room: null, game: null });
      return;
    case 'error':
      set({ error: { code: msg.code, message: msg.message, seq: ++seq } });
      if (msg.code === 'no-room' || msg.code === 'cannot-join') wantRoom = null;
      return;
    case 'notice':
      set({ notices: [...state.notices.slice(-5), { ...msg.notice, seq: ++seq }] });
      return;
    case 'welcome':
      return;
  }
}

export const net = {
  /** Join (or rejoin) a room by code, connecting first if needed. */
  join(code: string) {
    wantRoom = code.toUpperCase();
    if (ws?.readyState === WebSocket.OPEN) send({ t: 'join', code: wantRoom });
    else connect();
  },
  create(settings: Extract<ClientMsg, { t: 'create' }>['settings']) {
    wantRoom = null;
    const go = () => send({ t: 'create', settings });
    if (ws?.readyState === WebSocket.OPEN) go();
    else {
      connect();
      const check = setInterval(() => {
        if (ws?.readyState === WebSocket.OPEN) {
          clearInterval(check);
          go();
        }
      }, 30);
      setTimeout(() => clearInterval(check), 8000);
    }
  },
  leave() {
    wantRoom = null;
    send({ t: 'leave' });
    set({ room: null, game: null, event: null });
  },
  send,
  clearError() {
    set({ error: null });
  },
};
