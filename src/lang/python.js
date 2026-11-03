// Python subset for MicroPython (Raspberry Pi Pico, ESP32) and Raspberry Pi (RPi.GPIO / gpiozero) programs.
//
// Tokenizer (with INDENT/DEDENT), parser to an AST, and a generator-based tree walker: every evaluation is a
// generator so time.sleep() deep inside a function yields { delay } to the simulator, exactly like the C++
// interpreter. Values: int -> JS number, float -> PyFloat, str -> JS string, list -> Array, tuple -> PyTuple,
// dict -> Map, None -> null, True/False -> JS booleans.
import { CodeError } from './lexer.js';

// ======================================================================== values

export class PyFloat { constructor(v) { this.v = v; } }
export class PyTuple extends Array {}
const tuple = (arr) => { const t = new PyTuple(); t.push(...arr); return t; };
export const fl = (v) => new PyFloat(v);
const isF = (x) => x instanceof PyFloat;
const isNum = (x) => typeof x === 'number' || x instanceof PyFloat || typeof x === 'boolean';
export const nv = (x) => (x instanceof PyFloat ? x.v : typeof x === 'boolean' ? +x : x);

class PyException extends Error {
  constructor(type, msg, line) { super(msg); this.pyType = type; this.line = line; }
}
class ReturnSignal { constructor(v) { this.v = v; } }
const BREAK = { brk: 1 }, CONTINUE = { cont: 1 };

/** Classes for user code and built-in exception types. */
class PyClass {
  constructor(name, bases = [], methods = new Map()) { this.name = name; this.bases = bases; this.methods = methods; }
  find(name) {
    if (this.methods.has(name)) return this.methods.get(name);
    for (const b of this.bases) { const m = b.find?.(name); if (m !== undefined) return m; }
    return undefined;
  }
  isSub(other) { return this === other || this.bases.some((b) => b.isSub?.(other)); }
}
class PyInstance { constructor(cls) { this.cls = cls; this.attrs = new Map(); } }
class BoundMethod { constructor(self, fn) { this.self = self; this.fn = fn; } }

const EXC = {};
for (const n of ['BaseException', 'Exception', 'KeyboardInterrupt', 'ValueError', 'TypeError', 'NameError', 'ZeroDivisionError', 'IndexError',
  'KeyError', 'AttributeError', 'RuntimeError', 'OSError', 'ImportError', 'StopIteration', 'AssertionError', 'NotImplementedError']) {
  const base = n === 'BaseException' ? [] : n === 'Exception' || n === 'KeyboardInterrupt' ? [EXC.BaseException] : [EXC.Exception];
  EXC[n] = new PyClass(n, base);
}
EXC.ImportError.bases = [EXC.Exception];
// pyserial: SerialException is an OSError (IOError), SerialTimeoutException a SerialException.
EXC.SerialException = new PyClass('SerialException', [EXC.OSError]);
EXC.SerialTimeoutException = new PyClass('SerialTimeoutException', [EXC.SerialException]);
// Networking: socket timeouts / refused connections, and the requests library's exceptions.
EXC.ConnectionError = new PyClass('ConnectionError', [EXC.OSError]);
EXC.TimeoutError = new PyClass('TimeoutError', [EXC.OSError]);
EXC.RequestException = new PyClass('RequestException', [EXC.OSError]);
EXC.ReqConnectionError = new PyClass('ConnectionError', [EXC.RequestException, EXC.ConnectionError]);
EXC.ReqTimeout = new PyClass('Timeout', [EXC.RequestException]);
EXC.HTTPError = new PyClass('HTTPError', [EXC.RequestException]);
export { EXC, PyClass, PyInstance };

export function typeName(x) {
  if (x === null || x === undefined) return 'NoneType';
  if (typeof x === 'boolean') return 'bool';
  if (typeof x === 'number') return 'int';
  if (x instanceof PyFloat) return 'float';
  if (typeof x === 'string') return 'str';
  if (x instanceof PyTuple) return 'tuple';
  if (Array.isArray(x)) return 'list';
  if (x instanceof Map) return 'dict';
  if (x instanceof PyInstance) return x.cls.name;
  if (x instanceof PyClass) return 'type';
  if (typeof x === 'function' || x?.kind === 'func') return 'function';
  return x?.__type || x?.constructor?.pyName || 'object';
}

function fmtFloat(v) {
  if (Number.isNaN(v)) return 'nan';
  if (!Number.isFinite(v)) return v > 0 ? 'inf' : '-inf';
  if (Number.isInteger(v) && Math.abs(v) < 1e16) return `${v}.0`;
  const s = String(+v.toPrecision(15));
  return s.includes('e') ? s.replace(/e\+?/, 'e+').replace('e+-', 'e-') : s;
}

export function str(x) {
  if (x === null || x === undefined) return 'None';
  if (x === true) return 'True';
  if (x === false) return 'False';
  if (typeof x === 'number') return String(x);
  if (x instanceof PyFloat) return fmtFloat(x.v);
  if (typeof x === 'string') return x;
  if (x instanceof PyInstance && x.cls.isSub(EXC.BaseException)) {
    const args = x.attrs.get('args') || [];
    return args.length === 1 ? str(args[0]) : args.length ? repr(args) : '';
  }
  return repr(x);
}

