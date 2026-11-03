// Resistor value parsing, formatting and color-band encoding (pure, no three.js).

export const BAND_COLORS = {
  black: '#1b1b1b', brown: '#7a3d12', red: '#d01c1c', orange: '#f07a12', yellow: '#f5d20f',
  green: '#1f9a3a', blue: '#1d5fd1', violet: '#8a3fc7', grey: '#8c8c8c', white: '#f4f4f4',
  gold: '#c9a227', silver: '#c0c4c8',
};

const DIGITS = ['black', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey', 'white'];
const MULTIPLIER = { '-2': 'silver', '-1': 'gold' };
DIGITS.forEach((c, i) => { MULTIPLIER[i] = c; });
const TOLERANCE = { 0.1: 'violet', 0.25: 'blue', 0.5: 'green', 1: 'brown', 2: 'red', 5: 'gold', 10: 'silver' };

export const TOLERANCES = [1, 2, 5, 10];

const SUFFIX = { '': 1, r: 1, k: 1e3, m: 1e6, g: 1e9 };

/** Parse "220", "4.7k", "4k7", "1M", "10R", "2.2 kΩ" into ohms. Returns NaN when invalid. */
export function parseResistance(text) {
  let s = String(text).trim().toLowerCase().replace(/\s+/g, '').replace(/(ω|ohms?)$/, '');
  let m = s.match(/^(\d+(?:\.\d+)?)([rkmg]?)$/);
  if (m) return Number(m[1]) * SUFFIX[m[2]];
  m = s.match(/^(\d+)([rkmg])(\d+)$/);
  if (m) return Number(`${m[1]}.${m[3]}`) * SUFFIX[m[2]];
  return NaN;
}

/** 4700 -> "4.7 kΩ" */
export function formatResistance(ohms) {
  const fmt = (v) => String(Number(v.toPrecision(3)));
  if (ohms >= 1e9) return `${fmt(ohms / 1e9)} GΩ`;
  if (ohms >= 1e6) return `${fmt(ohms / 1e6)} MΩ`;
  if (ohms >= 1e3) return `${fmt(ohms / 1e3)} kΩ`;
  return `${fmt(ohms)} Ω`;
}

/**
 * Color bands for a resistor. 1 % / 2 % parts use 5 bands (3 digits), others 4 bands.
 * Returns { bands: [colorName...], ohms: value actually encoded } or null when out of range.
 */
export function resistorBands(ohms, tolerance = 5) {
  if (!(ohms > 0) || !TOLERANCE[tolerance]) return null;
  const sig = tolerance <= 2 ? 3 : 2;
  let exp = Math.floor(Math.log10(ohms)) - (sig - 1);
  let digits = Math.round(ohms / 10 ** exp);
  if (digits >= 10 ** sig) { digits = Math.round(digits / 10); exp += 1; }
  if (digits < 10 ** (sig - 1)) { digits *= 10; exp -= 1; }
  if (exp < -2 || exp > 9) return null;
  const bands = String(digits).split('').map((d) => DIGITS[Number(d)]);
  bands.push(MULTIPLIER[exp], TOLERANCE[tolerance]);
  return { bands, ohms: Number((digits * 10 ** exp).toPrecision(sig)) };
}
