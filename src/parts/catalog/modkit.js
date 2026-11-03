// Breakout-module factory for the module catalog (sensors, communication, power, audio, drivers).
// A module is a PCB with a pin header along its front edge (pins down, so it plugs into the breadboard),
// silkscreen pin names, and decorations built from a small vocabulary of real board parts.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { canvasTexture, text } from '../../render/textures.ts';
import { leadGeometry } from '../../render/leads.js';
import { KM, setStatusLed } from '../kit/kit.js';
import { moduleDef, pinLabels, pads } from './module.ts';
import { moduleLoad } from '../sim-helpers.js';

export const P = 2.54;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
export const COLORS = { blue: '#2f5fbf', black: '#2a2c30', red: '#b8312b', green: '#2f8f4f', purple: '#5b3f9e', yellow: '#d9b230', white: '#e8e8e4', teal: '#17808a', darkblue: '#1d3270' };
const MAT = {
  steel: KM.steel, gold: KM.gold, black: KM.black, dark: KM.dark, chip: KM.chip, white: std(0xf2f2ee, 0.55), cream: std(0xeee6d2, 0.6),
  blue: std(0x2f6fd6, 0.45), bakelite: std(0x7a4a24, 0.5), copper: std(0xb5673a, 0.35, 0.7), clear: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transmission: 0.85, thickness: 1, transparent: true, opacity: 0.6 }),
  green: std(0x2f8f4f, 0.5), red: std(0xc8342c, 0.45), glass: new THREE.MeshPhysicalMaterial({ color: 0x0b0e14, roughness: 0.08, metalness: 0.1, clearcoat: 1 }),
};
const pinList = (s) => s.trim().split(/\s+/).map((t) => { const [id, l] = t.split('='); return [id, (l ?? id).replace(/_/g, ' ')]; });
const meshTex = () => canvasTexture(128, 128, (ctx, w) => {
  ctx.fillStyle = '#c9ccd0'; ctx.fillRect(0, 0, w, w);
  ctx.strokeStyle = '#7f8388'; ctx.lineWidth = 2;
  for (let i = -w; i < w * 2; i += 7) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + w, w); ctx.stroke(); ctx.beginPath(); ctx.moveTo(i, w); ctx.lineTo(i + w, 0); ctx.stroke(); }
}, { repeat: true });
const gridTex = (color) => canvasTexture(128, 128, (ctx, w) => {
  ctx.fillStyle = color; ctx.fillRect(0, 0, w, w);
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  for (let x = 8; x < w; x += 16) for (let y = 8; y < w; y += 16) ctx.fillRect(x - 4, y - 4, 8, 8);
});

