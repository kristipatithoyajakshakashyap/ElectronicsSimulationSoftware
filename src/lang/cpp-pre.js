// C/C++ preprocessor + lexer for Arduino sketches.
// Handles comments, line continuations, #include (recorded), #define (object- and function-like, # and ##),
// #undef, #if/#ifdef/#ifndef/#elif/#else/#endif with defined(), #error, #pragma. Produces tokens with source lines.
import { CodeError } from './lexer.js';

const PUNCT = [
  '>>=', '<<=', '...', '->*', '::', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=',
  '<<', '>>', '->', '##', '+', '-', '*', '/', '%', '=', '<', '>', '!', '~', '&', '|', '^', '?', ':', ';', ',', '.',
  '(', ')', '[', ']', '{', '}', '#',
];

const ESC = { n: '\n', t: '\t', r: '\r', 0: '\0', '\\': '\\', '"': '"', "'": "'", a: '\x07', b: '\b', f: '\f', v: '\v', '?': '?' };

/** Replace comments with spaces (keeping newlines so line numbers stay right). */
function stripComments(src) {
  let out = '';
  let i = 0, line = 1;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'") {
      const q = c;
      out += c; i++;
      while (i < src.length && src[i] !== q && src[i] !== '\n') {
        if (src[i] === '\\' && i + 1 < src.length) { out += src[i] + src[i + 1]; i += 2; continue; }
        out += src[i++];
      }
      if (i < src.length && src[i] === q) out += src[i++];
      continue;
    }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && src[i + 1] === '*') {
      const startLine = line;
      out += '  '; i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') { out += '\n'; line++; } else out += ' '; i++; }
      if (i >= src.length) throw new CodeError('Unterminated /* comment', startLine, 1, 'Compile error');
      out += '  '; i += 2;
      continue;
    }
    if (c === '\n') line++;
    out += c; i++;
  }
  return out;
}