export function repr(x) {
  if (typeof x === 'string') return `'${x.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
  if (x instanceof PyTuple) return x.length === 1 ? `(${repr(x[0])},)` : `(${x.map(repr).join(', ')})`;
  if (Array.isArray(x)) return `[${x.map(repr).join(', ')}]`;
  if (x instanceof Map) return `{${[...x].map(([k, v]) => `${repr(k)}: ${repr(v)}`).join(', ')}}`;
  if (x instanceof PyInstance) {
    if (x.cls.isSub(EXC.BaseException)) return `${x.cls.name}(${x.attrs.get('args')?.map(repr).join(', ') || ''})`;
    return `<${x.cls.name} object>`;
  }
  if (x instanceof PyClass) return `<class '${x.name}'>`;
  if (x?.kind === 'func') return `<function ${x.name}>`;
  if (typeof x === 'function') return `<built-in function ${x.pyName || x.name}>`;
  if (x && typeof x === 'object' && x.__repr__) return x.__repr__();
  if (x && typeof x === 'object') return `<${x.constructor?.pyName || 'object'}>`;
  return str(x);
}

export function truthy(x) {
  if (x === null || x === undefined || x === false || x === 0 || x === '') return false;
  if (x instanceof PyFloat) return x.v !== 0;
  if (Array.isArray(x)) return x.length > 0;
  if (x instanceof Map) return x.size > 0;
  return true;
}

// ======================================================================== tokenizer

const KEYWORDS = new Set(['False', 'None', 'True', 'and', 'as', 'assert', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except',
  'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield', 'async', 'await']);
const OPS = ['**=', '//=', '>>=', '<<=', '**', '//', '==', '!=', '<=', '>=', '<<', '>>', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '->', ':=',
  '+', '-', '*', '/', '%', '@', '&', '|', '^', '~', '<', '>', '(', ')', '[', ']', '{', '}', ',', ':', '.', ';', '='];

export function tokenizePy(src) {
  const toks = [];
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const indents = [0];
  let depth = 0;            // bracket nesting: newlines inside brackets are ignored
  let pending = null;       // multi-line string in progress
  for (let ln = 0; ln < lines.length; ln++) {
    const line = lines[ln];
    const L = ln + 1;
    let i = 0;
    if (pending) {
      const end = line.indexOf(pending.q);
      if (end < 0) { pending.text += `${line}\n`; continue; }
      pending.text += line.slice(0, end);
      toks.push({ type: 'str', value: pending.text, line: pending.line, col: pending.col });
      i = end + 3;
      pending = null;
    } else if (depth === 0) {
      // Indentation at the start of a logical line.
      let w = 0;
      while (i < line.length && (line[i] === ' ' || line[i] === '\t')) { w += line[i] === '\t' ? 8 - (w % 8) : 1; i++; }
      if (i >= line.length || line[i] === '#') continue;   // blank or comment-only line
      if (w > indents[indents.length - 1]) { indents.push(w); toks.push({ type: 'indent', line: L, col: 1 }); }
      while (w < indents[indents.length - 1]) {
        indents.pop();
        toks.push({ type: 'dedent', line: L, col: 1 });
        if (w > indents[indents.length - 1]) throw new CodeError('unindent does not match any outer indentation level', L, 1, 'IndentationError');
      }
    }
    while (i < line.length) {
      const c = line[i];
      const col = i + 1;
      if (c === ' ' || c === '\t') { i++; continue; }
      if (c === '#') break;
      if (c === '\\' && i === line.length - 1) { i++; continue; }   // explicit line join
      // Numbers.
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(line[i + 1] || ''))) {
        const m = line.slice(i).match(/^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*)?\.?\d[\d_]*(?:[eE][+-]?\d+)?|\d[\d_]*\.)/);
        const raw = m[0].replace(/_/g, '');
        let value, float = false;
        if (/^0[xX]/.test(raw)) value = parseInt(raw.slice(2), 16);
        else if (/^0[bB]/.test(raw)) value = parseInt(raw.slice(2), 2);
        else if (/^0[oO]/.test(raw)) value = parseInt(raw.slice(2), 8);
        else { value = Number(raw); float = /[.eE]/.test(raw); }
        toks.push({ type: 'num', value, float, line: L, col });
        i += m[0].length;
        continue;
      }
      // Strings (with optional prefixes r, b, f).
      const sm = line.slice(i).match(/^([rRbBfF]{0,2})('''|"""|'|")/);
      if (sm && (sm[1] === '' || /^[rRbBfF]+$/.test(sm[1]))) {
        const prefix = sm[1].toLowerCase();
        const q = sm[2];
        let j = i + sm[0].length;
        if (q.length === 3) {
          const end = line.indexOf(q, j);
          if (end < 0) { pending = { q, text: `${line.slice(j)}\n`, line: L, col }; i = line.length; continue; }
          toks.push({ type: prefix.includes('f') ? 'fstr' : 'str', value: line.slice(j, end), line: L, col });
          i = end + 3;
          continue;
        }
        let s = '';
        const raw = prefix.includes('r');
        while (j < line.length && line[j] !== q) {
          if (line[j] === '\\' && !raw) {
            const e = line[j + 1];
            const map = { n: '\n', t: '\t', r: '\r', '0': '\0', '\\': '\\', "'": "'", '"': '"' };
            if (e === 'x') { s += String.fromCharCode(parseInt(line.substr(j + 2, 2), 16)); j += 4; continue; }
            s += map[e] ?? `\\${e}`;
            j += 2;
            continue;
          }
          s += line[j++];
        }
        if (j >= line.length) throw new CodeError('unterminated string literal', L, col, 'SyntaxError');
        toks.push({ type: prefix.includes('f') ? 'fstr' : 'str', value: s, line: L, col });
        i = j + 1;
        continue;
      }
      if (/[A-Za-z_]/.test(c)) {
        const m = line.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
        toks.push({ type: KEYWORDS.has(m[0]) ? 'kw' : 'name', value: m[0], line: L, col });
        i += m[0].length;
        continue;
      }
      const op = OPS.find((o) => line.startsWith(o, i));
      if (!op) throw new CodeError(`invalid character '${c}'`, L, col, 'SyntaxError');
      if ('([{'.includes(op)) depth++;
      if (')]}'.includes(op)) depth = Math.max(0, depth - 1);
      toks.push({ type: 'op', value: op, line: L, col });
      i += op.length;
    }
    if (depth === 0 && !pending && toks.length && toks[toks.length - 1].type !== 'newline' && toks[toks.length - 1].type !== 'indent' && toks[toks.length - 1].type !== 'dedent') {
      toks.push({ type: 'newline', line: L, col: line.length + 1 });
    }
  }
  if (pending) throw new CodeError('unterminated triple-quoted string', pending.line, pending.col, 'SyntaxError');
  const last = lines.length;
  if (toks.length && toks[toks.length - 1].type !== 'newline') toks.push({ type: 'newline', line: last, col: 1 });
  while (indents.length > 1) { indents.pop(); toks.push({ type: 'dedent', line: last, col: 1 }); }
  toks.push({ type: 'eof', line: last, col: 1 });
  return toks;
}

// ======================================================================== parser

export function parsePy(src) {
  const toks = tokenizePy(src);
  let p = 0;
  const peek = (k = 0) => toks[p + k];
  const is = (v, k = 0) => { const t = toks[p + k]; return (t.type === 'op' || t.type === 'kw') && t.value === v; };
  const err = (msg, t = peek()) => new CodeError(msg, t.line, t.col, 'SyntaxError');
  const next = () => toks[p++];
  const accept = (v) => { if (is(v)) { p++; return true; } return false; };
  const expect = (v, what) => {
    if (is(v)) return next();
    const t = peek();
    // Report a missing ':' at the end of the line it belongs to.
    if (v === ':' && t.type === 'newline') throw new CodeError(`expected ':'${what ? ` after ${what}` : ''}`, t.line, t.col, 'SyntaxError');
    throw err(`expected '${v}'${what ? ` ${what}` : ''} but found ${t.type === 'newline' ? 'end of line' : `'${t.value ?? t.type}'`}`);
  };
  const name = () => {
    const t = peek();
    if (t.type !== 'name') throw err(`expected a name but found '${t.value ?? t.type}'`);
    p++;
    return t.value;
  };

  function block() {
    expect(':', 'to start the block');
    if (peek().type !== 'newline') {
      // Simple statements on the same line: `if x: y = 1`
      return simpleLine();
    }
    next();
    if (peek().type !== 'indent') throw err('expected an indented block');
    next();
    const body = [];
    while (peek().type !== 'dedent' && peek().type !== 'eof') body.push(...statement());
    if (peek().type === 'dedent') next();
    return body;
  }

  function simpleLine() {
    const out = [simple()];
    while (accept(';')) { if (peek().type === 'newline') break; out.push(simple()); }
    if (peek().type !== 'newline' && peek().type !== 'eof') throw err(`unexpected '${peek().value}'`);
    if (peek().type === 'newline') next();
    return out;
  }

  function statement() {
    const t = peek();
    const line = t.line;
    if (t.type === 'kw') {
      switch (t.value) {
        case 'if': {
          next();
          const node = { k: 'if', line, test: expr(), body: block(), orelse: [] };
          let cur = node;
          while (is('elif')) {
            const l2 = next().line;
            const n2 = { k: 'if', line: l2, test: expr(), body: block(), orelse: [] };
            cur.orelse = [n2];
            cur = n2;
          }
          if (accept('else')) cur.orelse = block();
          return [node];
        }
        case 'while': { next(); const test = expr(); const body = block(); let orelse = []; if (accept('else')) orelse = block(); return [{ k: 'while', line, test, body, orelse }]; }
        case 'for': {
          next();
          const target = targetList();
          expect('in', "in 'for' loop");
          const iter = exprList();
          const body = block();
          let orelse = [];
          if (accept('else')) orelse = block();
          return [{ k: 'for', line, target, iter, body, orelse }];
        }
        case 'async': {
          // async def / async for / async with
          next();
          const inner = statement();
          if (inner[0]?.k === 'def') inner[0].isAsync = true;
          return inner;
        }
        case 'def': {
          next();
          const fname = name();
          expect('(', 'after the function name');
          const params = [];
          while (!is(')')) {
            if (accept('*')) { params.push({ name: name(), star: 1 }); }
            else if (accept('**')) { params.push({ name: name(), star: 2 }); }
            else {
              const pn = name();
              if (accept(':')) expr();   // type annotation (ignored)
              params.push({ name: pn, def: accept('=') ? expr() : undefined });
            }
            if (!accept(',')) break;
          }
          expect(')', 'to close the parameter list');
          if (accept('->')) expr();
          const fbody = block();
          return [{ k: 'def', line, name: fname, params, body: fbody, isGenerator: containsYield(fbody) }];
        }
        case 'class': {
          next();
          const cname = name();
          const bases = [];
          if (accept('(')) { while (!is(')')) { bases.push(expr()); if (!accept(',')) break; } expect(')'); }
          return [{ k: 'class', line, name: cname, bases, body: block() }];
        }
        case 'try': {
          next();
          const body = block();
          const handlers = [];
          while (is('except')) {
            const l2 = next().line;
            let type = null, as = null;
            if (!is(':')) { type = expr(); if (accept('as')) as = name(); }
            handlers.push({ line: l2, type, as, body: block() });
          }
          let orelse = [], fin = [];
          if (accept('else')) orelse = block();
          if (accept('finally')) fin = block();
          if (!handlers.length && !fin.length) throw err("expected 'except' or 'finally' block");
          return [{ k: 'try', line, body, handlers, orelse, fin }];
        }
        case 'with': {
          next();
          const items = [];
          do { const e = expr(); let as = null; if (accept('as')) as = targetAtom(); items.push({ e, as }); } while (accept(','));
          return [{ k: 'with', line, items, body: block() }];
        }
        default: break;
      }
    }
    if (t.type === 'indent') throw err('unexpected indent', t);
    if (is('@')) {
      // Decorators: @name / @name(args) before def or class.
      const decorators = [];
      while (accept('@')) {
        decorators.push(expr());
        if (peek().type !== 'newline') throw err('expected a new line after the decorator');
        next();
      }
      const def = statement();
      if (!def[0] || (def[0].k !== 'def' && def[0].k !== 'class')) throw err('a decorator must be followed by def or class', t);
      def[0].decorators = decorators;
      return def;
    }
    return simpleLine();
  }

  function simple() {
    const t = peek();
    const line = t.line;
    if (t.type === 'kw') {
      switch (t.value) {
        case 'pass': next(); return { k: 'pass', line };
        case 'break': next(); return { k: 'break', line };
        case 'continue': next(); return { k: 'continue', line };
        case 'return': next(); return { k: 'return', line, value: peek().type === 'newline' || is(';') ? null : exprList() };
        case 'raise': {
          next();
          if (peek().type === 'newline') return { k: 'raise', line, exc: null };
          const exc = expr();
          if (accept('from')) expr();
          return { k: 'raise', line, exc };
        }
        case 'global': case 'nonlocal': { const kw = next().value; const names = [name()]; while (accept(',')) names.push(name()); return { k: kw, line, names }; }
        case 'del': { next(); const targets = [targetAtom()]; while (accept(',')) targets.push(targetAtom()); return { k: 'del', line, targets }; }
        case 'assert': { next(); const test = expr(); const msg = accept(',') ? expr() : null; return { k: 'assert', line, test, msg }; }
        case 'import': {
          next();
          const names = [];
          do { let n = name(); while (accept('.')) n += `.${name()}`; names.push({ name: n, as: accept('as') ? name() : null }); } while (accept(','));
          return { k: 'import', line, names };
        }
        case 'from': {
          next();
          let mod = name();
          while (accept('.')) mod += `.${name()}`;
          expect('import', "in 'from … import'");
          const names = [];
          if (accept('*')) names.push({ name: '*' });
          else {
            const paren = accept('(');
            do { if (paren && is(')')) break; names.push({ name: name(), as: accept('as') ? name() : null }); } while (accept(','));
            if (paren) expect(')');
          }
          return { k: 'from', line, mod, names };
        }
        default: break;
      }
    }
    const first = exprList();
    const AUG = ['+=', '-=', '*=', '/=', '//=', '%=', '**=', '&=', '|=', '^=', '<<=', '>>='];
    if (peek().type === 'op' && AUG.includes(peek().value)) {
      const op = next().value.slice(0, -1);
      checkTarget(first);
      return { k: 'aug', line, target: first, op, value: exprList() };
    }
    if (is(':') && first.k === 'name') {   // annotated assignment `x: int = 3`
      next(); expr();
      if (!accept('=')) return { k: 'pass', line };
      return { k: 'assign', line, targets: [first], value: exprList() };
    }
    if (is('=')) {
      const targets = [first];
      let value;
      while (accept('=')) { value = exprList(); if (is('=')) targets.push(value); }
      targets.forEach(checkTarget);
      return { k: 'assign', line, targets, value };
    }
    return { k: 'expr', line, e: first };
  }

  function checkTarget(t) {
    if (t.k === 'name' || t.k === 'attr' || t.k === 'index') return;
    if (t.k === 'tuple' || t.k === 'list') { t.items.forEach(checkTarget); return; }
    throw new CodeError("cannot assign to expression", t.line, t.col || 1, 'SyntaxError');
  }

  function targetAtom() { return postfix(atom()); }
  function targetList() {
    const first = targetAtom();
    if (!is(',')) return first;
    const items = [first];
    while (accept(',')) { if (is('in')) break; items.push(targetAtom()); }
    return { k: 'tuple', line: first.line, items };
  }

  function exprList() {
    const line = peek().line;
    const first = starOr();
    if (!is(',')) return first;
    const items = [first];
    while (accept(',')) {
      const t = peek();
      if (t.type === 'newline' || is('=') || is(')') || is(';') || (t.type === 'op' && t.value.endsWith('=') && t.value.length > 1 && !['==', '!=', '<=', '>='].includes(t.value))) break;
      items.push(starOr());
    }
    return { k: 'tuple', line, items };
  }
  function starOr() { if (is('*')) { const line = next().line; return { k: 'star', line, e: expr() }; } return expr(); }

  function expr() {
    const line = peek().line;
    if (accept('yield')) {
      if (accept('from')) return { k: 'yieldfrom', line, e: expr() };
      const t = peek();
      const done = t.type === 'newline' || is(')') || is(']') || is('}') || is(';') || is('=');
      return { k: 'yield', line, e: done ? null : exprList() };
    }
    if (accept('lambda')) {
      const params = [];
      while (!is(':')) { params.push({ name: name(), def: accept('=') ? expr() : undefined }); if (!accept(',')) break; }
      expect(':');
      return { k: 'lambda', line, params, body: expr() };
    }
    const e = orExpr();
    if (is('if') ) {
      next();
      const test = orExpr();
      expect('else', 'in conditional expression');
      return { k: 'ifexp', line, test, body: e, orelse: expr() };
    }
    return e;
  }
  function orExpr() { let e = andExpr(); while (is('or')) { const line = next().line; e = { k: 'bool', op: 'or', line, a: e, b: andExpr() }; } return e; }
  function andExpr() { let e = notExpr(); while (is('and')) { const line = next().line; e = { k: 'bool', op: 'and', line, a: e, b: notExpr() }; } return e; }
  function notExpr() { if (is('not')) { const line = next().line; return { k: 'not', line, e: notExpr() }; } return compare(); }
  function compare() {
    const line = peek().line;
    const first = bitor();
    const ops = [], rest = [];
    for (;;) {
      let op = null;
      if (peek().type === 'op' && ['<', '>', '==', '>=', '<=', '!='].includes(peek().value)) op = next().value;
      else if (is('in')) { next(); op = 'in'; }
      else if (is('not') && is('in', 1)) { next(); next(); op = 'not in'; }
      else if (is('is')) { next(); op = accept('not') ? 'is not' : 'is'; }
      if (!op) break;
      ops.push(op);
      rest.push(bitor());
    }
    return ops.length ? { k: 'cmp', line, first, ops, rest } : first;
  }
  const binLevel = (sub, opsList) => () => {
    let e = sub();
    while (peek().type === 'op' && opsList.includes(peek().value)) { const t = next(); e = { k: 'bin', op: t.value, line: t.line, a: e, b: sub() }; }
    return e;
  };
  function unary() {
    if (peek().type === 'op' && ['-', '+', '~'].includes(peek().value)) { const t = next(); return { k: 'unary', op: t.value, line: t.line, e: unary() }; }
    return power();
  }
  function power() {
    if (is('await')) { const t = next(); return { k: 'await', line: t.line, e: power() }; }
    const e = postfix(atom());
    if (is('**')) { const t = next(); return { k: 'bin', op: '**', line: t.line, a: e, b: unary() }; }
    return e;
  }
  const term = binLevel(unary, ['*', '/', '//', '%', '@']);
  const arith = binLevel(term, ['+', '-']);
  const shift = binLevel(arith, ['<<', '>>']);
  const band = binLevel(shift, ['&']);
  const bxor = binLevel(band, ['^']);
  const bitor = binLevel(bxor, ['|']);

  function postfix(e) {
    for (;;) {
      if (is('(')) {
        const line = next().line;
        const args = [], kwargs = [];
        while (!is(')')) {
          if (peek().type === 'name' && is('=', 1)) { const k = name(); next(); kwargs.push({ name: k, e: expr() }); }
          else if (accept('*')) args.push({ k: 'star', line, e: expr() });
          else if (accept('**')) kwargs.push({ name: null, e: expr() });
          else {
            const a = expr();
            if (is('for')) args.push(comprehension(a, 'gen', line)); else args.push(a);
          }
          if (!accept(',')) break;
        }
        expect(')', 'to close the call');
        e = { k: 'call', line, fn: e, args, kwargs };
      } else if (is('[')) {
        const line = next().line;
        let index;
        if (is(':') || true) index = sliceOrExpr();
        expect(']');
        e = { k: 'index', line, obj: e, index };
      } else if (is('.')) {
        const line = next().line;
        e = { k: 'attr', line, obj: e, name: name() };
      } else return e;
    }
  }

  function sliceOrExpr() {
    const line = peek().line;
    const part = () => (is(':') || is(']') || is(',') ? null : expr());
    const one = () => {
      const a = part();
      if (!is(':')) return a;
      next();
      const b = part();
      let c = null;
      if (accept(':')) c = part();
      return { k: 'slice', line, a, b, c };
    };
    const first = one();
    // img[y0:y1, x0:x1], m[i, j]: a tuple index whose items may be slices (numpy-style).
    if (is(',')) { const items = [first]; while (accept(',')) { if (is(']')) break; items.push(one()); } return { k: 'tuple', line, items, index: true }; }
    return first;
  }

  function comprehension(elt, kind, line, val) {
    const gens = [];
    while (accept('for')) {
      const target = targetList();
      expect('in');
      const iter = orExpr();
      const ifs = [];
      while (is('if')) { next(); ifs.push(orExprNoTernary()); }
      gens.push({ target, iter, ifs });
    }
    return { k: 'comp', kind, line, elt, val, gens };
  }
  function orExprNoTernary() { return orExpr(); }

  function atom() {
    const t = peek();
    const line = t.line, col = t.col;
    if (t.type === 'num') { next(); return { k: 'num', line, v: t.float ? fl(t.value) : t.value }; }
    if (t.type === 'str' || t.type === 'fstr') {
      // Adjacent literals concatenate.
      const parts = [];
      while (peek().type === 'str' || peek().type === 'fstr') {
        const s = next();
        if (s.type === 'str') parts.push(s.value);
        else parts.push(...fstring(s));
      }
      if (parts.every((x) => typeof x === 'string')) return { k: 'str', line, v: parts.join('') };
      return { k: 'fstr', line, parts };
    }
    if (t.type === 'name') { next(); return { k: 'name', line, col, id: t.value }; }
    if (t.type === 'kw') {
      if (t.value === 'True') { next(); return { k: 'const', line, v: true }; }
      if (t.value === 'False') { next(); return { k: 'const', line, v: false }; }
      if (t.value === 'None') { next(); return { k: 'const', line, v: null }; }
    }
    if (is('(')) {
      next();
      if (accept(')')) return { k: 'tuple', line, items: [] };
      const first = starOr();
      if (is('for')) { const c = comprehension(first, 'gen', line); expect(')'); return c; }
      if (!is(',')) { expect(')', 'to close the parenthesis'); return first.k === 'tuple' ? { ...first, paren: true } : first; }
      const items = [first];
      while (accept(',')) { if (is(')')) break; items.push(starOr()); }
      expect(')', 'to close the tuple');
      return { k: 'tuple', line, items };
    }
    if (is('[')) {
      next();
      if (accept(']')) return { k: 'list', line, items: [] };
      const first = starOr();
      if (is('for')) { const c = comprehension(first, 'list', line); expect(']'); return c; }
      const items = [first];
      while (accept(',')) { if (is(']')) break; items.push(starOr()); }
      expect(']', 'to close the list');
      return { k: 'list', line, items };
    }
    if (is('{')) {
      next();
      if (accept('}')) return { k: 'dict', line, keys: [], vals: [] };
      const k0 = expr();
      if (accept(':')) {
        const v0 = expr();
        if (is('for')) { const c = comprehension(k0, 'dict', line, v0); expect('}'); return c; }
        const keys = [k0], vals = [v0];
        while (accept(',')) { if (is('}')) break; keys.push(expr()); expect(':'); vals.push(expr()); }
        expect('}', 'to close the dict');
        return { k: 'dict', line, keys, vals };
      }
      const items = [k0];
      while (accept(',')) { if (is('}')) break; items.push(expr()); }
      expect('}');
      return { k: 'set', line, items };
    }
    if (t.type === 'newline' || t.type === 'eof') throw err('unexpected end of line', t);
    if (t.type === 'indent') throw err('unexpected indent', t);
    throw err(`invalid syntax near '${t.value ?? t.type}'`, t);
  }

  /** f"..." -> literal strings and { e, spec, conv } parts. */
  function fstring(tok) {
    const s = tok.value;
    const parts = [];
    let i = 0, lit = '';
    while (i < s.length) {
      if (s[i] === '{' && s[i + 1] === '{') { lit += '{'; i += 2; continue; }
      if (s[i] === '}' && s[i + 1] === '}') { lit += '}'; i += 2; continue; }
      if (s[i] === '{') {
        if (lit) { parts.push(lit); lit = ''; }
        let depth = 1, j = i + 1;
        let quote = null;
        while (j < s.length && depth) {
          const c = s[j];
          if (quote) { if (c === quote) quote = null; } else if (c === '"' || c === "'") quote = c; else if (c === '{' || c === '[' || c === '(') depth++; else if (c === '}' || c === ']' || c === ')') depth--;
          if (depth) j++;
        }
        const inner = s.slice(i + 1, j);
        // Split off !r / :spec at the top level.
        let k = 0, d = 0, q = null, cut = -1;
        for (; k < inner.length; k++) {
          const c = inner[k];
          if (q) { if (c === q) q = null; continue; }
          if (c === '"' || c === "'") q = c;
          else if ('([{'.includes(c)) d++;
          else if (')]}'.includes(c)) d--;
          else if (d === 0 && (c === ':' || (c === '!' && inner[k + 1] !== '='))) { cut = k; break; }
        }
        let src2 = cut < 0 ? inner : inner.slice(0, cut);
        let conv = null, spec = '';
        if (cut >= 0) {
          let rest = inner.slice(cut);
          if (rest[0] === '!') { conv = rest[1]; rest = rest.slice(2); }
          if (rest[0] === ':') spec = rest.slice(1);
        }
        const debug = /=\s*$/.test(src2) && !/[=!<>]=\s*$/.test(src2);
        if (debug) { parts.push(src2); src2 = src2.replace(/=\s*$/, ''); }
        let sub;
        try { sub = parsePy(`(${src2})\n`).body[0].e; } catch (e) { throw new CodeError(`f-string: ${e.message}`, tok.line, tok.col, 'SyntaxError'); }
        parts.push({ e: sub, spec, conv: conv || (debug && !spec ? 'r' : null) });
        i = j + 1;
        continue;
      }
      lit += s[i++];
    }
    if (lit) parts.push(lit);
    return parts;
  }

  const body = [];
  while (peek().type !== 'eof') {
    if (peek().type === 'newline') { next(); continue; }
    if (peek().type === 'dedent') { next(); continue; }
    body.push(...statement());
  }
  return { k: 'module', body };
}

// ======================================================================== format spec

function formatSpec(v, spec) {
  if (!spec) return str(v);
  const m = spec.match(/^(?:(.)?([<>^=]))?([+\- ])?(#)?(0)?(\d+)?([,_])?(?:\.(\d+))?([bcdeEfFgGnosxX%])?$/);
  if (!m) throw new PyException(EXC.ValueError, `Invalid format specifier '${spec}'`);
  let [, fill, align, sign, alt, zero, width, group, prec, type] = m;
  let s;
  const x = nv(v);
  if (type === 'f' || type === 'F' || type === '%' || (prec !== undefined && !type && isNum(v))) {
    const val = type === '%' ? x * 100 : x;
    s = Number(val).toFixed(prec !== undefined ? +prec : 6) + (type === '%' ? '%' : '');
  } else if (type === 'e' || type === 'E') s = Number(x).toExponential(prec !== undefined ? +prec : 6).replace(/e([+-])(\d)$/, 'e$10$2');
  else if (type === 'g' || type === 'G') s = String(+Number(x).toPrecision(prec ? +prec : 6));
  else if (type === 'd' || type === 'n') s = String(Math.trunc(x));
  else if (type === 'x' || type === 'X') { s = Math.trunc(x).toString(16); if (type === 'X') s = s.toUpperCase(); if (alt) s = `0x${s}`; }
  else if (type === 'b') { s = Math.trunc(x).toString(2); if (alt) s = `0b${s}`; }
  else if (type === 'o') s = Math.trunc(x).toString(8);
  else if (type === 'c') s = String.fromCharCode(x);
  else s = str(v);
  if (group && /^-?\d/.test(s)) { const [ip, fp] = s.split('.'); s = ip.replace(/\B(?=(\d{3})+(?!\d))/g, group) + (fp !== undefined ? `.${fp}` : ''); }
  if (sign === '+' && isNum(v) && x >= 0) s = `+${s}`;
  if (sign === ' ' && isNum(v) && x >= 0) s = ` ${s}`;
  const w = width ? +width : 0;
  if (s.length < w) {
    if (zero && !align) { const neg = /^[+-]/.test(s) ? s[0] : ''; s = neg + s.slice(neg.length).padStart(w - neg.length, '0'); }
    else {
      const f = fill || ' ';
      const a = align || (isNum(v) ? '>' : '<');
      const pad = w - s.length;
      if (a === '<') s += f.repeat(pad);
      else if (a === '^') s = f.repeat(Math.floor(pad / 2)) + s + f.repeat(Math.ceil(pad / 2));
      else s = f.repeat(pad) + s;
    }
  }
  return s;
}

/** printf-style `"%d %.2f" % (a, b)` */
function percentFormat(fmt, args) {
  const list = args instanceof PyTuple ? [...args] : [args];
  let k = 0;
  return fmt.replace(/%([-+ 0#]*)(\d+)?(?:\.(\d+))?([sdifrxXeEgGc%])/g, (all, flags, width, prec, type) => {
    if (type === '%') return '%';
    const v = list[k++];
    let s;
    if (type === 'd' || type === 'i') s = String(Math.trunc(nv(v)));
    else if (type === 'f') s = Number(nv(v)).toFixed(prec !== undefined ? +prec : 6);
    else if (type === 'x' || type === 'X') { s = Math.trunc(nv(v)).toString(16); if (type === 'X') s = s.toUpperCase(); }
    else if (type === 'e' || type === 'E') s = Number(nv(v)).toExponential(prec !== undefined ? +prec : 6);
    else if (type === 'g' || type === 'G') s = String(+Number(nv(v)).toPrecision(prec ? +prec : 6));
    else if (type === 'r') s = repr(v);
    else if (type === 'c') s = typeof v === 'string' ? v : String.fromCharCode(v);
    else s = str(v);
    if (width && s.length < +width) s = flags.includes('-') ? s.padEnd(+width) : flags.includes('0') && type !== 's' ? s.padStart(+width, '0') : s.padStart(+width);
    return s;
  });
}

// ======================================================================== interpreter

const TICK = { tick: 1 };

/** A Python callable implemented in JS: optional generator, receives (args, kwargs, line). */
export function builtin(name, fn) { fn.pyName = name; return fn; }

export class PyInterpreter {
  /**
   * host: { modules: { name: object | () => object }, print(text), builtins? }
   * Module objects are plain JS objects; their function members are called with Python values.
   */
  constructor(src, host) {
    this.host = host;
    this.ast = parsePy(src);
    this.line = 1;
    this.globals = new Map();
    this.moduleCache = new Map();
    this.builtins = this.makeBuiltins();
    // Debugger: call frames ({ name, line, env: scope }) and the hook (set by the Simulator when debugging).
    this.frames = [];
    this.dbg = null;
  }

  *run() {
    const scope = { vars: this.globals, globals: this.globals, globalNames: null, fn: null };
    const frame = { name: '<module>', line: 1, env: scope };
    this.frames.push(frame);
    try {
      yield* this.execBlock(this.ast.body, scope);
    } catch (e) {
      if (e && typeof e === 'object' && !e.frames) e.frames = this.frames.map((f) => ({ ...f }));
      throw this.toCodeError(e, e?.frames);
    } finally { dropFrame(this.frames, frame); }
  }

  // ---------------------------------------------------------------- debugger support
  get language() { return 'python'; }
  /**
   * Evaluate Python typed in the debugger (watch, breakpoint condition, Debug console) in a frame's scope.
   * `pure` refuses calls other than read-only built-ins (and assignments): watches never change the program.
   * Runs synchronously: code that would wait (sleep, a blocking read) is refused.
   */
  evalText(text, env, { pure = true } = {}) {
    const scope = env || { vars: this.globals, globals: this.globals, globalNames: null, fn: null };
    const ast = parsePy(text);
    const body = ast.body;
    if (pure) {
      if (body.length !== 1 || body[0].k !== 'expr') throw new CodeError('Watches and conditions are expressions (use the Debug console to change values)', 1, 1, 'Debugger');
      pyCheckPure(body[0].e);
    }
    const dbg = this.dbg, line = this.line;
    this.dbg = null;
    const drive = (g) => { for (let n = 0; ; n++) { const r = g.next(); if (r.done) return r.value; if (r.value?.delay || r.value?.pause || n > 100000) throw new CodeError('This would make the program wait; it cannot run while paused', 1, 1, 'Debugger'); } };
    try {
      let last = null;
      for (const st of body) {
        if (st.k === 'expr') last = drive(this.eval(st.e, scope));
        else { drive(this.exec(st, scope)); last = undefined; }
      }
      return last;
    } catch (e) { throw this.toCodeError(e); } finally { this.dbg = dbg; this.line = line; }
  }
  show(x) { return x === undefined ? '' : x instanceof PyFloat ? str(x) : repr(x); }
  typeOf(x) { return x === undefined ? '' : typeName(x); }
  truth(x) { return truthy(x); }
  frameVars(frame) {
    const sc = frame?.env;
    if (!sc || sc.vars === this.globals) return [];
    return [...sc.vars].filter(([, v]) => !isCode(v)).map(([name, val]) => ({ name, val }));
  }
  globalVarList() { return [...this.globals].filter(([, v]) => !isCode(v)).map(([name, val]) => ({ name, val })); }
  valueChildren(x) {
    if (Array.isArray(x)) return x.slice(0, 256).map((v, i) => ({ name: `[${i}]`, val: v }));
    if (x instanceof Map) return [...x].slice(0, 256).map(([k, v]) => ({ name: `[${repr(k)}]`, val: v }));
    if (x instanceof PyInstance) return [...x.attrs].map(([k, v]) => ({ name: k, val: v }));
    return [];
  }

  toCodeError(e, frames) {
    const ce = this.toCodeError1(e);
    if (frames && ce && typeof ce === 'object' && !ce.frames) ce.frames = frames;
    return ce;
  }

  toCodeError1(e) {
    if (e instanceof CodeError) return e;
    if (e instanceof PyException) return new CodeError(e.message, e.line || this.line, 1, e.pyType.name);
    if (e instanceof ReturnSignal) return new CodeError("'return' outside function", this.line, 1, 'SyntaxError');
    if (e?.pyExc) return new CodeError(str(e.pyExc.attrs.get('args')?.[0] ?? ''), e.line || this.line, 1, e.pyExc.cls.name);
    return e;
  }

  raise(type, msg) { throw new PyException(EXC[type] || EXC.RuntimeError, msg, this.line); }

  // ---------------------------------------------------------------- builtins
  makeBuiltins() {
    const self = this;
    const b = new Map();
    const def = (name, fn) => b.set(name, builtin(name, fn));
    def('print', function* (args, kw) {
      const sep = kw.has('sep') ? str(kw.get('sep')) : ' ';
      const end = kw.has('end') ? str(kw.get('end')) : '\n';
      const parts = [];
      for (const a of args) parts.push(yield* self.toStr(a));
      self.host.print(parts.join(sep) + end);
    });
    def('range', (args) => {
      const n = args.map((a) => self.toInt(a));
      const [start, stop, step] = n.length === 1 ? [0, n[0], 1] : [n[0], n[1], n[2] ?? 1];
      if (step === 0) self.raise('ValueError', 'range() arg 3 must not be zero');
      return new PyRange(start, stop, step);
    });
    def('len', (args) => {
      const x = args[0];
      if (typeof x === 'string' || Array.isArray(x)) return x.length;
      if (x instanceof Map || x instanceof Set) return x.size;
      if (x instanceof PyRange) return x.length;
      if (x?.__len__) return x.__len__();
      self.raise('TypeError', `object of type '${typeName(x)}' has no len()`);
    });
    def('int', (args) => {
      const [x, base] = args;
      if (x === undefined) return 0;
      if (typeof x === 'string') {
        const s = x.trim().replace(/_/g, '');
        const v = parseInt(s, base ?? 10);
        if (Number.isNaN(v) || !/^[+-]?[0-9a-fA-Fx]+$/.test(s)) self.raise('ValueError', `invalid literal for int() with base ${base ?? 10}: ${repr(x)}`);
        return v;
      }
      return Math.trunc(nv(x));
    });
    def('float', (args) => {
      const x = args[0];
      if (x === undefined) return fl(0);
      if (typeof x === 'string') {
        const s = x.trim().toLowerCase();
        const v = s === 'nan' ? NaN : s === 'inf' ? Infinity : s === '-inf' ? -Infinity : Number(s);
        if (Number.isNaN(v) && s !== 'nan') self.raise('ValueError', `could not convert string to float: ${repr(x)}`);
        return fl(v);
      }
      return fl(nv(x));
    });
    def('str', function* (args) { return args.length ? yield* self.toStr(args[0]) : ''; });
    def('repr', (args) => repr(args[0]));
    def('bool', (args) => truthy(args[0]));
    def('abs', (args) => (isF(args[0]) ? fl(Math.abs(args[0].v)) : Math.abs(nv(args[0]))));
    def('round', (args) => {
      const x = nv(args[0]);
      if (args[1] === undefined || args[1] === null) {
        // Banker's rounding, as in Python 3.
        const r = Math.round(x);
        return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
      }
      const k = 10 ** nv(args[1]);
      const v = Math.round(x * k) / k;
      return isF(args[0]) ? fl(v) : v;
    });
    const minmax = (sign) => function* (args, kw) {
      let items = args.length === 1 ? yield* self.iterate(args[0]) : args;
      items = [...items];
      if (!items.length) self.raise('ValueError', 'arg is an empty sequence');
      const key = kw.get('key');
      let best = items[0], bk = key ? yield* self.call(key, [best]) : best;
      for (const it of items.slice(1)) {
        const k = key ? yield* self.call(key, [it]) : it;
        if (self.compare(k, bk) * sign > 0) { best = it; bk = k; }
      }
      return best;
    };
    def('min', minmax(-1));
    def('max', minmax(1));
    def('sum', function* (args) {
      let acc = args[1] ?? 0;
      for (const x of yield* self.iterate(args[0])) acc = self.binop('+', acc, x);
      return acc;
    });
    def('list', function* (args) { return args.length ? [...(yield* self.iterate(args[0]))] : []; });
    def('tuple', function* (args) { return tuple(args.length ? [...(yield* self.iterate(args[0]))] : []); });
    def('dict', function* (args, kw) {
      const m = new Map();
      if (args[0] instanceof Map) for (const [k, v] of args[0]) m.set(k, v);
      else if (args[0]) for (const pair of yield* self.iterate(args[0])) m.set(self.key(pair[0]), pair[1]);
      for (const [k, v] of kw) m.set(k, v);
      return m;
    });
    def('set', function* (args) { return new PySet(args.length ? [...(yield* self.iterate(args[0]))].map((x) => self.key(x)) : []); });
    def('enumerate', function* (args) { const start = args[1] ?? 0; return [...(yield* self.iterate(args[0]))].map((x, i) => tuple([i + start, x])); });
    def('zip', function* (args) {
      const lists = [];
      for (const a of args) lists.push([...(yield* self.iterate(a))]);
      const n = Math.min(...lists.map((l) => l.length));
      return Array.from({ length: n }, (_, i) => tuple(lists.map((l) => l[i])));
    });
    def('reversed', function* (args) { return [...(yield* self.iterate(args[0]))].reverse(); });
    def('sorted', function* (args, kw) {
      const items = [...(yield* self.iterate(args[0]))];
      const key = kw.get('key');
      const keys = [];
      for (const it of items) keys.push(key ? yield* self.call(key, [it]) : it);
      const idx = items.map((_, i) => i).sort((a, b) => self.compare(keys[a], keys[b]));
      const out = idx.map((i) => items[i]);
      return truthy(kw.get('reverse')) ? out.reverse() : out;
    });
    def('map', function* (args) {
      const out = [];
      for (const x of yield* self.iterate(args[1])) out.push(yield* self.call(args[0], [x]));
      return out;
    });
    def('filter', function* (args) {
      const out = [];
      for (const x of yield* self.iterate(args[1])) if (truthy(args[0] === null ? x : yield* self.call(args[0], [x]))) out.push(x);
      return out;
    });
    def('any', function* (args) { for (const x of yield* self.iterate(args[0])) if (truthy(x)) return true; return false; });
    def('all', function* (args) { for (const x of yield* self.iterate(args[0])) if (!truthy(x)) return false; return true; });
    def('chr', (args) => String.fromCharCode(nv(args[0])));
    def('ord', (args) => String(args[0]).charCodeAt(0));
    def('hex', (args) => (nv(args[0]) < 0 ? '-0x' : '0x') + Math.abs(nv(args[0])).toString(16));
    def('bin', (args) => (nv(args[0]) < 0 ? '-0b' : '0b') + Math.abs(nv(args[0])).toString(2));
    def('divmod', (args) => tuple([self.binop('//', args[0], args[1]), self.binop('%', args[0], args[1])]));
    def('pow', (args) => self.binop('**', args[0], args[1]));
    // super() / super(Class, self): attribute lookup that starts after the method's class.
    def('super', (args) => {
      let cls = args[0], self = args[1];
      if (!cls) {
        const f = this.frames[this.frames.length - 1];
        const fn = f?.env?.fn;
        cls = fn?.owner;
        const first = fn?.params?.[0]?.name;
        self = first ? f.env.vars.get(first) : undefined;
        if (!cls || self === undefined) this.raise('RuntimeError', 'super(): no arguments');
      }
      return new SuperProxy(cls, self);
    });
    def('isinstance', (args) => {
      const [x, t] = args;
      const types = t instanceof PyTuple ? [...t] : [t];
      return types.some((ty) => self.isInstance(x, ty));
    });
    def('type', (args) => (args[0] instanceof PyInstance ? args[0].cls : b.get(typeName(args[0])) || typeName(args[0])));
    def('hasattr', (args) => { try { self.getAttr(args[0], args[1]); return true; } catch { return false; } });
    def('getattr', (args) => { try { return self.getAttr(args[0], args[1]); } catch (e) { if (args.length > 2) return args[2]; throw e; } });
    def('setattr', (args) => { self.setAttr(args[0], args[1], args[2]); return null; });
    def('id', (args) => (typeof args[0] === 'object' && args[0] ? (args[0].__id ||= Math.floor(Math.random() * 1e9)) : nv(args[0])));
    // input(): waits for a line typed in the Serial monitor (the REPL / UART on a real board).
    def('input', function* (args) {
      if (args.length) self.host.print(str(args[0]));
      for (;;) {
        const line = self.host.readLine?.();
        if (line !== null && line !== undefined) return line;
        if (!self.host.readLine) return '';
        yield { delay: 20 };
      }
    });
    def('staticmethod', ([fn]) => new StaticMethod(fn));
    def('classmethod', ([fn]) => new ClassMethod(fn));
    def('property', ([fget, fset]) => new PyProperty(fget, fset ?? null));
    def('bytearray', (args) => (typeof args[0] === 'number' ? new Array(args[0]).fill(0) : args[0] ? [...(typeof args[0] === 'string' ? [...args[0]].map((c) => c.charCodeAt(0)) : args[0])] : []));
    def('bytes', (args) => (typeof args[0] === 'number' ? new Array(args[0]).fill(0) : typeof args[0] === 'string' ? [...args[0]].map((c) => c.charCodeAt(0)) : [...(args[0] || [])]));
    def('iter', function* (args) { return new PyIter([...(yield* self.iterate(args[0]))]); });
    def('next', function* (args) {
      const it = args[0];
      if (it instanceof PyGenerator) {
        const r = yield* it.nextItem();
        if (!r.done) return r.value;
        if (args.length > 1) return args[1];
        self.raise('StopIteration', '');
      }
      if (it instanceof PyIter) { if (it.i < it.items.length) return it.items[it.i++]; if (args.length > 1) return args[1]; self.raise('StopIteration', ''); }
      self.raise('TypeError', `'${typeName(it)}' object is not an iterator`);
    });
    def('callable', (args) => typeof args[0] === 'function' || args[0]?.kind === 'func' || args[0] instanceof PyClass || args[0] instanceof BoundMethod);
    def('globals', () => new Map(self.globals));
    for (const [n, c] of Object.entries(EXC)) b.set(n, c);
    return b;
  }

  // ---------------------------------------------------------------- helpers
  toInt(x) {
    if (typeof x === 'number') return x;
    if (typeof x === 'boolean') return +x;
    if (isF(x)) this.raise('TypeError', "'float' object cannot be interpreted as an integer");
    this.raise('TypeError', `'${typeName(x)}' object cannot be interpreted as an integer`);
  }

  *toStr(x) {
    if (x instanceof PyInstance) {
      const m = x.cls.find('__str__') || x.cls.find('__repr__');
      if (m) return yield* this.call(m, [x]);
    }
    return str(x);
  }

  key(x) { return x instanceof PyFloat && Number.isInteger(x.v) ? x.v : x instanceof PyFloat ? x.v : x; }

  isInstance(x, ty) {
    if (ty instanceof PyClass) return x instanceof PyInstance && x.cls.isSub(ty);
    const n = ty?.pyName;
    if (!n) return false;
    const t = typeName(x);
    return t === n || (n === 'int' && t === 'bool') || (n === 'float' && false);
  }

  compare(a, b) {
    if (isNum(a) && isNum(b)) { const x = nv(a), y = nv(b); return x < y ? -1 : x > y ? 1 : 0; }
    if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
    if (Array.isArray(a) && Array.isArray(b)) {
      for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = this.compare(a[i], b[i]); if (c) return c; }
      return a.length - b.length;
    }
    this.raise('TypeError', `'<' not supported between instances of '${typeName(a)}' and '${typeName(b)}'`);
  }

  equals(a, b) {
    if (isNum(a) && isNum(b)) return nv(a) === nv(b);
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => this.equals(x, b[i]));
    if (a instanceof Map && b instanceof Map) return a.size === b.size && [...a].every(([k, v]) => b.has(k) && this.equals(v, b.get(k)));
    return a === b || (a == null && b == null);
  }

  /** `await x`: run a coroutine inline, wait for a task / sleep / gather (the event loop resumes us). */
  *awaitValue(a, line) {
    if (a instanceof Coroutine) {
      if (a.started) this.raise('RuntimeError', 'cannot reuse already awaited coroutine');
      a.started = true;
      return yield* a.iter;
    }
    if (a instanceof Task) {
      while (!a.done) yield { asyncWait: [a] };
      if (a.error) throw a.error;
      return a.result;
    }
    if (a instanceof AsyncSleep) { yield { asleep: a.ms }; return null; }
    if (a instanceof Gather) {
      while (!a.tasks.every((t) => t.done)) yield { asyncWait: a.tasks };
      const failed = a.tasks.find((t) => t.error);
      if (failed) throw failed.error;
      return a.tasks.map((t) => t.result);
    }
    if (a && typeof a === 'object' && a.__await__) return yield* a.__await__();
    this.line = line;
    this.raise('TypeError', `object ${typeName(a)} can't be used in 'await' expression`);
  }

  *iterate(x) {
    if (Array.isArray(x)) return x;
    if (x instanceof PyGenerator) {
      const out = [];
      for (;;) { const r = yield* x.nextItem(); if (r.done) break; out.push(r.value); }
      return out;
    }
    if (typeof x === 'string') return [...x];
    if (x instanceof PyRange) return x;
    if (x instanceof Map) return [...x.keys()];
    if (x instanceof PySet) return [...x];
    if (x instanceof PyIter) return x.items.slice(x.i);
    if (x?.__iter__) return x.__iter__();
    if (x instanceof PyInstance) {
      const m = x.cls.find('__iter__');
      if (m) return yield* this.iterate(yield* this.call(m, [x]));
    }
    this.raise('TypeError', `'${typeName(x)}' object is not iterable`);
  }

  binop(op, a, b) {
    if (op === '+' && typeof a === 'string' && typeof b === 'string') return a + b;
    if (op === '+' && Array.isArray(a) && Array.isArray(b)) { const r = [...a, ...b]; return a instanceof PyTuple ? tuple(r) : r; }
    if (op === '*' && (typeof a === 'string' || Array.isArray(a)) && typeof nv(b) === 'number' && !isF(b)) {
      if (typeof a === 'string') return a.repeat(Math.max(0, nv(b)));
      const r = []; for (let i = 0; i < nv(b); i++) r.push(...a); return a instanceof PyTuple ? tuple(r) : r;
    }
    if (op === '*' && typeof b === 'string' && typeof a === 'number') return b.repeat(Math.max(0, a));
    if (op === '%' && typeof a === 'string') return percentFormat(a, b);
    if (a instanceof PyInstance) {
      const name = { '+': '__add__', '-': '__sub__', '*': '__mul__', '/': '__truediv__' }[op];
      if (name && a.cls.find(name)) return { deferred: [a.cls.find(name), [a, b]] };
    }
    if (op === '|' && a instanceof PySet && b instanceof PySet) return new PySet([...a, ...b]);
    if (!isNum(a) || !isNum(b)) this.raise('TypeError', `unsupported operand type(s) for ${op}: '${typeName(a)}' and '${typeName(b)}'`);
    const x = nv(a), y = nv(b);
    const f = isF(a) || isF(b);
    const res = (v) => (f ? fl(v) : v);
    switch (op) {
      case '+': return res(x + y);
      case '-': return res(x - y);
      case '*': return res(x * y);
      case '/': if (y === 0) this.raise('ZeroDivisionError', 'division by zero'); return fl(x / y);
      case '//': if (y === 0) this.raise('ZeroDivisionError', 'integer division or modulo by zero'); return res(Math.floor(x / y));
      case '%': if (y === 0) this.raise('ZeroDivisionError', 'integer modulo by zero'); return res(x - Math.floor(x / y) * y);
      case '**': { const v = x ** y; return f || y < 0 ? fl(v) : v; }
      case '<<': return Number(BigInt(Math.trunc(x)) << BigInt(Math.trunc(y)));
      case '>>': return Math.floor(x / 2 ** y);
      case '&': return f ? this.raise('TypeError', 'unsupported operand for &') : Number(BigInt(x) & BigInt(y));
      case '|': return f ? this.raise('TypeError', 'unsupported operand for |') : Number(BigInt(x) | BigInt(y));
      case '^': return f ? this.raise('TypeError', 'unsupported operand for ^') : Number(BigInt(x) ^ BigInt(y));
      default: this.raise('TypeError', `unsupported operator ${op}`);
    }
  }

  contains(container, item) {
    if (typeof container === 'string') return container.includes(item);
    if (Array.isArray(container)) return container.some((x) => this.equals(x, item));
    if (container instanceof Map) return container.has(this.key(item));
    if (container instanceof PySet) return container.has(this.key(item));
    if (container instanceof PyRange) return [...container].includes(nv(item));
    this.raise('TypeError', `argument of type '${typeName(container)}' is not iterable`);
  }

  getAttr(obj, name) {
    if (obj instanceof SuperProxy) {
      for (const b of obj.cls.bases) {
        const m = b.find?.(name);
        if (m === undefined) continue;
        if (m instanceof StaticMethod) return m.fn;
        if (m instanceof ClassMethod) return new BoundMethod(obj.self instanceof PyInstance ? obj.self.cls : obj.self, m.fn);
        return m?.kind === 'func' || typeof m === 'function' ? new BoundMethod(obj.self, m) : m;
      }
      if (name === '__init__') return builtin('__init__', () => null);   // object.__init__
      this.raise('AttributeError', `'super' object has no attribute '${name}'`);
    }
    if (obj instanceof PyInstance) {
      if (obj.attrs.has(name)) return obj.attrs.get(name);
      const m = obj.cls.find(name);
      if (m instanceof PyProperty) return runSync(this.call(m.fget, [obj]), `property '${name}'`);
      if (m instanceof StaticMethod) return m.fn;
      if (m instanceof ClassMethod) return new BoundMethod(obj.cls, m.fn);
      if (m !== undefined) return m?.kind === 'func' || typeof m === 'function' ? new BoundMethod(obj, m) : m;
      this.raise('AttributeError', `'${obj.cls.name}' object has no attribute '${name}'`);
    }
    if (obj instanceof PyGenerator) {
      const g = obj;
      if (name === 'send') return builtin('send', function* (args) { const r = yield* g.nextItem(args[0]); if (r.done) throw new PyException(EXC.StopIteration, '', this.line); return r.value; }.bind(this));
      if (name === '__next__') return builtin('__next__', function* () { const r = yield* g.nextItem(); if (r.done) throw new PyException(EXC.StopIteration, '', this.line); return r.value; }.bind(this));
      if (name === 'close') return builtin('close', () => { g.done = true; return null; });
    }
    if (obj instanceof Task) {
      if (name === 'done') return builtin('done', () => obj.done);
      if (name === 'cancel') return builtin('cancel', () => obj.cancel());
      if (name === 'result') return builtin('result', () => obj.result);
    }
    if (obj instanceof PyProperty) {
      if (name === 'setter') return builtin('setter', ([fn]) => new PyProperty(obj.fget, fn));
      if (name === 'getter') return builtin('getter', ([fn]) => new PyProperty(fn, obj.fset));
    }
    if (obj instanceof PyClass) {
      const m = obj.find(name);
      if (m instanceof StaticMethod) return m.fn;
      if (m instanceof ClassMethod) return new BoundMethod(obj, m.fn);
      if (m !== undefined) return m;
      if (name === '__name__') return obj.name;
      this.raise('AttributeError', `type object '${obj.name}' has no attribute '${name}'`);
    }
    if (typeof obj === 'string') { const m = STR_METHODS[name]; if (m) return builtin(name, (args) => m.call(this, obj, ...args)); }
    if (Array.isArray(obj)) { const m = LIST_METHODS[name]; if (m) return builtin(name, function* (args, kw) { return yield* m.call(this, obj, args, kw); }.bind(this)); }
    if (obj instanceof Map) { const m = DICT_METHODS[name]; if (m) return builtin(name, (args) => m.call(this, obj, ...args)); }
    if (obj instanceof PySet) { const m = SET_METHODS[name]; if (m) return builtin(name, (args) => m.call(this, obj, ...args)); }
    if (isNum(obj) && name === 'is_integer') return builtin(name, () => Number.isInteger(nv(obj)));
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      // JS-backed module or device object.
      if (obj.__getattr__) { const v = obj.__getattr__(name); if (v !== undefined) return v; }
      if (name in obj && !name.startsWith('_')) {
        const v = obj[name];
        return typeof v === 'function' && !v.pyClass ? builtin(name, v.bind(obj)) : v;
      }
    }
    if (typeof obj === 'function' && obj.pyClass && name in obj) return obj[name];
    this.raise('AttributeError', `'${obj?.__name || typeName(obj)}' object has no attribute '${name}'`);
  }

  setAttr(obj, name, v) {
    if (obj instanceof PyInstance) {
      const p = obj.cls.find(name);
      if (p instanceof PyProperty) {
        if (!p.fset) this.raise('AttributeError', `can't set attribute '${name}'`);
        runSync(this.call(p.fset, [obj, v]), `property '${name}' setter`);
        return;
      }
      obj.attrs.set(name, v);
      return;
    }
    if (obj instanceof PyClass) { obj.methods.set(name, v); return; }
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      if (obj.__setattr__) { obj.__setattr__(name, v); return; }
      obj[name] = v;
      return;
    }
    this.raise('AttributeError', `cannot set attribute '${name}' on '${typeName(obj)}'`);
  }

  getIndex(obj, idx) {
    if (idx?.slice === true) {
      if (typeof obj !== 'string' && !Array.isArray(obj)) this.raise('TypeError', `'${typeName(obj)}' object is not subscriptable`);
      const n = obj.length;
      const step = idx.c ?? 1;
      const norm = (v, def) => (v === null || v === undefined ? def : v < 0 ? Math.max(step < 0 ? -1 : 0, v + n) : Math.min(v, step < 0 ? n - 1 : n));
      const start = norm(idx.a, step < 0 ? n - 1 : 0), stop = norm(idx.b, step < 0 ? -1 : n);
      const out = [];
      for (let i = start; step > 0 ? i < stop : i > stop; i += step) out.push(obj[i]);
      return typeof obj === 'string' ? out.join('') : obj instanceof PyTuple ? tuple(out) : out;
    }
    if (obj instanceof Map) {
      const k = this.key(idx);
      if (!obj.has(k)) this.raise('KeyError', repr(idx));
      return obj.get(k);
    }
    if (typeof obj === 'string' || Array.isArray(obj)) {
      let i = this.toInt(idx);
      if (i < 0) i += obj.length;
      if (i < 0 || i >= obj.length) this.raise('IndexError', `${typeof obj === 'string' ? 'string' : 'list'} index out of range`);
      return obj[i];
    }
    if (obj?.__getitem__) return obj.__getitem__(idx);
    this.raise('TypeError', `'${typeName(obj)}' object is not subscriptable`);
  }

  setIndex(obj, idx, v) {
    if (obj instanceof Map) { obj.set(this.key(idx), v); return; }
    if (Array.isArray(obj) && !(obj instanceof PyTuple) && idx?.slice === true) {
      // Slice assignment: a[1:3] = [...]
      const n = obj.length;
      const norm = (x, d) => (x === null || x === undefined ? d : x < 0 ? Math.max(0, x + n) : Math.min(x, n));
      const a = norm(idx.a, 0), b = Math.max(norm(idx.b, n), a);
      obj.splice(a, b - a, ...v);
      return;
    }
    if (Array.isArray(obj) && !(obj instanceof PyTuple)) {
      let i = this.toInt(idx);
      if (i < 0) i += obj.length;
      if (i < 0 || i >= obj.length) this.raise('IndexError', 'list assignment index out of range');
      obj[i] = v;
      return;
    }
    if (obj?.__setitem__) { obj.__setitem__(idx, v); return; }
    this.raise('TypeError', `'${typeName(obj)}' object does not support item assignment`);
  }

  // ---------------------------------------------------------------- calls
  *call(fn, args, kwargs = new Map(), line = this.line) {
    if (fn instanceof BoundMethod) return yield* this.call(fn.fn, [fn.self, ...args], kwargs, line);
    if (fn?.kind === 'func') {
      // Generator functions and async functions return an object; the body runs when it is iterated / awaited.
      if (fn.isGenerator) return new PyGenerator(this, this.callUser(fn, args, kwargs), fn.name);
      if (fn.isAsync) return new Coroutine(this.callUser(fn, args, kwargs), fn.name);
      return yield* this.callUser(fn, args, kwargs);
    }
    if (fn instanceof PyClass) {
      if (fn.isSub(EXC.BaseException) && !fn.find('__init__')) {
        const inst = new PyInstance(fn);
        inst.attrs.set('args', tuple(args));
        return inst;
      }
      const inst = new PyInstance(fn);
      const init = fn.find('__init__');
      if (init) yield* this.call(init, [inst, ...args], kwargs, line);
      else if (fn.isSub(EXC.BaseException)) inst.attrs.set('args', tuple(args));
      return inst;
    }
    if (typeof fn === 'function') {
      const r = fn(args, kwargs, line);
      if (r && typeof r.next === 'function' && typeof r[Symbol.iterator] === 'function' && !Array.isArray(r) && !(r instanceof PyRange)) return yield* r;
      return r === undefined ? null : r;
    }
    if (fn && typeof fn === 'object' && fn.__call__) return fn.__call__(args, kwargs, line);
    this.raise('TypeError', `'${typeName(fn)}' object is not callable`);
  }

  *callUser(fn, args, kwargs) {
    const vars = new Map();
    const params = fn.params;
    let ai = 0;
    for (const prm of params) {
      if (prm.star === 1) { vars.set(prm.name, tuple(args.slice(ai))); ai = args.length; continue; }
      if (prm.star === 2) { const m = new Map(); for (const [k, v] of kwargs) if (!params.some((q) => q.name === k)) m.set(k, v); vars.set(prm.name, m); continue; }
      if (ai < args.length) vars.set(prm.name, args[ai++]);
      else if (kwargs.has(prm.name)) vars.set(prm.name, kwargs.get(prm.name));
      else if (prm.defVal !== undefined) vars.set(prm.name, prm.defVal);
      else this.raise('TypeError', `${fn.name}() missing required argument: '${prm.name}'`);
    }
    if (ai < args.length && !params.some((q) => q.star === 1)) this.raise('TypeError', `${fn.name}() takes ${params.length} positional arguments but ${args.length} were given`);
    const scope = { vars, globals: this.globals, globalNames: fn.globalNames, closure: fn.closure, fn };
    if (fn.expr) return yield* this.eval(fn.body, scope);
    const frame = { name: fn.name, line: fn.line || this.line, env: scope };
    this.frames.push(frame);
    try {
      yield* this.execBlock(fn.body, scope);
    } catch (e) {
      if (e instanceof ReturnSignal) return e.v;
      if (e && typeof e === 'object' && !e.frames) e.frames = this.frames.map((f) => ({ ...f }));
      throw e;
    } finally { dropFrame(this.frames, frame); }
    return null;
  }

  // ---------------------------------------------------------------- statements
  *execBlock(stmts, scope) {
    for (const s of stmts) {
      const r = yield* this.exec(s, scope);
      if (r) return r;
    }
    return null;
  }

  lookup(name, scope, line) {
    if (scope.vars.has(name) && !(scope.globalNames?.has(name))) return scope.vars.get(name);
    for (let c = scope.closure; c; c = c.closure) if (c.vars.has(name)) return c.vars.get(name);
    if (this.globals.has(name)) return this.globals.get(name);
    if (this.builtins.has(name)) return this.builtins.get(name);
    throw new PyException(EXC.NameError, `name '${name}' is not defined`, line);
  }

  assignName(name, v, scope) {
    if (scope.fn && scope.globalNames?.has(name)) { this.globals.set(name, v); return; }
    if (scope.nonlocalNames?.has(name)) {
      for (let c = scope.closure; c; c = c.closure) if (c.vars.has(name)) { c.vars.set(name, v); return; }
    }
    scope.vars.set(name, v);
  }

  *assign(target, v, scope) {
    switch (target.k) {
      case 'name': this.assignName(target.id, v, scope); return;
      case 'attr': this.setAttr(yield* this.eval(target.obj, scope), target.name, v); return;
      case 'index': {
        const obj = yield* this.eval(target.obj, scope);
        const idx = yield* this.evalIndex(target.index, scope);
        this.setIndex(obj, idx, v);
        return;
      }
      case 'tuple': case 'list': {
        const items = [...(yield* this.iterate(v))];
        const starI = target.items.findIndex((t) => t.k === 'star');
        if (starI < 0 && items.length !== target.items.length) this.raise('ValueError', `${items.length > target.items.length ? 'too many' : 'not enough'} values to unpack (expected ${target.items.length}, got ${items.length})`);
        if (starI < 0) { for (let i = 0; i < items.length; i++) yield* this.assign(target.items[i], items[i], scope); return; }
        const after = target.items.length - starI - 1;
        for (let i = 0; i < starI; i++) yield* this.assign(target.items[i], items[i], scope);
        yield* this.assign(target.items[starI].e, items.slice(starI, items.length - after), scope);
        for (let i = 0; i < after; i++) yield* this.assign(target.items[starI + 1 + i], items[items.length - after + i], scope);
        return;
      }
      default: this.raise('SyntaxError', 'cannot assign');
    }
  }

  *exec(s, scope) {
    this.line = s.line;
    const f = this.frames[this.frames.length - 1];
    if (f && f.env === scope) f.line = s.line;
    if (this.dbg?.enabled && SYNC === 0) yield* this.dbg.hook(this, s.line, scope, s);
    switch (s.k) {
      case 'expr': yield* this.eval(s.e, scope); return null;
      case 'assign': {
        const v = yield* this.eval(s.value, scope);
        for (const t of s.targets) yield* this.assign(t, v, scope);
        return null;
      }
      case 'aug': {
        const cur = yield* this.eval(s.target, scope);
        const rhs = yield* this.eval(s.value, scope);
        let v;
        if (s.op === '+' && Array.isArray(cur) && !(cur instanceof PyTuple)) { cur.push(...(yield* this.iterate(rhs))); v = cur; }
        else v = yield* this.resolve(this.binop(s.op, cur, rhs));
        yield* this.assign(s.target, v, scope);
        return null;
      }
      case 'pass': return null;
      case 'break': return BREAK;
      case 'continue': return CONTINUE;
      case 'return': throw new ReturnSignal(s.value ? yield* this.eval(s.value, scope) : null);
      case 'if': {
        if (truthy(yield* this.eval(s.test, scope))) return yield* this.execBlock(s.body, scope);
        return yield* this.execBlock(s.orelse, scope);
      }
      case 'while': {
        for (;;) {
          yield TICK;
          this.line = s.line;
          if (!truthy(yield* this.eval(s.test, scope))) break;
          const r = yield* this.execBlock(s.body, scope);
          if (r === BREAK) return null;
          if (r && r !== CONTINUE) return r;
        }
        return yield* this.execBlock(s.orelse, scope);
      }
      case 'for': {
        const it = yield* this.eval(s.iter, scope);
        if (it instanceof PyGenerator) {
          // Lazy: pull one value at a time (generators may be infinite or sleep between values).
          for (;;) {
            const nx = yield* it.nextItem();
            if (nx.done) break;
            yield TICK;
            yield* this.assign(s.target, nx.value, scope);
            const r = yield* this.execBlock(s.body, scope);
            if (r === BREAK) return null;
            if (r && r !== CONTINUE) return r;
          }
          return yield* this.execBlock(s.orelse, scope);
        }
        for (const x of yield* this.iterate(it)) {
          yield TICK;
          yield* this.assign(s.target, x, scope);
          const r = yield* this.execBlock(s.body, scope);
          if (r === BREAK) return null;
          if (r && r !== CONTINUE) return r;
        }
        return yield* this.execBlock(s.orelse, scope);
      }
      case 'def': {
        let fn = yield* this.makeFunc(s.name, s.params, s.body, scope);
        fn.globalNames = collectGlobals(s.body);
        fn.isGenerator = !!s.isGenerator;
        fn.isAsync = !!s.isAsync;
        // Decorators apply bottom-up: @a @b def f → a(b(f))
        for (const d of [...(s.decorators || [])].reverse()) {
          const deco = yield* this.eval(d, scope);
          fn = yield* this.call(deco, [fn], new Map(), s.line);
        }
        this.assignName(s.name, fn, scope);
        return null;
      }
      case 'class': {
        const bases = [];
        for (const b of s.bases) bases.push(yield* this.eval(b, scope));
        const cls = new PyClass(s.name, bases.filter((b) => b instanceof PyClass));
        const cscope = { vars: cls.methods, globals: this.globals, globalNames: null, closure: scope.fn ? scope : null, fn: null, cls: true };
        yield* this.execBlock(s.body, cscope);
        // Methods know their class (zero-argument super()).
        for (const m of cls.methods.values()) { const f = m instanceof StaticMethod || m instanceof ClassMethod ? m.fn : m; if (f?.kind === 'func') f.owner = cls; }
        let value = cls;
        for (const d of [...(s.decorators || [])].reverse()) value = yield* this.call(yield* this.eval(d, scope), [value], new Map(), s.line);
        this.assignName(s.name, value, scope);
        return null;
      }
      case 'global': for (const n of s.names) (scope.globalNames ||= new Set()).add(n); return null;
      case 'nonlocal': {
        for (const n of s.names) {
          let found = false;
          for (let c = scope.closure; c; c = c.closure) if (c.vars.has(n)) found = true;
          if (!found) throw new PyException(EXC.SyntaxError || EXC.RuntimeError, `no binding for nonlocal '${n}' found`, s.line);
          (scope.nonlocalNames ||= new Set()).add(n);
        }
        return null;
      }
      case 'import': {
        for (const { name, as } of s.names) {
          const mod = this.importModule(name, s.line);
          if (as) this.assignName(as, mod, scope);
          else {
            const top = name.split('.')[0];
            this.assignName(top, name.includes('.') ? this.importModule(top, s.line) : mod, scope);
          }
        }
        return null;
      }
      case 'from': {
        const mod = this.importModule(s.mod, s.line);
        for (const { name, as } of s.names) {
          if (name === '*') { for (const k of Object.keys(mod)) if (!k.startsWith('_')) this.assignName(k, this.getAttr(mod, k), scope); continue; }
          let v;
          try { v = this.getAttr(mod, name); } catch {
            throw new PyException(EXC.ImportError, `cannot import name '${name}' from '${s.mod}'`, s.line);
          }
          this.assignName(as || name, v, scope);
        }
        return null;
      }
      case 'try': {
        let pending = null;
        try {
          const r = yield* this.execBlock(s.body, scope);
          if (r) return r;
        } catch (e) {
          if (e instanceof ReturnSignal || e?.pyExit || (e instanceof CodeError && !EXC[e.kind])) { pending = e; }
          else {
            const exc = this.excObject(e);
            let handled = false;
            for (const h of s.handlers) {
              let match = !h.type;
              if (h.type) {
                const t = yield* this.eval(h.type, scope);
                const types = t instanceof PyTuple ? [...t] : [t];
                match = types.some((ty) => ty instanceof PyClass && exc.cls.isSub(ty));
              }
              if (!match) continue;
              handled = true;
              if (h.as) this.assignName(h.as, exc, scope);
              try {
                const r = yield* this.execBlock(h.body, scope);
                if (r) { yield* this.execBlock(s.fin, scope); return r; }
              } catch (e2) { pending = e2; }
              break;
            }
            if (!handled) pending = e;
          }
          if (pending) { yield* this.execBlock(s.fin, scope); throw pending; }
          return yield* this.execBlock(s.fin, scope);
        }
        const r = yield* this.execBlock(s.orelse, scope);
        const f = yield* this.execBlock(s.fin, scope);
        return r || f;
      }
      case 'raise': {
        if (!s.exc) throw this.lastExc || new PyException(EXC.RuntimeError, 'No active exception to reraise', s.line);
        let v = yield* this.eval(s.exc, scope);
        if (v instanceof PyClass) v = yield* this.call(v, []);
        if (!(v instanceof PyInstance) || !v.cls.isSub(EXC.BaseException)) this.raise('TypeError', 'exceptions must derive from BaseException');
        const err = new Error(str(v.attrs.get('args')?.[0] ?? ''));
        err.pyExc = v;
        err.line = s.line;
        throw err;
      }
      case 'del': {
        for (const t of s.targets) {
          if (t.k === 'name') { scope.vars.delete(t.id); continue; }
          if (t.k === 'index') {
            const obj = yield* this.eval(t.obj, scope);
            const idx = yield* this.evalIndex(t.index, scope);
            if (obj instanceof Map) obj.delete(this.key(idx));
            else if (Array.isArray(obj)) obj.splice(idx < 0 ? obj.length + idx : idx, 1);
          }
        }
        return null;
      }
      case 'assert': {
        if (!truthy(yield* this.eval(s.test, scope))) this.raise('AssertionError', s.msg ? str(yield* this.eval(s.msg, scope)) : '');
        return null;
      }
      case 'with': {
        for (const it of s.items) {
          const v = yield* this.eval(it.e, scope);
          if (it.as) yield* this.assign(it.as, v, scope);
        }
        return yield* this.execBlock(s.body, scope);
      }
      default: this.raise('SyntaxError', `unsupported statement '${s.k}'`);
    }
  }

  excObject(e) {
    let inst;
    if (e?.pyExc) inst = e.pyExc;
    else if (e instanceof PyException) { inst = new PyInstance(e.pyType); inst.attrs.set('args', tuple([e.message])); }
    else if (e instanceof CodeError && EXC[e.kind]) { inst = new PyInstance(EXC[e.kind]); inst.attrs.set('args', tuple([e.message])); }
    else { inst = new PyInstance(EXC.RuntimeError); inst.attrs.set('args', tuple([String(e?.message || e)])); }
    this.lastExc = e;
    return inst;
  }

  *makeFunc(name, params, body, scope, expr = false) {
    const ps = [];
    for (const p of params) ps.push({ ...p, defVal: p.def !== undefined ? yield* this.eval(p.def, scope) : undefined });
    return { kind: 'func', name, params: ps, body, closure: scope.fn ? scope : null, expr };
  }

  importModule(name, line) {
    if (this.moduleCache.has(name)) return this.moduleCache.get(name);
    let m = this.host.modules[name];
    if (typeof m === 'function' && !m.pyClass) m = m(this);
    if (!m) throw new PyException(EXC.ImportError, `no module named '${name}'`, line);
    m.__name ||= name;
    this.moduleCache.set(name, m);
    return m;
  }

  // ---------------------------------------------------------------- expressions
  *resolve(v) {
    if (v && v.deferred) return yield* this.call(v.deferred[0], v.deferred[1]);
    return v;
  }

  *evalIndex(node, scope) {
    if (node.k === 'tuple' && node.index && node.items.some((x) => x?.k === 'slice')) {
      const t = new PyTuple();
      for (const it of node.items) t.push(yield* this.evalIndex(it, scope));
      return t;
    }
    if (node.k === 'slice') {
      const g = function* (x, self) { return x ? nv(yield* self.eval(x, scope)) : null; };
      return { slice: true, a: yield* g(node.a, this), b: yield* g(node.b, this), c: yield* g(node.c, this) };
    }
    return yield* this.eval(node, scope);
  }

  *eval(e, scope) {
    switch (e.k) {
      case 'num': return e.v;
      case 'str': return e.v;
      case 'const': return e.v;
      case 'fstr': {
        let out = '';
        for (const p of e.parts) {
          if (typeof p === 'string') { out += p; continue; }
          const v = yield* this.eval(p.e, scope);
          if (p.conv === 'r') out += repr(v);
          else if (p.spec) out += formatSpec(v, p.spec);
          else out += yield* this.toStr(v);
        }
        return out;
      }
      case 'name': return this.lookup(e.id, scope, e.line);
      case 'tuple': { const r = []; for (const it of e.items) { if (it.k === 'star') r.push(...(yield* this.iterate(yield* this.eval(it.e, scope)))); else r.push(yield* this.eval(it, scope)); } return tuple(r); }
      case 'list': { const r = []; for (const it of e.items) { if (it.k === 'star') r.push(...(yield* this.iterate(yield* this.eval(it.e, scope)))); else r.push(yield* this.eval(it, scope)); } return r; }
      case 'set': { const r = new PySet(); for (const it of e.items) r.add(this.key(yield* this.eval(it, scope))); return r; }
      case 'dict': {
        const m = new Map();
        for (let i = 0; i < e.keys.length; i++) m.set(this.key(yield* this.eval(e.keys[i], scope)), yield* this.eval(e.vals[i], scope));
        return m;
      }
      case 'comp': {
        const out = e.kind === 'dict' ? new Map() : [];
        const inner = { vars: new Map(), globals: this.globals, globalNames: null, closure: scope, fn: scope.fn || { comp: true } };
        // Comprehension variables live in their own scope but see the enclosing one.
        const self = this;
        const loop = function* (gi) {
          if (gi === e.gens.length) {
            if (e.kind === 'dict') out.set(self.key(yield* self.eval(e.elt, inner)), yield* self.eval(e.val, inner));
            else out.push(yield* self.eval(e.elt, inner));
            return;
          }
          const g = e.gens[gi];
          for (const x of yield* self.iterate(yield* self.eval(g.iter, gi === 0 ? scope : inner))) {
            yield TICK;
            yield* self.assign(g.target, x, inner);
            let ok = true;
            for (const c of g.ifs) if (!truthy(yield* self.eval(c, inner))) { ok = false; break; }
            if (ok) yield* loop(gi + 1);
          }
        };
        yield* loop(0);
        return out;
      }
      case 'attr': return this.getAttr(yield* this.eval(e.obj, scope), e.name);
      case 'index': return this.getIndex(yield* this.eval(e.obj, scope), yield* this.evalIndex(e.index, scope));
      case 'call': {
        const fn = yield* this.eval(e.fn, scope);
        const args = [];
        for (const a of e.args) {
          if (a.k === 'star') args.push(...(yield* this.iterate(yield* this.eval(a.e, scope))));
          else args.push(yield* this.eval(a, scope));
        }
        const kw = new Map();
        for (const k of e.kwargs) {
          const v = yield* this.eval(k.e, scope);
          if (k.name === null) { for (const [kk, vv] of v) kw.set(kk, vv); } else kw.set(k.name, v);
        }
        this.line = e.line;
        const r = yield* this.call(fn, args, kw, e.line);
        this.line = e.line;
        return r;
      }
      case 'bin': {
        const a = yield* this.eval(e.a, scope);
        const b = yield* this.eval(e.b, scope);
        this.line = e.line;
        return yield* this.resolve(this.binop(e.op, a, b));
      }
      case 'unary': {
        const v = yield* this.eval(e.e, scope);
        if (!isNum(v)) this.raise('TypeError', `bad operand type for unary ${e.op}: '${typeName(v)}'`);
        if (e.op === '-') return isF(v) ? fl(-v.v) : -nv(v);
        if (e.op === '+') return isF(v) ? v : nv(v);
        return ~nv(v);
      }
      case 'not': return !truthy(yield* this.eval(e.e, scope));
      case 'bool': {
        const a = yield* this.eval(e.a, scope);
        if (e.op === 'and') return truthy(a) ? yield* this.eval(e.b, scope) : a;
        return truthy(a) ? a : yield* this.eval(e.b, scope);
      }
      case 'cmp': {
        let left = yield* this.eval(e.first, scope);
        for (let i = 0; i < e.ops.length; i++) {
          const right = yield* this.eval(e.rest[i], scope);
          const op = e.ops[i];
          let ok;
          switch (op) {
            case '==': ok = this.equals(left, right); break;
            case '!=': ok = !this.equals(left, right); break;
            case '<': ok = this.compare(left, right) < 0; break;
            case '>': ok = this.compare(left, right) > 0; break;
            case '<=': ok = this.compare(left, right) <= 0; break;
            case '>=': ok = this.compare(left, right) >= 0; break;
            case 'in': ok = this.contains(right, left); break;
            case 'not in': ok = !this.contains(right, left); break;
            case 'is': ok = left === right || (left == null && right == null); break;
            case 'is not': ok = !(left === right || (left == null && right == null)); break;
            default: ok = false;
          }
          if (!ok) return false;
          left = right;
        }
        return true;
      }
      case 'ifexp': return truthy(yield* this.eval(e.test, scope)) ? yield* this.eval(e.body, scope) : yield* this.eval(e.orelse, scope);
      case 'lambda': return yield* this.makeFunc('<lambda>', e.params, e.body, { ...scope, fn: scope.fn || { lambda: true } }, true);
      case 'yield': {
        const v = e.e ? yield* this.eval(e.e, scope) : null;
        const sent = yield { pyYield: v };
        return sent === undefined ? null : sent;
      }
      case 'yieldfrom': {
        const src = yield* this.eval(e.e, scope);
        if (src instanceof PyGenerator) {
          for (;;) { const r = yield* src.nextItem(); if (r.done) return r.value ?? null; yield { pyYield: r.value }; }
        }
        for (const x of yield* this.iterate(src)) yield { pyYield: x };
        return null;
      }
      case 'await': return yield* this.awaitValue(yield* this.eval(e.e, scope), e.line);
      case 'star': this.raise('SyntaxError', "can't use starred expression here");
      // eslint-disable-next-line no-fallthrough
      default: this.raise('SyntaxError', `unsupported expression '${e.k}'`);
    }
  }
}