/** Decorations: [kind, bx, by, ...args] in board millimetres. */
function decorate(k, items) {
  const T = k.T;
  const finish = [];
  const NAMES = {
    usb: ['usb', 'USB port', 'Power and data from a computer.'], sd: ['sd', 'microSD slot', 'Insert a microSD card here.'], xtal: ['crystal', 'Crystal', 'Sets the clock frequency.'],
    relay: ['relay', 'Relay', 'Electrically operated switch for high-power loads.'], terminal: ['terminal', 'Screw terminal', 'Clamp bare wires here.'],
    antenna: ['antenna', 'Antenna', 'Radio antenna.'], sma: ['antenna', 'Antenna connector (SMA)', 'Screw an external antenna on here.'], jack: ['jack', 'Power jack', 'DC barrel input.'],
    audio: ['jack', 'Audio jack', '3.5 mm audio connector.'], button: ['button', 'Button', 'Push button.'], buzzer: ['buzzer', 'Buzzer', 'Makes the sound.'],
    speaker: ['speaker', 'Speaker', 'Plays the sound.'], mic: ['mic', 'Microphone', 'Picks up sound.'], pot: ['pot', 'Trimmer', 'Turn with a screwdriver to adjust the sensitivity / threshold.'],
    mq: ['sensor', 'Gas sensing element', 'Heated tin-oxide element: its resistance changes with the gas.'], dome: ['sensor', 'Fresnel lens', 'Focuses infrared from moving people onto the PIR sensor.'],
    grille: ['sensor', 'Sensor', 'The sensing element under the vented cover.'], can: ['sensor', 'Sensor', 'Sensing element.'], lens: ['sensor', 'Lens / sensor window', 'Keep it clear: the sensor looks through here.'],
    screen: ['screen', 'Display', 'The screen.'], heatsink: ['heatsink', 'Heatsink', 'Carries heat away from the power chip.'], battery18650: ['battery', '18650 battery holder', 'Lithium-ion cell.'],
    coil: ['inductor', 'Inductor', 'Power inductor of the switching regulator.'], shield: ['chip', 'RF module', 'Radio chip under a metal shield.'],
    qfn: ['chip', null, ''], qfp: ['chip', null, ''], soic: ['chip', null, ''],
  };
  for (const [kind, x, y, a, b, c, d] of items) {
    const nm = NAMES[kind];
    if (nm && (nm[1] || (typeof b === 'string' && b) || (typeof c === 'string' && c))) {
      const label = nm[1] || (kind === 'soic' ? b : b) || 'Chip';
      if (!['qfn', 'qfp', 'soic'].includes(kind)) k.feature(nm[0], kind === 'shield' && c ? `${c} module` : label, x, y, 3, nm[2]);
    }
    switch (kind) {
      case 'qfn': k.quad(a || 4, x, y, b ? [b] : []); break;                                  // [qfn, x, y, size, label]
      case 'qfp': k.quad(a || 7, x, y, b ? [b] : [], { legs: 1 }); break;
      case 'soic': k.soic(a || 8, x, y, b ? [b] : []); break;                                 // [soic, x, y, pins, label]
      case 'chip': k.box(a, c || 1.2, b, MAT.chip, x, y, { round: 0.2 }); break;              // [chip, x, y, w, d, h]
      case 'box': k.box(a, c, b, MAT[d] || std(Number(d) || 0x222326, 0.5), x, y, { round: Math.min(a, b) * 0.06 }); break; // [box, x, y, w, d, h, mat]
      case 'cyl': k.cyl(a, b, MAT[c] || MAT.steel, x, y, { segments: 40 }); break;            // [cyl, x, y, r, h, mat]
      case 'smd': k.smd(a || 'R', x, y, b || 0); break;
      case 'ecap': k.ecap(x, y, { r: a || 2.5, h: b || 5, label: c || ['100', '16V'] }); break;
      case 'led': k.statusLed(a || 'PWR', b ?? 0xff3030, x, y); break;                        // [led, x, y, name, color]
      case 'pot': {
        k.box(6.6, 4.6, 6.6, MAT.blue, x, y, { round: 0.4 });
        k.cyl(1.4, 0.6, std(0xd9b45a, 0.3, 0.8), x, y, { y0: T + 4.6 });
        k.box(2.4, 0.3, 0.5, KM.dark, x, y, { y0: T + 5.2 });
        break;
      }
      case 'mq': {                                                                                 // MQ gas sensor: bakelite base + steel mesh can
        k.cyl(10, 2.6, MAT.bakelite, x, y, { segments: 40 });
        const m = new THREE.MeshStandardMaterial({ map: meshTex(), roughness: 0.45, metalness: 0.6, color: 0xffffff });
        m.map.repeat.set(4, 2);
        k.cyl(8.6, 7.4, m, x, y, { y0: T + 2.6, segments: 40 });
        k.geo(new THREE.CircleGeometry(8.6, 40).rotateX(-Math.PI / 2), m, x, y, T + 10.02);
        break;
      }
      case 'dome': {                                                                                // PIR Fresnel dome
        const r = a || 11.5;
        k.geo(new THREE.SphereGeometry(r, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), std(0xf5f5f0, 0.75), x, y, T + 3);
        k.cyl(r + 0.6, 3, std(0xf5f5f0, 0.75), x, y, { segments: 40 });
        break;
      }
      case 'grille': {                                                                              // DHT-style perforated housing
        const m = new THREE.MeshStandardMaterial({ map: gridTex(b || '#e9edf2'), roughness: 0.6 });
        k.box(a[0], a[2], a[1], m, x, y, { round: 0.5 });
        break;
      }
      case 'can': k.cyl(a || 4, b || 4, MAT.steel, x, y, { segments: 32 }); k.cyl((a || 4) * 0.55, 0.3, MAT.clear, x, y, { y0: T + (b || 4) }); break;
      case 'lens': k.cyl(a || 2.5, b || 1.5, MAT.black, x, y); k.cyl((a || 2.5) * 0.7, 0.25, MAT.glass, x, y, { y0: T + (b || 1.5) }); break;
      case 'usb': {                                                                                 // [usb, x, y, 'micro'|'c'|'a'|'mini', rot]
        const dims = { micro: [7.6, 5.2, 2.6], c: [8.9, 7.4, 3.2], a: [13.2, 14, 5.8], mini: [7.7, 9.2, 4] }[a || 'micro'];
        k.box(dims[0], dims[2], dims[1], MAT.steel, x, y, { round: a === 'c' ? 1.2 : 0.4, ry: b || 0 });
        break;
      }
      case 'sd': k.box(a ? 14 : 26, 1.8, a ? 15 : 28, MAT.steel, x, y, { round: 0.3 }); k.box(a ? 11 : 24, 0.25, 4, MAT.dark, x, y + (a ? 6 : 12), { y0: T + 1.8 }); break;
      case 'xtal': k.box(a || 5, 1.2, b || 3.2, MAT.steel, x, y, { round: 0.5 }); break;
      case 'coil': k.cyl(a || 3, b || 3, std(0x2a2b2e, 0.6), x, y); k.cyl((a || 3) * 0.75, (b || 3) * 0.6, MAT.copper, x, y, { y0: T + (b || 3) * 0.2 }); break;
      case 'relay': {                                                                               // Songle-style blue relay
        k.box(19, 15.5, 15.5, std(0x1f57c8, 0.4), x, y, { round: 0.6 });
        k.decal(15, 11, (ctx, w, h) => { text(ctx, 'SRD-05VDC-SL-C', w / 2, h * 0.25, h * 0.09, { color: '#e9eef6', weight: 700 }); text(ctx, '10A 250VAC', w / 2, h * 0.45, h * 0.09, { color: '#e9eef6' }); text(ctx, '10A 30VDC', w / 2, h * 0.62, h * 0.09, { color: '#e9eef6' }); text(ctx, 'SONGLE', w / 2, h * 0.82, h * 0.1, { color: '#e9eef6', weight: 700 }); }, x, y, T + 15.5, { key: 'relaydecal' });
        break;
      }
      case 'terminal': k.screwTerminal(a || 2, x, y, { dir: b || 'x', color: c ?? 0x2f78c8 }); break;
      case 'antenna': {                                                                             // spring antenna
        const pts = [];
        for (let i = 0; i <= 120; i++) { const t = i / 120; pts.push(new THREE.Vector3(Math.cos(t * 28 * Math.PI) * 1.5, Math.sin(t * 28 * Math.PI) * 1.5, -t * (a || 16))); }
        const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 400, 0.25, 6);
        k.geo(g, std(0xd9b45a, 0.3, 0.8), x, y, T + 2);
        break;
      }
      case 'sma': k.cyl(3.1, 2, std(0xd9b45a, 0.3, 0.85), x, y, { segments: 6 }); k.cyl(2.6, 7, std(0xd9b45a, 0.3, 0.85), x, y, { y0: T + 2 }); break;
      case 'pcbant': break;   // printed antenna is drawn on the silkscreen
      case 'shield': k.box(a, 2.2, b, MAT.steel, x, y, { round: 0.3 }); if (c) k.decal(a - 1.5, b - 1.5, (ctx, w, h) => text(ctx, c, w / 2, h / 2, h * 0.18, { color: '#5a5f66', weight: 700 }), x, y, T + 2.22, { key: `shield:${c}` }); break;
      case 'jack': k.box(14, 11, 9, MAT.black, x, y, { round: 0.6 }); break;                    // DC barrel jack
      case 'audio': k.box(6, 5, 12, MAT.black, x, y, { round: 0.4 }); break;                    // 3.5 mm jack
      case 'button': k.box(6, 3.5, 6, MAT.black, x, y, { round: 0.3 }); k.cyl(1.7, 1.2, KM.dark, x, y, { y0: T + 3.5 }); break;
      case 'switch': k.box(8.5, 3.5, 3.6, MAT.black, x, y); k.box(1.5, 2.5, 1.5, MAT.dark, x, y, { y0: T + 3.5 }); break;
      case 'buzzer': k.cyl(6, 8, MAT.black, x, y, { segments: 40 }); break;
      case 'speaker': k.cyl(a || 10, 3, MAT.black, x, y, { segments: 40 }); k.cyl((a || 10) * 0.7, 0.4, std(0x3a3d41, 0.8), x, y, { y0: T + 3 }); break;
      case 'mic': k.cyl(a || 4.8, 2.6, std(0x2a2b2e, 0.5), x, y, { segments: 32 }); break;
      case 'header': k.header(a, x, y, { pins: b || 'up', dir: c || 'x', type: d || 'male' }); break;   // [header, x, y, n, 'up'|'down', dir, type]
      case 'female': k.header(a, x, y, { pins: 'up', dir: c || 'x', type: 'female' }); break;
      case 'screen': {                                                                             // display window
        k.box(a, 1.6, b, std(0x0d0f12, 0.25), x, y, {});
        k.geo(new THREE.PlaneGeometry(a * 0.92, b * 0.86).rotateX(-Math.PI / 2), MAT.glass, x, y, T + 1.62);
        break;
      }
      case 'heatsink': {
        const al = std(0x2b2d31, 0.55, 0.6);
        k.box(a, 1.5, b, al, x, y);
        for (let i = 0; i < 6; i++) k.box(0.9, c || 8, b, al, x - a / 2 + 0.45 + i * ((a - 0.9) / 5), y, { y0: k.T + 1.5 });
        break;
      }
      case 'battery18650': k.geo(new THREE.CylinderGeometry(9, 9, 65, 40).rotateZ(Math.PI / 2), std(0x2f62c4, 0.4), x, y, T + 9.5); break;
      case 'finish': finish.push(a); break;
      default: break;
    }
  }
  return (g) => finish.forEach((f) => f(g));
}

