import type { Format, GroundRow } from './library.ts';
import type { PitchName } from './flight.ts';

/** Who plays what, where and when: everything about the cricket year that isn't in the records. */
export const NATIONS = ['Afghanistan', 'Australia', 'Bangladesh', 'England', 'India', 'Ireland', 'New Zealand', 'Pakistan', 'South Africa', 'Sri Lanka', 'West Indies', 'Zimbabwe'] as const;
export type Nation = (typeof NATIONS)[number];
export interface Power { test: number; odi: number; t20: number }
export interface Side { name: string; power: Power; ground: string; pitch: PitchName }
export interface Tour { name: string; start: string; format: Format; n: number; a: string | null; b: string | null; home: string | null; grounds: string[]; sides: string[] | null }
export interface League { name: string; country: Nation; teams: Side[] }
/** The best in the world that year, best first: who the rankings are measured against. */
export interface Top { id: string; name: string; country: string; at: number }
export type Best = Record<Format, { bat: Top[]; bowl: Top[] }>;
/** Everything a phone needs to build one year of a career. */
export interface SeasonPack { year: number; country: Nation; clubs: Side[]; nations: Side[]; leagues: League[]; tours: Tour[]; grounds: GroundRow[]; best?: Best }

interface Land { first: string; list: string; t20: string; summer: boolean; /** used where the records have no state sides */ clubs?: string[]; league?: { name: string; from: number; day: number } }
export const LANDS: Record<Nation, Land> = {
  India: { first: 'Ranji Trophy', list: 'Vijay Hazare Trophy', t20: 'Syed Mushtaq Ali Trophy', summer: false, league: { name: 'Indian Premier League', from: 2008, day: 92 } },
  Australia: { first: 'Sheffield Shield', list: 'One-Day Cup', t20: 'Big Bash', summer: false, league: { name: 'Big Bash League', from: 2012, day: 44 } },
  England: { first: 'County Championship', list: 'One-Day Cup', t20: 'T20 Blast', summer: true, league: { name: 'The Hundred', from: 2021, day: 212 } },
  Pakistan: { first: 'Quaid-e-Azam Trophy', list: 'National One-Day Cup', t20: 'National T20 Cup', summer: false, clubs: ['Karachi', 'Lahore', 'Rawalpindi', 'Peshawar', 'Faisalabad', 'Multan', 'Sialkot', 'Quetta'], league: { name: 'Pakistan Super League', from: 2016, day: 44 } },
  'South Africa': { first: 'First-Class Series', list: 'One-Day Cup', t20: 'T20 Challenge', summer: false, clubs: ['Titans', 'Lions', 'Dolphins', 'Warriors', 'Cape Cobras', 'Knights'], league: { name: 'SA20', from: 2023, day: 44 } },
  'New Zealand': { first: 'Plunket Shield', list: 'Ford Trophy', t20: 'Super Smash', summer: false, clubs: ['Auckland', 'Canterbury', 'Central Districts', 'Northern Districts', 'Otago', 'Wellington'] },
  'Sri Lanka': { first: 'Premier Trophy', list: 'Premier Limited Overs', t20: 'Clubs T20', summer: false, league: { name: 'Lanka Premier League', from: 2020, day: 182 } },
  'West Indies': { first: 'Four Day Championship', list: 'Super50 Cup', t20: 'Caribbean Twenty20', summer: false, clubs: ['Barbados', 'Jamaica', 'Trinidad and Tobago', 'Guyana', 'Leeward Islands', 'Windward Islands'], league: { name: 'Caribbean Premier League', from: 2013, day: 218 } },
  Bangladesh: { first: 'National Cricket League', list: 'Dhaka Premier League', t20: 'National T20', summer: false, clubs: ['Dhaka', 'Chittagong', 'Khulna', 'Rajshahi', 'Sylhet', 'Barisal'], league: { name: 'Bangladesh Premier League', from: 2012, day: 44 } },
  Zimbabwe: { first: 'Logan Cup', list: 'Pro50 Championship', t20: 'Domestic Twenty20', summer: false, clubs: ['Mashonaland', 'Matabeleland', 'Midlands', 'Manicaland', 'Masvingo', 'Northerns'] },
  Afghanistan: { first: 'Ahmad Shah Abdali Tournament', list: 'Ghazi Amanullah Khan Cup', t20: 'Shpageeza League', summer: false, clubs: ['Band-e-Amir', 'Boost', 'Mis Ainak', 'Speen Ghar', 'Amo Sharks', 'Kabul Eagles'] },
  Ireland: { first: 'Inter-Provincial Championship', list: 'Inter-Provincial Cup', t20: 'Inter-Provincial Trophy', summer: true, clubs: ['Leinster Lightning', 'Munster Reds', 'North-West Warriors', 'Northern Knights'] },
};
/** The country behind a side the records don't have. */
export const BUILT = new Map<string, Nation>(NATIONS.flatMap((n) => (LANDS[n].clubs ?? []).map((c) => [c, n] as [string, Nation])));

