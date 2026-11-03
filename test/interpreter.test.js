import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Interpreter, formatNumber } from '../src/lang/interpreter.js';
import { CodeError } from '../src/lang/lexer.js';

/** Fake board: records pin writes with timestamps, collects serial text. */
function host() {
  const h = {
    t: 0, out: '', writes: [], modes: {}, inputs: {}, analog: {},
    pinMode(p, m) { h.modes[p] = m; },
    digitalWrite(p, v) { h.writes.push([h.t, p, v]); },
    digitalRead(p) { return h.inputs[p] ?? 0; },
    analogRead(p) { return h.analog[p] ?? 0; },
    analogWrite(p, v) { h.writes.push([h.t, p, `pwm${v}`]); },
    tone() {}, noTone() {},
    millis: () => h.t, micros: () => h.t * 1000,
  };
  const print = (args, nl) => {
    const [x, opt] = args;
    let s;
    if (x === undefined) s = '';
    else if (typeof x.v === 'string') s = x.v;
    else s = formatNumber(x.v, x.t, x.t === 'f' ? undefined : opt?.v, x.t === 'f' ? opt?.v : undefined);
    h.out += s + (nl ? '\n' : '');
  };
  h.objects = {
    Serial: { begin() {}, print: (...a) => print(a, false), println: (...a) => print(a, true), available: () => 0 },
  };
  return h;
}

/** Run until virtual time `ms`. */
function run(src, ms, h = host()) {
  const it = new Interpreter(src, h);
  const g = it.run();
  let wake = 0;
  while (h.t < ms) {
    if (wake > h.t) { h.t = Math.min(wake, ms); continue; }
    const r = g.next().value;
    if (r?.delay) wake = h.t + r.delay;
    else h.t += 0.001;
  }
  return h;
}

test('blink toggles pin 13 every 500 ms', () => {
  const h = run(`
    void setup() { pinMode(LED_BUILTIN, OUTPUT); }
    void loop() { digitalWrite(13, HIGH); delay(500); digitalWrite(13, LOW); delay(500); }`, 1600);
  const times = h.writes.map(([t, , v]) => [Math.round(t), v]);
  assert.deepEqual(times.slice(0, 4), [[0, 1], [500, 0], [1000, 1], [1500, 0]]);
  assert.equal(h.modes[13], 1);
});

test('int is 16-bit and integer division truncates', () => {
  const h = run(`
    int a = 32767; float f = 7 / 2.0;
    void setup() { Serial.begin(9600); a++; Serial.println(a); Serial.println(7 / 2); Serial.println(f); Serial.println(10 % 3); }
    void loop() { delay(1000); }`, 10);
  assert.equal(h.out, '-32768\n3\n3.50\n1\n');
});

test('functions, arrays, for loops, strings and ternary', () => {
  const h = run(`
    int pins[] = {2, 3, 4};
    int sum(int n) { int s = 0; for (int i = 1; i <= n; i++) s += i; return s; }
    void setup() {
      Serial.begin(9600);
      for (int i = 0; i < 3; i++) Serial.print(pins[i]);
      Serial.println();
      String msg = "Sum: " + String(sum(10));
      Serial.println(msg);
      Serial.println(sum(3) > 5 ? "big" : "small");
      Serial.println(255, HEX);
      Serial.println(3.14159, 3);
    }
    void loop() { delay(1000); }`, 10);
  assert.equal(h.out, '234\nSum: 55\nbig\nFF\n3.142\n');
});

test('#define, while, switch and map()', () => {
  const h = run(`
    #define LIMIT 3
    void setup() {
      Serial.begin(9600);
      int i = 0;
      while (i < LIMIT) { switch (i) { case 0: Serial.print("a"); break; case 1: Serial.print("b"); break; default: Serial.print("c"); } i++; }
      Serial.println(map(512, 0, 1023, 0, 255));
    }
    void loop() { delay(1000); }`, 10);
  assert.equal(h.out, 'abc127\n');
});

test('millis-based timing works without delay()', () => {
  const h = run(`
    unsigned long last = 0; int count = 0;
    void setup() { Serial.begin(9600); }
    void loop() { if (millis() - last >= 100) { last = millis(); count++; if (count == 3) Serial.println(count); } }`, 350);
  assert.equal(h.out, '3\n');
});

test('syntax errors report the right line', () => {
  assert.throws(() => new Interpreter('void setup() {\n  int x = 5\n}\nvoid loop() {}', host()), (e) => e instanceof CodeError && e.line === 2);
  assert.throws(() => new Interpreter('void setup() {}', host()), /Missing "void loop\(\)"/);
});

test('library objects with constructor arguments at global scope', () => {
  const h = host();
  h.classes = { LiquidCrystal_I2C: (addr, cols, rows) => ({ addr, cols, rows, print(x) { h.out += `${x.v}|`; } }) };
  run('LiquidCrystal_I2C lcd(0x27, 16, 2);\nvoid setup() { lcd.print("hi"); lcd.print(39); }\nvoid loop() { delay(1000); }', 10, h);
  assert.equal(h.out, 'hi|39|');
});

test('runtime errors name the problem', () => {
  assert.throws(() => run('void setup() { foo(); } void loop() {}', 10), /"foo" was not declared in this scope/);
  assert.throws(() => run('void setup() { x = 1; } void loop() {}', 10), /"x" was not declared/);
});
