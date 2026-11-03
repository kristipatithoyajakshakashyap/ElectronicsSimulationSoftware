// Bench instruments: digital multimeter, 2-channel oscilloscope, function generator and 8-channel logic
// analyzer. Each sits on the bench with probe leads; the probe tips are the pins you wire to the circuit.
// Readings and traces come from the live (transient) circuit solution, pin edges from the board.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { canvasTexture, redraw } from '../../render/textures.ts';
import { KM } from '../kit/kit.js';
import { cable } from './motors.js';
import { loose, term, group, std, fresh } from './io2.js';

const MONO = '"JetBrains Mono", Consolas, monospace';

/** A screen plane on a part: returns { tex, mat } to redraw. rotX tilts it (−π/2 = facing up). */
function screen(g, w, h, [x, y, z], rotX, px = 640) {
  const tex = canvasTexture(px, Math.round((px * h) / w), (c, W, H) => { c.fillStyle = '#0b0f0d'; c.fillRect(0, 0, W, H); });
  const m = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  mesh.position.set(x, y, z);
  mesh.rotation.x = rotX;
  mesh.name = 'screen';
  g.add(mesh);
  g.userData.screen = { tex, mat: m };
  return g.userData.screen;
}
const knob = (b, x, y, z, r = 5, color = 0x2a2b2e, axis = 'y') => {
  const geo = new THREE.CylinderGeometry(r, r, 4, 28);
  if (axis === 'z') geo.rotateX(Math.PI / 2);
  b.add(geo, std(color, 0.45), mat(x, y, z));
};
const fmtV = (v) => (Math.abs(v) >= 100 ? v.toFixed(1) : Math.abs(v) >= 10 ? v.toFixed(2) : v.toFixed(3));
const fmtT = (ms) => (ms >= 1000 ? `${ms / 1000} s` : ms >= 1 ? `${ms} ms` : `${+(ms * 1000).toFixed(3)} µs`);
const fmtHz = (f) => (f >= 1e6 ? `${(f / 1e6).toFixed(3)} MHz` : f >= 1e3 ? `${(f / 1e3).toFixed(3)} kHz` : `${f.toFixed(2)} Hz`);
const throttle = (ctx, ms) => { const now = performance.now(); if (ctx.state.drawn && now - ctx.state.drawn < ms) return false; ctx.state.drawn = now; return true; };

/** The board pin driving a net, if any: { level, pwm, freq, duty } for synthesising exact waveforms. */
function driven(ctx, pin) {
  if (!ctx?.sim) return null;
  const gpio = ctx.sim.topo().netGpio.get(ctx.n(pin));
  const p = gpio !== undefined ? ctx.sim.pins.get(gpio) : null;
  if (!p || p.mode !== 1) return null;
  const vcc = ctx.sim.mcu?.vcc ?? 5;
  if (p.tone) return { vcc, freq: p.tone.freq, duty: 0.5 };
  if (p.servo) return { vcc, freq: 50, duty: p.servo.us / 20000 };
  if (p.pwm !== null && p.pwm > 0 && p.pwm < 255) return { vcc, freq: p.pwmFreq || ctx.sim.mcu?.pwmFreq || 490, duty: p.pwm / 255 };
  return null;
}

