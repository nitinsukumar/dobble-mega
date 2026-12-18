import type { ClientMsg, ServerMsg } from '../../../shared/pocket-duel.ts';

export type LinkState = 'connecting' | 'open' | 'reconnecting' | 'closed';

/** An action as the caller writes it: the socket adds the action id. */
export type Action =
  | { t: 'bid'; roundId: number; bid: number }
  | { t: 'tap'; roundId: number; row: number; col: number }
  | { t: 'concede'; roundId: number }
  | { t: 'rematch' };

export interface DuelSocketOptions {
  code: string;
  token: string;
  onMsg(m: ServerMsg): void;
  onLink(s: LinkState): void;
  /** the server refused this seat (bad token): do not reconnect */
  onAuthFail(): void;
}

export interface DuelSocket {
  /** sends an action with a fresh action id (also returned); false if the socket is not open */
  send(a: Action): string | null;
  /** takes the seat back after another tab took it, and reconnects */
  reconnect(): void;
  close(): void;
}

/** Backoff for reconnects: 0.4 s, 0.8 s, 1.6 s ... capped at 8 s, with a little jitter. */
export const backoffMs = (attempt: number, jitter = Math.random()): number => Math.round(Math.min(8000, 400 * 2 ** attempt) * (0.85 + jitter * 0.3));

// A random prefix per page load plus a counter: monotonic within a client, and unique across reloads
// (the server remembers every action id it has taken per seat).
const clientId = Math.random().toString(36).slice(2, 8);
let counter = 0;
export const nextActionId = () => `${clientId}-${++counter}`;

/**
 * Dev builds, or a tab first opened with ?e2e, expose the socket so a test can resend an action.
 * Read once when the page loads (a later in-app navigation drops the query), and never on in a plain production tab.
 */
const EXPOSE_FOR_TESTS = ((): boolean => {
  try {
    if (import.meta.env?.DEV) return true;
    if (new URLSearchParams(location.search).has('e2e')) sessionStorage.setItem('pl.e2e', '1');
    return sessionStorage.getItem('pl.e2e') === '1';
  } catch {
    return false;
  }
})();

export interface TestHandle {
  /** the last action sent, with its action id */
  lastSent: ClientMsg | null;
  /** sends this message as it is (a test resends a duplicate action id) */
  raw(m: ClientMsg): void;
  /** closes the transport without telling the client, so it reconnects */
  drop(): void;
}
declare global {
  interface Window {
    __plSocket?: TestHandle;
  }
}

const wsUrl = (code: string, token: string) =>
  `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/pocket/ws?code=${encodeURIComponent(code)}&token=${encodeURIComponent(token)}`;

/** One room's WebSocket: reconnects with backoff, and tells the caller what it hears. */
export function openDuelSocket(o: DuelSocketOptions): DuelSocket {
  let ws: WebSocket | null = null;
  let attempt = 0;
  let timer = 0;
  let stopped = false;
  let heard = false;
  /** a bid sent but not yet answered: sent again after a reconnect (the server counts an action id once) */
  let pendingBid: ClientMsg | null = null;
  const test: TestHandle | null = EXPOSE_FOR_TESTS ? { lastSent: null, raw: (m) => ws?.send(JSON.stringify(m)), drop: () => ws?.close() } : null;
  if (test) window.__plSocket = test;

  const connect = () => {
    if (stopped) return;
    o.onLink(attempt === 0 && !heard ? 'connecting' : 'reconnecting');
    const sock = new WebSocket(wsUrl(o.code, o.token));
    ws = sock;
    sock.onopen = () => {
      attempt = 0;
      o.onLink('open');
      if (pendingBid && sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(pendingBid));
    };
    sock.onmessage = (e) => {
      let m: ServerMsg;
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (m.t === 'view') heard = true;
      if ((m.t === 'ack' || m.t === 'reject' || m.t === 'error') && m.actionId && pendingBid && 'actionId' in pendingBid && m.actionId === pendingBid.actionId) pendingBid = null;
      if (m.t === 'error' && m.code === 'invalid' && !heard && !m.actionId) {
        stopped = true;
        o.onAuthFail();
        return;
      }
      if (m.t === 'taken' || m.t === 'expired') {
        stopped = true;
        o.onLink('closed');
      }
      o.onMsg(m);
    };
    sock.onclose = () => {
      if (ws !== sock) return; // a socket we already let go of
      ws = null;
      if (stopped) return;
      o.onLink('reconnecting');
      timer = window.setTimeout(connect, backoffMs(attempt++));
    };
  };
  connect();

  return {
    send(a) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return null;
      const actionId = nextActionId();
      const msg = { ...a, actionId } as ClientMsg;
      if (msg.t === 'bid') pendingBid = msg;
      if (test) test.lastSent = msg;
      ws.send(JSON.stringify(msg));
      return actionId;
    },
    reconnect() {
      clearTimeout(timer);
      stopped = false;
      attempt = 0;
      const old = ws;
      ws = null;
      old?.close();
      connect();
    },
    close() {
      stopped = true;
      clearTimeout(timer);
      const old = ws;
      ws = null;
      old?.close();
      if (test && window.__plSocket === test) delete window.__plSocket;
    },
  };
}
