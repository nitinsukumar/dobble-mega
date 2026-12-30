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
export const readYou = (): 'man' | 'woman' => {
  try {
    return localStorage.getItem('loveall.you') === 'woman' ? 'woman' : 'man';
  } catch {
    return 'man';
  }
};
export const saveYou = (you: 'man' | 'woman') => {
  try {
    localStorage.setItem('loveall.you', you);
  } catch {
    /* private mode */
  }
};
/** Whether time slows while you aim. */
export const readSlow = () => {
  try {
    return localStorage.getItem('loveall.slow') !== '0';
  } catch {
    return true;
  }
};
export const saveSlow = (on: boolean) => put('loveall.slow', on ? 1 : 0);
