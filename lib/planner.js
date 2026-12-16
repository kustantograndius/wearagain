'use strict';
/**
 * planner.js — WearAgain wardrobe-agent logic (pure functions, no I/O).
 *
 * The planner is a transparent rule system, not a black box:
 *  1. Warmth is matched to the day's temperature.
 *  2. Formality must fit the occasion (within one level).
 *  3. Colours must harmonise (neutrals go with everything; monochrome and
 *     complementary pairs pass; everything else is a clash).
 *  4. A garment is never repeated inside one planned week.
 *  5. Least-worn garments are picked FIRST — this is the "rescue" rule that
 *     makes the agent different from a generic outfit randomiser: the plan
 *     deliberately revives the clothes you already paid for but never wear.
 */

const NEUTRALS = new Set(['black', 'white', 'grey', 'gray', 'navy', 'beige', 'denim', 'cream', 'khaki']);
const COMPLEMENTS = {
  red: ['green'], green: ['red'], blue: ['orange'], orange: ['blue'],
  purple: ['yellow'], yellow: ['purple'], pink: ['teal'], teal: ['pink'],
};

const OCCASIONS = {
  sport: 0, casual: 1, work: 2, smart: 2, formal: 3, ceremony: 3,
};

/**
 * Style vibes — a soft preference layered on top of the rescue rule.
 * The planner still reaches for least-worn pieces first; among equally
 * neglected candidates, the ones matching the chosen vibe win.
 *   minimal — neutrals only energy: black/white/grey/beige/cream/khaki
 *   classic — navy, white, black, beige, grey, khaki, denim
 *   bold    — saturated colour, the opposite of the neutral rail
 */
const STYLE_PALETTES = {
  minimal: new Set(['black', 'white', 'grey', 'gray', 'beige', 'cream', 'khaki']),
  classic: new Set(['navy', 'white', 'black', 'beige', 'grey', 'gray', 'khaki', 'denim']),
  bold: null, // special-cased: anything that is NOT a neutral
};

function styleMatch(garment, style) {
  if (!style || !(style in STYLE_PALETTES)) return 0;
  const c = String(garment.color || '').toLowerCase();
  if (style === 'bold') return NEUTRALS.has(c) ? 0 : 1;
  return STYLE_PALETTES[style].has(c) ? 1 : 0;
}

function coloursHarmonise(a, b) {
  if (!a || !b) return true;
  a = a.toLowerCase(); b = b.toLowerCase();
  if (NEUTRALS.has(a) || NEUTRALS.has(b)) return true;
  if (a === b) return true; // monochrome
  return (COMPLEMENTS[a] || []).includes(b) || (COMPLEMENTS[b] || []).includes(a);
}

/** warmth: 1 = light (hot), 2 = medium, 3 = heavy (cold) */
function warmthForTemp(tempC) {
  if (tempC >= 28) return 1;
  if (tempC >= 21) return 2;
  return 3;
}

function warmthFits(garmentWarmth, tempC) {
  const want = warmthForTemp(tempC);
  return Math.abs(garmentWarmth - want) <= 1 && !(tempC >= 30 && garmentWarmth === 3);
}

function formalityFits(garment, occasion) {
  const need = OCCASIONS[occasion] ?? 1;
  return Math.abs(garment.formality - need) <= 1;
}

function costPerWear(garment) {
  return garment.price / Math.max(1, garment.timesWorn);
}

/** Garments sorted so the most neglected (high cost-per-wear, rarely worn) come first. */
function rescueList(closet) {
  return [...closet]
    .filter((g) => g.timesWorn <= 3)
    .sort((a, b) => costPerWear(b) - costPerWear(a));
}

function pickGarment(closet, used, category, day, style) {
  const candidates = closet
    .filter((g) => g.category === category && !used.has(g.id))
    .filter((g) => warmthFits(g.warmth, day.tempC) && formalityFits(g, day.occasion))
    .sort((a, b) => a.timesWorn - b.timesWorn || styleMatch(b, style) - styleMatch(a, style) || costPerWear(b) - costPerWear(a));
  return candidates[0] || null;
}

/** Layers follow their own rule: cold days need one; rainy tropical days need a waterproof one. */
function pickLayer(closet, used, day, style) {
  if (!(day.tempC < 21 || day.rain)) return null;
  const candidates = closet
    .filter((g) => g.category === 'layer' && !used.has(g.id))
    .filter((g) => warmthFits(g.warmth, day.tempC) && formalityFits(g, day.occasion))
    .sort((a, b) =>
      (day.rain ? Number(b.waterproof === true) - Number(a.waterproof === true) : 0) ||
      a.timesWorn - b.timesWorn || styleMatch(b, style) - styleMatch(a, style) || costPerWear(b) - costPerWear(a));
  return candidates[0] || null;
}

/**
 * Plan one outfit per day.
 * days: [{ day: 'Mon', occasion: 'work', tempC: 31 }, ...]
 * Returns [{ day, occasion, tempC, outfit: {top, bottom, layer|null}, rescuedIds: [] }]
 * Days that cannot be dressed from the closet return outfit: null (honest gap —
 * the gap is exactly what the Unlock Score below helps the user close).
 */
