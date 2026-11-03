// Time-domain behaviour attached to existing parts once the transient engine is available: every capacitor
// stores charge (backward-Euler companion model), and the 555 / 556 timers run as comparator + latch models.

/** Capacitance in farads from whichever property the part uses (f, uf, nf, pf or a trimmer range). */
export function farads(p) {
  if (p.f != null) return Number(p.f);
  if (p.uf != null) return p.uf * 1e-6;
  if (p.nf != null) return p.nf * 1e-9;
  if (p.pf != null) return p.pf * 1e-12;
  const m = /(\d+)\s*–\s*(\d+)\s*pF/.exec(p.range || '');
  return m ? ((Number(m[1]) + Number(m[2])) / 2) * 1e-12 : 1e-7;
}
const fmtF = (f) => (f >= 1 ? `${+f.toPrecision(3)} F` : f >= 1e-6 ? `${+(f * 1e6).toPrecision(3)} µF` : f >= 1e-9 ? `${+(f * 1e9).toPrecision(3)} nF` : `${+(f * 1e12).toPrecision(3)} pF`);

function capacitorSim(def) {
  const [a, b] = def.pins(def.defaults || {}).map((q) => q.id);
  const polar = a === '+';
  def.sim = (ctx) => ctx.cap(a, b, farads(ctx.props));
  def.simulated = true;
  def.transient = true;
  const prevVisual = def.visual;
  def.visual = (ctx, g) => {
    prevVisual?.(ctx, g);
    const v = ctx.vd(a, b);
    if (polar && v < -1) ctx.warn('rev', `${ctx.name} is connected backwards (${v.toFixed(1)} V): the + lead must go to the higher voltage. Real electrolytics can burst.`);
    if (ctx.props.volts && Math.abs(v) > ctx.props.volts) ctx.warn('ov', `${ctx.name} sees ${Math.abs(v).toFixed(1)} V but is rated ${ctx.props.volts} V. Use a higher-voltage capacitor.`);
  };
  def.info = (ctx) => `${fmtF(farads(ctx.props))} · ${ctx.vd(a, b).toFixed(3)} V · ${(ctx.current('C') * 1000).toFixed(3)} mA`;
}

/**
 * NE555 core: internal 5k/5k/5k divider on CTRL, trigger and threshold comparators, SR latch, output stage and
 * discharge transistor. `pin(name)` maps a role to the part's pin id (the 556 has two timers).
 */
function timerCore(ctx, pin, role) {
  const vcc = ctx.vd(pin('VCC'), pin('GND'));
  const st = ctx.state[role] ||= { q: 0, flip: 0, half: 0 };
  const div = ctx.internal(`${role}div`);
  ctx.add({ type: 'R', a: ctx.n(pin('VCC')), b: ctx.n(pin('CTRL')), r: 5000 }, `${role}r1`);
  ctx.add({ type: 'R', a: ctx.n(pin('CTRL')), b: div, r: 5000 }, `${role}r2`);
  ctx.add({ type: 'R', a: div, b: ctx.n(pin('GND')), r: 5000 }, `${role}r3`);
  if (vcc < 3) { st.q = 0; return; }
  ctx.add({ type: 'V', a: ctx.n(pin('OUT')), b: ctx.n(pin('GND')), v: st.q ? Math.max(0, vcc - 1.7) : 0.1, r: 10 }, `${role}out`);
  ctx.add({ type: 'R', a: ctx.n(pin('DIS')), b: ctx.n(pin('GND')), r: st.q ? 1e9 : 15 }, `${role}dis`);
}
function timerLatch(ctx, pin, role) {
  const st = ctx.state[role] ||= { q: 0, flip: 0, half: 0 };
  const g = (p) => ctx.vd(pin(p), pin('GND'));
  if (g('VCC') < 3) return;
  const ctrl = g('CTRL');
  const before = st.q;
  if (g('RESET') < 0.7) st.q = 0;
  else if (g('TRIG') < ctrl / 2) st.q = 1;
  else if (g('THR') > ctrl) st.q = 0;
  if (st.q !== before) { st.half = ctx.t - st.flip; st.flip = ctx.t; if (st.q) st.rise = [st.lastRise ?? null, ctx.t]; if (st.q) st.lastRise = ctx.t; }
}
const timerStep = (st) => (st?.half > 0 ? Math.min(0.25, Math.max(0.0005, st.half / 60)) : 0.005);

function timer555(def) {
  const id = (n) => n;
  def.simulated = true;
  def.transient = true;
  def.sim = (ctx) => { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 3000 }, 'iq'); timerCore(ctx, id, 'T'); };
  def.afterStep = (ctx) => timerLatch(ctx, id, 'T');
  def.maxStep = (props, state) => timerStep(state?.T);
  def.info = (ctx) => {
    const st = ctx.state.T;
    if (!st || ctx.vd('VCC', 'GND') < 3) return 'Not powered (VCC 4.5–16 V)';
    const f = st.rise?.[0] != null ? 1000 / (st.rise[1] - st.rise[0]) : 0;
    return `OUT ${st.q ? 'HIGH' : 'LOW'}${f ? ` · ${f >= 1000 ? `${(f / 1000).toFixed(2)} kHz` : `${f.toFixed(2)} Hz`}` : ''} · THR ${ctx.vd('THR', 'GND').toFixed(2)} V`;
  };
}
function timer556(def) {
  def.simulated = true;
  def.transient = true;
  const map = (k) => (n) => ({ VCC: 'VCC', GND: 'GND', RESET: `RST${k}` }[n] || `${n}${k}`);
  def.sim = (ctx) => { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 1500 }, 'iq'); timerCore(ctx, map(1), 'T1'); timerCore(ctx, map(2), 'T2'); };
  def.afterStep = (ctx) => { timerLatch(ctx, map(1), 'T1'); timerLatch(ctx, map(2), 'T2'); };
  def.maxStep = (props, state) => Math.min(timerStep(state?.T1), timerStep(state?.T2));
  def.info = (ctx) => ['T1', 'T2'].map((k) => `${k}: ${ctx.state[k]?.q ? 'HIGH' : 'LOW'}`).join(' · ');
}

export function attachTransient(PARTS) {
  for (const def of Object.values(PARTS)) {
    if (def.sim || def.hidden) continue;
    if (/^cap-|^supercap/.test(def.type)) capacitorSim(def);
  }
  for (const t of ['ic-555', 'ic-7555', 'ic-tlc555']) if (PARTS[t] && !PARTS[t].sim) timer555(PARTS[t]);
  if (PARTS['ic-556'] && !PARTS['ic-556'].sim) timer556(PARTS['ic-556']);
}