// ================================================================== digital multimeter
const DMM_MODES = [
  { value: 'dcv', label: 'V ⎓ (DC volts)' }, { value: 'acv', label: 'V ~ (AC volts, RMS)' }, { value: 'dca', label: 'A ⎓ (DC current, in series)' },
  { value: 'ohm', label: 'Ω (resistance)' }, { value: 'cont', label: '•))) continuity' }, { value: 'diode', label: 'Diode test' },
];
const OHM_V = 3, OHM_R = 10000;
const dmmModel = () => {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(84, 34, 168, 3, 6), std(0xf2b81b, 0.6), mat(0, 17, 0));
  b.add(new RoundedBoxGeometry(70, 4, 150, 2, 3), std(0x2a2c30, 0.5), mat(0, 33, 0));
  b.box(60, 1, 38, std(0x1a1c1e, 0.4), mat(0, 35.2, -46));
  knob(b, 0, 37, 16, 17, 0x1d1e20);
  b.box(4, 1.5, 22, KM.white, mat(0, 39.6, 10));
  for (const [x, c] of [[-22, 0x1d1e20], [0, 0xd42a2a], [22, 0xd42a2a]]) {
    b.cylinder(5.4, 5.4, 2, std(c, 0.4), mat(x, 35.5, 58), 24);
    b.cylinder(2.2, 2.2, 2.2, KM.steel, mat(x, 36, 58), 16);
  }
  const g = group(b, 'dmm');
  const sc = screen(g, 56, 33, [0, 35.75, -46], -Math.PI / 2, 560);
  // Leads: COM (black), V/Ω (red), A (red) from the jacks to probe tips lying on the bench in front.
  g.add(cable([[-22, 37, 58], [-22, 30, 80], [-24, 6, 110], [-26, 1.4, 140]], 0x1e1e20, 1.1));
  g.add(cable([[0, 37, 58], [0, 30, 80], [-2, 6, 110], [-2, 1.4, 140]], 0xd42a2a, 1.1));
  g.add(cable([[22, 37, 58], [22, 30, 80], [24, 6, 110], [22, 1.4, 140]], 0xd42a2a, 1.1));
  for (const [x, c] of [[-26, 0x1e1e20], [-2, 0xd42a2a], [22, 0xd42a2a]]) {
    const probe = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 22, 16).rotateX(Math.PI / 2), std(c, 0.45));
    probe.position.set(x, 2.6, 152);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.2, 9, 10).rotateX(Math.PI / 2), KM.steel);
    tip.position.set(x, 2.6, 167);
    g.add(probe, tip);
  }
  void sc;
  return g;
};
function drawDmm(c, W, H, { value, unit, mode, sub }) {
  c.fillStyle = '#b9c7b0'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#1b231b';
  c.font = `700 ${H * 0.13}px ${MONO}`; c.textAlign = 'left'; c.fillText(mode, W * 0.05, H * 0.2);
  c.font = `700 ${H * 0.46}px ${MONO}`; c.textAlign = 'right'; c.fillText(value, W * 0.8, H * 0.72);
  c.font = `700 ${H * 0.2}px ${MONO}`; c.textAlign = 'left'; c.fillText(unit, W * 0.82, H * 0.72);
  if (sub) { c.font = `600 ${H * 0.11}px ${MONO}`; c.fillText(sub, W * 0.05, H * 0.93); }
}
/** Pick a display value and unit for a reading. */
function autorange(x, base) {
  const a = Math.abs(x);
  if (base === 'Ω') return a >= 1e6 ? [(x / 1e6).toFixed(3), 'MΩ'] : a >= 1e3 ? [(x / 1e3).toFixed(3), 'kΩ'] : [x.toFixed(1), 'Ω'];
  if (base === 'A') return a >= 1 ? [x.toFixed(3), 'A'] : a >= 1e-3 ? [(x * 1e3).toFixed(2), 'mA'] : [(x * 1e6).toFixed(1), 'µA'];
  return [fmtV(x), 'V'];
}
function dmmReading(ctx) {
  const mode = ctx.props.mode;
  if (mode === 'dcv') { const [v, u] = autorange(ctx.vd('V', 'COM'), 'V'); return { value: v, unit: u, mode: 'DC V', text: `${v} ${u}` }; }
  if (mode === 'acv') {
    const s = ctx.state.ac || [];
    const mean = s.reduce((a, x) => a + x, 0) / (s.length || 1);
    const rms = Math.sqrt(s.reduce((a, x) => a + (x - mean) ** 2, 0) / (s.length || 1));
    return { value: fmtV(rms), unit: 'V~', mode: 'AC V (RMS)', text: `${fmtV(rms)} V AC` };
  }
  if (mode === 'dca') { const [v, u] = autorange(ctx.current('shunt'), 'A'); return { value: v, unit: u, mode: 'DC A', text: `${v} ${u}`, sub: 'Red lead in the A jack' }; }
  const vm = ctx.vd('V', 'COM');
  if (mode === 'diode') return vm > 2.9 ? { value: 'OL', unit: 'V', mode: 'DIODE', text: 'OL (open / reversed)' } : { value: vm.toFixed(3), unit: 'V', mode: 'DIODE', text: `${vm.toFixed(3)} V forward drop` };
  const r = vm >= OHM_V * 0.999 ? Infinity : (OHM_R * vm) / Math.max(1e-9, OHM_V - vm);
  if (!Number.isFinite(r) || r > 40e6) return { value: 'OL', unit: 'Ω', mode: mode === 'cont' ? 'CONT •)))' : 'Ω', text: 'OL (open circuit)' };
  const [v, u] = autorange(r, 'Ω');
  return { value: v, unit: u, mode: mode === 'cont' ? 'CONT •)))' : 'Ω', text: `${v} ${u}`, beep: mode === 'cont' && r < 50 };
}
const multimeter = loose({
  type: 'multimeter', name: 'Digital multimeter (DMM)', category: 'Instruments',
  pins: [term('COM', 'COM probe (black)', -26, 1.2, 172), term('V', 'V Ω probe (red)', -2, 1.2, 172), term('A', 'A probe (red, current)', 22, 1.2, 172)],
  description: 'Hand-held multimeter. Set the dial in Properties (also while running): DC / AC volts between the V and COM probes, current through the A and COM probes (put the meter in series), resistance, continuity (beeps under 50 Ω) and diode test. Measure resistance with the circuit unpowered.',
  defaults: { mode: 'dcv' },
  inspector: [{ key: 'mode', label: 'Dial', type: 'select', options: DMM_MODES }],
  variants: [['UT61E', 'UNI-T UT61E'], ['17B+', 'Aneng / UNI-T 17B+'], ['DT830B', 'DT-830B'], ['FLUKE-117', 'Fluke 117 style']].map(([id, n]) => ({ id: `DMM-${id}`, name: `${n} multimeter`, props: {} })),
  sim(ctx) {
    const m = ctx.props.mode;
    if (m === 'dca') ctx.add({ type: 'R', a: ctx.n('A'), b: ctx.n('COM'), r: 0.05 }, 'shunt');
    else if (m === 'ohm' || m === 'cont' || m === 'diode') ctx.add({ type: 'V', a: ctx.n('V'), b: ctx.n('COM'), v: OHM_V, r: m === 'diode' ? 2000 : OHM_R }, 'ohm');
    else ctx.add({ type: 'R', a: ctx.n('V'), b: ctx.n('COM'), r: 10e6 }, 'input');
  },
  afterStep(ctx) { if (ctx.props.mode === 'acv') { (ctx.state.ac ||= []).push(ctx.vd('V', 'COM')); if (ctx.state.ac.length > 4000) ctx.state.ac.splice(0, ctx.state.ac.length - 4000); } },
  visual(ctx, g) {
    if (ctx.props.mode === 'acv' && !ctx.sim.transient) { (ctx.state.ac ||= []).push(ctx.vd('V', 'COM')); if (ctx.state.ac.length > 200) ctx.state.ac.shift(); }
    const r = dmmReading(ctx);
    if (r.beep) ctx.sound(2700, { type: 'square', volume: 0.12 });
    if (!throttle(ctx, 120)) return;
    redraw(g.userData.screen.tex, (c, W, H) => drawDmm(c, W, H, r));
  },
  reset(g, p) { redraw(g.userData.screen.tex, (c, W, H) => drawDmm(c, W, H, { value: '----', unit: '', mode: DMM_MODES.find((m) => m.value === p?.mode)?.label.split(' (')[0] || 'DC V' })); },
  info: (ctx) => { const r = dmmReading(ctx); return `${r.mode}: ${r.text}`; },
  summary: (p) => `Multimeter · ${DMM_MODES.find((m) => m.value === p.mode)?.label.split(' (')[0]}`,
  build: (p) => fresh(() => { const g = dmmModel(); redraw(g.userData.screen.tex, (c, W, H) => drawDmm(c, W, H, { value: '----', unit: '', mode: DMM_MODES.find((m) => m.value === p.mode)?.label.split(' (')[0] })); return g; })('d'),
});

