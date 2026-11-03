// PartKit: builds boards and modules in the clean pastel style of the Uno model.
// Author in board millimetres (see geom.js); the kit handles PCB + silkscreen, headers, chip packages,
// SMD parts, label decals, status LEDs and mounting (flat or vertical).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { canvasTexture, text as drawText } from '../../render/textures.ts';
import { PITCH } from './geom.js';

const std = (color, roughness = 0.55, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
/** Real solder mask is deep and saturated: pull light pastel board colours down to it. */
export function solderMask(color) {
  const c = new THREE.Color(color), h = {};
  c.getHSL(h, THREE.SRGBColorSpace);
  if (h.l > 0.4 && h.s > 0.12) c.setHSL(h.h, Math.min(1, h.s * 1.2), 0.27 + (h.l - 0.4) * 0.3, THREE.SRGBColorSpace);
  return `#${c.getHexString()}`;
}
const texCache = new Map();   // silkscreen / label textures shared by every instance of a part type
const cachedTexture = (key, make) => { if (!key) return make(); if (!texCache.has(key)) texCache.set(key, make()); return texCache.get(key); };

/** Shared kit materials (pastel, soft). */
export const KM = {
  header: std(0x2c2f33, 0.6), chip: std(0x34373b, 0.55), dark: std(0x2a2c2f, 0.55), black: std(0x222326, 0.5),
  lightGray: std(0xd9dcdf, 0.5), midGray: std(0xb9bdc2, 0.5), white: std(0xf4f5f6, 0.5), cream: std(0xeee6d2, 0.6),
  pin: std(0xcfd3d7, 0.3, 0.8), gold: std(0xd9b45a, 0.3, 0.9), tin: std(0xd9dde2, 0.28, 1.0), steel: std(0xc8ccd0, 0.35, 0.9),
  beige: std(0xd9c8a4, 0.55), capSide: std(0x3a3d41, 0.5), red: std(0xe86f5a, 0.45), blue: std(0x4f7fc4, 0.5),
  yellow: std(0xf2c94c, 0.5), green: std(0x5aa36b, 0.5), orange: std(0xe8954a, 0.5), copper: std(0xc98a5a, 0.35, 0.8),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transmission: 0.9, thickness: 1, transparent: true, opacity: 0.6 }),
};

/** Silkscreen drawing helper bound to board coordinates. */
function painter(ctx, spec, PX) {
  const px = (bx, by) => [bx * PX, (spec.d - by) * PX];
  return {
    px, PX, ctx,
    text(s, bx, by, size, opts = {}) { drawText(ctx, s, ...px(bx, by), size * PX, { color: spec.silk || '#ffffff', weight: 700, ...opts }); },
    line(pts, width = 0.2, color = spec.silk || '#fff') {
      ctx.strokeStyle = color; ctx.lineWidth = width * PX; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(...px(x, y)) : ctx.moveTo(...px(x, y)))); ctx.stroke();
    },
    rect(bx, by, w, h, { fill, stroke, width = 0.18 } = {}) {
      const [x, y] = px(bx, by + h);
      if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w * PX, h * PX); }
      if (stroke || !fill) { ctx.strokeStyle = stroke || spec.silk || '#fff'; ctx.lineWidth = width * PX; ctx.strokeRect(x, y, w * PX, h * PX); }
    },
    circle(bx, by, r, { fill, stroke, width = 0.18 } = {}) {
      ctx.beginPath(); ctx.arc(...px(bx, by), r * PX, 0, Math.PI * 2);
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width * PX; ctx.stroke(); }
    },
    trace(pts, width = 0.25) { this.line(pts, width, spec.trace || 'rgba(255,255,255,0.2)'); },
  };
}

