// The debugger engine on the C++ interpreter: breakpoints, stepping, frames, conditions, logpoints, watches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Interpreter, formatNumber } from '../src/lang/interpreter.js';
import { scopeVars, globalVars, showValue } from '../src/lang/cpp-run.js';
import { Debugger } from '../src/sim/debug.ts';

function host() {
  const h = {
    t: 0, out: '',
    pinMode() {}, digitalWrite() {}, digitalRead: () => 0, analogRead: () => 0, analogWrite() {}, tone() {}, noTone() {},
    millis: () => h.t, micros: () => h.t * 1000,
  };
  const print = (a, nl) => { const x = a[0]; h.out += (x === undefined ? '' : typeof x.v === 'string' ? x.v : formatNumber(x.v, x.t)) + (nl ? '\n' : ''); };
  h.objects = { Serial: { begin() {}, print: (...a) => print(a, false), println: (...a) => print(a, true), available: () => 0 } };
  return h;
}

const SRC = `int total = 0;
int add(int a, int b) {
  int s = a + b;
  return s;
}
void setup() {
  Serial.begin(9600);
}
void loop() {
  for (int i = 0; i < 3; i++) {
    total = add(total, i);
  }
  delay(1000);
}`;

/** A debugged run: drive the generator until it pauses (or `max` steps). */
function session(src = SRC) {
  const h = host();
  const it = new Interpreter(src, h);
  const d = new Debugger();
  d.enabled = true;
  it.dbg = d; it.dbgFile = 'main'; it.dbgBoard = 'uno'; it.dbgBoardLabel = 'Uno';
  const g = it.run();
  let wake = 0;
  const go = (max = 200000) => {
    for (let n = 0; n < max; n++) {
      if (wake > h.t) { h.t = wake; continue; }
      const r = g.next().value;
      if (r?.pause) return d.paused;
      if (r?.delay) wake = h.t + r.delay;
    }
    return null;
  };
  return { h, it, d, go };
}

test('a breakpoint pauses on its line with the call stack', () => {
  const s = session();
  s.d.toggle('main', 3);
  const p = s.go();
  assert.equal(p.line, 3);
  assert.equal(p.reason, 'breakpoint');
  assert.deepEqual(p.frames.map((f) => f.name), ['loop', 'add']);
  const vars = Object.fromEntries(scopeVars(p.frames[1].env, s.it.globals).map((v) => [v.name, showValue(s.it, v.val)]));
  assert.equal(vars.a, '0');
  assert.equal(vars.b, '0');
  assert.equal(showValue(s.it, globalVars(s.it).find((v) => v.name === 'total').val), '0');
});

test('continue hits the breakpoint again with new values; hit counts and conditions', () => {
  const s = session();
  s.d.set('main', { line: 3, enabled: true, cond: 'b == 2' });
  const p = s.go();
  assert.equal(s.it.show(s.it.evalText('b', p.frames[1].env)), '2');
  assert.equal(s.it.show(s.it.evalText('a + b * 10', p.frames[1].env)), '21');
  const s2 = session();
  s2.d.set('main', { line: 3, enabled: true, hitCount: 5 });
  const p2 = s2.go();
  // 3 calls per loop(): the 5th is the second loop's i = 1, total = 3 by then.
  assert.equal(s2.it.show(s2.it.evalText('a', p2.frames[1].env)), '3');
});

test('step over / into / out', () => {
  const s = session();
  s.d.toggle('main', 11);
  let p = s.go();
  assert.equal(p.line, 11);
  s.d.step('into'); p = s.go();
  assert.equal(p.line, 3, 'into add()');
  assert.equal(p.frames.length, 2);
  s.d.step('over'); p = s.go();
  assert.equal(p.line, 4);
  s.d.step('out'); p = s.go();
  assert.equal(p.frames.length, 1, 'back in loop()');
  s.d.resume(); s.d.remove('main', 11);
  s.d.toggle('main', 13);
  p = s.go();
  assert.equal(p.line, 13);
  s.d.step('over'); p = s.go();
  assert.notEqual(p, null);
  assert.equal(p.frames[0].name, 'loop');
});

