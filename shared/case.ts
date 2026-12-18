/**
 * Case Closed? content schema. Episodes are data: a list of chapters, each a
 * list of steps the player goes through in order. The story itself lives in
 * server/cases/ (kept out of the public repo); only this shape is public.
 *
 * Inline text supports a tiny markup:
 *   **bold**   _italic_   ~~struck~~   {phrase|tapId}  (a tappable phrase in a report)
 */

export type Inline = string;

/** A piece of evidence: what lands in the notebook and on connect boards. */
export interface Card {
  id: string;
  kind: 'doc' | 'photo' | 'statement' | 'message' | 'note' | 'record';
  title: string;
  /** small line under the title: who, when, where from */
  meta?: string;
  body?: Inline;
  /** a list of speakers and lines (statements, chat threads) */
  lines?: { who?: string; text: Inline; time?: string }[];
  /** a drawn scene id (photos, plans) */
  scene?: string;
}

export interface Hints {
  /** three steps: a nudge, where to look, the answer */
  hints: [string, string, string];
}

/** A finding goes into the notebook when the step is done. */
interface Base {
  id: string;
  finding?: Inline;
  /** the line pinned at the top while on this step */
  pinned?: Inline;
  /** coach line shown once, small */
  coach?: string;
}

export interface TitleStep extends Base {
  kind: 'title';
  title: string;
  subtitle: string;
  action: string;
}

/** A typed document with tappable phrases. One primary action moves on. */
export interface ReportStep extends Base {
  kind: 'report';
  heading: string;
  meta?: string;
  body: Inline;
  stamp?: string;
  /** replies to tappable phrases ({phrase|id} in body) */
  taps: Record<string, { reply: Inline; note?: Inline }>;
  /** taps that must be made before the action appears (otherwise the action is always there) */
  requireTaps?: string[];
  action: { label: string; reply?: Inline; then?: string };
  badge?: string;
}

/** A narrative or document screen: read, then continue. */
export interface StoryStep extends Base {
  kind: 'story';
  title?: string;
  body?: Inline;
  card?: Card;
  /** add these cards to the notebook */
  give?: string[];
  action: string;
}

export interface Hotspot {
  label: string;
  text: Inline;
}

/** A drawn scene with hotspots. 'link' = tap a detail then the record it agrees with; 'tap' = tap the one detail that answers. */
export interface SceneStep extends Base, Hints {
  kind: 'scene';
  prompt: Inline;
  instruction: string;
  scene: string;
  sceneMeta?: string;
  hotspots: Record<string, Hotspot>;
  mode: 'link' | 'tap';
  /** link mode */
  records?: { id: string; title: string; text: Inline }[];
  /** link mode: which hotspots agree with which record, and the reply when linked */
  agrees?: Record<string, { record: string; reply: Inline }>;
  /** tap mode: the accepted hotspot ids */
  answer?: string[];
  /** replies for specific wrong taps (tap mode) or hotspots that agree with no record (link mode) */
  wrong?: Record<string, Inline>;
  wrongDefault: Inline;
  success: Inline;
}

/** Pick questions to open evidence cards. */
export interface AskStep extends Base {
  kind: 'ask';
  prompt: Inline;
  options: { label: string; card: string }[];
  /** how many must be opened before moving on (default: all) */
  min?: number;
  action: string;
}

/** Pick two evidence cards that go together. One or more rounds. */
export interface ConnectStep extends Base, Hints {
  kind: 'connect';
  cards: string[];
  rounds: { prompt: Inline; answers: [string, string][]; reply: Inline }[];
  /** specific replies for specific wrong pairs, matched in any order */
  wrong?: { pair: [string, string]; reply: Inline }[];
  wrongDefault: Inline;
}

/** Questions to a person. Required ones must be asked. */
export interface InterviewStep extends Base {
  kind: 'interview';
  person: { name: string; role: string };
  intro: Inline;
  opener?: Inline;
  /** who: when one screen questions several people, the person this question goes to */
  questions: { id: string; q: string; a: Inline; who?: string; required?: boolean; give?: string[]; after?: string }[];
  /** shown once this many optional questions have been asked without the required ones done */
  nudge?: { after: number; text: Inline };
  action: string;
}