export class PartKit {
  /**
   * spec: { w, d, t?, color, edge?, silk?, trace?, outline?: [[bx,by]...], corner?: mm, holes?: [[bx,by,r,'gold'|'plain']],
   *         mount?: 'flat'|'vertical', lift?, origin?: [bx,by], px?, draw?(P) }
   */
  constructor(spec) {
    this.spec = { t: 1.6, ...spec };
    this.b = new MeshBuilder();
    this.extras = [];
    this.leds = {};
    this.features = [];   // labelled sub-components (USB port, chip, crystal …) for anatomy callouts
    this.inner = new THREE.Group();
    const s = this.spec;
    this.ox = s.origin?.[0] ?? s.w / 2;
    this.oy = s.mount === 'vertical' ? 0 : (s.origin?.[1] ?? s.d / 2);
  }

  /** Record a labelled sub-component at board coords (h = height above the PCB top) for anatomy callouts. */
  feature(kind, label, bx, by, h = 1.5, desc = '') {
    const [x, z] = this.P(bx, by);
    this.features.push({ kind, label, desc, p: [x, this.T + h, z] });
  }

  /** Is (bx, by) the first pin of one of the spec's plug-in (lead) header rows? */
  isLeadRow(bx, by) { return (this.spec.headers || []).some((h) => h.kind === 'lead' && Math.abs(h.bx - bx) < 0.3 && Math.abs(h.by - by) < 0.3); }

  /** Inner (flat) frame position for board coords; y measured from the PCB bottom face. */
  P(bx, by) { return [bx - this.ox, -(by - this.oy)]; }
  get T() { return this.spec.t; }

