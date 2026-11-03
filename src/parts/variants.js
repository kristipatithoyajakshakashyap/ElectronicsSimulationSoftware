// Real-world part numbers / standard values for parts whose model is parametric (resistors, capacitors, LEDs,
// pots, Zeners, crystals …). They make every value searchable ("4.7k resistor", "470uF 25V", "blue 10mm LED")
// without adding hundreds of near-identical cards to the panel.
import { formatResistance } from './resistor-code.js';

const E24 = [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];
const ohmsList = () => {
  const out = [];
  for (let d = 0; d <= 6; d++) for (const m of E24) out.push(+(m * 10 ** d).toPrecision(3));
  out.push(10e6);
  return out;
};
const fmtNf = (v) => (v >= 1000 ? `${v / 1000} µF` : v < 1 ? `${Math.round(v * 1000)} pF` : `${v} nF`);

/** Attach variants to the parts that have parametric values. */
export function attachVariants(PARTS) {
  const add = (type, variants, { searchOnly = true } = {}) => {
    const d = PARTS[type];
    if (!d) return;
    d.variants = [...(d.variants || []), ...variants];
    if (searchOnly) d.variantsSearchOnly = true;
  };

  // Resistors: E24 series in 5 % carbon film and 1 % metal film.
  add('resistor', ohmsList().flatMap((ohms) => [5, 1].map((tol) => {
    const v = formatResistance(ohms);
    return { id: `R${ohms}-${tol}`, name: `${v} resistor ±${tol}%`, props: { ohms, tolerance: tol }, aliases: [v.replace(/\s/g, ''), `${v.replace(/\s|Ω/g, '')} ohm`] };
  })));

  // Precision resistors: the full E96 series (1 % metal film), 1 Ω – 9.76 MΩ.
  const E96 = [100, 102, 105, 107, 110, 113, 115, 118, 121, 124, 127, 130, 133, 137, 140, 143, 147, 150, 154, 158, 162, 165, 169, 174, 178, 182, 187, 191, 196, 200, 205, 210,
    215, 221, 226, 232, 237, 243, 249, 255, 261, 267, 274, 280, 287, 294, 301, 309, 316, 324, 332, 340, 348, 357, 365, 374, 383, 392, 402, 412, 422, 432, 442, 453, 464, 475,
    487, 499, 511, 523, 536, 549, 562, 576, 590, 604, 619, 634, 649, 665, 681, 698, 715, 732, 750, 768, 787, 806, 825, 845, 866, 887, 909, 931, 953, 976];
  const have = new Set((PARTS.resistor?.variants || []).map((v) => v.id));
  const e96 = [];
  for (let d = 0; d <= 6; d++) for (const m of E96) {
    const ohms = +((m / 100) * 10 ** d).toPrecision(3);
    const id = `R${ohms}-1`;
    if (have.has(id)) continue;
    have.add(id);
    const v = formatResistance(ohms);
    e96.push({ id, name: `${v} resistor ±1% (E96)`, props: { ohms, tolerance: 1 }, aliases: [v.replace(/\s/g, ''), `${v.replace(/\s|Ω/g, '')} ohm`, 'e96', 'metal film'] });
  }
  add('resistor', e96);

  // Ceramic capacitors: the E12 series from 1 pF to 10 µF in C0G (≤ 1 nF) and X7R, at 50 V and 100 V.
  const E12 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
  const mlcc = [];
  for (let d = -3; d <= 3; d++) for (const m of E12) {
    const nf = +(m * 10 ** d).toPrecision(3);
    if (nf > 10000) continue;
    const pf = Math.round(nf * 1000);
    const code = pf < 100 ? String(pf) : String(pf).slice(0, 2) + (String(pf).length - 2);
    const diel = nf <= 1 ? 'C0G' : 'X7R';
    for (const volts of [50, 100]) mlcc.push({ id: `MLCC-${code}-${volts}`, name: `${fmtNf(nf)} ${volts} V ${diel} ceramic capacitor (${code})`, props: { nf }, aliases: [code, fmtNf(nf).replace(' ', ''), diel.toLowerCase()] });
  }
  add('cap-ceramic', mlcc);

  // Ceramic capacitors (with their EIA codes).
  add('cap-ceramic', [0.01, 0.022, 0.033, 0.047, 0.1, 0.22, 0.47, 1, 2.2, 4.7, 10, 22, 47, 100, 220, 470, 1000].map((nf) => {
    const pf = Math.round(nf * 1000);
    const code = pf < 100 ? String(pf) : String(pf).slice(0, 2) + (String(pf).length - 2);
    return { id: `C${nf}`, name: `${fmtNf(nf)} ceramic capacitor (${code})`, props: { nf }, aliases: [code, fmtNf(nf).replace(' ', '')] };
  }));
  // Electrolytic capacitors: common value / voltage pairs.
  const ecaps = [];
  for (const uf of [0.47, 1, 2.2, 4.7, 10, 22, 33, 47, 100, 220, 330, 470, 1000, 2200, 3300, 4700]) {
    for (const volts of [6.3, 10, 16, 25, 35, 50, 63]) {
      if (uf * volts > 120000) continue;
      ecaps.push({ id: `E${uf}-${volts}`, name: `${uf} µF ${volts} V electrolytic capacitor`, props: { uf, volts }, aliases: [`${uf}uf`, `${uf}µf ${volts}v`] });
    }
  }
  add('cap-electrolytic', ecaps);

  // LEDs: colours × sizes.
  const colors = ['red', 'green', 'blue', 'yellow', 'white', 'orange', 'warm', 'pink', 'uv'];
  const cname = { warm: 'warm white', uv: 'UV / purple' };
  add('led', colors.flatMap((color) => [3, 5, 8, 10].map((size) => ({ id: `LED-${color}-${size}`, name: `${cname[color] || color} LED ${size} mm`, props: { color, size } }))), { searchOnly: false });

  // Potentiometers.
  add('potentiometer', [500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 250000, 500000, 1000000].map((ohms) => ({ id: `RV${ohms}`, name: `${formatResistance(ohms)} potentiometer (B${formatResistance(ohms).replace(/\s|Ω/g, '').toUpperCase()})`, props: { ohms, position: 0.5 } })));
  add('trimpot-3296', [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000].map((ohms) => {
    const code = ohms < 1000 ? `${ohms}`.padEnd(3, '0') : `${String(ohms).slice(0, 2)}${String(ohms).length - 2}`;
    return { id: `3296W-${ohms}`, name: `3296W-1-${code} trimmer ${formatResistance(ohms)}`, props: { ohms, position: 0.5 } };
  }));

  // Zener diodes (1N47xx series, 1 W).
  const zeners = [[3.3, '1N4728A'], [3.6, '1N4729A'], [3.9, '1N4730A'], [4.3, '1N4731A'], [4.7, '1N4732A'], [5.1, '1N4733A'], [5.6, '1N4734A'], [6.2, '1N4735A'], [6.8, '1N4736A'],
    [7.5, '1N4737A'], [8.2, '1N4738A'], [9.1, '1N4739A'], [10, '1N4740A'], [12, '1N4742A'], [15, '1N4744A'], [18, '1N4746A'], [24, '1N4749A']];
  add('diode-zener', zeners.map(([vz, mark]) => ({ id: mark, name: `${mark} Zener ${vz} V`, props: { vz }, aliases: [`${vz}v zener`] })), { searchOnly: false });
  const z = PARTS['diode-zener'];
  if (z && !z.inspector) z.inspector = [{ key: 'vz', label: 'Zener voltage', type: 'select', options: zeners.map(([vz, mark]) => ({ value: vz, label: `${vz} V (${mark})` })) }];

  // Inductors.
  add('inductor-100uh', [1, 2.2, 4.7, 10, 22, 33, 47, 100, 220, 330, 470, 1000].map((uh) => ({ id: `L${uh}`, name: `${uh} µH inductor`, props: { uh } })));

  // Fuses.
  add('fuse-glass', [0.1, 0.25, 0.5, 1, 1.5, 2, 3, 5, 10].map((amps) => ({ id: `F${amps}`, name: `${amps} A glass fuse 5×20 mm`, props: { amps } })), { searchOnly: false });

  // Batteries & headers are separate models; DIP switches / buttons have colours as props.
}
