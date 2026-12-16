'use strict';
const $ = (id) => document.getElementById(id);
let closetById = {};

async function api(path, opts) {
  const r = await fetch(path, opts);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
  return body;
}

const placeholder = (g) => `/api/placeholder/${encodeURIComponent(g.color)}/${g.category}`;
const money = (n) => `$${Number(n).toFixed(n % 1 ? 2 : 0)}`;

function garmentCard(g, rescueIds) {
  const div = document.createElement('div');
  div.className = 'card garment';
  div.innerHTML = `
    <img class="thumb" src="${placeholder(g)}" alt="Illustrated placeholder for ${g.name}">
    <h4>${g.name}</h4>
    <p class="meta">${g.color} · ${g.category}${g.waterproof ? ' · waterproof' : ''}</p>
    <p class="meta">Worn ${g.timesWorn}× · ${money(g.price)}</p>
    <p class="cpw">cost-per-wear <strong>${money(g.costPerWear)}</strong></p>
    ${rescueIds.includes(g.id) ? '<span class="badge">Rescue list</span>' : ''}
    <button class="ghost wear-btn" data-wear="${g.id}">Wore it today</button>`;
  return div;
}

function renderCloset({ closet, rescue, stats }) {
  closetById = Object.fromEntries(closet.map((g) => [g.id, g]));
  const grid = $('closet'); grid.innerHTML = '';
  closet.forEach((g) => grid.appendChild(garmentCard(g, rescue)));
  grid.querySelectorAll('[data-wear]').forEach((btn) => btn.addEventListener('click', () => logWear(btn.dataset.wear)));

  $('stat-pct').textContent = `${stats.barelyWornPctOfValue}%`;
  $('stat-value').textContent = money(stats.barelyWornValue);
  $('stat-cpw').textContent = money(stats.avgCostPerWear);

  const maxCpw = Math.max(...rescue.map((id) => closetById[id].costPerWear), 1);
  $('rescue').innerHTML = rescue.map((id, i) => {
    const g = closetById[id];
    const pct = Math.round((g.costPerWear / maxCpw) * 100);
    return `<div class="rescue-row">
      <span class="rescue-rank">${i + 1}</span>
      <img class="thumb small" src="${placeholder(g)}" alt="">
      <div class="rescue-main">
        <strong>${g.name}</strong>
        <span class="meta">worn ${g.timesWorn}× · paid ${money(g.price)}</span>
        <span class="bar"><span style="width:${pct}%"></span></span>
      </div>
      <span class="rescue-cpw">${money(g.costPerWear)}<small>/wear</small></span>
    </div>`;
  }).join('') || '<p class="section-note">Nothing to rescue — everything is earning its place.</p>';

  const sel = $('tryon-garment');
  const current = sel.value;
  sel.innerHTML = '<option value="">— paste a URL instead —</option>' +
    closet.map((g) => `<option value="${g.id}">${g.name}</option>`).join('');
  sel.value = current;
}

async function loadCloset() {
  renderCloset(await api('/api/closet'));
}

async function logWear(id) {
  renderCloset(await api('/api/wear', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
  }));
}

async function addGarment(ev) {
  ev.preventDefault();
  $('add-status').textContent = 'Adding…';
  try {
    const garment = {
      name: $('add-name').value.trim(),
      category: $('add-category').value,
      color: $('add-color').value,
      price: Number($('add-price').value),
      warmth: Number($('add-warmth').value),
      formality: Number($('add-formality').value),
      timesWorn: Number($('add-worn').value),
    };
    const r = await api('/api/closet', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(garment),
    });
    renderCloset(r);
    $('add-status').textContent = `Added "${r.garment.name}" — it is already in the planner's reach.`;
    $('add-name').value = '';
  } catch (e) {
    $('add-status').textContent = `Could not add: ${e.message}`;
  }
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DEFAULTS = [
  ['work', 31, false], ['work', 30, false], ['smart', 29, true], ['work', 31, false],
  ['casual', 32, false], ['casual', 30, true], ['casual', 29, false],
];
function buildDayInputs() {
  $('days').innerHTML = DAY_NAMES.map((d, i) => `
    <div class="day-input">
      <span class="day-name">${d}</span>
      <select data-day="${i}" class="occ">
        ${['sport', 'casual', 'work', 'smart', 'formal', 'ceremony'].map((o) => `<option ${o === DEFAULTS[i][0] ? 'selected' : ''}>${o}</option>`).join('')}
      </select>
      <label class="temp-wrap"><input data-day="${i}" class="temp" type="number" value="${DEFAULTS[i][1]}" min="0" max="45">°C</label>
      <label class="rain-wrap"><input data-day="${i}" class="rain" type="checkbox" ${DEFAULTS[i][2] ? 'checked' : ''}> rain</label>
    </div>`).join('');
}

