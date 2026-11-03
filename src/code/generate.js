// Generates a starter Arduino sketch from the wiring (pure: works on a plain circuit description).
//
// circuit = {
//   hasBoard, board?: { name, vcc, adcMax, ledBuiltin, io: { netName: { code, pwm, adc, out } } },
//   parts: [{ id, type, name, props, pins: { pinId: netId } }],
//   nets:  [{ id, named: ['GND', 'D13', ...] }],
// }
// Inputs become "signals" (a button press, a knob level, a distance…); every output reacts to the first
// matching signal, or runs a small demo when nothing drives it.

const UNO_IO = Object.fromEntries([
  ...Array.from({ length: 14 }, (_, i) => [`D${i}`, { code: String(i), pwm: [3, 5, 6, 9, 10, 11].includes(i), adc: false, out: true }]),
  ...Array.from({ length: 6 }, (_, i) => [`A${i}`, { code: `A${i}`, pwm: false, adc: true, out: true }]),
]);
const GROUND = ['GND', 'BAT−'];
const SUPPLY = ['5V', '3V3', 'VIN', '+9V', '+6V', '+3V7', 'VBUS', 'VSYS', 'PWR+'];

/** Analog-output parts: [pin id(s), constant base, variable suffix]. */
const ANALOG_SPECS = {
  potentiometer: ['W', 'POT', 'Value'], ldr: ['1|2', 'LIGHT_SENSOR', 'Level'], 'soil-moisture': ['AOUT', 'SOIL', 'Value'], 'mq2-gas': ['AO', 'GAS', 'Value'],
  'sound-ky038': ['AO', 'SOUND', 'Value'], 'flame-ky026': ['AO', 'FLAME', 'Value'], 'mic-max4466': ['OUT', 'MIC', 'Value'], lm35: ['OUT', 'TEMP_SENSOR', 'Raw'],
  tmp36: ['OUT', 'TEMP_SENSOR', 'Raw'], 'thermistor-ntc': ['1|2', 'THERMISTOR', 'Raw'],
  'trimpot-3296': ['W', 'TRIMMER', 'Value'], 'slide-pot': ['W', 'SLIDER', 'Value'], 'ldr-module': ['S', 'LIGHT_SENSOR', 'Level'], 'water-level': ['S', 'WATER_LEVEL', 'Value'],
  'pulse-sensor': ['S', 'PULSE', 'Signal'], 'rain-sensor': ['AO', 'RAIN', 'Value'], 'mq135-gas': ['AO', 'AIR_QUALITY', 'Value'], 'line-tcrt5000': ['AO', 'LINE_SENSOR', 'Value'],
  'acs712-5a': ['OUT', 'CURRENT_SENSOR', 'Raw'],
};

