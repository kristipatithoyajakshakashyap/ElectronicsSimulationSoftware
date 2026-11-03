// DC operating point by Modified Nodal Analysis with Newton–Raphson for diodes (pure).
//
// Nodes are 0..n-1; GROUND (-1) is the 0 V reference. Elements:
//   { type: 'R', a, b, r }                    resistor
//   { type: 'V', a, b, v, r }                 voltage source (a = +) with series resistance r > 0 (Norton form)
//   { type: 'D', a, b, is, n }                diode / LED: a = anode, b = cathode
//   { type: 'G', a, b, c, d, gm }             VCCS: gm·(V(c) − V(d)) driven into a, out of b
//   { type: 'Q', a: C, b: B, c: E, pnp? }      bipolar transistor (Ebers–Moll)
//   { type: 'M', a: D, b: G, c: S, vth, k }    MOSFET (smooth square law)
//   { type: 'I', a, b, i }                      current source: i amps flowing a → b through the element
//   { type: 'C', a, b, c, v0 }                  capacitor (farads); v0 = its voltage at the previous time step
//   { type: 'L', a, b, l, i0 }                  inductor (henries); i0 = its current (a → b) at the previous step
// With opts.dt (seconds) capacitors and inductors use backward-Euler companion models (transient step);
// without it a capacitor is open and an inductor a short (DC operating point).
// Every node also gets a tiny conductance to ground (GMIN) so floating parts stay solvable.

export const GROUND = -1;

/** Circuit elements (node indices; GROUND = -1). */
export type Element =
  | { type: 'R'; a: number; b: number; r: number }
  | { type: 'V'; a: number; b: number; v: number; r: number }
  | { type: 'D'; a: number; b: number; is: number; n: number }
  | { type: 'G'; a: number; b: number; c: number; d: number; gm: number }
  | { type: 'I'; a: number; b: number; i: number }
  | { type: 'C'; a: number; b: number; c: number; v0?: number }
  | { type: 'L'; a: number; b: number; l: number; i0?: number }
  | { type: 'Q'; a: number; b: number; c: number; pnp?: boolean; is?: number; bf?: number; br?: number }
  | { type: 'M'; a: number; b: number; c: number; pch?: boolean; vth?: number; k?: number; lambda?: number };
type Device = Extract<Element, { type: 'Q' | 'M' }>;
type Volts = (node: number) => number;
interface DeviceModel {
  nodes: number[];
  vjOf(coef: number[], V: Volts): number;
  cap: number[];
  maxStep: number[];
  coef: number[][];
  evaluate(vj: number[]): { f: number[]; d: number[][] };
}
export interface Solution { v: Float64Array; currents: number[]; converged: boolean; iterations: number }
const VT = 0.025852;     // thermal voltage at 27 °C
const GMIN = 1e-9;
const MAX_STEP = 0.25;   // max diode-voltage change per Newton iteration (V)

/** Shockley saturation current giving `amps` at `volts` with ideality n. */
export function diodeIs(volts: number, amps: number, n: number) {
  return amps / Math.expm1(volts / (n * VT));
}

function diodeEval(vd: number, is: number, n: number) {
  const nvt = n * VT;
  const x = vd / nvt;
  if (x > 80) {
    // Linear continuation beyond exp(80) to avoid overflow.
    const e = Math.exp(80);
    const i = is * (e - 1) + (is * e / nvt) * (vd - 80 * nvt);
    return { i, g: is * e / nvt + GMIN };
  }
  const e = Math.exp(x);
  return { i: is * (e - 1), g: (is * e) / nvt + GMIN };
}

/** Solve A x = b in place (Gaussian elimination, partial pivoting). Returns x or null if singular. */
function gauss(A: Float64Array, b: Float64Array, n: number) {
  for (let c = 0; c < n; c++) {
    let p = c, max = Math.abs(A[c * n + c]);
    for (let r = c + 1; r < n; r++) {
      const v = Math.abs(A[r * n + c]);
      if (v > max) { max = v; p = r; }
    }
    if (max < 1e-30) return null;
    if (p !== c) {
      for (let k = 0; k < n; k++) { const t = A[c * n + k]; A[c * n + k] = A[p * n + k]; A[p * n + k] = t; }
      const t = b[c]; b[c] = b[p]; b[p] = t;
    }
    const d = A[c * n + c];
    for (let r = c + 1; r < n; r++) {
      const f = A[r * n + c] / d;
      if (f === 0) continue;
      for (let k = c; k < n; k++) A[r * n + k] -= f * A[c * n + k];
      b[r] -= f * b[c];
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r * n + k] * x[k];
    x[r] = s / A[r * n + r];
  }
  return x;
}

/**
 * @param {number} n          node count
 * @param {object[]} elements
 * @param {Float64Array} [guess] previous node voltages (speeds up convergence)
 * @returns {{ v: Float64Array, currents: number[], converged: boolean, iterations: number }}
 *   currents[i] is the current through element i (a -> b; for sources, out of the + terminal).
 */
