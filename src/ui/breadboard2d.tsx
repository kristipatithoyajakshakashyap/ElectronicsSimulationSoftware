// 2D breadboard diagram: a flat, Fritzing-style top view of the bench. Breadboards with their holes and
// rails, boards and modules as outlines with pins, resistors with colour bands, LEDs in their colour, and
// every jumper wire in its real colour along its bend points. Pan / zoom, click to select, hover a pin or
// wire to light its whole net; LEDs glow while the simulation runs. Also exported as SVG / PNG and put in
// the build kit (breadboard.svg).
import { partDef, partPins } from '../parts/registry.ts';
import { nodeKey } from '../circuit/netlist.ts';
import { displayName } from '../core/world.ts';
import { footprint } from '../render/footprints.js';
import { WIRE_COLORS } from '../render/wires.js';
import { LED_COLORS } from '../parts/led.js';
import { resistorBands, BAND_COLORS, formatResistance } from '../parts/resistor-code.js';
import { designators } from '../render/labels.js';
import { icon } from './icons.js';
import { topView, onTopViews } from '../render/topview.js';
import type { PartInstance, Wire } from '../types.ts';

const NS = 'http://www.w3.org/2000/svg';
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f1 = (n: number) => Math.round(n * 100) / 100;

interface Opts { selected?: Set<string>; hotNet?: string | null; glow?: Map<string, number>; pinNames?: boolean; print?: boolean; images?: boolean; callouts?: boolean }
interface WorldLike { pinWorld(p: string, pin: string): { x: number; y: number; z: number }; wirePoint(p: string, pin: string): { x: number; y: number; z: number }; netOf(key: string): { nodes: string[] } | undefined; poses: Map<string, { x: number; z: number; rot: number }>; mountOf?: Map<string, { frame: string }> }

const isBoardless = (t: string) => /^breadboard/.test(t);
/** Body colour of a part in the diagram (boards keep their PCB colour family). */
function bodyColor(p: PartInstance) {
  const d = partDef(p.type) as any;
  if (isBoardless(p.type)) return /solder/.test(p.type) ? '#d9b46a' : '#f4f1ea';
  if (d.mcu) return /esp|nodemcu|wemos|d1/i.test(p.type) ? '#1f2a33' : /pico|rpi|raspberry/i.test(p.type) ? '#1f7a3d' : /nano|mega|uno|leonardo|micro|arduino/i.test(p.type) ? '#0f7f88' : '#1d3557';
  if (d.category === 'Motors') return '#f2c94c';
  if (d.category === 'Displays') return '#1b2b4a';
  if (d.category === 'Power') return '#2b2b2e';
  if (d.category === 'Sensors' || d.category === 'Communication' || d.category === 'Audio & Voice') return '#1f4f99';
  return '#3a3f47';
}

