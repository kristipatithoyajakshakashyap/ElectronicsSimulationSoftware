// Parser for Arduino C++: functions (overloads, defaults, templates), structs/classes (fields, methods, constructors
// with initializer lists, inheritance, virtual methods, operators, static members), enums (incl. enum class),
// typedef/using, namespaces, lambdas, references and pointers, range-for, static locals, new/delete.
import { CodeError } from './lexer.js';

const QUALS = new Set(['const', 'static', 'volatile', 'unsigned', 'signed', 'long', 'short', 'inline', 'extern', 'constexpr', 'mutable',
  'virtual', 'explicit', 'register', 'PROGMEM', 'IRAM_ATTR', 'ICACHE_RAM_ATTR', 'friend', 'typename', 'struct', 'class', 'enum']);
const BASE = new Set(['void', 'bool', 'boolean', 'char', 'byte', 'word', 'short', 'int', 'long', 'float', 'double', 'size_t', 'String', 'string',
  'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t', 'int8_t', 'int16_t', 'int32_t', 'int64_t', 'auto', 'unsigned', 'signed',
  'uint_fast8_t', 'uint_least8_t', 'int_fast8_t', 'ssize_t', 'uintptr_t', 'intptr_t', 'ptrdiff_t', 'wchar_t', 'char16_t', 'char32_t']);
const NOT_TYPE_AFTER = new Set(['return', 'if', 'while', 'for', 'switch', 'case', 'else', 'do', 'break', 'continue', 'goto', 'delete', 'new', 'sizeof', 'throw', 'true', 'false', 'nullptr', 'NULL', 'this']);

/** Normalize type words to a kind. */
export function kindOf(words, { intBits = 16 } = {}) {
  const w = new Set(words);
  const int = intBits === 32 ? 'i32' : 'i16', uint = intBits === 32 ? 'u32' : 'u16';
  if (w.has('void')) return 'void';
  if (w.has('auto')) return 'auto';
  if (w.has('String') || w.has('string')) return 'str';
  if (w.has('float')) return 'f';
  if (w.has('double')) return intBits === 32 ? 'd' : 'f';
  if (w.has('bool') || w.has('boolean')) return 'bool';
  if (w.has('uint8_t') || w.has('byte') || w.has('uint_fast8_t') || w.has('uint_least8_t') || (w.has('char') && w.has('unsigned'))) return 'u8';
  if (w.has('int8_t') || w.has('int_fast8_t') || (w.has('char') && w.has('signed'))) return 'i8';
  if (w.has('char') || w.has('wchar_t')) return 'char';
  if (w.has('uint16_t') || w.has('word') || w.has('char16_t')) return 'u16';
  if (w.has('int16_t')) return 'i16';
  if (w.has('uint32_t') || w.has('char32_t') || w.has('uintptr_t')) return 'u32';
  if (w.has('size_t')) return uint === 'u32' || intBits === 32 ? 'u32' : 'u16';
  if (w.has('int32_t') || w.has('ssize_t') || w.has('intptr_t') || w.has('ptrdiff_t')) return 'i32';
  if (w.has('int64_t')) return 'i64';
  if (w.has('uint64_t')) return 'u64';
  if (w.has('short')) return w.has('unsigned') ? 'u16' : 'i16';
  const longs = words.filter((x) => x === 'long').length;
  if (longs >= 2) return w.has('unsigned') ? 'u64' : 'i64';
  if (longs === 1) return w.has('unsigned') ? 'u32' : 'i32';
  return w.has('unsigned') ? uint : int;
}