export function solveDC(n: number, elements: Element[], guess?: Float64Array | null, opts: { dt?: number } = {}): Solution {
  const r = solveFrom(n, elements, guess, opts.dt);
  // A stale guess can push a diode far into breakdown of the exponential; retry cold.
  if (guess && (!r.converged || !r.v.every(Number.isFinite))) return solveFrom(n, elements, null, opts.dt);
  return r;
}

const L_DC = 1e-4;   // an inductor at DC: a 0.1 mΩ short

function solveFrom(n: number, elements: Element[], guess: Float64Array | null | undefined, dt: number | undefined): Solution {
  const v = new Float64Array(n);
  if (guess && guess.length === n) v.set(guess);
  const V = (i: number) => (i === GROUND ? 0 : v[i]);
  const diodes = elements.filter((e): e is Extract<Element, { type: 'D' }> => e.type === 'D');
  // Start each diode no higher than SPICE's critical voltage, where exp() is still well-behaved.
  const vd = diodes.map((d) => {
    const nvt = d.n * VT;
    const vcrit = nvt * Math.log(nvt / (Math.SQRT2 * d.is));
    return Math.min(V(d.a) - V(d.b), vcrit);
  });
  // Three-terminal nonlinear devices (BJT 'Q', MOSFET 'M') linearized around their junction voltages.
  const devices = elements.filter((e): e is Device => e.type === 'Q' || e.type === 'M').map((e) => {
    const m = model(e);
    return { e, m, vj: m.coef.map((c, k) => Math.min(m.vjOf(c, V), m.cap[k])) };
  });
  let converged = false, it = 0;
  if (n === 0) return { v, currents: elements.map(() => 0), converged: true, iterations: 0 };

  for (it = 1; it <= 250; it++) {
    const A = new Float64Array(n * n);
    const b = new Float64Array(n);
    const stampG = (a: number, c: number, g: number) => {
      if (a !== GROUND) A[a * n + a] += g;
      if (c !== GROUND) A[c * n + c] += g;
      if (a !== GROUND && c !== GROUND) { A[a * n + c] -= g; A[c * n + a] -= g; }
    };
    const stampI = (a: number, c: number, i: number) => {   // current i flowing from a to c through the element
      if (a !== GROUND) b[a] -= i;
      if (c !== GROUND) b[c] += i;
    };
    for (let i = 0; i < n; i++) A[i * n + i] += GMIN;
    let di = 0;
    for (const e of elements) {
      if (e.type === 'R') stampG(e.a, e.b, 1 / Math.max(e.r, 1e-6));
      else if (e.type === 'V') {
        const g = 1 / Math.max(e.r, 1e-6);
        stampG(e.a, e.b, g);
        stampI(e.a, e.b, -e.v * g);   // Norton: current e.v/r pushed into node a
      } else if (e.type === 'G') {
        // VCCS: current gm·(Vc − Vd) driven into node a (out of node b).
        const S = (r: number, c: number, val: number) => { if (r !== GROUND && c !== GROUND) A[r * n + c] += val; };
        S(e.a, e.c, -e.gm); S(e.a, e.d, e.gm); S(e.b, e.c, e.gm); S(e.b, e.d, -e.gm);
      } else if (e.type === 'I') {
        stampI(e.a, e.b, e.i);         // independent current source: i flows from a to b through it
      } else if (e.type === 'C') {
        if (dt) { const g = e.c / dt; stampG(e.a, e.b, g); stampI(e.a, e.b, -g * (e.v0 || 0)); }
      } else if (e.type === 'L') {
        if (dt) { stampG(e.a, e.b, dt / e.l); stampI(e.a, e.b, e.i0 || 0); } else stampG(e.a, e.b, 1 / L_DC);
      } else if (e.type === 'D') {
        const { i, g } = diodeEval(vd[di], e.is, e.n);
        stampG(e.a, e.b, g);
        stampI(e.a, e.b, i - g * vd[di]);
        di++;
      }
    }
    for (const dev of devices) {
      const { f, d } = dev.m.evaluate(dev.vj);
      const nodes = dev.m.nodes;
      nodes.forEach((nk, k) => {
        if (nk === GROUND) return;
        let constant = f[k];
        for (let m = 0; m < dev.vj.length; m++) {
          constant -= d[k][m] * dev.vj[m];
          dev.m.coef[m].forEach((c, j) => {
            if (c && nodes[j] !== GROUND) A[nk * n + nodes[j]] += d[k][m] * c;
          });
        }
        b[nk] -= constant;
      });
    }
    const x = gauss(A, b, n);
    if (!x || !x.every(Number.isFinite)) break;
    let maxDelta = 0;
    for (let i = 0; i < n; i++) maxDelta = Math.max(maxDelta, Math.abs(x[i] - v[i]));
    v.set(x);
    // Limit each diode's voltage step so exp() cannot run away.
    let limited = false;
    diodes.forEach((d, k) => {
      const target = V(d.a) - V(d.b);
      const step = target - vd[k];
      if (Math.abs(step) > MAX_STEP && target > 0.3) { vd[k] += Math.sign(step) * MAX_STEP; limited = true; }
      else vd[k] = target;
    });
    for (const dev of devices) {
      dev.m.coef.forEach((c, k) => {
        const target = dev.m.vjOf(c, V);
        const step = target - dev.vj[k];
        const maxStep = dev.m.maxStep[k];
        if (Math.abs(step) > maxStep && (target > 0.3 || dev.e.type === 'M')) { dev.vj[k] += Math.sign(step) * maxStep; limited = true; }
        else dev.vj[k] = target;
      });
    }
    if (!limited && maxDelta < 1e-7) { converged = true; break; }
  }

  const currents = elements.map((e) => {
    const dv = V(e.a) - V(e.b);
    if (e.type === 'R') return dv / Math.max(e.r, 1e-6);
    if (e.type === 'V') return (e.v - dv) / Math.max(e.r, 1e-6);
    if (e.type === 'D') return diodeEval(dv, e.is, e.n).i;
    if (e.type === 'I') return e.i;
    if (e.type === 'C') return dt ? (e.c / dt) * (dv - (e.v0 || 0)) : 0;
    if (e.type === 'L') return dt ? (e.i0 || 0) + (dt / e.l) * dv : dv / L_DC;
    if (e.type === 'Q' || e.type === 'M') {
      // Collector / drain current (into the C/D terminal).
      const m = model(e);
      return m.evaluate(m.coef.map((c) => m.vjOf(c, V))).f[0];
    }
    return 0;
  });
  return { v, currents, converged, iterations: it };
}

