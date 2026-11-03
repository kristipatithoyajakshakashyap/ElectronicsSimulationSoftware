// The PCB editor's engine (pure): saving a design, copper connectivity, design-rule check, netlist compare,
// test tools (continuity probe, IPC-2221 current capacity, test points) and manufacturing outputs (BOM,
// pick & place, IPC-D-356 netlist). The editor UI is PcbEditor.ts.
import { routeBoard, CLEAR, VIA, type Board, type Comp, type Pad, type Track } from './pcb.ts';

// ---------------------------------------------------------------- design rules (fab house defaults)
export interface Rules {
  /** mm */
  clearance: number; minTrack: number; signalTrack: number; powerTrack: number;
  minDrill: number; minAnnular: number; edgeClear: number; holeToHole: number;
  viaDia: number; viaDrill: number;
  /** Copper weight for the current calculations (oz/ft²) and allowed temperature rise (°C). */
  copperOz: number; tempRise: number;
}
export const DEFAULT_RULES: Rules = { clearance: 0.2, minTrack: 0.2, signalTrack: 0.4, powerTrack: 0.8, minDrill: 0.3, minAnnular: 0.15, edgeClear: 0.3, holeToHole: 0.5, viaDia: 0.9, viaDrill: 0.3, copperOz: 1, tempRise: 10 };

export interface Design { board: Board; rules: Rules; texts: { x: number; y: number; text: string; size: number }[]; fromCircuit: boolean; nextRef: number }

// ---------------------------------------------------------------- save / load (Maps → arrays)
export const saveDesign = (d: Design) => JSON.parse(JSON.stringify({ ...d, board: { ...d.board, nets: [...d.board.nets] } }));
export function loadDesign(j: any): Design | null {
  if (!j?.board) return null;
  return { ...j, board: { ...j.board, nets: new Map(j.board.nets || []) }, rules: { ...DEFAULT_RULES, ...(j.rules || {}) }, texts: j.texts || [] };
}
export const cloneDesign = (d: Design) => loadDesign(saveDesign(d))!;

// ---------------------------------------------------------------- geometry
export type Pt = [number, number];
export const segDist = (p: Pt, a: Pt, b: Pt) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
const segSeg = (a: Pt, b: Pt, c: Pt, d: Pt) => {
  const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return 0;
  return Math.min(segDist(a, c, d), segDist(b, c, d), segDist(c, a, b), segDist(d, a, b));
};
const segs = (t: Track) => t.pts.slice(1).map((p, i) => [t.pts[i], p] as [Pt, Pt]);

// ---------------------------------------------------------------- copper connectivity
/** Every copper item, and which ones touch (pads and vias are on both layers). */
export function copperGraph(b: Board) {
  type Item = { kind: 'pad' | 'via' | 'track'; ref: any; layer: number | null; net: number | null; x?: number; y?: number; r?: number; t?: Track; comp?: Comp };
  const items: Item[] = [];
  for (const c of b.comps) for (const p of c.pads) items.push({ kind: 'pad', ref: p, layer: null, net: p.net, x: p.x, y: p.y, r: p.r, comp: c });
  for (const v of b.vias) items.push({ kind: 'via', ref: v, layer: null, net: v.net, x: v.x, y: v.y, r: VIA.r });
  for (const t of b.tracks) items.push({ kind: 'track', ref: t, layer: t.layer, net: t.net, t });
  const parent = items.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (i: number, j: number) => { parent[find(i)] = find(j); };
  const touch = (A: Item, B: Item) => {
    if (A.kind !== 'track' && B.kind !== 'track') return Math.hypot(A.x! - B.x!, A.y! - B.y!) < A.r! + B.r! - 0.01;
    if (A.kind === 'track' && B.kind === 'track') {
      if (A.layer !== B.layer) return false;
      return segs(A.t!).some(([a, b2]) => segs(B.t!).some(([c, d]) => segSeg(a, b2, c, d) < (A.t!.w + B.t!.w) / 2 - 0.01));
    }
    const T = A.kind === 'track' ? A : B, D = A.kind === 'track' ? B : A;
    return segs(T.t!).some(([a, b2]) => segDist([D.x!, D.y!], a, b2) < D.r! + T.t!.w / 2 - 0.01);
  };
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (touch(items[i], items[j])) join(i, j);
  return { items, find, touch };
}

