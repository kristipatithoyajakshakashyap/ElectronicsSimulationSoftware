// Printed circuit board made from the circuit: every part on the board becomes its footprint (plated through-hole
// pads at the part's real pin positions), parts that live off the board (batteries, motors, servos, robot frames,
// big displays) get a connector at the board edge, and every net is routed on two copper layers (top / bottom)
// with vias by a grid autorouter. The board outline, mounting holes and silkscreen follow. Pure (no DOM).
import { partDef, partPins } from '../parts/registry.ts';
import { nodeKey } from '../circuit/netlist.ts';
import { footprint } from '../render/footprints.js';
import { designators } from '../render/labels.js';
import { displayName } from '../core/world.ts';
import { formatResistance } from '../parts/resistor-code.js';
import type { PartInstance, Project } from '../types.ts';

export interface Pad { x: number; y: number; r: number; drill: number; square: boolean; net: number | null; node: string; label: string }
export interface Comp { id: string; ref: string; name: string; value?: string; kind: 'part' | 'module' | 'connector'; outline: [number, number][]; circle?: { x: number; y: number; r: number }; pads: Pad[]; label: { x: number; y: number }; part: string }
export interface Track { net: number; layer: 0 | 1; pts: [number, number][]; w: number }
export interface Via { x: number; y: number; net: number }
export interface Board {
  x: number; y: number; w: number; h: number;
  comps: Comp[]; tracks: Track[]; vias: Via[];
  unrouted: { net: number; a: [number, number]; b: [number, number] }[];
  holes: { x: number; y: number; r: number }[];
  nets: Map<number, string>;
  /** The ground net (copper pour on the bottom layer). */
  gnd: number | null;
  title: string;
}
interface WorldLike { pinWorld(p: string, pin: string): { x: number; z: number }; netOf(key: string): { id?: number; name?: string; nodes: string[] } | undefined; netlist: { netOf: Map<string, number>; nets: { id: number; name: string }[] }; poses: Map<string, { x: number; z: number; rot: number }> }

const OFFBOARD_CATS = new Set(['Motors', 'Frames', 'Power']);
const isOff = (p: PartInstance) => {
  const def = partDef(p.type) as any;
  if (def.mcu) return false;
  // Sensors that must face the world (the floor, the way ahead) sit on the robot, cabled to the board.
  if (/^line-|^hc-sr|^ir-obstacle|^ai-vision|^ky-033|^pir|^ldr-module|^vl53|^esp32-cam/.test(p.type)) return true;
  if (OFFBOARD_CATS.has(def.category) || def.decks || /^battery|^servo|^motor|^stepper|^chassis|^frame|^esc|^bldc|^pump|^speaker|^solenoid|^fan/.test(p.type)) return true;
  try { const f = footprint(p.type, p.props); return Math.max(f.x1 - f.x0, f.z1 - f.z0) > 90; } catch { return false; }
};
const skip = (p: PartInstance) => {
  const def = partDef(p.type) as any;
  return !def || /^breadboard/.test(p.type) || def.category === 'Instruments' || def.robot || !partPins(p.type).list.length;
};
const rot = (r: number, x: number, z: number): [number, number] => { const k = ((r % 4) + 4) % 4; return k === 0 ? [x, z] : k === 1 ? [z, -x] : k === 2 ? [-x, -z] : [-z, x]; };

type Box = { x0: number; y0: number; x1: number; y1: number };
const boxOf = (c: Comp, m = 0): Box => {
  const xs = [...c.outline.map((p) => p[0]), ...c.pads.map((p) => p.x - p.r), ...c.pads.map((p) => p.x + p.r)];
  const ys = [...c.outline.map((p) => p[1]), ...c.pads.map((p) => p.y - p.r), ...c.pads.map((p) => p.y + p.r)];
  return { x0: Math.min(...xs) - m, y0: Math.min(...ys) - m, x1: Math.max(...xs) + m, y1: Math.max(...ys) + m };
};
const overlap = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const moveComp = (c: Comp, dx: number, dy: number) => {
  c.outline = c.outline.map(([x, y]) => [x + dx, y + dy]);
  for (const p of c.pads) { p.x += dx; p.y += dy; }
  if (c.circle) { c.circle.x += dx; c.circle.y += dy; }
  c.label = { x: c.label.x + dx, y: c.label.y + dy };
};
/**
 * Compact placement, as a designer would lay out the board: boards (modules) stay where they are and the parts
 * are packed close to the pins they connect to, first inside a board's outline (the PCB is a shield / carrier on
 * top of it, only its header rows are in the way), on a 1.27 mm grid with 1 mm between bodies.
 */
