import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMsg, RoomView, ServerMsg } from '../../../shared/stack/proto.ts';
import { saveSeat } from './store.ts';

const url = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/stack/ws`;

/** One place in a room. If the connection drops it comes back to it; `seat` goes up each time it does. */
export function useRoom(start: ClientMsg) {
  const [room, setRoom] = useState<{ view: RoomView; at: number; seat: number } | null>(null);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState('');
  const ws = useRef<WebSocket | null>(null);
  const hello = useRef(start);
  const code = useRef<string | null>(null);
  const ended = useRef(false);

  const send = useCallback((m: ClientMsg) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(m));
  }, []);

  useEffect(() => {
    ended.current = false;
    let tries = 0;
    let seat = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      const s = new WebSocket(url());
      ws.current = s;
      s.onopen = () => s.send(JSON.stringify(hello.current));
      s.onmessage = (e) => {
        const m = JSON.parse(String(e.data)) as ServerMsg;
        if (m.t === 'seated') {
          code.current = m.code;
          saveSeat(m.code, m.token);
          hello.current = { t: 'resume', code: m.code, token: m.token };
          tries = 0;
          seat++;
          setOnline(true);
        } else if (m.t === 'room') setRoom({ view: m.view, at: performance.now(), seat });
        else if (m.t === 'error') {
          ended.current = true;
          if (hello.current.t === 'resume') saveSeat(hello.current.code, null);
          setError(m.message);
          s.close();
        }
      };
      s.onclose = () => {
        if (ws.current !== s || ended.current) return;
        setOnline(false);
        timer = setTimeout(open, Math.min(4000, 300 * 2 ** Math.min(tries++, 4)));
      };
    };
    open();
    return () => {
      ended.current = true;
      clearTimeout(timer);
      ws.current?.close();
    };
  }, []);

  const leave = useCallback(() => {
    send({ t: 'leave' });
    ended.current = true;
    if (code.current) saveSeat(code.current, null);
  }, [send]);

  return { room, online, error, send, leave };
}
