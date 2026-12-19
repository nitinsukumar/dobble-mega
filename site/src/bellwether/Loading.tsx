import { GameHubLink } from '../GameHubLink.tsx';

export function Loading() {
  return (
    <div className="bw-page">
      <GameHubLink />
      <p className="bw-muted">Tuning the bells…</p>
    </div>
  );
}
