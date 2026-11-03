// Arduino C++ interpreter. Values carry their C++ type at run time ({ t, v }), so integer widths follow the board
// (int = 16 bit on AVR, 32 bit on ESP32 / RP2040), unsigned arithmetic wraps, integer division truncates and
// printing matches the real Serial output. Runs as a generator: delay() yields { delay: ms } to the simulator.
import { CodeError } from './lexer.js';
import { preprocess } from './cpp-pre.js';
import { parseProgram } from './cpp-parse.js';

const TICK = 400;   // statements between cooperative yields

export const CONSTANTS = {
  HIGH: 1, LOW: 0, INPUT: 0, OUTPUT: 1, INPUT_PULLUP: 2, INPUT_PULLDOWN: 3, LED_BUILTIN: 13,
  A0: 14, A1: 15, A2: 16, A3: 17, A4: 18, A5: 19,
  DEC: 10, HEX: 16, OCT: 8, BIN: 2, PI: Math.PI, TWO_PI: Math.PI * 2, HALF_PI: Math.PI / 2,
  DEG_TO_RAD: Math.PI / 180, RAD_TO_DEG: 180 / Math.PI, CHANGE: 1, FALLING: 2, RISING: 3, LSBFIRST: 0, MSBFIRST: 1,
  NULL: 0, EULER: Math.E, NOT_AN_INTERRUPT: -1, DEFAULT: 1, EXTERNAL: 0, INTERNAL: 3, SERIAL_8N1: 6,
  INT8_MAX: 127, INT8_MIN: -128, UINT8_MAX: 255, INT16_MAX: 32767, INT16_MIN: -32768, UINT16_MAX: 65535,
  INT32_MAX: 2147483647, INT32_MIN: -2147483648, UINT32_MAX: 4294967295, LONG_MAX: 2147483647, LONG_MIN: -2147483648, ULONG_MAX: 4294967295,
  FLT_MAX: 3.4028235e38, FLT_MIN: 1.17549435e-38, FLT_EPSILON: 1.1920929e-7, M_PI: Math.PI, M_E: Math.E, M_SQRT2: Math.SQRT2,
};
const FLOAT_CONSTS = new Set(['PI', 'TWO_PI', 'HALF_PI', 'DEG_TO_RAD', 'RAD_TO_DEG', 'EULER', 'FLT_MAX', 'FLT_MIN', 'FLT_EPSILON', 'M_PI', 'M_E', 'M_SQRT2']);
const UNSIGNED_CONSTS = new Set(['UINT8_MAX', 'UINT16_MAX', 'UINT32_MAX', 'ULONG_MAX']);
// Library methods that return float (so printing shows decimals).
const FLOAT_METHODS = new Set(['readTemperature', 'readHumidity', 'readPressure', 'readAltitude', 'readLightLevel', 'getTempCByIndex', 'getTempFByIndex',
  'computeHeatIndex', 'toFloat', 'toDouble', 'parseFloat', 'readSeaLevel', 'getTemperature', 'readTempC', 'readTempF', 'readCelsius', 'readFahrenheit']);

export const BUILTINS = new Set(['pinMode', 'digitalWrite', 'digitalRead', 'analogRead', 'analogWrite', 'analogReference', 'analogReadResolution', 'analogWriteResolution',
  'analogWriteFrequency', 'tone', 'noTone', 'delay', 'delayMicroseconds', 'millis', 'micros', 'pulseIn', 'pulseInLong', 'shiftOut', 'shiftIn', 'map', 'constrain',
  'min', 'max', 'abs', 'labs', 'fabs', 'sq', 'sqrt', 'pow', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'log', 'log10', 'log2', 'floor', 'ceil', 'round',
  'trunc', 'fmod', 'hypot', 'radians', 'degrees', 'random', 'randomSeed', 'bitRead', 'bitSet', 'bitClear', 'bitWrite', 'bit', 'lowByte', 'highByte',
  'isDigit', 'isAlpha', 'isAlphaNumeric', 'isSpace', 'isWhitespace', 'isUpperCase', 'isLowerCase', 'isPunct', 'isHexadecimalDigit', 'isPrintable', 'isControl', 'isAscii', 'isGraph',
  'isdigit', 'isalpha', 'isalnum', 'isspace', 'isupper', 'islower', 'ispunct', 'isxdigit', 'isprint', 'toupper', 'tolower', 'toUpperCase', 'toLowerCase',
  'int', 'long', 'byte', 'word', 'float', 'double', 'char', 'bool', 'boolean', 'unsigned', 'String', 'F', 'PSTR', 'interrupts', 'noInterrupts', 'cli', 'sei', 'yield',
  'attachInterrupt', 'detachInterrupt', 'digitalPinToInterrupt', 'strlen', 'strcpy', 'strncpy', 'strcat', 'strncat', 'strcmp', 'strncmp', 'strcasecmp', 'strchr', 'strrchr', 'strstr',
  'memset', 'memcpy', 'memcmp', 'memmove', 'sprintf', 'snprintf', 'dtostrf', 'itoa', 'ltoa', 'utoa', 'ultoa', 'atoi', 'atol', 'atof', 'strtol', 'strtoul', 'strtod', 'swap',
  'pgm_read_byte', 'pgm_read_word', 'pgm_read_dword', 'pgm_read_float', 'strcpy_P', 'strlen_P', 'sizeof', 'ledcSetup', 'ledcAttachPin', 'ledcAttach', 'ledcWrite', 'ledcWriteTone',
  'ledcDetachPin', 'ledcDetach', 'dacWrite', 'touchRead', 'hallRead', 'temperatureRead', 'esp_random', 'ESP_restart', 'malloc', 'free', 'free_memory', 'freeMemory', 'isnan', 'isinf',
  'make_pair', 'makeKeymap', 'printf', 'tolower', 'toupper', 'fmin', 'fmax', 'cbrt', 'exp2', 'sinh', 'cosh', 'tanh', 'expm1', 'log1p', 'copysign', 'signbit', 'lround', 'lrint', 'rint', 'nearbyint']);

// ------------------------------------------------------------------ types
const TC = new Map();
export const ty = (k, ptr = 0) => { const key = `${k}|${ptr}`; let t = TC.get(key); if (!t) { t = Object.freeze({ k, ptr }); TC.set(key, t); } return t; };
const INT_KINDS = { bool: [1, false, 0], char: [8, true, 1], i8: [8, true, 1], u8: [8, false, 1], i16: [16, true, 2], u16: [16, false, 2], i32: [32, true, 3], u32: [32, false, 3], i64: [64, true, 4], u64: [64, false, 4] };
const isIntKind = (k) => k in INT_KINDS;
const isFloatKind = (k) => k === 'f' || k === 'd';
const isNumT = (t) => !t.ptr && (isIntKind(t.k) || isFloatKind(t.k));
const isStrT = (t) => t.k === 'str' || (t.k === 'char' && t.ptr >= 1) || t.k === 'cstr';
const SIZES = { bool: 1, char: 1, i8: 1, u8: 1, i16: 2, u16: 2, i32: 4, u32: 4, i64: 8, u64: 8, f: 4, d: 8 };

/** Convert a raw number to the representation of an integer/float kind. */
export function convert(v, kind) {
  if (kind === 'str') return typeof v === 'string' ? v : formatNumber(v, 'i');
  if (typeof v === 'string') { if (kind === 'f' || kind === 'd') return parseFloat(v) || 0; v = parseInt(v, 10) || 0; }
  if (typeof v === 'boolean') v = v ? 1 : 0;
  if (typeof v !== 'number') return v;
  if (isFloatKind(kind)) return kind === 'f' ? Math.fround(v) : v;
  if (!Number.isFinite(v)) v = 0;
  switch (kind) {
    case 'bool': return v ? 1 : 0;
    case 'i16': return (Math.trunc(v) << 16) >> 16;
    case 'u16': return Math.trunc(v) & 0xffff;
    case 'i32': return Math.trunc(v) | 0;
    case 'u32': return Math.trunc(v) >>> 0;
    case 'i8': case 'char': return (Math.trunc(v) << 24) >> 24;
    case 'u8': return Math.trunc(v) & 0xff;
    case 'i64': { const x = BigInt.asIntN(64, BigInt(Math.trunc(v))); return Number(x); }
    case 'u64': { const x = BigInt.asUintN(64, BigInt(Math.trunc(v))); return Number(x); }
    default: return v;
  }
}

/** Arduino-style number printing: integers plainly, floats with 2 decimals (or `digits`). */
export function formatNumber(v, t, base, digits) {
  if (t === 'c') return String.fromCharCode(v & 0xff);
  if (t === 'f') {
    if (Number.isNaN(v)) return 'nan';
    if (!Number.isFinite(v)) return 'inf';
    if (Math.abs(v) > 4294967040) return 'ovf';
    return Number(v).toFixed(digits ?? 2);
  }
  if (base && base !== 10) {
    let n = v;
    if (n < 0) n = n >= -2147483648 ? n >>> 0 : Number(BigInt.asUintN(64, BigInt(Math.trunc(n))));
    return Math.trunc(n).toString(base).toUpperCase();
  }
  return String(Math.trunc(v));
}

/** One-letter type tag used by library objects (Serial.print & co): f float, c char, s string, i integer, o object. */
export function letter(t) {
  if (!t) return 'i';
  if (isStrT(t)) return 's';
  if (t.ptr) return 'p';
  if (isFloatKind(t.k)) return 'f';
  if (t.k === 'char') return 'c';
  if (t.k.startsWith('S:') || t.k.startsWith('L:')) return 'o';
  return 'i';
}

// ------------------------------------------------------------------ runtime objects
class Slot { constructor(t, v) { this.t = t; this.v = v; } }
class ElemSlot {
  constructor(arr, i) { this.arr = arr; this.i = i; this.t = arr.elem; }
  get v() { return this.arr.data[this.i]; }
  set v(x) { this.arr.data[this.i] = x; }
}
class ArrayVal {
  constructor(elem, data) { this.elem = elem; this.data = data; }
  get length() { return this.data.length; }
}
class Obj { constructor(cls) { this.cls = cls; this.f = new Map(); } }
class Ptr { constructor(target, i = 0) { this.target = target; this.i = i; } }   // target: ArrayVal | Slot | Obj | string
class Closure { constructor(fn, env, self = null) { this.fn = fn; this.env = env; this.self = self; } }
class FnRef { constructor(name, list, self = null, cls = null) { this.name = name; this.list = list; this.self = self; this.cls = cls; } }

class Env {
  constructor(parent = null, self = null, tbind = null) { this.vars = new Map(); this.parent = parent; this.self = self; this.tbind = tbind || parent?.tbind || null; }
  lookup(name) {
    for (let e = this; e; e = e.parent) {
      const s = e.vars.get(name);
      if (s) return s;
      if (e.self) {
        const f = e.self.f.get(name);
        if (f) return f;
        const st = e.self.cls.findStatic(name);
        if (st) return st;
      }
    }
    return null;
  }
}

const BREAK = { t: 'break' };
const CONTINUE = { t: 'continue' };
const RET = 'return';

/** Runtime view of a parsed class: base link, method lookup, statics. */
class ClassInfo {
  constructor(def, program) {
    this.def = def;
    this.name = def.name;
    this.program = program;
    this.statics = new Map();
    this._base = undefined;
  }
  get base() {
    if (this._base === undefined) this._base = this.def.base ? this.program.runtimeClass(this.def.base) : null;
    return this._base;
  }
  findMethods(name) {
    for (let c = this; c; c = c.base) { const m = c.def.methods.get(name); if (m && m.length) return { list: m, cls: c }; }
    return null;
  }
  findStatic(name) {
    for (let c = this; c; c = c.base) { const s = c.statics.get(name); if (s) return s; }
    return null;
  }
  isA(name) { for (let c = this; c; c = c.base) if (c.name === name) return true; return false; }
}

/** Extra names a Linux (Raspberry Pi) C++ program may use. */
const LINUX_BUILTINS = ['wiringPiISR', '__cout', 'cout', 'endl', 'cerr'];

// ------------------------------------------------------------------ printf-style formatting
function cFormat(fmt, args, it, line, { avr = false } = {}) {
  let k = 0;
  return fmt.replace(/%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+))?(hh|h|ll|l|z|j|t|L)?([diuoxXfFeEgGcsp%])/g, (all, flags, width, prec, len, conv) => {
    if (conv === '%') return '%';
    if (width === '*') width = String(args[k++]?.v ?? 0);
    if (prec === '*') prec = String(args[k++]?.v ?? 0);
    const a = args[k++];
    if (a === undefined) return '';
    let s;
    const v = a.v;
    switch (conv) {
      case 'd': case 'i': s = String(Math.trunc(Number(v))); break;
      case 'u': { let n = Math.trunc(Number(v)); if (n < 0) n = len === 'l' || it.intBits === 32 ? n >>> 0 : n & 0xffff; s = String(n); break; }
      case 'x': case 'X': { let n = Math.trunc(Number(v)); if (n < 0) n >>>= 0; s = n.toString(16); if (conv === 'X') s = s.toUpperCase(); if (flags.includes('#') && n) s = `0${conv}${s}`; break; }
      case 'o': s = (Math.trunc(Number(v)) >>> 0).toString(8); break;
      case 'f': case 'F': case 'e': case 'E': case 'g': case 'G':
        if (avr) { it.warn?.('sprintf/printf on AVR boards cannot print floats (%f prints "?"). Use dtostrf() or String(x, 2).', line); s = '?'; break; }
        s = conv === 'f' || conv === 'F' ? Number(v).toFixed(prec !== undefined ? +prec : 6)
          : conv === 'e' || conv === 'E' ? Number(v).toExponential(prec !== undefined ? +prec : 6).replace(/e([+-])(\d)$/, 'e$10$2')
            : String(+Number(v).toPrecision(prec ? +prec : 6));
        if (conv === 'E' || conv === 'G') s = s.toUpperCase();
        break;
      case 'c': s = String.fromCharCode(Number(v) & 0xff); break;
      case 's': s = it.toJsString(a); if (prec !== undefined) s = s.slice(0, +prec); break;
      case 'p': s = '0x3fa'; break;
      default: s = all;
    }
    if (flags.includes('+') && /^[0-9]/.test(s) && 'dieEfFgG'.includes(conv)) s = `+${s}`;
    if (width && s.length < +width) {
      if (flags.includes('-')) s = s.padEnd(+width);
      else if (flags.includes('0') && conv !== 's' && conv !== 'c') { const neg = s[0] === '-' || s[0] === '+' ? s[0] : ''; s = neg + s.slice(neg.length).padStart(+width - neg.length, '0'); }
      else s = s.padStart(+width);
    }
    return s;
  });
}

// ------------------------------------------------------------------ interpreter
export class Interpreter {
  /**
   * @param {string} source
   * @param {object} host  hardware/time/serial bindings (see Simulator). Optional: host.intBits (16/32), host.mcuId, host.defines.
   */
  constructor(source, host) {
    this.host = host;
    this.intBits = host.intBits || 16;
    this.T_INT = ty(this.intBits === 32 ? 'i32' : 'i16');
    this.T_UINT = ty(this.intBits === 32 ? 'u32' : 'u16');
    const libClasses = Object.keys(host.classes || {});
    const now = new Date();
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const pre = preprocess(source, { defines: {
      ARDUINO: 10819, __cplusplus: 201103, ...(host.defines || {}),
      __DATE__: JSON.stringify(`${MON[now.getMonth()]} ${String(now.getDate()).padStart(2, ' ')} ${now.getFullYear()}`),
      __TIME__: JSON.stringify(now.toTimeString().slice(0, 8)),
    } });
    this.includes = pre.includes;
    this.macros = pre.macros;
    this.libClasses = libClasses;
    this.program = parseProgram(pre.tokens, { intBits: this.intBits, libClasses });
    this.program.runtimeClass = (name) => this.cls(name);
    this.classInfo = new Map();
    this.globals = new Env();
    this.steps = 0;
    this.line = 0;
    this.depth = 0;
    // Debugger: call frames ({ name, line, env }) and the hook (set by the Simulator when debugging).
    this.frames = [];
    this.dbg = null;
    this.warnings = [];
    this.statics = new Map();
    this.interrupts = new Map();   // pin -> { fn, mode, last }
    this.inIsr = false;
    this.ledc = new Map();          // ESP32 LEDC channel -> { pin, res }
    // Linux boards (Raspberry Pi) run a normal C++ program from int main(); Arduino-style setup()/loop() also works.
    this.linux = !!host.linux;
    this.useMain = this.linux && this.program.functions.has('main') && !this.program.functions.has('setup');
    if (!this.useMain) {
      if (!this.program.functions.has('setup')) throw new CodeError(this.linux ? 'Missing "int main()" (or Arduino-style "void setup()")' : 'Missing "void setup()" function', 1, 1, 'Compile error');
      if (!this.program.functions.has('loop')) throw new CodeError('Missing "void loop()" function', 1, 1, 'Compile error');
    }
    this.check();
  }