/** Does a function body contain `yield` (making it a generator)? Nested defs/classes/lambdas don't count. */
function containsYield(body) {
  let found = false;
  const walk = (n) => {
    if (!n || typeof n !== 'object' || found) return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.k === 'yield' || n.k === 'yieldfrom') { found = true; return; }
    if (n.k === 'def' || n.k === 'class' || n.k === 'lambda') return;
    for (const v of Object.values(n)) if (v && typeof v === 'object') walk(v);
  };
  walk(body);
  return found;
}

// ======================================================================== generators, coroutines, asyncio

/** A running Python generator: wraps the JS iterator of the function body; time yields pass straight through. */
export class PyGenerator {
  constructor(interp, iter, name) { this.interp = interp; this.iter = iter; this.name = name; this.done = false; }
  *nextItem(send) {
    if (this.done) return { done: true, value: null };
    const fr = this.interp.frames;
    for (;;) {
      const base = fr.length;
      if (this.saved) { fr.push(...this.saved); this.saved = null; }
      const r = this.iter.next(send);
      send = undefined;
      if (r.done) { this.done = true; return { done: true, value: r.value }; }
      if (r.value && typeof r.value === 'object' && 'pyYield' in r.value) { this.saved = fr.splice(base); return { done: false, value: r.value.pyYield }; }
      yield r.value;   // a delay/tick from inside the generator body
    }
  }
  __repr__() { return `<generator object ${this.name}>`; }
}
PyGenerator.pyName = 'generator';

