import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bouncersLeft, lawsFor, outside, resources, revised } from './laws.ts';

const at = (kind: 'test' | 'odi' | 't20', year: number, day = 183, level: 'country' | 'league' | 'a' | 'club' = 'country', more = {}) => lawsFor({ kind, year, day, level, ...more });

test('the circle follows the rules of the day', () => {
  const over = (year: number, day: number, n: number) => outside(at('odi', year, day), n, 50);
  assert.deepEqual([0, 14, 15, 49].map((n) => over(2003, 40, n)), [2, 2, 5, 5], 'fifteen overs, before July 2005');
  assert.deepEqual([9, 10, 19, 20, 45].map((n) => over(2007, 72, n)), [2, 2, 2, 5, 5], 'three powerplays, two outside in each');
  assert.deepEqual([9, 12, 17].map((n) => over(2009, 100, n)), [2, 3, 5], 'three outside in the later ones from October 2008');
  assert.equal(over(2011, 50, 47), 3, 'the batting side saves its powerplay for the end');
  assert.deepEqual([9, 12, 16, 22, 37, 45].map((n) => over(2012, 183, n)), [2, 5, 3, 5, 3, 5], 'both between overs 16 and 40 from October 2011');
  assert.deepEqual([9, 12, 37, 45].map((n) => over(2013, 183, n)), [2, 4, 3, 4], 'four outside from October 2012');
  assert.deepEqual([9, 12, 37, 45].map((n) => over(2019, 183, n)), [2, 4, 4, 5], 'no batting powerplay from July 2015');
  assert.deepEqual([5, 6].map((n) => outside(at('t20', 2010), n, 20)), [2, 5]);
  assert.deepEqual([1, 2].map((n) => outside(at('t20', 2010), n, 8)), [2, 5], 'shorter innings, shorter powerplay');
  assert.equal(outside(at('test', 2010), 3, 90), 9);
});
test('new balls, free hits and bouncers change on their dates', () => {
  assert.deepEqual([[2011, 100], [2011, 300], [2025, 100], [2025, 200]].map(([y, d]) => at('odi', y!, d).balls), ['one', 'two', 'two', 'two-then-one']);
  assert.deepEqual([at('odi', 2007, 100).free, at('odi', 2008).free, at('odi', 2016).free, at('t20', 2007, 254).free, at('test', 2020).free], ['none', 'foot', 'all', 'foot', 'none']);
  assert.deepEqual([at('odi', 2005).bouncers, at('odi', 2013).bouncers, at('test', 2005).bouncers, at('t20', 2023, 100, 'league', { comp: 'Indian Premier League' }).bouncers, at('t20', 2024, 100, 'league', { comp: 'Indian Premier League' }).bouncers], [1, 2, 2, 1, 2]);
  assert.equal(bouncersLeft(at('odi', 2005), 1), 0);
});
test('reviews by year, format and competition', () => {
  assert.deepEqual([at('test', 2008).reviews, at('test', 2012).reviews, at('test', 2021).reviews], [0, 2, 3]);
  assert.deepEqual([at('odi', 2010).reviews, at('odi', 2015).reviews, at('odi', 2022).reviews], [0, 1, 2]);
  assert.deepEqual([at('t20', 2016).reviews, at('t20', 2018).reviews, at('t20', 2022).reviews], [0, 1, 2]);
  assert.deepEqual([at('t20', 2017, 100, 'league').reviews, at('t20', 2018, 100, 'league').reviews, at('t20', 2022, 100, 'league').reviews], [0, 1, 2]);
  assert.equal(at('test', 2022, 100, 'club').reviews, 0, 'no replays in state cricket');
  assert.deepEqual([at('test', 2012).keep, at('test', 2018).keep], [false, true], 'umpire’s call costs you the review until late 2017');
});
test('ties are settled the way they were that year', () => {
  assert.deepEqual([at('t20', 2007).tie, at('t20', 2012).tie, at('t20', 2021).tie], ['bowl-out', 'count', 'repeat']);
  assert.equal(at('odi', 2015).tie, 'tie');
  assert.deepEqual([2007, 2011, 2019, 2023].map((y) => at('odi', y, 183, 'country', { knockout: true }).tie), ['tie', 'count', 'count', 'repeat']);
  assert.equal(at('test', 2015).tie, 'tie');
});
test('the impact player is the IPL’s, from 2023', () => {
  const ipl = { comp: 'Indian Premier League' };
  assert.deepEqual([at('t20', 2022, 100, 'league', ipl).impact, at('t20', 2023, 100, 'league', ipl).impact, at('t20', 2023, 100, 'league', { comp: 'Big Bash League' }).impact, at('t20', 2024).impact], [false, true, false, false]);
});
test('resources run down with overs and wickets, and rain moves the target the right way', () => {
  assert.ok(Math.abs(resources(50, 0) - 100) < 0.6);
  assert.ok(Math.abs(resources(20, 0) - 56.6) < 1);
  assert.ok(Math.abs(resources(10, 5) - 26.1) < 1);
  for (let w = 0; w < 9; w++) for (let o = 1; o < 50; o++) { assert.ok(resources(o + 1, w) > resources(o, w)); assert.ok(resources(o, w) > resources(o, w + 1)); }
  assert.equal(revised(250, 100, 100), 251);
  assert.ok(revised(250, 100, 60) < 190, 'less time to chase, a smaller target');
  assert.ok(revised(150, 60, 75) > 175, 'the first side was cut short, so it needs more');
});
