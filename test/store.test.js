'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../lib/store');

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wearagain-store-'));
  const baseFile = path.join(dir, 'base.json');
  const stateFile = path.join(dir, 'state.json');
  fs.writeFileSync(baseFile, JSON.stringify([
    { id: 't1', category: 'top', color: 'white', warmth: 1, formality: 2, price: 45, timesWorn: 2, name: 'White shirt' },
  ]));
  return { dir, baseFile, stateFile };
}

test('store starts from the seed closet', () => {
  const { baseFile, stateFile } = tmpStore();
  const store = createStore({ baseFile, stateFile });
  assert.strictEqual(store.getCloset().length, 1);
  assert.strictEqual(store.getCloset()[0].timesWorn, 2);
});

test('addGarment validates, assigns an id, and persists across reload', () => {
  const { baseFile, stateFile } = tmpStore();
  const store = createStore({ baseFile, stateFile });
  const added = store.addGarment({ name: 'Mustard camp shirt', category: 'top', color: 'Yellow', price: 40, warmth: 1, formality: 1 });
  assert.strictEqual(added.id, 'u1');
  assert.strictEqual(added.color, 'yellow'); // normalised
  assert.strictEqual(added.timesWorn, 0);
  const reloaded = createStore({ baseFile, stateFile });
  assert.strictEqual(reloaded.getCloset().length, 2);
  assert.strictEqual(reloaded.getCloset()[1].name, 'Mustard camp shirt');
});

test('addGarment rejects invalid input', () => {
  const { baseFile, stateFile } = tmpStore();
  const store = createStore({ baseFile, stateFile });
  assert.throws(() => store.addGarment({ name: '', category: 'top', color: 'red', price: 1, warmth: 1, formality: 1 }), /name is required/);
  assert.throws(() => store.addGarment({ name: 'X', category: 'hat', color: 'red', price: 1, warmth: 1, formality: 1 }), /category/);
  assert.throws(() => store.addGarment({ name: 'X', category: 'top', color: 'red', price: -5, warmth: 1, formality: 1 }), /price/);
  assert.throws(() => store.addGarment({ name: 'X', category: 'top', color: 'red', price: 1, warmth: 9, formality: 1 }), /warmth/);
  assert.strictEqual(store.getCloset().length, 1); // nothing half-saved
});

test('logWear increments wears, persists, and rejects unknown ids', () => {
  const { baseFile, stateFile } = tmpStore();
  const store = createStore({ baseFile, stateFile });
  const updated = store.logWear('t1');
  assert.strictEqual(updated.timesWorn, 3);
  store.logWear('t1');
  const reloaded = createStore({ baseFile, stateFile });
  assert.strictEqual(reloaded.getCloset()[0].timesWorn, 4);
  assert.throws(() => store.logWear('nope'), /unknown garment id/);
});

test('a corrupt state file falls back to the seed instead of crashing', () => {
  const { baseFile, stateFile } = tmpStore();
  fs.writeFileSync(stateFile, '{not json');
  const store = createStore({ baseFile, stateFile });
  assert.strictEqual(store.getCloset().length, 1);
});