/** The diagram as SVG markup in world millimetres (x right, z down = SVG y). */
export function diagramSvg(state: { parts: Record<string, PartInstance>; wires: Record<string, Wire> }, world: WorldLike, o: Opts = {}) {
  const parts = Object.values(state.parts);
  const des = designators(state.parts);
  // Back to front: frames (chassis, drone frame, arm kit) and breadboards, then what stands on them (a board on a
  // chassis is drawn over the chassis), boards, modules, and leaded parts on top.
  const depth = (id: string) => { let d = 0, k = id; const seen = new Set<string>(); while (world.mountOf?.get(k) && !seen.has(k)) { seen.add(k); k = world.mountOf.get(k)!.frame; d++; } return d; };
  const order = (p: PartInstance) => depth(p.id) * 10 + (isBoardless(p.type) || partDef(p.type).decks ? 0 : partDef(p.type).mcu ? 1 : partDef(p.type).leaded ? 3 : 2);
  const hotNodes = new Set<string>();
  if (o.hotNet) for (const n of world.netOf(o.hotNet)?.nodes || []) hotNodes.add(n);
  const out: string[] = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = (x: number, y: number) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
  const calloutJobs: { tv: any; pose: { x: number; z: number; rot: number } }[] = [];
  const wantCallouts = (p: PartInstance) => o.callouts && (o.selected?.size ? o.selected.has(p.id) : !!partDef(p.type).mcu);

  for (const p of [...parts].sort((a, b) => order(a) - order(b))) {
    const def = partDef(p.type) as any;
    if (!def) continue;
    const pose = world.poses.get(p.id) || { x: p.x, z: p.z, rot: p.rot };
    let fp;
    try { fp = footprint(p.type, p.props); } catch { fp = { x0: -3, x1: 3, z0: -3, z1: 3 }; }
    const w = fp.x1 - fp.x0, h = fp.z1 - fp.z0;
    const sel = o.selected?.has(p.id);
    const tf = `translate(${f1(pose.x)} ${f1(pose.z)}) rotate(${-pose.rot * 90})`;
    const corners = [[fp.x0, fp.z0], [fp.x1, fp.z0], [fp.x0, fp.z1], [fp.x1, fp.z1]];
    for (const [cx, cz] of corners) {
      const r = (pose.rot % 4 + 4) % 4;
      const [dx, dz] = r === 0 ? [cx, cz] : r === 1 ? [cz, -cx] : r === 2 ? [-cx, -cz] : [-cz, cx];
      grow(pose.x + dx, pose.z + dz);
    }
    const label = `${des.get(p.id) ? `${des.get(p.id)} · ` : ''}${displayName(p)}`;
    out.push(`<g class="bb-part${sel ? ' sel' : ''}" data-part="${esc(p.id)}"><title>${esc(label)}</title><g transform="${tf}">`);
    // Illustrated top view of the part's own 3D model (when ready); the vector drawing below is the fallback.
    const tv = o.images && !isBoardless(p.type) ? topView(p.type, p.props) : null;
    if (tv) {
      out.push(`<image href="${tv.url}" x="${f1(tv.x0)}" y="${f1(tv.z0)}" width="${f1(tv.w)}" height="${f1(tv.h)}" preserveAspectRatio="none"/>`);
      if (sel) out.push(`<rect class="bb-selbox" x="${f1(tv.x0 - 0.6)}" y="${f1(tv.z0 - 0.6)}" width="${f1(tv.w + 1.2)}" height="${f1(tv.h + 1.2)}" rx="1.5"/>`);
      const g = o.glow?.get(p.id) || 0;
      if (p.type === 'led') {
        const c = (LED_COLORS as Record<string, { body: number; glow: number }>)[p.props.color as string] || LED_COLORS.red;
        if (g > 0.02) out.push(`<circle r="${f1(Math.max(w, h) * 1.2)}" fill="${hex(c.glow)}" opacity="${f1(Math.min(0.75, g * 0.85))}" class="bb-glow"/>`);
      } else if (g > 0.02) out.push(`<rect x="${f1(tv.x0)}" y="${f1(tv.z0)}" width="${f1(tv.w)}" height="${f1(tv.h)}" rx="2" fill="#ffd166" opacity="${f1(Math.min(0.45, g * 0.5))}"/>`);
      for (const [cx, cz] of [[tv.x0, tv.z0], [tv.x0 + tv.w, tv.z0 + tv.h]]) {
        const r = (pose.rot % 4 + 4) % 4;
        const [dx, dz] = r === 0 ? [cx, cz] : r === 1 ? [cz, -cx] : r === 2 ? [-cx, -cz] : [-cz, cx];
        grow(pose.x + dx, pose.z + dz);
      }
      if (wantCallouts(p) && tv.features?.length) calloutJobs.push({ tv, pose });
    } else if (p.type === 'resistor') {
      const code = resistorBands(p.props.ohms as number, (p.props.tolerance as number) ?? 5);
      out.push(`<rect x="${f1(fp.x0 + w * 0.22)}" y="${f1(-1.2)}" width="${f1(w * 0.56)}" height="2.4" rx="1.1" fill="#d9c08f" stroke="#8a6d3b" stroke-width=".25"/>`);
      (code?.bands || []).forEach((b: string, i: number, all: string[]) => {
        const x = fp.x0 + w * 0.28 + (i * w * 0.44) / Math.max(1, all.length - 1);
        out.push(`<rect x="${f1(x - 0.35)}" y="-1.2" width=".7" height="2.4" fill="${(BAND_COLORS as Record<string, string>)[b] || '#000'}"/>`);
      });
    } else if (p.type === 'led') {
      const c = (LED_COLORS as Record<string, { body: number; glow: number }>)[p.props.color as string] || LED_COLORS.red;
      const g = o.glow?.get(p.id) || 0;
      const r = Math.max(w, h) / 2;
      if (g > 0.02) out.push(`<circle r="${f1(r * 2.4)}" fill="${hex(c.glow)}" opacity="${f1(Math.min(0.7, g * 0.8))}" class="bb-glow"/>`);
      out.push(`<circle r="${f1(r)}" fill="${hex(c.body)}" stroke="rgba(0,0,0,.45)" stroke-width=".3"/><circle r="${f1(r * 0.45)}" cx="${f1(-r * 0.25)}" cy="${f1(-r * 0.25)}" fill="rgba(255,255,255,.35)"/>`);
    } else if (isBoardless(p.type)) {
      out.push(`<rect x="${f1(fp.x0)}" y="${f1(fp.z0)}" width="${f1(w)}" height="${f1(h)}" rx="2" fill="${bodyColor(p)}" stroke="#cfc8b8" stroke-width=".4"/>`);
    } else {
      const g = o.glow?.get(p.id) || 0;
      out.push(`<rect x="${f1(fp.x0)}" y="${f1(fp.z0)}" width="${f1(w)}" height="${f1(h)}" rx="${f1(Math.min(2.5, Math.min(w, h) * 0.15))}" fill="${bodyColor(p)}" stroke="rgba(0,0,0,.5)" stroke-width=".35"/>`);
      if (g > 0.02) out.push(`<rect x="${f1(fp.x0)}" y="${f1(fp.z0)}" width="${f1(w)}" height="${f1(h)}" rx="2" fill="#ffd166" opacity="${f1(Math.min(0.55, g * 0.6))}"/>`);
      if (Math.min(w, h) > 7) {
        const fs = Math.max(1.6, Math.min(4.2, Math.min(w, h) * 0.16));
        // Upright in the diagram: undo the part's rotation, and run along tall parts.
        const vertical = pose.rot % 2 ? w > h * 1.6 : h > w * 1.6;
        out.push(`<text class="bb-name" font-size="${f1(fs)}" transform="translate(${f1((fp.x0 + fp.x1) / 2)} ${f1((fp.z0 + fp.z1) / 2)}) rotate(${pose.rot * 90 + (vertical ? -90 : 0)})" text-anchor="middle" dominant-baseline="middle">${esc(def.name.length > 28 ? def.name.slice(0, 27) + '…' : def.name)}</text>`);
      }
    }
    out.push('</g>');
    // Pins / holes in world coordinates (so the text stays upright).
    const pins = partPins(p.type).list;
    const holeR = isBoardless(p.type) ? 0.62 : 0.55;
    for (const pin of pins) {
      let pw;
      try { pw = world.pinWorld(p.id, pin.id); } catch { continue; }
      const key = nodeKey(p.id, pin.id);
      const hot = hotNodes.has(key);
      if (isBoardless(p.type)) {
        const rail = /\+ rail/.test(pin.label || '') ? 'pos' : /(-|−) rail/.test(pin.label || '') ? 'neg' : '';
        out.push(`<rect class="bb-hole${rail ? ` ${rail}` : ''}${hot ? ' hot' : ''}" x="${f1(pw.x - holeR)}" y="${f1(pw.z - holeR)}" width="${f1(holeR * 2)}" height="${f1(holeR * 2)}" rx=".2" data-node="${esc(key)}"/>`);
      } else {
        out.push(`<circle class="bb-pin${hot ? ' hot' : ''}${tv ? ' over' : ''}" cx="${f1(pw.x)}" cy="${f1(pw.z)}" r="${holeR}" data-node="${esc(key)}"><title>${esc(`${label} · ${(pin.label || pin.id).split(' (')[0]}`)}</title></circle>`);
        if (o.pinNames && (def.mcu || pins.length <= 40) && pins.length > 2) out.push(`<text class="bb-pinname" x="${f1(pw.x)}" y="${f1(pw.z - 1.1)}" text-anchor="middle">${esc((pin.label || pin.id).split(' (')[0].slice(0, 6))}</text>`);
      }
    }
    if (!isBoardless(p.type) && (p.type === 'resistor' || p.type === 'led' || Math.min(w, h) <= 7)) {
      out.push(`<text class="bb-ref" x="${f1(pose.x)}" y="${f1(pose.z - Math.max(w, h) / 2 - 1.2)}" text-anchor="middle">${esc(des.get(p.id) || '')}${p.type === 'resistor' ? ` ${esc(formatResistance(p.props.ohms))}` : ''}</text>`);
    }
    out.push('</g>');
  }

  // Wires on top, with a dark casing so light colours stay visible on the board.
  for (const wr of Object.values(state.wires)) {
    let a, b;
    try { a = world.wirePoint(wr.a.part, wr.a.pin); b = world.wirePoint(wr.b.part, wr.b.pin); } catch { continue; }
    const pts = [[a.x, a.z], ...(wr.waypoints || []).map((p) => [p[0], p[2]]), [b.x, b.z]];
    for (const [x, y] of pts) grow(x, y);
    // A jumper with no bend points sags in a gentle arc (like a real flexible wire), not a ruler-straight line.
    let d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f1(x)} ${f1(y)}`).join(' ');
    if (pts.length === 2) {
      const [[ax, ay], [bx, by]] = pts, len = Math.hypot(bx - ax, by - ay);
      if (len > 4) {
        const k = Math.min(0.14, 6 / Math.sqrt(len)) * len, nx = -(by - ay) / len, ny = (bx - ax) / len, s = ny < 0 ? -1 : 1;
        d = `M${f1(ax)} ${f1(ay)} Q${f1((ax + bx) / 2 + nx * k * s)} ${f1((ay + by) / 2 + ny * k * s)} ${f1(bx)} ${f1(by)}`;
      }
    }
    const hot = hotNodes.has(nodeKey(wr.a.part, wr.a.pin));
    const sel = o.selected?.has(wr.id);
    const c = hex((WIRE_COLORS as Record<string, number>)[wr.color] ?? 0x2766d6);
    out.push(`<g class="bb-wire${hot ? ' hot' : ''}${sel ? ' sel' : ''}" data-wire="${esc(wr.id)}" data-node="${esc(nodeKey(wr.a.part, wr.a.pin))}"><title>${esc(`${wr.color} wire`)}</title>`
      + `<path d="${d}" class="case"/><path d="${d}" stroke="${c}" class="core"/>`
      + `<circle cx="${f1(a.x)}" cy="${f1(a.z)}" r=".75" fill="${c}" class="end"/><circle cx="${f1(b.x)}" cy="${f1(b.z)}" r=".75" fill="${c}" class="end"/></g>`);
  }
  for (const j of calloutJobs) out.push(callouts(j, grow));
  if (!isFinite(minX)) { minX = -100; maxX = 100; minY = -60; maxY = 60; }
  return { body: out.join(''), box: { x: minX, y: minY, w: maxX - minX, h: maxY - minY } };
}

/**
 * Anatomy callouts around a board: a label box per feature (USB port, power jack, microcontroller …) with a
 * dashed leader to a ring on the part, boxes stacked on the side nearest to each feature.
 */
function callouts({ tv, pose }: { tv: any; pose: { x: number; z: number; rot: number } }, grow: (x: number, y: number) => void) {
  const r = (pose.rot % 4 + 4) % 4;
  const W = (x: number, z: number) => { const [dx, dz] = r === 0 ? [x, z] : r === 1 ? [z, -x] : r === 2 ? [-x, -z] : [-z, x]; return [pose.x + dx, pose.z + dz]; };
  const a = W(tv.x0, tv.z0), b = W(tv.x0 + tv.w, tv.z0 + tv.h);
  const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const seen = new Set<string>();
  const items = (tv.features as { label: string; x: number; z: number }[]).filter((f) => !seen.has(f.label) && !!seen.add(f.label)).slice(0, 10)
    .map((f) => { const [x, y] = W(f.x, f.z); return { label: f.label.toUpperCase(), x, y }; });
  const H = 5, FS = 2.1, GAP = 9;
  const width = (t: string) => t.length * FS * 0.68 + 7;
  const sides: Record<string, typeof items> = { left: [], right: [], top: [], bottom: [] };
  for (const it of items) {
    const nx = (it.x - cx) / (x1 - x0), ny = (it.y - cy) / (y1 - y0);
    sides[Math.abs(nx) > Math.abs(ny) * 1.1 ? (nx < 0 ? 'left' : 'right') : ny < 0 ? 'top' : 'bottom'].push(it);
  }
  const out: string[] = ['<g class="bb-callouts">'];
  const box = (it: { label: string; x: number; y: number }, bx: number, by: number, ax: number, ay: number) => {
    const bw = width(it.label);
    grow(bx, by); grow(bx + bw, by + H);
    out.push(`<path class="co-lead" d="M${f1(ax)} ${f1(ay)} L${f1(it.x)} ${f1(it.y)}"/>`
      + `<rect class="co-box" x="${f1(bx)}" y="${f1(by)}" width="${f1(bw)}" height="${H}" rx="1.4"/>`
      + `<circle class="co-dot" cx="${f1(bx + 2.6)}" cy="${f1(by + H / 2)}" r=".9"/>`
      + `<text class="co-text" x="${f1(bx + 4.6)}" y="${f1(by + H / 2 + FS * 0.36)}" font-size="${FS}">${esc(it.label)}</text>`
      + `<circle class="co-ring" cx="${f1(it.x)}" cy="${f1(it.y)}" r="1.25"/>`);
  };
  // Left / right: a column of boxes in the order of the features from top to bottom, spread to avoid overlaps.
  for (const side of ['left', 'right'] as const) {
    let next = -Infinity;
    for (const it of sides[side].sort((m, n) => m.y - n.y)) {
      const by = Math.max(it.y - H / 2, next);
      next = by + H + 2;
      const bw = width(it.label);
      const bx = side === 'left' ? x0 - GAP - bw : x1 + GAP;
      box(it, bx, by, side === 'left' ? bx + bw : bx, by + H / 2);
    }
  }
  for (const side of ['top', 'bottom'] as const) {
    let next = -Infinity;
    for (const it of sides[side].sort((m, n) => m.x - n.x)) {
      const bw = width(it.label);
      const bx = Math.max(it.x - bw / 2, next);
      next = bx + bw + 2;
      const by = side === 'top' ? y0 - GAP - H : y1 + GAP;
      box(it, bx, by, bx + bw / 2, side === 'top' ? by + H : by);
    }
  }
  out.push('</g>');
  return out.join('');
}

export const DIAGRAM_CSS = `
.bb-svg { background-color: var(--bb-bg, #1e2126); background-image: linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px); background-size: 24px 24px; }
.bb-pin.over { fill: transparent; stroke: none; }
.bb-pin.over.hot { fill: #19d3c5; }
.bb-selbox { fill: none; stroke: #ffb020; stroke-width: .7; }
.bb-callouts { pointer-events: none; }
.co-lead { fill: none; stroke: #9aa3ad; stroke-width: .3; stroke-dasharray: .9 .7; }
.co-box { fill: #22262c; stroke: #3b424b; stroke-width: .3; }
.co-dot { fill: #2cc5c9; }
.co-text { fill: #e8ecf0; font-family: Bahnschrift, 'DIN Alternate', system-ui, sans-serif; font-weight: 700; letter-spacing: .12px; }
.co-ring { fill: #fff; stroke: #2cc5c9; stroke-width: .55; }
.bb-hole { fill: #3b3b3b; opacity: .55; }
.bb-hole.pos { fill: #d23a3a; opacity: .7; }
.bb-hole.neg { fill: #2c5fd0; opacity: .7; }
.bb-hole.hot, .bb-pin.hot { fill: #19d3c5; opacity: 1; }
.bb-pin { fill: #e8c25a; stroke: #6e5a1e; stroke-width: .2; }
.bb-name { fill: rgba(255,255,255,.9); font: 600 3px system-ui, sans-serif; pointer-events: none; }
.bb-ref { fill: #d9dee5; font: 700 1.9px system-ui, sans-serif; pointer-events: none; paint-order: stroke; stroke: rgba(0,0,0,.55); stroke-width: .35px; }
.bb-pinname { fill: #e9edf2; font: 600 .95px ui-monospace, monospace; pointer-events: none; paint-order: stroke; stroke: rgba(0,0,0,.7); stroke-width: .25px; }
.bb-wire path { fill: none; stroke-linecap: round; stroke-linejoin: round; }
.bb-wire .case { stroke: rgba(0,0,0,.55); stroke-width: 1.45; }
.bb-wire .core { stroke-width: 1.0; }
.bb-wire.hot .case { stroke: #19d3c5; stroke-width: 2.1; }
.bb-wire.sel .case { stroke: #ffb020; stroke-width: 2.1; }
.bb-part.sel > g > rect, .bb-part.sel > g > circle { stroke: #ffb020; stroke-width: .8; }
`;

/** Standalone SVG file of a bench (light background, pin names): Export SVG and the build kit. */
export function diagramFile(state: { parts: Record<string, PartInstance>; wires: Record<string, Wire> }, world: WorldLike) {
  const r = diagramSvg(state, world, { pinNames: true, print: true, images: true });
  const pad = 6;
  const vb = `${f1(r.box.x - pad)} ${f1(r.box.y - pad)} ${f1(r.box.w + pad * 2)} ${f1(r.box.h + pad * 2)}`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="${NS}" viewBox="${vb}" width="${Math.round((r.box.w + pad * 2) * 4)}" height="${Math.round((r.box.h + pad * 2) * 4)}"><style>${DIAGRAM_CSS}</style>`
    + `<rect x="${f1(r.box.x - pad)}" y="${f1(r.box.y - pad)}" width="${f1(r.box.w + pad * 2)}" height="${f1(r.box.h + pad * 2)}" fill="#1e2126"/>${r.body}</svg>`;
}

// ------------------------------------------------------------------ interactive widget
interface Options { host: HTMLElement; store: any; world: any; toast?: (m: string, l?: string) => void; getSelection: () => any; onSelect: (sel: any) => void; sim: () => any }

export function createBreadboard2D({ host, store, world, toast, getSelection, onSelect, sim }: Options) {
  if (!document.getElementById('bb2d-css')) {
    const st = document.createElement('style');
    st.id = 'bb2d-css';
    st.textContent = `${DIAGRAM_CSS}
#breadboard2d { position: absolute; inset: 0; display: flex; flex-direction: column; }
#breadboard2d[hidden] { display: none; }
#breadboard2d .bb-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--line); background: var(--panel); color: var(--text); font-size: 12px; }
#breadboard2d .bb-bar .sp { flex: 1; }
#breadboard2d .bb-bar .bb-info { color: var(--muted); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#breadboard2d .bb-bar button { white-space: nowrap; flex: none; display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 6px; border: 1px solid var(--line-2); background: var(--panel-2); color: var(--text); font: 600 12px var(--font); cursor: pointer; }
#breadboard2d .bb-bar button:hover { border-color: var(--accent); }
#breadboard2d .bb-bar button.on { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
#breadboard2d svg { flex: 1; width: 100%; height: 100%; cursor: grab; user-select: none; display: block; }
#breadboard2d svg.drag { cursor: grabbing; }
#breadboard2d .bb-part { cursor: pointer; }
:root[data-theme="dark"] #breadboard2d { --bb-bg: #20242a; }
:root[data-theme="dark"] #breadboard2d .bb-ref, :root[data-theme="dark"] #breadboard2d .bb-pinname { fill: #d9dee5; }
:root[data-ws="code"] #breadboard2d { --bb-bg: var(--pn-viewport, #232637); }`;
    document.head.append(st);
  }
  const el = document.createElement('div');
  el.id = 'breadboard2d';
  el.hidden = true;
  el.innerHTML = `<div class="bb-bar"><span class="bb-title">${icon('breadboard', 15)}</span><span class="bb-info"></span><span class="sp"></span>
    <button data-a="pins" title="Show pin names on boards and modules">Pin names</button>
    <button data-a="callouts" title="Name the main parts of the selected part (or of every board)">Callouts</button>
    <button data-a="fit" title="Fit the whole circuit">Fit</button>
    <button data-a="svg" title="Download the diagram as SVG">Export SVG</button>
    <button data-a="png" title="Download the diagram as a PNG picture">Export PNG</button></div>
    <svg xmlns="${NS}" class="bb-svg"><g class="cam"></g></svg>`;
  host.append(el);
  const svg = el.querySelector('svg.bb-svg') as SVGSVGElement, cam = el.querySelector('.cam') as SVGGElement, info = el.querySelector('.bb-info')!;
  let view = { k: 4, x: 0, y: 0 };
  // userMoved: the user panned / zoomed, so a resize keeps their view instead of fitting again.
  let userMoved = false;
  let fitted = false, pinNames = false, showCallouts = false, hotNet: string | null = null, drag: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null;
  let box = { x: 0, y: 0, w: 1, h: 1 };
  let raf = 0;

  const apply = () => cam.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
  function glowMap() {
    const m = new Map<string, number>();
    const s = sim();
    if (!s?.running) return m;
    for (const p of Object.values(store.state.parts) as PartInstance[]) {
      const g = s.view?.partGroup?.(p.id);
      const mat = g?.userData?.bodyMat;
      if (mat && typeof mat.emissiveIntensity === 'number' && mat.emissiveIntensity > 0.02) m.set(p.id, Math.min(1, mat.emissiveIntensity / 1.4));
    }
    return m;
  }
  function selectedSet() {
    const s = getSelection();
    if (!s) return new Set<string>();
    if (s.kind === 'multi') return new Set<string>([...s.parts, ...s.wires]);
    return new Set<string>([s.id]);
  }
  function fit() {
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const pad = 24;
    const k = Math.min((r.width - pad * 2) / Math.max(10, box.w), (r.height - pad * 2) / Math.max(10, box.h));
    view = { k, x: r.width / 2 - (box.x + box.w / 2) * k, y: r.height / 2 - (box.y + box.h / 2) * k };
    fitted = true;
  }
  function render() {
    if (el.hidden) return;
    const r = diagramSvg(store.state, world, { selected: selectedSet(), hotNet, glow: glowMap(), pinNames, images: true, callouts: showCallouts });
    cam.innerHTML = r.body;
    box = r.box;
    if (!fitted) fit();
    apply();
    const n = Object.keys(store.state.parts).length, w = Object.keys(store.state.wires).length;
    info.textContent = `Breadboard view · ${n} part${n === 1 ? '' : 's'} · ${w} wire${w === 1 ? '' : 's'}${hotNet ? ' · net highlighted' : ''}`;
  }

  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const k = Math.min(80, Math.max(0.5, view.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    view = { k, x: mx - ((mx - view.x) / view.k) * k, y: my - ((my - view.y) / view.k) * k };
    userMoved = true;
    apply();
  }, { passive: false });
  svg.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }; svg.classList.add('drag'); try { svg.setPointerCapture(e.pointerId); } catch { /* synthetic */ } });
  svg.addEventListener('pointermove', (e) => {
    if (drag) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 3) { drag.moved = true; userMoved = true; }
      view.x = drag.vx + e.clientX - drag.x; view.y = drag.vy + e.clientY - drag.y; apply();
      return;
    }
    const n = (e.target as Element).closest?.('[data-node]')?.getAttribute('data-node') || null;
    if (n !== hotNet) { hotNet = n; render(); }
  });
  svg.addEventListener('pointerleave', () => { if (hotNet) { hotNet = null; render(); } });
  svg.addEventListener('pointerup', (e) => {
    svg.classList.remove('drag');
    const moved = drag?.moved;
    drag = null;
    if (moved) return;
    const t = document.elementFromPoint(e.clientX, e.clientY);
    const w = t?.closest?.('[data-wire]')?.getAttribute('data-wire');
    const p = t?.closest?.('[data-part]')?.getAttribute('data-part');
    onSelect(w ? { kind: 'wire', id: w } : p ? { kind: 'part', id: p } : null);
  });
  const svgText = () => diagramFile(store.state, world);
  const download = (name: string, url: string) => { const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1500); };
  el.querySelector('.bb-bar')!.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest('button')?.dataset.a;
    if (a === 'fit') { fitted = false; userMoved = false; render(); }
    else if (a === 'callouts') { showCallouts = !showCallouts; (e.target as HTMLElement).closest('button')!.classList.toggle('on', showCallouts); if (!userMoved) fitted = false; render(); }
    else if (a === 'pins') { pinNames = !pinNames; (e.target as HTMLElement).closest('button')!.classList.toggle('on', pinNames); render(); }
    else if (a === 'svg') { download(`${store.state.name || 'breadboard'}-breadboard.svg`, URL.createObjectURL(new Blob([svgText()], { type: 'image/svg+xml' }))); toast?.('Breadboard diagram saved as SVG.'); }
    else if (a === 'png') {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        c.getContext('2d')!.drawImage(img, 0, 0);
        c.toBlob((b) => { if (b) { download(`${store.state.name || 'breadboard'}-breadboard.png`, URL.createObjectURL(b)); toast?.('Breadboard diagram saved as PNG.'); } });
      };
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText())}`;
    }
  });
  // Pictures of the parts arrive a moment after the view opens: redraw (and refit) when they are ready.
  onTopViews(() => { if (el.hidden) return; if (!userMoved) fitted = false; render(); });
  new ResizeObserver(() => { if (el.hidden) return; if (!userMoved) fitted = false; render(); }).observe(svg);

  return {
    svgText,
    get open() { return !el.hidden; },
    show() { el.hidden = false; fitted = false; userMoved = false; requestAnimationFrame(() => render()); },
    hide() { el.hidden = true; },
    refresh() { if (el.hidden || raf) return; raf = requestAnimationFrame(() => { raf = 0; render(); }); },
    /** While running: LED glow follows the simulation (4× a second). */
    live() { if (!el.hidden) render(); },
  };
}