/** Pads joined by copper (or inside one component: a board's GND pins), as group ids for the router. */
export function padGroups(b: Board) {
  const g = copperGraph(b);
  // Copper islands, then the pins of one component on the same net (joined inside it) merged in.
  const parent = new Map<number, number>();
  const root = (i: number): number => { let r = g.find(i); while (parent.has(r)) r = parent.get(r)!; return r; };
  const compNet = new Map<string, number>();
  g.items.forEach((it, i) => {
    if (it.kind !== 'pad' || it.net === null) return;
    const k = `${it.comp!.id}|${it.net}`;
    if (!compNet.has(k)) { compNet.set(k, i); return; }
    const a = root(i), bb = root(compNet.get(k)!);
    if (a !== bb) parent.set(a, bb);
  });
  const groups = new Map<Pad, number>();
  g.items.forEach((it, i) => { if (it.kind === 'pad') groups.set(it.ref, root(i)); });
  return groups;
}

/** Unconnected pairs (ratsnest): for each net, the shortest links joining its copper islands. */
export function ratsnest(b: Board) {
  const groups = padGroups(b);
  const byNet = new Map<number, Pad[]>();
  for (const c of b.comps) for (const p of c.pads) if (p.net !== null) { if (!byNet.has(p.net)) byNet.set(p.net, []); byNet.get(p.net)!.push(p); }
  const out: { net: number; a: Pad; b: Pad }[] = [];
  for (const [net, pads] of byNet) {
    const isl = new Map<number, Pad[]>();
    for (const p of pads) { const g = groups.get(p)!; if (!isl.has(g)) isl.set(g, []); isl.get(g)!.push(p); }
    const list = [...isl.values()];
    if (list.length < 2) continue;
    const tree = [list.shift()!];
    while (list.length) {
      let best = Infinity, bi = 0, pa: Pad | null = null, pb: Pad | null = null;
      for (const t of tree) for (let i = 0; i < list.length; i++) for (const p of t) for (const q of list[i]) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d < best) { best = d; bi = i; pa = p; pb = q; } }
      out.push({ net, a: pa!, b: pb! });
      tree.push(list.splice(bi, 1)[0]);
    }
  }
  return out;
}

