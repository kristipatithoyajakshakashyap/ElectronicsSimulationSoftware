// Solderless breadboard geometry and connectivity (pure, no three.js). Units: mm.
// Local frame: X along the columns, Z across rows (row "a" toward +Z / the viewer), Y up.

export const PITCH = 2.54;
export const ROWS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];

// Z offset (in pitches) of each terminal row from the center channel.
const ROW_Z = { a: 5.5, b: 4.5, c: 3.5, d: 2.5, e: 1.5, f: -1.5, g: -2.5, h: -3.5, i: -4.5, j: -5.5 };

// Power rails: id prefix, Z in pitches, polarity.
export const RAILS = [
  { id: 'tp', z: -9.0, polarity: '+', name: 'Top + rail' },
  { id: 'tn', z: -8.0, polarity: '-', name: 'Top − rail' },
  { id: 'bn', z: 8.0, polarity: '-', name: 'Bottom − rail' },
  { id: 'bp', z: 9.0, polarity: '+', name: 'Bottom + rail' },
];

/**
 * Breadboard geometry for a given column count; rails = groups of 5 holes per rail (0 = no rails).
 * blocks: identical boards side by side in Z on one backplate (1660 / 3320 points); holes of board n > 1 get
 * ids "U<n>.a1". splitRails: each rail is broken in the middle into two separate halves. base: backplate
 * thickness the blocks stand on. width/depth describe one block; totalDepth the whole assembly.
 */
export function makeLayout({ columns = 63, railGroups = 10, blocks = 1, splitRails = false, base = 0, height = 8.5 } = {}) {
  const width = columns * PITCH + 5.08;
  const depth = railGroups ? 54.6 : 35.6;
  const BLOCK_GAP = 1.2;
  const totalDepth = blocks * depth + (blocks - 1) * BLOCK_GAP;
  const blockZ = (b) => (b - (blocks - 1) / 2) * (depth + BLOCK_GAP);
  const pre = (b) => (b ? `U${b + 1}.` : '');
  const lab = (b) => (blocks > 1 ? `Board ${b + 1}, ` : '');
  const y = height + base;
  const mid = (columns + 1) / 2;
  const columnX = (col) => (col - mid) * PITCH;
  const railHoles = railGroups * 5;
  const span = railGroups * 6 - 1;
  const railX = (k) => (-(span - 1) / 2 + Math.floor(k / 5) * 6 + (k % 5)) * PITCH;
  /** Holes of one block (b = 0 is the only block of a plain board). local: block-centred coordinates. */
  const blockPins = (b = 0, local = false) => {
    const out = [], z0 = blocks > 1 && !local ? blockZ(b) : 0;
    for (let c = 1; c <= columns; c++) {
      for (const r of ROWS) out.push({ id: `${pre(b)}${r}${c}`, label: `${lab(b)}Row ${r.toUpperCase()}, column ${c}`, x: columnX(c), y, z: z0 + ROW_Z[r] * PITCH, kind: 'socket' });
    }
    if (railGroups) {
      for (const rail of RAILS) {
        for (let k = 0; k < railHoles; k++) out.push({ id: `${pre(b)}${rail.id}${k + 1}`, label: `${lab(b)}${rail.name}, hole ${k + 1}`, x: railX(k), y, z: z0 + rail.z * PITCH, kind: 'socket' });
      }
    }
    return out;
  };
  const pins = () => Array.from({ length: blocks }, (_, b) => blockPins(b)).flat();
  const strips = () => {
    const groups = [];
    for (let b = 0; b < blocks; b++) {
      const p = pre(b);
      for (let c = 1; c <= columns; c++) {
        groups.push(['a', 'b', 'c', 'd', 'e'].map((r) => `${p}${r}${c}`));
        groups.push(['f', 'g', 'h', 'i', 'j'].map((r) => `${p}${r}${c}`));
      }
      if (!railGroups) continue;
      for (const rail of RAILS) {
        const ids = Array.from({ length: railHoles }, (_, k) => `${p}${rail.id}${k + 1}`);
        if (splitRails) { const h = Math.ceil(railGroups / 2) * 5; groups.push(ids.slice(0, h), ids.slice(h)); } else groups.push(ids);
      }
    }
    return groups;
  };
  return { columns, railGroups, railHoles, blocks, splitRails, base, width, depth, totalDepth, blockZ, height, channel: 2.6, columnX, railX, pins, blockPins, strips, rowZ: (r) => ROW_Z[r] * PITCH,
    tiePoints: blocks * (columns * 10 + (railGroups ? railHoles * 4 : 0)) };
}

// Full-size 830-point board (default exports kept for existing code and tests).
const FULL = makeLayout({ columns: 63, railGroups: 10 });
export const BB = { width: 165.1, depth: FULL.depth, height: 8.5, channel: 2.6 };
export const COLUMNS = 63;
export const RAIL_HOLES = FULL.railHoles;
export const columnX = FULL.columnX;
export const railX = FULL.railX;
export const breadboardPins = FULL.pins;
export const breadboardStrips = FULL.strips;