/** Result of calling an `async def` function; runs when awaited or scheduled as a task. */
export class Coroutine {
  constructor(iter, name) { this.iter = iter; this.name = name; this.started = false; }
  __repr__() { return `<coroutine object ${this.name}>`; }
}
export class Task {
  constructor(coro) { this.coro = coro; this.done = false; this.result = null; this.error = null; this.wake = 0; this.waitingOn = null; this.cancelled = false; }
  cancel() { this.done = true; this.cancelled = true; return true; }
  __repr__() { return `<Task ${this.coro.name}>`; }
}
export class AsyncSleep { constructor(ms) { this.ms = ms; } }
export class Gather { constructor(tasks) { this.tasks = tasks; } }

/** Cooperative asyncio scheduler: tasks interleave whenever one awaits asyncio.sleep(). */
export class EventLoop {
  constructor(now) { this.now = now; this.tasks = []; }
  spawn(c) {
    if (c instanceof Task) return c;
    if (!(c instanceof Coroutine)) throw new PyException(EXC.TypeError, `a coroutine was expected, got ${typeName(c)}`);
    if (c.started) throw new PyException(EXC.RuntimeError, 'coroutine already started');
    c.started = true;
    const t = new Task(c);
    this.tasks.push(t);
    return t;
  }
  *runUntil(main) {
    for (;;) {
      if (main.done) { if (main.error) throw main.error; return main.result; }
      let ran = false;
      for (const t of [...this.tasks]) {
        if (t.done || t.wake > this.now() + 1e-9) continue;
        if (t.waitingOn && !t.waitingOn.every((w) => w.done)) continue;
        t.waitingOn = null;
        t.wake = 0;
        ran = true;
        for (;;) {
          const r = t.coro.iter.next();
          if (r.done) { t.done = true; t.result = r.value ?? null; break; }
          const y = r.value;
          if (y && y.asleep !== undefined) { t.wake = this.now() + y.asleep; break; }
          if (y && y.asyncWait) { t.waitingOn = y.asyncWait; break; }
          yield y;   // blocking work inside a task (time.sleep, busy loops) holds up every task, like on the board
        }
      }
      this.tasks = this.tasks.filter((t) => !t.done);
      if (main.done) continue;
      if (!ran) {
        const wakes = this.tasks.filter((t) => !t.waitingOn).map((t) => t.wake);
        const nextWake = wakes.length ? Math.min(...wakes) : this.now() + 10;
        yield { delay: Math.max(0.05, nextWake - this.now()) };
      }
    }
  }
}

