// PCB view: the circuit as a two-layer printed circuit board. Realistic look (green solder mask, copper under
// the mask, gold (ENIG) pads, white silkscreen, GND pour on the bottom) or the layer colours of a PCB editor
// (red top, blue bottom). Top / bottom side, pan and zoom, click a part to select it, DRC result, and exports:
// SVG picture and Gerber + drill files (zip) that a PCB factory accepts.
import { makeBoard, drc, type Board } from './pcb.ts';
import { gerberZip } from './gerber.ts';
import { icon } from '../ui/icons.js';
import { createPcbEditor } from './PcbEditor.ts';

const NS = 'http://www.w3.org/2000/svg';
const f = (n: number) => Math.round(n * 1000) / 1000;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type Style = 'real' | 'layers';
type Side = 'top' | 'bottom';

const CSS = `
#pcbview { position: absolute; inset: 0; display: flex; flex-direction: column; }
#pcbview[hidden] { display: none; }
#pcbview .bb-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--line); background: var(--panel); color: var(--text); font-size: 12px; }
#pcbview .bb-bar .sp { flex: 1; }
#pcbview .bb-info { color: var(--muted); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#pcbview .bb-info .ok { color: var(--ok, #3fb950); } #pcbview .bb-info .bad { color: var(--danger, #f85149); }
#pcbview .bb-bar button { white-space: nowrap; flex: none; display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 6px; border: 1px solid var(--line-2); background: var(--panel-2); color: var(--text); font: 600 12px var(--font); cursor: pointer; }
#pcbview .bb-bar button:hover { border-color: var(--accent); }
#pcbview .bb-bar button.on { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
#pcbview .seg { display: inline-flex; } #pcbview .seg button { border-radius: 0; } #pcbview .seg button:first-child { border-radius: 6px 0 0 6px; } #pcbview .seg button:last-child { border-radius: 0 6px 6px 0; margin-left: -1px; }
#pcbview svg.pcb-svg { flex: 1; width: 100%; height: 100%; cursor: grab; user-select: none; display: block; background: #15181c; background-image: linear-gradient(rgba(255,255,255,.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.03) 1px, transparent 1px); background-size: 24px 24px; }
#pcbview svg.pcb-svg.drag { cursor: grabbing; }
#pcbview .pcb-comp { cursor: pointer; }
#pcbview .pcb-comp:hover .silk-o { stroke: #ffd166; }
#pcbview .cu.hot { stroke: #fff36b !important; fill: #fff36b; opacity: 1 !important; }
#pcbview g.cu.hot circle { fill: #fff36b; }
#pcbview .pcb-comp.sel .silk-o { stroke: #ffb020; stroke-width: .35; }
`;

