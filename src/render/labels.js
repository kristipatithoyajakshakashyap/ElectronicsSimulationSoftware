// On-bench labels drawn as a crisp HTML overlay above the 3D view:
//   * part tags: reference designator + value ("R1 · 220 Ω", "LED1 · red"), module names, and live readings while running
//   * pin names next to every pin of boards and modules, so wiring can be done by reading the bench
// Positions are projected from the 3D scene each rendered frame; overlapping tags are hidden (nearest wins).
import * as THREE from 'three';
import { partDef, partPins } from '../parts/registry.ts';
import { formatResistance } from '../parts/resistor-code.js';
import { rotXZ } from '../core/world.ts';

const PREFS_KEY = 'openbench.labels.v1';

/** Reference designator prefix for a part (null for modules and boards, which show their name). */
export function designatorPrefix(def) {
  if (def.designator !== undefined) return def.designator;
  const t = def.type;
  if (t === 'resistor' || /^resistor-/.test(t)) return 'R';
  if (/potentiometer|trimpot|slide-pot/.test(t)) return 'RV';
  if (t === 'ldr') return 'LDR';
  if (/thermistor/.test(t)) return 'RT';
  if (/^cap-/.test(t)) return 'C';
  if (/^crystal/.test(t)) return 'Y';
  if (/^inductor/.test(t)) return 'L';
  if (/^fuse/.test(t)) return 'F';
  if (/^diode|zener|schottky/.test(t)) return 'D';
  if (t === 'led' || /^led-(rgb|5mm|3mm|ir)/.test(t)) return 'LED';
  if (t === 'seven-segment' || t === 'led-bargraph') return 'DS';
  if (/^(bjt|mosfet)-/.test(t) || /transistor|MOSFET/i.test(def.name)) return 'Q';
  if (/^reg-/.test(t) || def.category === 'ICs') return 'U';
  if (t === 'pushbutton' || /^switch-|^button-/.test(t)) return 'SW';
  if (t === 'buzzer' || t === 'buzzer-passive') return 'BZ';
  if (t === 'speaker-8ohm') return 'LS';
  if (/^battery-clip/.test(t)) return null;
  if (/^battery|^cell-/.test(t)) return 'BT';
  if (/header|terminal|jumper-link|connector/.test(t)) return 'J';
  if (/^(dc-motor|tt-motor|vibration-motor)$/.test(t)) return 'M';
  return null;
}

/** Short value text shown under the designator. */
export function tagValue(def, props) {
  if (def.value) return def.value(props);
  switch (def.type) {
    case 'resistor': return `${formatResistance(props.ohms)} ±${props.tolerance}%`;
    case 'led': return `${props.color} · ${props.size || 5} mm`;
    case 'cap-ceramic': return props.nf >= 1000 ? `${props.nf / 1000} µF` : `${props.nf} nF`;
    case 'cap-electrolytic': return `${props.uf} µF ${props.volts ? `${props.volts} V` : ''}`.trim();
    case 'potentiometer': return `${formatResistance(props.ohms)} · ${Math.round(props.position * 100)}%`;
    default: {
      if (def.mcu) return `${def.mcu.name.split(' (')[0]} · ${def.mcu.vcc} V logic`;
      let s = def.summary?.(props) || '';
      // Modules: only show a value when it adds information (a reading or state), not a restated name.
      if (!designatorPrefix(def)) {
        const name = def.name.toLowerCase();
        const words = s.toLowerCase().replace(/[(),]/g, ' ').split(/\s+/).filter(Boolean);
        if (words.every((w) => name.includes(w))) return '';
      }
      if (s.startsWith(def.name)) s = s.slice(def.name.length).replace(/^\s*[·,:-]\s*/, '');
      // ICs and transistors: show the part number (U1 · CD4017).
      if (s === def.name || !s) return designatorPrefix(def) ? def.name.split(' ')[0] : '';
      return s;
    }
  }
}