/** Drive a generator that must not wait (property getters etc.). The debugger never pauses inside one. */
let SYNC = 0;
function runSync(gen, what) {
  SYNC++;
  try {
    for (;;) {
      const r = gen.next();
      if (r.done) return r.value;
      if (r.value?.delay) throw new PyException(EXC.RuntimeError, `${what} cannot sleep`);
    }
  } finally { SYNC--; }
}

/** Remove a call frame (not always the last one: a suspended generator's frame is taken off separately). */
function dropFrame(frames, f) { const i = frames.lastIndexOf(f); if (i >= 0) frames.splice(i, 1); }
const isCode = (v) => typeof v === 'function' || v?.kind === 'func' || v instanceof PyClass || (v && typeof v === 'object' && v.__module);
const PY_PURE = new Set(['len', 'abs', 'min', 'max', 'round', 'int', 'float', 'str', 'bool', 'sum', 'sorted', 'list', 'tuple', 'repr', 'type', 'isinstance', 'range', 'hex', 'bin', 'oct', 'ord', 'chr', 'any', 'all', 'dict', 'set', 'reversed', 'enumerate', 'zip', 'divmod', 'pow', 'format']);
const PY_PURE_METHODS = new Set(['get', 'keys', 'values', 'items', 'count', 'index', 'find', 'upper', 'lower', 'strip', 'split', 'startswith', 'endswith', 'format', 'copy', 'value', 'is_pressed', 'is_lit', 'is_active']);
function pyCheckPure(e) {
  const bad = (what) => { throw new CodeError(`${what} would change the program's state; watches and conditions are read-only (use the Debug console to change values)`, 1, 1, 'Debugger'); };
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.k === 'call') {
      const f = n.fn;
      const name = f?.k === 'name' ? f.id : f?.k === 'attr' ? f.name : '';
      if (f?.k === 'attr' ? !PY_PURE_METHODS.has(name) : !PY_PURE.has(name)) bad(`Calling ${name || 'a function'}()`);
    }
    if (n.k === 'yield' || n.k === 'yieldfrom' || n.k === 'await' || n.k === 'lambda') bad(`"${n.k}"`);
    for (const [k, v] of Object.entries(n)) if (k !== 'line' && k !== 'col' && v && typeof v === 'object') walk(v);
  };
  walk(e);
}

