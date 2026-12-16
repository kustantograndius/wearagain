'use strict';
/**
 * store.js — closet persistence.
 *
 * The sample closet (data/closet.json) is read-only seed data. Everything
 * the user does on top of it — garments they add, wears they log — lives in
 * a small state file ({ added: [...], wearDelta: { id: extraWears } }) so
 * the seed stays pristine and the demo can be reset by deleting one file.
 */
const fs = require('fs');

const CATEGORIES = new Set(['top', 'bottom', 'layer']);

function validationError(message) {
  const err = new Error(message);
  err.code = 'VALIDATION';
  return err;
}

function validateGarment(input) {
  if (!input || typeof input !== 'object') throw validationError('garment object required');
  const name = String(input.name || '').trim();
  if (!name) throw validationError('name is required');
  if (!CATEGORIES.has(input.category)) throw validationError('category must be top, bottom or layer');
  const color = String(input.color || '').trim().toLowerCase();
  if (!color) throw validationError('color is required');
  const price = Number(input.price);
  if (!Number.isFinite(price) || price < 0) throw validationError('price must be a number >= 0');
  const warmth = Number(input.warmth);
  if (![1, 2, 3].includes(warmth)) throw validationError('warmth must be 1 (light), 2 (medium) or 3 (heavy)');
  const formality = Number(input.formality);
  if (![0, 1, 2, 3].includes(formality)) throw validationError('formality must be 0..3');
  const timesWorn = input.timesWorn === undefined ? 0 : Number(input.timesWorn);
  if (!Number.isInteger(timesWorn) || timesWorn < 0) throw validationError('timesWorn must be an integer >= 0');
  return {
    name, category: input.category, color, price, warmth, formality, timesWorn,
    waterproof: input.waterproof === true,
  };
}

function createStore({ baseFile, stateFile }) {
  const base = JSON.parse(fs.readFileSync(baseFile, 'utf8'));
  let state = { added: [], wearDelta: {} };
  if (stateFile && fs.existsSync(stateFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      if (parsed && Array.isArray(parsed.added) && parsed.wearDelta && typeof parsed.wearDelta === 'object') {
        state = parsed;
      }
    } catch { /* corrupt state file: start clean rather than crash the demo */ }
  }

  function save() {
    if (stateFile) fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  }

  function getCloset() {
    return [...base, ...state.added].map((g) => ({
      ...g,
      timesWorn: g.timesWorn + (state.wearDelta[g.id] || 0),
    }));
  }

  function addGarment(input) {
    const clean = validateGarment(input);
    const garment = { id: `u${state.added.length + 1}`, ...clean };
    state.added.push(garment);
    save();
    return garment;
  }

  function logWear(id) {
    const garment = getCloset().find((g) => g.id === id);
    if (!garment) throw validationError(`unknown garment id: ${id}`);
    state.wearDelta[id] = (state.wearDelta[id] || 0) + 1;
    save();
    return { ...garment, timesWorn: garment.timesWorn + 1 };
  }

  return { getCloset, addGarment, logWear };
}

module.exports = { createStore, validateGarment };