export function generateSketch(circuit) {
  const board = circuit.board;
  const io = board?.io || UNO_IO;
  const adcMax = board?.adcMax ?? 1023;
  const netById = new Map(circuit.nets.map((n) => [n.id, n]));
  const named = (netId) => netById.get(netId)?.named || [];
  const resistors = circuit.parts.filter((p) => p.type === 'resistor');
  const isIo = (n) => !!io[n];
  const pinCode = (n) => io[n].code;
  const pwm = (n) => !!io[n]?.pwm;

  /** The net itself plus nets one resistor away. */
  const reach = (netId) => {
    const out = [{ net: netId, through: null }];
    for (const r of resistors) {
      const [a, b] = [r.pins['1'], r.pins['2']];
      if (a === netId && b !== netId) out.push({ net: b, through: r });
      if (b === netId && a !== netId) out.push({ net: a, through: r });
    }
    return out;
  };
  const findIo = (netId, { direct = false } = {}) => {
    if (netId === undefined) return null;
    for (const hop of direct ? [{ net: netId, through: null }] : reach(netId)) {
      const pins = named(hop.net).filter(isIo).sort((x, y) => (io[y].adc ? 1 : 0) - (io[x].adc ? 1 : 0));
      if (pins.length) return { pin: pins[0], through: hop.through };
    }
    return null;
  };
  const reaches = (netId, names) => reach(netId).find((hop) => named(hop.net).some((n) => names.includes(n))) || null;
  const pinOf = (part, id) => findIo(part.pins[id], { direct: true })?.pin;

  const used = new Map();
  const constName = (base) => {
    const n = (used.get(base) || 0) + 1;
    used.set(base, n);
    return n === 1 ? `${base}_PIN` : `${base}${n}_PIN`;
  };
  const label = (p) => p.name;

  // ---------------------------------------------------------------- collect parts
  const leds = [], buttons = [], digitalIns = [], analogIns = [], buzzers = [], notes = [], conns = [];
  const extra = { includes: new Set(), globals: [], setup: [], readTop: [], act: [], helpers: [], prints: [], timed: false };
  const signals = { trigger: null, level: null, distance: null, temperature: null, distances: [] };
  const constants = [];
  const addConst = (name, pin, comment = '') => { constants.push(`const int ${name} = ${pinCode(pin)};${comment ? `   // ${comment}` : ''}`); return name; };

  for (const p of circuit.parts) {
    const t = p.type;
    if (t === 'traffic-light') {
      for (const [id, base] of [['R', 'RED_LIGHT'], ['Y', 'YELLOW_LIGHT'], ['G', 'GREEN_LIGHT']]) {
        const pin = pinOf(p, id);
        if (pin) leds.push({ part: p, pin, activeLow: false, resistor: { props: { ohms: 220 } }, kind: t, base });
      }
    } else if (t === 'buzzer-module') {
      const pin = pinOf(p, 'S');
      if (pin) leds.push({ part: p, pin, activeLow: false, resistor: { props: { ohms: 0 } }, kind: t, base: 'BUZZER' });
    } else if (t === 'led' || t === 'led-ir' || t === 'laser-ky008' || t === 'vibration-motor') {
      if (t === 'led' || t === 'led-ir') {
        const a = p.pins.A, k = p.pins.K;
        const aIo = findIo(a), kIo = findIo(k);
        const kGnd = reaches(k, GROUND), aSup = reaches(a, SUPPLY), aGnd = reaches(a, GROUND);
        if (aIo && kGnd) leds.push({ part: p, pin: aIo.pin, activeLow: false, resistor: aIo.through || kGnd.through });
        else if (kIo && aSup) leds.push({ part: p, pin: kIo.pin, activeLow: true, resistor: kIo.through || aSup.through });
        else if (kIo && aGnd) notes.push(`${label(p)} on ${kIo.pin} looks reversed: the longer leg (anode, +) should face the Arduino pin.`);
      } else {
        const pin = pinOf(p, t === 'laser-ky008' ? 'S' : 'IN');
        if (pin) leds.push({ part: p, pin, activeLow: false, resistor: { props: { ohms: 0 } }, kind: t });
      }
    } else if (['pushbutton', 'pushbutton-12mm', 'tact-switch-6x6', 'tact-switch-2pin', 'button-panel-16', 'button-arcade'].includes(t)) {
      const s1 = p.pins['1a'], s2 = p.pins['2a'];
      for (const [ioNet, other] of [[s1, s2], [s2, s1]]) {
        const pin = findIo(ioNet, { direct: true });
        if (!pin) continue;
        if (reaches(other, GROUND)) { buttons.push({ part: p, pin: pin.pin, mode: 'INPUT_PULLUP', pressed: 'LOW' }); break; }
        if (reaches(other, SUPPLY)) {
          if (!reaches(ioNet, GROUND)) notes.push(`${label(p)} on ${pin.pin} switches to 5V but has no pull-down resistor; wire its other side to GND instead (the code uses the internal pull-up).`);
          buttons.push({ part: p, pin: pin.pin, mode: reaches(ioNet, GROUND) ? 'INPUT' : 'INPUT_PULLUP', pressed: reaches(ioNet, GROUND) ? 'HIGH' : 'LOW' });
          break;
        }
      }
    } else if (['switch-slide', 'switch-tilt', 'switch-reed'].includes(t)) {
      const ids = t === 'switch-slide' ? ['A', 'B', 'C'] : ['1', '2'];
      const pinId = ids.find((id) => pinOf(p, id));
      if (pinId) digitalIns.push({ part: p, pin: pinOf(p, pinId), mode: 'INPUT_PULLUP', active: 'LOW', base: { 'switch-slide': 'SWITCH', 'switch-tilt': 'TILT', 'switch-reed': 'REED' }[t], var: { 'switch-slide': 'switchOn', 'switch-tilt': 'upright', 'switch-reed': 'magnetNear' }[t] });
    } else if (['pir-hc-sr501', 'ir-obstacle', 'touch-ttp223', 'hall-ky003', 'vibration-sw420', 'ir-receiver-vs1838b'].includes(t)) {
      const [pinId, active, base, v] = { 'pir-hc-sr501': ['OUT', 'HIGH', 'PIR', 'motionDetected'], 'ir-obstacle': ['OUT', 'LOW', 'OBSTACLE', 'obstacleAhead'], 'touch-ttp223': ['IO', 'HIGH', 'TOUCH', 'touched'], 'hall-ky003': ['S', 'LOW', 'HALL', 'magnetNear'], 'vibration-sw420': ['DO', 'HIGH', 'VIBRATION', 'vibrating'], 'ir-receiver-vs1838b': ['OUT', 'LOW', 'IR_RECEIVER', 'irSignal'] }[t];
      const pin = pinOf(p, pinId);
      if (pin) digitalIns.push({ part: p, pin, mode: 'INPUT', active, base, var: v });
    } else if (ANALOG_SPECS[t]) {
      const spec = ANALOG_SPECS[t];
      const pin = spec[0].split('|').map((id) => pinOf(p, id)).find(Boolean);
      if (!pin) continue;
      if (!io[pin].adc) { notes.push(`${label(p)} is on ${pin}; move it to an analog input to read it.`); continue; }
      analogIns.push({ part: p, pin, base: spec[1], suffix: spec[2], temp: t === 'lm35' ? 0 : t === 'tmp36' ? 0.5 : null });
    } else if (t === 'buzzer' || t === 'buzzer-passive' || t === 'speaker-8ohm') {
      const io2 = findIo(p.pins['+']);
      if (io2 && reaches(p.pins['-'], GROUND)) buzzers.push({ part: p, pin: io2.pin, passive: t !== 'buzzer' });
      if (t === 'speaker-8ohm' && io2) notes.push(`${label(p)} on ${io2.pin}: a pin cannot drive 8 Ω safely — use an NPN transistor (or amplifier) and a ~100 Ω series resistor.`);
    } else {
      conns.push(p);
    }
  }

  // ---------------------------------------------------------------- header comment
  const lines = [];
  const out = (s = '') => lines.push(s);
  out('// Auto-generated by OpenBench from the wiring on your bench.');
  out('// It updates as you connect parts. Edit freely: once you change it, auto-update pauses.');

  if (!circuit.hasBoard) {
    out('//');
    out('// Add a microcontroller board to the bench and wire parts to its pins to generate code.');
    out('');
    out('void setup() {');
    out('}');
    out('');
    out('void loop() {');
    out('}');
    return lines.join('\n');
  }

  // Repeated digital inputs (two tilt switches …) get distinct loop variables.
  { const seen = {}; for (const d of digitalIns) { seen[d.var] = (seen[d.var] || 0) + 1; if (seen[d.var] > 1) d.var = `${d.var}_${seen[d.var]}`; } }
  // Name pin constants for the simple parts.
  for (const l of leds) l.name = constName(l.base || (l.kind === 'laser-ky008' ? 'LASER' : l.kind === 'vibration-motor' ? 'VIBRATION' : l.part.type === 'led-ir' ? 'IR_LED' : `${(l.part.props.color || 'LED').toUpperCase()}_LED`));
  for (const b of buttons) b.name = constName('BUTTON');
  for (const d of digitalIns) d.name = constName(d.base);
  for (const a of analogIns) a.name = constName(a.base);
  for (const z of buzzers) z.name = constName(z.part.type === 'speaker-8ohm' ? 'SPEAKER' : 'BUZZER');

  // ---------------------------------------------------------------- modules (recipes)
  const R = makeRecipes({ pinOf, findIo, addConst, extra, signals, notes, adcMax, label, pinCode, pwm, board, io });
  // Several parts of the same type: the recipes use fixed names (TRIG_PIN, servo, readDistanceCm …), so
  // the code each later instance adds gets every name it declares renamed with a suffix (TRIG_PIN_2,
  // servo_2, readDistanceCm_2 …). Two HC-SR04s then give two independent, compiling readers.
  const instances = new Map();
  const genericVars = new Set();
  const DECL = /^\s*(?:(?:static|const|unsigned|signed|volatile|long|short)\s+)*[A-Za-z_][\w:<>]*\s*[*&]?\s+([A-Za-z_]\w*)\s*(?=[=;(\[,{])/;
  const runInstance = (fn, p) => {
    const n = (instances.get(p.type) || 0) + 1;
    instances.set(p.type, n);
    const keys = ['globals', 'setup', 'readTop', 'act', 'helpers', 'prints'];
    const at = Object.fromEntries(keys.map((k) => [k, extra[k].length]));
    const c0 = constants.length, d0 = signals.distances.length;
    const sig0 = { trigger: signals.trigger, level: signals.level, distance: signals.distance, temperature: signals.temperature };
    fn.call(R, p);
    if (n === 1) return;
    const names = new Set();
    for (const line of constants.slice(c0)) { const m = /const int (\w+)/.exec(line); if (m) names.add(m[1]); }
    const linesOf = (e) => (typeof e === 'function' ? String(e({ pressed: null, level: null, near: null, hot: null, adcMax })).split('\n') : String(e).split('\n'));
    for (const k of ['globals', 'readTop', 'act']) for (const e of extra[k].slice(at[k])) for (const line of linesOf(e)) { const m = DECL.exec(line); if (m && !/^(if|for|while|switch|return|else)$/.test(m[1])) names.add(m[1]); }
    for (const h of extra.helpers.slice(at.helpers)) { const m = /^\s*[\w:<>*&\s]+?\s([A-Za-z_]\w*)\s*\([^;{]*\)\s*\{/.exec(String(h)); if (m) names.add(m[1]); }
    if (!names.size) return;
    // Never a member after "." or "->" (display.display() stays a method call).
    const re = new RegExp(`(?<![.\\w]|->)\\b(${[...names].join('|')})\\b`, 'g');
    const renStr = (s) => String(s).replace(re, `$1_${n}`);
    const ren = (s) => (typeof s === 'function' ? (...a) => renStr(s(...a)) : Array.isArray(s) ? s.map(renStr) : renStr(s));
    for (let i = c0; i < constants.length; i++) constants[i] = ren(constants[i]);
    for (const k of ['globals', 'setup', 'readTop', 'act', 'helpers']) for (let i = at[k]; i < extra[k].length; i++) extra[k][i] = ren(extra[k][i]);
    for (let i = at.prints; i < extra.prints.length; i++) extra.prints[i] = [`${extra.prints[i][0]} #${n}`, renStr(extra.prints[i][1])];
    for (let i = d0; i < signals.distances.length; i++) signals.distances[i] = renStr(signals.distances[i]);
    for (const k of Object.keys(sig0)) if (signals[k] && signals[k] !== sig0[k]) signals[k] = { ...signals[k], expr: renStr(signals[k].expr) };
  };
  for (const p of conns) if (R[p.type]) runInstance(R[p.type], p);
  // Any other part wired to the board still gets pins and working starter code.
  for (const p of conns) if (!R[p.type]) genericPart(p);
  // Identical setup lines from several instances (Wire.begin(), SPI.begin() …) run once.
  extra.setup = extra.setup.filter((s, i, a) => a.indexOf(s) === i || /_\d+\b/.test(s));

  function genericPart(p) {
    const links = Object.entries(p.pins).map(([pinId, net]) => ({ pinId, io: findIo(net, { direct: true }) })).filter((x) => x.io);
    if (!links.length) return;
    let base = (p.type.replace(/^(ic|bjt|mosfet|reg)-/, '').replace(/[^a-z0-9]+/gi, '_') || 'PART').toUpperCase();
    if (/^\d/.test(base)) base = `IC${base}`;   // identifiers cannot start with a digit (7805 -> IC7805)
    const isOut = (pinId) => /^(Q\w*|\d?Y\d?|OUT\d*|DOUT|SO|QH|DO|AO|S|TX|INT|ALRT|ECHO|BUSY)$/i.test(pinId);
    const sensorLike = ['Sensors', 'Inputs'].includes(p.category);
    (extra.conns ||= []).push(`${links.map((l) => l.io.pin).join(', ')} <-> ${label(p)} ${links.map((l) => l.pinId).join(', ')}`);
    for (const { pinId, io: x } of links) {
      const constBase = `${base}_${pinId.replace(/[^a-z0-9]/gi, '')}`.toUpperCase();
      const name = constName(constBase);
      addConst(name, x.pin, `${label(p)} ${p.pinLabels?.[pinId] ?? pinId}`);
      // Variable names stay unique too (TC4420 OUT2 of one chip vs OUT of a second chip → tc4420Out2).
      let v = varName(name, '');
      for (let k = 2; genericVars.has(v); k++) v = `${varName(name, '')}_${k}`;
      genericVars.add(v);
      if (sensorLike || (p.category === 'ICs' && isOut(pinId))) {
        const analog = io[x.pin].adc && /^(A\d|AO|AOUT|S|OUT|SIG|W|VR[XY])$/i.test(pinId) && !/DO/.test(pinId);
        extra.setup.push(`pinMode(${name}, INPUT);`);
        if (analog) { extra.readTop.push(`int ${v} = analogRead(${name});`); extra.prints.push([prettyName(name), v]); signals.level ||= { expr: v, max: adcMax }; }
        else { extra.readTop.push(`int ${v} = digitalRead(${name});`); extra.prints.push([prettyName(name), v]); signals.trigger ||= { expr: `${v} == HIGH` }; }
      } else {
        extra.setup.push(`pinMode(${name}, OUTPUT);`);
        extra.timed = true;
        extra.act.push((s) => (s.pressed ? `  digitalWrite(${name}, ${s.pressed} ? HIGH : LOW);   // ${label(p)}`
          : `  digitalWrite(${name}, (now / ${500 + 250 * (links.indexOf(links.find((l) => l.pinId === pinId)) % 4)}) % 2 ? HIGH : LOW);   // ${label(p)}: toggle to see it work`));
      }
    }
  }

  // Signals from simple inputs (first of each kind wins).
  if (buttons.length) signals.trigger ||= { expr: varName(buttons[0].name, 'Pressed') };
  if (digitalIns.length) signals.trigger ||= { expr: digitalIns[0].var };
  const levelIn = analogIns.find((a) => a.temp === null);
  if (levelIn) signals.level ||= { expr: varName(levelIn.name, levelIn.suffix), max: adcMax };
  analogIns.filter((a) => a.temp !== null).forEach((a, i) => { a.tempVar = i ? `temperatureC_${i + 1}` : 'temperatureC'; });
  const tempIn = analogIns.find((a) => a.temp !== null);
  if (tempIn) signals.temperature ||= { expr: 'temperatureC' };

  const hasInputs = !!(signals.trigger || signals.level || signals.distance || signals.temperature);
  const anything = leds.length + buttons.length + digitalIns.length + analogIns.length + buzzers.length + extra.act.length + extra.setup.length;

  if (!anything) {
    out('//');
    out(`// Nothing is wired to the ${board?.name ?? 'board'}'s pins yet, so this blinks the on-board LED.`);
    for (const n of notes) out(`// Note: ${n}`);
    out('');
    out('void setup() {');
    out('  pinMode(LED_BUILTIN, OUTPUT);');
    out('}');
    out('');
    out('void loop() {');
    out('  digitalWrite(LED_BUILTIN, HIGH);');
    out('  delay(500);');
    out('  digitalWrite(LED_BUILTIN, LOW);');
    out('  delay(500);');
    out('}');
    return lines.join('\n');
  }

  out('//');
  out('// Connections found:');
  for (const l of leds) {
    const via = l.kind ? '' : l.resistor ? ` through a ${fmtOhms(l.resistor.props.ohms)} resistor` : ' (no series resistor!)';
    out(`//   ${l.pin.padEnd(4)} -> ${label(l.part)}${l.activeLow ? ' cathode (lights when the pin is LOW)' : ''}${via}`);
  }
  for (const b of buttons) out(`//   ${b.pin.padEnd(4)} <- ${label(b.part)} (pressed = ${b.pressed})`);
  for (const d of digitalIns) out(`//   ${d.pin.padEnd(4)} <- ${label(d.part)}`);
  for (const a of analogIns) out(`//   ${a.pin.padEnd(4)} <- ${label(a.part)}${a.part.type === 'potentiometer' ? ' wiper' : ''}`);
  for (const z of buzzers) out(`//   ${z.pin.padEnd(4)} -> ${label(z.part)}`);
  for (const c of extra.conns || []) out(`//   ${c}`);
  for (const l of leds) if (!l.resistor && !l.kind) notes.push(`${label(l.part)} has no series resistor. Add ~220 Ω or it can burn out.`);
  for (const n of notes) out(`// Note: ${n}`);
  out('');

  for (const inc of extra.includes) out(`#include <${inc}>`);
  if (extra.includes.size) out('');
  for (const x of leds) out(`const int ${x.name} = ${pinCode(x.pin)};`);
  for (const x of buttons) out(`const int ${x.name} = ${pinCode(x.pin)};`);
  for (const x of digitalIns) out(`const int ${x.name} = ${pinCode(x.pin)};`);
  for (const x of analogIns) out(`const int ${x.name} = ${pinCode(x.pin)};`);
  for (const x of buzzers) out(`const int ${x.name} = ${pinCode(x.pin)};`);
  for (const c of constants) out(c);
  out('');
  const analog = analogIns.length || extra.prints.length;
  if (analog) out('unsigned long lastPrint = 0;');
  for (const g of extra.globals) out(g);
  if (analog || extra.globals.length) out('');
  for (const h of extra.helpers) { out(h); out(''); }

  out('void setup() {');
  for (const l of leds) out(`  pinMode(${l.name}, OUTPUT);`);
  for (const z of buzzers) out(`  pinMode(${z.name}, OUTPUT);`);
  for (const b of buttons) out(`  pinMode(${b.name}, ${b.mode});`);
  for (const d of digitalIns) out(`  pinMode(${d.name}, ${d.mode});`);
  if (analog) out('  Serial.begin(9600);');
  for (const s of extra.setup) out(`  ${s}`);
  out('}');
  out('');
  out('void loop() {');

  // ---------------------------------------------------------------- plain demo: blink / chase with delay()
  if (!hasInputs && !extra.act.length) {
    if (leds.length <= 1) {
      out('  // Turn on, wait, turn off, wait.');
      for (const l of leds) out(`  ${write(l, true)}`);
      for (const z of buzzers) out(`  tone(${z.name}, 1000);`);
      out('  delay(500);');
      for (const l of leds) out(`  ${write(l, false)}`);
      for (const z of buzzers) out(`  noTone(${z.name});`);
      out('  delay(500);');
    } else {
      out('  // Light each LED in turn (a "chaser").');
      for (const l of leds) {
        out(`  ${write(l, true)}`);
        for (const z of buzzers) out(`  tone(${z.name}, 880, 60);`);
        out('  delay(250);');
        out(`  ${write(l, false)}`);
      }
    }
    out('}');
    return lines.join('\n');
  }

  // ---------------------------------------------------------------- reactive loop
  const timed = extra.timed || (!hasInputs);
  if (timed) out('  unsigned long now = millis();');
  if (buttons.length || digitalIns.length || analogIns.length || extra.readTop.length) out('  // Read the inputs.');
  for (const b of buttons) out(`  bool ${varName(b.name, 'Pressed')} = digitalRead(${b.name}) == ${b.pressed};`);
  for (const d of digitalIns) out(`  bool ${d.var} = digitalRead(${d.name}) == ${d.active};`);
  for (const a of analogIns) {
    const v = varName(a.name, a.suffix);
    out(`  int ${v} = analogRead(${a.name});   // 0..${adcMax}`);
    if (a.temp !== null) out(`  float ${a.tempVar} = (${v} * ${(board?.vcc ?? 5).toFixed(1)} / ${adcMax}.0${a.temp ? ` - ${a.temp}` : ''}) * 100.0;`);
  }
  for (const r of extra.readTop) out(`  ${r}`);
  out('');
  out('  // Drive the outputs.');
  const pressed = signals.trigger?.expr;
  const level = signals.level ? signals.level.expr : null;
  const near = signals.distance ? `${signals.distance.expr} < 20` : null;
  const hot = signals.temperature ? `${signals.temperature.expr} > 30` : null;
  const blinkCond = '(now / 500) % 2 == 0';
  for (const l of leds) {
    if (level && pwm(l.pin) && !pressed && !near) {
      const lv = `map(${level}, 0, ${adcMax}, 0, 255)`;
      out(`  analogWrite(${l.name}, ${l.activeLow ? `255 - ${lv}` : lv});   // knob sets brightness`);
    } else if (level && pwm(l.pin) && pressed) {
      const lv = `map(${level}, 0, ${adcMax}, 0, 255)`;
      out(`  analogWrite(${l.name}, ${pressed} ? ${l.activeLow ? `255 - ${lv}` : lv} : ${l.activeLow ? 255 : 0});`);
    } else if (pressed || near || hot) {
      out(`  ${writeExpr(l, pressed || near || hot)}`);
    } else if (level) {
      const isLdr = analogIns.find((a) => varName(a.name, a.suffix) === level)?.part.type === 'ldr';
      out(isLdr
        ? `  ${writeExpr(l, `${level} < ${Math.round(adcMax * 0.3)}`)}   // night light: on when it is dark`
        : `  ${writeExpr(l, `${level} > ${Math.round(adcMax / 2)}`)}   // on past half-way${pwm(l.pin) ? '' : ' (use a PWM pin for dimming)'}`);
    } else {
      out(`  ${writeExpr(l, blinkCond)}   // blink`);
    }
  }
  // Buzzers. An active buzzer just needs power (digitalWrite); a passive one needs a tone. tone() drives only
  // one pin at a time on an Arduino, so passive buzzers take turns: the first whose condition holds plays.
  const buzzCond = (z, i) => {
    const dist = signals.distances[i] ?? signals.distances[0];
    if (pressed) return [pressed, 1000, ''];
    if (dist) return [`${dist} < 20`, 1500, '   // beep when something is close'];
    if (hot) return [hot, 2000, ''];
    if (level) return [null, `map(${level}, 0, ${adcMax}, 200, 2000)`, '   // knob sets the pitch'];
    return [blinkCond, 880, ''];
  };
  const passive = buzzers.filter((z) => z.passive);
  buzzers.forEach((z, i) => {
    if (z.passive) return;
    const [cond, , note] = buzzCond(z, i);
    out(`  digitalWrite(${z.name}, ${cond ? `(${cond}) ? HIGH : LOW` : 'HIGH'});${note}`);
  });
  if (passive.length === 1) {
    const z = passive[0], [cond, f, note] = buzzCond(z, buzzers.indexOf(z));
    out(cond ? `  if (${cond}) tone(${z.name}, ${f}); else noTone(${z.name});${note}` : `  tone(${z.name}, ${f});${note}`);
  } else if (passive.length > 1) {
    out('  // tone() can drive only one pin at a time: the first passive buzzer whose condition holds plays.');
    passive.forEach((z, k) => {
      const [cond, f] = buzzCond(z, buzzers.indexOf(z));
      const others = passive.filter((o) => o !== z).map((o) => `noTone(${o.name}); `).join('');
      out(`  ${k ? '} else ' : ''}if (${cond || 'true'}) { ${others}tone(${z.name}, ${f});`);
    });
    out(`  } else { ${passive.map((o) => `noTone(${o.name});`).join(' ')} }`);
  }

  for (const a of extra.act) out(typeof a === 'function' ? a({ pressed, level, near, hot, adcMax }) : a);

  if (analog) {
    out('');
    out('  // Print the readings 5 times a second (open the Serial Monitor).');
    out('  if (millis() - lastPrint > 200) {');
    out('    lastPrint = millis();');
    const vals = [
      ...analogIns.map((a) => [prettyName(a.name), a.temp !== null ? a.tempVar : varName(a.name, a.suffix)]),
      ...extra.prints,
    ];
    vals.forEach(([n, v], i) => {
      out(`    Serial.print("${n}: ");`);
      out(`    Serial.${i === vals.length - 1 ? 'println' : 'print'}(${v});`);
      if (i < vals.length - 1) out('    Serial.print("   ");');
    });
    out('  }');
  }
  out('  delay(10);');
  out('}');
  return lines.join('\n');
}

// ------------------------------------------------------------------ module recipes
function makeRecipes(c) {
  const { pinOf, addConst, extra, signals, notes, adcMax, label, pwm, board, io } = c;
  const conn = (s) => (extra.conns ||= []).push(s);
  const valueExpr = () => (signals.distance ? `String(${signals.distance.expr}) + " cm"`
    : signals.temperature ? `String(${signals.temperature.expr}, 1) + " C"`
      : signals.level ? `String(${signals.level.expr})`
        : signals.trigger ? `(${signals.trigger.expr} ? "ON " : "OFF")`
          : 'String(millis() / 1000) + " s"');
  const numberExpr = () => (signals.distance ? signals.distance.expr : signals.temperature ? `(int)${signals.temperature.expr}` : signals.level ? signals.level.expr : 'millis() / 1000');
  // Inputs first (so outputs can react to them), then outputs: recipes push actions that are rendered in order.
  return {
    'hc-sr04'(p) {
      const trig = pinOf(p, 'TRIG'), echo = pinOf(p, 'ECHO');
      if (!trig || !echo) return;
      addConst('TRIG_PIN', trig); addConst('ECHO_PIN', echo);
      conn(`${trig} -> ${label(p)} Trig, ${echo} <- Echo`);
      extra.setup.push('pinMode(TRIG_PIN, OUTPUT);', 'pinMode(ECHO_PIN, INPUT);');
      extra.helpers.push([
        'long readDistanceCm() {',
        '  digitalWrite(TRIG_PIN, LOW);',
        '  delayMicroseconds(2);',
        '  digitalWrite(TRIG_PIN, HIGH);   // 10 µs trigger pulse',
        '  delayMicroseconds(10);',
        '  digitalWrite(TRIG_PIN, LOW);',
        '  long duration = pulseIn(ECHO_PIN, HIGH, 30000);',
        '  return duration / 58;          // µs to cm',
        '}',
      ].join('\n'));
      extra.readTop.push('long distanceCm = readDistanceCm();');
      extra.prints.push(['distance (cm)', 'distanceCm']);
      signals.distance ||= { expr: 'distanceCm' };
      signals.distances.push('distanceCm');
    },
    dht11(p) { this.dht(p, 'DHT11'); },
    dht22(p) { this.dht(p, 'DHT22'); },
    dht(p, type) {
      const pin = pinOf(p, 'DATA');
      if (!pin) return;
      extra.includes.add('DHT.h');
      addConst('DHT_PIN', pin);
      conn(`${pin} <-> ${label(p)} data`);
      extra.globals.push(`DHT dht(DHT_PIN, ${type});`, 'float temperatureC = 0;', 'float humidity = 0;', 'unsigned long lastDht = 0;');
      extra.setup.push('dht.begin();');
      extra.readTop.push(`if (lastDht == 0 || millis() - lastDht > 2000) {   // the ${type} needs ~1-2 s between readings`, '  lastDht = millis();', '  temperatureC = dht.readTemperature();', '  humidity = dht.readHumidity();', '}');
      extra.prints.push(['temperature (C)', 'temperatureC'], ['humidity (%)', 'humidity']);
      signals.temperature ||= { expr: 'temperatureC' };
    },
    'joystick-ky023'(p) {
      const x = pinOf(p, 'VRX'), y = pinOf(p, 'VRY'), sw = pinOf(p, 'SW');
      // The axes are analog: on a pin without an ADC only full left / right (or up / down) can be detected.
      const axis = (pin, name) => {
        if (io[pin]?.adc) return `analogRead(${name})`;
        notes.push(`${label(p)} ${name === 'JOY_X_PIN' ? 'VRx' : 'VRy'} is on ${pin}, which cannot read analog values: move it to an analog pin for the full position.`);
        return `(digitalRead(${name}) == HIGH ? ${adcMax} : 0)`;
      };
      if (x) { addConst('JOY_X_PIN', x); extra.readTop.push(`int joyX = ${axis(x, 'JOY_X_PIN')};`); extra.prints.push(['x', 'joyX']); signals.level ||= { expr: 'joyX', max: adcMax }; }
      if (y) { addConst('JOY_Y_PIN', y); extra.readTop.push(`int joyY = ${axis(y, 'JOY_Y_PIN')};`); extra.prints.push(['y', 'joyY']); }
      if (sw) { addConst('JOY_SW_PIN', sw); extra.setup.push('pinMode(JOY_SW_PIN, INPUT_PULLUP);'); extra.readTop.push('bool joyPressed = digitalRead(JOY_SW_PIN) == LOW;'); signals.trigger ||= { expr: 'joyPressed' }; }
      if (x || y || sw) conn(`${[x, y, sw].filter(Boolean).join(', ')} <- ${label(p)}`);
    },
    'encoder-ky040'(p) {
      const clk = pinOf(p, 'CLK'), dt = pinOf(p, 'DT');
      if (!clk || !dt) return;
      addConst('ENC_CLK_PIN', clk); addConst('ENC_DT_PIN', dt);
      conn(`${clk}, ${dt} <- ${label(p)} CLK, DT`);
      extra.globals.push('int encoderCount = 0;', 'int lastClk = HIGH;');
      extra.setup.push('pinMode(ENC_CLK_PIN, INPUT);', 'pinMode(ENC_DT_PIN, INPUT);', 'lastClk = digitalRead(ENC_CLK_PIN);');
      extra.readTop.push('int clk = digitalRead(ENC_CLK_PIN);', 'if (clk != lastClk && clk == HIGH) {   // one detent turned', '  if (digitalRead(ENC_DT_PIN) != clk) encoderCount++; else encoderCount--;', '}', 'lastClk = clk;');
      extra.prints.push(['encoder', 'encoderCount']);
    },
    'servo-sg90'(p) {
      const sig = pinOf(p, 'SIG');
      if (!sig) return;
      extra.includes.add(board?.name?.startsWith('ESP32') ? 'ESP32Servo.h' : 'Servo.h');
      addConst('SERVO_PIN', sig);
      conn(`${sig} -> ${label(p)} signal`);
      extra.globals.push('Servo servo;');
      extra.setup.push('servo.attach(SERVO_PIN);');
      extra.timed = true;
      extra.act.push((s) => (s.level ? `  servo.write(map(${s.level}, 0, ${adcMax}, 0, 180));   // knob sets the angle`
        : s.near ? `  servo.write(${s.near} ? 180 : 0);   // open when something is close`
          : s.pressed ? `  servo.write(${s.pressed} ? 180 : 0);`
            : '  servo.write((now / 1000) % 2 == 0 ? 0 : 180);   // sweep every second'));
    },
    'relay-module'(p) {
      const pin = pinOf(p, 'IN');
      if (!pin) return;
      addConst('RELAY_PIN', pin);
      const low = p.props.trigger === 'low';
      conn(`${pin} -> ${label(p)} IN (active ${low ? 'LOW' : 'HIGH'})`);
      extra.setup.push('pinMode(RELAY_PIN, OUTPUT);');
      extra.timed = true;
      extra.act.push((s) => {
        const cond = s.pressed || s.near || s.hot || (s.level ? `${s.level} > ${Math.round(adcMax / 2)}` : '(now / 2000) % 2 == 0');
        return `  digitalWrite(RELAY_PIN, ${cond} ? ${low ? 'LOW' : 'HIGH'} : ${low ? 'HIGH' : 'LOW'});   // relay ${s.pressed || s.near || s.hot || s.level ? 'follows the input' : 'toggles every 2 s'}`;
      });
    },
    'servo-mg996r'(p) { this['servo-sg90'](p); },
    'servo-micro'(p) { this['servo-sg90'](p); },
    'servo-standard'(p) { this['servo-sg90'](p); },
    'servo-continuous'(p) { this['servo-sg90'](p); },
    // Multi-channel relay boards: the first channel follows the same logic as the single relay module.
    'relay-module-2'(p) { this['relay-module']({ ...p, pins: { ...p.pins, IN: p.pins.IN1 } }); },
    'relay-module-4'(p) { this['relay-module']({ ...p, pins: { ...p.pins, IN: p.pins.IN1 } }); },
    'relay-module-8'(p) { this['relay-module']({ ...p, pins: { ...p.pins, IN: p.pins.IN1 } }); },
    'rgb-module'(p) { this['led-rgb'](p); },
    'lcd2004-i2c'(p) { this['lcd1602-i2c'](p, 20, 4); },
    bmp280(p) {
      if (!p.pins.SDA) return;
      extra.includes.add('Wire.h'); extra.includes.add('Adafruit_BMP280.h');
      conn(`I2C (SDA/SCL) -> ${label(p)} at 0x76`);
      extra.globals.push('Adafruit_BMP280 bmp;', 'float temperatureC = 0;', 'float pressureHpa = 0;');
      extra.setup.push('if (!bmp.begin(0x76)) Serial.println("BMP280 not found: check SDA/SCL and power");');
      extra.readTop.push('temperatureC = bmp.readTemperature();', 'pressureHpa = bmp.readPressure() / 100.0;');
      extra.prints.push(['temperature (C)', 'temperatureC'], ['pressure (hPa)', 'pressureHpa']);
      signals.temperature ||= { expr: 'temperatureC' };
    },
    bh1750(p) {
      if (!p.pins.SDA) return;
      extra.includes.add('Wire.h'); extra.includes.add('BH1750.h');
      conn(`I2C (SDA/SCL) -> ${label(p)} at 0x23`);
      extra.globals.push('BH1750 lightMeter;');
      extra.setup.push('Wire.begin();', 'lightMeter.begin();');
      extra.readTop.push('float lux = lightMeter.readLightLevel();');
      extra.prints.push(['light (lux)', 'lux']);
      signals.level ||= { expr: 'lux', max: 2000 };
    },
    ds18b20(p) {
      const dq = pinOf(p, 'DQ');
      if (!dq) return;
      extra.includes.add('OneWire.h'); extra.includes.add('DallasTemperature.h');
      addConst('ONE_WIRE_PIN', dq);
      conn(`${dq} <-> ${label(p)} DQ (add 4.7 kΩ to VDD)`);
      extra.globals.push('OneWire oneWire(ONE_WIRE_PIN);', 'DallasTemperature tempSensors(&oneWire);', 'float temperatureC = 0;');
      extra.setup.push('tempSensors.begin();');
      extra.readTop.push('tempSensors.requestTemperatures();', 'temperatureC = tempSensors.getTempCByIndex(0);   // -127 = not connected');
      extra.prints.push(['temperature (C)', 'temperatureC']);
      signals.temperature ||= { expr: 'temperatureC' };
    },
    'a4988-driver'(p) {
      const step = pinOf(p, 'STEP'), dir = pinOf(p, 'DIR');
      if (!step || !dir) return;
      addConst('STEP_PIN', step); addConst('DIR_PIN', dir);
      conn(`${step}, ${dir} -> ${label(p)} STEP, DIR`);
      extra.setup.push('pinMode(STEP_PIN, OUTPUT);', 'pinMode(DIR_PIN, OUTPUT);');
      extra.helpers.push('void stepMotor(int steps, bool clockwise) {\n  digitalWrite(DIR_PIN, clockwise ? HIGH : LOW);\n  for (int i = 0; i < steps; i++) {\n    digitalWrite(STEP_PIN, HIGH);   // one pulse = one step (1.8°)\n    delay(2);\n    digitalWrite(STEP_PIN, LOW);\n    delay(2);\n  }\n}');
      extra.act.push((s) => (s.pressed ? `  if (${s.pressed}) stepMotor(10, true);   // turn while pressed`
        : s.level ? `  stepMotor(5, ${s.level} > ${Math.round(adcMax / 2)});   // knob sets the direction`
          : '  stepMotor(50, true);   // a quarter turn (50 × 1.8°)'));
    },
    'lcd1602-parallel'(p, cols = 16, rows = 2) {
      const ids = ['RS', 'E', 'D4', 'D5', 'D6', 'D7'];
      const pins = ids.map((id) => pinOf(p, id));
      if (pins.some((x) => !x)) return;
      extra.includes.add('LiquidCrystal.h');
      ids.forEach((id, i) => addConst(`LCD_${id}`, pins[i]));
      conn(`${pins.join(', ')} -> ${label(p)} RS, E, D4–D7 (RW to GND, V0 to a contrast pot)`);
      extra.globals.push('LiquidCrystal lcd(LCD_RS, LCD_E, LCD_D4, LCD_D5, LCD_D6, LCD_D7);', 'unsigned long lastLcd = 0;');
      extra.setup.push(`lcd.begin(${cols}, ${rows});`, 'lcd.setCursor(0, 0);', 'lcd.print("Hello, OpenBench");');
      extra.act.push(() => ['  if (millis() - lastLcd > 250) {   // refresh 4 times a second', '    lastLcd = millis();', `    lcd.setCursor(0, ${Math.min(1, rows - 1)});`, `    lcd.print(${valueExpr()} + "      ");`, '  }'].join('\n'));
    },
    'lcd2004-parallel'(p) { this['lcd1602-parallel'](p, 20, 4); },
    'lcd1601-parallel'(p) { this['lcd1602-parallel'](p, 16, 1); },
    'lcd0802-parallel'(p) { this['lcd1602-parallel'](p, 8, 2); },
    'lcd2002-parallel'(p) { this['lcd1602-parallel'](p, 20, 2); },
    'lcd1604-parallel'(p) { this['lcd1602-parallel'](p, 16, 4); },
    'lcd4002-parallel'(p) { this['lcd1602-parallel'](p, 40, 2); },
    'lcd1602-i2c'(p, cols = 16, rows = 2) {
      if (!p.pins.SDA) return;
      extra.includes.add('Wire.h'); extra.includes.add('LiquidCrystal_I2C.h');
      conn(`I2C (SDA/SCL) -> ${label(p)} at 0x${(p.props.address ?? 0x27).toString(16).toUpperCase()}`);
      extra.globals.push(`LiquidCrystal_I2C lcd(0x${(p.props.address ?? 0x27).toString(16).toUpperCase()}, ${cols}, ${rows});`, 'unsigned long lastLcd = 0;');
      extra.setup.push('lcd.init();', 'lcd.backlight();', 'lcd.setCursor(0, 0);', 'lcd.print("Hello, OpenBench");');
      extra.act.push(() => ['  if (millis() - lastLcd > 250) {   // refresh 4 times a second', '    lastLcd = millis();', '    lcd.setCursor(0, 1);', `    lcd.print(${valueExpr()} + "      ");`, '  }'].join('\n'));
    },
    'oled-ssd1306'(p) {
      if (!p.pins.SDA) return;
      extra.includes.add('Wire.h'); extra.includes.add('Adafruit_GFX.h'); extra.includes.add('Adafruit_SSD1306.h');
      conn(`I2C (SDA/SCL) -> ${label(p)} at 0x3C`);
      extra.globals.push('Adafruit_SSD1306 display(128, 64, &Wire, -1);', 'unsigned long lastOled = 0;');
      extra.setup.push('display.begin(SSD1306_SWITCHCAPVCC, 0x3C);', 'display.clearDisplay();', 'display.display();');
      extra.act.push(() => ['  if (millis() - lastOled > 200) {', '    lastOled = millis();', '    display.clearDisplay();', '    display.setTextColor(SSD1306_WHITE);', '    display.setTextSize(1);', '    display.setCursor(0, 0);', '    display.println("OpenBench");', '    display.drawLine(0, 12, 127, 12, SSD1306_WHITE);', '    display.setTextSize(2);', '    display.setCursor(0, 26);', `    display.print(${valueExpr()});`, '    display.display();', '  }'].join('\n'));
    },
    'tm1637-display'(p) {
      const clk = pinOf(p, 'CLK'), dio = pinOf(p, 'DIO');
      if (!clk || !dio) return;
      extra.includes.add('TM1637Display.h');
      addConst('TM_CLK_PIN', clk); addConst('TM_DIO_PIN', dio);
      conn(`${clk}, ${dio} -> ${label(p)} CLK, DIO`);
      extra.globals.push('TM1637Display numberDisplay(TM_CLK_PIN, TM_DIO_PIN);');
      extra.setup.push('numberDisplay.setBrightness(7);');
      extra.act.push(() => `  numberDisplay.showNumberDec(${numberExpr()});`);
    },
    'max7219-matrix'(p) {
      const din = pinOf(p, 'DIN'), clk = pinOf(p, 'CLK'), cs = pinOf(p, 'CS');
      if (!din || !clk || !cs) return;
      extra.includes.add('LedControl.h');
      addConst('MATRIX_DIN_PIN', din); addConst('MATRIX_CLK_PIN', clk); addConst('MATRIX_CS_PIN', cs);
      conn(`${din}, ${clk}, ${cs} -> ${label(p)} DIN, CLK, CS`);
      extra.globals.push('LedControl matrix = LedControl(MATRIX_DIN_PIN, MATRIX_CLK_PIN, MATRIX_CS_PIN, 1);', 'byte smiley[8] = {0b00111100, 0b01000010, 0b10100101, 0b10000001, 0b10100101, 0b10011001, 0b01000010, 0b00111100};');
      extra.setup.push('matrix.shutdown(0, false);   // wake the MAX7219', 'matrix.setIntensity(0, 8);', 'matrix.clearDisplay(0);');
      extra.act.push((s) => (s.level
        ? ['  int bars = map(' + s.level + `, 0, ${adcMax}, 0, 8);`, '  for (int row = 0; row < 8; row++) matrix.setRow(0, row, row < bars ? 0xFF : 0x00);'].join('\n')
        : '  for (int row = 0; row < 8; row++) matrix.setRow(0, row, smiley[row]);'));
    },
    'neopixel-stick'(p) { this.neo(p, 8); },
    'neopixel-ring'(p) { this.neo(p, 12); },
    neo(p, n) {
      const din = pinOf(p, 'DIN');
      if (!din) return;
      extra.includes.add('Adafruit_NeoPixel.h');
      addConst('PIXEL_PIN', din);
      conn(`${din} -> ${label(p)} DIN (${n} pixels)`);
      extra.globals.push(`const int PIXEL_COUNT = ${n};`, 'Adafruit_NeoPixel pixels(PIXEL_COUNT, PIXEL_PIN, NEO_GRB + NEO_KHZ800);');
      extra.setup.push('pixels.begin();', 'pixels.setBrightness(80);');
      extra.timed = true;
      extra.act.push((s) => [
        '  for (int i = 0; i < PIXEL_COUNT; i++) {',
        s.level ? `    int lit = map(${s.level}, 0, ${adcMax}, 0, PIXEL_COUNT);` : '    int lit = (now / 150) % PIXEL_COUNT;',
        s.level ? '    pixels.setPixelColor(i, i < lit ? pixels.Color(0, 150, 255) : 0);' : '    pixels.setPixelColor(i, pixels.ColorHSV((i * 65536L / PIXEL_COUNT + now * 20) % 65536));',
        '  }',
        '  pixels.show();',
      ].join('\n'));
    },
    'seven-segment'(p) {
      const segs = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((s) => findPinVia(c, p, s));
      if (segs.filter(Boolean).length < 7) { if (segs.some(Boolean)) notes.push(`${label(p)}: wire all segments a–g (through resistors) to pins to count.`); return; }
      conn(`${segs.join(', ')} -> ${label(p)} segments a–g`);
      extra.globals.push(`const int SEGMENT_PINS[7] = {${segs.map((s) => c.pinCode(s)).join(', ')}};   // a b c d e f g`,
        'const byte DIGITS[10] = {0b0111111, 0b0000110, 0b1011011, 0b1001111, 0b1100110, 0b1101101, 0b1111101, 0b0000111, 0b1111111, 0b1101111};   // gfedcba');
      extra.helpers.push('void showDigit(int d) {\n  for (int s = 0; s < 7; s++) digitalWrite(SEGMENT_PINS[s], (DIGITS[d] >> s) & 1);\n}');
      extra.setup.push('for (int s = 0; s < 7; s++) pinMode(SEGMENT_PINS[s], OUTPUT);');
      extra.timed = true;
      extra.act.push((s) => (s.level ? `  showDigit(map(${s.level}, 0, ${adcMax}, 0, 9));` : '  showDigit((now / 1000) % 10);   // count 0-9'));
    },
    'led-bargraph'(p) {
      const pins = Array.from({ length: 10 }, (_, i) => findPinVia(c, p, `A${i + 1}`)).filter(Boolean);
      if (pins.length < 2) return;
      conn(`${pins.join(', ')} -> ${label(p)}`);
      extra.globals.push(`const int BAR_PINS[${pins.length}] = {${pins.map((s) => c.pinCode(s)).join(', ')}};`);
      extra.setup.push(`for (int i = 0; i < ${pins.length}; i++) pinMode(BAR_PINS[i], OUTPUT);`);
      extra.timed = true;
      extra.act.push((s) => (s.level
        ? `  for (int i = 0; i < ${pins.length}; i++) digitalWrite(BAR_PINS[i], i < map(${s.level}, 0, ${adcMax}, 0, ${pins.length}) ? HIGH : LOW);`
        : `  for (int i = 0; i < ${pins.length}; i++) digitalWrite(BAR_PINS[i], i == (now / 120) % ${pins.length} ? HIGH : LOW);   // chaser`));
    },
    'led-rgb'(p) {
      const ch = ['R', 'G', 'B'].map((s) => findPinVia(c, p, s));
      if (!ch.some(Boolean)) return;
      const names = ['RGB_RED', 'RGB_GREEN', 'RGB_BLUE'];
      ch.forEach((pin, i) => { if (pin) { addConst(`${names[i]}_PIN`, pin); extra.setup.push(`pinMode(${names[i]}_PIN, OUTPUT);`); } });
      conn(`${ch.filter(Boolean).join(', ')} -> ${label(p)} R/G/B`);
      extra.timed = true;
      extra.act.push((s) => ch.map((pin, i) => {
        if (!pin) return null;
        const phase = `((now / 8 + ${i * 85}) % 256)`;
        return pwm(pin) ? `  analogWrite(${names[i]}_PIN, ${s.level ? `map(${s.level}, 0, ${adcMax}, ${i === 0 ? '0, 255' : i === 1 ? '255, 0' : '0, 0'})` : `${phase} < 128 ? ${phase} * 2 : (255 - ${phase}) * 2`});`
          : `  digitalWrite(${names[i]}_PIN, (now / ${(i + 1) * 400}) % 2 == 0 ? HIGH : LOW);`;
      }).filter(Boolean).join('\n'));
    },
    'stepper-28byj48'(p) {
      const ins = ['IN1', 'IN2', 'IN3', 'IN4'].map((s) => pinOf(p, s));
      if (ins.some((x) => !x)) return;
      extra.includes.add('Stepper.h');
      ins.forEach((pin, i) => addConst(`STEPPER_IN${i + 1}_PIN`, pin));
      conn(`${ins.join(', ')} -> ${label(p)} IN1–IN4`);
      extra.globals.push('const int STEPS_PER_REV = 2048;', 'Stepper stepper(STEPS_PER_REV, STEPPER_IN1_PIN, STEPPER_IN3_PIN, STEPPER_IN2_PIN, STEPPER_IN4_PIN);   // note the 1-3-2-4 order');
      extra.setup.push('stepper.setSpeed(12);   // rpm');
      extra.act.push((s) => (s.pressed ? `  if (${s.pressed}) stepper.step(32);   // turn while pressed`
        : s.level ? `  stepper.step(map(${s.level}, 0, ${adcMax}, -16, 16));   // knob sets direction and speed`
          : '  stepper.step(STEPS_PER_REV / 8);   // 45° per loop'));
    },
    'l298n-driver'(p) {
      const in1 = pinOf(p, 'IN1'), in2 = pinOf(p, 'IN2'), ena = !p.props.jumperA ? pinOf(p, 'ENA') : null;
      if (!in1 || !in2) return;
      addConst('MOTOR_IN1_PIN', in1); addConst('MOTOR_IN2_PIN', in2);
      if (ena) addConst('MOTOR_ENA_PIN', ena);
      conn(`${in1}, ${in2}${ena ? `, ${ena} (speed)` : ''} -> ${label(p)} motor A`);
      extra.setup.push('pinMode(MOTOR_IN1_PIN, OUTPUT);', 'pinMode(MOTOR_IN2_PIN, OUTPUT);', ...(ena ? ['pinMode(MOTOR_ENA_PIN, OUTPUT);'] : []));
      extra.timed = true;
      extra.act.push((s) => [
        s.pressed ? `  bool forward = ${s.pressed};` : '  bool forward = (now / 3000) % 2 == 0;   // change direction every 3 s',
        '  digitalWrite(MOTOR_IN1_PIN, forward ? HIGH : LOW);',
        '  digitalWrite(MOTOR_IN2_PIN, forward ? LOW : HIGH);',
        ena ? (s.level ? `  analogWrite(MOTOR_ENA_PIN, map(${s.level}, 0, ${adcMax}, 0, 255));   // knob sets speed` : '  analogWrite(MOTOR_ENA_PIN, 200);') : null,
      ].filter(Boolean).join('\n'));
      if (ena && !pwm(ena)) notes.push(`ENA is on ${ena}, which has no PWM — speed control needs a PWM pin.`);
    },
    'apr33a3-voice'(p) {
      const msgs = Array.from({ length: 8 }, (_, i) => pinOf(p, `M${i}`));
      const m0 = msgs[0];
      if (!m0) return;
      addConst('VOICE_M0_PIN', m0);
      conn(`${m0} -> ${label(p)} M0 (pull LOW to play message 0)`);
      extra.globals.push('bool lastVoiceTrigger = false;', 'unsigned long lastVoice = 0;');
      extra.setup.push('pinMode(VOICE_M0_PIN, OUTPUT);', 'digitalWrite(VOICE_M0_PIN, HIGH);   // idle HIGH; a LOW pulse plays the message');
      extra.helpers.push('void playVoice(int pin) {\n  digitalWrite(pin, LOW);\n  delay(100);\n  digitalWrite(pin, HIGH);\n}');
      extra.timed = true;
      extra.act.push((s) => {
        const cond = s.pressed || s.near || s.hot;
        return cond
          ? [`  bool voiceTrigger = ${cond};`, '  if (voiceTrigger && !lastVoiceTrigger) playVoice(VOICE_M0_PIN);   // play once per press', '  lastVoiceTrigger = voiceTrigger;'].join('\n')
          : ['  if (now - lastVoice > 5000) {   // play message 0 every 5 s', '    lastVoice = now;', '    playVoice(VOICE_M0_PIN);', '  }'].join('\n');
      });
      notes.push('Wire an 8 Ω speaker to the voice module SP+ / SP−, and record messages in its Properties.');
    },
    'isd1820-voice'(p) {
      const pe = pinOf(p, 'PLAYE');
      if (!pe) return;
      addConst('VOICE_PLAY_PIN', pe);
      conn(`${pe} -> ${label(p)} PLAYE`);
      extra.globals.push('unsigned long lastVoice = 0;');
      extra.setup.push('pinMode(VOICE_PLAY_PIN, OUTPUT);');
      extra.timed = true;
      extra.act.push(['  if (now - lastVoice > 6000) {   // play the message every 6 s', '    lastVoice = now;', '    digitalWrite(VOICE_PLAY_PIN, HIGH);   // rising edge starts playback', '    delay(50);', '    digitalWrite(VOICE_PLAY_PIN, LOW);', '  }'].join('\n'));
    },
    'ic-74hc595'(p) {
      const ds = pinOf(p, 'DS'), sh = pinOf(p, 'SHCP'), st = pinOf(p, 'STCP');
      if (!ds || !sh || !st) return;
      addConst('DATA_PIN', ds); addConst('CLOCK_PIN', sh); addConst('LATCH_PIN', st);
      conn(`${ds}, ${sh}, ${st} -> ${label(p)} DS, SHCP, STCP`);
      extra.globals.push('byte pattern = 0;', 'unsigned long lastShift = 0;');
      extra.setup.push('pinMode(DATA_PIN, OUTPUT);', 'pinMode(CLOCK_PIN, OUTPUT);', 'pinMode(LATCH_PIN, OUTPUT);');
      extra.timed = true;
      extra.act.push(['  if (now - lastShift > 300) {   // binary counter on Q0-Q7', '    lastShift = now;', '    pattern++;', '    digitalWrite(LATCH_PIN, LOW);', '    shiftOut(DATA_PIN, CLOCK_PIN, MSBFIRST, pattern);', '    digitalWrite(LATCH_PIN, HIGH);', '  }'].join('\n'));
    },
  };
}

/** Pin of a part's leg reached directly or through one resistor (for LED segments). */
function findPinVia(c, p, id) {
  return c.findIo(p.pins[id])?.pin || null;
}

function write(l, on) {
  const level = on !== l.activeLow ? 'HIGH' : 'LOW';
  return `digitalWrite(${l.name}, ${level});`;
}

function writeExpr(l, cond) {
  return l.activeLow ? `digitalWrite(${l.name}, ${cond} ? LOW : HIGH);` : `digitalWrite(${l.name}, ${cond} ? HIGH : LOW);`;
}

/** BUTTON2_PIN + "Pressed" -> button2Pressed */
function varName(constName, suffix) {
  const base = constName.replace(/_PIN$/, '').toLowerCase().replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
  return base + suffix;
}

function prettyName(constName) {
  return constName.replace(/_PIN$/, '').toLowerCase().replace(/_/g, ' ');
}

function fmtOhms(ohms) {
  if (ohms >= 1e6) return `${+(ohms / 1e6).toPrecision(3)}M`;
  if (ohms >= 1e3) return `${+(ohms / 1e3).toPrecision(3)}k`;
  return `${+ohms.toPrecision(3)}Ω`;
}