class PyProperty {
  constructor(fget, fset = null) { this.fget = fget; this.fset = fset; }
}
class StaticMethod { constructor(fn) { this.fn = fn; } }
class SuperProxy { constructor(cls, self) { this.cls = cls; this.self = self; } }
class ClassMethod { constructor(fn) { this.fn = fn; } }

function collectGlobals(body) {
  const out = new Set();
  const walk = (stmts) => {
    for (const s of stmts) {
      if (s.k === 'global') s.names.forEach((n) => out.add(n));
      for (const k of ['body', 'orelse', 'fin']) if (Array.isArray(s[k]) && s.k !== 'def' && s.k !== 'class') walk(s[k]);
      if (s.handlers) s.handlers.forEach((h) => walk(h.body));
    }
  };
  walk(body);
  return out;
}

// ======================================================================== containers

export class PyRange {
  constructor(start, stop, step) { this.start = start; this.stop = stop; this.step = step; }
  get length() { return Math.max(0, Math.ceil((this.stop - this.start) / this.step)); }
  *[Symbol.iterator]() { for (let i = this.start; this.step > 0 ? i < this.stop : i > this.stop; i += this.step) yield i; }
  __getitem__(i) { const n = this.length; const k = i < 0 ? n + i : i; return this.start + k * this.step; }
  __repr__() { return this.step === 1 ? `range(${this.start}, ${this.stop})` : `range(${this.start}, ${this.stop}, ${this.step})`; }
}
class PySet extends Set { __repr__() { return this.size ? `{${[...this].map(repr).join(', ')}}` : 'set()'; } }
class PyIter { constructor(items) { this.items = items; this.i = 0; } }