// ---------------------------------------------------------------- design-rule check
export interface Violation { rule: string; severity: 'error' | 'warning'; at: Pt; text: string }
export function fullDrc(b: Board, rules: Rules = DEFAULT_RULES): Violation[] {
  const v: Violation[] = [];
  const add = (rule: string, severity: 'error' | 'warning', at: Pt, text: string) => { if (v.length < 400) v.push({ rule, severity, at, text }); };
  const net = (n: number | null) => (n === null ? 'no net' : b.nets.get(n) || `Net ${n}`);
  const min = rules.clearance - 0.1;   // 0.1 mm allowance for the routing grid
  const all = b.tracks.flatMap((t) => segs(t).map(([a, c]) => ({ t, a, c })));
  // Clearances.
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const s = all[i], u = all[j];
    if (s.t === u.t || s.t.net === u.t.net || s.t.layer !== u.t.layer) continue;
    const d = segSeg(s.a, s.c, u.a, u.c) - (s.t.w + u.t.w) / 2;
    if (d < 0) add('short', 'error', s.a, `Tracks of ${net(s.t.net)} and ${net(u.t.net)} overlap (short circuit)`);
    else if (d < min) add('clearance', 'error', s.a, `${net(s.t.net)} and ${net(u.t.net)} tracks ${d.toFixed(2)} mm apart (rule ${rules.clearance} mm)`);
  }
  const dots = [...b.comps.flatMap((c) => c.pads.map((p) => ({ net: p.net, x: p.x, y: p.y, r: p.r, drill: p.drill, what: `${c.ref}.${p.label}` }))), ...b.vias.map((q) => ({ net: q.net as number | null, x: q.x, y: q.y, r: VIA.r, drill: VIA.drill, what: 'via' }))];
  for (const s of all) for (const d of dots) {
    if (d.net === s.t.net && d.net !== null) continue;
    const gap = segDist([d.x, d.y], s.a, s.c) - d.r - s.t.w / 2;
    if (gap < 0) add('short', 'error', [d.x, d.y], `${net(s.t.net)} track touches ${d.what} (${net(d.net)})`);
    else if (gap < min) add('clearance', 'error', [d.x, d.y], `${net(s.t.net)} track ${gap.toFixed(2)} mm from ${d.what} (rule ${rules.clearance} mm)`);
  }
  for (let i = 0; i < dots.length; i++) for (let j = i + 1; j < dots.length; j++) {
    const a = dots[i], c = dots[j];
    const dd = Math.hypot(a.x - c.x, a.y - c.y);
    if (dd - (a.drill + c.drill) / 2 < rules.holeToHole) add('hole-to-hole', 'error', [a.x, a.y], `Holes of ${a.what} and ${c.what} ${(dd - (a.drill + c.drill) / 2).toFixed(2)} mm apart (rule ${rules.holeToHole} mm)`);
    else if (a.net !== c.net && dd - a.r - c.r < min) add('clearance', 'error', [a.x, a.y], `${a.what} and ${c.what} copper ${(dd - a.r - c.r).toFixed(2)} mm apart`);
  }
  // Manufacturing limits.
  for (const t of b.tracks) if (t.w < rules.minTrack) add('track-width', 'error', t.pts[0], `${net(t.net)} track ${t.w} mm is thinner than ${rules.minTrack} mm`);
  for (const d of dots) {
    if (d.drill < rules.minDrill) add('drill', 'error', [d.x, d.y], `${d.what}: drill ${d.drill} mm is below ${rules.minDrill} mm`);
    if (d.r - d.drill / 2 < rules.minAnnular) add('annular-ring', 'error', [d.x, d.y], `${d.what}: annular ring ${(d.r - d.drill / 2).toFixed(2)} mm is below ${rules.minAnnular} mm`);
  }
  // Copper to the board edge.
  const edge = (x: number, y: number) => Math.min(x - b.x, b.x + b.w - x, y - b.y, b.y + b.h - y);
  for (const t of b.tracks) for (const p of t.pts) if (edge(p[0], p[1]) < rules.edgeClear + t.w / 2) add('edge', 'error', p, `${net(t.net)} track ${Math.max(0, edge(p[0], p[1]) - t.w / 2).toFixed(2)} mm from the board edge (rule ${rules.edgeClear} mm)`);
  for (const d of dots) if (edge(d.x, d.y) < rules.edgeClear + d.r) add('edge', 'error', [d.x, d.y], `${d.what} copper too close to the board edge`);
  for (const h of b.holes) for (const d of dots) if (Math.hypot(h.x - d.x, h.y - d.y) < h.r + d.r + rules.clearance) add('clearance', 'error', [d.x, d.y], `${d.what} too close to a mounting hole`);
  // Connectivity: shorts between nets through copper, opens (ratsnest), dangling tracks, sharp corners.
  const g = copperGraph(b);
  const netsIn = new Map<number, Set<number>>();
  g.items.forEach((it, i) => { if (it.net === null) return; const r = g.find(i); if (!netsIn.has(r)) netsIn.set(r, new Set()); netsIn.get(r)!.add(it.net); });
  for (const [r, s] of netsIn) if (s.size > 1) { const it = g.items.find((_, i) => g.find(i) === r)!; add('short', 'error', it.kind === 'track' ? it.t!.pts[0] : [it.x!, it.y!], `Short circuit: ${[...s].map(net).join(' + ')} are joined by copper`); }
  for (const r of ratsnest(b)) add('unconnected', 'error', [r.a.x, r.a.y], `${net(r.net)}: ${r.a.label} and ${r.b.label} are not connected yet`);
  for (const t of b.tracks) for (const end of [t.pts[0], t.pts[t.pts.length - 1]]) {
    const others = g.items.filter((it) => it.ref !== t && (it.kind === 'track' ? it.layer === t.layer && segs(it.t!).some(([a, c]) => segDist(end, a, c) < (it.t!.w + t.w) / 2) : Math.hypot(it.x! - end[0], it.y! - end[1]) < it.r! + t.w / 2));
    if (!others.length) add('dangling', 'warning', end, `${net(t.net)} track ends in the air (dangling)`);
  }
  for (const t of b.tracks) for (let i = 1; i < t.pts.length - 1; i++) {
    const [a, m, c] = [t.pts[i - 1], t.pts[i], t.pts[i + 1]];
    const ux = a[0] - m[0], uy = a[1] - m[1], wx = c[0] - m[0], wy = c[1] - m[1];
    const cos = (ux * wx + uy * wy) / (Math.hypot(ux, uy) * Math.hypot(wx, wy) || 1);
    if (cos > 0.05) add('acute-angle', 'warning', m, `${net(t.net)} track turns at an acute angle (acid trap): use 45° corners`);
  }
  return v;
}

