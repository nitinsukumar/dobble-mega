import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

/** Lists every file The Long Innings can ask for, so a phone can fetch them all ahead and play without a connection. */
export function inningsKit(): Plugin {
  return {
    name: 'innings-kit',
    enforce: 'post',
    generateBundle(_, bundle) {
      const text = (name: string) => { const f = bundle[name]!; return f.type === 'chunk' ? f.code : /\.(js|css|html)$/.test(name) ? String(typeof f.source === 'string' ? f.source : Buffer.from(f.source)) : ''; };
      const names = Object.keys(bundle).filter((n) => n.startsWith('assets/') && !n.endsWith('.woff') && !n.endsWith('.map'));
      const start = 'innings/index.html';
      if (!bundle[start]) return this.error('The Long Innings has no page to list');
      const seen = new Set<string>();
      const look = [start];
      for (let n = look.pop(); n; n = look.pop()) {
        const t = text(n);
        if (t) for (const x of names) if (!seen.has(x) && t.includes(x.slice('assets/'.length))) { seen.add(x); look.push(x); }
      }
      const size = (n: string) => { const f = bundle[n]!; return Buffer.byteLength(f.type === 'chunk' ? f.code : f.source); };
      const files = [...[...seen].sort().map((n) => ({ at: `/${n}`, size: size(n) })), ...['/innings-favicon.svg', '/manifest.webmanifest', '/apple-touch-icon.png'].map((at) => ({ at, size: 4000 }))];
      const build = createHash('sha256').update(text(start) + files.map((f) => f.at).join()).digest('hex').slice(0, 16);
      this.emitFile({ type: 'asset', fileName: 'innings-offline.json', source: JSON.stringify({ build, files }) });
    },
  };
}
