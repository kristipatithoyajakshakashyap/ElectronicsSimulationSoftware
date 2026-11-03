// Current in every jumper wire. Wires are ideal joins in the circuit solve, so their currents come from a
// second, tiny solve per net: each wire and each lead-in-hole join is a 1 Ω link between connection points,
// and every part pin injects the current its circuit elements draw from that net (KCL). The resulting link
// currents give each wire's real share and direction, also through breadboard strips and rail jumpers.
import { partDef, partPins } from '../parts/registry.ts';
import { nodeKey } from '../circuit/netlist.ts';
import { GROUND } from '../circuit/mna.ts';

/** Gaussian elimination for a small dense system (in place). */
function solve(A, b, n) {
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) continue;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      if (!f) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    if (Math.abs(A[r][r]) < 1e-12) continue;
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
    x[r] = s / A[r][r];
  }
  return x;
}

/**
 * @returns {Map<string, number>} wire id -> current in amps, positive when it flows from end a to end b.
 */
/** Current below which a wire shows no flow (pull-up leakage, meter inputs …): 0.5 mA. */
export const FLOW_MIN = 5e-4;

/**
 * Signal activity of board pins (data lines carry almost no current): a toggling, PWM, tone or servo
 * output, or an input being timed with pulseIn, in the last ~0.3 s. Returns gpio -> 'out' | 'in'.
 */
function activePins(sim) {
  const out = new Map();
  for (const [gpio, p] of sim.pins) {
    if (p.mode === 1 && (p.tone || p.servo || (p.pwm !== null && p.pwm > 0 && p.pwm < 255) || sim.t - (p.lastEdge ?? -1e9) < 300)) out.set(gpio, 'out');
    else if (p.mode !== 1 && sim.t - (p.lastPulse ?? -1e9) < 300) out.set(gpio, 'in');
  }
  return out;
}