const STR_METHODS = {
  upper(s) { return s.toUpperCase(); },
  lower(s) { return s.toLowerCase(); },
  strip(s, c) { return c ? s.replace(new RegExp(`^[${esc(c)}]+|[${esc(c)}]+$`, 'g'), '') : s.trim(); },
  lstrip(s, c) { return c ? s.replace(new RegExp(`^[${esc(c)}]+`), '') : s.trimStart(); },
  rstrip(s, c) { return c ? s.replace(new RegExp(`[${esc(c)}]+$`), '') : s.trimEnd(); },
  split(s, sep, max) {
    let parts = sep === undefined || sep === null ? s.trim().split(/\s+/).filter(Boolean) : s.split(sep);
    if (max !== undefined && max >= 0 && parts.length > max + 1) parts = [...parts.slice(0, max), parts.slice(max).join(sep ?? ' ')];
    return parts;
  },
  join(s, items) { return [...items].map((x) => { if (typeof x !== 'string') this.raise('TypeError', `sequence item: expected str instance, ${typeName(x)} found`); return x; }).join(s); },
  replace(s, a, b) { return s.split(a).join(b); },
  startswith(s, p) { return s.startsWith(p); },
  endswith(s, p) { return s.endsWith(p); },
  find(s, sub) { return s.indexOf(sub); },
  rfind(s, sub) { return s.lastIndexOf(sub); },
  index(s, sub) { const i = s.indexOf(sub); if (i < 0) this.raise('ValueError', 'substring not found'); return i; },
  count(s, sub) { return sub ? s.split(sub).length - 1 : s.length + 1; },
  isdigit(s) { return /^\d+$/.test(s); },
  isalpha(s) { return /^[A-Za-z]+$/.test(s); },
  isalnum(s) { return /^[A-Za-z0-9]+$/.test(s); },
  isspace(s) { return /^\s+$/.test(s); },
  isupper(s) { return s.toUpperCase() === s && /[A-Z]/.test(s); },
  islower(s) { return s.toLowerCase() === s && /[a-z]/.test(s); },
  capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(); },
  title(s) { return s.replace(/\b\w/g, (c) => c.toUpperCase()); },
  center(s, w, f = ' ') { const pad = Math.max(0, w - s.length); return f.repeat(Math.floor(pad / 2)) + s + f.repeat(Math.ceil(pad / 2)); },
  ljust(s, w, f = ' ') { return s.padEnd(w, f); },
  rjust(s, w, f = ' ') { return s.padStart(w, f); },
  zfill(s, w) { return s.padStart(w, '0'); },
  encode(s) { return s; },
  decode(s) { return s; },
  format(s, ...args) {
    let auto = 0;
    return s.replace(/\{\{|\}\}|\{([^{}:!]*)(?:!([rs]))?(?::([^{}]*))?\}/g, (all, field, conv, spec) => {
      if (all === '{{') return '{';
      if (all === '}}') return '}';
      const v = field === '' ? args[auto++] : /^\d+$/.test(field) ? args[+field] : undefined;
      return conv === 'r' ? repr(v) : formatSpec(v, spec || '');
    });
  },
};
const esc = (c) => c.replace(/[\]\\^-]/g, '\\$&');