  error(msg, node) { return new CodeError(msg, node?.line ?? this.line, node?.col ?? 1, 'Error'); }

  // ---------------------------------------------------------------- library callbacks
  /**
   * Call a sketch function a library was given (server.on("/", handleRoot), client.setCallback(cb)).
   * `args` are JS values tagged by kind: { str } a const char*, { bytes } a byte* buffer, { int }, { float }, { string } an Arduino String.
   */
  *callBack(fn, args = [], line = this.line) {
    const typed = args.map((a) => {
      if ('str' in a) return { t: ty('char', 1), v: a.str };
      if ('string' in a) return { t: ty('str'), v: a.string };
      if ('bytes' in a) return { t: ty('u8', 1), v: new Ptr(new ArrayVal(ty('u8'), [...a.bytes]), 0) };
      if ('float' in a) return { t: ty('f'), v: a.float };
      return { t: a.int > 32767 || a.int < -32768 ? ty('u32') : this.T_INT, v: a.int | 0 };
    });
    const saved = this.line;
    try { return yield* this.invoke(fn, typed, line); } finally { this.line = saved; }
  }

  // ---------------------------------------------------------------- debugger support
  /** The call stack, innermost last, as plain records (kept for "stopped on error"). */
  frameSnapshot() { return this.frames.map((f) => ({ name: f.name, line: f.line, env: f.env, isr: f.isr })); }

  /**
   * Evaluate a C++ expression typed in the debugger (watch, breakpoint condition, Debug console) in `env`
   * (a frame's scope; the globals when none). `pure` refuses anything that changes state (assignment, ++,
   * calls other than read-only helpers) — conditions and watches must never change what the program does.
   * Runs synchronously: an expression that would wait (delay, a blocking read) is refused.
   */
  evalText(text, env = this.globals, { pure = true } = {}) {
    const pre = preprocess(text, { macros: this.macros });
    const e = parseProgram(pre.tokens, { intBits: this.intBits, libClasses: this.libClasses, exprOnly: true, types: this.program.userTypes });
    if (pure) checkPure(e);
    const dbg = this.dbg, line = this.line, steps = this.steps;
    this.dbg = null;   // never pause inside the debugger's own evaluation
    try {
      const g = this.eval(e, env);
      for (let n = 0; ; n++) {
        const r = g.next();
        if (r.done) return r.value;
        if (r.value?.delay || r.value?.pause || n > 100000) throw new CodeError('This expression would make the program wait; it cannot be evaluated while paused', 1, 1, 'Debugger');
      }
    } finally { this.dbg = dbg; this.line = line; this.steps = steps; }
  }

  /** A typed value as text for the debugger (numbers in their type, chars, strings, arrays, objects, pointers). */
  show(v, depth = 0) { return showValue(this, v, depth); }
  /** Debugger views: variables of a frame / the globals, children of a value, its type name. */
  frameVars(frame) { return frame?.env ? scopeVars(frame.env, this.globals) : []; }
  globalVarList() { return globalVars(this).filter((v) => !(v.val?.t?.k === 'fn')); }
  valueChildren(v) { return valueChildren(v); }
  typeOf(v) { return v?.t ? typeName(v.t, this.intBits) : ''; }
  get language() { return 'cpp'; }
  warn(msg, line) { if (!this.warnings.some((w) => w.msg === msg)) { this.warnings.push({ msg, line }); this.host.warn?.(msg, line); } }

  cls(name) {
    if (!this.classInfo.has(name)) {
      const def = this.program.classes.get(name);
      if (!def) return null;
      this.classInfo.set(name, new ClassInfo(def, this.program));
    }
    return this.classInfo.get(name);
  }

