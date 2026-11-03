// Output modules: relay, laser, vibration motor, passive buzzer, 8 Ω speaker, NeoPixel stick and ring.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { leadGeometry } from '../../render/leads.js';
import { canvasTexture, text } from '../../render/textures.ts';
import { M } from '../../render/materials.js';
import { KM, setStatusLed } from '../kit/kit.js';
import { moduleDef, pads } from './module.ts';
import { deviceOn } from './displays.js';

const P = 2.54;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

// ------------------------------------------------------------ 1-channel 5 V relay module
const relayIn = { kind: 'terminal', bx: 3, by: 13 + P, dir: 'y', pins: [['IN', 'IN (signal)'], ['VCC', 'VCC (5 V)'], ['GND', 'GND']] };
const relayOut = { kind: 'socket', bx: 46, by: 13 + 5.08, dir: 'y', pitch: 5.08, height: 9.95, pins: [['NO', 'NO (normally open)'], ['COM', 'COM (common)'], ['NC', 'NC (normally closed)']] };
const relay = moduleDef({
  type: 'relay-module', name: 'Relay module 5 V (1 channel)', category: 'Outputs',
  description: 'Switches up to 10 A with a 5 V coil. When IN is active, COM connects to NO (and disconnects from NC). The relay clicks like the real one.',
  spec: {
    w: 50, d: 26, color: '#4f7fc4', headers: [relayIn, relayOut], holes: [[3, 3, 1.4], [3, 23, 1.4]],
    draw(Pt) {
      pads(Pt, relayIn);
      relayIn.pins.forEach(([id], i) => Pt.text(id, 5.6, relayIn.by - i * P, 0.9, { align: 'left' }));
      ['NO', 'COM', 'NC'].forEach((id, i) => Pt.text(id, 40.5, relayOut.by - i * 5.08, 0.9, { align: 'right' }));
    },
  },
  defaults: { trigger: 'high' },
  inspector: [{ key: 'trigger', label: 'Trigger', type: 'select', options: [{ value: 'high', label: 'Active HIGH' }, { value: 'low', label: 'Active LOW' }] }],
  build(k) {
    k.header(3, relayIn.bx, relayIn.by, { dir: 'y', pins: 'up' });
    k.screwTerminal(3, 46, 13 + 5.08, { dir: 'y' });
    k.box(19, 15.5, 15.4, std(0x2f78c8, 0.4), 28, 13, { round: 0.8 });
    k.faceDecal(17, 13, (ctx, w, h) => {
      text(ctx, 'SRD-05VDC-SL-C', w / 2, h * 0.22, h * 0.1, { color: '#e8eef8', weight: 700 });
      text(ctx, '10A 250VAC  10A 30VDC', w / 2, h * 0.42, h * 0.075, { color: '#d0dbef', weight: 600 });
      text(ctx, '10A 125VAC  10A 28VDC', w / 2, h * 0.56, h * 0.075, { color: '#d0dbef', weight: 600 });
      text(ctx, 'SONGLE', w / 2, h * 0.8, h * 0.12, { color: '#e8eef8', weight: 800 });
    }, 28, 13 - 7.71, k.T + 7.8, { key: 'relay-face' });
    k.smd('Q', 13, 8, 0); k.smd('D', 13, 17, 1); k.smd('R', 10, 8, 1);
    k.statusLed('PWR', 0xff4040, 10, 22); k.statusLed('ON', 0x3dff6a, 15, 22);
  },
  sim(ctx) {
    const powered = ctx.powered('VCC', 'GND', 4);
    const inHigh = ctx.logic('IN');
    const on = !!(powered && (ctx.props.trigger === 'low' ? !inHigh : inHigh));
    ctx.state.on = on;
    ctx.add({ type: 'R', a: ctx.n('IN'), b: ctx.n('GND'), r: ctx.props.trigger === 'low' ? 1e9 : 2200 }, 'in');
    if (ctx.props.trigger === 'low' && powered) ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('IN'), r: 1000 }, 'in');
    if (on) ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 70 }, 'coil');
    ctx.add({ type: 'R', a: ctx.n('COM'), b: ctx.n('NO'), r: on ? 0.05 : 1e9 }, 'NO');
    ctx.add({ type: 'R', a: ctx.n('COM'), b: ctx.n('NC'), r: on ? 1e9 : 0.05 }, 'NC');
  },
  visual(ctx, g) {
    const on = !!ctx.state.on;
    if (ctx.state.shown !== undefined && ctx.state.shown !== on) ctx.click();
    ctx.state.shown = on;
    setStatusLed(g, 'PWR', ctx.powered('VCC', 'GND', 4) ? 1 : 0);
    setStatusLed(g, 'ON', on ? 1 : 0);
  },
  reset(g) { setStatusLed(g, 'PWR', 0); setStatusLed(g, 'ON', 0); },
  info: (ctx) => (ctx.state.on ? 'Energized: COM–NO closed' : 'Released: COM–NC closed'),
  summary: (p) => `Relay (active ${p.trigger.toUpperCase()})`,
});