export function parseProgram(tokens, { intBits = 16, libClasses = [], exprOnly = false, types = null } = {}) {
  let p = 0;
  const peek = (k = 0) => tokens[Math.min(p + k, tokens.length - 1)];
  const next = () => tokens[p++];
  const is = (v, k = 0) => { const t = peek(k); return (t.type === 'op' || t.type === 'id') && t.value === v; };
  const accept = (v) => (is(v) ? next() : null);
  const fail = (msg, t = peek()) => { throw new CodeError(msg, t.line, t.col, 'Compile error'); };
  const expect = (v, what) => {
    if (is(v)) return next();
    const t = peek();
    const got = t.type === 'eof' ? 'end of code' : `"${t.value}"`;
    // A missing ";" belongs to the end of the previous line, like the Arduino IDE reports it.
    const at = t.type === 'eof' || v === ';' ? tokens[Math.max(0, p - 1)] : t;
    return fail(what || `expected "${v}" before ${got}`, at);
  };
  const ident = (what = 'a name') => {
    const t = peek();
    if (t.type !== 'id') fail(`expected ${what} before ${t.type === 'eof' ? 'end of code' : `"${t.value}"`}`);
    return next().value;
  };

  const program = { globals: [], functions: new Map(), classes: new Map(), enums: new Map(), consts: new Map(), aliases: new Map(), templates: new Set(), intBits };
  const userTypes = new Set();          // struct/class/enum/typedef names
  const libTypes = new Set(libClasses);
  const tparams = [];                   // stack of Sets of template parameter names
  const isTParam = (name) => tparams.some((s) => s.has(name));
  const isTypeName = (name) => BASE.has(name) || userTypes.has(name) || libTypes.has(name) || isTParam(name) || program.aliases.has(name);

  /** Does a type start here? `loose` also accepts an unknown identifier followed by a declarator (library classes). */
  function isTypeStart(k = 0, loose = false) {
    const t = peek(k);
    if (t.type !== 'id') return false;
    if (QUALS.has(t.value) && t.value !== 'struct' && t.value !== 'class' && t.value !== 'enum') return true;
    if (t.value === 'std' && is('::', k + 1)) return isTypeStart(k + 2, true) || ['string', 'vector', 'array', 'function', 'pair', 'map'].includes(peek(k + 2).value);
    if (isTypeName(t.value)) {
      // `Foo::bar(...)` is a qualified call/definition, not a declaration of type Foo — unless it is a constructor definition.
      if (is('::', k + 1) && (userTypes.has(t.value))) return false;
      return true;
    }
    if (!loose || NOT_TYPE_AFTER.has(t.value)) return false;
    // Unknown identifier used as a type: `Foo bar;`, `Foo bar(1)`, `Foo *bar`, `Foo<int> x`
    const n = peek(k + 1);
    if (n.type === 'id' && !NOT_TYPE_AFTER.has(n.value)) {
      const a = peek(k + 2);
      return a.type === 'op' && [';', '=', '(', '[', ',', '{'].includes(a.value);
    }
    return false;
  }

  // ------------------------------------------------------------ types
  function templateArgs() {
    // < T1, T2 > after a template name; returns type list (numbers allowed for non-type params).
    expect('<');
    const args = [];
    let depth = 0;
    while (!(is('>') && depth === 0) && !is('>>')) {
      if (isTypeStart(0, true)) args.push(parseType());
      else { args.push({ k: 'const', expr: assignmentNoGt() }); }
      if (!accept(',')) break;
      if (peek().type === 'eof') break;
    }
    if (is('>>')) {
      // Split ">>" into two ">" tokens.
      const t = next();
      tokens.splice(p, 0, { ...t, value: '>' });
    } else expect('>');
    return args;
  }

  function parseType({ allowNone = false } = {}) {
    const words = [];
    let cls = null, targs = null, isConst = false, isStatic = false, isVirtual = false, isConstexpr = false;
    for (;;) {
      const t = peek();
      if (t.type !== 'id') break;
      if (t.value === 'const' || t.value === 'constexpr') { isConst = true; if (t.value === 'constexpr') isConstexpr = true; next(); continue; }
      if (t.value === 'static') { isStatic = true; next(); continue; }
      if (t.value === 'virtual') { isVirtual = true; next(); continue; }
      if (['volatile', 'inline', 'extern', 'mutable', 'explicit', 'register', 'PROGMEM', 'IRAM_ATTR', 'ICACHE_RAM_ATTR', 'typename', 'struct', 'class', 'enum', 'friend'].includes(t.value)) { next(); continue; }
      if (t.value === 'std' && is('::', 1)) { next(); next(); continue; }
      if (['unsigned', 'signed', 'long', 'short'].includes(t.value)) { words.push(next().value); continue; }
      if (cls || (words.length && !['unsigned', 'signed', 'long', 'short'].includes(words[words.length - 1]))) break;
      if (BASE.has(t.value)) { words.push(next().value); continue; }
      if (program.aliases.has(t.value)) { const a = program.aliases.get(t.value); next(); return finishType({ ...a, isConst: a.isConst || isConst, isStatic }); }
      if (isTParam(t.value)) { next(); cls = { tparam: t.value }; continue; }
      if (userTypes.has(t.value) || libTypes.has(t.value) || (!words.length && ['vector', 'array', 'function', 'pair'].includes(t.value) && is('<', 1)) || (!words.length && t.type === 'id' && isTypeStart(0, true))) {
        next();
        cls = { name: t.value };
        // Nested names: Outer::Inner
        while (is('::') && peek(1).type === 'id' && userTypes.has(peek(1).value)) { next(); cls.name = next().value; }
        if (is('<')) targs = templateArgs();
        continue;
      }
      break;
    }
    if (!words.length && !cls) {
      if (allowNone) return null;
      fail(`expected a type before "${peek().value}"`);
    }
    let k;
    if (cls?.tparam) k = `T:${cls.tparam}`;
    else if (cls) {
      const n = cls.name;
      if (program.enums.has(n)) k = intBits === 32 ? 'i32' : 'i16';
      else if (program.classes.has(n) || userTypes.has(n)) k = `S:${n}`;
      else if (['vector', 'array'].includes(n)) k = 'vec';
      else if (n === 'function') k = 'fn';
      else if (n === 'pair') k = 'pair';
      else k = `L:${n}`;
    } else k = kindOf(words, { intBits });
    return finishType({ k, isConst, isStatic, isVirtual, isConstexpr, targs, words });
  }

  function finishType(t) {
    let ptr = 0, ref = false;
    for (;;) {
      if (accept('*')) { ptr++; continue; }
      if (accept('&') || accept('&&')) { ref = true; continue; }
      if (is('const') || is('volatile')) { next(); continue; }
      break;
    }
    return { ...t, ptr: (t.ptr || 0) + ptr, ref: t.ref || ref };
  }

  // ------------------------------------------------------------ expressions
  const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);
  const BIN = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '<=', '>', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
  let noGt = false;   // inside template arguments '>' closes the list

  function expression() {
    let e = assignment();
    while (is(',')) { const line = next().line; e = { k: 'comma', l: e, r: assignment(), line }; }
    return e;
  }
  function assignmentNoGt() { const s = noGt; noGt = true; const e = assignment(); noGt = s; return e; }
  function assignment() {
    const left = ternary();
    const t = peek();
    if (t.type === 'op' && ASSIGN.has(t.value)) {
      next();
      return { k: 'assign', op: t.value, target: left, value: is('{') ? primary() : assignment(), line: t.line, col: t.col };
    }
    return left;
  }
  function ternary() {
    const test = binary(0);
    if (is('?')) {
      const line = next().line;
      const cons = assignment();
      expect(':', 'expected ":" in the ?: expression');
      return { k: 'ternary', test, cons, alt: assignment(), line };
    }
    return test;
  }
  function binary(level) {
    if (level >= BIN.length) return unary();
    let left = binary(level + 1);
    while (peek().type === 'op' && BIN[level].includes(peek().value) && !(noGt && (peek().value === '>' || peek().value === '>>'))) {
      const t = next();
      const right = binary(level + 1);
      left = { k: t.value === '&&' || t.value === '||' ? 'logical' : 'binary', op: t.value, l: left, r: right, line: t.line, col: t.col };
    }
    return left;
  }
  function unary() {
    const t = peek();
    if (t.type === 'op') {
      if (['!', '-', '+', '~'].includes(t.value)) { next(); return { k: 'unary', op: t.value, arg: unary(), line: t.line }; }
      if (t.value === '++' || t.value === '--') { next(); return { k: 'update', op: t.value, prefix: true, arg: unary(), line: t.line }; }
      if (t.value === '&') { next(); return { k: 'addr', arg: unary(), line: t.line }; }
      if (t.value === '*') { next(); return { k: 'deref', arg: unary(), line: t.line }; }
      // C-style cast: (type) expr
      if (t.value === '(' && isTypeStart(1) && !(peek(1).type === 'id' && userTypes.has(peek(1).value) && is('(', 2))) {
        const save = p;
        next();
        const type = parseType({ allowNone: true });
        if (type && is(')')) {
          next();
          const n = peek();
          if (n.type !== 'op' || ['(', '-', '+', '!', '~', '*', '&', '++', '--'].includes(n.value)) return { k: 'cast', type, arg: unary(), line: t.line };
        }
        p = save;
      }
    }
    if (t.type === 'id') {
      if (t.value === 'sizeof') {
        next();
        if (is('(') && isTypeStart(1, true) && !(peek(1).type === 'id' && !isTypeName(peek(1).value) && !is(')', 2) && false)) {
          const save = p;
          next();
          const type = parseType({ allowNone: true });
          if (type && accept(')')) return { k: 'sizeof', type, line: t.line };
          p = save;
        }
        return { k: 'sizeof', arg: unary(), line: t.line };
      }
      if (t.value === 'new') {
        next();
        const type = parseType();
        if (accept('[')) { const n = expression(); expect(']'); return { k: 'new', type, count: n, line: t.line }; }
        let args = [];
        if (accept('(')) { if (!is(')')) do { args.push(assignment()); } while (accept(',')); expect(')'); }
        else if (is('{')) args = primary().items;
        return { k: 'new', type, args, line: t.line };
      }
      if (t.value === 'delete') {
        next();
        if (accept('[')) expect(']');
        return { k: 'delete', arg: unary(), line: t.line };
      }
      if (['static_cast', 'reinterpret_cast', 'const_cast', 'dynamic_cast'].includes(t.value)) {
        next();
        expect('<');
        const s = noGt; noGt = true;
        const type = parseType();
        noGt = s;
        expect('>');
        expect('(');
        const arg = expression();
        expect(')');
        return { k: 'cast', type, arg, line: t.line };
      }
    }
    return postfix(primary());
  }
  function callArgs() {
    const args = [];
    if (!is(')')) do { args.push(is('{') ? primary() : assignment()); } while (accept(','));
    expect(')', 'expected ")" to close the function call');
    return args;
  }
  function postfix(e) {
    for (;;) {
      const t = peek();
      if (is('(')) { next(); e = { k: 'call', callee: e, args: callArgs(), line: t.line, col: t.col }; }
      else if (is('[')) { next(); const idx = expression(); expect(']'); e = { k: 'index', obj: e, idx, line: t.line }; }
      else if (is('.') || is('->')) {
        next();
        let prop;
        if (is('~')) { next(); prop = `~${ident()}`; } else prop = ident('a member name');
        // Library member templates: ArduinoJson's doc["x"].as<float>() / .is<int>().
        let targs = null;
        if (is('<') && (program.templates.has(prop) || ((prop === 'as' || prop === 'is' || prop === 'to') && isTypeStart(1, true)))) targs = templateArgs();
        e = { k: 'member', obj: e, prop, arrow: t.value === '->', line: t.line, col: t.col, ...(targs ? { targs } : {}) };
      } else if (is('++') || is('--')) { next(); e = { k: 'update', op: t.value, prefix: false, arg: e, line: t.line }; }
      else return e;
    }
  }
  function lambda() {
    const t = expect('[');
    const caps = [];
    while (!is(']')) { const c = next(); caps.push(c.value); }
    next();
    const params = is('(') ? paramList() : [];
    while (is('mutable') || is('constexpr') || is('noexcept')) next();
    let ret = null;
    if (accept('->')) ret = parseType();
    const body = block();
    return { k: 'lambda', caps, params, ret, body, line: t.line };
  }
  function primary() {
    const t = peek();
    if (t.type === 'num') { next(); return { k: 'num', v: t.value, float: t.float, unsigned: t.unsigned, long: t.long, line: t.line }; }
    if (t.type === 'char') { next(); return { k: 'char', v: t.value, line: t.line }; }
    if (t.type === 'str') {
      // Adjacent string literals are one string ("abc" "def" == "abcdef"), across lines too.
      next();
      let v = t.value;
      while (peek().type === 'str') v += next().value;
      return { k: 'str', v, line: t.line };
    }
    if (is('[')) return lambda();
    if (t.type === 'id') {
      next();
      if (t.value === 'true' || t.value === 'false') return { k: 'bool', v: t.value === 'true' ? 1 : 0, line: t.line };
      if (t.value === 'nullptr') return { k: 'null', line: t.line };
      if (t.value === 'this') return { k: 'this', line: t.line };
      let name = t.value;
      if (name === 'std' && is('::')) { next(); name = ident(); }
      while (is('::') && peek(1).type === 'id') { next(); name += `::${next().value}`; }
      if (is('::') && is('~', 1)) { next(); next(); name += `::~${ident()}`; }
      // Template arguments on a call: max<int>(a, b)
      if (is('<') && (program.templates.has(name) || ['min', 'max', 'constrain', 'abs'].includes(name)) && !noGt) {
        const save = p;
        try { const targs = templateArgs(); if (is('(')) return { k: 'id', name, targs, line: t.line, col: t.col }; } catch { /* not template args */ }
        p = save;
      }
      // Brace construction of a user type: Point{1, 2}
      if (is('{') && (userTypes.has(name) || BASE.has(name))) { const list = primary(); return { k: 'call', callee: { k: 'id', name, line: t.line }, args: list.items, brace: true, line: t.line }; }
      return { k: 'id', name, line: t.line, col: t.col };
    }
    if (is('(')) {
      next();
      const e = expression();
      expect(')', 'expected ")"');
      return e;
    }
    if (is('{')) {
      next();
      const items = [];
      if (!is('}')) do { if (is('}')) break; items.push(is('{') ? primary() : assignment()); } while (accept(','));
      expect('}');
      return { k: 'list', items, line: t.line };
    }
    return fail(t.type === 'eof' ? 'unexpected end of code' : `expected an expression before "${t.value}"`);
  }

  // ------------------------------------------------------------ declarations
  function paramList() {
    expect('(');
    const params = [];
    if (is('void') && is(')', 1)) next();
    if (!is(')')) do {
      if (accept('...')) { params.push({ name: '...', variadic: true }); break; }
      const type = parseType();
      let name = `_${params.length}`;
      // function pointer parameter: void (*cb)(int)
      if (is('(') && is('*', 1)) { next(); next(); name = ident(); expect(')'); paramList(); params.push({ name, type: { k: 'fn', ptr: 0 }, def: null }); continue; }
      if (peek().type === 'id' && !is(',') && !is(')')) name = next().value;
      let isArray = false;
      const dims = [];
      while (accept('[')) { dims.push(is(']') ? null : expression()); expect(']'); isArray = true; }
      let def = null;
      if (accept('=')) def = assignment();
      params.push({ name, type: isArray ? { ...type, ptr: type.ptr + 1, arrayParam: true } : type, isArray, def });
    } while (accept(','));
    expect(')', 'expected ")" after the parameters');
    return params;
  }

  /** After type: declarators of a variable declaration (ends with ';'). */
  function declarators(type, firstName, line, { requireSemi = true } = {}) {
    const items = [];
    let name = firstName;
    for (;;) {
      let t = type;
      const dims = [];
      while (accept('[')) { dims.push(is(']') ? null : expression()); expect(']'); }
      let init = null, ctorArgs = null, brace = false;
      if (accept('=')) init = is('{') ? primary() : assignment();
      else if (is('(')) { next(); ctorArgs = callArgs(); }
      else if (is('{')) { init = primary(); brace = true; }
      items.push({ name, type: t, dims, init, ctorArgs, brace, line });
      if (!accept(',')) break;
      let ptr = 0;
      while (accept('*')) ptr++;
      const ref = !!accept('&');
      t = { ...type, ptr: type.ptr - (type.declPtr || 0) + ptr, ref: ref || false };
      name = ident('a variable name');
      type = t;
    }
    if (requireSemi) expect(';', 'expected ";" after the declaration');
    return { k: 'decl', items, line };
  }

  /** Parse `type name...` where name may be qualified and may be a function. Returns a statement/def. */
  function declOrFunction(type, line, { inClass = null } = {}) {
    // per-declarator pointer: `int *p`
    let ptr = 0;
    while (accept('*')) ptr++;
    const ref = !!accept('&');
    if (ptr || ref) type = { ...type, ptr: type.ptr + ptr, ref: type.ref || ref, declPtr: ptr };
    let name;
    if (is('operator')) { next(); name = `operator${operatorName()}`; }
    else if (is('(') && is('*', 1)) {
      // function pointer variable: void (*handler)(int) = f;
      next(); next(); name = ident(); expect(')'); paramList();
      return declarators({ k: 'fn', ptr: 0 }, name, line);
    } else name = ident('a name');
    let qual = null;
    while (is('::')) {
      next();
      qual = qual ? `${qual}::${name}` : name;
      if (is('operator')) { next(); name = `operator${operatorName()}`; } else if (accept('~')) name = `~${ident()}`; else name = ident();
    }
    const looksLikeFunction = is('(') && (is(')', 1) || isTypeStart(1, false) || (is('void', 1) && is(')', 2)) || (peek(1).type === 'id' && (userTypes.has(peek(1).value) || libTypes.has(peek(1).value)) && !is('(', 2)));
    if (is('(') && (looksLikeFunction || qual || inClass) && !(type.k.startsWith('L:') && !looksLikeFunction)) {
      const params = paramList();
      return functionRest({ name, qual, ret: type, params, line, inClass });
    }
    if (qual) {
      // static member definition: int Foo::count = 0;
      const d = declarators(type, name, line);
      d.items.forEach((it) => { it.staticOf = qual; });
      return d;
    }
    return declarators(type, name, line);
  }

  function operatorName() {
    if (accept('(')) { expect(')'); return '()'; }
    if (accept('[')) { expect(']'); return '[]'; }
    const t = next();
    if (t.type !== 'op' && t.type !== 'id') fail('expected an operator after "operator"', t);
    return t.value;
  }

  function functionRest({ name, qual, ret, params, line, inClass, isCtor = false, tps = null }) {
    let isConst = false, pure = false, inits = null, isDefault = false;
    for (;;) {
      if (accept('const')) { isConst = true; continue; }
      if (accept('override') || accept('final') || accept('noexcept') || accept('IRAM_ATTR')) continue;
      break;
    }
    if (accept('->')) ret = parseType();
    if (is('=') && peek(1).type === 'num' && peek(1).value === 0) { next(); next(); pure = true; }
    if (is('=') && (is('default', 1) || is('delete', 1))) { next(); next(); isDefault = true; }
    if (accept(':')) {
      inits = [];
      do {
        const n = ident('a member name');
        let args;
        if (is('{')) args = primary().items; else { expect('('); args = callArgs(); }
        inits.push({ name: n, args });
      } while (accept(','));
    }
    const fn = { name, qual, ret, params, line, isConst, pure, inits, isCtor, tparams: tps || [...(tparams[tparams.length - 1] || [])], body: null };
    if (accept(';')) { fn.proto = true; return { k: 'fndef', fn, inClass }; }
    fn.body = block();
    if (isDefault) fn.body = { k: 'block', body: [], line };
    return { k: 'fndef', fn, inClass };
  }

  function enumDef(line) {
    // after 'enum'
    const scoped = !!(accept('class') || accept('struct'));
    let name = peek().type === 'id' && !is('{') ? next().value : null;
    if (accept(':')) parseType();
    if (accept(';')) { if (name) userTypes.add(name); return null; }
    expect('{');
    const values = [];
    let v = 0;
    while (!is('}')) {
      const t = peek();
      const n = ident('an enum value');
      let expr = null;
      if (accept('=')) expr = assignment();
      values.push({ name: n, expr, line: t.line });
      if (!accept(',')) break;
    }
    expect('}');
    if (name) { userTypes.add(name); program.enums.set(name, { name, scoped, values }); }
    return { k: 'enum', name, scoped, values, line };
  }

  function classDef(kw, line, { tps = null } = {}) {
    // after 'struct' / 'class'
    const name = peek().type === 'id' && !is('{') && !is(':') ? next().value : `__anon${p}`;
    userTypes.add(name);
    if (accept(';')) return null;   // forward declaration
    const cls = { name, kind: kw, base: null, fields: [], methods: new Map(), ctors: [], dtor: null, statics: [], enums: [], line, tparams: tps };
    program.classes.set(name, cls);
    if (accept(':')) {
      do {
        accept('public'); accept('private'); accept('protected'); accept('virtual');
        const b = ident('a base class');
        if (is('<')) templateArgs();
        if (!cls.base) cls.base = b;
      } while (accept(','));
    }
    expect('{', `expected "{" to start the ${kw} body`);
    while (!is('}')) {
      const t = peek();
      if (t.type === 'eof') fail(`missing "}" to close ${kw} ${name}`, t);
      if ((is('public') || is('private') || is('protected')) && is(':', 1)) { next(); next(); continue; }
      if (accept(';')) continue;
      if (is('friend')) { while (!is(';')) next(); next(); continue; }
      if (is('using') || is('typedef')) { aliasDecl(); continue; }
      if (is('enum')) { next(); const e = enumDef(t.line); if (e) cls.enums.push(e); accept(';'); continue; }
      if ((is('struct') || is('class')) && peek(2).value === '{' || ((is('struct') || is('class')) && is('{', 1))) { const kw2 = next().value; classDef(kw2, t.line); accept(';'); continue; }
      if (is('template')) { next(); const tp = templateParams(); tparams.push(tp); const inner = classMember(cls, peek()); tparams.pop(); if (inner) inner.fn.tparams = [...tp]; continue; }
      classMember(cls, t);
    }
    expect('}');
    // `struct P { … } a, b;`
    if (peek().type === 'id') {
      const d = declarators({ k: `S:${name}`, ptr: 0 }, next().value, line);
      return { k: 'classdef', cls, decl: d };
    }
    expect(';', `expected ";" after the ${kw} definition`);
    return { k: 'classdef', cls };
  }

  function classMember(cls, t) {
    // constructor / destructor
    const isExplicit = accept('explicit');
    if (accept('virtual')) { /* virtual destructor/method */ }
    if (is('~') && is(cls.name, 1)) {
      next(); next();
      const params = paramList();
      const def = functionRest({ name: `~${cls.name}`, ret: { k: 'void', ptr: 0 }, params, line: t.line, inClass: cls });
      cls.dtor = def.fn;
      return def;
    }
    if (is(cls.name) && is('(', 1)) {
      next();
      const params = paramList();
      const def = functionRest({ name: cls.name, ret: { k: 'void', ptr: 0 }, params, line: t.line, inClass: cls, isCtor: true });
      def.fn.cls = cls.name;
      cls.ctors.push(def.fn);
      return def;
    }
    void isExplicit;
    const type = parseType();
    const r = declOrFunction(type, t.line, { inClass: cls });
    if (r.k === 'fndef') {
      r.fn.cls = cls.name;
      r.fn.isStatic = !!type.isStatic;
      r.fn.isVirtual = !!type.isVirtual;
      if (!cls.methods.has(r.fn.name)) cls.methods.set(r.fn.name, []);
      cls.methods.get(r.fn.name).push(r.fn);
      return r;
    }
    for (const it of r.items) {
      if (type.isStatic) cls.statics.push({ ...it, type: it.type });
      else cls.fields.push(it);
    }
    return null;
  }

  function templateParams() {
    expect('<');
    const set = new Set();
    while (!is('>')) {
      if (accept('typename') || accept('class')) { const n = ident(); set.add(n); if (accept('=')) parseType(); }
      else { parseType(); const n = ident(); set.add(n); if (accept('=')) assignmentNoGt(); }   // non-type parameter
      if (!accept(',')) break;
    }
    expect('>');
    return set;
  }

  function aliasDecl() {
    if (accept('typedef')) {
      if (is('struct') || is('class')) {
        const kw = next().value;
        const line = peek().line;
        // typedef struct { … } Name;
        const save = p;
        if (is('{') || (peek().type === 'id' && is('{', 1))) {
          const anonName = peek().type === 'id' && !is('{') ? null : true;
          const def = classDef(kw, line);
          if (def?.decl) {
            const alias = def.decl.items[0].name;
            program.classes.delete(def.cls.name);
            def.cls.name = alias;
            program.classes.set(alias, def.cls);
            userTypes.add(alias);
            def.decl = null;
            void anonName;
          }
          return def;
        }
        p = save;
      }
      if (is('enum')) {
        next();
        const e = enumDef(peek().line);
        const alias = ident();
        if (e) { userTypes.add(alias); program.enums.set(alias, e); }
        expect(';');
        return e;
      }
      const type = parseType();
      // typedef void (*Handler)(int);
      if (is('(') && is('*', 1)) { next(); next(); const n = ident(); expect(')'); paramList(); program.aliases.set(n, { k: 'fn', ptr: 0 }); userTypes.add(n); expect(';'); return null; }
      const n = ident('a type name');
      while (accept('[')) { if (!is(']')) expression(); expect(']'); }
      program.aliases.set(n, type);
      userTypes.add(n);
      expect(';');
      return null;
    }
    expect('using');
    if (accept('namespace')) { ident(); while (accept('::')) ident(); expect(';'); return null; }
    const n = ident();
    if (accept('=')) {
      const type = parseType();
      program.aliases.set(n, type);
      userTypes.add(n);
    } else { while (accept('::')) ident(); }
    expect(';');
    return null;
  }

  // ------------------------------------------------------------ statements
  function statement() {
    const t = peek();
    if (is('{')) return block();
    if (is(';')) { next(); return { k: 'empty', line: t.line }; }
    if (t.type === 'id') {
      switch (t.value) {
        case 'if': {
          next(); expect('(', 'expected "(" after if');
          const test = condition(); expect(')', 'expected ")" after the if condition');
          const cons = statement();
          const alt = accept('else') ? statement() : null;
          return { k: 'if', test, cons, alt, line: t.line };
        }
        case 'while': {
          next(); expect('('); const test = condition(); expect(')');
          return { k: 'while', test, body: statement(), line: t.line };
        }
        case 'do': {
          next(); const body = statement();
          expect('while', 'expected "while" after do { … }'); expect('('); const test = expression(); expect(')'); expect(';');
          return { k: 'dowhile', test, body, line: t.line };
        }
        case 'for': {
          next(); expect('(', 'expected "(" after for');
          // range-for: for (auto x : arr) / for (int &x : arr)
          if (isTypeStart(0, true)) {
            const save = p;
            const type = parseType();
            let ref = type.ref;
            if (accept('&')) ref = true;
            if (peek().type === 'id' && is(':', 1)) {
              const name = next().value; next();
              const iter = expression();
              expect(')');
              return { k: 'rangefor', type: { ...type, ref }, name, iter, body: statement(), line: t.line };
            }
            p = save;
          }
          let init = null;
          if (!is(';')) {
            if (isTypeStart(0, true)) { const ty = parseType(); init = declOrFunction(ty, t.line); }
            else { init = { k: 'expr', e: expression(), line: t.line }; expect(';'); }
          } else next();
          const test = is(';') ? null : expression();
          expect(';', 'expected ";" in the for statement');
          const update = is(')') ? null : expression();
          expect(')', 'expected ")" to close the for statement');
          return { k: 'for', init, test, update, body: statement(), line: t.line };
        }
        case 'switch': {
          next(); expect('('); const disc = expression(); expect(')'); expect('{');
          const cases = [];
          while (!is('}')) {
            let test = null;
            const ct = peek();
            if (accept('case')) { test = ternary(); if (accept('...')) test = { k: 'range', lo: test, hi: ternary() }; }
            else if (!accept('default')) fail('expected "case" or "default" in switch');
            expect(':');
            const body = [];
            while (!is('case') && !is('default') && !is('}')) body.push(statement());
            cases.push({ test, body, line: ct.line });
          }
          expect('}');
          return { k: 'switch', disc, cases, line: t.line };
        }
        case 'break': next(); expect(';'); return { k: 'break', line: t.line };
        case 'continue': next(); expect(';'); return { k: 'continue', line: t.line };
        case 'return': {
          next();
          const arg = is(';') ? null : (is('{') ? primary() : expression());
          expect(';', 'expected ";" after return');
          return { k: 'return', arg, line: t.line };
        }
        case 'goto': fail('goto is not supported; use a loop or a function instead');
        // eslint-disable-next-line no-fallthrough
        case 'typedef': case 'using': aliasDecl(); return { k: 'empty', line: t.line };
        case 'enum': { next(); const e = enumDef(t.line); accept(';'); return e ? { k: 'enumdef', e, line: t.line } : { k: 'empty', line: t.line }; }
        case 'struct': case 'class':
          if (peek(1).type === 'id' && (is('{', 2) || is(':', 2)) || is('{', 1)) { next(); const d = classDef(t.value, t.line); return d?.decl || { k: 'empty', line: t.line }; }
          break;
        case 'throw': fail('exceptions (throw) are not available on Arduino boards');
        // eslint-disable-next-line no-fallthrough
        case 'try': fail('exceptions (try/catch) are not available on Arduino boards');
        default: break;
      }
      if (isTypeStart(0, true) && (t.value === 'std' || !(peek(1).type === 'op' && ['(', '.', '->', '[', '=', '++', '--', '::'].includes(peek(1).value) && !isTypeName(t.value)))) {
        // `Foo(1)` alone would be a call; `int(x)` too — but `Foo x(1)` is a declaration.
        if (!(isTypeName(t.value) && is('(', 1) && !QUALS.has(t.value))) {
          const ty = parseType();
          return declOrFunction(ty, t.line);
        }
      }
    }
    const e = expression();
    expect(';', 'expected ";" at the end of the statement');
    return { k: 'expr', e, line: t.line };
  }

  /** if/while condition, which may declare a variable: if (int x = f()) */
  function condition() {
    if (isTypeStart(0) && peek(1).type === 'id' && is('=', 2)) {
      const type = parseType();
      const name = ident();
      expect('=');
      return { k: 'condDecl', type, name, init: assignment(), line: peek().line };
    }
    return expression();
  }

  function block() {
    const t = expect('{');
    const body = [];
    while (!is('}')) {
      if (peek().type === 'eof') fail('missing "}" to close this block', t);
      body.push(statement());
    }
    next();
    return { k: 'block', body, line: t.line };
  }

  // ------------------------------------------------------------ top level
  function topLevel(endTok = null) {
    while (peek().type !== 'eof' && !(endTok && is(endTok))) {
      const t = peek();
      if (accept(';')) continue;
      if (is('namespace')) {
        next();
        if (peek().type === 'id') next();
        expect('{');
        topLevel('}');
        expect('}');
        continue;
      }
      if (is('extern') && is('"C"', 1)) { next(); next(); continue; }
      if (is('using') || is('typedef')) { const r = aliasDecl(); if (r?.k === 'classdef') program.globals.push(r); continue; }
      if (is('template')) {
        next();
        const tp = templateParams();
        tparams.push(tp);
        if (is('struct') || is('class')) { const kw = next().value; const d = classDef(kw, t.line, { tps: tp }); if (d) program.globals.push(d); }
        else {
          const type = parseType();
          const r = declOrFunction(type, t.line);
          if (r.k === 'fndef') { r.fn.tparams = [...tp]; addFunction(r.fn); program.templates.add(r.fn.name); }
        }
        tparams.pop();
        continue;
      }
      if (is('enum')) { next(); const e = enumDef(t.line); if (e) program.globals.push({ k: 'enumdef', e, line: t.line }); if (peek().type === 'id') program.globals.push(declarators({ k: intBits === 32 ? 'i32' : 'i16', ptr: 0 }, next().value, t.line)); else accept(';'); continue; }
      if ((is('struct') || is('class') || is('union')) && (is('{', 1) || (peek(1).type === 'id' && (is('{', 2) || is(':', 2) || is(';', 2))))) {
        const kw = next().value;
        const d = classDef(kw === 'union' ? 'struct' : kw, t.line);
        if (d) { program.globals.push(d); if (d.decl) program.globals.push(d.decl); }
        continue;
      }
      // Out-of-class constructor / destructor: Foo::Foo(...) : a(1) { } / Foo::~Foo() { }
      if (t.type === 'id' && userTypes.has(t.value) && is('::', 1) && (is(t.value, 2) || is('~', 2))) {
        const cls = next().value; next();
        const dtor = !!accept('~');
        ident();
        const params = paramList();
        const def = functionRest({ name: dtor ? `~${cls}` : cls, qual: cls, ret: { k: 'void', ptr: 0 }, params, line: t.line, isCtor: !dtor });
        def.fn.cls = cls;
        const c = program.classes.get(cls);
        if (c) { if (dtor) c.dtor = def.fn; else { c.ctors = c.ctors.filter((x) => !(x.proto && x.params.length === def.fn.params.length)); c.ctors.push(def.fn); } }
        continue;
      }
      if (!isTypeStart(0, true)) {
        if (t.type === 'id' && peek(1).type === 'id') fail(`"${t.value}" does not name a type (missing #include or a typo?)`);
        fail(t.type === 'id' ? `"${t.value}" does not name a type` : `expected a declaration before "${t.value}"`);
      }
      const type = parseType();
      const r = declOrFunction(type, t.line);
      if (r.k === 'fndef') {
        if (r.fn.qual) {
          const c = program.classes.get(r.fn.qual);
          if (!c) fail(`"${r.fn.qual}" has not been declared`, t);
          r.fn.cls = r.fn.qual;
          const list = c.methods.get(r.fn.name) || [];
          const i = list.findIndex((m) => m.proto && m.params.length === r.fn.params.length);
          if (i >= 0) { r.fn.isStatic = list[i].isStatic; r.fn.isVirtual = list[i].isVirtual; list[i] = r.fn; } else list.push(r.fn);
          c.methods.set(r.fn.name, list);
        } else addFunction(r.fn);
      } else program.globals.push(r);
    }
  }

  function addFunction(fn) {
    const list = program.functions.get(fn.name) || [];
    const sameSig = (a, b) => a.params.length === b.params.length && a.params.every((q, i) => q.type?.k === b.params[i].type?.k && (q.type?.ptr || 0) === (b.params[i].type?.ptr || 0));
    const i = list.findIndex((f) => sameSig(f, fn));
    if (i >= 0) {
      if (!list[i].proto && !fn.proto) fail(`redefinition of "${fn.name}(…)"`, { line: fn.line, col: 1 });
      if (!fn.proto) list[i] = fn;
    } else list.push(fn);
    program.functions.set(fn.name, list);
  }

  // The debugger's watch / condition expressions: one expression, parsed with the program's own type names.
  if (exprOnly) {
    for (const n of types || []) userTypes.add(n);
    const e = expression();
    if (peek().type !== 'eof') fail(`unexpected "${peek().value}" after the expression`);
    return e;
  }
  topLevel();
  program.userTypes = userTypes;
  return program;
}
