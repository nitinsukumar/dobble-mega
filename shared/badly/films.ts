import english from './english.ts';
import hindi from './hindi.ts';
import tamil from './tamil.ts';
import malayalam from './malayalam.ts';

export const LANGS = ['english', 'hindi', 'tamil', 'malayalam'] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_NAME: Record<Lang, string> = { english: 'English', hindi: 'Hindi', tamil: 'Tamil', malayalam: 'Malayalam' };

export interface Film {
  id: string;
  lang: Lang;
  title: string;
  year: number;
  /** from terrible to nearly fair */
  clues: [string, string, string];
}

const parse = (lang: Lang, text: string): Film[] =>
  text.trim().split('\n').map((line) => {
    const [title, year, ...clues] = line.split(' | ').map((s) => s.trim());
    return { id: `${lang}:${title}`, lang, title, year: Number(year), clues: clues as Film['clues'] };
  });

export const FILMS: Film[] = [...parse('english', english), ...parse('hindi', hindi), ...parse('tamil', tamil), ...parse('malayalam', malayalam)];
