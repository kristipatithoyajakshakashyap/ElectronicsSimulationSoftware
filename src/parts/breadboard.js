import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../render/builder.js';
import { canvasTexture, text } from '../render/textures.ts';
import { PITCH, ROWS, RAILS, makeLayout } from './breadboard-layout.js';

const PX = 16;                 // texture pixels per mm
const GROOVE = 1.2;            // depth of the center channel
const HOLE = 1.05;             // square hole size

// Body colours sold for solderless boards. ink: printed numbers; rim: hole surround; opacity: clear plastic.
export const BB_COLORS = {
  white: { name: 'White', body: 0xefede6, face: '#f3f1ea', groove: 0xd9d5cb, ink: '#7d7a72', rim: '#c9c5bb' },
  clear: { name: 'Transparent', body: 0xdde8ee, face: '#e3ecf1', groove: 0xc8d4db, ink: '#5f6b73', rim: '#b4c0c8', opacity: 0.55 },
  red: { name: 'Red', body: 0xc8332e, face: '#cc3732', groove: 0xa82823, ink: '#f6d6d2', rim: '#a5241f', plus: '#f2f2f2' },
  blue: { name: 'Blue', body: 0x2f62c4, face: '#3266c8', groove: 0x2550a3, ink: '#dbe6fb', rim: '#244fa2', minus: '#16181c' },
  green: { name: 'Green', body: 0x2f9a52, face: '#329e55', groove: 0x257c41, ink: '#d9f2e0', rim: '#237a3f' },
  yellow: { name: 'Yellow', body: 0xe6c12c, face: '#e9c530', groove: 0xc6a322, ink: '#5c4b0a', rim: '#c09f1f' },
  black: { name: 'Black', body: 0x232427, face: '#26272a', groove: 0x1a1b1d, ink: '#a2a4a8', rim: '#3d3f44' },
};

function drawFace(ctx, w, h, L, bump, C) {
  const toPx = (x, z) => [(x + L.width / 2) * PX, (z + L.depth / 2) * PX];
  ctx.fillStyle = bump ? '#fff' : C.face;
  ctx.fillRect(0, 0, w, h);
  const pins = L.blockPins(0, true);
  if (!bump) {
    if (L.railGroups) {
      const half = (L.railX(L.railHoles - 1) + 0.5) ;
      // Split rails: the printed line breaks where the rail does, so the gap is visible.
      const mid = Math.ceil(L.railGroups / 2) * 5;
      const segs = L.splitRails ? [[-half, L.railX(mid - 1) + 1.2], [L.railX(mid) - 1.2, half]] : [[-half, half]];
      for (const rail of RAILS) {
        const off = rail.z < 0 ? (rail.polarity === '+' ? -1 : 1) : (rail.polarity === '+' ? 1 : -1);
        const [, y] = toPx(0, rail.z * PITCH + off * 1.55);
        ctx.fillStyle = rail.polarity === '+' ? C.plus || '#d63a3a' : C.minus || '#2f63c9';
        for (const [a, b] of segs) ctx.fillRect(toPx(a, 0)[0], y - 0.35 * PX, (b - a) * PX, 0.7 * PX);
        for (const xEnd of [-half - 4.5, half + 4.5]) {
          const [px, py] = toPx(xEnd, rail.z * PITCH);
          text(ctx, rail.polarity === '+' ? '+' : '−', px, py, 2.8 * PX, { color: ctx.fillStyle, weight: 700 });
        }
      }
    }
    for (let c = 1; c <= L.columns; c++) {
      if (c !== 1 && c % 5) continue;
      for (const z of [-17.4 + (L.railGroups ? 0 : 1.2), 17.4 - (L.railGroups ? 0 : 1.2)]) {
        const [px, py] = toPx(L.columnX(c), z);
        text(ctx, String(c), px, py, 1.55 * PX, { color: C.ink, weight: 600 });
      }
    }
    ROWS.forEach((r) => {
      for (const x of [L.columnX(0) - 0.6, L.columnX(L.columns + 1) + 0.6]) {
        const [px, py] = toPx(x, L.rowZ(r));
        text(ctx, r, px, py, 1.7 * PX, { color: C.ink, weight: 600 });
      }
    });
  }
  const s = HOLE * PX;
  for (const p of pins) {
    const [px, py] = toPx(p.x, p.z);
    if (bump) {
      ctx.fillStyle = '#000';
      ctx.fillRect(px - s / 2, py - s / 2, s, s);
    } else {
      ctx.fillStyle = C.rim;
      ctx.fillRect(px - s / 2 - 2, py - s / 2 - 2, s + 4, s + 4);
      ctx.fillStyle = '#1a1a1a';
      ctx.fillRect(px - s / 2, py - s / 2, s, s);
      ctx.fillStyle = '#3a3a3a';
      ctx.fillRect(px - s / 2, py - s / 2, s, 2);
    }
  }
}

