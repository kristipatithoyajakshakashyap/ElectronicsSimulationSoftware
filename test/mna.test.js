import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveDC, diodeIs, GROUND } from '../src/circuit/mna.ts';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('voltage divider 10k/10k on 5 V gives 2.5 V', () => {
  const { v, converged } = solveDC(2, [
    { type: 'V', a: 0, b: GROUND, v: 5, r: 0.01 },
    { type: 'R', a: 0, b: 1, r: 10000 },
    { type: 'R', a: 1, b: GROUND, r: 10000 },
  ]);
  assert.ok(converged);
  near(v[1], 2.5, 1e-3, 'midpoint');
});

test('red LED + 220 Ω on 5 V draws about 13–14 mA', () => {
  const is = diodeIs(2.0, 0.02, 2);
  const els = [
    { type: 'V', a: 0, b: GROUND, v: 5, r: 25 },
    { type: 'R', a: 0, b: 1, r: 220 },
    { type: 'D', a: 1, b: GROUND, is, n: 2 },
  ];
  const { currents, converged, v } = solveDC(2, els);
  assert.ok(converged);
  near(currents[2], 0.0125, 0.0015, 'LED current');
  near(v[1], 1.97, 0.05, 'LED forward voltage');
});

test('reversed LED blocks current', () => {
  const is = diodeIs(2.0, 0.02, 2);
  const { currents } = solveDC(2, [
    { type: 'V', a: 0, b: GROUND, v: 5, r: 25 },
    { type: 'R', a: 0, b: 1, r: 220 },
    { type: 'D', a: GROUND, b: 1, is, n: 2 },
  ]);
  assert.ok(Math.abs(currents[2]) < 1e-6);
});

test('LED straight across 5 V without a resistor draws a damaging current', () => {
  const is = diodeIs(2.0, 0.02, 2);
  const { currents, converged } = solveDC(1, [
    { type: 'V', a: 0, b: GROUND, v: 5, r: 25 },
    { type: 'D', a: 0, b: GROUND, is, n: 2 },
  ]);
  assert.ok(converged);
  assert.ok(currents[1] > 0.08, `current ${currents[1]}`);
});

test('a stale starting guess (LED pin just switched off) still converges', () => {
  const is = diodeIs(2.0, 0.02, 2);
  const els = [
    { type: 'V', a: 0, b: GROUND, v: 5, r: 0.05 },
    { type: 'V', a: 2, b: GROUND, v: 0, r: 25 },
    { type: 'D', a: 2, b: 3, is, n: 2 },
    { type: 'R', a: GROUND, b: 3, r: 220 },
    { type: 'R', a: GROUND, b: 4, r: 2500 },
    { type: 'R', a: 4, b: 0, r: 7500 },
  ];
  const { v, converged } = solveDC(5, els, Float64Array.from([5, 0, 5, 0, 0]));
  assert.ok(converged);
  near(v[4], 1.25, 1e-3, 'divider');
  near(v[2], 0, 1e-3, 'pin low');
});

test('NPN transistor switches an LED (2N2222 as a low-side switch)', () => {
  const is = diodeIs(2.0, 0.02, 2);
  // Nodes: 0 = 5 V, 1 = base drive, 2 = base, 3 = LED cathode / collector, 4 = LED anode
  const circuit = (drive) => [
    { type: 'V', a: 0, b: GROUND, v: 5, r: 0.05 },
    { type: 'V', a: 1, b: GROUND, v: drive, r: 25 },
    { type: 'R', a: 1, b: 2, r: 1000 },
    { type: 'R', a: 0, b: 4, r: 220 },
    { type: 'D', a: 4, b: 3, is, n: 2 },
    { type: 'Q', a: 3, b: 2, c: GROUND },
  ];
  const on = solveDC(5, circuit(5));
  assert.ok(on.converged, 'on converges');
  near(on.currents[4], 0.0127, 0.002, 'LED current with base driven');
  assert.ok(on.v[3] < 0.3, `transistor saturated (Vce = ${on.v[3]})`);
  const off = solveDC(5, circuit(0));
  assert.ok(off.converged, 'off converges');
  assert.ok(off.currents[4] < 1e-6, 'LED off with base at 0 V');
});

test('PNP transistor high-side switch', () => {
  // Emitter at 5 V, base pulled to 0 V through 1k -> on; load 100 Ω to ground.
  const run = (base) => solveDC(3, [
    { type: 'V', a: 0, b: GROUND, v: 5, r: 0.05 },
    { type: 'V', a: 1, b: GROUND, v: base, r: 25 },
    { type: 'Q', a: 2, b: 1, c: 0, pnp: true },
    { type: 'R', a: 2, b: GROUND, r: 100 },
  ]);
  assert.ok(run(0).v[2] > 4.5, 'load gets ~5 V when the base is pulled low');
  assert.ok(run(5).v[2] < 0.05, 'load is off when the base is high');
});

test('N-MOSFET logic-level switch', () => {
  const run = (gate) => solveDC(3, [
    { type: 'V', a: 0, b: GROUND, v: 12, r: 0.05 },
    { type: 'V', a: 1, b: GROUND, v: gate, r: 25 },
    { type: 'R', a: 0, b: 2, r: 24 },
    { type: 'M', a: 2, b: 1, c: GROUND, vth: 2.0, k: 5 },
  ]);
  const on = run(5);
  assert.ok(on.converged);
  near(on.currents[3], 0.5, 0.02, 'drain current ≈ 12 V / 24 Ω');
  assert.ok(run(0).currents[3] < 1e-4, 'off with gate at 0 V');
});

test('floating battery circuit still solves', () => {
  const is = diodeIs(2.0, 0.02, 2);
  const { currents, converged } = solveDC(3, [
    { type: 'V', a: 0, b: 2, v: 9, r: 1.5 },
    { type: 'R', a: 0, b: 1, r: 330 },
    { type: 'D', a: 1, b: 2, is, n: 2 },
  ]);
  assert.ok(converged);
  near(currents[2], (9 - 2.05) / 331.5, 0.002, 'LED current');
});
