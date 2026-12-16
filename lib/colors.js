'use strict';
/** colors.js — colour-name → hex map shared by server placeholders and the demo try-on. */

const COLOR_HEX = {
  black: '#26221f', white: '#f4f1ea', grey: '#8d8d93', gray: '#8d8d93',
  navy: '#26355d', beige: '#d9c7a7', denim: '#5b7a99', cream: '#efe6d0',
  khaki: '#b3a284', red: '#b3372c', green: '#5c7350', sage: '#a8b79a',
  olive: '#6b7248', blue: '#3e6391', orange: '#cf7430', purple: '#6d4c7d',
  yellow: '#d9a92c', pink: '#d99cae', teal: '#2f7f7a', brown: '#7a5230',
};

function hexFor(color) {
  return COLOR_HEX[String(color || '').toLowerCase()] || '#9a938a';
}

module.exports = { COLOR_HEX, hexFor };