function compact(comps: Comp[]) {
  const modules = comps.filter((c) => c.kind === 'module');
  const parts = comps.filter((c) => c.kind === 'part');
  if (!parts.length) return;
  const obstacles: Box[] = [];
  // A board's pins and the silkscreen pin names beside them (about 4 mm) are kept clear.
  for (const m of modules) for (const p of m.pads) obstacles.push({ x0: p.x - p.r - 3.8, y0: p.y - p.r - 3.8, x1: p.x + p.r + 3.8, y1: p.y + p.r + 3.8 });
  const inside = modules.map((m) => boxOf(m, -3));
  const placed = new Set<Comp>(modules);
  const netsOf = (c: Comp) => new Set(c.pads.map((p) => p.net).filter((n) => n !== null));
  const links = (c: Comp) => { const n = netsOf(c); return comps.filter((o) => o !== c && o.pads.some((p) => p.net !== null && n.has(p.net))); };
  // Most connected to the boards first; then the parts that hang off those.
  const order = [...parts].sort((a, b) => links(b).filter((o) => o.kind === 'module').length - links(a).filter((o) => o.kind === 'module').length || links(b).length - links(a).length);
  const all = modules.length ? modules.map((m) => boxOf(m)) : [];
  const centre = all.length ? { x: (Math.min(...all.map((b) => b.x0)) + Math.max(...all.map((b) => b.x1))) / 2, y: (Math.min(...all.map((b) => b.y0)) + Math.max(...all.map((b) => b.y1))) / 2 } : { x: 0, y: 0 };
  for (const c of order) {
    const n = netsOf(c);
    const near = [...placed].flatMap((o) => o.pads.filter((p) => p.net !== null && n.has(p.net)));
    const tx = near.length ? near.reduce((s, p) => s + p.x, 0) / near.length : centre.x;
    const ty = near.length ? near.reduce((s, p) => s + p.y, 0) / near.length : centre.y;
    const b0 = boxOf(c, 1), cx = (b0.x0 + b0.x1) / 2, cy = (b0.y0 + b0.y1) / 2;
    const fits = (dx: number, dy: number, needInside: boolean) => {
      const b = { x0: b0.x0 + dx, y0: b0.y0 + dy, x1: b0.x1 + dx, y1: b0.y1 + dy };
      if (obstacles.some((o) => overlap(o, b))) return false;
      if (needInside && !inside.some((r) => b.x0 >= r.x0 && b.x1 <= r.x1 && b.y0 >= r.y0 && b.y1 <= r.y1)) return false;
      return true;
    };
    const G2 = 1.27;
    let best: [number, number] | null = null;
    for (const needInside of modules.length ? [true, false] : [false]) {
      let bestD = Infinity;
      for (let ring = 0; ring <= 80 && !best; ring++) {
        for (let i = -ring; i <= ring; i++) for (const [a, bb] of [[i, -ring], [i, ring], [-ring, i], [ring, i]]) {
          const px = Math.round(tx / G2 + a) * G2, py = Math.round(ty / G2 + bb) * G2;
          const dx = px - cx, dy = py - cy;
          if (!fits(dx, dy, needInside)) continue;
          const d = Math.hypot(px - tx, py - ty);
          if (d < bestD) { bestD = d; best = [dx, dy]; }
        }
      }
      if (best) break;
    }
    if (best) moveComp(c, best[0], best[1]);
    obstacles.push(boxOf(c, 1));
    placed.add(c);
  }
}