// ================================================================== oscilloscope (2 channels)
const TB = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
const VDIV = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10];
const scopeModel = () => {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(260, 140, 120, 3, 6), std(0xd8dcdf, 0.55), mat(0, 70, 0));
  b.add(new RoundedBoxGeometry(244, 124, 4, 2, 2), std(0x2a2c30, 0.5), mat(0, 70, 60));
  b.box(160, 104, 1, std(0x0b0d0c, 0.3), mat(-34, 72, 62.2));
  for (const [x, y, r] of [[74, 110, 7], [100, 110, 7], [74, 84, 6], [100, 84, 6], [74, 58, 9], [100, 58, 6]]) knob(b, x, y, 63, r, 0x2a2b2e, 'z');
  for (const [x, c] of [[66, 0xf2c21b], [92, 0x2fb5d6]]) { b.add(new THREE.CylinderGeometry(4.5, 4.5, 8, 20).rotateX(Math.PI / 2), KM.steel, mat(x, 22, 66)); b.add(new THREE.TorusGeometry(5.6, 0.8, 8, 24), std(c, 0.4), mat(x, 22, 62.5)); }
  for (let i = 0; i < 6; i++) b.box(16, 6, 3, std(0x3a3d41, 0.5), mat(-102 + i * 27, 13, 62));
  const g = group(b, 'scope');
  screen(g, 156, 100, [-34, 72, 62.8], 0, 720);
  // Probes from the BNC sockets to tips in front: CH1 (yellow), CH2 (blue) and the ground clip (black).
  g.add(cable([[66, 22, 70], [60, 10, 100], [-40, 1.6, 150], [-70, 1.4, 168]], 0x2b2d31, 1.3));
  g.add(cable([[92, 22, 70], [84, 10, 104], [-10, 1.6, 152], [-30, 1.4, 168]], 0x2b2d31, 1.3));
  g.add(cable([[66, 22, 70], [70, 8, 110], [20, 1.6, 156], [10, 1.4, 168]], 0x1e1e20, 0.8));
  for (const [x, c] of [[-70, 0xf2c21b], [-30, 0x2fb5d6], [10, 0x1e1e20]]) {
    const hook = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 18, 16).rotateX(Math.PI / 2), std(c, 0.45));
    hook.position.set(x, 2.8, 176);
    g.add(hook);
  }
  return g;
};
function drawScope(c, W, H, ctx) {
  const p = ctx?.props || {};
  const tb = p.tb ?? 1, span = tb * 10;
  c.fillStyle = '#05080a'; c.fillRect(0, 0, W, H);
  const gx = W * 0.02, gy = H * 0.08, gw = W * 0.96, gh = H * 0.8;
  c.strokeStyle = 'rgba(120,140,150,0.28)'; c.lineWidth = 1;
  for (let i = 0; i <= 10; i++) { c.beginPath(); c.moveTo(gx + (gw * i) / 10, gy); c.lineTo(gx + (gw * i) / 10, gy + gh); c.stroke(); }
  for (let i = 0; i <= 8; i++) { c.beginPath(); c.moveTo(gx, gy + (gh * i) / 8); c.lineTo(gx + gw, gy + (gh * i) / 8); c.stroke(); }
  c.fillStyle = '#c9d4da'; c.font = `600 ${H * 0.045}px ${MONO}`; c.textAlign = 'left';
  c.fillText(`${fmtT(tb)}/div`, gx, H * 0.055);
  c.fillStyle = '#f2c21b'; c.fillText(`CH1 ${p.v1 ?? 1} V/div`, W * 0.24, H * 0.055);
  c.fillStyle = '#2fb5d6'; c.fillText(`CH2 ${p.v2 ?? 1} V/div`, W * 0.5, H * 0.055);
  c.fillStyle = '#c9d4da'; c.fillText(`Trig CH${p.trigCh ?? 1} ↑ ${(p.trigLevel ?? 1.5).toFixed(2)} V`, W * 0.74, H * 0.055);
  if (!ctx?.sim) return;   // not running: an empty graticule
  const view = scopeWindow(ctx, span);
  const meas = [];
  for (const [ch, color, vdiv, off] of [[1, '#f2c21b', p.v1 ?? 1, p.o1 ?? -2], [2, '#2fb5d6', p.v2 ?? 1, p.o2 ?? -3]]) {
    if (!p[`ch${ch}`]) continue;
    const ys = (v) => gy + gh / 2 - ((v / vdiv) + off) * (gh / 8);
    c.strokeStyle = color; c.lineWidth = 2; c.beginPath();
    const pts = view.points(ch);
    pts.forEach(([t, v], i) => { const x = gx + ((t - view.t0) / span) * gw, y = Math.max(gy, Math.min(gy + gh, ys(v))); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
    c.stroke();
    c.fillStyle = color; c.beginPath(); c.moveTo(gx - 1, ys(0) - 6); c.lineTo(gx + 9, ys(0)); c.lineTo(gx - 1, ys(0) + 6); c.fill();
    const m = measure(pts);
    meas.push([color, `CH${ch} Vpp ${fmtV(m.vpp)} V  Avg ${fmtV(m.avg)} V${m.f ? `  f ${fmtHz(m.f)}` : ''}`]);
  }
  c.font = `600 ${H * 0.043}px ${MONO}`;
  meas.forEach(([color, s], i) => { c.fillStyle = color; c.fillText(s, gx, H * (0.935 + i * 0.05)); });
  if (view.triggered === false) { c.fillStyle = '#e8726a'; c.textAlign = 'right'; c.fillText('AUTO', W * 0.98, H * 0.935); }
}
function measure(pts) {
  if (!pts.length) return { vpp: 0, avg: 0, f: 0 };
  let lo = Infinity, hi = -Infinity, sum = 0, wsum = 0;
  for (let i = 0; i < pts.length; i++) {
    const v = pts[i][1];
    lo = Math.min(lo, v); hi = Math.max(hi, v);
    const dt = i ? pts[i][0] - pts[i - 1][0] : 0;
    sum += v * dt; wsum += dt;
  }
  const mid = (lo + hi) / 2, rises = [];
  for (let i = 1; i < pts.length; i++) if (pts[i - 1][1] < mid && pts[i][1] >= mid && hi - lo > 0.05) rises.push(pts[i][0]);
  const f = rises.length > 1 ? 1000 / ((rises[rises.length - 1] - rises[0]) / (rises.length - 1)) : 0;
  return { vpp: hi - lo, avg: wsum ? sum / wsum : pts[0][1], f };
}
/** Time window to show (triggered when possible) and the samples of each channel inside it. */
function scopeWindow(ctx, span) {
  const st = ctx.state;
  const now = ctx.t;
  const p = ctx.props;
  const synth = { 1: driven(ctx, 'CH1'), 2: driven(ctx, 'CH2') };
  const buf = st.buf || [];
  const ch = p.trigCh ?? 1, lvl = p.trigLevel ?? 1.5;
  let t0 = now - span, triggered = false;
  if (!synth[ch]) {
    for (let i = buf.length - 1; i > 0; i--) {
      const a = buf[i - 1], b = buf[i];
      if (b.t > now - span * 0.9) continue;
      if (b.t < now - span * 4) break;
      if (a[`v${ch}`] < lvl && b[`v${ch}`] >= lvl) { t0 = b.t - span * 0.1; triggered = true; break; }
    }
  } else triggered = true;
  return {
    t0, triggered,
    points(c) {
      const s = synth[c];
      if (s) {
        // A PWM / tone / servo pin: draw its exact waveform, aligned to the trigger at 10 % of the screen.
        const period = 1000 / s.freq, out = [];
        const start = t0 - (t0 % period) - period * 0.0 + (triggered ? 0 : 0);
        for (let t = start - period; t <= t0 + span + period; t += period) {
          const tr = t + period * 0.1 * 0;
          out.push([tr, 0], [tr, s.vcc], [tr + period * s.duty, s.vcc], [tr + period * s.duty, 0]);
        }
        return out.map(([t, v]) => [Math.max(t0, Math.min(t0 + span, t)), v]);
      }
      const out = [];
      for (const smp of buf) if (smp.t >= t0 - span * 0.02 && smp.t <= t0 + span * 1.02) out.push([smp.t, smp[`v${c}`]]);
      return out;
    },
  };
}
function scopeSample(ctx, t = ctx.t) {
  const st = ctx.state;
  const buf = (st.buf ||= []);
  buf.push({ t, v1: ctx.vd('CH1', 'GND'), v2: ctx.vd('CH2', 'GND') });
  const keep = Math.max(200, (ctx.props.tb ?? 1) * 10 * 5);
  let k = 0;
  while (k < buf.length && buf[k].t < t - keep) k++;
  if (k) buf.splice(0, k);
  if (buf.length > 60000) buf.splice(0, buf.length - 60000);
}
const oscilloscope = loose({
  type: 'oscilloscope', name: 'Oscilloscope 2-channel (digital storage)', category: 'Instruments',
  pins: [term('CH1', 'CH1 probe tip (yellow)', -70, 1.2, 186), term('CH2', 'CH2 probe tip (blue)', -30, 1.2, 186), term('GND', 'Probe ground clip', 10, 1.2, 186)],
  description: 'Two-channel digital storage oscilloscope: clip the ground lead to circuit GND and touch CH1 / CH2 to the signals. Set the timebase, volts per division, offsets and the trigger (also while running). Shows Vpp, average and frequency. PWM, tone() and servo pins appear as their exact waveforms.',
  defaults: { tb: 1, v1: 1, v2: 1, o1: -2, o2: -3, trigCh: 1, trigLevel: 1.5, ch1: 1, ch2: 1 },
  transient: true,
  inspector: [
    { key: 'tb', label: 'Timebase (per division)', type: 'select', options: TB.map((v) => ({ value: v, label: fmtT(v) })) },
    { key: 'v1', label: 'CH1 volts / div', type: 'select', options: VDIV.map((v) => ({ value: v, label: `${v} V` })) },
    { key: 'o1', label: 'CH1 position (div)', type: 'range', min: -4, max: 4, step: 0.25 },
    { key: 'v2', label: 'CH2 volts / div', type: 'select', options: VDIV.map((v) => ({ value: v, label: `${v} V` })) },
    { key: 'o2', label: 'CH2 position (div)', type: 'range', min: -4, max: 4, step: 0.25 },
    { key: 'ch1', label: 'CH1', type: 'select', options: [{ value: 1, label: 'On' }, { value: 0, label: 'Off' }] },
    { key: 'ch2', label: 'CH2', type: 'select', options: [{ value: 1, label: 'On' }, { value: 0, label: 'Off' }] },
    { key: 'trigCh', label: 'Trigger source', type: 'select', options: [{ value: 1, label: 'CH1' }, { value: 2, label: 'CH2' }] },
    { key: 'trigLevel', label: 'Trigger level (V)', type: 'range', min: -10, max: 10, step: 0.05 },
  ],
  variants: [['DS1054Z', 'Rigol DS1054Z'], ['SDS1104X-E', 'Siglent SDS1104X-E'], ['TBS1052C', 'Tektronix TBS1052C'], ['DSO138', 'DSO138 kit']].map(([id, n]) => ({ id: `SCOPE-${id}`, name: `${n} oscilloscope`, props: {} })),
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('CH1'), b: ctx.n('GND'), r: 1e6 }, 'in1'); ctx.add({ type: 'R', a: ctx.n('CH2'), b: ctx.n('GND'), r: 1e6 }, 'in2'); },
  maxStep: (p) => Math.max(0.0005, Math.min(0.25, (p.tb ?? 1) / 20)),
  afterStep(ctx) { scopeSample(ctx); },
  onPin(ctx, pin, level) {
    if (pin === 'GND') return;
    // An edge from the board: record the step exactly at its time.
    const vcc = ctx.sim.mcu?.vcc ?? 5;
    const buf = (ctx.state.buf ||= []);
    const last = buf[buf.length - 1] || { v1: 0, v2: 0 };
    const k = pin === 'CH1' ? 'v1' : 'v2';
    buf.push({ ...last, t: ctx.t }, { ...last, t: ctx.t, [k]: level * vcc });
  },
  visual(ctx, g) {
    if (!ctx.sim.transient) scopeSample(ctx);
    if (!throttle(ctx, 50)) return;
    redraw(g.userData.screen.tex, (c, W, H) => drawScope(c, W, H, ctx));
  },
  reset(g, p) { redraw(g.userData.screen.tex, (c, W, H) => drawScope(c, W, H, p ? { props: p, t: 0, state: {} } : null)); },
  info(ctx) {
    const v = scopeWindow(ctx, (ctx.props.tb ?? 1) * 10);
    return [1, 2].map((ch) => { const m = measure(v.points(ch)); return `CH${ch}: ${fmtV(m.vpp)} Vpp${m.f ? `, ${fmtHz(m.f)}` : ''}`; }).join(' · ');
  },
  summary: () => 'Oscilloscope',
  build: (p) => fresh(() => { const g = scopeModel(); redraw(g.userData.screen.tex, (c, W, H) => drawScope(c, W, H, { props: p, t: 0, state: {}, n: () => null })); return g; })('s'),
});
// drawScope at build time has no live circuit: skip the traces.
const drawScopeStatic = drawScope;
void drawScopeStatic;