/** The board as SVG markup in board millimetres (y down). */
export function pcbSvg(b: Board, style: Style, side: Side, selected?: Set<string>) {
  const R = style === 'real';
  const C = R
    ? { board: '#0b5530', edge: '#cdbb86', top: '#2f9554', topHi: '#47b56b', bot: '#13703f', pourTop: '#0f6237', pourBot: '#0f6237', pad: '#d9b65c', padEdge: '#b08d3c', drill: '#1d1d1d', silk: '#f3f3ee', via: '#2f9554' }
    : { board: '#1b1d21', edge: '#e5cf3c', top: '#c8373a', topHi: '#c8373a', bot: '#3d63d8', pourTop: '#c8373a', pourBot: '#3d63d8', pad: '#c9a843', padEdge: '#c9a843', drill: '#101010', silk: '#e8e07a', via: '#c9a843' };
  const out: string[] = [];
  const { x, y, w, h } = b;
  const poly = (pts: [number, number][]) => pts.map((p) => `${f(p[0])},${f(p[1])}`).join(' ');
  const font = "'DejaVu Sans', 'Segoe UI', Arial, sans-serif", mono = "'DejaVu Sans Mono', Consolas, monospace";
  const tf = side === 'bottom' ? ` transform="translate(${f(2 * x + w)} 0) scale(-1 1)"` : '';
  out.push(`<g${tf}>`);
  // Board (FR4 edge) and its sheen.
  out.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="2" fill="${C.board}" stroke="${C.edge}" stroke-width=".35"/>`);
  if (R) out.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="2" fill="url(#pcb-sheen)"/>`);
  // GND pour on both layers: the board minus a clearance gap around every copper of another net.
  const pour = (layer: 0 | 1, id: string, color: string, op: number) => {
    if (b.gnd === null) return;
    const holes: string[] = [];
    for (const t of b.tracks) if (t.net !== b.gnd && t.layer === layer) holes.push(`<polyline points="${poly(t.pts)}" fill="none" stroke="#000" stroke-width="${f(t.w + 0.9)}" stroke-linecap="round" stroke-linejoin="round"/>`);
    for (const c of b.comps) for (const p of c.pads) if (p.net !== b.gnd) holes.push(p.square ? `<rect x="${f(p.x - p.r - 0.45)}" y="${f(p.y - p.r - 0.45)}" width="${f(2 * p.r + 0.9)}" height="${f(2 * p.r + 0.9)}" fill="#000"/>` : `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(p.r + 0.45)}" fill="#000"/>`);
    for (const v of b.vias) if (v.net !== b.gnd) holes.push(`<circle cx="${f(v.x)}" cy="${f(v.y)}" r=".9" fill="#000"/>`);
    for (const hl of b.holes) holes.push(`<circle cx="${f(hl.x)}" cy="${f(hl.y)}" r="3.6" fill="#000"/>`);
    out.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"><rect x="${f(x + 0.8)}" y="${f(y + 0.8)}" width="${f(w - 1.6)}" height="${f(h - 1.6)}" rx="1.4" fill="#fff"/>${holes.join('')}</mask>`);
    out.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${color}" mask="url(#${id})" opacity="${op}"/>`);
  };
  const far = side === 'top' ? 1 : 0, near = side === 'top' ? 0 : 1;
  const tracks = (layer: 0 | 1, color: string, op = 1) => b.tracks.map((t, ti) => [t, ti] as const).filter(([t]) => t.layer === layer).map(([t, ti]) => `<polyline class="cu" data-net="${t.net}" data-track="${ti}" points="${poly(t.pts)}" fill="none" stroke="${color}" stroke-width="${t.w}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"><title>${esc(b.nets.get(t.net) || '')} · ${t.w} mm · ${t.layer ? 'bottom' : 'top'}</title></polyline>`).join('');
  // Far side first (faint), then the near side.
  pour(near as 0 | 1, 'pcb-pour-near', near ? C.pourBot : C.pourTop, R ? 1 : 0.22);
  // The other side's tracks shown faintly (as if the board were lit from behind), so the whole design is readable.
  out.push(tracks(far as 0 | 1, far ? (R ? '#7fc79a' : C.bot) : (R ? '#7fc79a' : C.top), R ? 0.28 : 0.55));
  out.push(tracks(near as 0 | 1, near ? C.bot : C.top, 1));
  // Copper under the solder mask catches the light along its middle.
  if (R) out.push(b.tracks.filter((t) => t.layer === near).map((t) => `<polyline points="${poly(t.pts)}" fill="none" stroke="${C.topHi}" stroke-width="${f(t.w * 0.35)}" stroke-linecap="round" stroke-linejoin="round" opacity=".5" pointer-events="none"/>`).join(''));
  // Vias (tented under the mask in the realistic look).
  for (const [vi, v] of b.vias.entries()) out.push(`<g class="cu" data-net="${v.net}" data-via="${vi}"><circle cx="${f(v.x)}" cy="${f(v.y)}" r=".45" fill="${C.via}"/><circle cx="${f(v.x)}" cy="${f(v.y)}" r=".15" fill="${R ? '#0a3a20' : C.drill}"/><title>via · ${esc(b.nets.get(v.net) || '')}</title></g>`);
  // Mounting holes: plated ring, drilled hole.
  for (const hl of b.holes) out.push(`<circle cx="${f(hl.x)}" cy="${f(hl.y)}" r="2.9" fill="${C.pad}" stroke="${C.padEdge}" stroke-width=".15"/><circle cx="${f(hl.x)}" cy="${f(hl.y)}" r="${hl.r}" fill="${C.drill}"/>`);
  // Components: silkscreen bodies (top), pads.
  const S = (extra: string) => `fill="none" stroke="${C.silk}" stroke-width=".2" ${extra}`;
  for (const [ci, c] of b.comps.entries()) {
    const sel = selected?.has(c.part);
    out.push(`<g class="pcb-comp${sel ? ' sel' : ''}" data-part="${esc(c.part)}"><title>${esc(`${c.ref} · ${c.name}${c.value ? ` · ${c.value}` : ''}`)}</title>`);
    out.push(`<polygon points="${poly(c.outline)}" fill="transparent" stroke="none"/>`);
    if (side === 'top') {
      const two = c.pads.length === 2 ? c.pads : null;
      if (c.circle) {
        // LED: round body with the flat on the cathode side, + at the anode.
        const an = c.pads.find((p) => /anode|^\+|^a$/i.test(p.label)) || c.pads[1], ca = c.pads.find((p) => p !== an) || c.pads[0];
        const ux = Math.sign(ca.x - an.x) || 1, r = c.circle.r;
        const fx = c.circle.x + ux * r * 0.82;
        out.push(`<path class="silk-o" d="M${f(fx)} ${f(c.circle.y - r * 0.57)} A${f(r)} ${f(r)} 0 1 ${ux > 0 ? 0 : 1} ${f(fx)} ${f(c.circle.y + r * 0.57)} Z" ${S('')}/>`);
        out.push(`<text x="${f(an.x - ux * 1.6)}" y="${f(an.y - 2.4)}" fill="${C.silk}" font-size="1.4" font-weight="700" text-anchor="middle" font-family="${font}">+</text>`);
      } else if (two && c.kind === 'part' && Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y) > 6) {
        // Axial part (resistor): body between the pads, leads to the pads.
        const [a, bb] = two, d = Math.hypot(bb.x - a.x, bb.y - a.y), ux = (bb.x - a.x) / d, uy = (bb.y - a.y) / d;
        const L = Math.min(6.4, d - 3.4), hw = 1.25, mx = (a.x + bb.x) / 2, my = (a.y + bb.y) / 2;
        const p1: [number, number] = [mx - ux * L / 2, my - uy * L / 2], p2: [number, number] = [mx + ux * L / 2, my + uy * L / 2];
        const n = [-uy * hw, ux * hw];
        out.push(`<polygon class="silk-o" points="${poly([[p1[0] + n[0], p1[1] + n[1]], [p2[0] + n[0], p2[1] + n[1]], [p2[0] - n[0], p2[1] - n[1]], [p1[0] - n[0], p1[1] - n[1]]])}" ${S('stroke-linejoin="round"')}/>`);
        out.push(`<line x1="${f(a.x + ux * (a.r + 0.4))}" y1="${f(a.y + uy * (a.r + 0.4))}" x2="${f(p1[0])}" y2="${f(p1[1])}" ${S('')}/><line x1="${f(p2[0])}" y1="${f(p2[1])}" x2="${f(bb.x - ux * (bb.r + 0.4))}" y2="${f(bb.y - uy * (bb.r + 0.4))}" ${S('')}/>`);
      } else {
        out.push(`<polygon class="silk-o" points="${poly(c.outline)}" ${S('stroke-linejoin="round"')}/>`);
        // Pin 1 dot.
        const p1 = c.pads[0];
        if (p1 && c.pads.length > 2) out.push(`<circle cx="${f(p1.x - p1.r - 0.9)}" cy="${f(p1.y - p1.r - 0.9)}" r=".35" fill="${C.silk}"/>`);
      }
    }
    for (const [pi, p] of c.pads.entries()) {
      const t = `<title>${esc(`${c.ref} · ${p.label}${p.net !== null ? ` · net ${b.nets.get(p.net)}` : ''}`)}</title>`;
      const dn = `${p.net !== null ? ` data-net="${p.net}"` : ''} data-pad="${ci}:${pi}"`;
      if (p.square) out.push(`<rect class="cu"${dn} x="${f(p.x - p.r)}" y="${f(p.y - p.r)}" width="${f(p.r * 2)}" height="${f(p.r * 2)}" fill="${C.pad}" stroke="${C.padEdge}" stroke-width=".1">${t}</rect>`);
      else out.push(`<circle class="cu"${dn} cx="${f(p.x)}" cy="${f(p.y)}" r="${f(p.r)}" fill="${C.pad}" stroke="${C.padEdge}" stroke-width=".1">${t}</circle>`);
      out.push(`<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(p.drill / 2)}" fill="${C.drill}" pointer-events="none"/>`);
    }
    out.push('</g>');
  }
  out.push('</g>');
  // Silkscreen text (never mirrored): pin names, designators, values, connector names, title block. Every
  // text is placed where it touches no pad, hole, body outline or other text (as a fab house's silkscreen
  // rules require: ink on a pad does not solder).
  if (side === 'top') {
    type B = { x0: number; y0: number; x1: number; y1: number };
    const taken: B[] = [];
    const hit = (q: B) => taken.some((o) => q.x0 < o.x1 && o.x0 < q.x1 && q.y0 < o.y1 && o.y0 < q.y1);
    const inBoard = (q: B) => q.x0 >= x + 0.8 && q.x1 <= x + w - 0.8 && q.y0 >= y + 0.8 && q.y1 <= y + h - 0.8;
    for (const c of b.comps) for (const p of c.pads) taken.push({ x0: p.x - p.r - 0.35, y0: p.y - p.r - 0.35, x1: p.x + p.r + 0.35, y1: p.y + p.r + 0.35 });
    for (const hl of b.holes) taken.push({ x0: hl.x - 3.3, y0: hl.y - 3.3, x1: hl.x + 3.3, y1: hl.y + 3.3 });
    const width = (t: string, size: number, isMono: boolean) => t.length * size * (isMono ? 0.62 : 0.58);
    /** Text box for a horizontal text at (tx, ty) baseline with an anchor. */
    const hbox = (tx: number, ty: number, tw: number, size: number, anchor: string): B => {
      const xa = anchor === 'middle' ? tx - tw / 2 : anchor === 'end' ? tx - tw : tx;
      return { x0: xa - 0.15, y0: ty - size * 0.82, x1: xa + tw + 0.15, y1: ty + size * 0.22 };
    };
    /** Place a text at the first candidate that is free (or the first one); returns the SVG. */
    const put = (t: string, size: number, opts: { mono?: boolean; bold?: boolean; op?: number }, cands: [number, number, string][]) => {
      const tw = width(t, size, !!opts.mono);
      let pick = cands[0];
      for (const cd of cands) { const q = hbox(cd[0], cd[1], tw, size, cd[2]); if (!hit(q) && inBoard(q)) { pick = cd; break; } }
      taken.push(hbox(pick[0], pick[1], tw, size, pick[2]));
      return `<text x="${f(pick[0])}" y="${f(pick[1])}" fill="${C.silk}" font-size="${size}"${opts.bold ? ' font-weight="700"' : ''}${opts.op ? ` opacity="${opts.op}"` : ''} text-anchor="${pick[2]}" font-family="${opts.mono ? mono : font}">${esc(t)}</text>`;
    };
    const short = (l: string) => l.replace(/^(Pin|Lead)\s*/i, '').split(/[\s/]/)[0].replace(/^GPIO/, 'IO').slice(0, 5).toUpperCase();
    // 1. Pin names (fixed next to their pins).
    for (const c of b.comps) {
      const bx = Math.min(...c.outline.map((p) => p[0])), bx1 = Math.max(...c.outline.map((p) => p[0]));
      const by = Math.min(...c.outline.map((p) => p[1])), by1 = Math.max(...c.outline.map((p) => p[1]));
      const cx = (bx + bx1) / 2, cy = (by + by1) / 2;
      if (c.kind !== 'module' && c.kind !== 'connector') continue;
      const [a0, a1] = [c.pads[0], c.pads[c.pads.length - 1]];
      const connVert = c.kind === 'connector' && Math.abs(a0.x - a1.x) < 0.01;
      const inward = c.kind === 'connector' ? (connVert ? (a0.x < x + w / 2 ? 1 : -1) : (a0.y < y + h / 2 ? 1 : -1)) : 0;
      // The ICSP programming header gets one "ICSP" label, not six pin names.
      const icsp = c.pads.filter((p) => /^ICSP/i.test(p.node.split(':')[1] || ''));
      if (icsp.length) {
        const ix = Math.min(...icsp.map((p) => p.x)), ix1 = Math.max(...icsp.map((p) => p.x)), iy = Math.min(...icsp.map((p) => p.y)), iy1 = Math.max(...icsp.map((p) => p.y));
        out.push(put('ICSP', 0.9, { mono: true }, [[(ix + ix1) / 2, iy - 1.4, 'middle'], [(ix + ix1) / 2, iy1 + 2.1, 'middle'], [ix - 1.6, (iy + iy1) / 2 + 0.3, 'end'], [ix1 + 1.6, (iy + iy1) / 2 + 0.3, 'start']]));
      }
      for (const p of c.pads) {
        if (icsp.includes(p)) continue;
        const lbl = short(p.label), tl = width(lbl, 0.78, true);
        const rowH = c.kind === 'connector' ? !connVert : c.pads.some((q) => q !== p && Math.abs(q.y - p.y) < 0.1 && Math.abs(q.x - p.x) < 2.7);
        if (rowH) {
          // Vertical text above / below a horizontal row of pins, on the inside.
          const dir = c.kind === 'connector' ? inward : p.y < cy ? 1 : -1;
          const y0 = p.y + dir * (p.r + 0.55), y1 = y0 + dir * tl;
          taken.push({ x0: p.x - 0.5, y0: Math.min(y0, y1), x1: p.x + 0.5, y1: Math.max(y0, y1) });
          out.push(`<text transform="translate(${f(p.x + 0.28)} ${f(y0)}) rotate(-90)" fill="${C.silk}" font-size=".78" text-anchor="${dir > 0 ? 'end' : 'start'}" font-family="${mono}">${esc(lbl)}</text>`);
        } else {
          const dir = c.kind === 'connector' ? inward : p.x < cx ? 1 : -1;
          const x0 = p.x + dir * (p.r + 0.5);
          taken.push({ x0: Math.min(x0, x0 + dir * tl), y0: p.y - 0.5, x1: Math.max(x0, x0 + dir * tl), y1: p.y + 0.5 });
          out.push(`<text x="${f(x0)}" y="${f(p.y + 0.28)}" fill="${C.silk}" font-size=".78" text-anchor="${dir > 0 ? 'start' : 'end'}" font-family="${mono}">${esc(lbl)}</text>`);
        }
      }
    }
    // 2. Body outlines are taken too (labels go beside the bodies, not on them).
    for (const c of b.comps) if (c.kind === 'part') {
      const xs = c.outline.map((p) => p[0]), ys = c.outline.map((p) => p[1]);
      taken.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
    }
    // 3. Designators and values.
    for (const c of b.comps) {
      const xs = c.outline.map((p) => p[0]), ys = c.outline.map((p) => p[1]);
      const bx = Math.min(...xs), bx1 = Math.max(...xs), by = Math.min(...ys), by1 = Math.max(...ys), mx = (bx + bx1) / 2, my = (by + by1) / 2;
      if (c.kind === 'module') {
        const rc: [number, number, string][] = [[bx + 1, by - 0.8, 'start']];
        for (let yy = by + 2.2; yy < by1 - 1; yy += 1.27) for (const xx of [bx + 1.2, bx1 - 1.2]) rc.push([xx, yy, xx < mx ? 'start' : 'end']);
        out.push(put(c.ref, 1.4, { mono: true, bold: true }, rc));
        const nm = `${c.name.toUpperCase().slice(0, 30)} · HEADERS`;
        const cands: [number, number, string][] = [];
        for (let yy = by + 3.4; yy < by1 - 1; yy += 1.27) for (const xx of [bx + 1.5, mx, bx1 - 1.5]) cands.push([xx, yy, xx === mx ? 'middle' : xx < mx ? 'start' : 'end']);
        out.push(put(nm, 1.3, { bold: true, op: 0.85 }, cands));
      } else if (c.kind === 'part') {
        out.push(put(c.ref, 1.25, { mono: true, bold: true }, [[bx, by - 0.7, 'start'], [mx, by - 0.7, 'middle'], [bx1 + 0.6, my + 0.45, 'start'], [bx - 0.6, my + 0.45, 'end'], [bx, by1 + 1.6, 'start']]));
        if (c.value) out.push(put(c.value, 1.0, {}, [[bx, by1 + 1.6, 'start'], [mx, by1 + 1.6, 'middle'], [bx1 + 0.6, my + 1.9, 'start'], [bx - 0.6, my + 1.9, 'end'], [bx, by - 2.2, 'start']]));
      } else {
        const [a, bb] = [c.pads[0], c.pads[c.pads.length - 1]];
        const vert = Math.abs(a.x - bb.x) < 0.01;
        const nm = `${c.ref} ${c.name.split(' (')[0].toUpperCase().slice(0, 20)}`;
        const inward = vert ? (a.x < x + w / 2 ? 1 : -1) : (a.y < y + h / 2 ? 1 : -1);
        if (vert) {
          const tl = width(nm, 1.0, false), tx = a.x - inward * 2.6, ty = Math.max(y + tl / 2 + 1, Math.min(y + h - tl / 2 - 1, (a.y + bb.y) / 2));
          taken.push({ x0: tx - 0.6, y0: ty - tl / 2, x1: tx + 0.6, y1: ty + tl / 2 });
          out.push(`<text transform="translate(${f(tx)} ${f(ty)}) rotate(-90)" fill="${C.silk}" font-size="1.0" text-anchor="middle" font-family="${font}">${esc(nm)}</text>`);
        } else out.push(put(nm, 1.0, {}, [[(a.x + bb.x) / 2, a.y - inward * 2.4 + 0.35, 'middle'], [(a.x + bb.x) / 2, a.y + inward * 4.6, 'middle']]));
      }
    }
    // 4. Title block: the first free place, bottom first.
    const title = b.title.toUpperCase().slice(0, 34), rev = `REV A · 2 LAYERS · 1.6 mm FR4 · ${f(w).toFixed(1)} × ${f(h).toFixed(1)} mm`;
    const scan = (anchor: string): [number, number, string][] => {
      const c: [number, number, string][] = [];
      for (let yy = y + h - 2.2; yy > y + 3; yy -= 1.27) for (let k = 0; k <= 12; k++) { const xx = anchor === 'start' ? x + 7.2 + k * 2.54 : x + w - 7.2 - k * 2.54; c.push([xx, yy, anchor]); }
      return c;
    };
    out.push(put(title, 1.7, { bold: true }, scan('start')));
    out.push(put(rev, 1.05, {}, scan('end')));
  }
  // Unrouted connections (ratsnest).
  for (const u of b.unrouted) out.push(`<line x1="${f(u.a[0])}" y1="${f(u.a[1])}" x2="${f(u.b[0])}" y2="${f(u.b[1])}" stroke="#fff" stroke-width=".2" stroke-dasharray=".8 .5"/>`);
  const defs = R ? `<defs><linearGradient id="pcb-sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".07"/><stop offset=".5" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity=".12"/></linearGradient></defs>` : '';
  return defs + out.join('');
}