function topPlane(L, z0, z1, y) {
  const g = new THREE.PlaneGeometry(L.width, z1 - z0).rotateX(-Math.PI / 2).translate(0, y, (z0 + z1) / 2);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + L.width / 2) / L.width, 1 - (pos.getZ(i) + L.depth / 2) / L.depth);
  }
  return g;
}

function buildBoard(L, C) {
  const w = L.width * PX, h = L.depth * PX;
  const map = canvasTexture(w, h, (ctx) => drawFace(ctx, w, h, L, false, C));
  const bumpMap = canvasTexture(w, h, (ctx) => drawFace(ctx, w, h, L, true, C), { color: false });
  const clear = C.opacity ? { transparent: true, opacity: C.opacity, depthWrite: false } : {};
  // polygonOffset: the printed face always wins the depth test against the plastic 0.01 mm below it.
  const face = new THREE.MeshStandardMaterial({ map, bumpMap, bumpScale: 2.5, roughness: C.opacity ? 0.3 : 0.62, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4, ...(C.opacity ? { transparent: true, opacity: 0.82 } : {}) });
  const plastic = new THREE.MeshStandardMaterial({ color: C.body, roughness: C.opacity ? 0.25 : 0.62, ...clear });
  const grooveMat = new THREE.MeshStandardMaterial({ color: C.groove, roughness: 0.75, ...clear });
  const c = L.channel / 2;
  const top = L.height;
  return new MeshBuilder()
    .add(new RoundedBoxGeometry(L.width, top - GROOVE, L.depth, 3, 1.2), plastic, mat(0, (top - GROOVE) / 2, 0))
    .box(L.width, GROOVE, L.depth / 2 - c, plastic, mat(0, top - GROOVE / 2 - 0.01, -(L.depth / 4 + c / 2)))
    .box(L.width, GROOVE, L.depth / 2 - c, plastic, mat(0, top - GROOVE / 2 - 0.01, L.depth / 4 + c / 2))
    .box(L.width - 0.2, 0.02, L.channel, grooveMat, mat(0, top - GROOVE + 0.01, 0))
    .add(topPlane(L, -L.depth / 2, -c, top), face)
    .add(topPlane(L, c, L.depth / 2, top), face)
    .build({ name: 'breadboard' });
}