// ================================================================== function generator
const WAVES = [{ value: 'sine', label: 'Sine' }, { value: 'square', label: 'Square' }, { value: 'triangle', label: 'Triangle' }, { value: 'saw', label: 'Sawtooth' }, { value: 'pulse', label: 'Pulse' }, { value: 'dc', label: 'DC' }];
const wave = (kind, ph, duty) => {
  const x = ph - Math.floor(ph);
  if (kind === 'sine') return Math.sin(2 * Math.PI * x);
  if (kind === 'square') return x < 0.5 ? 1 : -1;
  if (kind === 'pulse') return x < duty ? 1 : -1;
  if (kind === 'triangle') return x < 0.5 ? 4 * x - 1 : 3 - 4 * x;
  if (kind === 'saw') return 2 * x - 1;
  return 0;
};
const genOut = (p, t) => (p.on ? (p.offset ?? 0) + ((p.vpp ?? 2) / 2) * wave(p.wave, (t / 1000) * (p.freq ?? 1000), (p.duty ?? 25) / 100) : 0);
function drawGen(c, W, H, p) {
  c.fillStyle = '#0e1b2b'; c.fillRect(0, 0, W, H);
  c.fillStyle = p.on ? '#7fe3ff' : '#55708a';
  c.font = `700 ${H * 0.22}px ${MONO}`; c.textAlign = 'left';
  c.fillText(fmtHz(p.freq ?? 1000), W * 0.04, H * 0.34);
  c.font = `600 ${H * 0.14}px ${MONO}`;
  c.fillText(`${WAVES.find((w) => w.value === p.wave)?.label || ''}  ${p.vpp} Vpp  offset ${p.offset} V`, W * 0.04, H * 0.62);
  c.fillStyle = p.on ? '#4ade80' : '#e8726a';
  c.fillText(p.on ? 'OUTPUT ON' : 'OUTPUT OFF', W * 0.04, H * 0.88);
  c.strokeStyle = '#7fe3ff'; c.lineWidth = 3; c.beginPath();
  for (let i = 0; i <= 100; i++) { const x = W * 0.62 + (W * 0.34 * i) / 100, y = H * 0.75 - wave(p.wave, i / 50, (p.duty ?? 25) / 100) * H * 0.12; if (i) c.lineTo(x, y); else c.moveTo(x, y); }
  c.stroke();
}
const FREQS = [0.1, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 440, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
const funcgen = loose({
  type: 'function-generator', name: 'Function generator (signal generator)', category: 'Instruments',
  pins: [term('OUT', 'Output (red clip)', -20, 1.2, 140), term('GND', 'Ground (black clip)', 10, 1.2, 140)],
  description: 'Arbitrary-waveform generator: sine, square, triangle, sawtooth, pulse or DC with adjustable frequency (0.1 Hz – 100 kHz), amplitude, offset and duty; 50 Ω output. Change any setting while running. Very fast signals run in slow motion so every edge is still simulated.',
  defaults: { wave: 'sine', freq: 1000, vpp: 2, offset: 0, duty: 25, on: 1 },
  transient: true, dynamic: true,
  inspector: [
    { key: 'on', label: 'Output', type: 'select', options: [{ value: 1, label: 'On' }, { value: 0, label: 'Off' }] },
    { key: 'wave', label: 'Waveform', type: 'select', options: WAVES },
    { key: 'freq', label: 'Frequency', type: 'select', options: FREQS.map((f) => ({ value: f, label: fmtHz(f) })) },
    { key: 'vpp', label: 'Amplitude (Vpp)', type: 'range', min: 0, max: 20, step: 0.1 },
    { key: 'offset', label: 'DC offset (V)', type: 'range', min: -10, max: 10, step: 0.05 },
    { key: 'duty', label: 'Pulse duty (%)', type: 'range', min: 1, max: 99, step: 1 },
  ],
  variants: [['FY6900', 'FeelElec FY6900'], ['JDS6600', 'JDS6600'], ['DG1022Z', 'Rigol DG1022Z'], ['SDG1032X', 'Siglent SDG1032X']].map(([id, n]) => ({ id: `FG-${id}`, name: `${n} function generator`, props: {} })),
  sim(ctx) { ctx.add({ type: 'V', a: ctx.n('OUT'), b: ctx.n('GND'), v: genOut(ctx.props, ctx.t), r: 50 }, 'out'); },
  maxStep: (p) => (p.wave === 'dc' ? 0.25 : Math.max(0.0005, Math.min(0.25, 1000 / ((p.freq ?? 1000) * 40)))),
  visual(ctx, g) { if (throttle(ctx, 200)) redraw(g.userData.screen.tex, (c, W, H) => drawGen(c, W, H, ctx.props)); },
  info: (ctx) => `${WAVES.find((w) => w.value === ctx.props.wave)?.label} ${fmtHz(ctx.props.freq)} · ${ctx.props.vpp} Vpp · now ${genOut(ctx.props, ctx.t).toFixed(3)} V`,
  summary: (p) => `${WAVES.find((w) => w.value === p.wave)?.label} ${fmtHz(p.freq)}`,
  build: (p) => fresh(() => {
    const b = new MeshBuilder();
    b.add(new RoundedBoxGeometry(230, 90, 150, 3, 5), std(0x2f3237, 0.5), mat(0, 45, 0));
    b.add(new RoundedBoxGeometry(220, 80, 4, 2, 2), std(0x1d1f23, 0.5), mat(0, 45, 75));
    knob(b, 70, 50, 78, 12, 0x3a3d41, 'z');
    for (let i = 0; i < 8; i++) b.box(14, 7, 3, std(0x4a4e55, 0.5), mat(-100 + (i % 4) * 18, i < 4 ? 26 : 14, 77));
    for (const [x, c] of [[40, 0xd42a2a], [90, 0x1d1e20]]) b.add(new THREE.CylinderGeometry(4.5, 4.5, 8, 20).rotateX(Math.PI / 2), KM.steel, mat(x, 18, 80));
    const g = group(b, 'funcgen');
    screen(g, 120, 46, [-30, 58, 77.2], 0, 600);
    g.add(cable([[40, 18, 84], [30, 8, 110], [-10, 1.6, 128], [-20, 1.4, 136]], 0xd42a2a, 1.1));
    g.add(cable([[90, 18, 84], [70, 8, 110], [20, 1.6, 128], [10, 1.4, 136]], 0x1e1e20, 1.1));
    redraw(g.userData.screen.tex, (c, W, H) => drawGen(c, W, H, p));
    return g;
  })('f'),
});

// ================================================================== logic analyzer (8 channels)
const LA_COLORS = ['#1d1e20', '#7a4a24', '#d42a2a', '#f07c1a', '#f2c21b', '#2fbf4a', '#2f6ff0', '#9b59d0'];
function laSample(ctx, t = ctx.t) {
  const st = ctx.state;
  const edges = (st.edges ||= Array.from({ length: 8 }, () => []));
  for (let i = 0; i < 8; i++) {
    const lvl = ctx.vd(`CH${i}`, 'GND') > 1.4 ? 1 : 0;
    const e = edges[i];
    if (!e.length || e[e.length - 1][1] !== lvl) e.push([t, lvl]);
  }
  const keep = Math.max(500, (ctx.props.tb ?? 1) * 10 * 5);
  for (const e of edges) { let k = 0; while (k < e.length - 1 && e[k + 1][0] < t - keep) k++; if (k) e.splice(0, k); }
}
function laStats(e, now) {
  const rises = e.filter(([, l], i) => l && i).map(([t]) => t);
  if (rises.length < 2) return null;
  const period = (rises[rises.length - 1] - rises[0]) / (rises.length - 1);
  let hi = 0;
  for (let i = 0; i < e.length; i++) if (e[i][1]) hi += (e[i + 1]?.[0] ?? now) - e[i][0];
  const total = now - e[0][0];
  return { f: 1000 / period, duty: total > 0 ? hi / total : 0 };
}
function drawLA(c, W, H, ctx) {
  c.fillStyle = '#0d1014'; c.fillRect(0, 0, W, H);
  const p = ctx?.props || {};
  const span = (p.tb ?? 1) * 10;
  c.font = `600 ${H * 0.05}px ${MONO}`; c.fillStyle = '#c9d4da'; c.textAlign = 'left';
  c.fillText(`${fmtT(p.tb ?? 1)}/div · 8 ch`, W * 0.02, H * 0.06);
  const now = ctx?.t ?? 0, t0 = now - span;
  const rowH = (H * 0.9) / 8;
  for (let i = 0; i < 8; i++) {
    const y0 = H * 0.09 + i * rowH, hi = y0 + rowH * 0.2, lo = y0 + rowH * 0.8;
    c.fillStyle = LA_COLORS[i] === '#1d1e20' ? '#9aa3ab' : LA_COLORS[i];
    c.fillText(`D${i}`, W * 0.01, y0 + rowH * 0.62);
    const e = ctx?.state.edges?.[i] || [];
    const synth = ctx && driven(ctx, `CH${i}`);
    c.strokeStyle = c.fillStyle; c.lineWidth = 2; c.beginPath();
    const X = (t) => W * 0.08 + ((t - t0) / span) * W * 0.9;
    if (synth) {
      const period = 1000 / synth.freq;
      let first = true;
      for (let t = t0 - (t0 % period); t <= now; t += period) {
        const pts = [[t, 0], [t, 1], [t + period * synth.duty, 1], [t + period * synth.duty, 0]];
        for (const [tt, l] of pts) { const x = X(Math.max(t0, Math.min(now, tt))), y = l ? hi : lo; if (first) { c.moveTo(x, y); first = false; } else c.lineTo(x, y); }
      }
    } else {
      let lvl = 0;
      for (const [t, l] of e) if (t <= t0) lvl = l;
      c.moveTo(X(t0), lvl ? hi : lo);
      for (const [t, l] of e) { if (t <= t0) continue; c.lineTo(X(t), lvl ? hi : lo); c.lineTo(X(t), l ? hi : lo); lvl = l; }
      c.lineTo(X(now), lvl ? hi : lo);
    }
    c.stroke();
    const s = synth ? { f: synth.freq, duty: synth.duty } : laStats(e, now);
    if (s) { c.textAlign = 'right'; c.fillText(`${fmtHz(s.f)} ${(s.duty * 100).toFixed(0)}%`, W * 0.99, y0 + rowH * 0.15 + H * 0.03); c.textAlign = 'left'; }
  }
}
const logicAnalyzer = loose({
  type: 'logic-analyzer', name: 'Logic analyzer 8-channel (24 MHz)', category: 'Instruments',
  pins: [...Array.from({ length: 8 }, (_, i) => term(`CH${i}`, `D${i} (${['black', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'purple'][i]})`, -40 + i * 7.62, 1.2, 96)), term('GND', 'GND (gray)', 22, 1.2, 96)],
  description: 'USB logic analyzer (Saleae-style, 8 channels) with its waveform view on the bench: wire D0–D7 to digital signals and GND to ground. Shows every edge from the board at its exact time, plus frequency and duty of each channel. Set the timebase while running.',
  defaults: { tb: 1 },
  transient: true,
  inspector: [{ key: 'tb', label: 'Timebase (per division)', type: 'select', options: TB.map((v) => ({ value: v, label: fmtT(v) })) }],
  sim(ctx) { for (let i = 0; i < 8; i++) ctx.add({ type: 'R', a: ctx.n(`CH${i}`), b: ctx.n('GND'), r: 1e6 }, `in${i}`); },
  maxStep: (p) => Math.max(0.0005, Math.min(0.25, (p.tb ?? 1) / 20)),
  afterStep(ctx) { laSample(ctx); },
  onPin(ctx, pin, level) {
    if (!pin.startsWith('CH')) return;
    const e = ((ctx.state.edges ||= Array.from({ length: 8 }, () => []))[Number(pin.slice(2))]);
    if (!e.length || e[e.length - 1][1] !== level) e.push([ctx.t, level ? 1 : 0]);
  },
  visual(ctx, g) {
    if (!ctx.sim.transient) laSample(ctx);
    if (!throttle(ctx, 60)) return;
    redraw(g.userData.screen.tex, (c, W, H) => drawLA(c, W, H, ctx));
  },
  reset(g, p) { redraw(g.userData.screen.tex, (c, W, H) => drawLA(c, W, H, { props: p || {}, t: 0, state: {} })); },
  info(ctx) {
    const out = [];
    for (let i = 0; i < 8; i++) { const s = driven(ctx, `CH${i}`) || laStats(ctx.state.edges?.[i] || [], ctx.t); if (s) out.push(`D${i} ${fmtHz(s.f ?? s.freq)}`); }
    return out.join(' · ') || 'No activity';
  },
  summary: () => 'Logic analyzer',
  build: (p) => fresh(() => {
    const b = new MeshBuilder();
    b.add(new RoundedBoxGeometry(60, 14, 60, 3, 4), std(0x8a9099, 0.35, 0.7), mat(0, 7, 0));
    b.box(40, 4, 8, KM.black, mat(-10, 7, 32));
    const g = group(b, 'la');
    // Fold-out display stand behind the pod.
    const st = new MeshBuilder();
    st.add(new RoundedBoxGeometry(150, 96, 8, 2, 3), std(0x2a2c30, 0.5), mat(0, 60, -50, -0.25, 0, 0));
    g.add(group(st, 'la-display'));
    screen(g, 140, 86, [0, 60.5, -45.8], -0.25, 700);
    for (let i = 0; i < 9; i++) {
      const c = i < 8 ? Number(`0x${LA_COLORS[i].slice(1)}`) : 0x8a8f96;
      const x = i < 8 ? -40 + i * 7.62 : 22;
      g.add(cable([[-20 + i * 2.6, 7, 34], [-20 + i * 2.6, 5, 52], [x, 2, 80], [x, 1.4, 92]], c, 0.45));
    }
    redraw(g.userData.screen.tex, (c, W, H) => drawLA(c, W, H, { props: p, t: 0, state: {} }));
    return g;
  })('l'),
});

export const INSTRUMENTS = [multimeter, oscilloscope, funcgen, logicAnalyzer];