async function generatePlan() {
  const days = DAY_NAMES.map((d, i) => ({
    day: d,
    occasion: document.querySelector(`.occ[data-day="${i}"]`).value,
    tempC: Number(document.querySelector(`.temp[data-day="${i}"]`).value),
    rain: document.querySelector(`.rain[data-day="${i}"]`).checked,
  }));
  const { plan, impact } = await api('/api/plan', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ days, style: $('style').value || undefined }),
  });
  const imp = $('impact');
  imp.hidden = false;
  imp.innerHTML = `<strong>${impact.outfitsPlanned} outfits planned · ${impact.rescuedPieces} rescued pieces back in rotation</strong>` +
    `<span>Average cost-per-wear ${money(impact.avgCostPerWearBefore)} → <strong>${money(impact.avgCostPerWearAfter)}</strong> after this week · new purchases: ${impact.newPurchases}</span>`;
  const wrap = $('plan'); wrap.innerHTML = '';
  for (const entry of plan) {
    const div = document.createElement('div');
    div.className = 'card day-card';
    if (!entry.outfit) {
      div.innerHTML = `<h4>${entry.day} · ${entry.occasion} · ${entry.tempC}°C${entry.rain ? ' · rain' : ''}</h4>
        <p>No full outfit left in the closet for this day — that gap is exactly what the Unlock Score below is for.</p>`;
    } else {
      const pieces = [entry.outfit.top, entry.outfit.bottom, entry.outfit.layer].filter(Boolean).map((g) => `
        <div class="piece">
          <img class="thumb small" src="${placeholder(g)}" alt="">
          <span>${g.name}${entry.rescuedIds.includes(g.id) ? ' <span class="badge">rescued</span>' : ''}</span>
        </div>`).join('');
      div.innerHTML = `<h4>${entry.day} · ${entry.occasion} · ${entry.tempC}°C${entry.rain ? ' · rain' : ''}</h4>${pieces}`;
    }
    wrap.appendChild(div);
  }
}

async function scoreUnlock(ev) {
  ev.preventDefault();
  const candidate = {
    category: $('cand-category').value,
    color: $('cand-color').value,
    warmth: Number($('cand-warmth').value),
    formality: 1,
  };
  const price = Number($('cand-price').value) || 0;
  const r = await api('/api/unlock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ candidate }) });
  const box = $('unlock-result');
  if (candidate.category === 'layer') {
    box.innerHTML = `<div class="unlock-card"><p><strong>Unlock Score: ${r.score}</strong> — ${r.verdict}</p></div>`;
    return;
  }
  const names = r.combos.map((id) => closetById[id]).filter(Boolean);
  const per = r.score > 0 && price > 0 ? ` — ${money(price / r.score)} per new outfit` : '';
  box.innerHTML = `<div class="unlock-card">
      <span class="unlock-score">${r.score}</span>
      <div>
        <p><strong>${r.score} new outfit${r.score === 1 ? '' : 's'} unlocked${per}.</strong> ${r.verdict}</p>
        ${names.length ? `<p class="meta">Pairs with: ${names.map((g) => g.name).join(' · ')}</p>` : ''}
        ${r.score > 0 ? '<button class="ghost" id="unlock-tryon">Try this piece on me first →</button>' : ''}
      </div>
    </div>`;
  const btn = $('unlock-tryon');
  if (btn) btn.addEventListener('click', () => {
    $('garment-title').value = `${candidate.color} ${candidate.category === 'top' ? 'top' : 'bottoms'}`;
    document.getElementById('tryon-section').scrollIntoView({ behavior: 'smooth' });
  });
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/** Upload a chosen photo via /api/images (live) and return { imageId };
 *  in demo mode the upload is refused, so fall back to a local data URL —
 *  the demo result is a labelled sample and never processes the photo. */
async function uploadPhoto(file) {
  const dataBase64 = await fileToBase64(file);
  try {
    const up = await api('/api/images', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataBase64, contentType: file.type, filename: file.name }),
    });
    return { imageId: up.id };
  } catch (e) {
    if (/live mode/i.test(e.message)) return { imageUrl: `data:${file.type};base64,${dataBase64}` };
    throw e;
  }
}

async function runTryon(ev) {
  ev.preventDefault();
  $('tryon-result').hidden = true;
  // Consent comes before any upload: without it, nothing leaves the browser.
  if (!$('consent').checked) {
    $('tryon-status').textContent = 'Try-on failed: Consent is required before a try-on can run.';
    return;
  }
  $('tryon-status').textContent = 'Running try-on… (live mode can take up to ~30s)';
  const garmentId = $('tryon-garment').value || undefined;
  const garment = garmentId ? closetById[garmentId] : null;
  try {
    const personFile = $('person-file').files[0];
    const garmentFile = $('garment-file').files[0];
    const person = personFile ? await uploadPhoto(personFile) : {};
    const garmentImg = garmentFile ? await uploadPhoto(garmentFile) : {};
    const r = await api('/api/tryon', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        garmentId,
        personImageId: person.imageId,
        personImageUrl: person.imageId ? undefined : person.imageUrl || $('person-url').value.trim() || '/api/placeholder/person',
        garmentImageId: garmentImg.imageId,
        garmentImageUrl: garmentImg.imageId ? undefined : garmentImg.imageUrl || $('garment-url').value.trim() || (garment ? placeholder(garment) : ''),
        garmentTitle: $('garment-title').value.trim() || (garment ? garment.name : ''),
        consent: true,
      }),
    });
    $('tryon-result').src = r.resultUrl;
    $('tryon-result').hidden = false;
    $('tryon-status').textContent = r.mode === 'demo'
      ? 'Demo mode: sample result shown. Add a Clothsy API key for live try-ons.'
      : 'Live try-on complete (1 credit used).';
  } catch (e) {
    $('tryon-status').textContent = `Try-on failed: ${e.message}`;
  }
}

(async function init() {
  const mode = await api('/api/mode');
  $('mode').textContent = mode.mode === 'live' ? '● Live — real Clothsy try-ons' : '● Demo — sample try-ons, no credits used';
  $('mode').classList.add(mode.mode);
  buildDayInputs();
  await loadCloset();
  $('plan-btn').addEventListener('click', generatePlan);
  $('unlock-form').addEventListener('submit', scoreUnlock);
  $('tryon-form').addEventListener('submit', runTryon);
  $('add-form').addEventListener('submit', addGarment);
})();