/** Assign R1, R2, LED1 … in a stable order (by part id). */
export function designators(parts) {
  const out = new Map();
  const count = {};
  const list = Object.values(parts).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const p of list) {
    const def = partDef(p.type);
    const pre = def && designatorPrefix(def);
    if (!pre) continue;
    count[pre] = (count[pre] || 0) + 1;
    out.set(p.id, `${pre}${count[pre]}`);
  }
  return out;
}

const SHORT = (label) => {
  let s = label.split(' (')[0];
  if (s.length > 9) s = s.split(/[ /]/)[0];
  return s.replace(/power$/, '').trim();
};
function pinClass(pin) {
  const s = `${pin.label} ${pin.net || ''}`.toUpperCase();
  if (/\bGND\b|GROUND|AGND|DGND|BAT−|^−|^-$|VSS/.test(s)) return 'gnd';
  if (/\b(5V|3V3|3\.3V|VIN|VCC|VDD|VBUS|VSYS|VS|\+|VREF|V\+|PWR)\b|^\+/.test(s)) return 'pwr';
  if (/\bSDA\b|\bSCL\b|MOSI|MISO|SCK|SCLK|\bCS\b|CE0|CE1|TX|RX/.test(s)) return 'bus';
  if (/^A\d|ADC|GP2[6-8]|\bAO\b|\bAOUT\b|ANALOG/.test(s)) return 'ana';
  if (/~|PWM/.test(s)) return 'pwm';
  return 'dig';
}

