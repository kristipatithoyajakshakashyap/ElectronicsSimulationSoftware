// Sound for every part that makes it. Audio "signals" are traced through the circuit: a board tone()/PWM
// pin, a function generator, a 555 output or an amplifier output, also through series resistors / coupling
// capacitors and transistor or MOSFET driver stages. Speakers, buzzers and piezos play whatever reaches
// them; amplifier modules pass their input on; MP3 players, FM radios and the Bluetooth receiver play music.
import { nodeKey } from '../../circuit/netlist.ts';
import { partDef } from '../registry.ts';

const MAX_HOPS = 3;

/** The audio signal on a net: { freq, wave } or null. */
export function netSignal(sim, net, depth = MAX_HOPS, seen = new Set()) {
  if (net === undefined || net === null || seen.has(net)) return null;
  seen.add(net);
  const topo = sim.topo();
  const gpio = topo.netGpio.get(net);
  const pin = gpio !== undefined ? sim.pins.get(gpio) : null;
  if (pin?.mode === 1) {
    if (pin.tone) return { freq: pin.tone.freq, wave: 'square' };
    if (pin.pwm !== null && pin.pwm > 0 && pin.pwm < 255 && pin.pwmFreq >= 20 && pin.pwmFreq <= 20000) return { freq: pin.pwmFreq, wave: 'square' };
  }
  const parts = sim.store.state.parts;
  const netOf = (p, id) => sim.world.netlist.netOf.get(nodeKey(p.id, id));
  for (const p of Object.values(parts)) {
    const def = partDef(p.type);
    if (!def?.audioOut) continue;
    for (const out of def.audioOut(p.props, sim.partState(p.id), (id) => netSignal(sim, netOf(p, id), depth - 1, new Set(seen)), (a, b) => sim.netVoltage(netOf(p, a)) - sim.netVoltage(netOf(p, b))) || []) {
      if (netOf(p, out.pin) === net && out.freq >= 20 && out.freq <= 20000) return out;
    }
  }
  if (depth <= 0) return null;
  for (const p of Object.values(parts)) {
    const def = partDef(p.type);
    if (!def) continue;
    // Series resistor, coupling capacitor, ferrite: the signal passes through.
    if (/^(resistor|cap-|ferrite|inductor)/.test(p.type)) {
      const ids = def.pins(p.props).map((q) => q.id);
      if (ids.length !== 2) continue;
      const [a, b] = ids.map((id) => netOf(p, id));
      if (a === net) { const s = netSignal(sim, b, depth - 1, seen); if (s) return s; }
      if (b === net) { const s = netSignal(sim, a, depth - 1, seen); if (s) return s; }
    }
    // Switching stage: a transistor / MOSFET whose base or gate carries the signal drives its collector or drain.
    const ids = def.pins(p.props).map((q) => q.id);
    const ctl = ids.includes('B') ? 'B' : ids.includes('G') ? 'G' : null;
    const out = ids.includes('C') ? 'C' : ids.includes('D') ? 'D' : null;
    if (ctl && out && netOf(p, out) === net) { const s = netSignal(sim, netOf(p, ctl), depth - 1, seen); if (s) return s; }
  }
  return null;
}

// ------------------------------------------------------------------ music loops (players, radios, BT)
const STATIONS = { 88.1: 0, 91.1: 1, 93.5: 2, 95.0: 3, 98.3: 4, 101.1: 5, 104.0: 6, 107.3: 7 };
const SONGS = [
  [[523, 1], [659, 1], [784, 1], [659, 1], [698, 2], [587, 2]], [[392, 1], [440, 1], [494, 1], [523, 3], [494, 1], [440, 2]],
  [[659, 1], [659, 1], [698, 1], [784, 1], [784, 1], [698, 1], [659, 1], [587, 1]], [[440, 2], [523, 1], [587, 1], [659, 2], [587, 2]],
  [[330, 1], [392, 1], [440, 2], [392, 1], [330, 1], [294, 2]], [[587, 1], [698, 1], [880, 2], [784, 1], [698, 1], [659, 2]],
  [[262, 1], [330, 1], [392, 1], [523, 2], [392, 1], [330, 2]], [[784, 1], [740, 1], [659, 1], [587, 1], [523, 2], [494, 2]],
];
function ac(sim) { return (sim.audioCtx ||= new (window.AudioContext || window.webkitAudioContext)()); }