export function wireCurrents(sim) {
  const res = sim.solve();
  const { world, store } = sim;
  const { parts, wires } = store.state;
  const netlist = world.netlist;
  const out = new Map();
  if (!res?.circ || !netlist) return out;
  const active = activePins(sim);

  // Net id of each solver node index.
  const netOfIndex = new Map();
  for (const [net, i] of res.circ.index) netOfIndex.set(i, net);
  const netOfNode = (i) => (i === GROUND ? res.circ.groundNet : netOfIndex.get(i));

  // Current each part draws from each net (+ = out of the net into the part).
  const draw = new Map();   // `${part}|${net}` -> amps
  const add = (part, net, i) => { if (net == null || !i) return; const k = `${part}|${net}`; draw.set(k, (draw.get(k) || 0) + i); };
  res.circ.elements.forEach((e, k) => {
    const part = res.circ.owners[k].part;
    const i = res.currents[k];
    if (!Number.isFinite(i)) return;
    if (e.type === 'V') { add(part, netOfNode(e.a), -i); add(part, netOfNode(e.b), i); }
    else if (e.type === 'Q' || e.type === 'M') { add(part, netOfNode(e.a), i); add(part, netOfNode(e.c), -i); }
    else if (e.type === 'G') { /* controlled source: too small to show */ }
    else { add(part, netOfNode(e.a), i); add(part, netOfNode(e.b), -i); }
  });

  // Connection points: a part's internally tied pins (groups, same named net on a board) are one point.
  const point = new Map();
  for (const p of Object.values(parts)) {
    const def = partDef(p.type);
    if (!def) continue;
    const list = partPins(p.type).list;
    for (const pin of list) point.set(nodeKey(p.id, pin.id), pin.net ? `${p.id}#net:${pin.net}` : nodeKey(p.id, pin.id));
    for (const g of def.groups?.() || []) { const root = point.get(nodeKey(p.id, g[0])); for (const id of g) point.set(nodeKey(p.id, id), root); }
  }
  const links = [];
  for (const w of Object.values(wires)) links.push({ wire: w.id, a: point.get(nodeKey(w.a.part, w.a.pin)), b: point.get(nodeKey(w.b.part, w.b.pin)) });
  for (const [lead, sock] of world.leadIn) links.push({ a: point.get(lead), b: point.get(sock) });

  // Group links by net and solve each net's link network.
  const byNet = new Map();
  for (const l of links) {
    if (!l.a || !l.b || l.a === l.b) { if (l.wire) out.set(l.wire, 0); continue; }
    const w = l.wire ? wires[l.wire] : null;
    const net = netlist.netOf.get(w ? nodeKey(w.a.part, w.a.pin) : [...world.leadIn].find(([, s]) => point.get(s) === l.b)?.[1]);
    if (net === undefined) continue;
    if (!byNet.has(net)) byNet.set(net, []);
    byNet.get(net).push(l);
  }
  for (const [net, ls] of byNet) {
    const idx = new Map();
    const id = (pt) => { if (!idx.has(pt)) idx.set(pt, idx.size); return idx.get(pt); };
    for (const l of ls) { id(l.a); id(l.b); }
    const n = idx.size;
    if (n < 2) continue;
    // Injection into each point: minus what the part at that point draws from this net.
    const inj = new Array(n).fill(0);
    for (const [pt, i] of idx) {
      const part = pt.split(/[#:]/)[0];
      inj[i] -= draw.get(`${part}|${net}`) || 0;
    }
    // A part touching the net at several points (rare) would be counted at each; split evenly.
    const seen = new Map();
    for (const [pt] of idx) { const part = pt.split(/[#:]/)[0]; seen.set(part, (seen.get(part) || 0) + 1); }
    for (const [pt, i] of idx) { const c = seen.get(pt.split(/[#:]/)[0]); if (c > 1) inj[i] /= c; }
    const A = Array.from({ length: n }, () => new Array(n).fill(0));
    for (const l of ls) { const a = idx.get(l.a), b = idx.get(l.b); A[a][a] += 1; A[b][b] += 1; A[a][b] -= 1; A[b][a] -= 1; }
    // Reference: tie point 0 to zero potential (replace its equation).
    A[0] = new Array(n).fill(0); A[0][0] = 1; inj[0] = 0;
    const phi = solve(A, inj, n);
    for (const l of ls) if (l.wire) out.set(l.wire, phi[idx.get(l.a)] - phi[idx.get(l.b)]);
    // A data line with (almost) no current but an active board pin: show the signal travelling from the
    // driver (board output or the sensor feeding a board input) through the wires.
    const net0 = net;
    if (ls.some((l) => l.wire && Math.abs(out.get(l.wire)) >= FLOW_MIN)) continue;
    const gpio = sim.topo().netGpio.get(net0);
    const act = gpio !== undefined ? active.get(gpio) : undefined;
    if (!act) continue;
    const boardId = sim.topo().board?.id;
    const sig = new Array(n).fill(0);
    let src = 0, sinks = [];
    for (const [pt, i] of idx) (pt.split(/[#:]/)[0] === boardId ? (src = i, null) : sinks.push(i));
    if (!sinks.length) continue;
    sig[src] += 1;
    for (const s of sinks) sig[s] -= 1 / sinks.length;
    const B = Array.from({ length: n }, () => new Array(n).fill(0));
    for (const l of ls) { const a = idx.get(l.a), b = idx.get(l.b); B[a][a] += 1; B[b][b] += 1; B[a][b] -= 1; B[b][a] -= 1; }
    B[0] = new Array(n).fill(0); B[0][0] = 1; sig[0] = 0;
    const psi = solve(B, sig, n);
    const sign = act === 'out' ? 1 : -1;
    for (const l of ls) if (l.wire) { const d = (psi[idx.get(l.a)] - psi[idx.get(l.b)]) * sign; if (Math.abs(d) > 1e-6) out.set(l.wire, { signal: Math.sign(d) }); }
  }
  return out;
}
