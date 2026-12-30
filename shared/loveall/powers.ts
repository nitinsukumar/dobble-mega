/** What a full star does to a shot. The ball still obeys the physics up to its first bounce. */
export interface Power {
  name: string;
  about: string;
  color: string;
  /** against the player's ordinary hard shot */
  pace: number;
  top: number;
  /** swerve in the air, rad/s, positive towards the hitter's right */
  curl?: number;
  /** what the first bounce does with the speed the ball has: along, up, and a kick sideways in m/s */
  bounce?: { on?: number; up?: number; kick?: number };
  /** the receiver runs this much slower for this ball */
  legs?: number;
  /** and is this much less accurate with it */
  shake?: number;
  /** the ball can't be seen in the middle of its flight */
  hide?: boolean;
}

export const POWERS = {
  monsoon: { name: 'Monsoon Drive', about: 'A drenching blow that is hard to answer cleanly.', color: '#39a7ff', pace: 1.15, top: 180, shake: 1.7 },
  kite: { name: 'Kite Cutter', about: 'Swerves out wide, then snaps back in.', color: '#ff5fa8', pace: 0.95, top: 160, curl: 330 },
  nap: { name: 'Sunday Nap', about: 'So relaxing that nobody can run.', color: '#ffc531', pace: 0.85, top: 160, legs: 0.5 },
  elevator: { name: 'Sky Elevator', about: 'Bounces right over your head.', color: '#a86bff', pace: 0.9, top: 260, bounce: { on: 0.8, up: 1.7 }, shake: 1.3 },
  cheese: { name: 'Cheese Slicer', about: 'Lands and hardly gets up again.', color: '#3fe0c5', pace: 0.8, top: -160, bounce: { on: 0.35, up: 0.55 }, legs: 0.6 },
  rush: { name: 'Rush Hour', about: 'Speeds up off the ground.', color: '#6d7bff', pace: 1.05, top: 120, bounce: { on: 1.35, up: 0.7 } },
  whirl: { name: 'Whirligig', about: 'Swerves one way and jumps the other.', color: '#ff7a3d', pace: 0.95, top: 260, curl: -240, bounce: { kick: 5 } },
  thunder: { name: 'Thunderclap', about: 'The fastest ball on the island.', color: '#ffe95c', pace: 1.35, top: 160, shake: 1.4 },
  vanish: { name: 'Now You Don’t', about: 'Disappears halfway. Trust the ring.', color: '#54e07f', pace: 0.95, top: 170, hide: true, legs: 0.8 },
  wall: { name: 'Brick Wall', about: 'Heavy as a house. Replies go astray.', color: '#ff6f7d', pace: 0.95, top: 230, shake: 2.2 },
  eureka: { name: 'Eureka!', about: 'Every trick at once.', color: '#d9b3ff', pace: 1.1, top: 200, curl: 220, bounce: { kick: -4 }, shake: 1.4 },
} satisfies Record<string, Power>;
export type PowerId = keyof typeof POWERS;
export const powerOf = (id: PowerId): Power => POWERS[id];

export type Kind = 'All-round' | 'Power' | 'Speed' | 'Technique' | 'Tricky';
export interface Stats {
  /** m/s */
  legs: number;
  /** against 1: pace of every shot, size of the circle, and how fast the star fills */
  pace: number;
  wide: number;
  fill: number;
}
export const KINDS: Record<Kind, Stats & { about: string }> = {
  'All-round': { legs: 4.3, pace: 1, wide: 1, fill: 1, about: 'Good at everything.' },
  Power: { legs: 3.9, pace: 1.1, wide: 1.08, fill: 1, about: 'Hits hard, runs slowly.' },
  Speed: { legs: 5, pace: 0.96, wide: 1, fill: 1, about: 'Gets to everything.' },
  Technique: { legs: 4.2, pace: 0.98, wide: 0.8, fill: 1, about: 'A smaller circle.' },
  Tricky: { legs: 4.2, pace: 0.96, wide: 1, fill: 1.4, about: 'The star fills faster.' },
};