/** Start (or keep) a looping sound for a part: kind = { song: n } | { noise: true }. Stops with stopLoop / sim stop. */
export function loop(sim, id, kind, volume = 0.06) {
  sim.loops ||= new Map();
  const key = JSON.stringify(kind);
  const cur = sim.loops.get(id);
  if (cur?.key === key) { cur.gain.gain.value = volume; return; }
  stopLoop(sim, id);
  try {
    const a = ac(sim);
    const gain = a.createGain();
    gain.gain.value = volume;
    gain.connect(a.destination);
    const st = { key, gain, stop: null };
    if (kind.noise) {
      const buf = a.createBuffer(1, a.sampleRate, a.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.35;
      const src = a.createBufferSource();
      src.buffer = buf; src.loop = true; src.connect(gain); src.start();
      st.stop = () => { try { src.stop(); } catch { /* stopped */ } };
    } else {
      const song = SONGS[kind.song % SONGS.length];
      const beat = 0.16 + (kind.song % 3) * 0.03;
      let i = 0, next = a.currentTime + 0.05;
      const schedule = () => {
        while (next < a.currentTime + 0.4) {
          const [f, len] = song[i % song.length];
          const o = a.createOscillator(), g = a.createGain();
          o.type = kind.song % 2 ? 'triangle' : 'square';
          o.frequency.value = f;
          g.gain.setValueAtTime(0, next);
          g.gain.linearRampToValueAtTime(0.6, next + 0.015);
          g.gain.exponentialRampToValueAtTime(0.01, next + beat * len * 0.95);
          o.connect(g).connect(gain);
          o.start(next); o.stop(next + beat * len);
          next += beat * len; i++;
        }
      };
      schedule();
      const timer = setInterval(schedule, 120);
      st.stop = () => clearInterval(timer);
    }
    sim.loops.set(id, st);
  } catch { /* audio unavailable */ }
}
export function stopLoop(sim, id) {
  const st = sim.loops?.get(id);
  if (!st) return;
  st.stop?.();
  try { st.gain.disconnect(); } catch { /* gone */ }
  sim.loops.delete(id);
}

// ------------------------------------------------------------------ attaching sound to parts
const both = (ctx, a, b) => netSignal(ctx.sim, ctx.n(a)) || netSignal(ctx.sim, ctx.n(b));
/** Passive sounders: play the signal reaching their terminals when current flows. */
function sink(def, a, b, { type = 'square', volume = 1 } = {}) {
  const prev = def.visual;
  def.visual = (ctx, g) => {
    prev?.(ctx, g);
    const s = both(ctx, a, b);
    if (s) ctx.sound(s.freq, { type: s.wave === 'sine' ? 'sine' : type, volume });
  };
}
/** Amplifier modules / chips: when powered, the input signal comes out of the outputs (and is heard). */
function amp(def, { vcc, gnd, inputs, outputs, gain = 1, minV = 2.5, audible = true }) {
  def.simulated = true;
  const prevSim = def.sim;
  def.sim = (ctx) => {
    prevSim?.(ctx);
    if (ctx.vd(vcc, gnd) < minV) return;
    ctx.add({ type: 'R', a: ctx.n(vcc), b: ctx.n(gnd), r: 600 }, 'iq');
    for (const i of inputs) ctx.add({ type: 'R', a: ctx.n(i), b: ctx.n(gnd), r: 20000 }, `in:${i}`);
  };
  def.audioOut = (props, state, sig, vd) => {
    if (vd(vcc, gnd) < minV) return [];
    const s = inputs.map(sig).find(Boolean);
    return s ? outputs.map((pin) => ({ ...s, pin })) : [];
  };
  const prev = def.visual;
  def.visual = (ctx, g) => {
    prev?.(ctx, g);
    if (!audible || ctx.vd(vcc, gnd) < minV) return;
    const s = inputs.map((i) => netSignal(ctx.sim, ctx.n(i))).find(Boolean);
    // Modules whose speaker sits on screw terminals (not pins) are heard directly; others through their speaker.
    if (s && !outputs.length) ctx.sound(s.freq, { type: s.wave === 'sine' ? 'sine' : 'square', volume: gain });
  };
  def.description = `${def.description || ''} Feed an audio signal (tone(), PWM, a function generator or a player's DAC output) into the input and it plays on the speaker.`.trim();
}
/** A track player: slots of MP3 files in Properties; plays track n on command (library or buttons). */
function player(def, { vcc, gnd, spk = [] }) {
  def.simulated = true;
  def.defaults = { ...(def.defaults || {}), slots: def.defaults?.slots || [] };
  if (!(def.inspector || []).some((f) => f.type === 'audio-slots')) def.inspector = [...(def.inspector || []), { key: 'slots', label: 'Tracks on the SD card', type: 'audio-slots', count: 8 }];
  const prevSim = def.sim;
  def.sim = (ctx) => { prevSim?.(ctx); if (ctx.vd(vcc, gnd) > 2.5) ctx.add({ type: 'R', a: ctx.n(vcc), b: ctx.n(gnd), r: 300 }, 'iq'); };
  const prev = def.visual;
  def.visual = (ctx, g) => {
    prev?.(ctx, g);
    const st = ctx.state;
    const cmds = st.cmds || [];
    st.cmds = [];
    if (ctx.vd(vcc, gnd) < 2.5) { if (cmds.length) ctx.warn('pwr', `${ctx.name} is not powered.`); return; }
    for (const c of cmds) {
      if (c.play !== undefined) { st.track = c.play; playTrack(ctx, c.play); }
      if (c.stop) { stopTrack(ctx); }
    }
    void spk;
  };
  const prevReset = def.reset;
  def.reset = (g, p) => { prevReset?.(g, p); };
}
function playTrack(ctx, n) {
  const st = ctx.state;
  stopTrack(ctx);
  const data = ctx.props.slots?.[n - 1];
  if (data) {
    try { const audio = new Audio(data); audio.volume = Math.min(1, (st.volume ?? 20) / 30); audio.play().catch(() => {}); st.audio = audio; } catch { /* no audio */ }
    return;
  }
  // No file loaded for this track: a short synthesized tune (different per track) so it is still audible.
  loop(ctx.sim, ctx.id, { song: (n - 1) % SONGS.length }, 0.05 * Math.min(1, (st.volume ?? 20) / 20));
  clearTimeout(st.endTimer);
  st.endTimer = setTimeout(() => stopLoop(ctx.sim, ctx.id), 6000);
}
function stopTrack(ctx) { const st = ctx.state; st.audio?.pause?.(); st.audio = null; stopLoop(ctx.sim, ctx.id); }
/** FM radio: plays the station it is tuned to (or static between stations). */
function radio(def, { vcc, gnd }) {
  def.simulated = true;
  def.defaults = { ...(def.defaults || {}), mhz: def.defaults?.mhz ?? 98.3 };
  def.inspector = [...(def.inspector || []), { key: 'mhz', label: 'Tuned frequency (MHz, also set by code)', type: 'range', min: 87.5, max: 108, step: 0.1 }];
  const prevSim = def.sim;
  def.sim = (ctx) => { prevSim?.(ctx); if (ctx.vd(vcc, gnd) > 2.5) ctx.add({ type: 'R', a: ctx.n(vcc), b: ctx.n(gnd), r: 250 }, 'iq'); };
  def.visual = (ctx, g) => {
    const on = ctx.vd(vcc, gnd) > 2.5;
    const mhz = ctx.state.mhz ?? ctx.props.mhz;
    if (!on || ctx.state.mute) { stopLoop(ctx.sim, ctx.id); return; }
    const station = Object.entries(STATIONS).find(([f]) => Math.abs(Number(f) - mhz) < 0.15);
    loop(ctx.sim, ctx.id, station ? { song: station[1] } : { noise: true }, station ? 0.05 : 0.025);
    void g;
  };
  def.info = (ctx) => { const mhz = ctx.state.mhz ?? ctx.props.mhz; const st = Object.keys(STATIONS).find((f) => Math.abs(Number(f) - mhz) < 0.15); return `${mhz.toFixed(1)} MHz · ${st ? 'station' : 'static'}`; };
  def.reset = () => {};
  def.description = `${def.description || ''} Stations play at 88.1, 91.1, 93.5, 95.0, 98.3, 101.1, 104.0 and 107.3 MHz; anywhere else you hear static.`.trim();
}

export function attachAudio(PARTS) {
  const p = (t) => PARTS[t];
  if (p('speaker-8ohm')) sink(p('speaker-8ohm'), '+', '-');
  if (p('buzzer-passive')) sink(p('buzzer-passive'), '+', '-');
  if (p('piezo-disc')) sink(p('piezo-disc'), '+', '-', { volume: 0.3 });
  if (p('ky-006')) sink(p('ky-006'), 'S', '-');
  for (const t of Object.keys(PARTS)) if (/^speaker-|^buzzer-passive-|^piezo-buzzer/.test(t) && t !== 'speaker-8ohm') { const ids = PARTS[t].pins(PARTS[t].defaults || {}).map((q) => q.id); if (ids.length === 2) sink(PARTS[t], ids[0], ids[1]); }
  // 555 / 556: their outputs carry the oscillation frequency.
  const f555 = (st) => (st?.rise?.[0] != null ? 1000 / (st.rise[1] - st.rise[0]) : 0);
  if (p('ic-555')) p('ic-555').audioOut = (props, st) => [{ pin: 'OUT', freq: f555(st?.T), wave: 'square' }];
  if (p('ic-556')) p('ic-556').audioOut = (props, st) => [{ pin: 'OUT1', freq: f555(st?.T1), wave: 'square' }, { pin: 'OUT2', freq: f555(st?.T2), wave: 'square' }];
  if (p('function-generator')) p('function-generator').audioOut = (props) => (props.on && props.wave !== 'dc' ? [{ pin: 'OUT', freq: props.freq, wave: props.wave === 'sine' ? 'sine' : 'square' }] : []);
  // Amplifier modules and chips.
  const A = (t, o) => p(t) && amp(p(t), o);
  A('pam8403', { vcc: 'VCC', gnd: 'GND', inputs: ['LIN', 'RIN'], outputs: ['LOUTP', 'ROUTP'] });
  A('pam8302', { vcc: 'VCC', gnd: 'GND', inputs: ['AIP'], outputs: ['OUTP'] });
  A('max98357a', { vcc: 'VIN', gnd: 'GND', inputs: ['DIN'], outputs: [], gain: 0.8 });
  A('tpa3116', { vcc: 'VINP', gnd: 'VINM', inputs: ['LIN', 'RIN'], outputs: [], minV: 4.5 });
  A('tda2030-module', { vcc: 'VCC', gnd: 'GND', inputs: ['IN'], outputs: [], minV: 6 });
  A('lm386-module', { vcc: 'VCC', gnd: 'GND', inputs: ['IN'], outputs: [], minV: 4 });
  A('ic-lm386', { vcc: 'VCC', gnd: 'GND', inputs: ['IN+', 'IN-'], outputs: ['OUT'], minV: 4 });
  A('ic-tda2030', { vcc: 'VCC', gnd: 'VEE', inputs: ['IN+'], outputs: ['OUT'], minV: 6 });
  A('ic-tda2003', { vcc: 'VS', gnd: 'GND', inputs: ['IN+'], outputs: ['OUT'], minV: 6 });
  A('ic-tda2822', { vcc: 'VCC', gnd: 'GND', inputs: ['IN1+', 'IN2+'], outputs: ['OUT1', 'OUT2'], minV: 2 });
  A('ic-tda7294', { vcc: 'VPP', gnd: 'VPN', inputs: ['IN+'], outputs: ['OUT'], minV: 10 });
  // Players and radios.
  if (p('yx5300')) player(p('yx5300'), { vcc: 'VCC', gnd: 'GND' });
  if (p('wtv020')) player(p('wtv020'), { vcc: 'VDD', gnd: 'GND', spk: ['SPKP', 'SPKM'] });
  if (p('dfplayer-mini')) {
    // Keeps its button mode; serial commands from the DFPlayer library are queued the same way.
    const d = p('dfplayer-mini');
    const prev = d.visual;
    d.visual = (ctx, g) => {
      prev?.(ctx, g);
      const st = ctx.state;
      const cmds = st.cmds || [];
      st.cmds = [];
      if (!ctx.powered('VCC', 'GND', 3.2)) return;
      for (const c of cmds) { if (c.play !== undefined) { st.track = c.play; playTrack(ctx, c.play); } if (c.stop) stopTrack(ctx); }
    };
  }
  if (p('tea5767')) radio(p('tea5767'), { vcc: 'VCC', gnd: 'GND' });
  if (p('rda5807')) radio(p('rda5807'), { vcc: 'VCC', gnd: 'GND' });
  const bt = p('bt-audio-receiver');
  if (bt) {
    bt.simulated = true;
    bt.defaults = { ...(bt.defaults || {}), phone: 1 };
    bt.inspector = [...(bt.inspector || []), { key: 'phone', label: 'Phone', type: 'select', options: [{ value: 0, label: 'Not connected' }, { value: 1, label: 'Connected, playing music' }] }];
    bt.sim = (ctx) => { if (ctx.vd('VCC', 'GND') > 3) ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 200 }, 'iq'); };
    bt.audioOut = (props, st, sig, vd) => (props.phone && vd('VCC', 'GND') > 3 ? [{ pin: 'LOUT', freq: 440, wave: 'sine' }, { pin: 'ROUT', freq: 440, wave: 'sine' }] : []);
    bt.visual = (ctx) => { if (ctx.props.phone && ctx.vd('VCC', 'GND') > 3) loop(ctx.sim, ctx.id, { song: 5 }, 0.045); else stopLoop(ctx.sim, ctx.id); };
    bt.info = (ctx) => (ctx.props.phone ? 'Streaming music from the phone' : 'Waiting for a phone');
  }
}