// ---------------------------------------------------------------- netlist compare (layout vs circuit)
/** Compare the copper with the circuit's nets: opens (a net split in islands) and shorts (nets joined). */
export function compareNetlist(b: Board) {
  const v = fullDrc(b).filter((x) => x.rule === 'short' || x.rule === 'unconnected');
  const nets = new Set<number>();
  for (const c of b.comps) for (const p of c.pads) if (p.net !== null) nets.add(p.net);
  return { nets: nets.size, opens: v.filter((x) => x.rule === 'unconnected').length, shorts: v.filter((x) => x.rule === 'short').length, items: v };
}

// ---------------------------------------------------------------- test tools
const RHO_CU = 1.72e-8;   // Ω·m at 20 °C
const thicknessMm = (oz: number) => 0.0347 * oz;
/** Continuity probe: are two pads joined by copper? Path length along the tracks and its resistance. */
export function probe(b: Board, a: Pad, c: Pad, rules: Rules = DEFAULT_RULES) {
  const g = copperGraph(b);
  const ia = g.items.findIndex((it) => it.ref === a), ic = g.items.findIndex((it) => it.ref === c);
  if (ia < 0 || ic < 0) return { connected: false, length: 0, ohms: Infinity, hops: 0 };
  if (g.find(ia) !== g.find(ic)) return { connected: false, length: 0, ohms: Infinity, hops: 0 };
  // Shortest path over touching items (tracks weigh their length).
  const n = g.items.length, dist = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
  const len = (it: any) => (it.kind === 'track' ? it.t.pts.slice(1).reduce((s: number, p: Pt, i: number) => s + Math.hypot(p[0] - it.t.pts[i][0], p[1] - it.t.pts[i][1]), 0) : 0);
  dist[ia] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || u === ic) break;
    done[u] = true;
    for (let k = 0; k < n; k++) if (!done[k] && g.touch(g.items[u], g.items[k])) { const d = dist[u] + len(g.items[k]); if (d < dist[k]) { dist[k] = d; prev[k] = u; } }
  }
  let ohms = 0, hops = 0;
  for (let k = ic; k >= 0 && k !== ia; k = prev[k]) {
    const it: any = g.items[k];
    hops++;
    if (it.kind === 'track') ohms += (RHO_CU * (len(it) / 1000)) / ((it.t.w / 1000) * (thicknessMm(rules.copperOz) / 1000));
    if (it.kind === 'via') ohms += 0.001;
  }
  return { connected: true, length: dist[ic], ohms, hops };
}
/** IPC-2221 maximum current of an outer-layer track (A): I = 0.048 · ΔT^0.44 · A^0.725, A in mil². */
export function ipc2221(widthMm: number, rules: Rules = DEFAULT_RULES) {
  const areaMil2 = (widthMm / 0.0254) * (thicknessMm(rules.copperOz) / 0.0254);
  return 0.048 * Math.pow(rules.tempRise, 0.44) * Math.pow(areaMil2, 0.725);
}
/** Per net: total track length, thinnest track, its current capacity, vias. */
export function netReport(b: Board, rules: Rules = DEFAULT_RULES) {
  const rows = new Map<number, { net: string; length: number; minW: number; vias: number; pads: number }>();
  const row = (n: number) => { if (!rows.has(n)) rows.set(n, { net: b.nets.get(n) || `Net ${n}`, length: 0, minW: Infinity, vias: 0, pads: 0 }); return rows.get(n)!; };
  for (const t of b.tracks) { const r = row(t.net); r.length += t.pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - t.pts[i][0], p[1] - t.pts[i][1]), 0); r.minW = Math.min(r.minW, t.w); }
  for (const v of b.vias) row(v.net).vias++;
  for (const c of b.comps) for (const p of c.pads) if (p.net !== null) row(p.net).pads++;
  return [...rows.values()].filter((r) => r.length > 0).map((r) => ({ ...r, maxA: Number.isFinite(r.minW) ? ipc2221(r.minW, rules) : null })).sort((a, c) => a.net.localeCompare(c.net, undefined, { numeric: true }));
}

