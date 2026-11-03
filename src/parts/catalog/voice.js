// Audio & voice modules: APR33A3 (8 messages), ISD1820 recorder, DFPlayer Mini, MAX4466 microphone.
// Messages are recorded from the computer's microphone or loaded from audio files in the Properties panel,
// and play through an 8 Ω speaker wired to the module's speaker pins — just like the real boards.
import * as THREE from 'three';
import { KM, setStatusLed } from '../kit/kit.js';
import { moduleDef, pads } from './module.ts';
import { nodeKey } from '../../circuit/netlist.ts';

const P = 2.54;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** A speaker part wired across the module's two speaker pins? */
function speakerOn(ctx, a, b) {
  const na = ctx.n(a), nb = ctx.n(b);
  for (const p of Object.values(ctx.sim.store.state.parts)) {
    if (p.type !== 'speaker-8ohm') continue;
    const s1 = ctx.sim.world.netlist.netOf.get(nodeKey(p.id, '+')), s2 = ctx.sim.world.netlist.netOf.get(nodeKey(p.id, '-'));
    if ((s1 === na && s2 === nb) || (s1 === nb && s2 === na)) return true;
  }
  return false;
}

/** Play a stored recording, or a short synthesized "voice" phrase that differs per message slot. */
function playMessage(ctx, slot) {
  const st = ctx.state;
  stopMessage(st);
  const data = ctx.props.slots?.[slot];
  if (data) {
    const audio = new Audio(data);
    audio.play().catch(() => {});
    st.audio = audio;
    st.until = ctx.sim.t + 30000;
    audio.onended = () => { st.until = ctx.sim.t; };
    return;
  }
  try {
    const ac = (ctx.sim.audioCtx ||= new (window.AudioContext || window.webkitAudioContext)());
    const notes = [[523, 659, 784], [784, 659, 523], [440, 554, 659, 880], [392, 392, 523], [659, 523, 659, 784], [330, 392, 494], [587, 698, 880], [880, 784, 659, 523]][slot % 8];
    const t0 = ac.currentTime + 0.02;
    notes.forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t0 + i * 0.18);
      g.gain.linearRampToValueAtTime(0.08, t0 + i * 0.18 + 0.02);
      g.gain.linearRampToValueAtTime(0, t0 + i * 0.18 + 0.17);
      o.connect(g).connect(ac.destination);
      o.start(t0 + i * 0.18); o.stop(t0 + i * 0.18 + 0.18);
    });
    st.until = ctx.sim.t + notes.length * 180;
  } catch { st.until = ctx.sim.t; }
}
function stopMessage(st) { if (st.audio) { st.audio.pause(); st.audio = null; } st.until = 0; }

