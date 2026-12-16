'use strict';
/** WearAgain — zero-dependency Node server. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { planWeek, rescueList, unlockScore, costPerWear, closetStats, planImpact } = require('./lib/planner');
const { createStore } = require('./lib/store');
const { hexFor } = require('./lib/colors');
const clothsy = require('./lib/clothsy');

const PORT = process.env.PORT || 4173;
const PUBLIC = path.join(__dirname, 'public');
const store = createStore({
  baseFile: path.join(__dirname, 'data', 'closet.json'),
  stateFile: process.env.WEARAGAIN_STATE || path.join(__dirname, 'data', 'user-state.json'),
});

const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml' };

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body);
}

function readBody(req, limit = 1e6) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > limit) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function closetPayload() {
  const closet = store.getCloset();
  return {
    closet: closet.map((g) => ({ ...g, costPerWear: Math.round(costPerWear(g) * 100) / 100 })),
    rescue: rescueList(closet).map((g) => g.id),
    stats: closetStats(closet),
  };
}

/**
 * Local illustrated garment placeholders — no external assets, no real
 * photos. One simple silhouette per category, tinted with the garment's
 * colour. (Live mode replaces these with the user's own consented photos
 * via the Clothsy /images endpoint.)
 */
function placeholderSvg(color, category) {
  const fill = hexFor(color);
  const shapes = {
    top: '<path d="M70 30 L110 15 Q150 35 190 15 L230 30 L255 85 L215 100 L215 235 L85 235 L85 100 L45 85 Z"/>',
    bottom: '<path d="M95 20 L205 20 L220 240 L168 240 L152 95 L138 240 L80 240 Z"/>',
    layer: '<path d="M75 25 L115 12 Q150 32 185 12 L225 25 L245 240 L185 240 L185 60 L150 95 L115 60 L115 240 L55 240 Z"/>',
    person: '<circle cx="150" cy="70" r="42"/><path d="M85 130 Q150 105 215 130 L230 250 L70 250 Z"/>',
  };
  const shape = (shapes[category] || shapes.top).replace('/>', ` fill="${fill}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="260" viewBox="0 0 300 260">` +
    `<rect width="300" height="260" fill="#efe9df"/>${shape}` +
    `<text x="150" y="252" font-family="sans-serif" font-size="11" text-anchor="middle" fill="#8a8175">Illustrated placeholder — not a photo</text></svg>`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/mode') {
      return sendJson(res, 200, { mode: clothsy.hasKey() ? 'live' : 'demo', creditsNote: clothsy.hasKey() ? 'Live Clothsy key detected' : 'Demo mode — sample try-ons, no credits used' });
    }
    if (url.pathname === '/api/closet' && req.method === 'GET') {
      return sendJson(res, 200, closetPayload());
    }
    if (url.pathname === '/api/closet' && req.method === 'POST') {
      const body = await readBody(req);
      const garment = store.addGarment(body);
      return sendJson(res, 201, { garment: { ...garment, costPerWear: Math.round(costPerWear(garment) * 100) / 100 }, ...closetPayload() });
    }
    if (url.pathname === '/api/wear' && req.method === 'POST') {
      const { id } = await readBody(req);
      if (!id) return sendJson(res, 400, { error: 'id required' });
      const garment = store.logWear(id);
      return sendJson(res, 200, { garment: { ...garment, costPerWear: Math.round(costPerWear(garment) * 100) / 100 }, ...closetPayload() });
    }
    if (url.pathname === '/api/plan' && req.method === 'POST') {
      const { days, style } = await readBody(req);
      if (!Array.isArray(days) || days.length === 0) return sendJson(res, 400, { error: 'days[] required' });
      const closet = store.getCloset();
      const plan = planWeek({ closet, days, style });
      return sendJson(res, 200, { plan, impact: planImpact(closet, plan) });
    }
    if (url.pathname === '/api/unlock' && req.method === 'POST') {
      const { candidate, tempC } = await readBody(req);
      if (!candidate || !candidate.category || !candidate.color) return sendJson(res, 400, { error: 'candidate {category,color,warmth} required' });
      return sendJson(res, 200, unlockScore({ closet: store.getCloset(), candidate, tempC: tempC ?? 29 }));
    }
    if (url.pathname === '/api/images' && req.method === 'POST') {
      // Upload a photo (person or closet garment) to Clothsy POST /images.
      // Body: { dataBase64, contentType: 'image/jpeg'|'image/png', filename? }
      // Consent is checked by /api/tryon before any photo is processed; an
      // upload alone never runs a try-on.
      const body = await readBody(req, 6e6);
      if (!body.dataBase64) return sendJson(res, 400, { error: 'dataBase64 required', code: 'VALIDATION' });
      const bytes = Buffer.from(String(body.dataBase64), 'base64');
      const uploaded = await clothsy.uploadImage(bytes, body.contentType, body.filename || 'image.jpg');
      return sendJson(res, 201, uploaded);
    }
    if (url.pathname === '/api/tryon' && req.method === 'POST') {
      const body = await readBody(req);
      const closet = store.getCloset();
      const garment = closet.find((g) => g.id === body.garmentId);
      const result = await clothsy.tryOn({
        personImageUrl: body.personImageUrl,
        personImageId: body.personImageId,
        garmentImageId: body.garmentImageId,
        garmentImageUrl: body.garmentImageId ? undefined : body.garmentImageUrl || (garment ? garment.imageUrl : undefined) ||
          (garment ? `/api/placeholder/${encodeURIComponent(garment.color)}/${garment.category}` : undefined),
        garmentTitle: body.garmentTitle || (garment ? garment.name : undefined),
        garmentColor: body.garmentColor || (garment ? garment.color : undefined),
        consent: body.consent === true,
      });
      return sendJson(res, 200, result);
    }
    if (url.pathname.startsWith('/api/placeholder/')) {
      const parts = url.pathname.split('/').filter(Boolean); // ['api','placeholder',color,category?]
      const svg = parts[2] === 'person'
        ? placeholderSvg('#c9b8a3', 'person')
        : placeholderSvg(decodeURIComponent(parts[2] || ''), parts[3] || 'top');
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      return res.end(svg);
    }
    // static files
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    return res.end(fs.readFileSync(file));
  } catch (err) {
    const status = err.code === 'CONSENT_REQUIRED' ? 403
      : err.code === 'NO_KEY' ? 503
      : ['VALIDATION', 'UNSUPPORTED_IMAGE', 'IMAGE_TOO_LARGE', 'MISSING_IMAGE'].includes(err.code) ? 400 : 500;
    return sendJson(res, status, { error: err.message, code: err.code || 'ERROR' });
  }
});

server.listen(PORT, () => console.log(`WearAgain running at http://localhost:${PORT} (mode: ${clothsy.hasKey() ? 'live' : 'demo'})`));