// ------------------------------------------------------------ laser module KY-008
const laserHeader = { kind: 'lead', bx: 18.5 - 2, by: 7.5 + P, dir: 'y', pins: [['S', 'S (signal)'], ['MID', 'Middle (unused)', 'NC'], ['GND', '− (GND)']] };
const laser = moduleDef({
  type: 'laser-ky008', name: 'Laser module KY-008', category: 'Outputs',
  description: '650 nm red laser diode. Drive S HIGH to switch it on (~25 mA). Never look into a real laser beam.',
  spec: { w: 18.5, d: 15, color: '#33363b', lift: 2.5, headers: [laserHeader], draw(Pt) { pads(Pt, laserHeader); laserHeader.pins.forEach(([id], i) => Pt.text(id === 'MID' ? '' : id, 14.4, laserHeader.by - i * P, 0.8, { align: 'right' })); } },
  build(k) {
    k.header(3, laserHeader.bx, laserHeader.by, { dir: 'y', pins: 'down' });
    k.geo(new THREE.CylinderGeometry(3, 3, 9.5, 28).rotateZ(Math.PI / 2), std(0xc9a14e, 0.3, 0.9), 2.5, 7.5, k.T + 3.2);
    k.smd('R', 10, 3, 0);
    return (g) => {
      const tip = new THREE.Mesh(new THREE.CircleGeometry(1.2, 20).rotateY(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff1a0a, emissiveIntensity: 0 }));
      tip.position.set(-2.25 - 9.25 - 0.05, 2.5 + 1.6 + 3.2, 0);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 160, 8).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.55 }));
      beam.position.set(tip.position.x - 80, tip.position.y, 0);
      beam.visible = false;
      g.add(tip, beam);
      g.userData.laser = { tip, beam };
    };
  },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('S'), b: ctx.n('GND'), r: 120 }, 'D'); },
  visual(ctx, g) {
    const on = ctx.vd('S', 'GND') > 2.5;
    g.userData.laser.tip.material.emissiveIntensity = on ? 30 : 0;
    g.userData.laser.beam.visible = on;
  },
  reset(g) { g.userData.laser.tip.material.emissiveIntensity = 0; g.userData.laser.beam.visible = false; },
});

// ------------------------------------------------------------ vibration motor module
const vibHeader = { kind: 'lead', bx: 22 - 2, by: 10 + P, dir: 'y', pins: [['IN', 'IN'], ['VCC', 'VCC'], ['GND', 'GND']] };
const vibration = moduleDef({
  type: 'vibration-motor', name: 'Vibration motor module', category: 'Motors',
  description: '10 mm coin vibration motor with a transistor driver: drive IN HIGH to buzz (motor current comes from VCC, not the pin).',
  spec: { w: 22, d: 20, color: '#4f9c6a', lift: 2.5, headers: [vibHeader], draw(Pt) { pads(Pt, vibHeader); vibHeader.pins.forEach(([id], i) => Pt.text(id, 17.8, vibHeader.by - i * P, 0.8, { align: 'right' })); } },
  build(k) {
    k.header(3, vibHeader.bx, vibHeader.by, { dir: 'y', pins: 'down' });
    k.smd('Q', 13, 5, 0); k.smd('D', 13, 15, 0);
    return (g) => {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 2.7, 36), KM.steel);
      disc.position.set(6.5 - 11, 2.5 + 1.6 + 1.35, 0);
      g.add(disc);
      g.userData.disc = disc;
    };
  },
  sim(ctx) {
    ctx.add({ type: 'R', a: ctx.n('IN'), b: ctx.n('GND'), r: 1000 }, 'in');
    if (ctx.logic('IN') && ctx.powered('VCC', 'GND', 2.5)) ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 60 }, 'motor');
  },
  visual(ctx, g) {
    const on = Math.abs(ctx.current('motor')) > 0.01;
    const d = g.userData.disc;
    d.position.x = 6.5 - 11 + (on ? (Math.random() - 0.5) * 0.5 : 0);
    d.position.z = on ? (Math.random() - 0.5) * 0.5 : 0;
    if (on) ctx.sound(150, { type: 'sawtooth', volume: 0.4 });
  },
});