const safeExp = (x: number) => (x > 40 ? Math.exp(40) * (1 + x - 40) : Math.exp(x));
const dSafeExp = (x: number) => (x > 40 ? Math.exp(40) : Math.exp(x));

/**
 * Device model: terminal nodes, junction-voltage definitions (coefficients over the nodes),
 * and evaluate(vj) -> { f: currents into each terminal, d: ∂f/∂vj }.
 *   Q: { a: collector, b: base, c: emitter, pnp?, is?, bf?, br? }   (a/b kept so the netlist mapping stays uniform)
 *   M: { a: drain, b: gate, c: source, pch?, vth, k, lambda? }
 */
function model(e: Device): DeviceModel {
  const cached = (e as Device & { _model?: DeviceModel })._model;
  if (cached) return cached;
  const nodes = [e.a, e.b, e.c];
  const vjOf = (coef: number[], V: Volts) => coef.reduce((s, c, j) => s + c * (nodes[j] === GROUND ? 0 : V(nodes[j])), 0);
  let m: DeviceModel;
  if (e.type === 'Q') {
    const p = e.pnp ? -1 : 1, is = e.is ?? 1e-14, bf = e.bf ?? 150, br = e.br ?? 2;
    m = {
      nodes, vjOf, cap: [0.8, 0.8], maxStep: [0.15, 0.15],
      coef: [[0, p, -p], [-p, p, 0]],   // vbe, vbc (polarity-corrected)
      evaluate([vbe, vbc]: number[]) {
        const ebe = safeExp(vbe / VT), ebc = safeExp(vbc / VT);
        const gbe = (is / VT) * dSafeExp(vbe / VT), gbc = (is / VT) * dSafeExp(vbc / VT);
        const ic = is * (ebe - ebc) - (is / br) * (ebc - 1);
        const ib = (is / bf) * (ebe - 1) + (is / br) * (ebc - 1);
        const dic = [gbe, -gbc - gbc / br];
        const dib = [gbe / bf, gbc / br];
        // Into terminals [C, B, E]; PNP flips current signs (and the junction definitions above).
        const f = [p * ic, p * ib, -p * (ic + ib)];
        const d = [dic.map((x) => p * x), dib.map((x) => p * x), dic.map((x, k) => -p * (x + dib[k]))];
        // Tiny conductance so a fully-off transistor never leaves a node floating.
        return { f, d };
      },
    };
  } else {
    if (e.type !== 'M') throw new Error('unknown device');
    const p = e.pch ? -1 : 1, vth = e.vth ?? 2, k = e.k ?? 0.5, lambda = e.lambda ?? 0.01, s = 0.04;
    const id = (vgs: number, vds: number): number => {
      if (vds < 0) return -id(vgs - vds, -vds);   // symmetric device: swap drain/source
      const vov = s * Math.log1p(Math.exp(Math.min(60, (vgs - vth) / s)));
      return vds >= vov ? 0.5 * k * vov * vov * (1 + lambda * vds) : k * (vov * vds - 0.5 * vds * vds) * (1 + lambda * vds);
    };
    m = {
      nodes, vjOf, cap: [20, 60], maxStep: [0.5, 1],
      coef: [[0, p, -p], [p, 0, -p]],   // vgs, vds
      evaluate([vgs, vds]: number[]) {
        const h = 1e-6;
        const i0 = id(vgs, vds);
        const dg = (id(vgs + h, vds) - id(vgs - h, vds)) / (2 * h);
        const dd = (id(vgs, vds + h) - id(vgs, vds - h)) / (2 * h) + 1e-9;
        return { f: [p * i0, 0, -p * i0], d: [[p * dg, p * dd], [0, 0], [-p * dg, -p * dd]] };
      },
    };
  }
  Object.defineProperty(e, '_model', { value: m, enumerable: false });
  return m;
}
