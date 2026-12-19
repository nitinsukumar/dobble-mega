/** Server time estimate: offset = server − client, from the sample with the smallest round trip. */
export function estimateOffset(samples: { c0: number; s: number; c1: number }[]): number {
  let best: { c0: number; s: number; c1: number } | null = null;
  for (const x of samples) if (!best || x.c1 - x.c0 < best.c1 - best.c0) best = x;
  return best ? best.s - (best.c0 + best.c1) / 2 : 0;
}

/** Snapshots carry an increasing revision; anything not newer than what we hold is stale. */
export const acceptSnap = (lastRev: number, msg: { rev: number }) => msg.rev > lastRev;