/** Place the footprints and connectors (no routing yet). */
export function placeBoard(state: Project, world: WorldLike): Board {
  const des = designators(state.parts);
  // Reference designators as on a real board: the part's own (R1, LED → D1 …) or one by its kind.
  const usedRefs = new Set<string>([...des.values()]);
  const counters = new Map<string, number>();
  const refOf = (p: PartInstance) => {
    const d = des.get(p.id);
    if (d && /^[A-Z]+\d+$/.test(d)) return d.replace(/^LED/, 'D');
    const def = partDef(p.type) as any;
    const pre = def.mcu ? 'A' : /button|switch/.test(p.type) ? 'SW' : /pot/.test(p.type) ? 'RV' : /buzzer|speaker/.test(p.type) ? 'BZ' : /^led/.test(p.type) ? 'D' : 'U';
    let n = counters.get(pre) || 1, r = `${pre}${n}`;
    while (usedRefs.has(r)) r = `${pre}${++n}`;
    counters.set(pre, n + 1); usedRefs.add(r);
    return r;
  };
  const parts = Object.values(state.parts).filter((p) => !skip(p));
  const comps: Comp[] = [];
  const netOfKey = (k: string) => world.netlist.netOf.get(k) ?? null;
  // 1. Parts on the board: pads at their real pin positions, outline = their body.
  for (const p of parts.filter((q) => !isOff(q))) {
    const def = partDef(p.type) as any, pose = world.poses.get(p.id) || { x: p.x, z: p.z, rot: p.rot };
    const pins = partPins(p.type).list.filter((q) => q.kind !== 'socket' || def.mcu);
    if (!pins.length) continue;
    let f = { x0: -3, x1: 3, z0: -3, z1: 3 };
    try { f = footprint(p.type, p.props); } catch {
      // No 3D model available (tests): the body around its pins.
      const xs = pins.map((q) => q.x), zs = pins.map((q) => q.z);
      f = { x0: Math.min(...xs) - 2.5, x1: Math.max(...xs) + 2.5, z0: Math.min(...zs) - 2.5, z1: Math.max(...zs) + 2.5 };
    }
    const corners = [[f.x0, f.z0], [f.x1, f.z0], [f.x1, f.z1], [f.x0, f.z1]].map(([x, z]) => { const [dx, dz] = rot(pose.rot, x, z); return [pose.x + dx, pose.z + dz] as [number, number]; });
    const module = !!def.mcu || pins.length > 8;
    const pads: Pad[] = pins.map((pin, i) => {
      let w = { x: pose.x, z: pose.z };
      try { w = world.pinWorld(p.id, pin.id); } catch { /* keep */ }
      const key = nodeKey(p.id, pin.id);
      return { x: w.x, y: w.z, r: module ? 0.85 : 0.9, drill: module ? 1.0 : 0.85, square: i === 0, net: netOfKey(key), node: key, label: (pin.label || pin.id).split(' (')[0] };
    });
    const led = p.type === 'led';
    // The value printed on the silkscreen: what you need to know to fit the right part.
    const value = p.type === 'resistor' ? formatResistance(p.props.ohms as number).replace(/\s/g, '') : p.type === 'led' ? `${p.props.color} LED` : /pot/.test(p.type) ? (def.summary?.(p.props) || '').split(',')[0] : (def.name || '').split(' (')[0].replace(/^(Push button)$/, 'BUTTON').slice(0, 22);
    const c: Comp = { id: p.id, ref: refOf(p), name: displayName(p), value, kind: module ? 'module' : 'part', outline: corners, pads, part: p.id, label: { x: Math.min(...corners.map((q) => q[0])), y: Math.min(...corners.map((q) => q[1])) - 1.2 } };
    if (led) c.circle = { x: pose.x, y: pose.z, r: 2.6 };
    comps.push(c);
  }
  compact(comps);
  // Board area from the parts on it.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x: number, y: number) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
  for (const c of comps) { for (const [x, y] of c.outline) grow(x, y); for (const q of c.pads) grow(q.x, q.y); }
  if (!isFinite(x0)) { x0 = -30; y0 = -20; x1 = 30; y1 = 20; }
  // Connectors sit in a band outside the parts (their pads never crowd a part's own pins).
  const hasOff = parts.some((q) => isOff(q));
  const mods = comps.filter((c) => c.kind === 'module');
  const shield = mods.length === 1 && !hasOff && comps.every((c) => { const bb = boxOf(c), mb = boxOf(mods[0]); return bb.x0 >= mb.x0 - 0.01 && bb.x1 <= mb.x1 + 0.01 && bb.y0 >= mb.y0 - 0.01 && bb.y1 <= mb.y1 + 0.01; });
  if (shield) {
    // Everything fits on the board: the PCB is a shield / HAT the size of the board it plugs onto.
    const mb = boxOf(mods[0]); x0 = mb.x0; y0 = mb.y0; x1 = mb.x1; y1 = mb.y1;
    // Copper keeps at least 2.5 mm from the board edge.
    for (const c of comps) for (const q of c.pads) { x0 = Math.min(x0, q.x - q.r - 2.5); x1 = Math.max(x1, q.x + q.r + 2.5); y0 = Math.min(y0, q.y - q.r - 2.5); y1 = Math.max(y1, q.y + q.r + 2.5); }
  } else { const band = hasOff ? 12 : 8; x0 -= band; y0 -= band; x1 += band; y1 += band; }
  // 2. Off-board parts: a connector on the board edge nearest to where the part is (only the pins that are wired).
  const used: { side: string; a: number; b: number }[] = [];
  let jn = 1;
  // Only nets that reach a part on the board come onto it (a motor wired straight to its ESC, or a battery to the
  // frame's power pads, stays off the board as on the real robot).
  const onBoard = new Set<number>();
  for (const c of comps) for (const q of c.pads) if (q.net !== null) onBoard.add(q.net);
  for (const p of parts.filter((q) => isOff(q))) {
    const pins = partPins(p.type).list.filter((pin) => { const n = netOfKey(nodeKey(p.id, pin.id)); return n !== null && onBoard.has(n); });
    if (!pins.length) continue;
    const pose = world.poses.get(p.id) || { x: p.x, z: p.z, rot: 0 };
    const power = /^battery|^motor|^chassis|^bldc|^esc|^pump|^fan|^solenoid/.test(p.type) || partDef(p.type).category === 'Power';
    const pitch = power ? 5.08 : 2.54;
    const len = (pins.length - 1) * pitch;
    // Clear of the corner mounting holes (7 mm keep-out around each).
    const cx = Math.max(x0 + 11 + len / 2, Math.min(x1 - 11 - len / 2, pose.x)), cy = Math.max(y0 + 11 + len / 2, Math.min(y1 - 11 - len / 2, pose.z));
    // The edge facing where the part is (seen from the board's centre, relative to the board's size).
    const bcx = (x0 + x1) / 2, bcy = (y0 + y1) / 2, dxn = (pose.x - bcx) / (x1 - x0), dyn = (pose.z - bcy) / (y1 - y0);
    const side = (Math.abs(dxn) >= Math.abs(dyn) ? (dxn >= 0 ? 'right' : 'left') : dyn >= 0 ? 'bottom' : 'top') as 'left' | 'right' | 'top' | 'bottom';
    const horiz = side === 'top' || side === 'bottom';
    let along = horiz ? cx : cy;
    // Slide along the edge until it does not overlap another connector there.
    for (let k = 0; k < 40; k++) {
      const a = along - len / 2 - 3, b = along + len / 2 + 3;
      const hit = used.find((u) => u.side === side && a < u.b && b > u.a);
      if (!hit) break;
      along = hit.b + len / 2 + 3.5;
    }
    used.push({ side, a: along - len / 2 - 3, b: along + len / 2 + 3 });
    const inset = power ? 5.5 : 4.5;
    const at = (i: number): [number, number] => {
      const s = along - len / 2 + i * pitch;
      return horiz ? [s, side === 'top' ? y0 + inset : y1 - inset] : [side === 'left' ? x0 + inset : x1 - inset, s];
    };
    const pads: Pad[] = pins.map((pin, i) => { const [x, y] = at(i); const key = nodeKey(p.id, pin.id); return { x, y, r: power ? 1.3 : 0.85, drill: power ? 1.3 : 1.0, square: i === 0, net: netOfKey(key), node: key, label: (pin.label || pin.id).split(' (')[0] }; });
    const hw = (len / 2) + (power ? 3.4 : 1.6), hd = power ? 3.8 : 1.6;
    const [ax, ay] = at(0), [bx, by] = at(pins.length - 1);
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    const outline: [number, number][] = horiz ? [[mx - hw, my - hd], [mx + hw, my - hd], [mx + hw, my + hd], [mx - hw, my + hd]] : [[mx - hd, my - hw], [mx + hd, my - hw], [mx + hd, my + hw], [mx - hd, my + hw]];
    const ref = `J${jn++}`;
    comps.push({ id: `J:${p.id}`, ref, name: displayName(p), kind: 'connector', outline, pads, part: p.id, label: horiz ? { x: mx - hw, y: side === 'top' ? my + hd + 2.2 : my - hd - 1 } : { x: side === 'left' ? mx + hd + 1 : mx - hd - 1, y: my - hw - 1 } });
  }
  // Every pad (connectors slid along an edge too) keeps 3 mm of board around it.
  for (const c of comps) for (const q of c.pads) { grow(q.x - q.r - 3, q.y - q.r - 3); grow(q.x + q.r + 3, q.y + q.r + 3); }
  const nets = new Map<number, string>();
  for (const n of world.netlist.nets) nets.set(n.id, n.name);
  let gnd: number | null = null;
  for (const c of comps) for (const q of c.pads) if (q.net !== null && /^(GND|−|-|BM|BAT-|GND_\d)$/i.test(nets.get(q.net) || '') && gnd === null) gnd = q.net;
  if (gnd === null) for (const c of comps) for (const q of c.pads) if (q.net !== null && /gnd/i.test(q.label)) { gnd = q.net; break; }
  // Mounting holes in the corners, where no pad is near (3.2 mm holes for M3 screws).
  const allPads = comps.flatMap((c) => c.pads);
  const holes = [[x0 + 3.5, y0 + 3.5], [x1 - 3.5, y0 + 3.5], [x0 + 3.5, y1 - 3.5], [x1 - 3.5, y1 - 3.5]]
    .filter(([hx, hy]) => allPads.every((p) => Math.hypot(p.x - hx, p.y - hy) > 3.4 + p.r + 0.6))
    .map(([x, y]) => ({ x, y, r: 1.6 }));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, comps, tracks: [], vias: [], unrouted: [], holes, nets, gnd, title: state.name || 'OpenBench board' };
}