/** Solderable breadboard: a 1.6 mm PCB with plated holes wired like a breadboard (strips of 5, rails). */
function buildSolder(L) {
  const T = L.height, PXS = 12;
  const w = L.width * PXS, h = L.depth * PXS;
  const toPx = (x, z) => [(x + L.width / 2) * PXS, (z + L.depth / 2) * PXS];
  const draw = (ctx) => {
    ctx.fillStyle = '#1f5e3a'; ctx.fillRect(0, 0, w, h);
    const pins = L.blockPins(0, true);
    // Silkscreen outlines of each connected strip of 5, so the wiring is visible as on a breadboard.
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 0.18 * PXS;
    for (let c = 1; c <= L.columns; c++) {
      for (const [r0, r1] of [['a', 'e'], ['f', 'j']]) {
        const [x0, y0] = toPx(L.columnX(c) - 1, L.rowZ(r0) + (r0 === 'a' ? 1 : -1) * 1);
        const [, y1] = toPx(0, L.rowZ(r1) + (r1 === 'e' ? -1 : 1) * 1);
        ctx.strokeRect(x0, Math.min(y0, y1), 2 * PXS, Math.abs(y1 - y0));
      }
    }
    if (L.railGroups) for (const rail of RAILS) {
      const off = rail.z < 0 ? (rail.polarity === '+' ? -1 : 1) : (rail.polarity === '+' ? 1 : -1);
      const [x0, y] = toPx(L.railX(0) - 1.5, rail.z * PITCH + off * 1.5);
      const [x1] = toPx(L.railX(L.railHoles - 1) + 1.5, 0);
      ctx.fillStyle = rail.polarity === '+' ? '#e04a3f' : '#3d7be0';
      ctx.fillRect(x0, y - 0.15 * PXS, x1 - x0, 0.3 * PXS);
    }
    for (let c = 1; c <= L.columns; c++) {
      if (c !== 1 && c % 5) continue;
      const [px, py] = toPx(L.columnX(c), L.rowZ('a') + 2.4);
      text(ctx, String(c), px, py, 1.3 * PXS, { color: '#ffffff', weight: 600 });
    }
    for (const p of pins) {
      const [px, py] = toPx(p.x, p.z);
      ctx.fillStyle = '#d9b45a'; ctx.beginPath(); ctx.arc(px, py, 0.85 * PXS, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#121314'; ctx.beginPath(); ctx.arc(px, py, 0.45 * PXS, 0, Math.PI * 2); ctx.fill();
    }
  };
  const map = canvasTexture(w, h, draw);
  const top = new THREE.MeshStandardMaterial({ map, roughness: 0.45 });
  const edge = new THREE.MeshStandardMaterial({ color: 0xcfc39a, roughness: 0.7 });
  return new MeshBuilder()
    .add(new RoundedBoxGeometry(L.width, T - 0.02, L.depth, 2, 0.5), edge, mat(0, (T - 0.02) / 2, 0))
    .add(topPlane(L, -L.depth / 2, L.depth / 2, T), top)
    .build({ name: 'breadboard' });
}

/** Several blocks on one aluminium backplate (1660 / 3320 point boards). */
function buildPlate(L, block) {
  const g = new THREE.Group();
  const plate = new THREE.Mesh(
    new RoundedBoxGeometry(L.width + 10, L.base, L.totalDepth + 10, 2, 0.6),
    new THREE.MeshStandardMaterial({ color: 0xb9bdc3, roughness: 0.38, metalness: 0.75 }),
  );
  plate.position.y = L.base / 2;
  plate.castShadow = plate.receiveShadow = true;
  g.add(plate);
  for (let b = 0; b < L.blocks; b++) {
    const m = block.clone();
    m.position.set(0, L.base, L.blockZ(b));
    g.add(m);
  }
  return g;
}

const COLOR_OPTIONS = Object.entries(BB_COLORS).map(([value, c]) => ({ value, label: c.name }));

function makeBreadboard({ type, name, columns, railGroups, blocks = 1, splitRails = false, solder = false, description, aliases = [], colors = Object.keys(BB_COLORS) }) {
  const L = makeLayout({ columns, railGroups, blocks, splitRails, base: blocks > 1 ? 2 : 0, height: solder ? 1.6 : 8.5 });
  const shared = new Map();
  if (solder) colors = [];
  return {
    type, name, category: 'Breadboards', description, leaded: false, simulated: true, defaults: solder ? {} : { color: 'white' },
    tiePoints: L.tiePoints,
    aliases: ['solderless breadboard', 'protoboard', `${L.tiePoints} points`, `${L.tiePoints} tie points`, ...aliases],
    modelProps: solder ? undefined : ['color'],
    inspector: solder ? [] : [{ key: 'color', label: 'Body colour', type: 'select', options: COLOR_OPTIONS.filter((o) => colors.includes(o.value)) }],
    // Colours are searchable ("red mini breadboard", "transparent breadboard") without extra cards.
    variants: colors.map((c) => ({ id: c, name: `${name}, ${BB_COLORS[c].name.toLowerCase()}`, props: { color: c }, aliases: c === 'clear' ? ['clear', 'transparent'] : [c] })),
    variantsSearchOnly: true,
    solderable: solder,
    pins: () => L.pins(),
    groups: () => L.strips(),
    summary: (p) => (p?.color && p.color !== 'white' && BB_COLORS[p.color] ? `${name}, ${BB_COLORS[p.color].name.toLowerCase()}` : name),
    build(props) {
      if (solder) { if (!shared.has('pcb')) shared.set('pcb', buildSolder(L)); return shared.get('pcb').clone(); }
      const key = BB_COLORS[props?.color] ? props.color : 'white';
      if (!shared.has(key)) {
        const block = buildBoard(L, BB_COLORS[key]);
        shared.set(key, L.blocks > 1 ? buildPlate(L, block) : block);
      }
      return shared.get(key).clone();
    },
  };
}

export const breadboardHalf = makeBreadboard({ type: 'breadboard-half', name: 'Half breadboard (400)', columns: 30, railGroups: 5, aliases: ['MB-102 half', 'BB400', 'half size'], description: 'Half-size solderless breadboard: 30 columns × 10 rows plus four power rails.' });
export const breadboardMini = makeBreadboard({ type: 'breadboard-mini', name: 'Mini breadboard (170)', columns: 17, railGroups: 0, aliases: ['SYB-170', 'tiny', 'small'], description: 'Mini solderless breadboard, 17 columns, no power rails. Sold in many colours, with an adhesive back.' });
export const breadboard270 = makeBreadboard({ type: 'breadboard-270', name: 'Small breadboard (270)', columns: 23, railGroups: 2, aliases: ['SYB-46', 'small'], description: 'Small solderless breadboard: 23 columns × 10 rows plus four short power rails (10 holes each).' });
export const breadboard830Split = makeBreadboard({ type: 'breadboard-830-split', name: 'Breadboard (830), split rails', columns: 63, railGroups: 10, splitRails: true, aliases: ['BB830 split', 'split rail', 'split power rail', 'full size'], description: 'Full-size breadboard whose power rails are broken in the middle: each rail is two separate halves (bridge the gap with a jumper to join them).' });
export const breadboard1660 = makeBreadboard({ type: 'breadboard-1660', name: 'Breadboard (1660), 2 × 830', columns: 63, railGroups: 10, blocks: 2, aliases: ['double', 'ZY-201', 'large'], colors: ['white', 'clear'], description: 'Two full 830-point breadboards side by side on an aluminium backplate. The two boards are not connected to each other.' });
export const breadboard3320 = makeBreadboard({ type: 'breadboard-3320', name: 'Breadboard (3320), 4 × 830', columns: 63, railGroups: 10, blocks: 4, aliases: ['large', 'giant', 'quad'], colors: ['white', 'clear'], description: 'Four full 830-point breadboards on one aluminium backplate for big projects. The boards are not connected to each other.' });

export const breadboardSolderHalf = makeBreadboard({ type: 'breadboard-solder-half', name: 'Solderable breadboard, half (400)', columns: 30, railGroups: 5, solder: true, aliases: ['perma-proto', 'permaproto', 'solder breadboard', 'pcb breadboard', 'protoboard'], description: 'Half-size PCB laid out and connected exactly like a half breadboard: move a finished breadboard circuit onto it hole for hole and solder it.' });
export const breadboardSolderFull = makeBreadboard({ type: 'breadboard-solder-full', name: 'Solderable breadboard, full (830)', columns: 63, railGroups: 10, solder: true, aliases: ['perma-proto', 'permaproto', 'solder breadboard', 'pcb breadboard', 'protoboard'], description: 'Full-size PCB laid out and connected exactly like an 830-point breadboard, for soldering a finished circuit permanently.' });

export default makeBreadboard({ type: 'breadboard', name: 'Breadboard (830)', columns: 63, railGroups: 10, aliases: ['MB-102', 'BB830', 'full size'], description: 'Full-size solderless breadboard: 63 columns × 10 rows plus four power rails.' });