function planWeek({ closet, days, style }) {
  const used = new Set();
  return days.map((day) => {
    const top = pickGarment(closet, used, 'top', day, style);
    let bottom = null;
    if (top) {
      const bottoms = closet
        .filter((g) => g.category === 'bottom' && !used.has(g.id))
        .filter((g) => warmthFits(g.warmth, day.tempC) && formalityFits(g, day.occasion))
        .filter((g) => coloursHarmonise(top.color, g.color))
        .sort((a, b) => a.timesWorn - b.timesWorn || styleMatch(b, style) - styleMatch(a, style) || costPerWear(b) - costPerWear(a));
      bottom = bottoms[0] || null;
    }
    let layer = null;
    if (top && bottom) {
      layer = pickLayer(closet, used, day, style);
    }
    const outfit = top && bottom ? { top, bottom, layer } : null;
    const rescuedIds = [];
    if (outfit) {
      for (const g of [outfit.top, outfit.bottom, outfit.layer]) {
        if (!g) continue;
        used.add(g.id);
        if (g.timesWorn <= 3) rescuedIds.push(g.id);
      }
    }
    return { day: day.day, occasion: day.occasion, tempC: day.tempC, rain: day.rain === true, outfit, rescuedIds };
  });
}

/**
 * The hard numbers behind the hero stat. "Barely worn" = worn 3 times or
 * less — the same threshold as the Rescue List. This is the proof that the
 * problem is real money sitting still, not a vibe.
 */
function closetStats(closet) {
  const totalItems = closet.length;
  const totalSpent = closet.reduce((s, g) => s + g.price, 0);
  const barely = closet.filter((g) => g.timesWorn <= 3);
  const barelyWornValue = barely.reduce((s, g) => s + g.price, 0);
  const avgCostPerWear = totalItems
    ? closet.reduce((s, g) => s + costPerWear(g), 0) / totalItems
    : 0;
  return {
    totalItems,
    totalSpent,
    barelyWornCount: barely.length,
    barelyWornValue,
    barelyWornPctOfValue: totalSpent ? Math.round((barelyWornValue / totalSpent) * 1000) / 10 : 0,
    avgCostPerWear: Math.round(avgCostPerWear * 100) / 100,
    totalWears: closet.reduce((s, g) => s + g.timesWorn, 0),
  };
}

/**
 * What one generated week actually does: simulate wearing every planned
 * garment once more and re-measure the closet. This is the "after" number
 * the demo closes with — cost-per-wear down, rescued pieces back in
 * rotation, zero new purchases.
 */
function planImpact(closet, plan) {
  const wornIds = new Set();
  let rescued = 0;
  let outfits = 0;
  for (const entry of plan) {
    if (!entry.outfit) continue;
    outfits += 1;
    rescued += entry.rescuedIds.length;
    for (const g of [entry.outfit.top, entry.outfit.bottom, entry.outfit.layer]) {
      if (g) wornIds.add(g.id);
    }
  }
  const before = closetStats(closet);
  const simulated = closet.map((g) => (wornIds.has(g.id) ? { ...g, timesWorn: g.timesWorn + 1 } : g));
  const after = closetStats(simulated);
  return {
    outfitsPlanned: outfits,
    rescuedPieces: rescued,
    avgCostPerWearBefore: before.avgCostPerWear,
    avgCostPerWearAfter: after.avgCostPerWear,
    barelyWornValueBefore: before.barelyWornValue,
    barelyWornValueAfter: after.barelyWornValue,
    newPurchases: 0,
  };
}

/**
 * Unlock Score: how many NEW wearable outfits one candidate garment creates
 * with the closet you already own. A candidate top unlocks one outfit per
 * harmonising bottom (and vice versa). This is the number that answers
 * "should I buy this?" — and sometimes the honest answer is that the piece
 * you need is already hanging in your closet.
 */
function unlockScore({ closet, candidate, tempC = 29 }) {
  const opposite = candidate.category === 'top' ? 'bottom' : 'top';
  if (candidate.category !== 'top' && candidate.category !== 'bottom') {
    return { score: 0, combos: [], verdict: 'Layers support outfits but do not unlock new ones on their own.' };
  }
  const combos = closet
    .filter((g) => g.category === opposite)
    .filter((g) => warmthFits(g.warmth, tempC) && warmthFits(candidate.warmth, tempC))
    .filter((g) => coloursHarmonise(candidate.color, g.color))
    .map((g) => g.id);
  const score = combos.length;
  const verdict =
    score >= 4 ? 'Strong unlock — this piece works hard with what you own.' :
    score >= 2 ? 'Decent unlock — a few real outfits, not just one.' :
    score === 1 ? 'Weak unlock — only one outfit. Try it on before you decide.' :
                  'No unlock — it clashes with everything you own. The smart buy is nothing.';
  return { score, combos, verdict };
}

module.exports = { planWeek, rescueList, unlockScore, costPerWear, coloursHarmonise, warmthForTemp, closetStats, planImpact, styleMatch, OCCASIONS, STYLE_PALETTES };