// ---------------------------------------------------------------- autorouter: 2-layer grid A* with vias
export const G = 0.635;     // grid (0.025″): 2.54 mm pin pitch = 4 cells
export const CLEAR = 0.2;          // copper-to-copper clearance (fab houses: 0.127 mm minimum)
export const VIA = { r: 0.45, drill: 0.3, cost: 12 };
export const widthOf = (name: string) => (/^(GND|VIN|VCC|5V|12V|VM|V\+|BAT|BP|BM|\+|−|-|SERVO_V|VBUS|VSYS)/i.test(name) ? 0.8 : 0.4);

class Heap {
  k: number[] = []; v: number[] = [];
  push(key: number, val: number) {
    const k = this.k, v = this.v;
    let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0];
    const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= k.length) break;
        if (c + 1 < k.length && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
  get size() { return this.k.length; }
}

/** Route every net (generator: yields after each net so the UI can show progress). */
/**
 * groups: pads already joined (by copper of an edited board, or inside a component); with keep, the board's
 * existing tracks and vias stay and only the missing connections are routed (the editor's Autoroute).
 */
export function* routeBoard(b: Board, first: Set<number> = new Set(), opts: { keep?: boolean; groups?: Map<Pad, number>; width?: (net: string) => number } = {}): Generator<{ done: number; total: number }, Board, void> {
  const widthOf2 = opts.width || widthOf;
  const W = Math.ceil(b.w / G) + 1, H = Math.ceil(b.h / G) + 1, N = W * H;
  const occ = new Int32Array(2 * N);          // 0 free, net + 1 owned, −1 keep-out
  const cx = (x: number) => Math.round((x - b.x) / G), cy = (y: number) => Math.round((y - b.y) / G);
  const disk = (layer: number, x: number, y: number, r: number, val: number) => {
    const i0 = cx(x), j0 = cy(y), n = Math.ceil(r / G);
    for (let j = j0 - n; j <= j0 + n; j++) for (let i = i0 - n; i <= i0 + n; i++) {
      if (i < 0 || j < 0 || i >= W || j >= H) continue;
      const dx = b.x + i * G - x, dy = b.y + j * G - y;
      if (dx * dx + dy * dy > r * r) continue;
      const c = layer * N + j * W + i;
      if (occ[c] === 0 || val === -1) occ[c] = val;
    }
  };
  // Edge keep-out and mounting holes.
  for (let i = 0; i < W; i++) for (const j of [0, 1, H - 2, H - 1]) for (const L of [0, 1]) occ[L * N + j * W + i] = -1;
  for (let j = 0; j < H; j++) for (const i of [0, 1, W - 2, W - 1]) for (const L of [0, 1]) occ[L * N + j * W + i] = -1;
  for (const h of b.holes) for (const L of [0, 1]) disk(L, h.x, h.y, 3.4, -1);
  const pads = b.comps.flatMap((c) => c.pads);
  // Pads: owned by their net on both layers (through-hole), with clearance for the tracks around them.
  // (0.175 = half a signal track: a 0.35 mm track fits between two header pins 2.54 mm apart)
  for (const p of pads) for (const L of [0, 1]) disk(L, p.x, p.y, p.r + CLEAR + 0.175, p.net === null ? -1 : p.net + 1);
  // Nets with two or more pads; short nets first (they have the fewest detours), power last (wide tracks).
  // Pins of one component on the same net are already joined inside it (a board's GND pins, SDA = A4): only
  // connections between different components are routed.
  const compOf = new Map<Pad, number>();
  if (opts.groups) for (const [p, g] of opts.groups) compOf.set(p, g);
  else b.comps.forEach((c, i) => c.pads.forEach((p) => compOf.set(p, i)));
  // Existing copper (edited board): owned by its net, clearance around it.
  if (opts.keep) {
    for (const t of b.tracks) for (let s2 = 1; s2 < t.pts.length; s2++) {
      const [ax, ay] = t.pts[s2 - 1], [bx2, by2] = t.pts[s2];
      const n = Math.max(1, Math.ceil(Math.hypot(bx2 - ax, by2 - ay) / (G / 2)));
      for (let q = 0; q <= n; q++) disk(t.layer, ax + ((bx2 - ax) * q) / n, ay + ((by2 - ay) * q) / n, t.w / 2 + CLEAR + 0.175, t.net + 1);
    }
    for (const v of b.vias) for (const L of [0, 1]) disk(L, v.x, v.y, VIA.r + CLEAR + 0.175, v.net + 1);
  } else { b.tracks = []; b.vias = []; }
  b.unrouted = [];
  const byNet = new Map<number, Pad[]>();
  for (const p of pads) if (p.net !== null) { if (!byNet.has(p.net)) byNet.set(p.net, []); byNet.get(p.net)!.push(p); }
  for (const [k, l] of [...byNet]) if (new Set(l.map((p) => compOf.get(p))).size < 2) byNet.delete(k);
  const span = (l: Pad[]) => Math.max(...l.map((p) => p.x)) - Math.min(...l.map((p) => p.x)) + Math.max(...l.map((p) => p.y)) - Math.min(...l.map((p) => p.y));
  // Nets that failed in an earlier attempt go first (rip-up and retry).
  const list = [...byNet].filter(([, l]) => l.length > 1).sort((a, c) => (+first.has(c[0]) - +first.has(a[0])) || (widthOf2(b.nets.get(a[0]) || '') - widthOf2(b.nets.get(c[0]) || '')) || span(a[1]) - span(c[1]));
  // Float64: scores rounded to 32 bits look "better" than the same path again and the search never ends.
  const gScore = new Float64Array(2 * N), came = new Int32Array(2 * N);
  const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  let done = 0;
  for (const [net, l] of list) {
    const name = b.nets.get(net) || '';
    const w = widthOf2(name);
    const mark = net + 1;
    // Minimum spanning tree over the pads (Prim), each edge routed on its own.
    // Spanning tree over the components on the net: each step joins the nearest pad of a new component.
    const inTree = l.filter((p) => compOf.get(p) === compOf.get(l[0])), rest = l.filter((p) => compOf.get(p) !== compOf.get(l[0]));
    const edges: [Pad, Pad][] = [];
    while (rest.length) {
      let best = Infinity, bi = 0, bj = 0;
      // ICSP pins of a board are its programming header: connect to the regular header pin of the same net.
      const cost = (p: Pad) => (/^ICSP/i.test(p.label) || /^ICSP/i.test(p.node.split(':')[1] || '') ? 40 : 0);
      for (let i = 0; i < inTree.length; i++) for (let j = 0; j < rest.length; j++) { const d = Math.abs(inTree[i].x - rest[j].x) + Math.abs(inTree[i].y - rest[j].y) + cost(inTree[i]) + cost(rest[j]); if (d < best) { best = d; bi = i; bj = j; } }
      edges.push([inTree[bi], rest[bj]]);
      const ci = compOf.get(rest[bj]);
      for (let k = rest.length - 1; k >= 0; k--) if (compOf.get(rest[k]) === ci) inTree.push(rest.splice(k, 1)[0]);
    }
    // Pads already joined by copper (the first component's, then each one an edge reaches).
    const joined = new Set<Pad>(l.filter((p) => compOf.get(p) === compOf.get(l[0])));
    for (const [pa0, pb] of edges) {
      const ti = cx(pb.x), tj = cy(pb.y);
      const ok = (c: number) => occ[c] === 0 || occ[c] === mark;
      // A wide track (and any via) also needs the cells around its centre: its copper reaches further.
      const roomy = (c: number) => {
        if (!ok(c)) return false;
        const L = c >= N ? N : 0, idx = c - L, j = (idx / W) | 0, i = idx - j * W;
        return (i <= 0 || ok(c - 1)) && (i >= W - 1 || ok(c + 1)) && (j <= 0 || ok(c - W)) && (j >= H - 1 || ok(c + W));
      };
      const free = w > 0.5 ? roomy : ok;
      const hx = (i: number, j: number) => { const dx = Math.abs(i - ti), dy = Math.abs(j - tj); return (dx + dy - 0.59 * Math.min(dx, dy)); };
      const search = (from: Pad) => {
        const si = cx(from.x), sj = cy(from.y);
        gScore.fill(Infinity); came.fill(-1);
        const heap = new Heap();
        for (const L of [0, 1]) { const s = L * N + sj * W + si; gScore[s] = 0; heap.push(hx(si, sj), s); }
        let steps = 0;
        while (heap.size && steps++ < 2500000) {
          const cur = heap.pop();
          const L = cur >= N ? 1 : 0, idx = cur - L * N, j = (idx / W) | 0, i = idx - j * W;
          if (i === ti && j === tj) return cur;
          const g0 = gScore[cur];
          for (let d = 0; d < 8; d++) {
            const ni = i + D8[d][0], nj = j + D8[d][1];
            if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
            const n = L * N + nj * W + ni;
            if (!free(n)) continue;
            if (d >= 4 && (!free(L * N + j * W + ni) || !free(L * N + nj * W + i))) continue;   // no corner cutting
            // Top layer prefers horizontal runs, bottom vertical (the classic two-layer pattern); diagonals cost more.
            const cost = d >= 4 ? 1.55 : (d < 2) === (L === 0) ? 1 : 1.7;
            const ng = g0 + cost;
            if (ng < gScore[n]) { gScore[n] = ng; came[n] = cur; heap.push(ng + hx(ni, nj), n); }
          }
          const o = (1 - L) * N + idx;
          if (roomy(o) && roomy(cur)) {
            const ng = g0 + VIA.cost;
            if (ng < gScore[o]) { gScore[o] = ng; came[o] = cur; heap.push(ng + hx(i, j), o); }
          }
        }
        return -1;
      };
      // From the nearest joined pad; when that one is walled in, from another pad of the net already joined.
      const tries = [pa0, ...[...joined].filter((p) => p !== pa0).sort((p, q) => Math.hypot(p.x - pb.x, p.y - pb.y) - Math.hypot(q.x - pb.x, q.y - pb.y)).slice(0, 6)];
      let found = -1, pa = pa0;
      for (const t of tries) { found = search(t); if (found >= 0) { pa = t; break; } }
      if (found < 0) { b.unrouted.push({ net, a: [pa0.x, pa0.y], b: [pb.x, pb.y] }); continue; }
      for (const p of l) if (compOf.get(p) === compOf.get(pb)) joined.add(p);
      // Walk back: runs of cells per layer, vias where the layer changes.
      const path: number[] = [];
      for (let c = found; c >= 0; c = came[c]) path.push(c);
      path.reverse();
      const runs: { L: number; cells: number[] }[] = [];
      for (const c of path) {
        const L = c >= N ? 1 : 0, idx = c % N;
        if (!runs.length || runs[runs.length - 1].L !== L) runs.push({ L, cells: [] });
        runs[runs.length - 1].cells.push(idx);
      }
      const ij = (idx: number) => { const j = (idx / W) | 0; return [idx - j * W, j]; };
      const pt = (idx: number): [number, number] => { const [i, j] = ij(idx); return [b.x + i * G, b.y + j * G]; };
      // Is the straight line between two cells clear of other copper on this layer (track width + clearance)?
      const reach = w / 2 + CLEAR + 0.175;
      const clearLine = (L: number, a: number, c: number) => {
        const [ai, aj] = ij(a), [ci, cj] = ij(c);
        const steps = Math.max(Math.abs(ci - ai), Math.abs(cj - aj)) * 2;
        const rr = Math.ceil(reach / G);
        for (let s = 0; s <= steps; s++) {
          const fi = ai + ((ci - ai) * s) / steps, fj = aj + ((cj - aj) * s) / steps;
          for (let dj = -rr; dj <= rr; dj++) for (let di = -rr; di <= rr; di++) {
            const ni = Math.round(fi) + di, nj = Math.round(fj) + dj;
            if (ni < 0 || nj < 0 || ni >= W || nj >= H) return false;
            if (((ni - fi) ** 2 + (nj - fj) ** 2) * G * G > reach * reach) continue;
            const v = occ[L * N + nj * W + ni];
            if (v !== 0 && v !== mark) return false;
          }
        }
        return true;
      };
      // String-pull: keep only the corners needed, every segment at 0°, 45° or 90° (as a designer draws).
      const pull = (L: number, cells: number[]) => {
        const out = [cells[0]];
        let i = 0;
        while (i < cells.length - 1) {
          let j = cells.length - 1;
          for (; j > i + 1; j--) {
            const [ai, aj] = ij(cells[i]), [ci, cj] = ij(cells[j]);
            const dx = Math.abs(ci - ai), dy = Math.abs(cj - aj);
            if ((dx === 0 || dy === 0 || dx === dy) && clearLine(L, cells[i], cells[j])) break;
          }
          out.push(cells[j]);
          i = j;
        }
        return out;
      };
      runs.forEach((r, k) => {
        const cells = pull(r.L, r.cells);
        const pts = cells.map(pt);
        if (k === 0) pts[0] = [pa.x, pa.y];
        if (k === runs.length - 1) pts[pts.length - 1] = [pb.x, pb.y];
        // Mark the copper of the final segments.
        for (let s = 1; s < pts.length; s++) {
          const [ax, ay] = pts[s - 1], [cx2, cy2] = pts[s];
          const n = Math.max(1, Math.ceil(Math.hypot(cx2 - ax, cy2 - ay) / (G / 2)));
          for (let q = 0; q <= n; q++) disk(r.L, ax + ((cx2 - ax) * q) / n, ay + ((cy2 - ay) * q) / n, reach, mark);
        }
        if (pts.length > 1) b.tracks.push({ net, layer: r.L as 0 | 1, pts: simplify(pts), w });
        if (k < runs.length - 1) {
          const p = pt(r.cells[r.cells.length - 1]);
          b.vias.push({ x: p[0], y: p[1], net });
          for (const LL of [0, 1]) disk(LL, p[0], p[1], VIA.r + CLEAR + w / 2, mark);
        }
      });
    }
    done++;
    yield { done, total: list.length };
  }
  return b;
}