// ------------------------------------------------------------ passive buzzer
const passiveShared = (() => {
  let g;
  return () => {
    if (g) return g;
    const b = new MeshBuilder();
    b.cylinder(6, 6, 7.5, std(0x1a1b1d, 0.4), mat(0, 0.4 + 3.75, 0), 48);
    b.cylinder(5.6, 5.6, 0.4, std(0x2e7d4f, 0.5), mat(0, 0.2, 0), 48);
    b.add(leadGeometry([[3.81, 0.6, 0], [3.81, -2.5, 0]], 0.3), M.tin);
    b.add(leadGeometry([[-3.81, 0.6, 0], [-3.81, -2.5, 0]], 0.3), M.tin);
    const top = canvasTexture(256, 256, (ctx, w) => {
      ctx.fillStyle = '#1a1b1d'; ctx.fillRect(0, 0, w, w);
      ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(w / 2, w / 2, w * 0.08, 0, Math.PI * 2); ctx.fill();
      text(ctx, '+', w * 0.8, w / 2, 48, { color: '#e6e6e6', weight: 700 });
      text(ctx, '−', w * 0.2, w / 2, 48, { color: '#e6e6e6', weight: 700 });
    });
    g = new THREE.Group();
    g.add(b.build());
    const face = new THREE.Mesh(new THREE.CircleGeometry(6, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: top, roughness: 0.35 }));
    face.position.y = 7.92;
    g.add(face);
    return g;
  };
})();
const passiveBuzzer = {
  type: 'buzzer-passive', name: 'Passive buzzer', category: 'Outputs', simulated: true,
  description: 'Piezo transducer without an oscillator: it only sounds when driven with tone(pin, frequency).',
  leaded: true, insertDepth: 2.5, defaults: {},
  pins: () => [{ id: '-', label: 'Negative (−)', x: -3.81, y: 0, z: 0, kind: 'lead' }, { id: '+', label: 'Positive (+)', x: 3.81, y: 0, z: 0, kind: 'lead' }],
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: 42 }, 'BZ'); },
  visual(ctx) { ctx.sounder('+', 'BZ', 0.003, 0); },
  summary: () => 'Passive piezo buzzer',
  build() { return passiveShared().clone(); },
};

// ------------------------------------------------------------ 8 Ω speaker
const spkHeader = { kind: 'terminal', bx: 21 - 1.27, by: 44 - 2, dir: 'x', pins: [['+', 'Speaker +'], ['-', 'Speaker −']] };
const speaker = moduleDef({
  type: 'speaker-8ohm', name: 'Speaker 8 Ω 0.5 W', category: 'Audio & Voice',
  description: '40 mm 8 Ω speaker. Plays tone() signals and voice-module audio. Driving it straight from a pin draws far too much current — use a transistor or amplifier.',
  spec: { w: 42, d: 46, color: '#2a2c2f', headers: [spkHeader], outline: [[4, 0], [38, 0], [42, 4], [42, 46], [0, 46], [0, 4]], draw(Pt) { pads(Pt, spkHeader); } },
  build(k) {
    k.header(2, spkHeader.bx, spkHeader.by, { pins: 'up', plastic: KM.black });
    const cone = new THREE.MeshStandardMaterial({ color: 0x1d1e20, roughness: 0.9 });
    k.geo(new THREE.CylinderGeometry(20, 20, 3, 56), KM.steel, 21, 21, k.T + 1.5);
    k.geo(new THREE.CylinderGeometry(18.4, 12, 5, 56, 1, true), cone, 21, 21, k.T + 3.5);
    k.geo(new THREE.CircleGeometry(12, 48).rotateX(-Math.PI / 2), cone, 21, 21, k.T + 1.05);
    k.geo(new THREE.SphereGeometry(5.5, 32, 12, 0, Math.PI * 2, 0, 0.9), std(0x2b2d31, 0.5), 21, 21, k.T + 0.2);
    k.geo(new THREE.TorusGeometry(19.2, 0.9, 10, 56).rotateX(Math.PI / 2), std(0x2a2b2d, 0.8), 21, 21, k.T + 5.8);
  },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: 8 }, 'SPK'); },
  visual(ctx) { ctx.sounder('+', 'SPK', 0.005, 0, { type: 'square' }); },
});