/** Find the sentence shared by several statements. */
export interface HighlightStep extends Base, Hints {
  kind: 'highlight';
  prompt: Inline;
  statements: { who: string; text: string }[];
  answer: string;
  /** replies for near misses: the first entry whose text appears in the tapped sentence wins. {who} is filled in. */
  wrong?: { match: string; reply: Inline }[];
  success: Inline;
  wrongDefault: Inline;
}

/** Place each person where a witness or photo puts them. */
export interface TimelineStep extends Base, Hints {
  kind: 'timeline';
  prompt: Inline;
  window: string;
  places: { id: string; label: string }[];
  people: { name: string; answer: string; source: Inline; wrong?: Inline; fixed?: boolean; ok?: string[] }[];
  /** optional second choice per row: who saw them. A row with ok[] needs at least one of those picked. */
  sources?: { id: string; label: string; trusted?: boolean }[];
  /** cards to consult while placing */
  cards?: string[];
  success: Inline;
  wrongDefault: Inline;
}

/** One right answer among options (also used for matches). */
export interface ChooseStep extends Base, Hints {
  kind: 'choose';
  prompt: Inline;
  cards?: string[];
  options: { label: string; reply: Inline; correct?: boolean }[];
  success: Inline;
}

/** The accusation. Checked on the server, so the answer isn't in the app. */
export interface AccuseStep extends Base {
  kind: 'accuse';
  prompt: Inline;
  suspects: string[];
  /** fills {she} {her} {hers} in the option labels for the chosen suspect */
  pronouns?: Record<string, 'she' | 'he'>;
  opportunity: { id: string; label: string }[];
  proof: { id: string; label: string }[];
  motive: { id: string; label: string }[];
}

/** End of a chapter: correct the summary, maybe search, then next. */
export interface EndStep extends Base {
  kind: 'end';
  correction?: { strike: string; write: Inline };
  search?: { label: string; result: Inline };
  closing?: Inline;
  /** a scene to replay (the final twist) */
  replay?: { scene: string; caption: Inline };
  next?: string;
}

export type Step =
  | TitleStep
  | ReportStep
  | StoryStep
  | SceneStep
  | AskStep
  | ConnectStep
  | InterviewStep
  | HighlightStep
  | TimelineStep
  | ChooseStep
  | AccuseStep
  | EndStep;

export interface Chapter {
  n: number;
  title: string;
  cards: Record<string, Card>;
  steps: Step[];
}

export interface EpisodeInfo {
  id: string;
  title: string;
  blurb: string;
  /** written chapters, then any still to come (soon: true, no title shown) */
  chapters: { n: number; title: string; soon?: boolean }[];
}

/** What the server checks an accusation against. */
export interface Accusation {
  suspect: string;
  opportunity: string;
  proof: string;
  motive?: string;
}
export interface AccuseResult {
  correct: boolean;
  /** the sergeant's line: what's missing, or confirmation */
  feedback: Inline;
  motiveBonus?: boolean;
  /** after a correct accusation: verdicts and epilogue */
  verdicts?: Inline[];
  epilogue?: { title: string; body: Inline }[];
}

export interface Episode {
  id: string;
  title: string;
  blurb: string;
  chapters: Chapter[];
  /** how many chapters the episode will have, when some aren't written yet */
  planned?: number;
  judge(a: Accusation): AccuseResult;
}

/** Saved per player per episode. */
export interface CaseProgress {
  /** chapters finished (1-based count) */
  done: number;
  /** stars per finished chapter */
  stars: number[];
  /** the chapter in progress and where in it */
  current?: { chapter: number; step: number; state: StepState };
  solved?: boolean;
  tries?: number;
}

/** Everything a player has gathered and spent within the chapter in progress. */
export interface StepState {
  findings: Inline[];
  cards: string[];
  penalty: number;
  /** tapped phrases, opened options etc., keyed by step id */
  seen: Record<string, string[]>;
}

/** 3 stars with no help; each hint costs 1 point, each skip 2. */
export function starsFor(penalty: number): number {
  return penalty === 0 ? 3 : penalty <= 2 ? 2 : 1;
}