const LIST_METHODS = {
  *append(l, [x]) { l.push(x); return null; },
  *extend(l, [x]) { l.push(...(yield* this.iterate(x))); return null; },
  *insert(l, [i, x]) { l.splice(i < 0 ? Math.max(0, l.length + i) : i, 0, x); return null; },
  *pop(l, [i]) {
    if (!l.length) this.raise('IndexError', 'pop from empty list');
    const k = i === undefined ? l.length - 1 : i < 0 ? l.length + i : i;
    return l.splice(k, 1)[0];
  },
  *remove(l, [x]) { const i = l.findIndex((y) => this.equals(x, y)); if (i < 0) this.raise('ValueError', 'list.remove(x): x not in list'); l.splice(i, 1); return null; },
  *index(l, [x]) { const i = l.findIndex((y) => this.equals(x, y)); if (i < 0) this.raise('ValueError', `${repr(x)} is not in list`); return i; },
  *count(l, [x]) { return l.filter((y) => this.equals(x, y)).length; },
  *clear(l) { l.length = 0; return null; },
  *reverse(l) { l.reverse(); return null; },
  *copy(l) { return [...l]; },
  *sort(l, args, kw) {
    const key = kw?.get('key');
    const keys = [];
    for (const it of l) keys.push(key ? yield* this.call(key, [it]) : it);
    const idx = l.map((_, i) => i).sort((a, b) => this.compare(keys[a], keys[b]));
    const sorted = idx.map((i) => l[i]);
    if (truthy(kw?.get('reverse'))) sorted.reverse();
    l.splice(0, l.length, ...sorted);
    return null;
  },
};

const DICT_METHODS = {
  get(m, k, d = null) { const kk = this.key(k); return m.has(kk) ? m.get(kk) : d; },
  keys(m) { return [...m.keys()]; },
  values(m) { return [...m.values()]; },
  items(m) { return [...m].map(([k, v]) => tuple([k, v])); },
  pop(m, k, d) { const kk = this.key(k); if (m.has(kk)) { const v = m.get(kk); m.delete(kk); return v; } if (d !== undefined) return d; this.raise('KeyError', repr(k)); },
  setdefault(m, k, d = null) { const kk = this.key(k); if (!m.has(kk)) m.set(kk, d); return m.get(kk); },
  update(m, o) { for (const [k, v] of o) m.set(k, v); return null; },
  clear(m) { m.clear(); return null; },
  copy(m) { return new Map(m); },
};
const SET_METHODS = {
  add(s, x) { s.add(this.key(x)); return null; },
  remove(s, x) { if (!s.delete(this.key(x))) this.raise('KeyError', repr(x)); return null; },
  discard(s, x) { s.delete(this.key(x)); return null; },
  clear(s) { s.clear(); return null; },
};

// Names used by `isinstance(x, int)` etc.
export const TYPE_NAMES = ['int', 'float', 'str', 'list', 'tuple', 'dict', 'bool', 'set'];
