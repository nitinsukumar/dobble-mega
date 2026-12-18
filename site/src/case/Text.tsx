import type { ReactNode } from 'react';

/**
 * Renders the content markup: **bold**, _italic_, ~~struck~~, ^^handwritten^^, {phrase|tapId},
 * and blank lines as paragraph breaks. Tappable phrases call onTap.
 */
export function Text({ text, onTap, tapped, block }: { text: string; onTap?(id: string): void; tapped?: string[]; block?: boolean }) {
  const paras = block ? text.split(/\n{2,}/) : [text];
  const out = paras.map((p, i) => {
    const parts = renderInline(p, onTap, tapped);
    return block ? <p key={i}>{parts}</p> : <span key={i}>{parts}</span>;
  });
  return <>{out}</>;
}

const TOKEN = /(\*\*[^*]+\*\*|~~[^~]+~~|\^\^[^^]+\^\^|\{[^}|]+\|[^}]+\}|(?<![\w])_[^_]+_(?![\w])|\n)/g;

function renderInline(s: string, onTap?: (id: string) => void, tapped?: string[]): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of s.matchAll(TOKEN)) {
    if (m.index! > last) nodes.push(s.slice(last, m.index));
    const t = m[0];
    if (t === '\n') nodes.push(<br key={k++} />);
    else if (t.startsWith('**')) nodes.push(<strong key={k++}>{renderInline(t.slice(2, -2), onTap, tapped)}</strong>);
    else if (t.startsWith('~~')) nodes.push(<s key={k++}>{t.slice(2, -2)}</s>);
    else if (t.startsWith('^^'))
      nodes.push(
        <span key={k++} className="cc-hand">
          {renderInline(t.slice(2, -2), onTap, tapped)}
        </span>,
      );
    else if (t.startsWith('_')) nodes.push(<em key={k++}>{t.slice(1, -1)}</em>);
    else {
      const [phrase, id] = t.slice(1, -1).split('|');
      nodes.push(
        onTap ? (
          <span
            key={k++}
            role="button"
            tabIndex={0}
            className={`tap ${tapped?.includes(id!) ? 'tapped' : ''}`}
            onClick={() => onTap(id!)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onTap(id!);
              }
            }}
          >
            {phrase}
          </span>
        ) : (
          <span key={k++} className="tap-static">
            {phrase}
          </span>
        ),
      );
    }
    last = m.index! + t.length;
  }
  if (last < s.length) nodes.push(s.slice(last));
  return nodes;
}
