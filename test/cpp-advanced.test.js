import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Interpreter, formatNumber } from '../src/lang/interpreter.js';
import { CodeError } from '../src/lang/lexer.js';

function host(intBits = 16) {
  const h = {
    t: 0, out: '', writes: [], modes: {}, inputs: {}, analog: {}, intBits, mcuId: intBits === 16 ? 'atmega328p' : 'esp32', warns: [],
    pinMode(p, m) { h.modes[p] = m; },
    digitalWrite(p, v) { h.writes.push([h.t, p, v]); },
    digitalRead(p) { return typeof h.inputs[p] === 'function' ? h.inputs[p](h.t) : h.inputs[p] ?? 0; },
    analogRead(p) { return h.analog[p] ?? 0; },
    analogWrite(p, v) { h.writes.push([h.t, p, `pwm${v}`]); },
    tone() {}, noTone() {},
    millis: () => h.t, micros: () => h.t * 1000,
    warn: (m) => h.warns.push(m),
  };
  const print = (args, nl) => {
    const [x, opt] = args;
    let s;
    if (x === undefined) s = '';
    else if (typeof x.v === 'string') s = x.v;
    else s = formatNumber(x.v, x.t, x.t === 'f' ? undefined : opt?.v, x.t === 'f' ? opt?.v : undefined);
    h.out += s + (nl ? '\n' : '');
  };
  h.objects = { Serial: { begin() {}, print: (...a) => print(a, false), println: (...a) => print(a, true), available: () => 0 } };
  return h;
}
function run(src, ms = 10, h = host()) {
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
const once = (body, extra = '', intBits = 16) => run(`${extra}\nvoid setup() { Serial.begin(9600); ${body}
}\nvoid loop() { delay(1000); }`, 10, host(intBits)).out;

test('structs: fields, aggregate init, copy semantics, arrays of structs', () => {
  const out = once(`
    Point a = {1, 2};
    Point b = a; b.x = 10;
    Serial.println(a.x); Serial.println(b.x);
    Point ps[2] = {{3, 4}, {5, 6}};
    Serial.println(ps[1].y);
    Serial.println(sizeof(Point));`, 'struct Point { int x; int y; };');
  assert.equal(out, '1\n10\n6\n4\n');
});

test('classes: constructors, init lists, methods, private state, this', () => {
  const out = once(`
    Counter c(5);
    c.add(3); c.add();
    Serial.println(c.get());
    Counter d;
    Serial.println(d.get());`, `
    class Counter {
      public:
        Counter() : n(0) {}
        Counter(int start) : n(start) {}
        void add(int k = 1) { n += k; }
        int get() const { return this->n; }
      private:
        int n;
    };`);
  assert.equal(out, '9\n0\n');
});

test('inheritance and virtual methods dispatch on the real object', () => {
  const out = once(`
    Shape* shapes[2] = { new Square(2), new Circle(1) };
    for (int i = 0; i < 2; i++) { Serial.print(shapes[i]->name()); Serial.print(" "); Serial.println(shapes[i]->area()); }`, `
    class Shape { public: virtual float area() = 0; virtual String name() { return "shape"; } };
    class Square : public Shape { float s; public: Square(float s) : s(s) {} float area() override { return s * s; } String name() override { return "square"; } };
    class Circle : public Shape { float r; public: Circle(float r) : r(r) {} float area() override { return 3.14159 * r * r; } };`);
  assert.equal(out, 'square 4.00\nshape 3.14\n');
});

test('out-of-class method definitions, static members, operators', () => {
  const out = once(`
    Vec a(1, 2), b(3, 4);
    Vec c = a + b;
    Serial.println(c.x + c.y);
    Serial.println(a == Vec(1, 2));
    Serial.println(Vec::count);`, `
    class Vec {
      public:
        int x, y;
        static int count;
        Vec(int x, int y);
        Vec operator+(const Vec& o) const { return Vec(x + o.x, y + o.y); }
        bool operator==(const Vec& o) const { return x == o.x && y == o.y; }
    };
    int Vec::count = 0;
    Vec::Vec(int x, int y) : x(x), y(y) { count++; }`);
  assert.equal(out, '10\n1\n4\n');
});

test('enums and enum class', () => {
  const out = once(`
    State s = RUNNING;
    Serial.println(s);
    Color c = Color::Blue;
    if (c == Color::Blue) Serial.println("blue");
    switch (s) { case IDLE: Serial.println("idle"); break; case RUNNING: Serial.println("run"); break; default: break; }`,
  'enum State { IDLE, RUNNING = 5, DONE };\nenum class Color { Red, Green, Blue };');
  assert.equal(out, '5\nblue\nrun\n');
});

test('references, pointers, pointer arithmetic and swap', () => {
  const out = once(`
    int a = 1, b = 2;
    swapRef(a, b);
    Serial.println(a);
    int arr[4] = {10, 20, 30, 40};
    int *p = arr;
    p += 2;
    Serial.println(*p);
    *(p + 1) = 99;
    Serial.println(arr[3]);
    int x = 5; int *q = &x; *q = 7; Serial.println(x);
    swap(a, b); Serial.println(a);`, 'void swapRef(int &x, int &y) { int t = x; x = y; y = t; }');
  assert.equal(out, '2\n30\n99\n7\n1\n');
});

test('function-like macros, #if/#ifdef and stringizing', () => {
  const out = once(`
    Serial.println(SQUARE(3 + 1));
    Serial.println(STR(hello));
    #ifdef DEBUG
    Serial.println("debug on");
    #else
    Serial.println("debug off");
    #endif
    #if LEVEL > 2
    Serial.println("high");
    #endif`, '#define SQUARE(x) ((x) * (x))\n#define STR(s) #s\n#define LEVEL 3');
  assert.equal(out, '16\nhello\ndebug off\nhigh\n');
});

test('templates, overloads, default arguments and lambdas', () => {
  const out = once(`
    Serial.println(biggest(3, 9));
    Serial.println(biggest(2.5, 1.5));
    Serial.println(describe(4));
    Serial.println(describe("x"));
    int total = 0;
    auto addTo = [&](int v) { total += v; };
    addTo(5); addTo(6);
    Serial.println(total);
    int nums[] = {4, 8, 15};
    int s = 0;
    for (int n : nums) s += n;
    Serial.println(s);`, `
    template <typename T> T biggest(T a, T b) { return a > b ? a : b; }
    String describe(int n) { return "int " + String(n); }
    String describe(const char* s) { return String("text ") + s; }`);
  assert.equal(out, '9\n2.50\nint 4\ntext x\n11\n27\n');
});

test('AVR int is 16-bit, ESP32 int is 32-bit; unsigned wraps; promotion rules', () => {
  assert.equal(once('int a = 30000; int b = a + a; Serial.println(b); unsigned int u = 0; u--; Serial.println(u); Serial.println(1 << 15);'), '-5536\n65535\n-32768\n');
  assert.equal(once('int a = 30000; int b = a + a; Serial.println(b); unsigned int u = 0; u--; Serial.println(u);', '', 32), '60000\n4294967295\n');
  assert.equal(once('unsigned long start = 4294967290UL; unsigned long now = 5; Serial.println(now - start); Serial.println(-1 < 1u);'), '11\n0\n');
  assert.equal(once('byte b = 250; b += 10; Serial.println(b); char c = 65; Serial.println(c); Serial.println(c + 1); Serial.println(7 / 2); Serial.println(7 / 2.0);'), '4\nA\n66\n3\n3.50\n');
});

test('C strings: char arrays, sprintf, strcpy, strcmp, dtostrf, String methods', () => {
  const out = once(`
    char buf[32];
    sprintf(buf, "T=%d, H=%03d%%", 21, 7);
    Serial.println(buf);
    char name[10];
    strcpy(name, "led");
    strcat(name, "13");
    Serial.println(name);
    Serial.println(strlen(name));
    Serial.println(strcmp(name, "led13") == 0);
    char f[10]; dtostrf(3.14159, 6, 2, f); Serial.println(f);
    String s = "Hello World";
    s.replace("World", "Arduino");
    s.toUpperCase();
    Serial.println(s);
    Serial.println(s.indexOf('A'));
    Serial.println(s.substring(0, 5));`);
  assert.equal(out, 'T=21, H=007%\nled13\n5\n1\n  3.14\nHELLO ARDUINO\n6\nHELLO\n');
});

test('static locals keep their value; std::vector on 32-bit boards', () => {
  const out = once(`
    for (int i = 0; i < 3; i++) Serial.println(nextId());
    std::vector<int> v = {1, 2};
    v.push_back(3);
    int sum = 0;
    for (int x : v) sum += x;
    Serial.println(sum);
    Serial.println(v.size());`, 'int nextId() { static int id = 100; return id++; }', 32);
  assert.equal(out, '100\n101\n102\n6\n3\n');
});

test('compile errors are caught before the program runs, with the right line', () => {
  assert.throws(() => new Interpreter('void setup() {\n  int a = 1;\n  b = a;\n}\nvoid loop() {}', host()), (e) => e instanceof CodeError && e.line === 3 && /"b" was not declared in this scope/.test(e.message));
  assert.throws(() => new Interpreter('int f(int a) { return a; }\nvoid setup() {\n  f(1, 2);\n}\nvoid loop() {}', host()), (e) => e.line === 3 && /too many arguments/.test(e.message));
  assert.throws(() => new Interpreter('void setup() {\n  int x = 5\n  x++;\n}\nvoid loop() {}', host()), (e) => e.line === 2 && /expected ";"/.test(e.message));
  assert.throws(() => new Interpreter('Fooo bar;\nvoid setup() {}\nvoid loop() {}', host()), /does not name a type/);
});

test('runtime safety: array bounds, division by zero, null pointer', () => {
  assert.throws(() => once('int a[3]; a[5] = 1;'), /out of bounds/);
  assert.throws(() => once('int z = 0; Serial.println(10 / z);'), /division by zero/);
  assert.throws(() => once('int *p = nullptr; *p = 3;'), /null pointer/);
});

test('attachInterrupt fires the ISR on a rising edge during delay()', () => {
  const h = host();
  h.inputs[2] = (t) => (t >= 300 ? 1 : 0);
  run(`volatile int count = 0;
    void onPulse() { count++; }
    void setup() { Serial.begin(9600); pinMode(2, INPUT); attachInterrupt(digitalPinToInterrupt(2), onPulse, RISING); }
    void loop() { delay(500); Serial.println(count); }`, 600, h);
  assert.equal(h.out, '1\n');
});

test('warnings: "=" in if, and "text" + number (pointer arithmetic, as on a real board)', () => {
  const h = host();
  run('void setup() { Serial.begin(9600); int x = 0; if (x = 1) {} Serial.println("ABCD" + 2); }\nvoid loop() { delay(1000); }', 10, h);
  assert.ok(h.warns.some((w) => /did you mean "=="/.test(w)));
  assert.ok(h.warns.some((w) => /moves a pointer/.test(w)));
  assert.equal(h.out, 'CD\n');
});
