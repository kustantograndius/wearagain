'use strict';
/**
 * clothsy.js — Clothsy AI try-on client.
 *
 * Real API (docs: https://clothsyai.fabricvton.com/docs/api/, re-verified 13 Dec 2026):
 *   Base URL  https://api.clothsyai.fabricvton.com/api/v1
 *   Auth      Authorization: Bearer <CLOTHSY_API_KEY>  (server-side only!)
 *   Flow      POST /tryons { personImageUrl, garmentImageUrl, title, consent: true }
 *             with a required Idempotency-Key header (UUID; reuse it on retry so a
 *             retry can never double-charge) -> 202 { id }
 *             GET  /tryons/{id} polled every 2-3s until success/failed
 *   Cost      1 credit per finished try-on; failures are refunded.
 *
 * When CLOTHSY_API_KEY is not set the client runs in DEMO MODE and returns a
 * clearly labelled sample result, so the whole app (and the judges' first
 * look) works before the hackathon key arrives.
 */

const API_BASE = process.env.CLOTHSY_API_BASE || 'https://api.clothsyai.fabricvton.com/api/v1';
const { hexFor } = require('./colors');

function hasKey() {
  return Boolean(process.env.CLOTHSY_API_KEY);
}

function demoResultUrl(garmentTitle, garmentColor) {
  const label = `SAMPLE TRY-ON — DEMO MODE (no Clothsy key yet)`;
  const sub = garmentTitle ? `Garment: ${garmentTitle}` : 'Add CLOTHSY_API_KEY to go live';
  const tint = hexFor(garmentColor);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="600">` +
    `<rect width="480" height="600" fill="#e8e2d9"/>` +
    `<circle cx="240" cy="190" r="70" fill="#c9b8a3"/>` +
    `<rect x="150" y="270" width="180" height="240" rx="24" fill="${tint}"/>` +
    `<text x="240" y="545" font-family="sans-serif" font-size="17" text-anchor="middle" fill="#333">${label}</text>` +
    `<text x="240" y="570" font-family="sans-serif" font-size="14" text-anchor="middle" fill="#666">${sub}</text></svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}

const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // API limit: JPEG/PNG up to 4 MB

/**
 * Upload image bytes via POST /images (multipart field `file`) and return
 * { id, expiresAt }. The id works for this account for 24 hours and can be
 * reused across try-ons; uploading is free. Live mode only — the key must
 * never reach a browser, so uploads happen server-side.
 */
async function uploadImage(bytes, contentType, filename = 'image.jpg') {
  if (!hasKey()) {
    const err = new Error('Image upload needs live mode (CLOTHSY_API_KEY is not set).');
    err.code = 'NO_KEY';
    throw err;
  }
  if (!['image/jpeg', 'image/png'].includes(contentType)) {
    const err = new Error('Only JPEG or PNG images can be uploaded.');
    err.code = 'UNSUPPORTED_IMAGE';
    throw err;
  }
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) {
    const err = new Error('Image must be between 1 byte and 4 MB.');
    err.code = 'IMAGE_TOO_LARGE';
    throw err;
  }
  const form = new FormData();
  form.append('file', new Blob([buf], { type: contentType }), filename);
  const res = await fetch(`${API_BASE}/images`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.CLOTHSY_API_KEY}` },
    body: form,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.id) {
    const err = new Error(body.message || body.error || `Image upload failed (HTTP ${res.status})`);
    err.code = body.code || 'CLOTHSY_UPLOAD_FAILED';
    throw err;
  }
  return { id: body.id, expiresAt: body.expiresAt };
}

async function tryOn({ personImageUrl, personImageId, garmentImageUrl, garmentImageId, garmentTitle, garmentColor, consent }) {
  if (consent !== true) {
    const err = new Error('Consent is required before a try-on can run.');
    err.code = 'CONSENT_REQUIRED';
    throw err;
  }
  if ((!personImageUrl && !personImageId) || (!garmentImageUrl && !garmentImageId)) {
    const err = new Error('Both a person photo and a garment image are required.');
    err.code = 'MISSING_IMAGE';
    throw err;
  }
  if (!hasKey()) {
    return { mode: 'demo', status: 'success', resultUrl: demoResultUrl(garmentTitle, garmentColor), creditsUsed: 0 };
  }

  const startedAt = Date.now();
  const headers = {
    Authorization: `Bearer ${process.env.CLOTHSY_API_KEY}`,
    'Content-Type': 'application/json',
    // Required by the API (400 MISSING_IDEMPOTENCY_KEY without it). One key per
    // try-on; retries reuse it so they return the original try-on, never a
    // second charge.
    'Idempotency-Key': require('node:crypto').randomUUID(),
  };
  // Exactly one of URL / uploaded id per image (docs: create-try-on).
  const payload = JSON.stringify({
    ...(personImageId ? { personImageId } : { personImageUrl }),
    ...(garmentImageId ? { garmentImageId } : { garmentImageUrl }),
    title: garmentTitle ? String(garmentTitle).slice(0, 120) : undefined,
    consent: true,
  });
  let start;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      start = await fetch(`${API_BASE}/tryons`, { method: 'POST', headers, body: payload });
    } catch (networkErr) {
      if (attempt === 2) throw networkErr;
      await new Promise((r) => setTimeout(r, 2000));
      continue;
    }
    // Docs: retry 500/502/503 with the SAME Idempotency-Key.
    if ([500, 502, 503].includes(start.status) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 2000));
      continue;
    }
    break;
  }
  const created = await start.json().catch(() => ({}));
  if (!start.ok || !created.id) {
    const err = new Error(created.error || `Clothsy start failed (HTTP ${start.status})`);
    err.code = created.code || 'CLOTHSY_START_FAILED';
    throw err;
  }
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2500));
    const poll = await fetch(`${API_BASE}/tryons/${created.id}`, { headers: { Authorization: headers.Authorization } });
    const body = await poll.json().catch(() => ({}));
    if (body.status === 'success') {
      return { mode: 'live', status: 'success', resultUrl: body.resultUrl, creditsUsed: 1, latencyMs: Date.now() - startedAt, tryonId: created.id };
    }
    if (body.status === 'failed') {
      const err = new Error(body.message || body.error || 'Try-on failed (credit refunded by Clothsy).');
      err.code = body.code || 'CLOTHSY_FAILED';
      throw err;
    }
  }
  const err = new Error('Try-on timed out after 180s.');
  err.code = 'CLOTHSY_TIMEOUT';
  throw err;
}

module.exports = { tryOn, uploadImage, hasKey, demoResultUrl, MAX_IMAGE_BYTES };
