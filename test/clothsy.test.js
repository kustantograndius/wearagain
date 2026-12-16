'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { tryOn, uploadImage, demoResultUrl, hasKey } = require('../lib/clothsy');

test('tryOn refuses to run without explicit consent', async () => {
  await assert.rejects(
    () => tryOn({ personImageUrl: 'https://x/p.jpg', garmentImageUrl: 'https://x/g.jpg', consent: false }),
    (err) => err.code === 'CONSENT_REQUIRED',
  );
});

test('tryOn requires both images once consent is given', async () => {
  await assert.rejects(
    () => tryOn({ personImageUrl: '', garmentImageUrl: '', consent: true }),
    (err) => err.code === 'MISSING_IMAGE',
  );
});

test('demo mode returns a labelled sample result and uses no credits', async (t) => {
  if (hasKey()) { t.skip('CLOTHSY_API_KEY is set in this environment'); return; }
  const r = await tryOn({
    personImageUrl: 'https://x/p.jpg', garmentImageUrl: 'https://x/g.jpg',
    garmentTitle: 'Red top', garmentColor: 'red', consent: true,
  });
  assert.strictEqual(r.mode, 'demo');
  assert.strictEqual(r.creditsUsed, 0);
  assert.ok(r.resultUrl.startsWith('data:image/svg+xml;base64,'));
  const svg = Buffer.from(r.resultUrl.split(',')[1], 'base64').toString('utf8');
  assert.match(svg, /DEMO MODE/);
  assert.match(svg, /Red top/);
});

test('demo result tints the garment with the requested colour', () => {
  const url = demoResultUrl('Red top', 'red');
  const svg = Buffer.from(url.split(',')[1], 'base64').toString('utf8');
  assert.match(svg, /#b3372c/); // red from lib/colors.js
  const fallback = Buffer.from(demoResultUrl('Mystery', 'chartreuse').split(',')[1], 'base64').toString('utf8');
  assert.match(fallback, /#9a938a/); // unknown colour -> neutral fallback, never a crash
});

test('tryOn accepts uploaded image ids in place of URLs', async (t) => {
  if (hasKey()) { t.skip('CLOTHSY_API_KEY is set in this environment'); return; }
  const r = await tryOn({
    personImageId: 'img_person', garmentImageId: 'img_garment',
    garmentTitle: 'Batik shirt (indigo)', garmentColor: 'navy', consent: true,
  });
  assert.strictEqual(r.mode, 'demo');
  assert.strictEqual(r.status, 'success');
});

test('uploadImage refuses to run without a live key', async (t) => {
  if (hasKey()) { t.skip('CLOTHSY_API_KEY is set in this environment'); return; }
  await assert.rejects(
    () => uploadImage(Buffer.from([0xff, 0xd8, 0xff]), 'image/jpeg'),
    (err) => err.code === 'NO_KEY',
  );
});

test('uploadImage validates type and size before any network call', async () => {
  const prev = process.env.CLOTHSY_API_KEY;
  process.env.CLOTHSY_API_KEY = 'test-key-not-real';
  try {
    await assert.rejects(
      () => uploadImage(Buffer.from('<svg/>'), 'image/svg+xml'),
      (err) => err.code === 'UNSUPPORTED_IMAGE',
    );
    await assert.rejects(
      () => uploadImage(Buffer.alloc(4 * 1024 * 1024 + 1), 'image/png'),
      (err) => err.code === 'IMAGE_TOO_LARGE',
    );
    await assert.rejects(
      () => uploadImage(Buffer.alloc(0), 'image/jpeg'),
      (err) => err.code === 'IMAGE_TOO_LARGE',
    );
  } finally {
    if (prev === undefined) delete process.env.CLOTHSY_API_KEY; else process.env.CLOTHSY_API_KEY = prev;
  }
});
