import { useEffect, useState } from 'react';
import { parsePack, type Pack, type Puzzle } from '../../../shared/bellwether.ts';

/** The puzzle pack is its own lazily loaded chunk; the service worker keeps it for offline play. */
let loading: Promise<Pack> | null = null;
export function loadPack(): Promise<Pack> {
  loading ??= import('../../../bellwether-kit/puzzles/towers.json').then((m) => parsePack(m.default));
  return loading;
}

let loaded: Pack | null = null;
export function usePack(): Pack | null {
  const [pack, setPack] = useState(loaded);
  useEffect(() => {
    if (pack) return;
    let live = true;
    loadPack().then((p) => {
      loaded = p;
      if (live) setPack(p);
    });
    return () => { live = false; };
  }, [pack]);
  return pack;
}

export const findPuzzle = (pack: Pack, id: string): Puzzle | undefined => pack.puzzles.find((p) => p.id === id.toUpperCase());

/** The puzzle after this one in pack order (Easy, Medium, Hard), or null at the end. */
export function nextPuzzle(pack: Pack, id: string): Puzzle | null {
  const i = pack.puzzles.findIndex((p) => p.id === id);
  return i >= 0 && i + 1 < pack.puzzles.length ? pack.puzzles[i + 1] : null;
}