// ---------------------------------------------------------------- manufacturing outputs
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => { const s = String(c); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n') + '\r\n';
const footprintName = (c: Comp) => (c.kind === 'connector' ? `PinHeader_1x${String(c.pads.length).padStart(2, '0')}` : c.circle ? 'LED_THT_5mm' : c.pads.length === 2 ? 'R_Axial_P10.16mm' : c.kind === 'module' ? `Module_${c.name.replace(/\W+/g, '_')}` : `THT_${c.pads.length}pins`);
/** Bill of materials grouped by value and footprint. */
export function bomCsv(b: Board) {
  const g = new Map<string, { refs: string[]; value: string; fp: string; name: string }>();
  for (const c of b.comps) {
    const k = `${c.value || c.name}|${footprintName(c)}`;
    if (!g.has(k)) g.set(k, { refs: [], value: c.value || c.name, fp: footprintName(c), name: c.name });
    g.get(k)!.refs.push(c.ref);
  }
  return csv([['Designator', 'Quantity', 'Value', 'Footprint', 'Description'], ...[...g.values()].map((r) => [r.refs.join(' '), r.refs.length, r.value, r.fp, r.name])]);
}
/** Pick & place (centroid) file, origin at the board's bottom-left corner, mm. */
export function pickPlaceCsv(b: Board) {
  return csv([['Designator', 'Mid X', 'Mid Y', 'Layer', 'Rotation'], ...b.comps.map((c) => {
    const xs = c.pads.map((p) => p.x), ys = c.pads.map((p) => p.y);
    const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
    const horiz = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
    return [c.ref, (mx - b.x).toFixed(3), (b.y + b.h - my).toFixed(3), 'Top', horiz ? 0 : 90];
  })]);
}
/** IPC-D-356A netlist: every pad and via with its net, for the bare-board electrical (flying probe) test. */
export function ipc356(b: Board, title: string) {
  const L: string[] = ['C  IPC-D-356A netlist from OpenBench', `C  ${title}`, 'P  JOB   ' + title.slice(0, 50), 'P  UNITS CUST 1', 'P  DIM   N'];
  const num = (v: number) => `${v < 0 ? '-' : '+'}${String(Math.round(Math.abs(v) * 1000)).padStart(6, '0')}`;
  const pad = (s: string, n: number) => (s + ' '.repeat(n)).slice(0, n);
  for (const c of b.comps) for (const p of c.pads) {
    const net = p.net === null ? 'N/C' : (b.nets.get(p.net) || `NET${p.net}`).replace(/\s+/g, '_');
    L.push(`317${pad(net, 14)}   ${pad(c.ref, 6)}-${pad(p.label.replace(/[^A-Za-z0-9+-]/g, '').slice(0, 4), 4)} D${String(Math.round(p.drill * 1000)).padStart(4, '0')}PA00X${num(p.x - b.x)}Y${num(b.y + b.h - p.y)}X${String(Math.round(p.r * 2000)).padStart(4, '0')}Y${String(Math.round(p.r * 2000)).padStart(4, '0')}R000 S0`);
  }
  for (const v of b.vias) L.push(`317${pad((b.nets.get(v.net) || `NET${v.net}`).replace(/\s+/g, '_'), 14)}   VIA   -    D${String(Math.round(VIA.drill * 1000)).padStart(4, '0')}PA00X${num(v.x - b.x)}Y${num(b.y + b.h - v.y)}X${String(Math.round(VIA.r * 2000)).padStart(4, '0')}Y0000R000 S3`);
  L.push('999');
  return L.join('\r\n') + '\r\n';
}
/** One test point per net (for a bed-of-nails / flying-probe programme). */
export function testPointsCsv(b: Board) {
  const seen = new Map<number, { ref: string; pin: string; x: number; y: number }>();
  for (const c of b.comps) for (const p of c.pads) if (p.net !== null && !seen.has(p.net)) seen.set(p.net, { ref: c.ref, pin: p.label, x: p.x - b.x, y: b.y + b.h - p.y });
  return csv([['Net', 'Test point', 'X (mm)', 'Y (mm)', 'Side'], ...[...seen].map(([n, t]) => [b.nets.get(n) || `Net ${n}`, `${t.ref}.${t.pin}`, t.x.toFixed(3), t.y.toFixed(3), 'Bottom'])]);
}

// ---------------------------------------------------------------- footprint library (for your own boards)
export const LIBRARY: { id: string; name: string; prefix: string; make: () => Omit<Comp, 'id' | 'ref' | 'part'> }[] = [];
const P = 2.54;
const lib = (id: string, name: string, prefix: string, pads: { x: number; y: number; r?: number; drill?: number; label: string }[], outline: Pt[], extra: Partial<Comp> = {}) => {
  LIBRARY.push({ id, name, prefix, make: () => ({ name, value: extra.value || name, kind: (extra.kind || 'part') as Comp['kind'], outline: outline.map((p) => [p[0], p[1]] as Pt), circle: extra.circle ? { ...extra.circle } : undefined,
    pads: pads.map((p, i) => ({ x: p.x, y: p.y, r: p.r ?? 0.85, drill: p.drill ?? 0.9, square: i === 0, net: null, node: `${id}:${i + 1}`, label: p.label })), label: { x: outline[0][0], y: outline[0][1] - 1 } }) });
};
const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
lib('r-axial', 'Resistor (axial, 10.16 mm)', 'R', [{ x: -5.08, y: 0, label: '1' }, { x: 5.08, y: 0, label: '2' }], rect(-6.2, -1.3, 6.2, 1.3), { value: '10k' });
lib('c-disc', 'Capacitor (ceramic, 5.08 mm)', 'C', [{ x: -2.54, y: 0, label: '1' }, { x: 2.54, y: 0, label: '2' }], rect(-3.8, -1.4, 3.8, 1.4), { value: '100nF' });
lib('c-elec', 'Capacitor (electrolytic, 2.5 mm)', 'C', [{ x: -1.25, y: 0, label: '+' }, { x: 1.25, y: 0, label: '−' }], rect(-3.2, -3.2, 3.2, 3.2), { value: '10µF', circle: { x: 0, y: 0, r: 3.1 } });
lib('led-5', 'LED 5 mm', 'D', [{ x: -1.27, y: 0, label: 'K' }, { x: 1.27, y: 0, label: 'Anode' }], rect(-2.8, -2.8, 2.8, 2.8), { value: 'LED', circle: { x: 0, y: 0, r: 2.6 } });
lib('diode', 'Diode 1N4007 (axial)', 'D', [{ x: -5.08, y: 0, label: 'K' }, { x: 5.08, y: 0, label: 'A' }], rect(-6.2, -1.5, 6.2, 1.5), { value: '1N4007' });
lib('to92', 'Transistor TO-92', 'Q', [{ x: -1.27, y: 0, label: 'E' }, { x: 0, y: 0, label: 'B' }, { x: 1.27, y: 0, label: 'C' }].map((p) => ({ ...p, r: 0.6, drill: 0.75 })), rect(-2.6, -1.8, 2.6, 2.2), { value: '2N2222' });
lib('to220', 'Regulator / MOSFET TO-220', 'U', [{ x: -2.54, y: 0, label: '1' }, { x: 0, y: 0, label: '2' }, { x: 2.54, y: 0, label: '3' }].map((p) => ({ ...p, r: 0.95, drill: 1.1 })), rect(-5.2, -2.2, 5.2, 2.6), { value: 'LM7805' });
for (const n of [2, 3, 4, 6, 8, 10]) lib(`hdr-1x${n}`, `Pin header 1×${n} (2.54 mm)`, 'J', Array.from({ length: n }, (_, i) => ({ x: (i - (n - 1) / 2) * P, y: 0, label: String(i + 1) })), rect(-(n * P) / 2, -1.27, (n * P) / 2, 1.27), { kind: 'connector', value: `1x${n}` });
for (const n of [3, 5, 10]) lib(`hdr-2x${n}`, `Pin header 2×${n} (2.54 mm)`, 'J', Array.from({ length: 2 * n }, (_, i) => ({ x: (Math.floor(i / 2) - (n - 1) / 2) * P, y: (i % 2 ? 1 : -1) * P / 2, label: String(i + 1) })), rect(-(n * P) / 2, -P, (n * P) / 2, P), { kind: 'connector', value: `2x${n}` });
for (const n of [8, 14, 16, 28]) {
  const half = n / 2, wide = n === 28 ? 15.24 : 7.62;
  lib(`dip-${n}`, `IC DIP-${n} (${wide === 7.62 ? '0.3' : '0.6'}″)`, 'U', Array.from({ length: n }, (_, i) => (i < half ? { x: (i - (half - 1) / 2) * P, y: wide / 2, label: String(i + 1) } : { x: ((n - 1 - i) - (half - 1) / 2) * P, y: -wide / 2, label: String(i + 1) })), rect(-(half * P) / 2, -wide / 2 + 1.3, (half * P) / 2, wide / 2 - 1.3), { value: n === 8 ? 'NE555' : n === 14 ? '74HC00' : n === 16 ? '74HC595' : 'ATmega328P' });
}
for (const n of [2, 3]) lib(`term-${n}`, `Screw terminal ${n}-pin (5.08 mm)`, 'J', Array.from({ length: n }, (_, i) => ({ x: (i - (n - 1) / 2) * 5.08, y: 0, r: 1.3, drill: 1.3, label: String(i + 1) })), rect(-(n * 5.08) / 2, -4.2, (n * 5.08) / 2, 4.2), { kind: 'connector', value: `${n}-pin` });
lib('button-6', 'Push button 6 × 6 mm', 'SW', [{ x: -3.25, y: -2.25, label: '1' }, { x: 3.25, y: -2.25, label: '2' }, { x: -3.25, y: 2.25, label: '3' }, { x: 3.25, y: 2.25, label: '4' }], rect(-3, -3, 3, 3), { value: 'SW' });
lib('pot-3', 'Trimmer / potentiometer', 'RV', [{ x: -2.54, y: 0, label: '1' }, { x: 0, y: 2.54, label: 'W' }, { x: 2.54, y: 0, label: '3' }], rect(-4.8, -4.8, 4.8, 4.8), { value: '10k' });
lib('xtal', 'Crystal HC-49 (4.88 mm)', 'Y', [{ x: -2.44, y: 0, label: '1' }, { x: 2.44, y: 0, label: '2' }], rect(-5.6, -2.3, 5.6, 2.3), { value: '16MHz' });
lib('usb-b', 'USB-B socket', 'J', [{ x: -1.25, y: 0, label: 'VBUS' }, { x: 1.25, y: 0, label: 'D−' }, { x: 1.25, y: 2, label: 'D+' }, { x: -1.25, y: 2, label: 'GND' }], rect(-6, -3, 6, 13), { kind: 'connector', value: 'USB-B' });

// ---------------------------------------------------------------- operations used by the editor
export function newBlank(title: string): Design {
  return { board: { x: -40, y: -30, w: 80, h: 60, comps: [], tracks: [], vias: [], unrouted: [], holes: [[-36.5, -26.5], [36.5, -26.5], [-36.5, 26.5], [36.5, 26.5]].map(([x, y]) => ({ x, y, r: 1.6 })), nets: new Map(), gnd: null, title }, rules: { ...DEFAULT_RULES }, texts: [], fromCircuit: false, nextRef: 1 };
}
/** A new net id (not used yet). */
export const newNet = (b: Board, name?: string) => { let id = 1; while (b.nets.has(id)) id++; b.nets.set(id, name || `Net-${id}`); return id; };
/** Place a library footprint at (x, y). */
export function placeFootprint(d: Design, libId: string, x: number, y: number) {
  const L = LIBRARY.find((l) => l.id === libId);
  if (!L) return null;
  const c = L.make() as Comp;
  let n = 1;
  const used = new Set(d.board.comps.map((q) => q.ref));
  while (used.has(`${L.prefix}${n}`)) n++;
  c.ref = `${L.prefix}${n}`;
  c.id = `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  c.part = c.id;
  c.pads.forEach((p, i) => { p.node = `${c.id}:${i + 1}`; });
  moveC(c, x, y);
  d.board.comps.push(c);
  return c;
}
export function moveC(c: Comp, dx: number, dy: number) {
  c.outline = c.outline.map(([x, y]) => [x + dx, y + dy]);
  for (const p of c.pads) { p.x += dx; p.y += dy; }
  if (c.circle) { c.circle.x += dx; c.circle.y += dy; }
  c.label = { x: c.label.x + dx, y: c.label.y + dy };
}
/** Rotate a footprint 90° about its centre. */
export function rotateC(c: Comp) {
  const xs = c.pads.map((p) => p.x), ys = c.pads.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const r = (x: number, y: number): Pt => [cx - (y - cy), cy + (x - cx)];
  c.outline = c.outline.map(([x, y]) => r(x, y));
  for (const p of c.pads) [p.x, p.y] = r(p.x, p.y);
  if (c.circle) [c.circle.x, c.circle.y] = r(c.circle.x, c.circle.y);
  const lx = Math.min(...c.outline.map((p) => p[0])), ly = Math.min(...c.outline.map((p) => p[1]));
  c.label = { x: lx, y: ly - 1 };
}
/** Route the connections still missing, keeping every track and via already there. */
export function autorouteMissing(d: Design) {
  const b = d.board;
  const groups = padGroups(b);
  const g = routeBoard(b, new Set(), { keep: true, groups, width: (n) => (/^(GND|VIN|VCC|5V|12V|VM|V\+|BAT|\+|−|-|VBUS|VSYS|3V3)/i.test(n) ? d.rules.powerTrack : d.rules.signalTrack) });
  let r = g.next();
  while (!r.done) r = g.next();
  return b.unrouted.length;
}
export { CLEAR };

/** Would a new track segment (a → c, width w, layer) touch copper of another net? Returns what it hits. */
export function segmentHits(b: Board, a: Pt, c: Pt, w: number, layer: 0 | 1, netId: number, clearance: number): string | null {
  const name = (n: number | null) => (n === null ? 'a pad without a net' : b.nets.get(n) || `Net ${n}`);
  for (const comp of b.comps) for (const p of comp.pads) {
    if (p.net === netId) continue;
    if (segDist([p.x, p.y], a, c) < p.r + w / 2 + clearance - 0.05) return `${comp.ref}.${p.label} (${name(p.net)})`;
  }
  for (const v of b.vias) if (v.net !== netId && segDist([v.x, v.y], a, c) < VIA.r + w / 2 + clearance - 0.05) return `a via of ${name(v.net)}`;
  for (const t of b.tracks) {
    if (t.net === netId || t.layer !== layer) continue;
    for (const [p, q] of segs(t)) if (segSeg(a, c, p, q) < (w + t.w) / 2 + clearance - 0.05) return `a ${name(t.net)} track`;
  }
  return null;
}
