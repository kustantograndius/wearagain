'use strict';
/**
 * build-static.js — assembles docs/ (GitHub Pages) (single-page public demo build) from
 * the exact same tested sources the Node server uses:
 *   lib/colors.js + lib/planner.js  (verbatim, minus module.exports)
 *   data/closet.json                (seed, embedded)
 *   public/index.html + style.css   (verbatim, one honesty wording tweak)
 * The store runs on localStorage instead of a state file, and the try-on
 * runs the DEMO branch of lib/clothsy.js (consent gate + tinted sample).
 * Live Clothsy calls stay server-side in server.js — the API key must
 * never ship in browser code, so this static build is demo-mode by design.
 */
const fs = require('fs');
const path = require('path');

const root = __dirname;
const out = path.join(root, 'docs');
fs.mkdirSync(out, { recursive: true });

const stripExports = (src) => src.replace(/^module\.exports.*$/m, '').trim();
const colors = stripExports(fs.readFileSync(path.join(root, 'lib', 'colors.js'), 'utf8'));
const planner = stripExports(fs.readFileSync(path.join(root, 'lib', 'planner.js'), 'utf8'));
const seed = fs.readFileSync(path.join(root, 'data', 'closet.json'), 'utf8').trim();

const glue = `
/* ---- static glue: localStorage store + demo try-on (mirrors lib/store.js & lib/clothsy.js demo branch) ---- */
const SEED_CLOSET = ${seed};
const STATE_KEY = 'wearagain-state-v1';
let state = { added: [], wearDelta: {} };
try {
  const parsed = JSON.parse(localStorage.getItem(STATE_KEY) || 'null');
  if (parsed && Array.isArray(parsed.added) && parsed.wearDelta && typeof parsed.wearDelta === 'object') state = parsed;
} catch (e) { /* corrupt state: start clean */ }
function saveState() { try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch (e) {} }
function getCloset() {
  return [...SEED_CLOSET, ...state.added].map((g) => ({ ...g, timesWorn: g.timesWorn + (state.wearDelta[g.id] || 0) }));
}
const CATEGORIES = new Set(['top', 'bottom', 'layer']);
function validateGarment(input) {
  const fail = (m) => { throw new Error(m); };
  const name = String(input.name || '').trim();
  if (!name) fail('name is required');
  if (!CATEGORIES.has(input.category)) fail('category must be top, bottom or layer');
  const color = String(input.color || '').trim().toLowerCase();
  if (!color) fail('color is required');
  const price = Number(input.price);
  if (!Number.isFinite(price) || price < 0) fail('price must be a number >= 0');
  const warmth = Number(input.warmth);
  if (![1, 2, 3].includes(warmth)) fail('warmth must be 1 (light), 2 (medium) or 3 (heavy)');
  const formality = Number(input.formality);
  if (![0, 1, 2, 3].includes(formality)) fail('formality must be 0..3');
  const timesWorn = input.timesWorn === undefined ? 0 : Number(input.timesWorn);
  if (!Number.isInteger(timesWorn) || timesWorn < 0) fail('timesWorn must be an integer >= 0');
  return { name, category: input.category, color, price, warmth, formality, timesWorn, waterproof: input.waterproof === true };
}
function addGarmentLocal(input) {
  const garment = { id: 'u' + (state.added.length + 1), ...validateGarment(input) };
  state.added.push(garment); saveState();
  return garment;
}
function logWearLocal(id) {
  const garment = getCloset().find((g) => g.id === id);
  if (!garment) throw new Error('unknown garment id: ' + id);
  state.wearDelta[id] = (state.wearDelta[id] || 0) + 1; saveState();
  return { ...garment, timesWorn: garment.timesWorn + 1 };
}
function closetPayload() {
  const closet = getCloset();
  return {
    closet: closet.map((g) => ({ ...g, costPerWear: Math.round(costPerWear(g) * 100) / 100 })),
    rescue: rescueList(closet).map((g) => g.id),
    stats: closetStats(closet),
  };
}
function placeholderSvg(color, category) {
  const fill = hexFor(color);
  const shapes = {
    top: '<path d="M70 30 L110 15 Q150 35 190 15 L230 30 L255 85 L215 100 L215 235 L85 235 L85 100 L45 85 Z"/>',
    bottom: '<path d="M95 20 L205 20 L220 240 L168 240 L152 95 L138 240 L80 240 Z"/>',
    layer: '<path d="M75 25 L115 12 Q150 32 185 12 L225 25 L245 240 L185 240 L185 60 L150 95 L115 60 L115 240 L55 240 Z"/>',
    person: '<circle cx="150" cy="70" r="42"/><path d="M85 130 Q150 105 215 130 L230 250 L70 250 Z"/>',
  };
  const shape = (shapes[category] || shapes.top).replace('/>', ' fill="' + fill + '"/>');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="260" viewBox="0 0 300 260">' +
    '<rect width="300" height="260" fill="#efe9df"/>' + shape +
    '<text x="150" y="252" font-family="sans-serif" font-size="11" text-anchor="middle" fill="#8a8175">Illustrated placeholder — not a photo</text></svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
function demoResultUrl(garmentTitle, garmentColor) {
  const label = 'SAMPLE TRY-ON — DEMO MODE (no Clothsy key yet)';
  const sub = garmentTitle ? 'Garment: ' + garmentTitle : 'Add CLOTHSY_API_KEY to go live';
  const tint = hexFor(garmentColor);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="600">' +
    '<rect width="480" height="600" fill="#e8e2d9"/>' +
    '<circle cx="240" cy="190" r="70" fill="#c9b8a3"/>' +
    '<rect x="150" y="270" width="180" height="240" rx="24" fill="' + tint + '"/>' +
    '<text x="240" y="545" font-family="sans-serif" font-size="17" text-anchor="middle" fill="#333">' + label + '</text>' +
    '<text x="240" y="570" font-family="sans-serif" font-size="14" text-anchor="middle" fill="#666">' + sub + '</text></svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
function demoTryOn({ personImageUrl, personImageId, garmentImageUrl, garmentImageId, garmentTitle, garmentColor, consent }) {
  if (consent !== true) throw new Error('Consent is required before a try-on can run.');
  if ((!personImageUrl && !personImageId) || (!garmentImageUrl && !garmentImageId)) throw new Error('Both a person photo and a garment image are required.');
  return { mode: 'demo', status: 'success', resultUrl: demoResultUrl(garmentTitle, garmentColor), creditsUsed: 0 };
}
`;

