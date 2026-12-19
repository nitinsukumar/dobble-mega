import { useCallback, useEffect, useRef, useState } from 'react';
import type { Ack } from '../../../shared/lastcall-match.ts';
import { RULES_VERSION, type ClientMsg, type ErrorCode, type RoomView, type ServerMsg } from '../../../shared/lastcall-proto.ts';
import { attemptId } from './input.ts';
import { acceptSnap, estimateOffset } from './versusSync.ts';

export type Net = 'connecting' | 'online' | 'reconnecting';

const seatKey = (code: string) => `lastcall.seat.${code}`;
export function savedSeat(code: string): string | null {
  try {
    return sessionStorage.getItem(seatKey(code));
  } catch {
    return null;
  }
}
function saveSeat(code: string, token: string | null) {
  try {
    if (token) sessionStorage.setItem(seatKey(code), token);
    else sessionStorage.removeItem(seatKey(code));
  } catch {
    /* no session storage: a refresh will ask to join again */
  }
}

export function savedName(): string {
  try {
    return localStorage.getItem('lastcall.name') ?? '';
  } catch {
    return '';
  }
}
export function saveName(name: string) {
  try {
    localStorage.setItem('lastcall.name', name);
  } catch {
    /* ignore */
  }
}

const wsUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/lastcall/ws`;

/**
 * One Versus seat over /lastcall/ws. Reconnects with the seat token (sessionStorage), keeps
 * a server-clock offset from a few pings, drops stale snapshots by revision, and re-sends a
 * submit until it is acknowledged (the server answers a repeated attempt id from its cache).
 */
export function useVersus(start: ClientMsg) {
  const [view, setView] = useState<RoomView | null>(null);
  const [net, setNet] = useState<Net>('connecting');
  const [error, setError] = useState<{ code: ErrorCode; message: string } | null>(null);
  const offset = useRef(0);
  const rev = useRef(0);
  const ws = useRef<WebSocket | null>(null);
  const hello = useRef<ClientMsg>(start);
  const code = useRef<string | null>(null);
  const pending = useRef(new Map<string, { msg: ClientMsg; resolve(a: Ack): void }>());
  const dead = useRef(false);

  const send = useCallback((m: ClientMsg) => {
    const s = ws.current;
    if (s && s.readyState === WebSocket.OPEN) s.send(JSON.stringify(m));
  }, []);

  useEffect(() => {
    dead.current = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      const s = new WebSocket(wsUrl());
      ws.current = s;
      setNet(tries ? 'reconnecting' : 'connecting');
      const samples: { c0: number; s: number; c1: number }[] = [];
      s.onopen = () => {
        s.send(JSON.stringify({ ...hello.current, rulesVersion: RULES_VERSION }));
        for (let i = 0; i < 5; i++) setTimeout(() => s.readyState === WebSocket.OPEN && s.send(JSON.stringify({ t: 'ping', c: performance.now() })), i * 150);
      };
      s.onmessage = (e) => {
        let m: ServerMsg;
        try {
          m = JSON.parse(String(e.data));
        } catch {
          return;
        }
        switch (m.t) {
          case 'pong':
            samples.push({ c0: m.c, s: m.s, c1: performance.now() });
            offset.current = estimateOffset(samples);
            break;
          case 'seated':
            code.current = m.code;
            saveSeat(m.code, m.token);
            hello.current = { t: 'resume', code: m.code, token: m.token };
            tries = 0;
            setNet('online');
            for (const p of pending.current.values()) s.send(JSON.stringify(p.msg));
            break;
          case 'snap':
            if (acceptSnap(rev.current, m)) {
              rev.current = m.rev;
              setView(m.view);
            }
            break;
          case 'ack': {
            const p = pending.current.get(m.ack.attemptId);
            if (p) {
              pending.current.delete(m.ack.attemptId);
              p.resolve(m.ack);
            }
            break;
          }
          case 'error':
            if (m.code === 'bad') break;
            dead.current = true;
            if (m.code !== 'taken' && m.code !== 'version' && code.current) saveSeat(code.current, null);
            setError({ code: m.code, message: m.message });
            s.close();
            break;
        }
      };
      s.onclose = () => {
        if (ws.current !== s || dead.current) return;
        setNet('reconnecting');
        tries++;
        timer = setTimeout(open, Math.min(4000, 300 * 2 ** Math.min(tries, 4)));
      };
    };
    open();
    const online = () => {
      if (dead.current || ws.current?.readyState === WebSocket.OPEN) return;
      clearTimeout(timer);
      open();
    };
    window.addEventListener('online', online);
    return () => {
      dead.current = true;
      clearTimeout(timer);
      window.removeEventListener('online', online);
      ws.current?.close();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = useCallback(
    (matchId: string, beat: number, text: string) =>
      new Promise<Ack>((resolve) => {
        const msg: ClientMsg = { t: 'submit', matchId, beat, attemptId: attemptId(), text };
        pending.current.set(msg.attemptId, { msg, resolve });
        send(msg);
      }),
    [send],
  );

  const leave = useCallback(() => {
    send({ t: 'leave' });
    dead.current = true;
    if (code.current) saveSeat(code.current, null);
    ws.current?.close();
  }, [send]);

  const serverNow = useCallback(() => performance.now() + offset.current, []);

  return { view, net, error, send, submit, leave, serverNow };
}