// ------------------------------------------------------------ NeoPixel stick (8) and ring (12)
function pixelFinish(positions, y) {
  return (g) => {
    const mats = positions.map(([x, z]) => {
      const m = new THREE.MeshStandardMaterial({ color: 0xf5f5f2, roughness: 0.3, emissive: 0x000000, emissiveIntensity: 2.2 });
      const body = new THREE.Mesh(new RoundedBoxGeometry(5, 1.5, 5, 2, 0.3), new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.5 }));
      body.position.set(x, y + 0.75, z);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(1.9, 24).rotateX(-Math.PI / 2), m);
      lens.position.set(x, y + 1.52, z);
      g.add(body, lens);
      return m;
    });
    g.userData.pixels = { mats, version: -1 };
  };
}
function pixelVisual(ctx, g) {
  const px = g.userData.pixels;
  const dev = ctx.powered('VCC', 'GND', 3.5) ? deviceOn(ctx, 'neopixel', 'DIN') : null;
  const sig = dev ? dev.version : -1;
  if (sig === px.version) return;
  px.version = sig;
  px.mats.forEach((m, i) => {
    const c = dev?.shown[i] ?? 0;
    m.emissive.setRGB(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
  });
}
function pixelReset(g) { g.userData.pixels.mats.forEach((m) => m.emissive.setRGB(0, 0, 0)); g.userData.pixels.version = -1; }

const stickHeader = { kind: 'lead', bx: 2, by: 5 + P, dir: 'y', pins: [['DIN', 'DIN (data in)'], ['VCC', '5V'], ['GND', 'GND']] };
const neoStick = moduleDef({
  type: 'neopixel-stick', name: 'NeoPixel stick (8 × WS2812B)', category: 'Outputs',
  description: 'Eight addressable RGB LEDs. Use Adafruit_NeoPixel strip(8, PIN, NEO_GRB + NEO_KHZ800); strip.setPixelColor(i, r, g, b); strip.show();',
  spec: { w: 51, d: 10, color: '#2a2c2f', lift: 2.5, headers: [stickHeader], draw(Pt) { pads(Pt, stickHeader); } },
  build(k) { k.header(3, stickHeader.bx, stickHeader.by, { dir: 'y', pins: 'down' }); return pixelFinish(Array.from({ length: 8 }, (_, i) => [7.5 + i * 5.6 - 25.5, 0]), 2.5 + 1.6); },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 5000 }, 'supply'); },
  visual: pixelVisual,
  reset: pixelReset,
});

const ringHeader = { kind: 'terminal', bx: 18.5 - P, by: 18.5, dir: 'x', height: 6, pins: [['DIN', 'DIN'], ['VCC', '5V'], ['GND', 'GND']] };
const ringOutline = Array.from({ length: 48 }, (_, i) => [18.5 + 18.5 * Math.cos((i / 48) * Math.PI * 2), 18.5 + 18.5 * Math.sin((i / 48) * Math.PI * 2)]);
const neoRing = moduleDef({
  type: 'neopixel-ring', name: 'NeoPixel ring (12 × WS2812B)', category: 'Outputs',
  description: 'Twelve addressable RGB LEDs in a 37 mm ring. Wire DIN, 5V and GND with jumpers and drive it with Adafruit_NeoPixel.',
  spec: { w: 37, d: 37, color: '#2a2c2f', outline: ringOutline, headers: [ringHeader], draw(Pt) { Pt.circle(18.5, 18.5, 11.5, { fill: '#202226' }); pads(Pt, ringHeader); Pt.text('DIN  5V  GND', 18.5, 15.5, 1.1); } },
  build(k) {
    k.header(3, ringHeader.bx, ringHeader.by, { pins: 'up', height: 6 });
    return pixelFinish(Array.from({ length: 12 }, (_, i) => { const a = Math.PI / 2 - (i / 12) * Math.PI * 2; return [15 * Math.cos(a), -15 * Math.sin(a)]; }), 1.6);
  },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 5000 }, 'supply'); },
  visual: pixelVisual,
  reset: pixelReset,
});

export { pixelFinish, pixelVisual, pixelReset };
export const OUTPUTS = [relay, laser, passiveBuzzer, neoStick, neoRing];
export const MOTOR_EXTRAS = [vibration];
export const AUDIO_EXTRAS = [speaker];