export class Labels {
  constructor(sceneView, view, store, world, container) {
    Object.assign(this, { sv: sceneView, view, store, world });
    this.el = document.createElement('div');
    this.el.className = 'labels-layer';
    container.append(this.el);
    this.tagsEl = document.createElement('div');
    this.pinsEl = document.createElement('div');
    // Callouts: a card per part with a dotted leader line to it (View > Callouts).
    this.coEl = document.createElement('div');
    this.coEl.className = 'callouts';
    this.coSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.coEl.append(this.coSvg);
    this.coPool = new Map();
    this.anaEl = document.createElement('div');
    this.anaEl.className = 'anatomy';
    this.coEl.append(this.anaEl);
    this.anaPool = [];
    this.anaCache = new Map();   // partId -> { sig, items: [{ label, desc, local: Vector3 | null, world }] }
    this.el.append(this.pinsEl, this.tagsEl, this.coEl);
    this.tagPool = new Map();     // partId -> element
    this.pinPool = [];
    this.readings = new Map();    // partId -> [lines]
    this.hover = null;
    // tags: 'hover' (only the hovered / selected part), 'all' (every part, overlaps hidden) or 'off'.
    this.prefs = { tags: 'hover', pins: 'auto', readings: true, callouts: false };
    try { Object.assign(this.prefs, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')); } catch { /* storage unavailable */ }
    if (typeof this.prefs.tags !== 'string') this.prefs.tags = this.prefs.tags === false ? 'off' : 'hover';
    this.boxCache = new Map();    // partId -> { sig, top: Vector3 }
    this.v = new THREE.Vector3();
    sceneView.onFrame.add(() => this.update());
  }

  setPref(key, value) {
    this.prefs[key] = value;
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs)); } catch { /* storage unavailable */ }
    this.sv.invalidate();
  }

  setHover(partId) {
    if (partId === this.hover) return;
    this.hover = partId;
    this.sv.invalidate();
  }

  setReadings(map) { this.readings = map; this.sv.invalidate(); }

  project(x, y, z, w, h) {
    const v = this.v.set(x, y, z).project(this.sv.camera);
    if (v.z > 1 || v.z < -1) return null;
    return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h };
  }

  /** Top-centre anchor of a part, cached until it moves or changes. */
  anchor(id) {
    const g = this.view.partGroup(id);
    if (!g) return null;
    const p = this.store.state.parts[id];
    const sig = `${p.x},${p.z},${p.rot},${this.view.parts.get(id)?.propsSig}`;
    let c = this.boxCache.get(id);
    if (!c || c.sig !== sig) {
      const box = new THREE.Box3().setFromObject(g);
      c = { sig, top: new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y + 1.5, (box.min.z + box.max.z) / 2), box };
      this.boxCache.set(id, c);
    }
    return c;
  }

  /** Cards around the bench naming the visible parts, each tied to its part by a dotted leader line. */
  updateCallouts(W, H, parts, selected) {
    const seen = new Set();
    const lines = [];
    if (this.prefs.callouts) {
      const des = designators(parts);
      const cx = W / 2, cy = H / 2;
      const cands = [];
      for (const p of Object.values(parts)) {
        const def = partDef(p.type);
        if (!def || /^breadboard/.test(p.type) || p.type === 'perfboard' || def.category === 'Hardware') continue;
        const a = this.anchor(p.id);
        if (!a) continue;
        const s = this.project(a.top.x, a.top.y, a.top.z, W, H);
        if (!s || s.x < 0 || s.y < 0 || s.x > W || s.y > H) continue;
        cands.push({ p, def, s, d: Math.hypot(s.x - cx, s.y - cy) - (selected.has(p.id) ? 1e5 : 0) });
      }
      cands.sort((a, b) => a.d - b.d);
      // Screen furniture the cards must not slide under: the hint bar (top left), the axis gizmo (top right)
      // and the camera toolbar (bottom centre).
      const placed = [{ x: 0, y: 0, w: 480, h: 40 }, { x: W - 110, y: 0, w: 110, h: 110 }, { x: W / 2 - 175, y: H - 60, w: 350, h: 60 }];
      const CW = 196;
      for (const { p, def, s } of cands.slice(0, 12)) {
        let el = this.coPool.get(p.id);
        if (!el) { el = document.createElement('div'); el.className = 'callout'; el.innerHTML = '<b></b><span></span><em></em>'; this.coEl.append(el); this.coPool.set(p.id, el); }
        const [b, span, em] = el.children;
        const d = des.get(p.id);
        const title = p.label || (d ? `${d} · ${def.name.split(' (')[0]}` : def.name.split(' (')[0]);
        const desc = (def.description || '').split(/(?<=\.)\s/)[0].slice(0, 90);
        const reading = this.prefs.readings ? this.readings.get(p.id)?.[0] || '' : '';
        if (b.textContent !== title) b.textContent = title;
        if (span.textContent !== desc) span.textContent = desc;
        if (em.textContent !== reading) em.textContent = reading;
        em.hidden = !reading;
        el.classList.toggle('sel', selected.has(p.id));
        const ch = el.offsetHeight || 64;
        // Push the card outward from the screen centre, then step it clear of cards already placed.
        let dx = s.x - cx, dy = s.y - cy;
        const len = Math.hypot(dx, dy) || 1;
        dx /= len; dy /= len;
        if (len < 30) { dx = 0; dy = -1; }
        const bx = s.x + dx * 150 - CW / 2, by = s.y + dy * 110 - ch / 2;
        const inside = (x, y) => x >= 8 && y >= 8 && x + CW <= W - 8 && y + ch <= H - 8;
        const free = (x, y) => !placed.some((q) => x < q.x + q.w + 8 && x + CW + 8 > q.x && y < q.y + q.h + 6 && y + ch + 6 > q.y);
        // Try the outward spot first, then step away from it in growing rings (vertical, then sideways).
        let x = Math.max(8, Math.min(W - CW - 8, bx)), y = Math.max(8, Math.min(H - ch - 8, by));
        if (!free(x, y)) {
          const tries = [];
          for (let k = 1; k <= 6; k++) tries.push([x, y + k * (ch + 8)], [x, y - k * (ch + 8)], [x + k * (CW + 10), y], [x - k * (CW + 10), y]);
          const ok = tries.find(([tx, ty]) => inside(tx, ty) && free(tx, ty));
          if (ok) [x, y] = ok;
          else { el.hidden = true; continue; }
        }
        placed.push({ x, y, w: CW, h: ch });
        el.hidden = false;
        el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        // Leader from the part to the nearest point on the card's edge.
        const ex = Math.max(x, Math.min(x + CW, s.x)), ey = Math.max(y, Math.min(y + ch, s.y));
        lines.push(`<line x1="${s.x.toFixed(1)}" y1="${s.y.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}"/><circle cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="4.5"/>`);
        seen.add(p.id);
      }
    }
    const svg = lines.join('');
    if (this.coSvg.innerHTML !== svg) this.coSvg.innerHTML = svg;
    for (const [id, el] of this.coPool) {
      if (!parts[id]) { el.remove(); this.coPool.delete(id); } else if (!seen.has(id)) el.hidden = true;
    }
    return seen;
  }

  /**
   * Anatomy of a part: its labelled sub-components (from the model: USB port, chip, crystal …), its pin
   * headers grouped and named (DIGITAL / ANALOG / POWER PINS …), or for small parts each lead by name.
   */
  anatomy(id) {
    const p = this.store.state.parts[id];
    const g = this.view.partGroup(id);
    if (!p || !g) return [];
    const sig = `${p.x},${p.z},${p.rot},${this.view.parts.get(id)?.propsSig}`;
    const c = this.anaCache.get(id);
    if (c && c.sig === sig) return c.items;
    const items = [];
    g.updateMatrixWorld(true);
    g.traverse((o) => {
      for (const ft of o.userData?.features || []) items.push({ label: ft.label, desc: ft.desc, kind: ft.kind, world: o.localToWorld(new THREE.Vector3(...ft.p)) });
    });
    // Same-kind repeats (six SMD capacitors …) are named once.
    const seen = new Map();
    const feats = items.filter((it) => { const k = it.kind === 'chip' ? it.label : it.kind; const n = (seen.get(k) || 0) + 1; seen.set(k, n); return n === 1; });
    const list = partPins(p.type).list;
    const pinItems = [];
    if (list.length <= 3 && !feats.length) {
      for (const q of list) pinItems.push({ label: (q.label || q.id).split(' (')[0].slice(0, 22), desc: q.label, world: this.pinPoint(id, q) });
    } else {
      let cur = [];
      const flush = () => {
        if (cur.length >= 3) {
          const ids = cur.map((q) => (q.net || q.id).toUpperCase());
          const count = (re) => ids.filter((x) => re.test(x)).length;
          const pw = count(/^(GND\w*|5V|3V3|3\.3V|VIN|VCC|VBUS|VSYS|IOREF|RESET|RST|AREF|3V3_EN|ADC_VREF|NC|RUN|VDD|V\+)$/);
          const an = count(/^A\d+$/), dg = count(/^(D\d+|IO\d+)$/), gp = count(/^(GP|GPIO)\d+$/);
          const n = ids.length;
          const label = an / n > 0.5 ? 'Analog pins' : dg / n > 0.5 ? 'Digital pins' : gp / n > 0.4 ? 'GPIO pins' : pw / n > 0.5 ? 'Power pins' : `Pins: ${ids.slice(0, 4).join(' · ')}${n > 4 ? ' …' : ''}`;
          const a = this.pinPoint(id, cur[0]), b = this.pinPoint(id, cur[cur.length - 1]);
          pinItems.push({ label, desc: ids.join(', '), world: a.clone().add(b).multiplyScalar(0.5) });
        }
        cur = [];
      };
      let prev = null;
      for (const q of list) {
        if (prev && (q.kind !== prev.kind || Math.hypot(q.x - prev.x, q.z - prev.z) > 3.3)) flush();
        cur.push(q); prev = q;
      }
      flush();
    }
    const out = [...feats, ...pinItems];
    this.anaCache.set(id, { sig, items: out });
    return out;
  }

  pinPoint(id, q) { const w = this.world.wirePoint(id, q.id); return new THREE.Vector3(w.x, w.y + 0.5, w.z); }

  updateAnatomy(W, H, parts, selected) {
    let used = 0;
    if (this.prefs.callouts) {
      const cam = this.sv.camera;
      const fovK = H / 2 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      const focus = new Set([...selected, ...(this.hover ? [this.hover] : [])]);
      const placed = [];
      const ids = Object.keys(parts).filter((id) => {
        if (/^(breadboard|perfboard|proto-board)/.test(parts[id].type)) return false;
        if (focus.has(id)) return true;
        const a = this.anchor(id);
        return a && fovK / Math.max(1, cam.position.distanceTo(a.top)) > 3.2;   // zoomed in close
      }).sort((a, b) => focus.has(b) - focus.has(a));
      for (const id of ids) {
        for (const it of this.anatomy(id)) {
          const s = this.project(it.world.x, it.world.y, it.world.z, W, H);
          if (!s || s.x < 0 || s.y < 0 || s.x > W || s.y > H) continue;
          const w = 22 + it.label.length * 6.6, h = 20;
          const box = { x0: s.x - 8, x1: s.x - 8 + w, y0: s.y - h / 2, y1: s.y + h / 2 };
          if (placed.some((q) => box.x0 < q.x1 + 4 && box.x1 > q.x0 - 4 && box.y0 < q.y1 + 2 && box.y1 > q.y0 - 2)) continue;
          placed.push(box);
          let el = this.anaPool[used];
          if (!el) { el = document.createElement('div'); el.className = 'ana-pill'; el.innerHTML = '<i></i><span></span>'; this.anaEl.append(el); this.anaPool.push(el); }
          const span = el.children[1];
          if (span.textContent !== it.label) span.textContent = it.label;
          el.title = it.desc || '';
          el.hidden = false;
          el.style.transform = `translate(${Math.round(s.x - 8)}px, ${Math.round(s.y - 10)}px)`;
          used++;
        }
      }
    }
    for (let i = used; i < this.anaPool.length; i++) this.anaPool[i].hidden = true;
  }

  update() {
    const rect = this.sv.renderer.domElement.getBoundingClientRect();
    const W = rect.width, H = rect.height;
    const { parts } = this.store.state;
    const cam = this.sv.camera;
    const selected = new Set(this.view.selectedParts());
    for (const id of this.boxCache.keys()) if (!parts[id]) this.boxCache.delete(id);
    const called = this.updateCallouts(W, H, parts, selected);
    this.updateAnatomy(W, H, parts, selected);

    // ---------------- part tags
    const des = designators(parts);
    const want = [];
    const tagMode = this.prefs.tags;
    if (tagMode !== 'off' || this.prefs.readings) {
      for (const p of Object.values(parts)) {
        const def = partDef(p.type);
        if (!def || /^breadboard/.test(p.type) || p.type === 'perfboard' || called.has(p.id)) continue;
        const reading = this.prefs.readings ? this.readings.get(p.id) : null;
        const focused = selected.has(p.id) || this.hover === p.id;
        if (!reading?.length && (tagMode === 'off' || (tagMode === 'hover' && !focused))) continue;
        const a = this.anchor(p.id);
        if (!a) continue;
        const s = this.project(a.top.x, a.top.y, a.top.z, W, H);
        if (!s || s.x < -40 || s.y < -20 || s.x > W + 40 || s.y > H + 40) continue;
        // Keep the bench clean: tags appear once you zoom in far enough to read them (selected / hovered always).
        const near = (H / 2 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) / Math.max(1, cam.position.distanceTo(a.top));
        if (!focused && !reading?.length && near < (tagMode === 'all' ? 1 : 2.2)) continue;
        if (!focused && reading?.length && near < 1.2) continue;
        const d = des.get(p.id);
        const title = p.label ? (d ? `${d} ${p.label}` : p.label) : d || def.name;
        const value = tagMode !== 'off' ? tagValue(def, p.props) : '';
        want.push({ id: p.id, s, title, value, reading, dist: cam.position.distanceTo(a.top), sel: selected.has(p.id) || this.hover === p.id, module: !d });
      }
    }
    // Nearest first; selected / hovered tags always win.
    want.sort((a, b) => (b.sel - a.sel) || (a.dist - b.dist));
    const placed = [];
    const seen = new Set();
    for (const t of want) {
      let el = this.tagPool.get(t.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'ptag';
        el.innerHTML = '<b></b><span></span><em></em>';
        this.tagsEl.append(el);
        this.tagPool.set(t.id, el);
      }
      const [b, span, em] = el.children;
      if (b.textContent !== t.title) b.textContent = t.title;
      if (span.textContent !== t.value) span.textContent = t.value;
      span.hidden = !t.value;
      const r = t.reading?.length ? t.reading[0] : '';
      if (em.textContent !== r) em.textContent = r;
      em.hidden = !r;
      el.classList.toggle('sel', t.sel);
      el.classList.toggle('module', t.module);
      // Estimated size for overlap tests (measured lazily, cached per content).
      const key = `${t.title}|${t.value}|${r}`;
      if (el.dataset.key !== key) { el.dataset.key = key; el.dataset.w = String(el.offsetWidth || 80); el.dataset.h = String(el.offsetHeight || 30); }
      const w = +el.dataset.w, h = +el.dataset.h;
      const box = { x0: t.s.x - w / 2, x1: t.s.x + w / 2, y0: t.s.y - h, y1: t.s.y };
      const overlaps = placed.some((q) => box.x0 < q.x1 && box.x1 > q.x0 && box.y0 < q.y1 && box.y1 > q.y0);
      if (overlaps && !t.sel) { el.hidden = true; continue; }
      placed.push(box);
      el.hidden = false;
      el.style.transform = `translate(${Math.round(t.s.x)}px, ${Math.round(t.s.y)}px) translate(-50%, -100%)`;
      seen.add(t.id);
    }
    for (const [id, el] of this.tagPool) {
      if (!parts[id]) { el.remove(); this.tagPool.delete(id); } else if (!seen.has(id)) el.hidden = true;
    }

    // ---------------- pin names
    let used = 0;
    const mode = this.prefs.pins;
    if (mode !== 'off') {
      const fovK = H / 2 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      for (const p of Object.values(parts)) {
        const def = partDef(p.type);
        if (!def || /^breadboard/.test(p.type) || p.type === 'perfboard') continue;
        const focus = selected.has(p.id) || this.hover === p.id;
        const pinsList = partPins(p.type).list;
        if (!focus && mode === 'auto' && !(def.mcu || pinsList.length >= 3)) continue;
        const a = this.anchor(p.id);
        if (!a) continue;
        const pxPerMm = fovK / Math.max(1, cam.position.distanceTo(a.top));
        const pitchPx = pxPerMm * 2.54;
        // 'auto' shows pin names on every board / module once you zoom in close enough to wire it.
        if (!focus && mode === 'auto' && pitchPx < 15) continue;
        if (pitchPx < 7.5) continue;
        // Connectors: a leg and its top contact are one pin, so only the top is tagged. When the connector sits on
        // a board's male header, its contacts take the board pin names (GPIO17, GND …) and the board's own tags
        // under it are hidden.
        const partner = new Map();
        for (const g of def.groups?.() || []) if (g.length === 2) { partner.set(g[0], g[1]); partner.set(g[1], g[0]); }
        const byId = partPins(p.type).byId;
        const mated = (pin) => {
          const leg = pin.kind === 'lead' ? pin.id : partner.get(pin.id);
          const sock = leg && this.world.leadIn.get(`${p.id}:${leg}`);
          const s2 = sock && this.world.socketByKey.get(sock);
          if (!s2?.male) return null;
          return partPins(this.store.state.parts[s2.part].type).byId.get(s2.pin) || null;
        };
        const labelled = pinsList.flatMap((pin) => {
          if (pin.kind === 'lead' && partner.has(pin.id) && byId.get(partner.get(pin.id))?.kind !== 'lead') return [];
          const k = `${p.id}:${pin.id}`;
          if (this.world.occupant.get(k) === 'lead' && this.world.socketByKey.get(k)?.male) return [];
          const under = mated(pin);
          if (under) return [{ ...pin, label: under.label, net: under.net }];
          return /^\d+$/.test(pin.label) || /^\d+[ab]$/.test(pin.id) || /^Pin \d+ \((leg|top)\)$/.test(pin.label) ? [] : [pin];
        });
        if (!labelled.length) continue;
        const pose = this.world.poses.get(p.id);
        const center = this.project(a.top.x, a.box.min.y, a.top.z, W, H);
        if (!center) continue;
        const pts = [];
        for (const pin of labelled) {
          const [dx, dz] = rotXZ(pin.x, pin.z, pose.rot);
          // Leads sit at the bench surface: lift their label to the top of the board so it sits next to the header.
          const y = pin.kind === 'lead' ? pose.y + Math.min(6, a.box.max.y - pose.y) : pose.y + pin.y + 0.5;
          const s = this.project(pose.x + dx, y, pose.z + dz, W, H);
          if (s) pts.push({ pin, s, lx: pin.x, lz: pin.z });
        }
        const near = (a2, b2) => Math.hypot(a2.lx - b2.lx, a2.lz - b2.lz) < 2.54 * 1.45;
        pts.forEach((q, i) => {
          // Text runs perpendicular to the pin row. Row neighbours are the adjacent pins in the header list;
          // on a two-row header the text points away from the other row, otherwise away from the part centre.
          const along = [pts[i - 1], pts[i + 1]].filter((o) => o && near(o, q));
          const across = pts.find((o, j) => j !== i - 1 && j !== i + 1 && o !== q && near(o, q) && !along.some((n) => Math.hypot(n.lx - o.lx, n.lz - o.lz) < 0.5));
          const ref = along[0];
          let nx = 0, ny = -1;
          let spacing = Infinity;
          if (ref) {
            const dx = ref.s.x - q.s.x, dy = ref.s.y - q.s.y, L = Math.hypot(dx, dy) || 1;
            spacing = L;
            nx = -dy / L; ny = dx / L;
            const away = across ? { x: q.s.x - across.s.x, y: q.s.y - across.s.y } : { x: q.s.x - center.x, y: q.s.y - center.y };
            if (nx * away.x + ny * away.y < 0) { nx = -nx; ny = -ny; }
          } else {
            const dx = q.s.x - center.x, dy = q.s.y - center.y, L = Math.hypot(dx, dy) || 1;
            nx = dx / L; ny = dy / L;
          }
          if (spacing < 8) return;
          let el = this.pinPool[used];
          if (!el) { el = document.createElement('div'); this.pinsEl.append(el); this.pinPool.push(el); }
          used++;
          const txt = SHORT(q.pin.label);
          if (el.textContent !== txt) el.textContent = txt;
          el.className = `pintag ${pinClass(q.pin)}${focus ? ' focus' : ''}`;
          let ang = Math.atan2(ny, nx) * 180 / Math.PI;
          let flip = false;
          if (ang > 90 || ang < -90) { ang += 180; flip = true; }
          const off = 5;
          el.style.transform = `translate(${Math.round(q.s.x + nx * off)}px, ${Math.round(q.s.y + ny * off)}px) rotate(${ang.toFixed(1)}deg) translate(${flip ? '-100%' : '0'}, -50%)`;
          el.style.transformOrigin = '0 0';
          el.hidden = false;
        });
      }
    }
    for (let i = used; i < this.pinPool.length; i++) this.pinPool[i].hidden = true;
  }
}