// ------------------------------------------------------------ APR33A3 8-channel voice record/playback module
const aprHeader = { kind: 'terminal', bx: 4, by: 45 - 3, dir: 'x', pins: [['VCC', 'VCC (3–6.5 V)'], ['GND', 'GND'], ['M0', 'M0 (active LOW)'], ['M1', 'M1'], ['M2', 'M2'], ['M3', 'M3'], ['M4', 'M4'], ['M5', 'M5'], ['M6', 'M6'], ['M7', 'M7'], ['BUSY', 'BUSY (LOW while playing)']] };
const aprSpk = { kind: 'terminal', bx: 54.5, by: 22.5 + P / 2, dir: 'y', pins: [['SP+', 'Speaker +'], ['SP-', 'Speaker −']] };
const apr33a3 = moduleDef({
  type: 'apr33a3-voice', name: 'Voice module APR33A3 (8 messages)', category: 'Audio & Voice',
  description: 'Records and plays back up to 8 voice messages. Pull M0–M7 LOW (button or Arduino pin) to play that message through a speaker on SP+/SP−. Record messages in Properties.',
  spec: {
    w: 60, d: 45, color: '#4f9c6a', headers: [aprHeader, aprSpk], holes: [[3, 3, 1.5], [57, 3, 1.5], [57, 42, 1.5]],
    draw(Pt) {
      pads(Pt, aprHeader); pads(Pt, aprSpk);
      aprHeader.pins.forEach(([id], i) => Pt.text(id, aprHeader.bx + i * P, aprHeader.by - 2.2, 0.75, { rotate: -Math.PI / 2, align: 'right' }));
      Pt.text('SP+', 50.5, aprSpk.by, 0.9, { align: 'right' }); Pt.text('SP−', 50.5, aprSpk.by - P, 0.9, { align: 'right' });
      for (let i = 0; i < 8; i++) Pt.text(`M${i}`, 7 + i * 6, 3.6, 0.9);
      Pt.text('APR33A3 VOICE MODULE', 30, 30, 1.3);
      Pt.text('REC   PLAY', 44, 14.5, 0.9);
    },
  },
  defaults: { mode: 'play', slots: [] },
  dynamic: true,
  interact: 'press',
  inspector: [
    { key: 'mode', label: 'REC / PLAY switch', type: 'select', options: [{ value: 'play', label: 'PLAY' }, { value: 'rec', label: 'REC' }] },
    { key: 'slots', label: 'Messages (M0–M7)', type: 'audio-slots', count: 8 },
  ],
  build(k) {
    k.header(11, aprHeader.bx, aprHeader.by, { pins: 'up' });
    k.header(2, aprSpk.bx, aprSpk.by, { dir: 'y', pins: 'up', plastic: KM.white });
    k.soic(28, 22, 21, ['APR33A3', 'APLUS'], { ry: 0 });
    k.cyl(4.9, 5.2, KM.black, 46, 32, { segments: 32 });
    k.geo(new THREE.CircleGeometry(4.2, 32).rotateX(-Math.PI / 2), std(0x55595e, 0.8), 46, 32, k.T + 5.25);
    for (let i = 0; i < 8; i++) { k.box(4.2, 1.6, 4.2, KM.lightGray, 7 + i * 6, 8, { round: 0.3 }); k.cyl(1.2, 1.2, KM.dark, 7 + i * 6, 8, { y0: k.T + 1.6 }); }
    k.box(8.6, 3.6, 3.8, KM.steel, 44, 18, {});
    k.ecap(10, 22, { r: 2.5, h: 5, label: ['100', '10V'] });
    k.statusLed('PWR', 0xff4040, 52, 38); k.statusLed('BUSY', 0x3dff6a, 55, 38);
    return (g) => {
      const knob = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 1.8), KM.black);
      g.add(knob);
      g.userData.sw = knob;
    };
  },
  update(g, props) { if (g.userData.sw) g.userData.sw.position.set(44 - 30 + (props.mode === 'play' ? 1.3 : -1.3), 1.6 + 3.6 + 1.5, -(18 - 22.5)); },
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 2.8)) return;
    ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 400 }, 'supply');
    for (let i = 0; i < 8; i++) ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n(`M${i}`), r: 47000 }, `pu${i}`);   // internal pull-ups
    const busy = (ctx.state.until || 0) > ctx.t;
    ctx.add({ type: 'V', a: ctx.n('BUSY'), b: ctx.n('GND'), v: busy ? 0 : ctx.vd('VCC', 'GND'), r: 1000 }, 'BUSY');
    ctx.add({ type: 'R', a: ctx.n('SP+'), b: ctx.n('SP-'), r: 1e6 }, 'spk');
  },
  visual(ctx, g) {
    const st = ctx.state;
    const powered = ctx.powered('VCC', 'GND', 2.8);
    setStatusLed(g, 'PWR', powered ? 1 : 0);
    st.prev ||= Array(8).fill(1);
    for (let i = 0; i < 8; i++) {
      const level = ctx.input.pressed && i === 0 ? 0 : ctx.vd(`M${i}`, 'GND') > 1.5 ? 1 : 0;
      if (powered && st.prev[i] === 1 && level === 0) {
        if (ctx.props.mode === 'rec') ctx.warn('rec', `${ctx.name} is in REC mode — record messages with the Record buttons in Properties, then switch to PLAY.`);
        else if (!speakerOn(ctx, 'SP+', 'SP-')) ctx.warn('spk', `${ctx.name}: connect an 8 Ω speaker to SP+ and SP− to hear the messages.`);
        else { playMessage(ctx, i); ctx.sim.invalidate(); }
      }
      st.prev[i] = level;
    }
    const busy = (st.until || 0) > ctx.t;
    if (st.wasBusy && !busy) ctx.sim.invalidate();
    st.wasBusy = busy;
    setStatusLed(g, 'BUSY', busy ? 1 : 0);
  },
  reset(g) { setStatusLed(g, 'PWR', 0); setStatusLed(g, 'BUSY', 0); },
  info: (ctx) => `${ctx.props.mode.toUpperCase()} mode · ${(ctx.props.slots || []).filter(Boolean).length} of 8 messages recorded`,
});

