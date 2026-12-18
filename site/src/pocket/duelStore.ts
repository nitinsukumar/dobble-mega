/** What a browser remembers about duels: its seat token for each room, and the name it plays under. */
const NAME_KEY = 'pocket.name';
const seatKey = (code: string) => `pocket.duel.${code.toLowerCase()}`;

export const readName = (): string => {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
};
export const saveName = (name: string) => {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* private mode: the name is asked for again */
  }
};

export const readSeat = (code: string): string | null => {
  try {
    return localStorage.getItem(seatKey(code));
  } catch {
    return null;
  }
};
export const saveSeat = (code: string, token: string) => {
  try {
    localStorage.setItem(seatKey(code), token);
  } catch {
    /* private mode: a reload asks to join again, and the server hands the same seat back only with the token */
  }
};
export const forgetSeat = (code: string) => {
  try {
    localStorage.removeItem(seatKey(code));
  } catch {
    /* nothing stored */
  }
};
