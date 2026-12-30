const num = (key: string) => {
  try {
    return Math.max(0, Math.floor(Number(localStorage.getItem(key)) || 0));
  } catch {
    return 0;
  }
};
const put = (key: string, n: number) => {
  try {
    localStorage.setItem(key, String(n));
  } catch {
    /* private mode */
  }
};

/** Opponents beaten so far, which is also the next one's place on the ladder. */
export const readLadder = () => num('loveall.ladder');
export const saveLadder = (n: number) => put('loveall.ladder', Math.max(n, readLadder()));
export const readRally = () => num('loveall.rally');
export const saveRally = (n: number) => put('loveall.rally', Math.max(n, readRally()));
export const played = () => num('loveall.played');
export const notePlayed = () => put('loveall.played', played() + 1);
const text = (key: string) => {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};
const keep = (key: string, v: string) => {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* private mode */
  }
};
/** The name of whoever you play as. Before there were characters it was a man or a woman. */
export const readHero = () => text('loveall.hero') || (text('loveall.you') === 'woman' ? 'Zoya' : 'Kabir');
export const saveHero = (name: string) => keep('loveall.hero', name);
/** Whether the story has been introduced. */
export const introSeen = () => text('loveall.intro') === '1';
export const noteIntro = () => keep('loveall.intro', '1');