// ------------------------------------------------------------ ISD1820 recorder
const isdHeader = { kind: 'terminal', bx: 3, by: 38 - 3, dir: 'x', pins: [['VCC', 'VCC (3–5 V)'], ['GND', 'GND'], ['REC', 'REC (HIGH = record)'], ['PLAYE', 'PLAYE (edge: play all)'], ['PLAYL', 'PLAYL (level: play while HIGH)'], ['FT', 'FT (feed-through)']] };
const isdSpk = { kind: 'terminal', bx: 36, by: 19 + P / 2, dir: 'y', pins: [['SP+', 'Speaker +'], ['SP-', 'Speaker −']] };
const isd1820 = moduleDef({
  type: 'isd1820-voice', name: 'Voice recorder ISD1820', category: 'Audio & Voice',
  description: 'Records one message (up to 10 s). A rising edge on PLAYE plays it once; PLAYL plays while HIGH. Record in Properties; wire a speaker to SP+/SP−.',
  spec: {
    w: 40, d: 38, color: '#c8504a', headers: [isdHeader, isdSpk],
    draw(Pt) {
      pads(Pt, isdHeader); pads(Pt, isdSpk);
      isdHeader.pins.forEach(([id], i) => Pt.text(id, isdHeader.bx + i * P, isdHeader.by - 2.2, 0.75, { rotate: -Math.PI / 2, align: 'right' }));
      Pt.text('ISD1820', 18, 8, 1.4); Pt.text('REC  PLAYE  PLAYL', 18, 14.5, 0.8);
    },
  },
  defaults: { slots: [] },
  dynamic: true,
  interact: 'press',
  inspector: [{ key: 'slots', label: 'Message', type: 'audio-slots', count: 1 }],
  build(k) {
    k.header(6, isdHeader.bx, isdHeader.by, { pins: 'up' });
    k.header(2, isdSpk.bx, isdSpk.by, { dir: 'y', pins: 'up', plastic: KM.white });
    k.soic(14, 18, 22, ['ISD1820PY'], {});
    k.cyl(4.9, 5.2, KM.black, 7, 22, { segments: 32 });
    for (let i = 0; i < 3; i++) { k.box(6, 3.4, 6, KM.lightGray, 8 + i * 9, 11, { round: 0.3 }); k.cyl(1.7, 1.2, KM.dark, 8 + i * 9, 11, { y0: k.T + 3.4 }); }
    k.statusLed('LED', 0xff4040, 30, 30);
  },
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 2.8)) return;
    ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 800 }, 'supply');
    for (const p of ['REC', 'PLAYE', 'PLAYL']) ctx.add({ type: 'R', a: ctx.n(p), b: ctx.n('GND'), r: 100000 }, `pd${p}`);
  },
  visual(ctx, g) {
    const st = ctx.state;
    const powered = ctx.powered('VCC', 'GND', 2.8);
    const pe = ctx.input.pressed || ctx.vd('PLAYE', 'GND') > 1.5;
    const pl = ctx.vd('PLAYL', 'GND') > 1.5;
    if (powered && pe && !st.pe) {
      if (speakerOn(ctx, 'SP+', 'SP-')) playMessage(ctx, 0);
      else ctx.warn('spk', `${ctx.name}: connect an 8 Ω speaker to SP+ and SP−.`);
    }
    if (powered && pl && !st.pl && speakerOn(ctx, 'SP+', 'SP-')) playMessage(ctx, 0);
    if (st.pl && !pl && st.audio) stopMessage(st);
    st.pe = pe; st.pl = pl;
    setStatusLed(g, 'LED', powered && ctx.vd('REC', 'GND') > 1.5 ? 1 : 0);
  },
  reset(g) { setStatusLed(g, 'LED', 0); },
});