const ui = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8')
  .replace(/async function api\(path, opts\) \{[\s\S]*?\n\}/, `async function api(path, opts) {
  // Static build: same routes as server.js, served locally from the tested logic.
  const body = opts && opts.body ? JSON.parse(opts.body) : {};
  if (path === '/api/mode') return { mode: 'demo', creditsNote: 'Demo mode — sample try-ons, no credits used' };
  if (path === '/api/closet' && (!opts || !opts.method || opts.method === 'GET')) return closetPayload();
  if (path === '/api/closet') {
    const garment = addGarmentLocal(body);
    return { garment: { ...garment, costPerWear: Math.round(costPerWear(garment) * 100) / 100 }, ...closetPayload() };
  }
  if (path === '/api/wear') {
    if (!body.id) throw new Error('id required');
    const garment = logWearLocal(body.id);
    return { garment: { ...garment, costPerWear: Math.round(costPerWear(garment) * 100) / 100 }, ...closetPayload() };
  }
  if (path === '/api/plan') {
    const closet = getCloset();
    const plan = planWeek({ closet, days: body.days, style: body.style });
    return { plan, impact: planImpact(closet, plan) };
  }
  if (path === '/api/unlock') return unlockScore({ closet: getCloset(), candidate: body.candidate, tempC: body.tempC ?? 29 });
  if (path === '/api/images') throw new Error('Image upload needs live mode (CLOTHSY_API_KEY is not set).');
  if (path === '/api/tryon') {
    const garment = getCloset().find((g) => g.id === body.garmentId);
    return demoTryOn({
      personImageUrl: body.personImageUrl,
      personImageId: body.personImageId,
      garmentImageId: body.garmentImageId,
      garmentImageUrl: body.garmentImageUrl || (garment ? placeholderSvg(garment.color, garment.category) : undefined),
      garmentTitle: body.garmentTitle || (garment ? garment.name : undefined),
      garmentColor: body.garmentColor || (garment ? garment.color : undefined),
      consent: body.consent === true,
    });
  }
  throw new Error('unknown route ' + path);
}`)
  .replace("const placeholder = (g) => `/api/placeholder/${encodeURIComponent(g.color)}/${g.category}`;",
    "const placeholder = (g) => placeholderSvg(g.color, g.category);")
  .replace("personImageUrl: $('person-url').value.trim() || '/api/placeholder/person',",
    "personImageUrl: $('person-url').value.trim() || placeholderSvg('#c9b8a3', 'person'),");

if (ui.includes("fetch(path")) throw new Error('static build still contains server fetch — abort');
if (!ui.includes('demoTryOn')) throw new Error('static try-on glue missing — abort');

const appJs = `'use strict';\n/* WearAgain static demo build — generated by build-static.js from lib/ + public/ sources. Do not edit by hand. */\n${colors}\n\n${planner}\n${glue}\n${ui.replace(/^'use strict';/, '')}`;
fs.writeFileSync(path.join(out, 'app.js'), appJs);

const index = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8')
  .replace('the server refuses the request otherwise', 'the try-on refuses to run otherwise');
fs.writeFileSync(path.join(out, 'index.html'), index);
fs.copyFileSync(path.join(root, 'public', 'style.css'), path.join(out, 'style.css'));
console.log('static build written to', out);