interface Options { host: HTMLElement; store: any; world: any; toast?: (m: string, l?: string) => void; getSelection: () => any; onSelect: (sel: any) => void; editStore?: any }

export function createPcbView({ host, store, world, toast, getSelection, onSelect, editStore }: Options) {
  if (!document.getElementById('pcb-css')) { const st = document.createElement('style'); st.id = 'pcb-css'; st.textContent = CSS; document.head.append(st); }
  const el = document.createElement('div');
  el.id = 'pcbview';
  el.hidden = true;
  el.innerHTML = `<div class="bb-bar"><span class="bb-title">${icon('chip', 15)}</span><span class="seg"><button data-a="mode-auto" class="on" title="The board made from your circuit, routed automatically">Auto</button><button data-a="mode-custom" title="Design your own board: place, route, DRC, testing, fab files">Custom design</button></span><span class="bb-info"></span><span class="sp"></span>
    <span class="seg"><button data-a="real" class="on" title="Green solder mask, gold pads, white silkscreen">Realistic</button><button data-a="layers" title="Layer colours: red top copper, blue bottom copper">Layers</button></span>
    <span class="seg"><button data-a="top" class="on">Top</button><button data-a="bottom">Bottom</button></span>
    <button data-a="fit" title="Fit the board">Fit</button>
    <button data-a="svg" title="Download the board picture (SVG)">SVG</button>
    <button data-a="gerber" title="Gerber + drill files for a PCB factory (zip)">Gerber</button></div>
    <svg xmlns="${NS}" class="pcb-svg"><g class="cam"></g></svg>`;
  host.append(el);
  // Custom design mode: the PCB editor, in place of the automatic board.
  const editor = createPcbEditor({ host: el, store: editStore || store, circuit: store, world, toast });
  let mode: 'auto' | 'custom' = 'auto';
  const setMode = (m: 'auto' | 'custom') => {
    mode = m;
    el.querySelectorAll('[data-a="mode-auto"],[data-a="mode-custom"]').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.a === `mode-${m}`));
    (el.querySelector('svg.pcb-svg') as SVGSVGElement).style.display = m === 'auto' ? 'block' : 'none';
    el.querySelectorAll('.bb-bar .seg:not(:first-of-type), .bb-bar [data-a="fit"], .bb-bar [data-a="svg"], .bb-bar [data-a="gerber"], .bb-bar .bb-info').forEach((b) => { (b as HTMLElement).style.display = m === 'auto' ? '' : 'none'; });
    if (m === 'custom') editor.show(); else { editor.hide(); fitted = false; render(); }
  };
  const svg = el.querySelector('svg.pcb-svg') as SVGSVGElement, cam = el.querySelector('.cam') as SVGGElement, info = el.querySelector('.bb-info') as HTMLElement;
  let style: Style = 'real', side: Side = 'top';
  let view = { k: 4, x: 0, y: 0 }, fitted = false, userMoved = false, raf = 0;
  let drag: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null;
  let cache: { sig: string; board: Board } | null = null;
  let pending = false;
  const sigOf = () => JSON.stringify([Object.values(store.state.parts).map((p: any) => [p.id, p.type, Math.round(p.x * 10), Math.round(p.z * 10), p.rot]), Object.values(store.state.wires).map((w: any) => [w.a, w.b])]);
  const board = () => {
    const sig = sigOf();
    if (!cache || cache.sig !== sig) cache = { sig, board: makeBoard(store.state, world) };
    return cache.board;
  };
  const apply = () => cam.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
  const fit = (b: Board) => {
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const pad = 28;
    const k = Math.min((r.width - pad * 2) / b.w, (r.height - pad * 2) / b.h);
    view = { k, x: r.width / 2 - (b.x + b.w / 2) * k, y: r.height / 2 - (b.y + b.h / 2) * k };
    fitted = true;
  };
  const selected = () => { const s = getSelection(); return new Set<string>(!s ? [] : s.kind === 'multi' ? s.parts : [s.id]); };
  function render() {
    if (el.hidden) return;
    // A new circuit: say that the board is being routed, then route it (a moment for large boards).
    if (!cache || cache.sig !== sigOf()) {
      if (!pending) { pending = true; info.textContent = 'Placing and routing the board…'; setTimeout(() => { pending = false; try { board(); } catch (e) { console.error(e); } render(); }, 30); }
      return;
    }
    let b: Board;
    try { b = board(); } catch (e) { console.error(e); info.textContent = 'The board could not be made from this circuit.'; return; }
    cam.innerHTML = pcbSvg(b, style, side, selected());
    if (!fitted || !userMoved) fit(b);
    apply();
    const errs = drc(b);
    const n = b.comps.length;
    info.innerHTML = n
      ? `${b.w.toFixed(1)} × ${b.h.toFixed(1)} mm · 2 layers · ${n} footprints · ${b.tracks.length} tracks · ${b.vias.length} vias · ${errs.length ? `<span class="bad">DRC: ${errs.length} problem${errs.length > 1 ? 's' : ''} (${esc(errs[0].text)})</span>` : '<span class="ok">DRC: no errors, all connections routed</span>'}`
      : 'PCB · place parts on the bench to make a board';
  }
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const k = Math.min(120, Math.max(0.5, view.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    view = { k, x: mx - ((mx - view.x) / view.k) * k, y: my - ((my - view.y) / view.k) * k };
    userMoved = true;
    apply();
  }, { passive: false });
  svg.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }; svg.classList.add('drag'); try { svg.setPointerCapture(e.pointerId); } catch { /* synthetic */ } });
  let hotNet: string | null = null;
  const hot = (n: string | null) => {
    if (n === hotNet) return;
    cam.querySelectorAll('.cu.hot').forEach((q) => q.classList.remove('hot'));
    hotNet = n;
    if (n) cam.querySelectorAll(`.cu[data-net="${n}"]`).forEach((q) => q.classList.add('hot'));
  };
  svg.addEventListener('pointermove', (e) => { if (!drag) { hot((e.target as Element).closest?.('[data-net]')?.getAttribute('data-net') || null); return; } if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 3) { drag.moved = true; userMoved = true; } view.x = drag.vx + e.clientX - drag.x; view.y = drag.vy + e.clientY - drag.y; apply(); });
  svg.addEventListener('pointerup', (e) => {
    svg.classList.remove('drag');
    const moved = drag?.moved;
    drag = null;
    if (moved) return;
    const p = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-part]')?.getAttribute('data-part');
    onSelect(p ? { kind: 'part', id: p } : null);
  });
  const download = (name: string, blob: Blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500); };
  const fileBase = () => (store.state.name || 'board').replace(/[^\w-]+/g, '_');
  el.querySelector('.bb-bar')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    const a = btn?.dataset.a;
    if (!a) return;
    if (a === 'mode-auto' || a === 'mode-custom') { setMode(a === 'mode-auto' ? 'auto' : 'custom'); return; }
    if (a === 'real' || a === 'layers') { style = a === 'real' ? 'real' : 'layers'; el.querySelectorAll('[data-a="real"],[data-a="layers"]').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.a === a)); render(); }
    else if (a === 'top' || a === 'bottom') { side = a; el.querySelectorAll('[data-a="top"],[data-a="bottom"]').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.a === a)); render(); }
    else if (a === 'fit') { fitted = false; userMoved = false; render(); }
    else if (a === 'svg') {
      const b = board(), pad = 4;
      const txt = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="${NS}" viewBox="${f(b.x - pad)} ${f(b.y - pad)} ${f(b.w + 2 * pad)} ${f(b.h + 2 * pad)}" width="${Math.round((b.w + 2 * pad) * 8)}" height="${Math.round((b.h + 2 * pad) * 8)}"><rect x="${f(b.x - pad)}" y="${f(b.y - pad)}" width="${f(b.w + 2 * pad)}" height="${f(b.h + 2 * pad)}" fill="#15181c"/>${pcbSvg(b, style, side)}</svg>`;
      download(`${fileBase()}-pcb-${side}.svg`, new Blob([txt], { type: 'image/svg+xml' }));
      toast?.('PCB picture saved as SVG.');
    } else if (a === 'gerber') {
      const b = board();
      const errs = drc(b);
      download(`${fileBase()}-gerber.zip`, new Blob([gerberZip(b, fileBase())], { type: 'application/zip' }));
      toast?.(errs.length ? `Gerber files saved, but the DRC reports ${errs.length} problem(s): check the board first.` : 'Gerber + drill files saved (zip): top / bottom copper, solder mask, silkscreen, outline, drill. Upload the zip to a PCB factory.', errs.length ? 'warn' : undefined);
    }
  });
  new ResizeObserver(() => { if (el.hidden) return; if (!userMoved) fitted = false; render(); }).observe(svg);
  return {
    el,
    get open() { return !el.hidden; },
    show() { el.hidden = false; fitted = false; userMoved = false; if (mode === 'custom') editor.show(); requestAnimationFrame(() => render()); },
    hide() { el.hidden = true; editor.hide(); },
    refresh() { if (el.hidden || raf) return; raf = requestAnimationFrame(() => { raf = 0; if (mode === 'auto') render(); }); },
    setMode,
    editor,
    board,
  };
}