// ------------------------------------------------------------ DFPlayer Mini (IO-button mode)
const dfL = { kind: 'lead', bx: 2.3, by: 22.9 / 2 - 4 * P, dir: 'x', pins: [['VCC', 'VCC'], ['RX', 'RX'], ['TX', 'TX'], ['DAC_R', 'DAC_R'], ['DAC_L', 'DAC_L'], ['SPK1', 'SPK1'], ['GND', 'GND'], ['SPK2', 'SPK2']] };
const dfR = { kind: 'lead', bx: 2.3, by: 22.9 / 2 + 4 * P, dir: 'x', pins: [['BUSY', 'BUSY'], ['USB-', 'USB−', 'NC'], ['USB+', 'USB+', 'NC'], ['ADK2', 'ADKEY2'], ['ADK1', 'ADKEY1'], ['IO2', 'IO2 (short: previous)'], ['GND2', 'GND', 'GND'], ['IO1', 'IO1 (short: next)']] };
const dfplayer = moduleDef({
  type: 'dfplayer-mini', name: 'MP3 player DFPlayer Mini', category: 'Audio & Voice',
  description: 'microSD MP3 player with a 3 W amplifier. Here it runs in button mode: briefly pull IO1 LOW for the next track, IO2 for the previous. Speaker on SPK1/SPK2.',
  spec: {
    w: 22.4, d: 22.9, color: '#2a2c2f', lift: 2.5, headers: [dfL, dfR],
    draw(Pt) { pads(Pt, dfL); pads(Pt, dfR); Pt.text('DFPlayer', 11.5, 10, 1.1); },
  },
  groups: [['GND', 'GND2']],
  defaults: { slots: [] },
  dynamic: true,
  inspector: [{ key: 'slots', label: 'Tracks on the SD card', type: 'audio-slots', count: 4 }],
  build(k) {
    k.header(8, dfL.bx, dfL.by, { pins: 'down' });
    k.header(8, dfR.bx, dfR.by, { pins: 'down' });
    k.box(14, 2, 15, KM.steel, 11.5, 10.5, { round: 0.3 });
    k.soic(16, 11.5, 3, ['YX5200'], {});
  },
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 3.2)) return;
    ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 250 }, 'supply');
    for (const p of ['IO1', 'IO2']) ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n(p), r: 47000 }, `pu${p}`);
    ctx.add({ type: 'V', a: ctx.n('BUSY'), b: ctx.n('GND'), v: (ctx.state.until || 0) > ctx.t ? 0 : ctx.vd('VCC', 'GND'), r: 1000 }, 'BUSY');
  },
  visual(ctx) {
    const st = ctx.state;
    const powered = ctx.powered('VCC', 'GND', 3.2);
    const io1 = ctx.vd('IO1', 'GND') > 1.5, io2 = ctx.vd('IO2', 'GND') > 1.5;
    const tracks = Math.max(1, (ctx.props.slots || []).filter(Boolean).length || 4);
    const go = (d) => {
      if (!speakerOn(ctx, 'SPK1', 'SPK2')) { ctx.warn('spk', `${ctx.name}: connect a speaker to SPK1 and SPK2.`); return; }
      st.track = (((st.track ?? -1) + d) % tracks + tracks) % tracks;
      playMessage(ctx, st.track);
    };
    if (powered && st.io1 && !io1) go(1);
    if (powered && st.io2 && !io2) go(-1);
    st.io1 = io1; st.io2 = io2;
  },
});

// ------------------------------------------------------------ MAX4466 electret microphone amplifier
const micHeader = { kind: 'lead', bx: 10 - P, by: 2.2, dir: 'x', pins: [['OUT', 'OUT (analog)'], ['GND', 'GND'], ['VCC', 'VCC (2.4–5 V)']] };
const mic = moduleDef({
  type: 'mic-max4466', name: 'Microphone amplifier MAX4466', category: 'Audio & Voice',
  description: 'Electret microphone with adjustable-gain amplifier. OUT sits at VCC/2 and swings with sound — read it with analogRead.',
  spec: { w: 20, d: 14, color: '#7a64b8', lift: 2.5, headers: [micHeader], draw(Pt) { pads(Pt, micHeader); micHeader.pins.forEach(([id], i) => Pt.text(id, micHeader.bx + i * P, 4.6, 0.75, { rotate: -Math.PI / 2, align: 'left' })); } },
  defaults: { level: 30 },
  inspector: [{ key: 'level', label: 'Sound level (%)', type: 'range', min: 0, max: 100, step: 1 }],
  dynamic: true,
  build(k) {
    k.cyl(4.9, 5.2, KM.black, 10, 9, { segments: 32 });
    k.geo(new THREE.CircleGeometry(4.2, 32).rotateX(-Math.PI / 2), std(0x55595e, 0.8), 10, 9, k.T + 5.25);
    k.header(3, micHeader.bx, micHeader.by, { pins: 'down' });
    k.soic(6, 16.5, 9, ['4466'], { pitch: 0.95, w: 1.6, ry: Math.PI / 2 });
  },
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 2.4)) return;
    const vcc = ctx.vd('VCC', 'GND');
    const swing = (ctx.props.level / 100) * 0.45 * Math.sin(ctx.t * 2.76) * (0.6 + 0.4 * Math.sin(ctx.t * 0.37));
    ctx.add({ type: 'V', a: ctx.n('OUT'), b: ctx.n('GND'), v: vcc * (0.5 + swing), r: 100 }, 'OUT');
  },
});

export const VOICE = [apr33a3, isd1820, dfplayer, mic];
