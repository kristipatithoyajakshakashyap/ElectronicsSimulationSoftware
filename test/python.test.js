import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PyInterpreter, parsePy } from '../src/lang/python.js';

/** Run a program to completion; returns printed text and the total delay requested. */
function run(src, modules = {}) {
  let out = '', slept = 0;
  const interp = new PyInterpreter(src, { print: (s) => { out += s; }, modules });
  for (const y of interp.run()) if (y?.delay) slept += y.delay;
  return { out, slept };
}

test('arithmetic, ints vs floats, printing', () => {
  const { out } = run('print(7 // 2, 7 / 2, 2 ** 10, -7 % 3, 3.0, 1e3)\nprint(round(2.5), round(3.14159, 2), abs(-4))\n');
  assert.equal(out, '3 3.5 1024 2 3.0 1000.0\n2 3.14 4\n');
});

test('control flow, functions, defaults, globals', () => {
  const src = `
count = 0
def bump(n=1):
    global count
    count += n
    return count

for i in range(5):
    if i == 3:
        continue
    bump()
while True:
    bump(10)
    if count > 20:
        break
print(count)
`;
  assert.equal(run(src).out, '24\n');
});

test('strings, f-strings, format, lists, dicts, comprehension', () => {
  const src = `
name = "pico"
temp = 23.456
print(f"{name.upper()} at {temp:.1f} C, {len(name)} letters")
print("{} + {} = {}".format(1, 2, 1 + 2))
print("%d%% done, %.2f V" % (50, 3.3))
xs = [x * x for x in range(6) if x % 2 == 0]
d = {"a": 1, "b": 2}
d["c"] = 3
print(xs, sorted(d.keys()), d.get("z", 0), sum(xs))
a, b = 1, 2
a, b = b, a
print(a, b, xs[-1], xs[1:], "abc"[::-1])
`;
  assert.equal(run(src).out, "PICO at 23.5 C, 4 letters\n1 + 2 = 3\n50% done, 3.30 V\n[0, 4, 16] ['a', 'b', 'c'] 0 20\n2 1 16 [4, 16] cba\n");
});

test('classes and exceptions', () => {
  const src = `
class Counter:
    def __init__(self, start=0):
        self.n = start
    def inc(self):
        self.n += 1
        return self
c = Counter(5)
c.inc().inc()
print(c.n)
try:
    x = 1 / 0
except ZeroDivisionError as e:
    print("caught", e)
finally:
    print("done")
try:
    raise ValueError("bad")
except (TypeError, ValueError) as e:
    print(type(e).__name__)
`;
  assert.equal(run(src).out, '7\ncaught division by zero\ndone\nValueError\n');
});

test('sleep in nested function yields delays', () => {
  const time = { sleep: function* ([s]) { yield { delay: (s?.v ?? s) * 1000 }; }, sleep_ms: function* ([ms]) { yield { delay: ms }; } };
  const src = 'import time\ndef blink():\n    time.sleep(0.5)\n    time.sleep_ms(250)\nfor _ in range(2):\n    blink()\n';
  assert.equal(run(src, { time }).slept, 1500);
});

test('syntax errors report the line', () => {
  assert.throws(() => parsePy('x = 1\nif x > 0\n    print(x)\n'), (e) => e.line === 2 && /expected ':'/.test(e.message));
  assert.throws(() => parsePy('def f():\nprint(1)\n'), (e) => e.line === 2 && /indented block/.test(e.message));
});

test('runtime NameError reports the line', () => {
  assert.throws(() => run('x = 1\nprint(y)\n'), (e) => e.line === 2 && e.kind === 'NameError');
});

test('generators: yield, next, send, yield from, generator expressions', () => {
  const src = `
def count_up(n):
    i = 0
    while i < n:
        yield i
        i += 1

def evens():
    yield from (x for x in range(10) if x % 2 == 0)

g = count_up(3)
print(next(g), next(g), list(g))
print(list(evens()), sum(count_up(5)))

def acc():
    total = 0
    while True:
        v = yield total
        total += v

a = acc()
next(a)
a.send(5)
print(a.send(10))
`;
  assert.equal(run(src).out, '0 1 [2]\n[0, 2, 4, 6, 8] 10\n15\n');
});

test('decorators, @property, @staticmethod, nonlocal closures', () => {
  const src = `
def twice(f):
    def wrapper(*args):
        f(*args)
        f(*args)
    return wrapper

@twice
def hello(name):
    print("hi", name)

hello("pico")

class Temp:
    def __init__(self):
        self._c = 20
    @property
    def fahrenheit(self):
        return self._c * 9 / 5 + 32
    @fahrenheit.setter
    def fahrenheit(self, f):
        self._c = (f - 32) * 5 / 9
    @staticmethod
    def unit():
        return "C"

t = Temp()
print(t.fahrenheit, Temp.unit())
t.fahrenheit = 212
print(t._c)

def counter():
    n = 0
    def inc():
        nonlocal n
        n += 1
        return n
    return inc

c = counter()
c(); c()
print(c())
`;
  assert.equal(run(src).out, 'hi pico\nhi pico\n68.0 C\n100.0\n3\n');
});

test('asyncio: tasks interleave while awaiting sleep', async () => {
  const { EventLoop, AsyncSleep, Gather } = await import('../src/lang/python.js');
  let t = 0;
  const loop = new EventLoop(() => t);
  const asyncio = {
    run: function* ([coro]) { return yield* loop.runUntil(loop.spawn(coro)); },
    create_task: ([c]) => loop.spawn(c),
    sleep_ms: ([ms]) => new AsyncSleep(ms),
    gather: (args) => new Gather(args.map((c) => loop.spawn(c))),
  };
  let out = '';
  const interp = new PyInterpreter(`
import asyncio
async def blink(name, period, n):
    for i in range(n):
        print(name, end="")
        await asyncio.sleep_ms(period)
    return name * 2

async def main():
    r = await asyncio.gather(blink("a", 100, 3), blink("b", 150, 2))
    print("", r)

asyncio.run(main())
`, { print: (s) => { out += s; }, modules: { asyncio } });
  for (const y of interp.run()) { if (y?.delay) t += y.delay; }
  assert.equal(out, "abab a ['aa', 'bb']\n".replace('abab a', 'ababa'));
});
