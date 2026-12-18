const KEY = 'pocket.tutorialSeen';

export const tutorialSeen = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true; // no storage: do not trap anyone in the tutorial
  }
};

export const markTutorialSeen = () => {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    /* private mode: the tutorial simply shows again */
  }
};