  // ---------------------------------------------------------------- compile-time checks
  /** Report undeclared names and wrong argument counts before the program runs, like the real compiler. */
  check() {
    const prog = this.program;
    const known = new Set([...Object.keys(CONSTANTS), ...Object.keys(this.host.constants || {}), ...Object.keys(this.host.objects || {}), ...BUILTINS, ...Object.keys(this.host.extraFns || {}), ...Object.keys(this.host.libFns || {}), ...(this.linux ? LINUX_BUILTINS : []),
      ...prog.functions.keys(), ...prog.classes.keys(), ...prog.enums.keys(), ...prog.aliases.keys(), ...Object.keys(this.host.classes || {}),
      'Serial', 'Serial1', 'Serial2', 'Serial3', 'Wire', 'SPI', 'this', 'std', 'nullptr', 'NULL', 'true', 'false', 'size', 'npos', 'string', 'vector']);
    for (const [, e] of prog.enums) for (const v of e.values) { known.add(v.name); known.add(`${e.name}::${v.name}`); }
    for (const [, c] of prog.classes) for (const e of c.enums) for (const v of e.values) { known.add(v.name); known.add(`${c.name}::${v.name}`); }
    const globalNames = new Set();
    for (const g of prog.globals) if (g.k === 'decl') for (const it of g.items) globalNames.add(it.name);
    const memberNames = (clsName) => {
      const out = new Set();
      for (let c = prog.classes.get(clsName); c; c = c.base ? prog.classes.get(c.base) : null) {
        c.fields.forEach((f) => out.add(f.name));
        c.statics.forEach((f) => out.add(f.name));
        for (const n of c.methods.keys()) out.add(n);
        c.enums.forEach((e) => e.values.forEach((v) => out.add(v.name)));
      }
      return out;
    };
    const resolves = (name, scopes) => {
      if (known.has(name) || globalNames.has(name)) return true;
      if (scopes.some((s) => s.has(name))) return true;
      if (name.includes('::')) {
        const [head, ...rest] = name.split('::');
        if (prog.classes.has(head) || prog.enums.has(head) || head === 'std') return true;
        return resolves(rest.join('::'), scopes);
      }
      return false;
    };
    const walk = (node, scopes, fnCtx) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach((n) => walk(n, scopes, fnCtx)); return; }
      switch (node.k) {
        case 'id':
          if (!resolves(node.name, scopes)) throw new CodeError(`"${node.name}" was not declared in this scope`, node.line, node.col || 1, 'Compile error');
          return;
        case 'block': { const s = new Set(); const sc = [...scopes, s]; for (const st of node.body) { walk(st, sc, fnCtx); declareIn(st, s); } return; }
        case 'decl': for (const it of node.items) { walk(it.dims, scopes, fnCtx); walk(it.init, scopes, fnCtx); walk(it.ctorArgs, scopes, fnCtx); scopes[scopes.length - 1]?.add(it.name); } return;
        case 'for': { const s = new Set(); const sc = [...scopes, s]; walk(node.init, sc, fnCtx); declareIn(node.init, s); walk(node.test, sc, fnCtx); walk(node.update, sc, fnCtx); walk(node.body, sc, fnCtx); return; }
        case 'rangefor': { walk(node.iter, scopes, fnCtx); const s = new Set([node.name]); walk(node.body, [...scopes, s], fnCtx); return; }
        case 'if': case 'while': {
          const s = new Set();
          if (node.test?.k === 'condDecl') { walk(node.test.init, scopes, fnCtx); s.add(node.test.name); } else walk(node.test, scopes, fnCtx);
          if (node.test?.k === 'assign' && node.test.op === '=' && node.k === 'if') this.warn(`line ${node.line}: "=" inside if(…) assigns a value; did you mean "=="?`, node.line);
          const sc = [...scopes, s];
          walk(node.cons, sc, fnCtx); walk(node.alt, sc, fnCtx); walk(node.body, sc, fnCtx);
          return;
        }
        case 'lambda': { const s = new Set(node.params.map((q) => q.name)); walk(node.body, [...scopes, s], fnCtx); return; }
        case 'member': walk(node.obj, scopes, fnCtx); return;
        case 'call': {
          if (node.callee.k === 'id') {
            const name = node.callee.name;
            const list = prog.functions.get(name);
            if (!resolves(name, scopes)) throw new CodeError(`"${name}" was not declared in this scope`, node.line, node.callee.col || 1, 'Compile error');
            if (list && !scopes.some((s) => s.has(name)) && !(fnCtx?.members?.has(name))) {
              const n = node.args.length;
              const ok = list.some((f) => f.params.some((q) => q.variadic) || (n <= f.params.length && n >= f.params.filter((q) => !q.def).length));
              if (!ok) {
                const f = list[0];
                throw new CodeError(`${n > f.params.length ? 'too many' : 'too few'} arguments to function "${f.ret.k === 'void' ? 'void' : ''} ${name}(${f.params.map((q) => q.name).join(', ')})"`.replace('  ', ' '), node.line, node.col || 1, 'Compile error');
              }
            }
          } else walk(node.callee, scopes, fnCtx);
          walk(node.args, scopes, fnCtx);
          return;
        }
        case 'switch': walk(node.disc, scopes, fnCtx); for (const c of node.cases) { if (c.test?.k !== 'range') walk(c.test, scopes, fnCtx); const s = new Set(); for (const st of c.body) { walk(st, [...scopes, s], fnCtx); declareIn(st, s); } } return;
        case 'fndef': return;
        default:
          for (const key of Object.keys(node)) if (key !== 'k' && key !== 'type' && key !== 'line' && key !== 'col') walk(node[key], scopes, fnCtx);
      }
    };
    const declareIn = (st, set) => { if (st?.k === 'decl') for (const it of st.items) set.add(it.name); if (st?.k === 'enumdef') for (const v of st.e.values) set.add(v.name); };
    const checkFn = (fn, members = null) => {
      if (!fn.body) return;
      const s = new Set(fn.params.map((q) => q.name));
      for (const t of fn.tparams || []) s.add(t);
      const scopes = members ? [members, s] : [s];
      for (const i of fn.inits || []) walk(i.args, scopes, { members });
      walk(fn.body, scopes, { members });
    };
    for (const g of prog.globals) if (g.k === 'decl') for (const it of g.items) { walk(it.init, [], null); walk(it.ctorArgs, [], null); }
    for (const [, list] of prog.functions) list.forEach((fn) => checkFn(fn));
    for (const [name, c] of prog.classes) {
      const members = memberNames(name);
      for (const t of c.tparams || []) members.add(t);
      for (const [, list] of c.methods) list.forEach((fn) => checkFn(fn, members));
      c.ctors.forEach((fn) => checkFn(fn, members));
      if (c.dtor) checkFn(c.dtor, members);
    }
    // Library objects declared with a class the simulator does not provide.
    for (const g of prog.globals) if (g.k === 'decl') for (const it of g.items) {
      if (it.type.k.startsWith('L:') && !this.host.classes?.[it.type.k.slice(2)]) {
        throw new CodeError(`"${it.type.k.slice(2)}" does not name a type (this library is not available in the simulator)`, it.line, 1, 'Compile error');
      }
    }
  }

  // ---------------------------------------------------------------- run
  *run() {
    // Class statics, then globals in source order.
    for (const [name, def] of this.program.classes) {
      const ci = this.cls(name);
      for (const s of def.statics) {
        const slot = yield* this.makeSlot(s, this.globals, true);
        ci.statics.set(s.name, slot);
      }
      for (const e of def.enums) yield* this.defineEnum(e, ci);
    }
    for (const g of this.program.globals) yield* this.exec(g, this.globals);
    if (this.useMain) {
      yield* this.callFn(this.pick(this.program.functions.get('main'), []), [], null);
      this.host.print?.('\r\n[program exited]\r\n');
      for (;;) yield { tick: 1000 };
    }
    yield* this.callFn(this.pick(this.program.functions.get('setup'), []), [], null);
    for (;;) {
      yield* this.callFn(this.pick(this.program.functions.get('loop'), []), [], null);
      yield { tick: 1 };   // loop() boundary: let time advance a little even for empty loops
    }
  }

  *step() {
    if (++this.steps % TICK === 0) {
      yield { tick: TICK };
      if (this.interrupts.size) yield* this.pollInterrupts();
    }
  }

  *pollInterrupts() {
    if (this.inIsr) return;
    for (const [pin, irq] of this.interrupts) {
      const level = this.host.digitalRead(pin, this.line) ? 1 : 0;
      const prev = irq.last;
      irq.last = level;
      const fire = (irq.mode === 1 && level !== prev) || (irq.mode === 3 && level && !prev) || (irq.mode === 2 && !level && prev) || (irq.mode === 0 && !level) || (irq.mode === 4 && level);
      if (fire) {
        this.inIsr = true;
        try { yield* this.invoke(irq.fn, [], irq.line); } finally { this.inIsr = false; }
      }
    }
  }

  *defineEnum(e, ci = null) {
    let v = 0;
    for (const item of e.values) {
      if (item.expr) v = Number((yield* this.eval(item.expr, this.globals)).v);
      const slot = new Slot(this.T_INT, v);
      slot.isConst = true;
      if (!e.scoped) this.globals.vars.set(item.name, slot);
      if (e.name) this.globals.vars.set(`${e.name}::${item.name}`, slot);
      if (ci) { ci.statics.set(item.name, slot); this.globals.vars.set(`${ci.name}::${item.name}`, slot); }
      v++;
    }
  }

  // ---------------------------------------------------------------- types at run time
  resolveType(t, env) {
    if (!t) return this.T_INT;
    if (t.k.startsWith('T:')) {
      const b = env?.tbind?.get(t.k.slice(2));
      if (b) return ty(b.k, (b.ptr || 0) + (t.ptr || 0));
      return ty('auto', t.ptr || 0);
    }
    return ty(t.k, t.ptr || 0);
  }

  defaultValue(t) {
    if (t.ptr) return null;
    if (t.k === 'str') return '';
    if (isFloatKind(t.k) || isIntKind(t.k)) return 0;
    if (t.k === 'vec') return [];
    return 0;
  }

  /** Coerce a typed value to a declared type (assignment / parameter passing / return). */
  coerce(tv, t, node) {
    if (!tv) return this.defaultValue(t);
    const v = tv.v;
    if (t.k === 'auto' || t.k.startsWith('T:')) return v;
    if (t.ptr) {
      if (tv.v instanceof ArrayVal) return new Ptr(tv.v, 0);
      if (typeof v === 'string' && isStrT(t)) return v;
      return v;
    }
    if (t.k === 'str') {
      if (typeof v === 'string') return v;
      if (v instanceof ArrayVal) return this.arrayToString(v);
      if (v instanceof Ptr) return this.toJsString(tv);
      if (tv.t.k === 'char' && !tv.t.ptr) return String.fromCharCode(v & 0xff);
      if (typeof v === 'number') return isFloatKind(tv.t.k) ? Number(v).toFixed(2) : String(Math.trunc(v));
      return String(v);
    }
    if (isIntKind(t.k) || isFloatKind(t.k)) {
      if (typeof v === 'string') {
        if (tv.t.k === 'str') throw this.error(`cannot convert a String to ${t.k === 'char' ? 'char' : 'a number'} (use .toInt() or .toFloat())`, node);
        return 0;
      }
      if (v instanceof Obj && this.cls(v.cls.name)?.findMethods('operator bool')) return 1;
      if (v === null || v === undefined) return 0;
      if (typeof v !== 'number') return v ? 1 : 0;
      return convert(v, t.k);
    }
    if (t.k.startsWith('S:') && v instanceof Obj) return v;
    return v;
  }

  /** Make the storage for a declarator. */
  *makeSlot(it, env, isStatic = false) {
    const t = this.resolveType(it.type, env);
    const elem = t;
    if (it.dims?.length) {
      const sizes = [];
      for (const d of it.dims) sizes.push(d ? Number((yield* this.eval(d, env)).v) : null);
      let init = null;
      if (it.init) {
        if (it.init.k === 'str') init = [...it.init.v].map((c) => c.charCodeAt(0)).concat(0);
        else if (it.init.k === 'list') init = yield* this.evalList(it.init, env);
        else throw this.error('Arrays must be initialized with { … } or a "string"', it);
      }
      if (sizes[0] == null) sizes[0] = init ? init.length : 0;
      const build = (level, vals) => {
        const n = sizes[level] ?? (vals ? vals.length : 0);
        if (vals && vals.length > n && !(level === sizes.length - 1 && elem.k === 'char' && vals.length === n + 1)) throw this.error(`too many initializers for array "${it.name}" (size ${n})`, it);
        const data = new Array(n);
        for (let i = 0; i < n; i++) {
          if (level < sizes.length - 1) data[i] = build(level + 1, Array.isArray(vals?.[i]) ? vals[i] : null);
          else data[i] = vals && i < vals.length ? this.coerceRaw(vals[i], elem, it) : this.zeroFor(elem);
        }
        return new ArrayVal(level < sizes.length - 1 ? ty('arr') : elem, data);
      };
      const arr = build(0, init);
      arr.dims = sizes;
      const s = new Slot(ty('arr'), arr);
      s.elemType = elem;
      s.isConst = it.type.isConst;
      return s;
    }
    if (t.k.startsWith('S:') && !t.ptr) {
      const clsName = t.k.slice(2);
      let obj;
      if (it.init && it.init.k !== 'list' && !(it.init.k === 'call' && it.init.callee.k === 'id' && it.init.callee.name === clsName)) {
        const v = yield* this.eval(it.init, env);
        if (!(v.v instanceof Obj)) throw this.error(`cannot initialize a ${clsName} from this value`, it);
        obj = this.cloneObj(v.v);
      } else {
        const args = [];
        const src = it.ctorArgs || (it.init?.k === 'list' ? it.init.items : it.init?.k === 'call' ? it.init.args : []);
        for (const a of src) args.push(yield* this.eval(a, env));
        obj = yield* this.construct(clsName, args, it, { aggregate: it.init?.k === 'list' || it.brace });
      }
      return new Slot(t, obj);
    }
    if (t.k.startsWith('L:') && !t.ptr) {
      const cls = t.k.slice(2);
      // `DateTime now = rtc.now();` — the value comes from a call, not a constructor.
      if (it.init && !(it.init.k === 'call' && it.init.callee.k === 'id' && it.init.callee.name === cls)) {
        const v = yield* this.eval(it.init, env);
        return new Slot(t, v.v);
      }
      const args = [];
      const ctor = it.ctorArgs || (it.init?.k === 'call' && it.init.callee.k === 'id' && it.init.callee.name === cls ? it.init.args : []);
      for (const a of ctor) args.push(yield* this.eval(a, env));
      const make = this.host.classes?.[cls];
      if (!make) throw this.error(`${cls} is not available in the simulator yet`, it);
      return new Slot(t, make(...args.map((a) => this.libRaw(a))));
    }
    if (t.k === 'vec') {
      let data = [];
      if (it.init?.k === 'list') data = (yield* this.evalList(it.init, env)).map((x) => (Array.isArray(x) ? x.map((y) => y.v) : x.v));
      else if (it.ctorArgs?.length) { const n = Number((yield* this.eval(it.ctorArgs[0], env)).v); const fill = it.ctorArgs[1] ? (yield* this.eval(it.ctorArgs[1], env)).v : 0; data = new Array(n).fill(fill); }
      return new Slot(t, data);
    }
    let v;
    if (it.init) {
      const tv = it.init.k === 'list' && it.init.items.length <= 1 && !t.k.startsWith('S:')
        ? (it.init.items.length ? yield* this.eval(it.init.items[0], env) : { t, v: this.defaultValue(t) })
        : yield* this.eval(it.init, env);
      const tt = t.k === 'auto' ? (tv.t.k === 'char' && tv.t.ptr ? ty('str') : tv.t) : t;
      if (t.k === 'auto' && tv.v instanceof ArrayVal) return new Slot(ty('arr'), tv.v);
      if (it.init.k === 'list' && it.init.items.length === 1 && isNumT(t) && isFloatKind(tv.t.k) && isIntKind(t.k)) throw this.error(`narrowing conversion from float to ${t.k} inside { }`, it);
      v = this.coerce(tv, tt, it);
      const s = new Slot(tt, v);
      s.isConst = it.type.isConst;
      return s;
    }
    if (it.ctorArgs?.length && !t.k.startsWith('S:')) {
      const tv = yield* this.eval(it.ctorArgs[0], env);
      return new Slot(t, this.coerce(tv, t, it));
    }
    v = t.ptr ? null : this.defaultValue(t);
    if (isStatic === false && !t.ptr && !this.globalInit) { /* locals start at 0 (no garbage) */ }
    const s = new Slot(t, v);
    s.isConst = it.type.isConst;
    return s;
  }

  zeroFor(t) {
    if (t.k === 'str') return '';
    if (t.k.startsWith('S:') && !t.ptr) return this.constructSync(t.k.slice(2));
    // `Servo joint[4];` — each element of an array of library objects is default-constructed.
    if (t.k.startsWith('L:') && !t.ptr && this.host.classes?.[t.k.slice(2)]) return this.host.classes[t.k.slice(2)]();
    return t.ptr ? null : 0;
  }
  coerceRaw(x, t, node) {
    if (x && typeof x === 'object' && 't' in x) return this.coerce(x, t, node);
    if (Array.isArray(x)) {
      if (t.k.startsWith('S:')) { const o = this.constructSync(t.k.slice(2)); this.aggregate(o, x, node); return o; }
      return x;
    }
    return typeof x === 'number' ? convert(x, t.k) : x;
  }

  *evalList(list, env) {
    const out = [];
    for (const item of list.items) out.push(item.k === 'list' ? yield* this.evalList(item, env) : yield* this.eval(item, env));
    return out;
  }

  // ---------------------------------------------------------------- objects
  constructSync(name) {
    // Default construction without running constructor bodies that could yield (array elements).
    const ci = this.cls(name);
    if (!ci) throw this.error(`Unknown type ${name}`);
    const obj = new Obj(ci);
    const chain = [];
    for (let c = ci; c; c = c.base) chain.unshift(c);
    for (const c of chain) for (const f of c.def.fields) {
      const t = this.resolveType(f.type, null);
      if (f.dims?.length) {
        const n = f.dims[0]?.k === 'num' ? f.dims[0].v : 0;
        const s = new Slot(ty('arr'), new ArrayVal(t, Array.from({ length: n }, () => this.zeroFor(t))));
        s.elemType = t;
        obj.f.set(f.name, s);
      } else obj.f.set(f.name, new Slot(t, t.k.startsWith('S:') && !t.ptr ? this.constructSync(t.k.slice(2)) : f.init?.k === 'num' ? convert(f.init.v, t.k) : this.zeroFor(t)));
    }
    return obj;
  }

  *construct(name, args, node, { aggregate = false } = {}) {
    const ci = this.cls(name);
    if (!ci) throw this.error(`Unknown type ${name}`, node);
    const obj = new Obj(ci);
    yield* this.initObject(obj, ci, args, node, aggregate);
    return obj;
  }

  *initObject(obj, ci, args, node, aggregate) {
    // Fields with default initializers, base first.
    const chain = [];
    for (let c = ci; c; c = c.base) chain.unshift(c);
    const env = new Env(this.globals, obj);
    for (const c of chain) {
      for (const f of c.def.fields) {
        if (obj.f.has(f.name)) continue;
        obj.f.set(f.name, yield* this.makeSlot({ ...f, name: f.name, ctorArgs: null }, env));
      }
    }
    const ctors = ci.def.ctors.filter((c) => !c.proto || c.body);
    if (!ctors.length) {
      if (aggregate || (args.length && ci.def.fields.length)) { this.aggregate(obj, args, node); return; }
      if (args.length) throw this.error(`no constructor of ${ci.name} takes ${args.length} argument(s)`, node);
      return;
    }
    const ctor = this.pick(ctors, args, node, `${ci.name} constructor`);
    yield* this.runCtor(obj, ci, ctor, args, node);
  }

  *runCtor(obj, ci, ctor, args, node) {
    const env = new Env(this.globals, obj);
    this.bindParams(ctor, args, env, node);
    let baseDone = false;
    for (const init of ctor.inits || []) {
      const vals = [];
      for (const a of init.args) vals.push(yield* this.eval(a, env));
      if (ci.base && init.name === ci.base.name) {
        const bctors = ci.base.def.ctors;
        if (bctors.length) yield* this.runCtor(obj, ci.base, this.pick(bctors, vals, node, `${ci.base.name} constructor`), vals, node);
        baseDone = true;
        continue;
      }
      const slot = obj.f.get(init.name);
      if (!slot) throw this.error(`${ci.name} has no member "${init.name}"`, node);
      if (slot.t.k.startsWith('S:') && !slot.t.ptr) slot.v = yield* this.construct(slot.t.k.slice(2), vals, node);
      else if (slot.t.k.startsWith('L:')) slot.v = this.host.classes[slot.t.k.slice(2)](...vals.map((a) => this.libRaw(a)));
      else slot.v = this.coerce(vals[0], slot.t, node);
    }
    if (!baseDone && ci.base && ci.base.def.ctors.some((c) => c.params.length === 0 && c.body)) {
      yield* this.runCtor(obj, ci.base, ci.base.def.ctors.find((c) => c.params.length === 0), [], node);
    }
    if (ctor.body) {
      const r = yield* this.exec(ctor.body, env);
      void r;
    }
  }

  aggregate(obj, vals, node) {
    const fields = [];
    for (let c = obj.cls; c; c = c.base) fields.unshift(...c.def.fields);
    if (vals.length > fields.length) throw this.error(`too many initializers for ${obj.cls.name}`, node);
    vals.forEach((tv, i) => {
      const slot = obj.f.get(fields[i].name);
      if (Array.isArray(tv)) {
        if (slot.v instanceof ArrayVal) tv.forEach((x, j) => { slot.v.data[j] = this.coerceRaw(x, slot.v.elem, node); });
        else if (slot.v instanceof Obj) this.aggregate(slot.v, tv, node);
      } else slot.v = this.coerce(tv, slot.t, node);
    });
  }

  cloneObj(o) {
    const c = new Obj(o.cls);
    for (const [k, s] of o.f) {
      let v = s.v;
      if (v instanceof Obj) v = this.cloneObj(v);
      else if (v instanceof ArrayVal) v = this.cloneArr(v);
      const ns = new Slot(s.t, v);
      ns.elemType = s.elemType;
      c.f.set(k, ns);
    }
    return c;
  }
  cloneArr(a) { const n = new ArrayVal(a.elem, a.data.map((x) => (x instanceof ArrayVal ? this.cloneArr(x) : x instanceof Obj ? this.cloneObj(x) : x))); n.dims = a.dims; return n; }

  // ---------------------------------------------------------------- statements
  *exec(s, env) {
    this.line = s.line;
    if (s.k !== 'block') {
      const f = this.frames[this.frames.length - 1];
      if (f) { f.line = s.line; f.env = env; }
      if (this.dbg?.enabled) yield* this.dbg.hook(this, s.line, env, s);
    }
    yield* this.step();
    switch (s.k) {
      case 'block': {
        const inner = new Env(env);
        for (const st of s.body) {
          const r = yield* this.exec(st, inner);
          if (r) return r;
        }
        return null;
      }
      case 'expr': yield* this.eval(s.e, env); return null;
      case 'decl': {
        for (const it of s.items) {
          if (it.staticOf) {
            const ci = this.cls(it.staticOf);
            if (!ci) throw this.error(`"${it.staticOf}" has not been declared`, it);
            ci.statics.set(it.name, yield* this.makeSlot(it, env, true));
            continue;
          }
          if (env.vars.has(it.name) && env !== this.globals) throw this.error(`redeclaration of "${it.name}"`, it);
          if (it.type.isStatic && env !== this.globals) {
            // static local: initialized once, keeps its value between calls
            let slot = this.statics.get(it);
            if (!slot) { slot = yield* this.makeSlot(it, env, true); this.statics.set(it, slot); }
            env.vars.set(it.name, slot);
            continue;
          }
          if (it.type.ref && it.init) {
            env.vars.set(it.name, yield* this.lvalue(it.init, env));
            continue;
          }
          env.vars.set(it.name, yield* this.makeSlot(it, env));
        }
        return null;
      }
      case 'classdef': {
        if (s.decl) yield* this.exec(s.decl, env);
        return null;
      }
      case 'enumdef': yield* this.defineEnum(s.e); return null;
      case 'enum': yield* this.defineEnum(s); return null;
      case 'fndef': return null;
      case 'if': {
        const inner = s.test.k === 'condDecl' ? new Env(env) : env;
        if (this.truthy(yield* this.cond(s.test, inner))) return yield* this.exec(s.cons, inner);
        if (s.alt) return yield* this.exec(s.alt, inner);
        return null;
      }
      case 'while': {
        for (;;) {
          const inner = s.test.k === 'condDecl' ? new Env(env) : env;
          if (!this.truthy(yield* this.cond(s.test, inner))) break;
          const r = yield* this.exec(s.body, inner);
          if (r === BREAK) break;
          if (r && r !== CONTINUE) return r;
          yield* this.step();
        }
        return null;
      }
      case 'dowhile': {
        do {
          const r = yield* this.exec(s.body, env);
          if (r === BREAK) break;
          if (r && r !== CONTINUE) return r;
          yield* this.step();
        } while (this.truthy(yield* this.eval(s.test, env)));
        return null;
      }
      case 'for': {
        const inner = new Env(env);
        if (s.init) yield* this.exec(s.init, inner);
        while (!s.test || this.truthy(yield* this.eval(s.test, inner))) {
          const r = yield* this.exec(s.body, inner);
          if (r === BREAK) break;
          if (r && r !== CONTINUE) return r;
          if (s.update) yield* this.eval(s.update, inner);
          yield* this.step();
        }
        return null;
      }
      case 'rangefor': {
        const it = yield* this.eval(s.iter, env);
        const items = this.iterable(it, s);
        for (const item of items) {
          const inner = new Env(env);
          const t = this.resolveType(s.type, env);
          if (s.type.ref && item.slot) inner.vars.set(s.name, item.slot);
          else {
            const tt = t.k === 'auto' ? item.tv.t : t;
            inner.vars.set(s.name, new Slot(tt, item.tv.v instanceof Obj && !s.type.ref ? this.cloneObj(item.tv.v) : this.coerce(item.tv, tt, s)));
          }
          const r = yield* this.exec(s.body, inner);
          if (r === BREAK) break;
          if (r && r !== CONTINUE) return r;
          yield* this.step();
        }
        return null;
      }
      case 'switch': {
        const v = (yield* this.eval(s.disc, env)).v;
        let matched = -1;
        for (let i = 0; i < s.cases.length && matched < 0; i++) {
          const c = s.cases[i];
          if (!c.test) continue;
          if (c.test.k === 'range') {
            const lo = (yield* this.eval(c.test.lo, env)).v, hi = (yield* this.eval(c.test.hi, env)).v;
            if (v >= lo && v <= hi) matched = i;
          } else if ((yield* this.eval(c.test, env)).v === v) matched = i;
        }
        if (matched < 0) matched = s.cases.findIndex((c) => !c.test);
        if (matched < 0) return null;
        const inner = new Env(env);
        for (let i = matched; i < s.cases.length; i++) {
          for (const st of s.cases[i].body) {
            const r = yield* this.exec(st, inner);
            if (r === BREAK) return null;
            if (r) return r;
          }
        }
        return null;
      }
      case 'break': return BREAK;
      case 'continue': return CONTINUE;
      case 'return': {
        if (!s.arg) return { t: RET, v: undefined };
        if (s.arg.k === 'list') return { t: RET, v: { t: ty('list'), v: yield* this.evalList(s.arg, env) } };
        return { t: RET, v: yield* this.eval(s.arg, env) };
      }
      case 'empty': return null;
      default: throw this.error(`Unsupported statement "${s.k}"`, s);
    }
  }

  *cond(test, env) {
    if (test.k === 'condDecl') {
      const slot = yield* this.makeSlot({ name: test.name, type: test.type, dims: [], init: test.init, line: test.line }, env);
      env.vars.set(test.name, slot);
      return { t: slot.t, v: slot.v };
    }
    return yield* this.eval(test, env);
  }

  iterable(tv, node) {
    const v = tv.v;
    if (v instanceof ArrayVal) return v.data.map((x, i) => ({ tv: { t: x instanceof ArrayVal ? ty('arr') : v.elem, v: x }, slot: new ElemSlot(v, i) }));
    if (typeof v === 'string') return [...v].map((c) => ({ tv: { t: ty('char'), v: c.charCodeAt(0) } }));
    if (Array.isArray(v)) {
      if (tv.t.k === 'vec') return v.map((x, i) => ({ tv: this.wrapVecItem(x), slot: { t: this.wrapVecItem(x).t, get v() { return v[i]; }, set v(nv) { v[i] = nv; } } }));
      return v.map((x) => ({ tv: x }));
    }
    throw this.error('This value cannot be used in a range-based for loop', node);
  }

  wrapVecItem(x) {
    if (x && typeof x === 'object' && 't' in x) return x;
    if (typeof x === 'string') return { t: ty('str'), v: x };
    if (x instanceof Obj) return { t: ty(`S:${x.cls.name}`), v: x };
    return { t: Number.isInteger(x) ? this.T_INT : ty('f'), v: x };
  }

  // ---------------------------------------------------------------- functions
  /** Choose the best overload for the argument values. */
  pick(list, args, node, what = 'function') {
    if (!list || !list.length) throw this.error(`no ${what} to call`, node);
    if (list.length === 1) return list[0];
    let best = null, bestScore = -Infinity;
    for (const f of list) {
      if (f.proto && !f.body && list.some((g) => g !== f && g.body && g.params.length === f.params.length)) continue;
      const req = f.params.filter((q) => !q.def && !q.variadic).length;
      if (args.length < req || (args.length > f.params.length && !f.params.some((q) => q.variadic))) continue;
      let score = 0;
      args.forEach((a, i) => {
        const pt = f.params[i]?.type;
        if (!pt || !a) return;
        score += this.match(a.t, pt);
      });
      if (score > bestScore) { bestScore = score; best = f; }
    }
    if (!best) throw this.error(`no matching ${what} for ${args.length} argument(s)`, node);
    return best;
  }

  match(at, pt) {
    if (!at || !pt) return 0;
    if (pt.k.startsWith('T:') || pt.k === 'auto') return 1;
    if (at.k === pt.k && (at.ptr || 0) === (pt.ptr || 0)) return 4;
    if (isStrT(at) && isStrT(pt)) return 3;
    if (at.k === 'arr' && pt.ptr) return 3;
    if (isNumT(at) && isNumT(pt) && !pt.ptr) {
      if (isFloatKind(at.k) === isFloatKind(pt.k)) return 3;
      return 2;
    }
    if (at.k.startsWith('S:') && pt.k.startsWith('S:')) return this.cls(at.k.slice(2))?.isA(pt.k.slice(2)) ? 3 : -100;
    if (at.k === 'null' && pt.ptr) return 3;
    return -10;
  }

  bindParams(fn, args, env, node) {
    fn.params.forEach((q, i) => {
      if (q.variadic) return;
      const a = args[i];
      const t = this.resolveType(q.type, env);
      if (a && a.slot && (q.type.ref || q.isArray)) { env.vars.set(q.name, a.slot); return; }
      if (a === undefined) { env.vars.set(q.name, new Slot(t, this.defaultValue(t))); return; }
      if (q.isArray || (t.ptr && a.v instanceof ArrayVal)) { env.vars.set(q.name, new Slot(ty('arr'), a.v instanceof ArrayVal ? a.v : a.v)); if (!(a.v instanceof ArrayVal)) env.vars.get(q.name).t = t; return; }
      if (t.k.startsWith('S:') && !t.ptr && a.v instanceof Obj) { env.vars.set(q.name, new Slot(t, q.type.ref ? a.v : this.cloneObj(a.v))); return; }
      const tt = t.k === 'auto' || t.k.startsWith('T:') ? a.t : t;
      env.vars.set(q.name, new Slot(tt, this.coerce(a, tt, node)));
    });
  }

  /** Call a user function / method. `self` = object for methods. Returns a typed value or undefined. */
  *callFn(fn, args, self, node = null, tbindOverride = null) {
    if (++this.depth > 120) throw this.error('Too much recursion (stack overflow): the board would crash and reset here', fn);
    let tbind = null;
    if (fn.tparams?.length) {
      tbind = new Map(tbindOverride || []);
      fn.params.forEach((q, i) => { if (q.type?.k?.startsWith('T:') && args[i] && !tbind.has(q.type.k.slice(2))) tbind.set(q.type.k.slice(2), args[i].t); });
    }
    const env = new Env(self ? new Env(this.globals, self) : this.globals, null, tbind);
    this.bindParams(fn, args, env, node);
    if (!fn.body) throw this.error(`"${fn.name}" is declared but never defined`, node || fn);
    const savedLine = this.line;
    const frame = { name: self ? `${self.cls?.name || ''}::${fn.name}` : fn.name, line: fn.line, env, isr: this.inIsr };
    this.frames.push(frame);
    let r;
    try { r = yield* this.exec(fn.body, env); } catch (e) { if (e && typeof e === 'object' && !e.frames) e.frames = this.frameSnapshot(); throw e; } finally { this.frames.pop(); }
    this.depth--;
    this.line = savedLine;
    const ret = this.resolveType(fn.ret, env);
    if (ret.k === 'void') return undefined;
    if (!r || r.t !== RET || r.v === undefined) {
      if (fn.name !== 'main') this.warn(`"${fn.name}" can reach its end without "return" (the value is undefined on a real board)`, fn.line);
      return { t: ret, v: this.defaultValue(ret) };
    }
    if (ret.k === 'auto') return r.v;
    if (fn.ret.ref && r.v.slot) return r.v;
    if (ret.k.startsWith('S:') && !ret.ptr) {
      if (r.v.t.k === 'list') { const o = yield* this.construct(ret.k.slice(2), r.v.v, node, { aggregate: true }); return { t: ret, v: o }; }
      return { t: ret, v: r.v.v instanceof Obj ? this.cloneObj(r.v.v) : r.v.v };
    }
    if (ret.k === 'vec' && r.v.t.k === 'list') return { t: ret, v: r.v.v.map((x) => x.v) };
    return { t: ret, v: this.coerce(r.v, ret, fn) };
  }

  /** Call anything callable (function name list, closure, method ref). */
  *invoke(callee, args, line) {
    if (callee instanceof Closure) {
      const env = new Env(callee.env);
      this.bindParams(callee.fn, args, env, { line });
      if (++this.depth > 120) throw this.error('Too much recursion (stack overflow)', { line });
      this.frames.push({ name: '(lambda)', line, env, isr: this.inIsr });
      let r;
      try { r = yield* this.exec(callee.fn.body, env); } catch (e) { if (e && typeof e === 'object' && !e.frames) e.frames = this.frameSnapshot(); throw e; } finally { this.frames.pop(); }
      this.depth--;
      if (r && r.t === RET && r.v) return callee.fn.ret ? { t: this.resolveType(callee.fn.ret, env), v: this.coerce(r.v, this.resolveType(callee.fn.ret, env), { line }) } : r.v;
      return undefined;
    }
    if (callee instanceof FnRef) return yield* this.callFn(this.pick(callee.list, args, { line }), args, callee.self, { line });
    if (callee?.list) return yield* this.callFn(this.pick(callee.list, args, { line }), args, null, { line });
    throw this.error('This value is not callable', { line });
  }

  // ---------------------------------------------------------------- lvalues
  *lvalue(e, env) {
    switch (e.k) {
      case 'id': {
        const s = this.lookupVar(e.name, env);
        if (!s) {
          if (e.name in CONSTANTS || e.name in (this.host.constants || {})) throw this.error(`${e.name} is a built-in constant and cannot be changed`, e);
          throw this.error(`"${e.name}" was not declared in this scope`, e);
        }
        return s;
      }
      case 'index': {
        const base = yield* this.eval(e.obj, env);
        const iv = yield* this.eval(e.idx, env);
        const i = Number(iv.v);
        const v = base.v;
        const holder = base.slot?.node || (v && typeof v === 'object' && typeof v.__index === 'function' ? v : null);
        if (holder) {
          // A library container (JsonDocument …) indexed by key or position: a live slot that reads / writes the
          // element; a missing element reads as 0 and is created when written (nested ones too).
          const node = holder.__index(typeof iv.v === 'string' || isStrT(iv.t) ? this.toJsString(iv) : Number(iv.v));
          const self = this;
          return { get t() { return self.wrapLib(node.get() ?? 0).t; }, get v() { return self.wrapLib(node.get() ?? 0).v; }, set v(x) { node.set(x); }, setTyped(tv) { node.set(tv.t?.k === 'bool' && !tv.t.ptr ? !!tv.v : self.libRaw(tv)); }, node };
        }
        if (v instanceof ArrayVal) { this.bounds(v, i, e); return v.data[i] instanceof ArrayVal ? new Slot(ty('arr'), v.data[i]) : new ElemSlot(v, i); }
        if (v instanceof Ptr && v.target instanceof ArrayVal) { this.bounds(v.target, v.i + i, e); return new ElemSlot(v.target, v.i + i); }
        if (Array.isArray(v) && base.t.k === 'vec') { if (i < 0 || i >= v.length) throw this.error(`vector index ${i} out of range (size ${v.length})`, e); return { t: this.wrapVecItem(v[i]).t, get v() { return v[i]; }, set v(x) { v[i] = x; } }; }
        if (typeof v === 'string') {
          // String character: s[i] = 'x'
          const ref = yield* this.lvalue(e.obj, env);
          return { t: ty('char'), get v() { return ref.v.charCodeAt(i) || 0; }, set v(x) { const s = ref.v; ref.v = s.slice(0, i) + String.fromCharCode(x & 0xff) + s.slice(i + 1); } };
        }
        if (v instanceof Obj) {
          const m = v.cls.findMethods('operator[]');
          if (m) { const r = yield* this.callFn(this.pick(m.list, [{ t: this.T_INT, v: i }]), [{ t: this.T_INT, v: i }], v, e); if (r?.slot) return r.slot; }
        }
        throw this.error('This value cannot be indexed with [ ]', e);
      }
      case 'member': {
        const o = yield* this.eval(e.obj, env);
        const obj = this.objOf(o);
        if (obj instanceof Obj) {
          const f = obj.f.get(e.prop) || obj.cls.findStatic(e.prop);
          if (!f) throw this.error(`"${obj.cls.name}" has no member named "${e.prop}"`, e);
          return f;
        }
        if (obj && typeof obj === 'object') {
          return { t: ty('auto'), get v() { return obj[e.prop]; }, set v(x) { obj[e.prop] = x; } };
        }
        throw this.error(`request for member "${e.prop}" in something that is not an object`, e);
      }
      case 'deref': {
        const pv = yield* this.eval(e.arg, env);
        return this.derefSlot(pv, e);
      }
      case 'this': return new Slot(ty('ptr'), new Ptr(env.lookup('this') || this.selfOf(env)));
      default: throw this.error('lvalue required: this expression cannot be assigned to', e);
    }
  }

  derefSlot(pv, e) {
    const p = pv.v;
    if (p instanceof Ptr) {
      if (p.target instanceof ArrayVal) { this.bounds(p.target, p.i, e); return new ElemSlot(p.target, p.i); }
      if (p.target instanceof Slot || p.target instanceof ElemSlot) return p.target;
      if (p.target instanceof Obj) return new Slot(ty(`S:${p.target.cls.name}`), p.target);
    }
    if (p instanceof ArrayVal) return new ElemSlot(p, 0);
    if (p instanceof Obj) return new Slot(ty(`S:${p.cls.name}`), p);
    if (p === null || p === undefined || p === 0) throw this.error('null pointer dereference (the board would crash here)', e);
    throw this.error('cannot dereference this value', e);
  }

  bounds(arr, i, e) {
    if (i < 0 || i >= arr.data.length) throw this.error(`array index ${i} is out of bounds (size ${arr.data.length}) — on a real board this silently corrupts memory`, e);
  }

  lookupVar(name, env) {
    let s = env.lookup(name);
    if (s) return s;
    if (name.includes('::')) {
      const [head, ...rest] = name.split('::');
      const ci = this.cls(head);
      const tail = rest.join('::');
      if (ci) { s = ci.findStatic(tail); if (s) return s; }
      s = this.globals.vars.get(name) || (head === 'std' ? env.lookup(tail) : null);
      if (s) return s;
    }
    return null;
  }

  selfOf(env) { for (let e = env; e; e = e.parent) if (e.self) return e.self; return null; }
  objOf(tv) {
    const v = tv.v;
    if (v instanceof Ptr) return v.target instanceof Obj ? v.target : v.target?.v instanceof Obj ? v.target.v : v.target;
    if (v instanceof Slot) return v.v;
    return v;
  }

  // ---------------------------------------------------------------- expressions
  *eval(e, env) {
    switch (e.k) {
      case 'num': {
        if (e.float) return { t: ty('f'), v: e.v };
        let k;
        if (e.long >= 2) k = e.unsigned ? 'u64' : 'i64';
        else if (e.long === 1) k = e.unsigned ? 'u32' : (e.v > 2147483647 ? 'u32' : 'i32');
        else if (e.unsigned) k = this.intBits === 32 || e.v > 65535 ? 'u32' : 'u16';
        else if (this.intBits === 16 && e.v > 32767) k = e.v > 2147483647 ? 'u32' : 'i32';
        else if (e.v > 2147483647) k = e.v > 4294967295 ? 'i64' : 'u32';
        else k = this.T_INT.k;
        return { t: ty(k), v: e.v };
      }
      case 'char': return { t: ty('char'), v: e.v };
      case 'bool': return { t: ty('bool'), v: e.v };
      case 'str': return { t: ty('char', 1), v: e.v };
      case 'null': return { t: ty('null', 1), v: null };
      case 'this': { const self = this.selfOf(env); if (!self) throw this.error('"this" can only be used inside a member function', e); return { t: ty(`S:${self.cls.name}`, 1), v: new Ptr(self) }; }
      case 'id': return yield* this.evalId(e, env);
      case 'assign': return yield* this.assign(e, env);
      case 'ternary': {
        const c = this.truthy(yield* this.eval(e.test, env));
        const a = yield* this.eval(c ? e.cons : e.alt, env);
        return a;
      }
      case 'logical': {
        const l = this.truthy(yield* this.eval(e.l, env));
        if (e.op === '&&') return { t: ty('bool'), v: l ? (this.truthy(yield* this.eval(e.r, env)) ? 1 : 0) : 0 };
        return { t: ty('bool'), v: l ? 1 : (this.truthy(yield* this.eval(e.r, env)) ? 1 : 0) };
      }
      case 'binary': {
        const l = yield* this.eval(e.l, env);
        const r = yield* this.eval(e.r, env);
        return yield* this.binop(e, l, r, env);
      }
      case 'unary': {
        const v = yield* this.eval(e.arg, env);
        if (v.v instanceof Obj) {
          const m = v.v.cls.findMethods(`operator${e.op}`);
          if (m) return yield* this.callFn(this.pick(m.list, []), [], v.v, e);
        }
        if (e.op === '!') return { t: ty('bool'), v: this.truthy(v) ? 0 : 1 };
        const t = isFloatKind(v.t.k) ? v.t : this.promote(v.t);
        if (e.op === '-') return { t, v: convert(-v.v, t.k) };
        if (e.op === '~') return { t, v: convert(~v.v, t.k) };
        return { t, v: v.v };
      }
      case 'update': {
        const slot = yield* this.lvalue(e.arg, env);
        if (slot.isConst) throw this.error('cannot modify a const variable', e);
        const old = slot.v;
        let nv;
        if (old instanceof Ptr) nv = new Ptr(old.target, old.i + (e.op === '++' ? 1 : -1));
        else if (old instanceof Obj) {
          const m = old.cls.findMethods(`operator${e.op}`);
          if (!m) throw this.error(`no operator${e.op} for ${old.cls.name}`, e);
          yield* this.callFn(this.pick(m.list, []), [], old, e);
          return { t: slot.t, v: old };
        } else nv = convert(old + (e.op === '++' ? 1 : -1), slot.t.k);
        slot.v = nv;
        return { t: slot.t, v: e.prefix ? nv : old, slot: e.prefix ? slot : undefined };
      }
      case 'cast': {
        const v = yield* this.eval(e.arg, env);
        const t = this.resolveType(e.type, env);
        if (t.ptr) return { t, v: v.v instanceof ArrayVal ? new Ptr(v.v, 0) : v.v };
        if (t.k === 'str') return { t, v: this.coerce(v, t, e) };
        if (typeof v.v === 'string') {
          if (v.t.k === 'char' && v.t.ptr) return { t, v: 0x100 };   // pointer value
          throw this.error('cannot cast a String to a number (use .toInt())', e);
        }
        return { t, v: this.coerce(v, t, e) };
      }
      case 'comma': yield* this.eval(e.l, env); return yield* this.eval(e.r, env);
      case 'index': {
        const slot = yield* this.lvalue(e, env);
        return { t: slot.t?.k === 'arr' ? ty('arr') : slot.t, v: slot.v, slot };
      }
      case 'member': return yield* this.member(e, env);
      case 'addr': {
        if (e.arg.k === 'id' && !this.lookupVar(e.arg.name, env) && this.program.functions.has(e.arg.name)) return { t: ty('fn'), v: new FnRef(e.arg.name, this.program.functions.get(e.arg.name)) };
        // &Wire, &Serial: address of a built-in library object
        if (e.arg.k === 'id' && !this.lookupVar(e.arg.name, env) && this.host.objects?.[e.arg.name]) return { t: ty(`L:${e.arg.name}`), v: this.host.objects[e.arg.name] };
        const s = yield* this.lvalue(e.arg, env);
        if (s.v instanceof ArrayVal && e.arg.k === 'id') return { t: ty(s.v.elem.k, 1), v: new Ptr(s.v, 0) };
        if (s instanceof ElemSlot) return { t: ty(s.t.k, (s.t.ptr || 0) + 1), v: new Ptr(s.arr, s.i) };
        if (s.v instanceof Obj) return { t: ty(s.t.k, 1), v: new Ptr(s.v) };
        if (s.t?.k?.startsWith('L:')) return { t: s.t, v: s.v };   // &libraryObject (e.g. &Wire, &oneWire)
        return { t: ty(s.t.k, (s.t.ptr || 0) + 1), v: new Ptr(s) };
      }
      case 'deref': {
        const pv = yield* this.eval(e.arg, env);
        if (typeof pv.v === 'string') return { t: ty('char'), v: pv.v.charCodeAt(0) || 0 };
        const s = this.derefSlot(pv, e);
        return { t: s.t, v: s.v, slot: s };
      }
      case 'call': return yield* this.call(e, env);
      case 'sizeof': {
        if (e.type) return { t: this.T_UINT, v: this.sizeOfType(this.resolveType(e.type, env)) };
        const v = yield* this.eval(e.arg, env);
        return { t: this.T_UINT, v: this.sizeOfValue(v) };
      }
      case 'list': return { t: ty('list'), v: yield* this.evalList(e, env) };
      case 'lambda': return { t: ty('fn'), v: new Closure(e, env) };
      case 'new': {
        const t = this.resolveType(e.type, env);
        if (e.count) {
          const n = Number((yield* this.eval(e.count, env)).v);
          const arr = new ArrayVal(t, Array.from({ length: n }, () => this.zeroFor(t)));
          return { t: ty(t.k, 1), v: new Ptr(arr, 0) };
        }
        const args = [];
        for (const a of e.args) args.push(yield* this.eval(a, env));
        if (t.k.startsWith('S:')) return { t: ty(t.k, 1), v: new Ptr(yield* this.construct(t.k.slice(2), args, e)) };
        if (t.k.startsWith('L:')) return { t: ty(t.k, 1), v: this.host.classes[t.k.slice(2)](...args.map((a) => this.libRaw(a))) };
        return { t: ty(t.k, 1), v: new Ptr(new Slot(t, args[0] ? this.coerce(args[0], t, e) : 0)) };
      }
      case 'delete': yield* this.eval(e.arg, env); return { t: ty('void'), v: undefined };
      case 'condDecl': return yield* this.cond(e, env);
      default: throw this.error(`Unsupported expression "${e.k}"`, e);
    }
  }

  *evalId(e, env) {
    const s = this.lookupVar(e.name, env);
    if (s) {
      if (s.t.k === 'arr') return { t: ty('arr'), v: s.v, slot: s, elemType: s.elemType };
      return { t: s.t, v: s.v, slot: s };
    }
    const name = e.name.startsWith('std::') ? e.name.slice(5) : e.name;
    if (this.host.constants && name in this.host.constants) return { t: this.T_INT, v: this.host.constants[name] };
    if (name in CONSTANTS) return { t: FLOAT_CONSTS.has(name) ? ty('d') : UNSIGNED_CONSTS.has(name) ? ty('u32') : this.T_INT, v: CONSTANTS[name] };
    const obj = this.host.objects?.[name] || (/^Serial\d$/.test(name) ? this.host.objects?.Serial : null);
    if (obj) return { t: ty(`L:${name}`), v: obj };
    if (this.program.functions.has(name)) return { t: ty('fn'), v: new FnRef(name, this.program.functions.get(name)) };
    // Method name used as a value inside a class (e.g. passed as a callback)
    const self = this.selfOf(env);
    if (self) { const m = self.cls.findMethods(name); if (m) return { t: ty('fn'), v: new FnRef(name, m.list, self) }; }
    if (name.includes('::')) {
      const [head, tail] = [name.slice(0, name.lastIndexOf('::')), name.slice(name.lastIndexOf('::') + 2)];
      const ci = this.cls(head);
      const m = ci?.findMethods(tail);
      if (m) return { t: ty('fn'), v: new FnRef(tail, m.list, self, ci) };
    }
    throw this.error(`"${e.name}" was not declared in this scope`, e);
  }

  *member(e, env) {
    const o = yield* this.eval(e.obj, env);
    if (e.arrow && !(o.v instanceof Ptr) && !(o.v instanceof Obj) && (o.v === null || o.v === 0)) throw this.error('null pointer dereference with "->" (the board would crash here)', e);
    const obj = this.objOf(o);
    if (obj instanceof Obj) {
      const f = obj.f.get(e.prop) || obj.cls.findStatic(e.prop);
      if (f) return { t: f.t.k === 'arr' ? ty('arr') : f.t, v: f.v, slot: f };
      const m = obj.cls.findMethods(e.prop);
      if (m) return { t: ty('fn'), v: new FnRef(e.prop, m.list, obj) };
      throw this.error(`"${obj.cls.name}" has no member named "${e.prop}"`, e);
    }
    if (typeof o.v === 'string' && e.prop === 'length') throw this.error('length is a function: use .length()', e);
    if (o.t.k === 'pair' && Array.isArray(obj)) return e.prop === 'first' ? this.wrapVecItem(obj[0]) : this.wrapVecItem(obj[1]);
    if (obj && typeof obj === 'object' && e.prop in obj && typeof obj[e.prop] !== 'function') {
      if (obj.__floats && typeof obj[e.prop] === 'number') return { t: ty('f'), v: obj[e.prop] };
      return this.wrapLib(obj[e.prop], e.prop);
    }
    throw this.error(`unknown member "${e.prop}"`, e);
  }

  sizeOfType(t) {
    if (t.ptr) return this.intBits === 32 ? 4 : 2;
    if (t.k === 'str') return 6;
    if (t.k.startsWith('S:')) {
      let n = 0;
      for (let c = this.cls(t.k.slice(2)); c; c = c.base) for (const f of c.def.fields) {
        let size = this.sizeOfType(this.resolveType(f.type, null));
        for (const d of f.dims || []) size *= d?.k === 'num' ? d.v : 1;
        n += size;
      }
      return n || 1;
    }
    return SIZES[t.k] ?? (this.intBits === 32 ? 4 : 2);
  }
  sizeOfValue(v) {
    if (v.v instanceof ArrayVal) {
      const arr = v.v;
      const one = arr.data[0] instanceof ArrayVal ? this.sizeOfValue({ v: arr.data[0] }) : this.sizeOfType(arr.elem);
      return arr.data.length * one;
    }
    if (v.v instanceof Obj) return this.sizeOfType(ty(`S:${v.v.cls.name}`));
    if (typeof v.v === 'string' && v.t.k === 'char' && v.t.ptr) return v.v.length + 1;
    return this.sizeOfType(v.t);
  }

  // ---------------------------------------------------------------- arithmetic
  /** Integer promotion: everything narrower than int becomes int. */
  promote(t) {
    if (isFloatKind(t.k)) return t;
    const info = INT_KINDS[t.k];
    if (!info) return this.T_INT;
    const [bits, signed] = info;
    if (bits < this.intBits) return this.T_INT;
    if (bits === this.intBits) return signed ? this.T_INT : this.T_UINT;
    return t;
  }

  /** Usual arithmetic conversions. */
  common(a, b) {
    if (a.k === 'd' || b.k === 'd') return ty('d');
    if (isFloatKind(a.k) || isFloatKind(b.k)) return ty('f');
    const pa = this.promote(a), pb = this.promote(b);
    if (pa.k === pb.k) return pa;
    const [ba, sa, ra] = INT_KINDS[pa.k] || [this.intBits, true, 2];
    const [bb, sb, rb] = INT_KINDS[pb.k] || [this.intBits, true, 2];
    if (sa === sb) return ra >= rb ? pa : pb;
    const [u, s, ru, rs] = sa ? [pb, pa, rb, ra] : [pa, pb, ra, rb];
    if (ru >= rs) return u;
    // The signed type is wider: it wins if it can hold every value of the unsigned one.
    return (sa ? ba : bb) > (sa ? bb : ba) ? s : ty(s.k.replace('i', 'u'));
  }

  *binop(e, l, r, env) {
    const op = e.op;
    // Operator overloading on user classes.
    // std::cout / std::cerr on Linux boards: print the right-hand value as it is (no template conversion).
    if (op === '<<' && l.v instanceof Obj && l.v.cls.name === '__OStream') { yield* this.builtinCout(r); return l; }
    if (l.v instanceof Obj) {
      const m = l.v.cls.findMethods(`operator${op}`);
      if (m) return yield* this.callFn(this.pick(m.list, [r], e), [r], l.v, e);
      if (op === '==' || op === '!=') { const same = l.v === r.v; return { t: ty('bool'), v: (op === '==') === same ? 1 : 0 }; }
      throw this.error(`no operator${op} defined for ${l.v.cls.name}`, e);
    }
    const ls = typeof l.v === 'string' || l.v instanceof ArrayVal && l.v.elem.k === 'char';
    const rs = typeof r.v === 'string' || r.v instanceof ArrayVal && r.v.elem.k === 'char';
    if ((l.t.k === 'str' || r.t.k === 'str') && op === '+') return { t: ty('str'), v: this.toJsString(l) + this.toJsString(r) };
    if (ls || rs) {
      if (op === '+' && (isStrT(l.t) && l.t.k !== 'str') && isNumT(r.t)) {
        // pointer arithmetic on a C string: "hello" + 2 — the classic bug, exactly as a real board does it
        this.warn(`line ${e.line}: "text" + number moves a pointer instead of joining text; write String("text") + number`, e.line);
        return { t: l.t, v: this.toJsString(l).slice(Math.max(0, Number(r.v))) };
      }
      if (['==', '!=', '<', '>', '<=', '>='].includes(op)) {
        const a = this.toJsString(l), b = this.toJsString(r);
        if (l.t.k !== 'str' && r.t.k !== 'str' && op !== '==' && op !== '!=') return { t: ty('bool'), v: 0 };
        const c = a < b ? -1 : a > b ? 1 : 0;
        return { t: ty('bool'), v: { '==': c === 0, '!=': c !== 0, '<': c < 0, '>': c > 0, '<=': c <= 0, '>=': c >= 0 }[op] ? 1 : 0 };
      }
      if (op === '+' && (l.t.k === 'char' && l.t.ptr) && (r.t.k === 'char' && r.t.ptr)) throw this.error('cannot add two C strings with + (use String("a") + "b" or strcat)', e);
      throw this.error(`invalid operands to ${op} (string and number)`, e);
    }
    // Pointer arithmetic.
    if (l.v instanceof Ptr || r.v instanceof Ptr || l.t.ptr || r.t.ptr || l.v instanceof ArrayVal || r.v instanceof ArrayVal) {
      const lp = l.v instanceof ArrayVal ? new Ptr(l.v, 0) : l.v, rp = r.v instanceof ArrayVal ? new Ptr(r.v, 0) : r.v;
      if (op === '+' && lp instanceof Ptr && typeof rp === 'number') return { t: l.t.k === 'arr' ? ty(l.v.elem.k, 1) : l.t, v: new Ptr(lp.target, lp.i + rp) };
      if (op === '+' && rp instanceof Ptr && typeof lp === 'number') return { t: r.t, v: new Ptr(rp.target, rp.i + lp) };
      if (op === '-' && lp instanceof Ptr && typeof rp === 'number') return { t: l.t, v: new Ptr(lp.target, lp.i - rp) };
      if (op === '-' && lp instanceof Ptr && rp instanceof Ptr) return { t: ty('i32'), v: lp.i - rp.i };
      if (op === '==' || op === '!=') {
        const eq = (lp === rp) || (lp instanceof Ptr && rp instanceof Ptr && lp.target === rp.target && lp.i === rp.i) || ((lp === null || lp === 0) && (rp === null || rp === 0));
        return { t: ty('bool'), v: (op === '==') === eq ? 1 : 0 };
      }
      if (['<', '>', '<=', '>='].includes(op) && lp instanceof Ptr && rp instanceof Ptr) {
        const c = lp.i - rp.i;
        return { t: ty('bool'), v: { '<': c < 0, '>': c > 0, '<=': c <= 0, '>=': c >= 0 }[op] ? 1 : 0 };
      }
      if (lp instanceof FnRef || rp instanceof FnRef || lp instanceof Closure || rp instanceof Closure) return { t: ty('bool'), v: (op === '==') === (lp === rp) ? 1 : 0 };
      if (lp === null && rp === null) return { t: ty('bool'), v: op === '==' ? 1 : 0 };
    }
    const a = Number(l.v), b = Number(r.v);
    if (Number.isNaN(a) && !(typeof l.v === 'number')) throw this.error(`invalid operand for ${op}`, e);
    if (op === '<<' || op === '>>') {
      const t = this.promote(l.t);
      if (isFloatKind(t.k)) throw this.error(`invalid operands to ${op} (float)`, e);
      const bits = INT_KINDS[t.k]?.[0] || this.intBits;
      if (b >= bits) this.warn(`line ${e.line}: shift count ${b} >= width of type (${bits} bits)`, e.line);
      const v = op === '<<' ? (bits > 32 ? Number(BigInt(Math.trunc(a)) << BigInt(b)) : a * 2 ** b) : Math.floor(a / 2 ** b);
      return { t, v: convert(op === '>>' && INT_KINDS[t.k]?.[1] === false ? Math.floor((a < 0 ? convert(a, t.k) : a) / 2 ** b) : v, t.k) };
    }
    const t = this.common(l.t, r.t);
    const fl = isFloatKind(t.k);
    const ca = fl ? a : convert(a, t.k), cb = fl ? b : convert(b, t.k);
    switch (op) {
      case '+': return { t, v: convert(ca + cb, t.k) };
      case '-': return { t, v: convert(ca - cb, t.k) };
      case '*': {
        if (fl) return { t, v: convert(ca * cb, t.k) };
        if (INT_KINDS[t.k][0] <= 32) return { t, v: convert(Math.imul(ca, cb), t.k) };   // exact low 32 bits, then wrap
        const big = BigInt(Math.trunc(ca)) * BigInt(Math.trunc(cb));
        return { t, v: Number(t.k === 'u64' ? BigInt.asUintN(64, big) : BigInt.asIntN(64, big)) };
      }
      case '/': {
        if (fl) return { t, v: convert(ca / cb, t.k) };
        if (cb === 0) throw this.error('integer division by zero (the board would return garbage or crash)', e);
        return { t, v: convert(Math.trunc(ca / cb), t.k) };
      }
      case '%': {
        if (fl) throw this.error('invalid operands to % (use fmod() for floats)', e);
        if (cb === 0) throw this.error('modulo by zero', e);
        return { t, v: convert(ca % cb, t.k) };
      }
      case '==': return { t: ty('bool'), v: ca === cb ? 1 : 0 };
      case '!=': return { t: ty('bool'), v: ca !== cb ? 1 : 0 };
      case '<': return { t: ty('bool'), v: ca < cb ? 1 : 0 };
      case '<=': return { t: ty('bool'), v: ca <= cb ? 1 : 0 };
      case '>': return { t: ty('bool'), v: ca > cb ? 1 : 0 };
      case '>=': return { t: ty('bool'), v: ca >= cb ? 1 : 0 };
      case '&': case '|': case '^': {
        if (fl) throw this.error(`invalid operands to ${op} (float)`, e);
        const big = INT_KINDS[t.k][0] > 32;
        const v = big ? Number({ '&': BigInt(ca) & BigInt(cb), '|': BigInt(ca) | BigInt(cb), '^': BigInt(ca) ^ BigInt(cb) }[op])
          : { '&': ca & cb, '|': ca | cb, '^': ca ^ cb }[op];
        return { t, v: convert(v, t.k) };
      }
      default: throw this.error(`Unknown operator ${op}`, e);
    }
  }

  *assign(e, env) {
    const slot = yield* this.lvalue(e.target, env);
    if (slot.isConst) throw this.error(`assignment of read-only variable${e.target.name ? ` "${e.target.name}"` : ''}`, e);
    if (slot.t?.k === 'arr' && e.op === '=') throw this.error('arrays cannot be assigned with = (copy element by element or use memcpy)', e);
    let v;
    if (e.value.k === 'list') {
      const items = yield* this.evalList(e.value, env);
      if (slot.v instanceof Obj) { this.aggregate(slot.v, items, e); return { t: slot.t, v: slot.v }; }
      if (slot.t.k === 'vec') { slot.v = items.map((x) => x.v); return { t: slot.t, v: slot.v }; }
      v = items[0] || { t: slot.t, v: 0 };
    } else v = yield* this.eval(e.value, env);
    if (e.op !== '=') {
      const cur = { t: slot.t, v: slot.v };
      if (slot.v instanceof Obj) {
        const m = slot.v.cls.findMethods(`operator${e.op}`) || slot.v.cls.findMethods(`operator${e.op.slice(0, -1)}`);
        if (!m) throw this.error(`no operator${e.op} for ${slot.v.cls.name}`, e);
        const r = yield* this.callFn(this.pick(m.list, [v], e), [v], slot.v, e);
        if (m.list[0].name === `operator${e.op.slice(0, -1)}` && r?.v instanceof Obj) slot.v = r.v;
        return { t: slot.t, v: slot.v };
      }
      if (slot.t.k === 'str' && e.op === '+=') { slot.v = this.toJsString(cur) + this.toJsString(v); return { t: slot.t, v: slot.v }; }
      v = yield* this.binop({ ...e, op: e.op.slice(0, -1) }, cur, v, env);
    }
    if (slot.v instanceof Obj && v.v instanceof Obj) {
      const m = slot.v.cls.findMethods('operator=');
      if (m) { yield* this.callFn(this.pick(m.list, [v], e), [v], slot.v, e); return { t: slot.t, v: slot.v }; }
      // Copy assignment: copy fields into the existing object.
      const copy = this.cloneObj(v.v);
      for (const [k, s] of copy.f) slot.v.f.set(k, s);
      return { t: slot.t, v: slot.v };
    }
    if (slot.setTyped) { slot.setTyped(v); return v; }
    const t = slot.t?.k === 'auto' ? v.t : slot.t;
    slot.v = t?.ptr || !t ? (v.v instanceof ArrayVal ? new Ptr(v.v, 0) : v.v) : t.k === 'fn' ? v.v : t.k === 'vec' ? v.v : this.coerce(v, t, e);
    return { t, v: slot.v };
  }

  truthy(tv) {
    const v = tv?.v;
    if (typeof v === 'string') return true;
    if (v && typeof v === 'object' && typeof v.__bool === 'function') return !!v.__bool();
    if (v instanceof Ptr || v instanceof Obj || v instanceof ArrayVal || v instanceof Closure || v instanceof FnRef) return true;
    return v !== 0 && v !== undefined && v !== null && !Number.isNaN(v) && v !== false;
  }

  arrayToString(arr) {
    let s = '';
    for (const c of arr.data) { if (!c) break; s += String.fromCharCode(c & 0xff); }
    return s;
  }
  *builtinCout(x) {
    const v = x.v;
    this.host.print(typeof v === 'number' && isFloatKind(x.t.k) ? String(+v.toPrecision(6)) : x.t.k === 'char' && !x.t.ptr ? String.fromCharCode(v) : x.t.k === 'bool' ? String(v ? 1 : 0) : this.toJsString(x));
  }

  toJsString(tv) {
    const v = tv.v;
    if (typeof v === 'string') return v;
    if (v instanceof ArrayVal) return this.arrayToString(v);
    if (v instanceof Ptr) {
      if (v.target instanceof ArrayVal) { let s = ''; for (let i = v.i; i < v.target.data.length; i++) { const c = v.target.data[i]; if (!c) break; s += String.fromCharCode(c & 0xff); } return s; }
      if (typeof v.target === 'string') return v.target.slice(v.i);
      return '';
    }
    if (tv.t.k === 'char' && !tv.t.ptr) return String.fromCharCode(v & 0xff);
    if (typeof v === 'number') return formatNumber(v, letter(tv.t));
    if (v === null) return '';
    return String(v);
  }

  /** Write a JS string into a char array / pointer target (with terminator). */
  writeCString(dest, s, node, max = Infinity) {
    let arr, off = 0;
    if (dest.v instanceof ArrayVal) arr = dest.v;
    else if (dest.v instanceof Ptr && dest.v.target instanceof ArrayVal) { arr = dest.v.target; off = dest.v.i; }
    else if (dest.slot && dest.slot.t.k === 'str') { dest.slot.v = s; return; }
    else throw this.error('destination is not a char array', node);
    const n = Math.min(s.length, max === Infinity ? s.length : Math.max(0, max - 1));
    if (off + n + 1 > arr.data.length) throw this.error(`buffer overflow: writing ${n + 1} bytes into a ${arr.data.length - off}-byte char array (memory corruption on a real board)`, node);
    for (let i = 0; i < n; i++) arr.data[off + i] = s.charCodeAt(i);
    arr.data[off + n] = 0;
  }

  // ---------------------------------------------------------------- library interop
  libRaw(tv) {
    if (!tv) return undefined;
    const v = tv.v;
    if (v instanceof ArrayVal) return v.elem.k === 'char' ? this.arrayToString(v) : v.data;
    if (v instanceof Ptr) return v.target instanceof ArrayVal ? (v.target.elem.k === 'char' ? this.toJsString(tv) : v.target.data.slice(v.i)) : v.target instanceof Obj ? v.target : v.target?.v;
    return v;
  }
  libArg(tv) {
    const v = tv.v;
    if (v instanceof ArrayVal) return v.elem.k === 'char' ? { v: this.arrayToString(v), t: 's' } : { v: { value: v.data }, t: 'a' };
    if (v instanceof Ptr) {
      if (v.target instanceof ArrayVal && v.target.elem.k === 'char') return { v: this.toJsString(tv), t: 's' };
      if (v.target instanceof ArrayVal) return { v: { value: v.target.data.slice(v.i) }, t: 'a' };
      // A pointer to a variable (&r): libraries write results back through ref (getRawData(&r, &g, &b)).
      return { v: v.target instanceof Obj ? v.target : v.target?.v, t: 'o', ref: v.target instanceof Slot || v.target instanceof ElemSlot ? v.target : null };
    }
    if (typeof v === 'string') return { v, t: 's' };
    return { v, t: letter(tv.t) };
  }
  wrapLib(r, method) {
    if (r === undefined || r === null) return { t: ty('void'), v: undefined };
    if (typeof r === 'string') return { t: ty('str'), v: r };
    if (typeof r === 'boolean') return { t: ty('bool'), v: r ? 1 : 0 };
    if (typeof r === 'number') {
      if (FLOAT_METHODS.has(method) || !Number.isInteger(r)) return { t: ty('f'), v: r };
      return { t: Math.abs(r) > 32767 && this.intBits === 16 ? ty(r < 0 ? 'i32' : 'u32') : this.T_INT, v: r };
    }
    if (Array.isArray(r)) return { t: ty('vec'), v: r };
    return { t: ty('L:obj'), v: r };
  }

  // ---------------------------------------------------------------- calls
  *call(e, env) {
    const c = e.callee;
    this.line = e.line;
    if (c.k === 'member') return yield* this.memberCall(e, env);
    if (c.k === 'id') {
      const name = c.name.startsWith('std::') ? c.name.slice(5) : c.name;
      // Implicit this->method() inside a class.
      const self = this.selfOf(env);
      const local = env.lookup(name);
      if (!local && self) {
        const m = self.cls.findMethods(name);
        if (m) { const args = yield* this.evalArgs(e.args, env); return yield* this.callFn(this.pick(m.list, args, e), args, self, e); }
      }
      // Qualified: Base::method() / Class::staticMethod()
      if (name.includes('::') && !local) {
        const head = name.slice(0, name.lastIndexOf('::')), tail = name.slice(name.lastIndexOf('::') + 2);
        const ci = this.cls(head);
        if (ci) {
          const m = tail === head ? { list: ci.def.ctors } : ci.findMethods(tail);
          if (m && m.list.length) { const args = yield* this.evalArgs(e.args, env); return yield* this.callFn(this.pick(m.list, args, e), args, self, e); }
        }
      }
      if (local && (local.v instanceof Closure || local.v instanceof FnRef)) {
        const args = yield* this.evalArgs(e.args, env);
        return yield* this.invoke(local.v, args, e.line);
      }
      if (local && local.v && typeof local.v === 'object' && local.v.__call__) return this.wrapLib(local.v.__call__(...(yield* this.evalArgs(e.args, env)).map((a) => this.libArg(a))));
      const fns = this.program.functions.get(name);
      if (fns) {
        const args = yield* this.evalArgs(e.args, env, fns);
        const fn = this.pick(fns, args, e, `function "${name}"`);
        for (let i = args.length; i < fn.params.length; i++) {
          if (fn.params[i].variadic) break;
          if (!fn.params[i].def) throw this.error(`too few arguments to function "${name}"`, e);
          args.push(yield* this.eval(fn.params[i].def, env));
        }
        let tb = null;
        if (c.targs && fn.tparams?.length) tb = new Map(fn.tparams.map((tp, i) => [tp, c.targs[i] ? this.resolveType(c.targs[i], env) : null]).filter(([, t]) => t));
        return yield* this.callFn(fn, args, null, e, tb);
      }
      // Constructing a temporary: Point(1, 2) / Point{1, 2}
      if (this.program.classes.has(name)) {
        const args = yield* this.evalArgs(e.args, env);
        return { t: ty(`S:${name}`), v: yield* this.construct(name, args, e, { aggregate: e.brace }) };
      }
      if (this.program.aliases.has(name)) {
        const t = this.resolveType(this.program.aliases.get(name), env);
        const a = yield* this.eval(e.args[0], env);
        return { t, v: this.coerce(a, t, e) };
      }
      if (this.host.classes?.[name]) {
        const args = yield* this.evalArgs(e.args, env);
        return { t: ty(`L:${name}`), v: this.host.classes[name](...args.map((a) => this.libRaw(a))) };
      }
      return yield* this.builtin(name, e, env);
    }
    // (expr)(args): closure / function pointer
    const callee = yield* this.eval(c, env);
    const args = yield* this.evalArgs(e.args, env);
    return yield* this.invoke(callee.v, args, e.line);
  }

  *evalArgs(nodes, env, fns = null) {
    const out = [];
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      // Reference parameters need the variable itself.
      const wantsRef = fns?.some((f) => f.params[i]?.type?.ref || f.params[i]?.isArray);
      if (wantsRef && ['id', 'index', 'member', 'deref'].includes(a.k)) {
        const slot = yield* this.lvalue(a, env);
        out.push({ t: slot.t?.k === 'arr' ? ty('arr') : slot.t, v: slot.v, slot });
      } else if (a.k === 'list') out.push({ t: ty('list'), v: yield* this.evalList(a, env) });
      else out.push(yield* this.eval(a, env));
    }
    return out;
  }

  *memberCall(e, env) {
    const c = e.callee;
    const o = yield* this.eval(c.obj, env);
    const prop = c.prop;
    const obj = this.objOf(o);
    // User class method (virtual dispatch from the object's real class).
    if (obj instanceof Obj) {
      const m = obj.cls.findMethods(prop);
      if (!m) {
        const f = obj.f.get(prop);
        if (f && (f.v instanceof Closure || f.v instanceof FnRef)) return yield* this.invoke(f.v, yield* this.evalArgs(e.args, env), e.line);
        throw this.error(`"${obj.cls.name}" has no member function "${prop}"`, e);
      }
      const args = yield* this.evalArgs(e.args, env, m.list);
      const fn = this.pick(m.list, args, e, `${obj.cls.name}::${prop}`);
      for (let i = args.length; i < fn.params.length; i++) { if (!fn.params[i].def) throw this.error(`too few arguments to ${obj.cls.name}::${prop}`, e); args.push(yield* this.eval(fn.params[i].def, env)); }
      if (fn.pure || !fn.body) throw this.error(`${obj.cls.name}::${prop} is pure virtual / not defined`, e);
      return yield* this.callFn(fn, args, obj, e);
    }
    const args = yield* this.evalArgs(e.args, env);
    const jn = o.slot?.node;
    if (jn && typeof jn[prop] === 'function') {
      const la = args.map((a) => this.libArg(a));
      if (c.targs) la.unshift({ v: c.targs.map((t) => (t.k === 'const' ? '' : typeName(t, this.intBits))).join(','), t: 's' });
      return this.wrapLib(jn[prop](...la), prop);
    }
    // Strings: String methods (mutating ones write back) and C-string helpers.
    if (typeof o.v === 'string' || (o.t.k === 'str')) {
      const ref = ['id', 'member', 'index', 'deref'].includes(c.obj.k) ? yield* this.lvalue(c.obj, env) : null;
      return this.stringMethod(o.v ?? '', prop, args, ref, e);
    }
    if (o.t.k === 'vec' && Array.isArray(o.v)) return this.vectorMethod(o, prop, args, e);
    if (o.v instanceof ArrayVal && prop === 'size') return { t: this.T_UINT, v: o.v.data.length };
    if (o.v instanceof Closure && prop === 'operator()') return yield* this.invoke(o.v, args, e.line);
    // Serial.printf (ESP32 / RP2040 cores)
    if (prop === 'printf' && obj && typeof obj.print === 'function') {
      if (this.intBits === 16) throw this.error('Serial.printf() is not available on AVR boards (Uno/Nano/Mega); use sprintf + Serial.print', e);
      const s = cFormat(this.toJsString(args[0]), args.slice(1), this, e.line);
      obj.print({ v: s, t: 's' });
      return { t: this.T_INT, v: s.length };
    }
    if (obj && typeof obj[prop] === 'function') {
      const la = args.map((a) => this.libArg(a));
      if (c.targs) la.unshift({ v: c.targs.map((t) => (t.k === 'const' ? '' : typeName(t, this.intBits))).join(','), t: 's' });
      const r = obj[prop](...la);
      if (r && typeof r === 'object' && 'delay' in r) { yield r; return { t: ty('void'), v: undefined }; }
      if (r && typeof r.next === 'function' && typeof r[Symbol.iterator] === 'function') { const x = yield* r; return this.wrapLib(x, prop); }
      return this.wrapLib(r, prop);
    }
    if (obj === null || obj === undefined) throw this.error(`cannot call "${prop}" on a null pointer`, e);
    throw this.error(`"${prop}" is not a member function of ${c.obj.name || 'this object'}`, e);
  }

  vectorMethod(o, m, a, e) {
    const v = o.v;
    switch (m) {
      case 'push_back': case 'emplace_back': v.push(a[0].v instanceof Obj ? this.cloneObj(a[0].v) : a[0].v); return { t: ty('void') };
      case 'pop_back': v.pop(); return { t: ty('void') };
      case 'size': case 'length': return { t: this.T_UINT, v: v.length };
      case 'empty': return { t: ty('bool'), v: v.length ? 0 : 1 };
      case 'clear': v.length = 0; return { t: ty('void') };
      case 'at': if (a[0].v < 0 || a[0].v >= v.length) throw this.error('vector::at index out of range', e); return this.wrapVecItem(v[a[0].v]);
      case 'front': return this.wrapVecItem(v[0]);
      case 'back': return this.wrapVecItem(v[v.length - 1]);
      case 'resize': v.length = a[0].v; for (let i = 0; i < v.length; i++) if (v[i] === undefined) v[i] = 0; return { t: ty('void') };
      case 'reserve': return { t: ty('void') };
      case 'erase': v.splice(Number(a[0].v?.i ?? a[0].v), 1); return { t: ty('void') };
      case 'insert': v.splice(Number(a[0].v?.i ?? a[0].v), 0, a[1].v); return { t: ty('void') };
      default: throw this.error(`vector has no member "${m}"`, e);
    }
  }

  stringMethod(s, m, a, ref, e) {
    const str = (x) => this.toJsString(x);
    const set = (nv) => { if (!ref) throw this.error(`String::${m}() changes the string, so call it on a variable`, e); ref.v = nv; };
    const I = (v) => ({ t: this.T_INT, v });
    const S = (v) => ({ t: ty('str'), v });
    const B = (v) => ({ t: ty('bool'), v: v ? 1 : 0 });
    const ch = (x) => (typeof x.v === 'number' && x.t.k === 'char' ? String.fromCharCode(x.v) : str(x));
    switch (m) {
      case 'length': return I(s.length);
      case 'charAt': return { t: ty('char'), v: s.charCodeAt(a[0].v) || 0 };
      case 'substring': return S(s.substring(a[0].v, a[1] ? a[1].v : undefined));
      case 'indexOf': return I(s.indexOf(ch(a[0]), a[1]?.v || 0));
      case 'lastIndexOf': return I(s.lastIndexOf(ch(a[0])));
      case 'toInt': { const n = parseInt(s, 10); return { t: ty('i32'), v: Number.isNaN(n) ? 0 : n }; }
      case 'toFloat': case 'toDouble': return { t: ty('f'), v: parseFloat(s) || 0 };
      case 'toUpperCase': set(s.toUpperCase()); return { t: ty('void') };
      case 'toLowerCase': set(s.toLowerCase()); return { t: ty('void') };
      case 'trim': set(s.trim()); return { t: ty('void') };
      case 'replace': set(s.split(ch(a[0])).join(ch(a[1]))); return { t: ty('void') };
      case 'remove': set(s.slice(0, a[0].v) + (a[1] ? s.slice(a[0].v + a[1].v) : '')); return { t: ty('void') };
      case 'setCharAt': if (a[0].v < s.length) set(s.slice(0, a[0].v) + String.fromCharCode(a[1].v) + s.slice(a[0].v + 1)); return { t: ty('void') };
      case 'concat': set(s + str(a[0])); return B(1);
      case 'reserve': return B(1);
      case 'equals': return B(s === str(a[0]));
      case 'equalsIgnoreCase': return B(s.toLowerCase() === str(a[0]).toLowerCase());
      case 'compareTo': { const b = str(a[0]); return I(s < b ? -1 : s > b ? 1 : 0); }
      case 'startsWith': return B(s.startsWith(str(a[0]), a[1]?.v || 0));
      case 'endsWith': return B(s.endsWith(str(a[0])));
      case 'c_str': return { t: ty('char', 1), v: s };
      case 'isEmpty': return B(!s.length);
      case 'toCharArray': case 'getBytes': this.writeCString(a[0], s, e, a[1]?.v ?? Infinity); return { t: ty('void') };
      case 'size': return I(s.length);
      case 'empty': return B(!s.length);
      case 'clear': set(''); return { t: ty('void') };
      case 'find': { const i = s.indexOf(ch(a[0])); return I(i); }
      case 'append': set(s + str(a[0])); return S(s + str(a[0]));
      case 'push_back': set(s + ch(a[0])); return { t: ty('void') };
      case 'at': return { t: ty('char'), v: s.charCodeAt(a[0].v) || 0 };
      case 'substr': return S(s.substr(a[0].v, a[1]?.v));
      default: throw this.error(`String has no member function "${m}"`, e);
    }
  }

  *builtin(name, e, env) {
    const h = this.host;
    // Library functions (serializeJson(doc, out), configTime(…), …): typed arguments; variables passed in can be
    // written back through arg.assign(value) (a String, a char buffer, a number).
    if (h.libFns?.[name]) {
      const la = [];
      for (const n of e.args) {
        const tv = yield* this.eval(n, env);
        const a = this.libArg(tv);
        if (['id', 'member', 'index', 'deref'].includes(n.k)) {
          const ref = yield* this.lvalue(n, env);
          a.assign = (val) => {
            if (ref.v instanceof ArrayVal) { const d = ref.v.data, str = String(val); for (let i = 0; i < d.length; i++) d[i] = i < str.length ? str.charCodeAt(i) & 0xff : 0; }
            else if (ref.setTyped) ref.v = val;
            else ref.v = typeof val === 'number' ? this.coerce({ t: Number.isInteger(val) ? ty('i32') : ty('f'), v: val }, ref.t, e) : val;
          };
        }
        la.push(a);
      }
      const r = h.libFns[name](...la);
      if (r && typeof r.next === 'function' && typeof r[Symbol.iterator] === 'function') return this.wrapLib(yield* r, name);
      return this.wrapLib(r, name);
    }
    // Functions that need lvalues / special argument handling first.
    if (name === 'swap') {
      const a = yield* this.lvalue(e.args[0], env), b = yield* this.lvalue(e.args[1], env);
      const t = a.v; a.v = b.v; b.v = t;
      return { t: ty('void') };
    }
    // wiringPi: wiringPiISR(pin, edge, handler) is attachInterrupt with the arguments in another order.
    if (name === 'wiringPiISR' && this.linux) {
      const pin = Number((yield* this.eval(e.args[0], env)).v);
      const mode = Number((yield* this.eval(e.args[1], env)).v);
      const fnv = yield* this.eval(e.args[2], env);
      const callee = fnv.v instanceof FnRef || fnv.v instanceof Closure ? fnv.v : null;
      if (!callee) throw this.error('wiringPiISR(): the third argument must be a function', e);
      this.interrupts.set(pin, { fn: callee, mode, last: h.digitalRead(pin, e.line) ? 1 : 0, line: e.line });
      return { t: this.T_INT, v: 0 };
    }
    if (name === 'attachInterrupt') {
      const n = Number((yield* this.eval(e.args[0], env)).v);
      const fnv = yield* this.eval(e.args[1], env);
      const mode = Number((yield* this.eval(e.args[2], env)).v);
      const pin = this.interruptPin(n, e);
      const callee = fnv.v instanceof FnRef || fnv.v instanceof Closure ? fnv.v : null;
      if (!callee) throw this.error('attachInterrupt(): the second argument must be a function', e);
      this.interrupts.set(pin, { fn: callee, mode, last: h.digitalRead(pin, e.line) ? 1 : 0, line: e.line });
      return { t: ty('void') };
    }
    if (name === 'detachInterrupt') {
      const n = Number((yield* this.eval(e.args[0], env)).v);
      this.interrupts.delete(this.interruptPin(n, e));
      return { t: ty('void') };
    }
    const args = [];
    for (const a of e.args) args.push(yield* this.eval(a, env));
    const a = args.map((x) => x.v);
    const need = (n) => { if (args.length < n) throw this.error(`${name}() needs ${n} argument${n > 1 ? 's' : ''}`, e); };
    const I = (v) => ({ t: this.T_INT, v: convert(v, this.T_INT.k) });
    const L = (v) => ({ t: ty('i32'), v: convert(v, 'i32') });
    const UL = (v) => ({ t: ty('u32'), v: convert(v, 'u32') });
    const F = (v) => ({ t: ty(this.intBits === 32 ? 'd' : 'f'), v });
    const B = (v) => ({ t: ty('bool'), v: v ? 1 : 0 });
    const V = { t: ty('void'), v: undefined };
    const anyFloat = args.some((x) => isFloatKind(x.t.k));
    const num = (x) => Number(x);
    switch (name) {
      case 'pinMode': need(2); h.pinMode(num(a[0]), num(a[1]), e.line); return V;
      case 'digitalWrite': need(2); h.digitalWrite(num(a[0]), a[1] ? 1 : 0, e.line); return V;
      case 'digitalRead': need(1); return I(h.digitalRead(num(a[0]), e.line));
      case 'analogRead': need(1); return I(h.analogRead(num(a[0]), e.line));
      case 'analogWrite': need(2); h.analogWrite(num(a[0]), Math.max(0, Math.min(255, Math.trunc(num(a[1])))), e.line); return V;
      case 'analogReference': case 'analogReadResolution': case 'analogWriteResolution': case 'analogWriteFrequency': return V;
      case 'tone': need(2); h.tone(num(a[0]), num(a[1]), a[2]); return V;
      case 'noTone': need(1); h.noTone(num(a[0])); return V;
      case 'delay': need(1); yield* this.wait(num(a[0])); return V;
      case 'delayMicroseconds': need(1); yield* this.wait(num(a[0]) / 1000); return V;
      case 'millis': return UL(h.millis());
      case 'micros': return UL(h.micros());
      case 'pulseIn': case 'pulseInLong': need(2); return UL(h.pulseIn ? h.pulseIn(num(a[0]), num(a[1]), a[2]) : 0);
      case 'map': need(5); {
        // Arduino's map() takes and returns long: floats are truncated first, the result is integer.
        const [x, inMin, inMax, outMin, outMax] = a.map((v) => Math.trunc(num(v)));
        if (inMax === inMin) throw this.error('map(): the input range is zero (division by zero)', e);
        if (anyFloat) this.warn(`line ${e.line}: map() works with whole numbers (long); the decimals are dropped`, e.line);
        return L(Math.trunc(((x - inMin) * (outMax - outMin)) / (inMax - inMin)) + outMin);
      }
      case 'constrain': need(3); return { t: anyFloat ? ty('f') : this.common(args[0].t, this.common(args[1].t, args[2].t)), v: Math.min(Math.max(num(a[0]), num(a[1])), num(a[2])) };
      case 'min': case 'fmin': need(2); return { t: this.common(args[0].t, args[1].t), v: Math.min(num(a[0]), num(a[1])) };
      case 'max': case 'fmax': need(2); return { t: this.common(args[0].t, args[1].t), v: Math.max(num(a[0]), num(a[1])) };
      case 'abs': case 'labs': need(1); return { t: isFloatKind(args[0].t.k) ? args[0].t : this.promote(args[0].t), v: Math.abs(num(a[0])) };
      case 'fabs': need(1); return F(Math.abs(num(a[0])));
      case 'pow': need(2); return F(num(a[0]) ** num(a[1]));
      case 'sqrt': need(1); return F(Math.sqrt(num(a[0])));
      case 'cbrt': need(1); return F(Math.cbrt(num(a[0])));
      case 'sq': need(1); return { t: anyFloat ? args[0].t : this.promote(args[0].t), v: convert(num(a[0]) * num(a[0]), anyFloat ? 'f' : this.promote(args[0].t).k) };
      case 'sin': case 'cos': case 'tan': case 'asin': case 'acos': case 'atan': case 'exp': case 'log': case 'sinh': case 'cosh': case 'tanh': case 'expm1': case 'log1p':
        need(1); return F(Math[name](num(a[0])));
      case 'floor': case 'ceil': case 'trunc': case 'rint': case 'nearbyint': need(1); return F(Math[name === 'rint' || name === 'nearbyint' ? 'round' : name](num(a[0])));
      case 'round': need(1); return F(Math.sign(num(a[0])) * Math.round(Math.abs(num(a[0]))));
      case 'lround': case 'lrint': need(1); return L(Math.round(num(a[0])));
      case 'atan2': need(2); return F(Math.atan2(num(a[0]), num(a[1])));
      case 'log10': need(1); return F(Math.log10(num(a[0])));
      case 'log2': need(1); return F(Math.log2(num(a[0])));
      case 'exp2': need(1); return F(2 ** num(a[0]));
      case 'hypot': need(2); return F(Math.hypot(num(a[0]), num(a[1])));
      case 'fmod': need(2); return F(num(a[0]) % num(a[1]));
      case 'copysign': need(2); return F(Math.sign(num(a[1]) || 1) * Math.abs(num(a[0])));
      case 'signbit': need(1); return B(num(a[0]) < 0 || Object.is(num(a[0]), -0));
      case 'isnan': need(1); return B(Number.isNaN(num(a[0])));
      case 'isinf': need(1); return B(!Number.isFinite(num(a[0])) && !Number.isNaN(num(a[0])));
      case 'radians': need(1); return F((num(a[0]) * Math.PI) / 180);
      case 'degrees': need(1); return F((num(a[0]) * 180) / Math.PI);
      case 'random': {
        need(1);
        const [lo, hi] = a.length > 1 ? [num(a[0]), num(a[1])] : [0, num(a[0])];
        return L(hi <= lo ? lo : lo + Math.floor(this.rand() * (hi - lo)));
      }
      case 'randomSeed': this.seed = num(a[0]) || 1; return V;
      case 'esp_random': return UL(Math.floor(this.rand() * 4294967296));
      case 'bitRead': need(2); return I((num(a[0]) / 2 ** num(a[1])) & 1);
      case 'bitSet': case 'bitClear': case 'bitWrite': {
        const slot = yield* this.lvalue(e.args[0], env);
        const bitv = 2 ** num(a[1]);
        const on = name === 'bitSet' || (name === 'bitWrite' && a[2]);
        const big = BigInt(Math.trunc(slot.v));
        const nv = Number(on ? big | BigInt(bitv) : big & ~BigInt(bitv));
        slot.v = convert(nv, slot.t.k);
        return { t: slot.t, v: slot.v };
      }
      case 'bit': need(1); return UL(2 ** num(a[0]));
      case 'lowByte': need(1); return { t: ty('u8'), v: num(a[0]) & 0xff };
      case 'highByte': need(1); return { t: ty('u8'), v: (num(a[0]) >> 8) & 0xff };
      case 'isDigit': case 'isdigit': need(1); return B(num(a[0]) >= 48 && num(a[0]) <= 57);
      case 'isAlpha': case 'isalpha': need(1); return B(/[A-Za-z]/.test(String.fromCharCode(num(a[0]))));
      case 'isAlphaNumeric': case 'isalnum': need(1); return B(/[A-Za-z0-9]/.test(String.fromCharCode(num(a[0]))));
      case 'isSpace': case 'isspace': case 'isWhitespace': need(1); return B(/\s/.test(String.fromCharCode(num(a[0]))));
      case 'isUpperCase': case 'isupper': need(1); return B(/[A-Z]/.test(String.fromCharCode(num(a[0]))));
      case 'isLowerCase': case 'islower': need(1); return B(/[a-z]/.test(String.fromCharCode(num(a[0]))));
      case 'isPunct': case 'ispunct': need(1); return B(/[!-/:-@[-`{-~]/.test(String.fromCharCode(num(a[0]))));
      case 'isHexadecimalDigit': case 'isxdigit': need(1); return B(/[0-9A-Fa-f]/.test(String.fromCharCode(num(a[0]))));
      case 'isPrintable': case 'isprint': case 'isGraph': need(1); return B(num(a[0]) >= 32 && num(a[0]) < 127);
      case 'isControl': need(1); return B(num(a[0]) < 32 || num(a[0]) === 127);
      case 'isAscii': need(1); return B(num(a[0]) < 128);
      case 'toupper': case 'toUpperCase': need(1); return I(String.fromCharCode(num(a[0])).toUpperCase().charCodeAt(0));
      case 'tolower': case 'toLowerCase': need(1); return I(String.fromCharCode(num(a[0])).toLowerCase().charCodeAt(0));
      case 'int': case 'long': case 'byte': case 'word': case 'float': case 'double': case 'char': case 'bool': case 'boolean': case 'unsigned': {
        need(1);
        const k = { int: this.T_INT.k, long: 'i32', byte: 'u8', word: 'u16', float: 'f', double: this.intBits === 32 ? 'd' : 'f', char: 'char', bool: 'bool', boolean: 'bool', unsigned: this.T_UINT.k }[name];
        if (typeof a[0] === 'string') throw this.error(`cannot convert a String with ${name}() (use .toInt() or .toFloat())`, e);
        return { t: ty(k), v: convert(num(a[0]), k) };
      }
      case 'String': {
        if (!args.length) return { t: ty('str'), v: '' };
        const x = args[0];
        if (typeof x.v === 'string' || x.v instanceof ArrayVal || x.v instanceof Ptr) return { t: ty('str'), v: this.toJsString(x) };
        if (isFloatKind(x.t.k)) return { t: ty('str'), v: formatNumber(x.v, 'f', undefined, args[1] ? num(a[1]) : 2) };
        if (x.t.k === 'char') return { t: ty('str'), v: String.fromCharCode(x.v) };
        return { t: ty('str'), v: formatNumber(x.v, 'i', args[1] ? num(a[1]) : undefined) };
      }
      case 'F': case 'PSTR': need(1); return args[0];
      case 'interrupts': case 'noInterrupts': case 'cli': case 'sei': case 'yield': return V;
      case 'digitalPinToInterrupt': need(1); return I(this.pinToInterrupt(num(a[0])));
      case 'strlen': case 'strlen_P': need(1); return { t: this.T_UINT, v: this.toJsString(args[0]).length };
      case 'strcpy': case 'strcpy_P': need(2); this.writeCString(args[0], this.toJsString(args[1]), e); return args[0];
      case 'strncpy': need(3); this.writeCString(args[0], this.toJsString(args[1]).slice(0, num(a[2])), e); return args[0];
      case 'strcat': need(2); this.writeCString(args[0], this.toJsString(args[0]) + this.toJsString(args[1]), e); return args[0];
      case 'strncat': need(3); this.writeCString(args[0], this.toJsString(args[0]) + this.toJsString(args[1]).slice(0, num(a[2])), e); return args[0];
      case 'strcmp': case 'strcasecmp': case 'strncmp': {
        let x = this.toJsString(args[0]), y = this.toJsString(args[1]);
        if (name === 'strcasecmp') { x = x.toLowerCase(); y = y.toLowerCase(); }
        if (name === 'strncmp') { x = x.slice(0, num(a[2])); y = y.slice(0, num(a[2])); }
        return I(x < y ? -1 : x > y ? 1 : 0);
      }
      case 'strchr': case 'strrchr': case 'strstr': {
        const s = this.toJsString(args[0]);
        const needle = name === 'strstr' ? this.toJsString(args[1]) : String.fromCharCode(num(a[1]));
        const i = name === 'strrchr' ? s.lastIndexOf(needle) : s.indexOf(needle);
        if (i < 0) return { t: ty('null', 1), v: null };
        if (args[0].v instanceof ArrayVal) return { t: ty('char', 1), v: new Ptr(args[0].v, i) };
        if (args[0].v instanceof Ptr) return { t: ty('char', 1), v: new Ptr(args[0].v.target, args[0].v.i + i) };
        return { t: ty('char', 1), v: s.slice(i) };
      }
      case 'memset': {
        need(3);
        const arr = args[0].v instanceof ArrayVal ? args[0].v : args[0].v?.target;
        if (!(arr instanceof ArrayVal)) throw this.error('memset(): first argument must be an array', e);
        const off = args[0].v instanceof Ptr ? args[0].v.i : 0;
        const size = this.sizeOfType(arr.elem) || 1;
        const n = Math.ceil(num(a[2]) / size);
        if (off + n > arr.data.length) throw this.error(`memset(): writing ${num(a[2])} bytes past the end of the array`, e);
        for (let i = 0; i < n; i++) arr.data[off + i] = convert(size === 1 ? num(a[1]) : num(a[1]) === 0 ? 0 : num(a[1]) * 0x0101, arr.elem.k);
        return args[0];
      }
      case 'memcpy': case 'memmove': {
        need(3);
        const dst = args[0].v instanceof ArrayVal ? args[0].v : args[0].v?.target, src = args[1].v instanceof ArrayVal ? args[1].v : args[1].v?.target;
        if (!(dst instanceof ArrayVal) || !(src instanceof ArrayVal)) throw this.error(`${name}(): arguments must be arrays`, e);
        const n = Math.ceil(num(a[2]) / (this.sizeOfType(dst.elem) || 1));
        const tmp = src.data.slice((args[1].v.i || 0), (args[1].v.i || 0) + n);
        if ((args[0].v.i || 0) + n > dst.data.length) throw this.error(`${name}(): copying past the end of the destination array`, e);
        tmp.forEach((x, i) => { dst.data[(args[0].v.i || 0) + i] = x instanceof Obj ? this.cloneObj(x) : x; });
        return args[0];
      }
      case 'memcmp': {
        need(3);
        const x = args[0].v instanceof ArrayVal ? args[0].v.data : [], y = args[1].v instanceof ArrayVal ? args[1].v.data : [];
        for (let i = 0; i < num(a[2]); i++) if (x[i] !== y[i]) return I(x[i] < y[i] ? -1 : 1);
        return I(0);
      }
      case 'sprintf': case 'snprintf': {
        const fmtIndex = name === 'snprintf' ? 2 : 1;
        const s = cFormat(this.toJsString(args[fmtIndex]), args.slice(fmtIndex + 1), this, e.line, { avr: this.intBits === 16 });
        this.writeCString(args[0], s, e, name === 'snprintf' ? num(a[1]) : Infinity);
        return I(s.length);
      }
      case 'printf':
        if (this.linux) { const out = cFormat(this.toJsString(args[0]), args.slice(1), this, e.line); h.print(out); return I(out.length); }
        throw this.error('printf() has no output on Arduino; use Serial.print (or Serial.printf on ESP32)', e);
      case 'dtostrf': {
        need(4);
        let s = Number(a[0]).toFixed(num(a[2]));
        const w = num(a[1]);
        s = w < 0 ? s.padEnd(-w) : s.padStart(w);
        this.writeCString(args[3], s, e);
        return args[3];
      }
      case 'itoa': case 'ltoa': case 'utoa': case 'ultoa': {
        need(3);
        let n = Math.trunc(num(a[0]));
        if (name.startsWith('u') && n < 0) n >>>= 0;
        this.writeCString(args[1], n.toString(num(a[2])), e);
        return args[1];
      }
      case 'atoi': case 'atol': { const n = parseInt(this.toJsString(args[0]), 10); return name === 'atol' ? L(Number.isNaN(n) ? 0 : n) : I(Number.isNaN(n) ? 0 : n); }
      case 'atof': case 'strtod': return F(parseFloat(this.toJsString(args[0])) || 0);
      case 'strtol': case 'strtoul': { const n = parseInt(this.toJsString(args[0]), args[2] ? num(a[2]) || 10 : 10); return name === 'strtoul' ? UL(Number.isNaN(n) ? 0 : n) : L(Number.isNaN(n) ? 0 : n); }
      case 'pgm_read_byte': case 'pgm_read_word': case 'pgm_read_dword': case 'pgm_read_float': {
        const p = args[0];
        if (p.v instanceof Ptr) { const s = this.derefSlot(p, e); return { t: s.t, v: s.v }; }
        if (p.v instanceof ArrayVal) return { t: p.v.elem, v: p.v.data[0] };
        return p;
      }
      case 'ledcSetup': need(3); this.ledc.set(num(a[0]), { ...(this.ledc.get(num(a[0])) || {}), freq: num(a[1]), res: num(a[2]) }); return UL(num(a[1]));
      case 'ledcAttachPin': need(2); { const ch = this.ledc.get(num(a[1])) || { res: 8 }; ch.pin = num(a[0]); this.ledc.set(num(a[1]), ch); h.pinMode(ch.pin, 1, e.line); } return V;
      case 'ledcAttach': need(3); this.ledc.set(`p${num(a[0])}`, { pin: num(a[0]), freq: num(a[1]), res: num(a[2]) }); h.pinMode(num(a[0]), 1, e.line); return B(1);
      case 'ledcWrite': {
        need(2);
        const ch = this.ledc.get(num(a[0])) || this.ledc.get(`p${num(a[0])}`);
        if (!ch || ch.pin === undefined) throw this.error(`ledcWrite(): channel/pin ${num(a[0])} is not attached (call ledcAttach first)`, e);
        const max = 2 ** (ch.res || 8) - 1;
        h.analogWrite(ch.pin, Math.round((Math.max(0, Math.min(max, num(a[1]))) / max) * 255), e.line);
        return V;
      }
      case 'ledcWriteTone': { const ch = this.ledc.get(num(a[0])) || this.ledc.get(`p${num(a[0])}`); if (ch?.pin !== undefined) { if (num(a[1])) h.tone(ch.pin, num(a[1])); else h.noTone(ch.pin); } return UL(num(a[1])); }
      case 'ledcDetachPin': case 'ledcDetach': return V;
      case 'dacWrite': need(2); h.analogWrite(num(a[0]), num(a[1]), e.line); return V;
      case 'touchRead': return I(70);
      case 'hallRead': return I(0);
      case 'temperatureRead': return F(42.5);
      case 'freeMemory': case 'free_memory': return I(this.intBits === 16 ? 1536 : 250000);
      case 'malloc': return { t: ty('u8', 1), v: new Ptr(new ArrayVal(ty('u8'), new Array(num(a[0])).fill(0)), 0) };
      case 'free': return V;
      case 'make_pair': return { t: ty('pair'), v: [a[0], a[1]] };
      case 'makeKeymap': return args[0];
      case 'shiftOut': {
        need(4);
        const [data, clock, order, value] = a.map(num);
        for (let i = 0; i < 8; i++) {
          const bitIndex = order === 0 ? i : 7 - i;   // LSBFIRST = 0
          h.digitalWrite(data, (value >> bitIndex) & 1, e.line);
          h.digitalWrite(clock, 1, e.line);
          h.digitalWrite(clock, 0, e.line);
        }
        return V;
      }
      case 'shiftIn': {
        need(3);
        const [data, clock, order] = a.map(num);
        let v = 0;
        for (let i = 0; i < 8; i++) {
          h.digitalWrite(clock, 1, e.line);
          const b = h.digitalRead(data, e.line) ? 1 : 0;
          if (order === 0) v |= b << i; else v |= b << (7 - i);
          h.digitalWrite(clock, 0, e.line);
        }
        return { t: ty('u8'), v };
      }
      case 'ESP_restart': throw new CodeError('ESP.restart() called: the board reboots', e.line, 1, 'Reset');
      case '__cout': h.print(args.map((x) => (typeof x.v === 'number' && isFloatKind(x.t.k) ? String(+x.v.toPrecision(6)) : x.t.k === 'char' ? String.fromCharCode(x.v) : this.toJsString(x))).join('')); return V;
      default:
        if (h.extraFns?.[name]) { const r = h.extraFns[name](...a.map((x) => (typeof x === 'number' ? x : x)), e.line); return I(r ?? 0); }
        throw this.error(`"${name}" was not declared in this scope`, e);
    }
  }

  /** delay(): sleep in virtual time; with interrupts attached, wake every millisecond to check the pins. */
  *wait(ms) {
    if (!(ms > 0)) return;
    if (!this.interrupts.size || this.inIsr) { yield { delay: ms }; return; }
    let left = ms;
    while (left > 0) {
      const step = Math.min(1, left);
      yield { delay: step };
      left -= step;
      yield* this.pollInterrupts();
    }
  }

  pinToInterrupt(pin) {
    const id = this.host.mcuId || 'atmega328p';
    if (id.startsWith('atmega328p')) return pin === 2 ? 0 : pin === 3 ? 1 : -1;
    if (id === 'atmega2560') return { 2: 0, 3: 1, 21: 2, 20: 3, 19: 4, 18: 5 }[pin] ?? -1;
    if (id === 'atmega32u4') return { 3: 0, 2: 1, 0: 2, 1: 3, 7: 4 }[pin] ?? -1;
    return pin;
  }
  interruptPin(n, e) {
    const id = this.host.mcuId || 'atmega328p';
    if (n < 0) throw this.error('attachInterrupt(): that pin cannot trigger interrupts (digitalPinToInterrupt returned -1). On an Uno use pin 2 or 3.', e);
    if (id.startsWith('atmega328p')) { if (n > 1) throw this.error(`interrupt ${n} does not exist on the Uno/Nano (only 0 = pin 2 and 1 = pin 3)`, e); return n === 0 ? 2 : 3; }
    if (id === 'atmega2560') { const p = [2, 3, 21, 20, 19, 18][n]; if (p === undefined) throw this.error(`interrupt ${n} does not exist on the Mega`, e); return p; }
    if (id === 'atmega32u4') { const p = [3, 2, 0, 1, 7][n]; if (p === undefined) throw this.error(`interrupt ${n} does not exist on the Leonardo/Micro`, e); return p; }
    return n;
  }

  rand() {
    this.seed = ((this.seed ?? 12345) * 1103515245 + 12345) & 0x7fffffff;
    return this.seed / 0x80000000;
  }
}

// ------------------------------------------------------------------ debugger helpers
/** Read-only helpers a watch / condition may call; anything else that could change state is refused. */
const PURE_CALLS = new Set(['abs', 'min', 'max', 'constrain', 'map', 'sqrt', 'sq', 'pow', 'sin', 'cos', 'tan', 'floor', 'ceil', 'round', 'fabs', 'millis', 'micros',
  'digitalRead', 'analogRead', 'bitRead', 'lowByte', 'highByte', 'isnan', 'isinf', 'strlen', 'strcmp', 'radians', 'degrees', 'sizeof']);
const PURE_METHODS = new Set(['length', 'charAt', 'indexOf', 'lastIndexOf', 'toInt', 'toFloat', 'toDouble', 'substring', 'c_str', 'size', 'at', 'empty', 'isEmpty',
  'equals', 'equalsIgnoreCase', 'startsWith', 'endsWith', 'compareTo', 'front', 'back', 'read', 'available', 'peek', 'attached']);
function checkPure(e) {
  const bad = (what) => { throw new CodeError(`${what} would change the program's state; watches and conditions are read-only (use the Debug console to change values)`, 1, 1, 'Debugger'); };
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.k === 'assign') bad('An assignment');
    if (n.k === 'update') bad(`"${n.op}"`);
    if (n.k === 'new' || n.k === 'delete') bad(`"${n.k}"`);
    if (n.k === 'call') {
      const c = n.callee;
      const name = c?.k === 'id' ? c.name : c?.k === 'member' ? c.prop : '';
      // Serial.read() / available() / peek() consume or look at a buffer: only peek-like ones are allowed.
      if (c?.k === 'member' ? !PURE_METHODS.has(name) || name === 'read' : !PURE_CALLS.has(name)) bad(`Calling "${name || 'a function'}()"`);
    }
    for (const [k, v] of Object.entries(n)) if (k !== 'line' && k !== 'col' && v && typeof v === 'object') walk(v);
  };
  walk(e);
}

const KIND_NAMES = { i8: 'int8_t', u8: 'byte', i16: 'int', u16: 'unsigned int', i32: 'long', u32: 'unsigned long', i64: 'long long', u64: 'unsigned long long', f: 'float', d: 'double', bool: 'bool', char: 'char', str: 'String', vec: 'vector', fn: 'function', list: 'initializer list' };
/** C++ type name for the debugger ("unsigned long", "Point", "int*"). */
export function typeName(t, intBits = 16) {
  if (!t) return '';
  let k = t.k;
  let n = KIND_NAMES[k] || (k.startsWith('S:') || k.startsWith('L:') ? k.slice(2) : k);
  if (intBits === 32 && k === 'i32') n = 'int';
  if (intBits === 32 && k === 'u32') n = 'unsigned int';
  return n + '*'.repeat(t.ptr || 0);
}
const fmtNum = (v, k) => {
  if (typeof v !== 'number') return String(v);
  if (k === 'f' || k === 'd') { if (!Number.isFinite(v)) return Number.isNaN(v) ? 'nan' : v > 0 ? 'inf' : '-inf'; return String(+v.toPrecision(k === 'f' ? 7 : 15)); }
  return String(v);
};
/** One-line value text. */
export function showValue(interp, x, depth = 0) {
  if (!x || typeof x !== 'object' || !('v' in x)) return x === undefined ? 'void' : String(x);
  const { t, v } = x;
  if (v instanceof ArrayVal) {
    if (depth > 1) return `[${v.length}]`;
    const items = v.data.slice(0, 16).map((d) => showValue(interp, { t: v.elem, v: d }, depth + 1));
    return `{${items.join(', ')}${v.length > 16 ? `, … ${v.length} items` : ''}}`;
  }
  if (v instanceof Obj) {
    if (depth > 1) return `${v.cls?.name || 'object'} {…}`;
    const f = [...v.f].slice(0, 8).map(([k, s]) => `${k}: ${showValue(interp, s, depth + 1)}`);
    return `${v.cls?.name || ''} {${f.join(', ')}${v.f.size > 8 ? ', …' : ''}}`;
  }
  if (v instanceof Ptr) {
    const tg = v.target;
    if (typeof tg === 'string') return JSON.stringify(tg.slice(v.i));
    if (tg instanceof ArrayVal) return `→ element [${v.i}] = ${showValue(interp, { t: tg.elem, v: tg.data[v.i] }, depth + 1)}`;
    if (tg && 'v' in tg) return `→ ${showValue(interp, tg, depth + 1)}`;
    return '→ object';
  }
  if (v instanceof Closure) return '(lambda)';
  if (v instanceof FnRef) return `&${v.name}`;
  if (v === null && t?.ptr) return 'nullptr';
  if (t && isStrT(t)) return JSON.stringify(String(v ?? ''));
  if (t?.k === 'char' && !t.ptr) return `'${v >= 32 && v < 127 ? String.fromCharCode(v) : `\\x${(v & 0xff).toString(16)}`}' (${v})`;
  if (t?.k === 'bool') return v ? 'true' : 'false';
  if (Array.isArray(v)) return `[${v.slice(0, 16).map((d) => (typeof d === 'object' && d && 'v' in d ? showValue(interp, d, depth + 1) : fmtNum(d, t?.elem?.k))).join(', ')}${v.length > 16 ? ', …' : ''}]`;
  if (t?.k?.startsWith('L:')) return `<${t.k.slice(2)}>`;
  if (v && typeof v === 'object') return `<${t?.k?.replace(/^[SL]:/, '') || 'object'}>`;
  return fmtNum(v, t?.k);
}
/** Expandable children of a value (array elements, struct / class fields). */
export function valueChildren(x) {
  const v = x?.v;
  if (v instanceof ArrayVal) return v.data.slice(0, 256).map((d, i) => ({ name: `[${i}]`, val: { t: v.elem, v: d } }));
  if (v instanceof Obj) return [...v.f].map(([k, s]) => ({ name: k, val: s }));
  if (v instanceof Ptr && v.target instanceof ArrayVal) return v.target.data.slice(v.i, v.i + 64).map((d, i) => ({ name: `[${v.i + i}]`, val: { t: v.target.elem, v: d } }));
  if (Array.isArray(v)) return v.slice(0, 256).map((d, i) => ({ name: `[${i}]`, val: typeof d === 'object' && d && 'v' in d ? d : { t: x.t?.elem || { k: 'f', ptr: 0 }, v: d } }));
  return [];
}
/** Variables of a scope chain up to (not including) the globals: [{ name, val }], innermost scope first. */
export function scopeVars(env, globals) {
  const out = [], seen = new Set();
  for (let e = env; e && e !== globals; e = e.parent) {
    for (const [k, s] of e.vars) if (!seen.has(k)) { seen.add(k); out.push({ name: k, val: s }); }
    if (e.self) for (const [k, s] of e.self.f) if (!seen.has(`this.${k}`)) { seen.add(`this.${k}`); out.push({ name: `this->${k}`, val: s }); }
  }
  return out;
}
export const globalVars = (interp) => [...interp.globals.vars].map(([k, s]) => ({ name: k, val: s }));
