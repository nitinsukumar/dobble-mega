import { Link, Redirect } from 'wouter';
import { tutorialSeen } from './prefs.ts';

/** Task 4 replaces the body with the daily flow; the first-launch redirect stays. */
export function Today() {
  if (!tutorialSeen()) return <Redirect to="/learn" replace />;
  return (
    <div className="pl-page">
      <h1 className="pl-h1">Today's board</h1>
      <div className="pl-card">
        <p>Today's board is on its way. While you wait, you can play the tutorial again or browse the archive.</p>
        <p className="pl-row-links">
          <Link href="/learn" className="pl-btn primary">
            Play the tutorial
          </Link>
          <Link href="/archive" className="pl-btn">
            Archive
          </Link>
        </p>
      </div>
    </div>
  );
}