/** Drop the points in the middle of straight runs (directions compared with a tolerance: pads sit off the grid). */
function simplify(p: [number, number][]) {
  const out: [number, number][] = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const a = out[out.length - 1], m = p[i], c = p[i + 1];
    const ux = m[0] - a[0], uy = m[1] - a[1], vx = c[0] - m[0], vy = c[1] - m[1];
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    if (lu < 1e-6) continue;
    const cross = (ux * vy - uy * vx) / (lu * lv || 1), dot = ux * vx + uy * vy;
    if (Math.abs(cross) > 0.02 || dot < 0) out.push(m);
  }
  out.push(p[p.length - 1]);
  return out;
}

/** Placement + routing; when connections fail, route again with those nets first (up to 6 tries, keep the best). */
export function makeBoard(state: Project, world: WorldLike): Board {
  let best: Board | null = null;
  const first = new Set<number>();
  for (let attempt = 0; attempt < 6; attempt++) {
    const b = placeBoard(state, world);
    const g = routeBoard(b, first);
    let r = g.next();
    while (!r.done) r = g.next();
    if (!best || r.value.unrouted.length < best.unrouted.length) best = r.value;
    if (!best.unrouted.length) break;
    for (const u of r.value.unrouted) first.add(u.net);
  }
  return best!;
}