test('logpoints print without pausing; watches are read-only', () => {
  const s = session();
  const logs = [];
  s.d.onLog = (t) => logs.push(t);
  s.d.set('main', { line: 4, enabled: true, log: 's = {s}' });
  assert.equal(s.go(3000), null);
  assert.ok(logs.length >= 3);
  assert.match(logs[0], /s = 0$/);
  assert.match(logs[1], /s = 1$/);
  assert.throws(() => s.it.evalText('total = 5'), /read-only/);
  assert.throws(() => s.it.evalText('total++'), /read-only/);
  assert.throws(() => s.it.evalText('add(1, 2)'), /read-only/);
  assert.equal(s.it.show(s.it.evalText('add(1, 2)', s.it.globals, { pure: false })), '3');
});

test('a variable watchpoint pauses when the value changes', () => {
  const s = session();
  s.d.watchpoints.push({ kind: 'var', expr: 'total' });
  const p = s.go();
  assert.equal(p.reason, 'watch');
  assert.match(p.detail, /total: 0 → 1/);
});

test('pause request stops at the next statement', () => {
  const s = session();
  s.go(500);
  s.d.requestPause();
  const p = s.go();
  assert.equal(p.reason, 'pause');
});

// ---------------------------------------------------------------- Python
import { PyInterpreter } from '../src/lang/python.js';
const PY = `total = 0
def add(a, b):
    s = a + b
    return s

def gen(n):
    for i in range(n):
        yield i * 2

for k in range(3):
    total = add(total, k)
vals = [v for v in gen(3)]
done = True
`;
function pySession(src = PY) {
  const it = new PyInterpreter(src, { modules: {}, print: () => {} });
  const d = new Debugger();
  d.enabled = true;
  it.dbg = d; it.dbgFile = 'main.py';
  const g = it.run();
  const go = (max = 100000) => { for (let n = 0; n < max; n++) { const r = g.next(); if (r.done) return 'done'; if (r.value?.pause) return d.paused; } return null; };
  return { it, d, go };
}

test('Python: breakpoint, frames, locals, conditions', () => {
  const s = pySession();
  s.d.set('main.py', { line: 3, enabled: true, cond: 'b == 2' });
  const p = s.go();
  assert.equal(p.line, 3);
  assert.deepEqual(p.frames.map((f) => f.name), ['<module>', 'add']);
  const loc = Object.fromEntries(s.it.frameVars(p.frames[1]).map((v) => [v.name, s.it.show(v.val)]));
  assert.deepEqual(loc, { a: '1', b: '2' });
  assert.equal(s.it.show(s.it.evalText('a * 10 + b', p.frames[1].env)), '12');
  assert.throws(() => s.it.evalText('add(1, 2)', p.frames[1].env), /read-only/);
  assert.equal(s.it.show(s.it.evalText('len([1, 2, 3])', p.frames[1].env)), '3');
});

test('Python: step into / over / out and generator frames', () => {
  const s = pySession();
  s.d.toggle('main.py', 11);
  let p = s.go();
  assert.equal(p.line, 11);
  s.d.step('into'); p = s.go();
  assert.equal(p.line, 3);
  s.d.step('out'); p = s.go();
  assert.equal(p.frames.length, 1);
  s.d.resume(); s.d.remove('main.py', 11);
  s.d.toggle('main.py', 8);
  p = s.go();
  assert.equal(p.line, 8);
  assert.deepEqual(p.frames.map((f) => f.name), ['<module>', 'gen']);
  s.d.resume();
  p = s.go();
  assert.deepEqual(p.frames.map((f) => f.name), ['<module>', 'gen'], 'resumed generator frame comes back once');
  s.d.clearAll(); s.d.resume();
  assert.equal(s.go(), 'done');
  assert.equal(s.it.frames.length, 0);
  assert.equal(s.it.show(s.it.globals.get('vals')), '[0, 2, 4]');
});

test('Python: logpoint and watchpoint', () => {
  const s = pySession();
  const logs = [];
  s.d.onLog = (t) => logs.push(t);
  s.d.set('main.py', { line: 4, enabled: true, log: 's={s}' });
  s.d.watchpoints.push({ kind: 'var', expr: 'total' });
  const p = s.go();
  assert.equal(p.reason, 'watch');
  assert.match(p.detail, /total: 0 → 1/);
  assert.deepEqual(logs.map((l) => l.replace(/^\[[^\]]*\] /, '')), ['s=0', 's=1']);
});
