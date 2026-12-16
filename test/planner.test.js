'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { planWeek, rescueList, unlockScore, costPerWear, coloursHarmonise, closetStats, planImpact, styleMatch } = require('../lib/planner');

const closet = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'closet.json'), 'utf8'));
const week = [
  { day: 'Mon', occasion: 'work', tempC: 31 },
  { day: 'Tue', occasion: 'work', tempC: 30 },
  { day: 'Wed', occasion: 'smart', tempC: 29 },
  { day: 'Thu', occasion: 'work', tempC: 31 },
  { day: 'Fri', occasion: 'casual', tempC: 32 },
  { day: 'Sat', occasion: 'casual', tempC: 30 },
  { day: 'Sun', occasion: 'casual', tempC: 29 },
];

test('planWeek never repeats a garment inside one week', () => {
  const plan = planWeek({ closet, days: week });
  const seen = new Set();
  for (const entry of plan) {
    if (!entry.outfit) continue;
    for (const g of [entry.outfit.top, entry.outfit.bottom, entry.outfit.layer]) {
      if (!g) continue;
      assert.ok(!seen.has(g.id), `garment ${g.id} repeated`);
      seen.add(g.id);
    }
  }
});

test('planWeek dresses at least 5 of 7 days from the sample closet', () => {
  const plan = planWeek({ closet, days: week });
  const dressed = plan.filter((e) => e.outfit).length;
  assert.ok(dressed >= 5, `only ${dressed} days dressed`);
});

test('planWeek never puts a heavy garment on a 32C day', () => {
  const plan = planWeek({ closet, days: [{ day: 'X', occasion: 'casual', tempC: 32 }] });
  const outfit = plan[0].outfit;
  assert.ok(outfit, 'expected an outfit');
  assert.notStrictEqual(outfit.top.warmth, 3);
  assert.notStrictEqual(outfit.bottom.warmth, 3);
});

test('planWeek rescues least-worn garments first', () => {
  const plan = planWeek({ closet, days: [{ day: 'X', occasion: 'work', tempC: 30 }] });
  // The sage polo (t4, worn 0x) or batik (t2, worn 1x) must beat the white shirt (t1, worn 21x)
  assert.ok(['t4', 't2', 't5'].includes(plan[0].outfit.top.id), `unexpected first pick ${plan[0].outfit.top.id}`);
});

test('coloursHarmonise: neutrals match everything, clashing pairs fail', () => {
  assert.strictEqual(coloursHarmonise('red', 'white'), true);
  assert.strictEqual(coloursHarmonise('red', 'green'), true); // complements
  assert.strictEqual(coloursHarmonise('red', 'purple'), false);
  assert.strictEqual(coloursHarmonise('navy', 'orange'), true); // navy is neutral here
});

test('costPerWear divides price by wears with a floor of 1', () => {
  assert.strictEqual(costPerWear({ price: 60, timesWorn: 0 }), 60);
  assert.strictEqual(costPerWear({ price: 60, timesWorn: 3 }), 20);
});

test('rescueList surfaces the most neglected garments first', () => {
  const list = rescueList(closet);
  assert.ok(list.length >= 3);
  assert.ok(list.every((g) => g.timesWorn <= 3));
  const cpws = list.map(costPerWear);
  assert.deepStrictEqual(cpws, [...cpws].sort((a, b) => b - a));
});

test('unlockScore counts new outfits for a harmonising candidate', () => {
  const r = unlockScore({ closet, candidate: { category: 'top', color: 'white', warmth: 1, formality: 2 }, tempC: 29 });
  assert.ok(r.score >= 3, `expected >=3 unlocks, got ${r.score}`);
});

test('unlockScore is 0 for a candidate that clashes with every bottom', () => {
  const tiny = [
    { id: 'b1', category: 'bottom', color: 'purple', warmth: 2, formality: 1, price: 10, timesWorn: 1, name: 'Purple pants' },
  ];
  const r = unlockScore({ closet: tiny, candidate: { category: 'top', color: 'red', warmth: 2, formality: 1 }, tempC: 25 });
  assert.strictEqual(r.score, 0);
  assert.match(r.verdict, /smart buy is nothing/i);
});

test('unlockScore lists the actual bottoms a candidate pairs with', () => {
  const r = unlockScore({ closet, candidate: { category: 'top', color: 'red', warmth: 2, formality: 1 }, tempC: 29 });
  assert.strictEqual(r.score, 5);
  assert.deepStrictEqual([...r.combos].sort(), ['b1', 'b2', 'b3', 'b4', 'b5']);
});

