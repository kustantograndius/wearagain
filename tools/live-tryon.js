'use strict';
/**
 * live-tryon.js — one real Clothsy try-on, end to end, with latency measured.
 *
 * Usage: node tools/live-tryon.js [garment.jpg] [person.jpg] [title]
 * Key: CLOTHSY_API_KEY env, or ~/workspace/hackthefashion/.env.clothsy
 *      (mode 600, outside the repo; the key is never printed or committed).
 * Flow: POST /images (garment) + POST /images (person) -> POST /tryons
 *       { personImageId, garmentImageId, title, consent: true } -> poll.
 * Output: result image + JSON log under ../screenshots/live/ (resultUrl
 *         expires after 24h, so the image is downloaded immediately).
 * Ethics: person photo is agent-generated adult model imagery; the result
 *         keeps its AI-generated label in app and video.
 */
const fs = require('fs');
const path = require('path');

const KEY_FILE = path.join(process.env.HOME, 'workspace', 'hackthefashion', '.env.clothsy');
if (!process.env.CLOTHSY_API_KEY && fs.existsSync(KEY_FILE)) {
  const m = fs.readFileSync(KEY_FILE, 'utf8').match(/^CLOTHSY_API_KEY=(.+)$/m);
  if (m) process.env.CLOTHSY_API_KEY = m[1].trim();
}

const { tryOn, uploadImage, hasKey } = require('../lib/clothsy');

async function main() {
  if (!hasKey()) {
    console.error('No CLOTHSY_API_KEY (env or .env.clothsy). Live try-on not run; no API call made.');
    process.exit(2);
  }
  const garmentPath = process.argv[2] || path.join(__dirname, '..', 'assets', 'batik-shirt-indigo.jpg');
  const personPath = process.argv[3] || path.join(__dirname, '..', '..', 'live-assets', 'model-adult-fullbody.jpg');
  const title = process.argv[4] || 'Batik shirt (indigo)';

  const t0 = Date.now();
  const garment = await uploadImage(fs.readFileSync(garmentPath), 'image/jpeg', path.basename(garmentPath));
  const person = await uploadImage(fs.readFileSync(personPath), 'image/jpeg', path.basename(personPath));
  const uploadMs = Date.now() - t0;
  console.log(`uploaded garment+person in ${uploadMs}ms (ids valid 24h)`);

  const result = await tryOn({
    personImageId: person.id,
    garmentImageId: garment.id,
    garmentTitle: title,
    garmentColor: 'navy',
    consent: true,
  });
  console.log(`live try-on ${result.tryonId} finished: latency ${result.latencyMs}ms, credits ${result.creditsUsed}`);

  const outDir = path.join(__dirname, '..', '..', 'screenshots', 'live');
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const imgPath = path.join(outDir, `tryon-result-${stamp}.jpg`);
  const imgRes = await fetch(result.resultUrl);
  if (!imgRes.ok) throw new Error(`result download failed (HTTP ${imgRes.status})`);
  fs.writeFileSync(imgPath, Buffer.from(await imgRes.arrayBuffer()));

  const log = {
    at: new Date().toISOString(), tryonId: result.tryonId, mode: result.mode,
    latencyMs: result.latencyMs, uploadMs, creditsUsed: result.creditsUsed,
    garmentTitle: title, garmentFile: garmentPath, personFile: personPath,
    garmentImageId: garment.id, personImageId: person.id, resultFile: imgPath,
  };
  fs.writeFileSync(path.join(outDir, 'last-live-tryon.json'), JSON.stringify(log, null, 2));
  console.log('result saved:', imgPath);
  console.log('log saved:', path.join(outDir, 'last-live-tryon.json'));
}

main().catch((err) => { console.error('live try-on failed:', err.code || '', err.message); process.exit(1); });
