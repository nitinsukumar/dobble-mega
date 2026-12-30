/** Faces, by the avatar each came from, with the arm colour that matches. */
export const FACES = {
  arjun: { file: 'head-maleadult17', skin: '#a8744c' },
  dev: { file: 'head-medicalmale01', skin: '#cf9d80' },
  imran: { file: 'head-maleadult15', skin: '#b07f4e' },
  rohan: { file: 'head-maleadult10', skin: '#c08a50' },
  marlon: { file: 'head-maleadult12', skin: '#6a4431' },
  andre: { file: 'head-maleadult04', skin: '#a87a5a' },
  kemar: { file: 'head-sportsmale03', skin: '#b98459' },
  jack: { file: 'head-maleadult08', skin: '#dba583' },
  tom: { file: 'head-maleadult11', skin: '#dfa88e' },
  ben: { file: 'head-maleadult16', skin: '#dcae9a' },
  will: { file: 'head-sportsmale02', skin: '#d9a48c' },
} as const;
export type FaceId = keyof typeof FACES;

export interface Kit { shirt: string; sleeve: string; trousers: string; shoe: string; trim: string; name?: string; number?: string; /** a left-hander's figure is drawn in a mirror, so the writing is too */ mirror?: boolean }

/** How long a run-up takes, seconds. */
export const RUN = { fast: 2.7, spin: 2.1 };