// ---------------------------------------------------------------- design-rule check
export interface DrcError { kind: 'clearance' | 'unrouted'; at: [number, number]; text: string }
const segDist = (p: [number, number], a: [number, number], b: [number, number]) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
const segSeg = (a: [number, number], b: [number, number], c: [number, number], d: [number, number]) => {
  const o = (p: [number, number], q: [number, number], r: [number, number]) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  if (o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b)) return 0;
  return Math.min(segDist(a, c, d), segDist(b, c, d), segDist(c, a, b), segDist(d, a, b));
};
/** Copper of different nets closer than the clearance (0.1 mm allowance for the routing grid), unrouted nets. */
export function drc(b: Board): DrcError[] {
  const errs: DrcError[] = [];
  const min = CLEAR - 0.1;
  const segs = b.tracks.flatMap((t) => t.pts.slice(1).map((p, i) => ({ net: t.net, layer: t.layer, w: t.w, a: t.pts[i], b: p })));
  const dots = [...b.comps.flatMap((c) => c.pads.map((p) => ({ net: p.net, x: p.x, y: p.y, r: p.r }))), ...b.vias.map((v) => ({ net: v.net as number | null, x: v.x, y: v.y, r: 0.45 }))];
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const s = segs[i], t = segs[j];
    if (s.net === t.net || s.layer !== t.layer) continue;
    if (segSeg(s.a, s.b, t.a, t.b) < (s.w + t.w) / 2 + min) errs.push({ kind: 'clearance', at: s.a, text: `${b.nets.get(s.net)} and ${b.nets.get(t.net)} tracks too close` });
  }
  for (const s of segs) for (const d of dots) {
    if (d.net === s.net) continue;
    if (segDist([d.x, d.y], s.a, s.b) < d.r + s.w / 2 + min) errs.push({ kind: 'clearance', at: [d.x, d.y], text: `${b.nets.get(s.net)} track too close to a ${d.net === null ? 'pad' : b.nets.get(d.net)} pad / via` });
  }
  for (const u of b.unrouted) errs.push({ kind: 'unrouted', at: u.a, text: `${b.nets.get(u.net)} not routed` });
  return errs;
}