test('closetStats exposes the hard number: value barely worn', () => {
  const s = closetStats(closet);
  assert.strictEqual(s.totalItems, 13);
  assert.strictEqual(s.totalSpent, 666);
  assert.strictEqual(s.barelyWornCount, 5);
  assert.strictEqual(s.barelyWornValue, 282);
  assert.strictEqual(s.barelyWornPctOfValue, 42.3);
  assert.ok(s.avgCostPerWear > 19 && s.avgCostPerWear < 19.6, `avg CPW ${s.avgCostPerWear}`);
});

test('planImpact: a planned week lowers average cost-per-wear and rescues pieces', () => {
  const rainyWeek = week.map((d, i) => (i === 2 ? { ...d, rain: true } : d));
  const plan = planWeek({ closet, days: rainyWeek });
  const impact = planImpact(closet, plan);
  assert.ok(impact.outfitsPlanned >= 5);
  assert.ok(impact.rescuedPieces >= 3, `rescued ${impact.rescuedPieces}`);
  assert.ok(impact.avgCostPerWearAfter < impact.avgCostPerWearBefore,
    `CPW should drop: ${impact.avgCostPerWearBefore} -> ${impact.avgCostPerWearAfter}`);
  assert.ok(impact.barelyWornValueAfter < impact.barelyWornValueBefore);
  assert.strictEqual(impact.newPurchases, 0);
});

test('planWeek adds a waterproof layer on a rainy tropical day, none on a dry hot day', () => {
  const rainCloset = [
    { id: 't', category: 'top', color: 'white', warmth: 1, formality: 1, price: 10, timesWorn: 1, name: 'Tee' },
    { id: 'b', category: 'bottom', color: 'black', warmth: 1, formality: 1, price: 10, timesWorn: 1, name: 'Pants' },
    { id: 'l', category: 'layer', color: 'khaki', warmth: 2, formality: 1, price: 10, timesWorn: 5, name: 'Rain shell', waterproof: true },
  ];
  const rainy = planWeek({ closet: rainCloset, days: [{ day: 'X', occasion: 'casual', tempC: 30, rain: true }] });
  assert.strictEqual(rainy[0].outfit.layer.id, 'l');
  const dry = planWeek({ closet: rainCloset, days: [{ day: 'X', occasion: 'casual', tempC: 30 }] });
  assert.strictEqual(dry[0].outfit.layer, null);
});

test('planWeek sample closet: rain shell (l2) is picked for the rainy work-week day', () => {
  const rainyWeek = week.map((d, i) => (i === 2 ? { ...d, rain: true } : d));
  const plan = planWeek({ closet, days: rainyWeek });
  assert.strictEqual(plan[2].outfit.layer.id, 'l2');
});

test('style vibe breaks ties among equally neglected garments', () => {
  const tiny = [
    { id: 'w', category: 'top', color: 'white', warmth: 1, formality: 1, price: 30, timesWorn: 2, name: 'White tee' },
    { id: 'r', category: 'top', color: 'red', warmth: 1, formality: 1, price: 30, timesWorn: 2, name: 'Red tee' },
    { id: 'bb', category: 'bottom', color: 'black', warmth: 1, formality: 1, price: 30, timesWorn: 2, name: 'Black pants' },
  ];
  const day = [{ day: 'X', occasion: 'casual', tempC: 30 }];
  assert.strictEqual(planWeek({ closet: tiny, days: day, style: 'bold' })[0].outfit.top.id, 'r');
  assert.strictEqual(planWeek({ closet: tiny, days: day, style: 'minimal' })[0].outfit.top.id, 'w');
  // rescue rule still outranks style: a never-worn neutral beats a worn colour under 'bold'
  const rescueFirst = tiny.map((g) => (g.id === 'w' ? { ...g, timesWorn: 0 } : g.id === 'r' ? { ...g, timesWorn: 9 } : g));
  assert.strictEqual(planWeek({ closet: rescueFirst, days: day, style: 'bold' })[0].outfit.top.id, 'w');
});

test('styleMatch scores palette membership', () => {
  assert.strictEqual(styleMatch({ color: 'red' }, 'bold'), 1);
  assert.strictEqual(styleMatch({ color: 'white' }, 'bold'), 0);
  assert.strictEqual(styleMatch({ color: 'navy' }, 'classic'), 1);
  assert.strictEqual(styleMatch({ color: 'red' }, 'classic'), 0);
  assert.strictEqual(styleMatch({ color: 'red' }, undefined), 0);
});