export interface Cup { name: string; format: Format; day: number; host: Nation; size: number }
/** The world tournaments, on roughly the right dates. */
export const CUPS: Record<number, Cup[]> = {
  2000: [{ name: 'Champions Trophy', format: 'odi', day: 277, host: 'Zimbabwe', size: 8 }], 2002: [{ name: 'Champions Trophy', format: 'odi', day: 255, host: 'Sri Lanka', size: 8 }],
  2003: [{ name: 'World Cup', format: 'odi', day: 40, host: 'South Africa', size: 12 }], 2004: [{ name: 'Champions Trophy', format: 'odi', day: 254, host: 'England', size: 8 }],
  2006: [{ name: 'Champions Trophy', format: 'odi', day: 280, host: 'India', size: 8 }], 2007: [{ name: 'World Cup', format: 'odi', day: 72, host: 'West Indies', size: 12 }, { name: 'T20 World Cup', format: 't20', day: 254, host: 'South Africa', size: 12 }],
  2009: [{ name: 'T20 World Cup', format: 't20', day: 156, host: 'England', size: 12 }, { name: 'Champions Trophy', format: 'odi', day: 265, host: 'South Africa', size: 8 }], 2010: [{ name: 'T20 World Cup', format: 't20', day: 146, host: 'West Indies', size: 12 }],
  2011: [{ name: 'World Cup', format: 'odi', day: 50, host: 'India', size: 12 }], 2012: [{ name: 'T20 World Cup', format: 't20', day: 262, host: 'Sri Lanka', size: 12 }], 2013: [{ name: 'Champions Trophy', format: 'odi', day: 157, host: 'England', size: 8 }],
  2014: [{ name: 'T20 World Cup', format: 't20', day: 70, host: 'Bangladesh', size: 12 }], 2015: [{ name: 'World Cup', format: 'odi', day: 45, host: 'Australia', size: 12 }], 2016: [{ name: 'T20 World Cup', format: 't20', day: 70, host: 'India', size: 12 }],
  2017: [{ name: 'Champions Trophy', format: 'odi', day: 152, host: 'England', size: 8 }], 2019: [{ name: 'World Cup', format: 'odi', day: 150, host: 'England', size: 10 }],
  2021: [{ name: 'World Test Championship', format: 'test', day: 168, host: 'England', size: 2 }, { name: 'T20 World Cup', format: 't20', day: 290, host: 'India', size: 12 }], 2022: [{ name: 'T20 World Cup', format: 't20', day: 289, host: 'Australia', size: 12 }],
  2023: [{ name: 'World Test Championship', format: 'test', day: 158, host: 'England', size: 2 }, { name: 'World Cup', format: 'odi', day: 278, host: 'India', size: 10 }], 2024: [{ name: 'T20 World Cup', format: 't20', day: 153, host: 'West Indies', size: 12 }],
  2025: [{ name: 'Champions Trophy', format: 'odi', day: 50, host: 'Pakistan', size: 8 }, { name: 'World Test Championship', format: 'test', day: 162, host: 'England', size: 2 }], 2026: [{ name: 'T20 World Cup', format: 't20', day: 38, host: 'India', size: 12 }],
  2027: [{ name: 'World Test Championship', format: 'test', day: 162, host: 'England', size: 2 }, { name: 'World Cup', format: 'odi', day: 283, host: 'South Africa', size: 12 }],
};
/** Trophies two nations play for, whoever is at home. */
const PRIZE: [string, string, string][] = [['England', 'Australia', 'The Ashes'], ['India', 'Australia', 'Border-Gavaskar Trophy'], ['India', 'England', 'Pataudi Trophy'], ['West Indies', 'Australia', 'Frank Worrell Trophy'], ['South Africa', 'England', 'Basil D’Oliveira Trophy'], ['India', 'South Africa', 'Freedom Trophy'], ['New Zealand', 'Australia', 'Trans-Tasman Trophy'], ['England', 'West Indies', 'Richards-Botham Trophy']];
export const prizeOf = (a: string, b: string) => PRIZE.find(([x, y]) => (x === a && y === b) || (x === b && y === a))?.[2] ?? null;
export const isNation = (s: string): s is Nation => (NATIONS as readonly string[]).includes(s);
/** Test cricket came late to some. */
export const playsTests = (n: string, year: number) => (n === 'Afghanistan' || n === 'Ireland' ? year >= 2018 : n === 'Zimbabwe' ? year < 2006 || year > 2011 : true);
/** "India A" is everyone just outside the India side. */
export const secondString = (name: string) => (name.endsWith(' A') && isNation(name.slice(0, -2)) ? (name.slice(0, -2) as Nation) : null);
