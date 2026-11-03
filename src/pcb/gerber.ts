// Manufacturing files of a board: Gerber RS-274X (X2 file attributes) for both copper layers, solder masks,
// top silkscreen and the board outline, plus an Excellon drill file, packed in a zip (stored, no compression).
// Units mm, coordinates 4.6, y up (Gerber convention: the board's y is flipped).
import type { Board } from './pcb.ts';

const N = (v: number) => Math.round(v * 1e6).toString();
const MASK_EXP = 0.05;   // solder-mask opening larger than the pad

function gerber(b: Board, func: string, body: (ap: (shape: string) => string, out: string[], X: (x: number) => string, Y: (y: number) => string) => void) {
  const out: string[] = [];
  const aps = new Map<string, string>();
  let next = 10;
  const ap = (shape: string) => { if (!aps.has(shape)) aps.set(shape, `D${next++}`); return aps.get(shape)!; };
  const X = (x: number) => N(x - b.x), Y = (y: number) => N(b.y + b.h - y);
  const draw: string[] = [];
  body(ap, draw, X, Y);
  out.push('%TF.GenerationSoftware,OpenBench,PCB,1.0*%', `%TF.FileFunction,${func}*%`, '%FSLAX46Y46*%', '%MOMM*%', '%LPD*%');
  for (const [shape, d] of aps) out.push(`%AD${d}${shape}*%`);
  out.push(...draw, 'M02*');
  return out.join('\n') + '\n';
}

const copper = (b: Board, layer: 0 | 1) => gerber(b, `Copper,L${layer + 1},${layer ? 'Bot' : 'Top'}`, (ap, o, X, Y) => {
  for (const t of b.tracks.filter((q) => q.layer === layer)) {
    o.push(`${ap(`C,${t.w.toFixed(3)}`)}*`);
    t.pts.forEach((p, i) => o.push(`X${X(p[0])}Y${Y(p[1])}${i ? 'D01' : 'D02'}*`));
  }
  for (const c of b.comps) for (const p of c.pads) { o.push(`${ap(p.square ? `R,${(p.r * 2).toFixed(3)}X${(p.r * 2).toFixed(3)}` : `C,${(p.r * 2).toFixed(3)}`)}*`); o.push(`X${X(p.x)}Y${Y(p.y)}D03*`); }
  for (const v of b.vias) { o.push(`${ap('C,0.900')}*`); o.push(`X${X(v.x)}Y${Y(v.y)}D03*`); }
  for (const h of b.holes) { o.push(`${ap('C,5.800')}*`); o.push(`X${X(h.x)}Y${Y(h.y)}D03*`); }
});
const mask = (b: Board, top: boolean) => gerber(b, `Soldermask,${top ? 'Top' : 'Bot'}`, (ap, o, X, Y) => {
  for (const c of b.comps) for (const p of c.pads) { const d = (p.r + MASK_EXP) * 2; o.push(`${ap(p.square ? `R,${d.toFixed(3)}X${d.toFixed(3)}` : `C,${d.toFixed(3)}`)}*`); o.push(`X${X(p.x)}Y${Y(p.y)}D03*`); }
  for (const h of b.holes) { o.push(`${ap('C,5.900')}*`); o.push(`X${X(h.x)}Y${Y(h.y)}D03*`); }
});
const silk = (b: Board) => gerber(b, 'Legend,Top', (ap, o, X, Y) => {
  o.push(`${ap('C,0.150')}*`);
  for (const c of b.comps) {
    if (c.circle) {
      // Circle as 36 segments.
      for (let i = 0; i <= 36; i++) { const a = (i / 36) * Math.PI * 2; o.push(`X${X(c.circle.x + Math.cos(a) * c.circle.r)}Y${Y(c.circle.y + Math.sin(a) * c.circle.r)}${i ? 'D01' : 'D02'}*`); }
      continue;
    }
    const pts = [...c.outline, c.outline[0]];
    pts.forEach((p, i) => o.push(`X${X(p[0])}Y${Y(p[1])}${i ? 'D01' : 'D02'}*`));
  }
});
const outline = (b: Board) => gerber(b, 'Profile,NP', (ap, o, X, Y) => {
  o.push(`${ap('C,0.100')}*`);
  const pts: [number, number][] = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h], [b.x, b.y]];
  pts.forEach((p, i) => o.push(`X${X(p[0])}Y${Y(p[1])}${i ? 'D01' : 'D02'}*`));
});
function drill(b: Board) {
  const tools = new Map<string, [number, number][]>();
  const add = (d: number, x: number, y: number) => { const k = d.toFixed(2); if (!tools.has(k)) tools.set(k, []); tools.get(k)!.push([x, y]); };
  for (const c of b.comps) for (const p of c.pads) add(p.drill, p.x, p.y);
  for (const v of b.vias) add(0.3, v.x, v.y);
  for (const h of b.holes) add(h.r * 2, h.x, h.y);
  const out = ['M48', '; OpenBench drill file, plated through holes', 'METRIC,TZ', 'FMAT,2'];
  const ids = [...tools.keys()];
  ids.forEach((d, i) => out.push(`T${i + 1}C${d}`));
  out.push('%', 'G90', 'G05');
  ids.forEach((d, i) => { out.push(`T${i + 1}`); for (const [x, y] of tools.get(d)!) out.push(`X${(x - b.x).toFixed(3)}Y${(b.y + b.h - y).toFixed(3)}`); });
  out.push('T0', 'M30');
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------- zip (stored)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (d: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files: { name: string; text: string }[]) {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 0, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((s, a) => s + a.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(e.buffer)];
  const out = new Uint8Array(all.reduce((s, a) => s + a.length, 0));
  let k = 0;
  for (const a of all) { out.set(a, k); k += a.length; }
  return out;
}

/** The zip a PCB factory accepts (KiCad-style file names). */
export function gerberZip(b: Board, base: string) {
  return zip([
    { name: `${base}-F_Cu.gtl`, text: copper(b, 0) },
    { name: `${base}-B_Cu.gbl`, text: copper(b, 1) },
    { name: `${base}-F_Mask.gts`, text: mask(b, true) },
    { name: `${base}-B_Mask.gbs`, text: mask(b, false) },
    { name: `${base}-F_Silkscreen.gto`, text: silk(b) },
    { name: `${base}-Edge_Cuts.gm1`, text: outline(b) },
    { name: `${base}.drl`, text: drill(b) },
  ]);
}