  pcb() {
    const s = this.spec;
    const PX = s.px ?? 24;
    const shape = new THREE.Shape();
    if (s.outline) s.outline.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
    else {
      const r = s.corner ?? 1;
      shape.moveTo(r, 0); shape.lineTo(s.w - r, 0); shape.quadraticCurveTo(s.w, 0, s.w, r);
      shape.lineTo(s.w, s.d - r); shape.quadraticCurveTo(s.w, s.d, s.w - r, s.d);
      shape.lineTo(r, s.d); shape.quadraticCurveTo(0, s.d, 0, s.d - r); shape.lineTo(0, r); shape.quadraticCurveTo(0, 0, r, 0);
    }
    for (const [hx, hy, hr = 1.6, style] of s.holes || []) {
      if (style === 'gold') continue;   // gold rings are drawn, not cut
      const path = new THREE.Path();
      path.absarc(hx, hy, hr, 0, Math.PI * 2, true);
      shape.holes.push(path);
    }
    const g = new THREE.ExtrudeGeometry(shape, { depth: s.t, bevelEnabled: false, curveSegments: 20 });
    g.rotateX(-Math.PI / 2).translate(-this.ox, 0, this.oy);
    const tex = cachedTexture(s.key && `pcb:${s.key}`, () => canvasTexture(s.w * PX, s.d * PX, (ctx, w, h) => {
      ctx.fillStyle = solderMask(s.color); ctx.fillRect(0, 0, w, h);
      const P = painter(ctx, s, PX);
      s.draw?.(P);
      for (const [hx, hy, hr = 1.6, style] of s.holes || []) {
        if (style === 'gold') { P.circle(hx, hy, hr + 1.4, { fill: '#d6b35c' }); P.circle(hx, hy, hr, { fill: '#26282b' }); }
        else if (style !== 'cut') P.circle(hx, hy, hr + 0.9, { fill: '#d4d8dc' });
      }
    }));
    tex.repeat.set(1 / s.w, 1 / s.d);
    const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62 });
    // Board edges show the pale glass-fibre (FR-4) core, as on a real PCB.
    const side = std(s.edge ?? 0xd9cba4, 0.75);
    const mesh = new THREE.Mesh(g, [top, side]);
    mesh.castShadow = mesh.receiveShadow = true;
    this.inner.add(mesh);
    for (const [hx, hy, hr = 1.6, style] of s.holes || []) {
      if (style !== 'gold') continue;
      const [x, z] = this.P(hx, hy);
      this.b.add(new THREE.RingGeometry(hr, hr + 1.4, 32).rotateX(-Math.PI / 2), KM.gold, mat(x, s.t + 0.03, z));
    }
    return this;
  }

  // ---------- primitives (y0 = bottom height above PCB bottom; defaults to the PCB top) ----------
  box(w, h, d, material, bx, by, { y0 = this.T, ry = 0, round = 0 } = {}) {
    const [x, z] = this.P(bx, by);
    const geo = round ? new RoundedBoxGeometry(w, h, d, 2, round) : new THREE.BoxGeometry(w, h, d);
    this.b.add(geo, material, mat(x, y0 + h / 2, z, 0, ry, 0));
    return this;
  }

  cyl(r, h, material, bx, by, { y0 = this.T, segments = 32, rTop } = {}) {
    const [x, z] = this.P(bx, by);
    this.b.add(new THREE.CylinderGeometry(rTop ?? r, r, h, segments), material, mat(x, y0 + h / 2, z));
    return this;
  }

  geo(geometry, material, bx, by, y, rx = 0, ry = 0, rz = 0) {
    const [x, z] = this.P(bx, by);
    this.b.add(geometry, material, mat(x, y, z, rx, ry, rz));
    return this;
  }

  /** Flat text/graphics label lying on a surface at height y. */
  decal(w, h, draw, bx, by, y, { ry = 0, pxPerMm = 40, key } = {}) {
    const tex = cachedTexture(key, () => canvasTexture(w * pxPerMm, h * pxPerMm, (ctx, cw, ch) => { ctx.clearRect(0, 0, cw, ch); draw(ctx, cw, ch); }));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, transparent: true }));
    const [x, z] = this.P(bx, by);
    m.position.set(x, y + 0.02, z);
    m.rotation.y = ry;
    m.receiveShadow = true;
    this.inner.add(m);
    return m;
  }

  /** Vertical label on a face (plane facing +Z in the inner frame, i.e. toward the board's bottom edge). */
  faceDecal(w, h, draw, bx, by, y, { ry = 0, pxPerMm = 40, key } = {}) {
    const tex = cachedTexture(key, () => canvasTexture(w * pxPerMm, h * pxPerMm, (ctx, cw, ch) => { ctx.clearRect(0, 0, cw, ch); draw(ctx, cw, ch); }));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, transparent: true }));
    const [x, z] = this.P(bx, by);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    this.inner.add(m);
    return m;
  }

  // ---------- headers ----------
  /**
   * Pin header strip.
   * opts: { dir: 'x'|'y', type: 'male'|'female', pins: 'up'|'down'|'both'|'edge', color }
   *   male up   -> pins stick up above the plastic (wire with female jumpers)
   *   male down -> pins go through the board and down (plug into a breadboard)
   *   edge      -> pins extend in-plane past the board edge (vertical modules)
   */
  header(n, bx, by, { dir = 'x', type = 'male', pins = 'up', rows = 1, plastic = KM.header, height = 8.5, pinMat = KM.gold, auto = false } = {}) {
    // With a header mode chosen in Properties (pins up / down / none), the plug-in leg rows are drawn by
    // build() in that mode; the model's own calls for those rows are skipped.
    if (!auto && this.spec.headerMode && type === 'male' && (pins === 'down' || pins === 'up') && this.isLeadRow(bx, by)) return this;
    const T = this.T;
    const len = n * PITCH;
    const across = rows * PITCH;
    const cx = bx + (dir === 'x' ? (n - 1) * PITCH / 2 : (rows - 1) * PITCH / 2);
    const cy = by - (dir === 'y' ? (n - 1) * PITCH / 2 : (rows - 1) * PITCH / 2);
    const [x, z] = this.P(cx, cy);
    const bw = dir === 'x' ? len : across, bd = dir === 'x' ? across : len;
    const each = (fn) => {
      for (let i = 0; i < n; i++) for (let r = 0; r < rows; r++) {
        const pbx = bx + (dir === 'x' ? i * PITCH : r * PITCH);
        const pby = by - (dir === 'y' ? i * PITCH : r * PITCH);
        fn(...this.P(pbx, pby));
      }
    };
    if (type === 'female') {
      const top = new THREE.MeshStandardMaterial({ map: holeTexture(n, rows, dir), roughness: 0.6 });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(bw, height, bd), [plastic, plastic, top, plastic, plastic, plastic]);
      mesh.position.set(x, T + height / 2, z);
      mesh.castShadow = mesh.receiveShadow = true;
      this.inner.add(mesh);
      return this;
    }
    if (pins === 'edge') {
      // Right-angle-free edge header for vertical modules: plastic at the edge, pins continue in-plane.
      this.b.box(bw, T + 1.0, 2.5, plastic, mat(x, T / 2, z + 1.25 + 0.2));
      each((px, pz) => this.b.box(0.64, 0.64, 9, pinMat, mat(px, T / 2, pz + 4.5)));
      return this;
    }
    // Pins up / both: the plastic body sits on the board. Pins down: the body is under the board and only the
    // soldered pin tips show on top.
    if (pins !== 'down') this.b.box(bw, 2.5, bd, plastic, mat(x, T + 1.25, z));
    each((px, pz) => {
      if (pins === 'down') this.b.box(0.64, 1.1, 0.64, pinMat, mat(px, T + 0.55, pz));
      if (pins === 'up' || pins === 'both') this.b.box(0.64, 6.1, 0.64, pinMat, mat(px, T + 2.5 + 3.05, pz));
      if (pins === 'down' || pins === 'both') this.b.box(0.64, (this.spec.lift ?? 0) + 3.0, 0.64, pinMat, mat(px, -((this.spec.lift ?? 0) + 3.0) / 2 + 0.01, pz));
    });
    if (pins === 'down') {
      // Plastic spacer under the board (standard 2.5 mm header body below the PCB).
      const lift = this.spec.lift ?? 0;
      if (lift > 0.5) this.b.box(bw, Math.min(lift, 2.5), bd, plastic, mat(x, -Math.min(lift, 2.5) / 2, z));
    }
    return this;
  }

  /** Screw terminal block (blue/green) with n positions at 5.08 mm pitch. */
  screwTerminal(n, bx, by, { dir = 'x', color = 0x2f78c8, pitch = 5.08 } = {}) {
    this.feature('terminal', 'Screw terminal', bx + (dir === 'x' ? (n - 1) * pitch / 2 : 0), by - (dir === 'y' ? (n - 1) * pitch / 2 : 0), 9, 'Clamp bare wires here: loosen the screw, insert the wire, tighten.');
    const body = std(color, 0.5);
    for (let i = 0; i < n; i++) {
      const pbx = bx + (dir === 'x' ? i * pitch : 0), pby = by - (dir === 'y' ? i * pitch : 0);
      const [x, z] = this.P(pbx, pby);
      this.b.add(new RoundedBoxGeometry(dir === 'x' ? pitch - 0.1 : 7.6, 9.5, dir === 'x' ? 7.6 : pitch - 0.1, 2, 0.5), body, mat(x, this.T + 4.75, z));
      this.b.cylinder(1.6, 1.6, 0.6, KM.steel, mat(x, this.T + 9.6, z + (dir === 'x' ? 1.4 : 0)), 20);
      this.b.box(2.6, 0.25, 0.5, KM.dark, mat(x, this.T + 9.95, z + (dir === 'x' ? 1.4 : 0)));
      this.b.box(3.2, 3.2, 0.3, KM.black, mat(x, this.T + 3.2, z - (dir === 'x' ? 3.85 : 0)));
    }
    return this;
  }

  // ---------- packages ----------
  /** DIP chip lying on the PCB (legs to the board). Length runs along x unless ry is set. */
  dip(n, bx, by, lines = [], { ry = 0, socket = false } = {}) {
    this.feature('chip', lines[0] || 'IC', bx, by, 3.6);
    const len = (n / 2) * PITCH + 0.6, w = 6.4, h = 3.4;
    const [x, z] = this.P(bx, by);
    const base = this.T + (socket ? 2.2 : 0.6);
    if (socket) this.b.box(len + 1.6, 2.2, w + 3.2, KM.dark, mat(x, this.T + 1.1, z, 0, ry, 0));
    this.b.add(new RoundedBoxGeometry(len, h, w, 2, 0.3), KM.chip, mat(x, base + h / 2, z, 0, ry, 0));
    const c = Math.cos(ry), s = Math.sin(ry);
    for (let i = 0; i < n / 2; i++) {
      const lx = -((n / 2 - 1) * PITCH) / 2 + i * PITCH;
      for (const side of [-1, 1]) {
        const lz = side * (w / 2 + 0.5);
        const rx = x + lx * c + lz * s, rz = z - lx * s + lz * c;
        this.b.box(0.5, 0.3, 1.2, KM.pin, mat(rx, base + 1.2, rz, 0, ry, 0));
        const ox = side * 0.6;
        this.b.box(0.5, base + 1.2 - this.T, 0.3, KM.pin, mat(rx + ox * s, this.T + (base + 1.2 - this.T) / 2, rz + ox * c, 0, ry, 0));
      }
    }
    this.chipLabel(len - 1, w - 0.8, bx, by, base + h, lines, ry, true);
    return this;
  }

  /** SOIC / TSSOP gull-wing package. */
  soic(n, bx, by, lines = [], { ry = 0, pitch = 1.27, w = 3.9 } = {}) {
    if (lines[0]) this.feature('chip', lines[0], bx, by, 1.6);
    const len = (n / 2) * pitch + 0.4, h = 1.5;
    const [x, z] = this.P(bx, by);
    this.b.add(new RoundedBoxGeometry(len, h, w, 2, 0.2), KM.chip, mat(x, this.T + 0.15 + h / 2, z, 0, ry, 0));
    const c = Math.cos(ry), s = Math.sin(ry);
    for (let i = 0; i < n / 2; i++) {
      const lx = -((n / 2 - 1) * pitch) / 2 + i * pitch;
      for (const side of [-1, 1]) {
        const lz = side * (w / 2 + 0.55);
        this.b.box(0.42, 0.25, 1.1, KM.pin, mat(x + lx * c + lz * s, this.T + 0.12, z - lx * s + lz * c, 0, ry, 0));
      }
    }
    this.chipLabel(len - 0.4, w - 0.6, bx, by, this.T + 0.15 + h, lines, ry, true);
    return this;
  }

  /** Square QFN/TQFP. */
  quad(size, bx, by, lines = [], { ry = 0, legs = 0, h = 1.0 } = {}) {
    if (lines[0]) this.feature('chip', lines[0], bx, by, h + 0.1);
    const [x, z] = this.P(bx, by);
    this.b.add(new RoundedBoxGeometry(size, h, size, 2, 0.15), KM.chip, mat(x, this.T + h / 2, z, 0, ry, 0));
    if (legs) {
      const c = Math.cos(ry), s = Math.sin(ry);
      const step = (size - 1) / legs;
      for (let i = 0; i < legs; i++) {
        const o = -size / 2 + 0.5 + step * (i + 0.5);
        for (const [lx, lz, along] of [[o, size / 2 + 0.5, 0], [o, -size / 2 - 0.5, 0], [size / 2 + 0.5, o, 1], [-size / 2 - 0.5, o, 1]]) {
          this.b.box(along ? 1 : 0.25, 0.2, along ? 0.25 : 1, KM.pin, mat(x + lx * c + lz * s, this.T + 0.1, z - lx * s + lz * c, 0, ry, 0));
        }
      }
    }
    this.chipLabel(size - 0.6, size - 0.6, bx, by, this.T + h, lines, ry, false);
    return this;
  }

  chipLabel(w, h, bx, by, y, lines, ry, notch) {
    if (!lines.length && !notch) return;
    this.decal(w, h, (ctx, cw, ch) => {
      if (notch) {
        ctx.fillStyle = '#26282b';
        ctx.beginPath(); ctx.arc(0, ch / 2, ch * 0.14, -Math.PI / 2, Math.PI / 2); ctx.fill();
        ctx.beginPath(); ctx.arc(cw * 0.06, ch * 0.75, ch * 0.07, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = '#9da1a6'; ctx.beginPath(); ctx.arc(cw * 0.13, ch * 0.13, ch * 0.05, 0, Math.PI * 2); ctx.fill();
      }
      const size = Math.min(ch * (lines.length > 1 ? 0.24 : 0.32), (cw * 1.5) / Math.max(4, ...lines.map((l) => l.length)));
      lines.forEach((l, i) => drawText(ctx, l, cw / 2, ch * (lines.length === 1 ? 0.5 : 0.36 + i * 0.3), i ? size * 0.72 : size, { color: i ? '#a6aaaf' : '#c9ccd0', weight: i ? 500 : 650 }));
    }, bx, by, y, { ry, key: `chip:${lines.join('|')}:${w.toFixed(2)}x${h.toFixed(2)}:${notch}` });
  }

  /** Small SMD part: 'R' resistor/cap (beige), 'C' (tan), 'D' diode, 'Q' SOT-23, 'X' crystal, 'L' inductor. */
  smd(kind, bx, by, rot = 0) {
    const [x, z] = this.P(bx, by);
    const r = rot * Math.PI / 2;
    const T = this.T;
    const ends = (len, w, h) => { for (const s of [-1, 1]) this.b.box(0.32, h + 0.02, w + 0.02, KM.pin, mat(x + (rot ? 0 : s * (len / 2 - 0.16)), T + h / 2, z + (rot ? s * (len / 2 - 0.16) : 0), 0, r, 0)); };
    if (kind === 'R' || kind === 'C') { this.b.box(1.7, 0.55, 0.85, kind === 'R' ? KM.black : KM.beige, mat(x, T + 0.28, z, 0, r, 0)); ends(1.7, 0.85, 0.55); }
    else if (kind === 'D') { this.b.box(2.6, 1.1, 1.5, KM.black, mat(x, T + 0.55, z, 0, r, 0)); this.b.box(0.5, 1.12, 1.52, KM.midGray, mat(x + (rot ? 0 : -0.9), T + 0.56, z + (rot ? -0.9 : 0), 0, r, 0)); }
    else if (kind === 'Q') { this.b.box(2.9, 1.0, 1.3, KM.black, mat(x, T + 0.5, z, 0, r, 0)); }
    else if (kind === 'X') { this.b.add(new RoundedBoxGeometry(5.0, 1.1, 3.2, 2, 0.4), KM.lightGray, mat(x, T + 0.55, z, 0, r, 0)); }
    else if (kind === 'L') { this.b.add(new RoundedBoxGeometry(4, 2.4, 4, 2, 0.6), KM.dark, mat(x, T + 1.2, z, 0, r, 0)); }
    return this;
  }

  /** Electrolytic can with a printed white top (value text). */
  ecap(bx, by, { r = 3.15, h = 5.4, label = ['47', '16V'], smd = true } = {}) {
    this.feature('capacitor', 'Capacitor', bx, by, h + 0.5, 'Electrolytic capacitor: smooths the supply voltage.');
    const [x, z] = this.P(bx, by);
    const y0 = this.T + (smd ? 0.4 : 0);
    this.b.cylinder(r, r, h, KM.capSide, mat(x, y0 + h / 2, z), 40);
    if (smd) this.b.add(new RoundedBoxGeometry(r * 2 + 0.3, 0.8, r * 2 + 0.3, 2, 0.4), KM.black, mat(x, this.T + 0.4, z));
    this.decal(r * 2 - 0.1, r * 2 - 0.1, (ctx, w, hh) => {
      ctx.fillStyle = '#eef0f2'; ctx.beginPath(); ctx.arc(w / 2, hh / 2, w / 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d0d4d8'; ctx.beginPath(); ctx.arc(w / 2, hh / 2, w * 0.46, Math.PI * 0.62, Math.PI * 1.38); ctx.lineTo(w / 2, hh / 2); ctx.fill();
      drawText(ctx, label[0], w / 2, hh * 0.43, hh * 0.22, { color: '#3a3d41', weight: 700 });
      if (label[1]) drawText(ctx, label[1], w / 2, hh * 0.66, hh * 0.13, { color: '#55595e', weight: 700 });
    }, bx, by, y0 + h, { key: `ecap:${label.join('|')}:${r}` });
    return this;
  }

  /** Status LED (SMD) whose glow the simulator can drive. */
  statusLed(name, color, bx, by, rot = 0) {
    this.feature('led', /LED/i.test(name) ? name : `${name} LED`, bx, by, 0.7);
    const [x, z] = this.P(bx, by);
    const m = new THREE.Mesh(new THREE.BoxGeometry(rot ? 0.85 : 1.6, 0.6, rot ? 1.6 : 0.85),
      new THREE.MeshStandardMaterial({ color: 0xf3f0dc, emissive: color, emissiveIntensity: 0, roughness: 0.3 }));
    m.position.set(x, this.T + 0.3, z);
    this.inner.add(m);
    this.leds[name] = m;
    return this;
  }

  /** Assemble: returns a Group positioned/rotated for the mount style. */
  build({ name = '' } = {}) {
    const mode = this.spec.headerMode;
    if (mode === 'up' || mode === 'down') {
      for (const h of this.spec.headers || []) if (h.kind === 'lead') this.header(h.pins.length, h.bx, h.by, { dir: h.dir, pins: mode, auto: true });
    }
    const merged = this.b.build({ name });
    this.inner.add(merged);
    for (const e of this.extras) this.inner.add(e);
    const outer = new THREE.Group();
    const s = this.spec;
    if (s.mount === 'vertical') {
      this.inner.rotation.x = Math.PI / 2;
      this.inner.position.y = s.lift ?? 0;
      this.inner.position.z = -s.t / 2;   // centre the board's thickness on the pin row
    } else {
      this.inner.position.y = s.lift ?? 0;
    }
    outer.add(this.inner);
    outer.userData.leds = this.leds;
    this.inner.updateMatrix();
    outer.userData.features = this.features.map((f) => ({ ...f, p: new THREE.Vector3(...f.p).applyMatrix4(this.inner.matrix).toArray() }));
    return outer;
  }
}

function holeTexture(n, rows, dir) {
  const t = canvasTexture(128, 128, (ctx, w) => {
    ctx.fillStyle = '#2c2f33'; ctx.fillRect(0, 0, w, w);
    ctx.fillStyle = '#5a5f66'; ctx.fillRect(w * 0.2, w * 0.2, w * 0.6, w * 0.6);
    ctx.fillStyle = '#16181a'; ctx.fillRect(w * 0.29, w * 0.29, w * 0.42, w * 0.42);
  }, { repeat: true });
  t.repeat.set(dir === 'x' ? n : rows, dir === 'x' ? rows : n);
  return t;
}

/** Set a status LED's glow (0..1). */
export function setStatusLed(group, name, b) {
  const m = group.userData.leds?.[name];
  if (m) m.material.emissiveIntensity = 16 * b;
}