/** Tokenize one logical source line. */
export function lexLine(text, line) {
  const toks = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const col = i + 1;
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') { i++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(text[i + 1] || ''))) {
      let m;
      let value, float = false, unsigned = false, long = 0;
      if ((m = text.slice(i).match(/^0[xX]([0-9a-fA-F']+)/))) { value = parseInt(m[1].replace(/'/g, ''), 16); i += m[0].length; }
      else if ((m = text.slice(i).match(/^0[bB]([01']+)/))) { value = parseInt(m[1].replace(/'/g, ''), 2); i += m[0].length; }
      else if ((m = text.slice(i).match(/^(\d[\d']*\.?[\d']*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/))) {
        const raw = m[1].replace(/'/g, '');
        float = /[.eE]/.test(raw);
        value = !float && /^0[0-7]+$/.test(raw) ? parseInt(raw, 8) : Number(raw);
        i += m[0].length;
      }
      while (/[uUlLfF]/.test(text[i] || '')) {
        const s = text[i].toLowerCase();
        if (s === 'f') float = true; else if (s === 'u') unsigned = true; else long++;
        i++;
      }
      if (/[A-Za-z_]/.test(text[i] || '')) throw new CodeError(`Invalid number suffix "${text.slice(i).match(/^\w+/)[0]}"`, line, col, 'Compile error');
      toks.push({ type: 'num', value, float, unsigned, long, line, col });
      continue;
    }
    if (c === '"' || (c === 'R' && text[i + 1] === '"')) {
      if (c === 'R') {
        const m = text.slice(i).match(/^R"([^(]*)\(([\s\S]*?)\)\1"/);
        if (!m) throw new CodeError('Bad raw string literal', line, col, 'Compile error');
        toks.push({ type: 'str', value: m[2], line, col });
        i += m[0].length;
        continue;
      }
      i++;
      let s = '';
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') {
          const e = text[i + 1];
          if (e === 'x') { const h = text.slice(i + 2).match(/^[0-9a-fA-F]{1,2}/)[0]; s += String.fromCharCode(parseInt(h, 16)); i += 2 + h.length; continue; }
          s += ESC[e] ?? e; i += 2; continue;
        }
        s += text[i++];
      }
      if (i >= text.length) throw new CodeError('Missing closing " on this line', line, col, 'Compile error');
      i++;
      const prev = toks[toks.length - 1];
      if (prev?.type === 'str') prev.value += s; else toks.push({ type: 'str', value: s, line, col });
      continue;
    }
    if (c === "'") {
      i++;
      let ch = text[i];
      if (ch === '\\') {
        const e = text[i + 1];
        if (e === 'x') { const h = text.slice(i + 2).match(/^[0-9a-fA-F]{1,2}/)[0]; ch = String.fromCharCode(parseInt(h, 16)); i += 2 + h.length; }
        else { ch = ESC[e] ?? e; i += 2; }
      } else i++;
      if (text[i] !== "'") throw new CodeError("Missing closing ' in character literal", line, col, 'Compile error');
      i++;
      toks.push({ type: 'char', value: ch.charCodeAt(0), line, col });
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = text.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      toks.push({ type: 'id', value: m[0], line, col });
      i += m[0].length;
      continue;
    }
    const op = PUNCT.find((p) => text.startsWith(p, i));
    if (!op) throw new CodeError(`Stray "${c}" in program`, line, col, 'Compile error');
    toks.push({ type: 'op', value: op, line, col });
    i += op.length;
  }
  return toks;
}

/**
 * Preprocess and tokenize a sketch.
 * @returns {{ tokens, includes: string[], macros: Map }}
 */
export function preprocess(src, { defines = {}, macros: seed = null } = {}) {
  const text = stripComments(src.replace(/\r\n?/g, '\n'));
  const raw = text.split('\n');
  // Join continued lines; the joined text keeps the first line's number.
  const lines = [];
  for (let i = 0; i < raw.length; i++) {
    let s = raw[i];
    const no = i + 1;
    while (s.endsWith('\\') && i + 1 < raw.length) { s = s.slice(0, -1) + raw[++i]; }
    lines.push({ s, no });
  }
  const macros = new Map(seed || []);
  for (const [k, v] of Object.entries(defines)) macros.set(k, { body: lexLine(String(v), 0) });
  const includes = [];
  const tokens = [];
  const stack = [];   // { active, taken, parentActive }
  const active = () => stack.every((f) => f.active);

  for (const { s, no } of lines) {
    const m = s.match(/^\s*#\s*(\w*)\s*(.*)$/);
    if (m) {
      const [, dir, rest] = m;
      const err = (msg) => new CodeError(msg, no, 1, 'Compile error');
      switch (dir) {
        case 'ifdef': case 'ifndef': {
          const name = rest.trim().split(/\s+/)[0];
          const on = active() && (macros.has(name) === (dir === 'ifdef'));
          stack.push({ active: on, taken: on, parentActive: active() });
          break;
        }
        case 'if': {
          const pa = active();
          const on = pa && !!evalCondition(rest, macros, no);
          stack.push({ active: on, taken: on, parentActive: pa });
          break;
        }
        case 'elif': {
          const f = stack[stack.length - 1];
          if (!f) throw err('#elif without #if');
          if (f.taken || !f.parentActive) f.active = false;
          else { f.active = true; f.active = !!evalCondition(rest, macros, no); f.taken = f.active; }
          break;
        }
        case 'else': {
          const f = stack[stack.length - 1];
          if (!f) throw err('#else without #if');
          f.active = f.parentActive && !f.taken;
          f.taken = true;
          break;
        }
        case 'endif':
          if (!stack.length) throw err('#endif without #if');
          stack.pop();
          break;
        default: {
          if (!active()) break;
          if (dir === 'include') {
            const inc = rest.match(/^[<"]([^>"]+)[>"]/);
            if (!inc) throw err('#include expects <file> or "file"');
            includes.push(inc[1]);
          } else if (dir === 'define') {
            const dm = rest.match(/^([A-Za-z_]\w*)(\(([^)]*)\))?\s*(.*)$/);
            if (!dm) throw err('#define needs a name');
            const params = dm[2] ? dm[3].split(',').map((x) => x.trim()).filter(Boolean) : null;
            const body = lexLine(dm[4], no);
            macros.set(dm[1], { params, body, variadic: params?.includes('...') });
          } else if (dir === 'undef') macros.delete(rest.trim());
          else if (dir === 'error') throw err(`#error ${rest.trim()}`);
          else if (dir === 'pragma' || dir === 'warning' || dir === 'line' || dir === '') { /* ignored */ }
          else throw err(`Unknown preprocessor directive #${dir}`);
        }
      }
      continue;
    }
    if (!active()) continue;
    const toks = lexLine(s, no);
    if (toks.length) tokens.push(...toks);
  }
  if (stack.length) throw new CodeError('Missing #endif', lines.length, 1, 'Compile error');
  const expanded = expand(tokens, macros, new Set());
  expanded.push({ type: 'eof', value: null, line: lines.length, col: 1 });
  return { tokens: expanded, includes, macros };
}

/** Macro expansion with a hide set (no infinite recursion). */
function expand(toks, macros, hide) {
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const m = t.type === 'id' && !hide.has(t.value) && !t.noExpand ? macros.get(t.value) : null;
    if (!m) { out.push(t); continue; }
    if (m.params) {
      if (toks[i + 1]?.value !== '(') { out.push(t); continue; }
      // Collect arguments (balanced parentheses).
      const args = [[]];
      let depth = 0, j = i + 2;
      for (; j < toks.length; j++) {
        const a = toks[j];
        if (a.value === '(' && a.type === 'op') depth++;
        if (a.value === ')' && a.type === 'op') { if (depth === 0) break; depth--; }
        if (a.value === ',' && a.type === 'op' && depth === 0) { args.push([]); continue; }
        args[args.length - 1].push(a);
      }
      if (j >= toks.length) throw new CodeError(`Unterminated call to macro "${t.value}"`, t.line, t.col, 'Compile error');
      if (args.length === 1 && !args[0].length && !m.params.length) args.length = 0;
      const named = m.params.filter((p) => p !== '...');
      if (!m.variadic && args.length !== named.length) throw new CodeError(`Macro "${t.value}" expects ${named.length} argument(s) but got ${args.length}`, t.line, t.col, 'Compile error');
      const map = new Map(named.map((p, k) => [p, args[k] || []]));
      if (m.variadic) map.set('__VA_ARGS__', args.slice(named.length).flatMap((a, k) => (k ? [{ type: 'op', value: ',' }, ...a] : a)));
      const body = [];
      for (let k = 0; k < m.body.length; k++) {
        const b = m.body[k];
        if (b.value === '#' && b.type === 'op' && m.body[k + 1] && map.has(m.body[k + 1].value)) {
          body.push({ type: 'str', value: map.get(m.body[k + 1].value).map((x) => (x.type === 'str' ? JSON.stringify(x.value) : String(x.value))).join(' ') });
          k++;
          continue;
        }
        if (b.type === 'id' && map.has(b.value)) {
          const pasteNext = m.body[k + 1]?.value === '##', pastePrev = m.body[k - 1]?.value === '##';
          body.push(...(pasteNext || pastePrev ? map.get(b.value) : expand(map.get(b.value), macros, hide)).map((x) => ({ ...x })));
          continue;
        }
        body.push({ ...b });
      }
      // Token pasting.
      for (let k = 0; k < body.length; k++) {
        if (body[k].value === '##' && body[k].type === 'op') {
          const merged = lexLine(`${body[k - 1]?.value ?? ''}${body[k + 1]?.value ?? ''}`, t.line);
          body.splice(k - 1, 3, ...merged);
          k -= 2;
        }
      }
      const res = expand(body.map((x) => ({ ...x, line: t.line, col: t.col })), macros, new Set([...hide, t.value]));
      out.push(...res);
      i = j;
    } else {
      out.push(...expand(m.body.map((x) => ({ ...x, line: t.line, col: t.col })), macros, new Set([...hide, t.value])));
    }
  }
  return out;
}

/** Evaluate an #if expression. */
function evalCondition(text, macros, line) {
  let toks = lexLine(text, line);
  // defined(X) / defined X
  const pre = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === 'id' && t.value === 'defined') {
      let name;
      if (toks[i + 1]?.value === '(') { name = toks[i + 2]?.value; i += 3; } else { name = toks[i + 1]?.value; i += 1; }
      pre.push({ type: 'num', value: macros.has(name) ? 1 : 0, line });
      continue;
    }
    pre.push(t);
  }
  toks = expand(pre, macros, new Set()).map((t) => (t.type === 'id' ? { type: 'num', value: t.value === 'true' ? 1 : 0, line } : t));
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const prec = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
  const unary = () => {
    const t = next();
    if (!t) throw new CodeError('Bad #if expression', line, 1, 'Compile error');
    if (t.value === '(') { const v = binary(0); next(); return v; }
    if (t.value === '!') return unary() ? 0 : 1;
    if (t.value === '-') return -unary();
    if (t.value === '~') return ~unary();
    if (t.type === 'num' || t.type === 'char') return t.value;
    throw new CodeError(`Bad token "${t.value}" in #if`, line, 1, 'Compile error');
  };
  const binary = (min) => {
    let l = unary();
    for (;;) {
      const t = peek();
      if (t && t.value === '?') { next(); const a = binary(0); next(); const b = binary(0); return l ? a : b; }
      const pr = t && prec[t.value];
      if (!pr || pr <= min - 1 || pr < min) return l;
      next();
      const r = binary(pr + 1);
      switch (t.value) {
        case '||': l = l || r ? 1 : 0; break; case '&&': l = l && r ? 1 : 0; break;
        case '|': l |= r; break; case '^': l ^= r; break; case '&': l &= r; break;
        case '==': l = l === r ? 1 : 0; break; case '!=': l = l !== r ? 1 : 0; break;
        case '<': l = l < r ? 1 : 0; break; case '>': l = l > r ? 1 : 0; break; case '<=': l = l <= r ? 1 : 0; break; case '>=': l = l >= r ? 1 : 0; break;
        case '<<': l <<= r; break; case '>>': l >>= r; break;
        case '+': l += r; break; case '-': l -= r; break; case '*': l *= r; break;
        case '/': l = r ? Math.trunc(l / r) : 0; break; case '%': l = r ? l % r : 0; break;
        default: break;
      }
    }
  };
  if (!toks.length) throw new CodeError('#if with no expression', line, 1, 'Compile error');
  return binary(0);
}