/**
 * brk({ type, name, category, description, pins: 'ID=Label …', w, d, color, deco, title, sim, … })
 * sim: function, or { analog: { out, prop, label, min, max, step, unit, frac(v) } }, { digital: { out, prop, activeLow, labels } }.
 * With no sim the module is 3D only (bus devices whose protocol is not modelled).
 */
export function brk({ type, name, category = 'Sensors', description, pins, w, d, color = 'blue', deco = [], title, sim, defaults = {}, inspector, interact, toggleProp, aliases, info, visual, reset, headerX, rows = [], vcc = 'VCC', gnd = 'GND', pwrLed = true, power = 5000, variants, modelProps, summary, specs, ...rest }) {
  const list = pinList(pins);
  const n = list.length;
  const hx = headerX ?? (w - (n - 1) * P) / 2;
  const header = { kind: 'lead', bx: hx, by: 2.5, dir: 'x', pins: list };
  // Extra pin rows (e.g. the 16 servo channels of a PCA9685 along the far edge): { pins, by }.
  const extra = rows.map((row) => { const l = pinList(row.pins); return { kind: 'lead', bx: row.bx ?? (w - (l.length - 1) * P) / 2, by: row.by, dir: 'x', pins: l }; });
  const pcbColor = COLORS[color] || color;
  let simFn = null, infoFn = info, insp = inspector, defs = defaults;
  const hasPin = (id) => list.some(([p]) => p === id);
  const powered = (ctx) => hasPin(vcc) && hasPin(gnd) && ctx.powered(vcc, gnd, 2.5);
  if (typeof sim === 'function') simFn = sim;
  else if (sim?.analog) {
    const a = sim.analog;
    defs = { [a.prop]: a.def ?? (a.min + a.max) / 2, ...defaults };
    insp = [{ key: a.prop, label: a.label, type: 'range', min: a.min, max: a.max, step: a.step ?? (a.max - a.min) / 200 }, ...(inspector || [])];
    simFn = (ctx) => {
      if (!powered(ctx)) return;
      moduleLoad(ctx, vcc, gnd, power);
      const v = ctx.props[a.prop];
      const f = Math.max(0, Math.min(1, a.frac ? a.frac(v, ctx.props) : (v - a.min) / (a.max - a.min)));
      ctx.add({ type: 'V', a: ctx.n(a.out), b: ctx.n(gnd), v: f * ctx.vd(vcc, gnd), r: a.r ?? 1000 }, a.out);
      if (a.digital) {
        const on = a.digital.when(v, ctx.props);
        ctx.add({ type: 'V', a: ctx.n(a.digital.out), b: ctx.n(gnd), v: (a.digital.activeLow ? !on : on) ? ctx.vd(vcc, gnd) : 0, r: 1000 }, a.digital.out);
      }
    };
    infoFn ||= (ctx) => `${ctx.props[a.prop]} ${a.unit || ''} → ${a.out} ${ctx.vd(a.out, gnd).toFixed(2)} V`;
  } else if (sim?.digital) {
    const dg = sim.digital;
    defs = { [dg.prop]: 0, ...defaults };
    insp = [{ key: dg.prop, label: dg.label, type: 'select', options: [{ value: 0, label: dg.labels?.[0] || 'Off' }, { value: 1, label: dg.labels?.[1] || 'On' }] }, ...(inspector || [])];
    interact ||= 'toggle';
    toggleProp ||= dg.prop;
    simFn = (ctx) => {
      if (!powered(ctx)) return;
      moduleLoad(ctx, vcc, gnd, power);
      const on = !!ctx.props[dg.prop];
      ctx.add({ type: 'V', a: ctx.n(dg.out), b: ctx.n(gnd), v: (dg.activeLow ? !on : on) ? ctx.vd(vcc, gnd) : 0, r: dg.r ?? 1000 }, dg.out);
    };
    infoFn ||= (ctx) => `${dg.labels?.[ctx.props[dg.prop] ? 1 : 0] || (ctx.props[dg.prop] ? 'On' : 'Off')} → ${dg.out} ${(dg.activeLow ? !ctx.props[dg.prop] : ctx.props[dg.prop]) ? 'HIGH' : 'LOW'}`;
  }
  const hasLed = pwrLed && hasPin(vcc) && hasPin(gnd);
  const def = moduleDef({
    type, name, category, description: simFn ? description : `${description} Shown in 3D with its real pinout (its bus protocol is not simulated).`,
    simulated: !!simFn, defaults: defs, inspector: insp, interact, toggleProp, aliases, variants, modelProps,
    spec: {
      w, d, color: pcbColor, lift: 2.5, headers: [header, ...extra], corner: 1,
      holes: w >= 18 && d >= 18 ? [[2, d - 2, 1.1], [w - 2, d - 2, 1.1]] : [],
      draw(Pt) {
        pads(Pt, header);
        pinLabels(Pt, header, { side: 1, size: Math.min(0.85, 22 / Math.max(...list.map(([id]) => id.length * 8), 8)) });
        for (const h of extra) { pads(Pt, h); pinLabels(Pt, h, { side: -1, size: 0.6 }); }
        Pt.text(title ?? name.split(' (')[0].replace(/ module$/i, ''), w / 2, d - 3, Math.min(1.5, (w - 4) / Math.max(6, (title ?? name).length) * 1.6));
      },
    },
    build(k) {
      k.header(n, header.bx, header.by, { pins: 'down' });
      for (const h of extra) k.header(h.pins.length, h.bx, h.by, { pins: 'down' });
      if (hasLed && !deco.some((x) => x[0] === 'led')) k.statusLed('PWR', 0xff3030, w - 3, d / 2);
      return decorate(k, deco);
    },
    sim: simFn ? (ctx) => simFn(ctx) : undefined,
    visual: visual || (hasLed ? (ctx, g) => setStatusLed(g, 'PWR', powered(ctx) ? 1 : 0) : undefined),
    reset: reset || (hasLed ? (g) => setStatusLed(g, 'PWR', 0) : undefined),
    info: infoFn,
    summary: summary || (() => name),
    ...(specs ? { specs } : {}),
    ...rest,
  });
  return def;
}
export { pinList, std, MAT, leadGeometry, RoundedBoxGeometry, text, canvasTexture };
