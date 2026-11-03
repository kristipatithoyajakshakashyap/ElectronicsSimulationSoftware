// Code widgets: the editor (textarea over a highlighted <pre>, for the generated sketch and the user's own
// code files) and the Serial Monitor. They are plain DOM for speed and caret handling; the workspaces place
// them (Studio's bottom dock, Code's editor tabs and panel). The language switch and the banner are React.
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { icon } from './icons.js';

/** The code state the editor shows (from main.js): the open file. */
export interface CodeView {
  text: string; auto: boolean; lang?: 'cpp' | 'python'; langs?: string[]; flavor?: string; stale?: boolean; conflicts?: boolean; restart?: boolean;
  /** Open file: 'main' is the generated sketch. */
  file: { id: string; name: string; main: boolean; run: boolean };
}
export interface CodeError { kind: string; line: number; message: string; file?: string }
interface PanelOptions {
  getCode: () => CodeView;
  onEdit: (text: string) => void;
  onRegenerate: () => void;
  onSerialSend?: (text: string) => void;
  onRestart?: () => void;
  onLang?: (lang: string) => void;
  /** Make the run target the open file. */
  onSetRun?: () => void;
  /** The editor or the Serial Monitor wants to be shown (error, Serial output, Ctrl+…). */
  onReveal?: (what: 'code' | 'serial') => void;
  onCursor?: (line: number, col: number) => void;
  /** "Keyboard → board" toggle next to the Serial Monitor. */
  onKeyboard?: (on: boolean) => void;
  toast: (msg: string, level?: string) => void;
  /** Debugger: breakpoints of a file, the paused line, value under the mouse while paused. */
  debug?: {
    breakpoints: (file: string) => Map<number, { enabled: boolean; cond?: string; log?: string; hitCount?: number }>;
    toggle: (file: string, line: number) => void;
    /** Right-click on a breakpoint dot: condition / hit count / log message. */
    edit: (file: string, line: number, at: { x: number; y: number }) => void;
    shift: (file: string, fromLine: number, delta: number) => void;
    paused: () => { file: string; line: number; error?: boolean } | null;
    hover: (word: string) => string | null;
  };
}

/** C++ / Python switch (only for boards that run both, and only for the generated sketch). */
function LangSwitch({ code, onLang }: { code: CodeView; onLang?: (l: string) => void }) {
  const lang = code.lang || 'cpp';
  const langs = code.langs || ['cpp'];
  if (langs.length < 2 || !code.file.main) return null;
  const title = (l: string) => (l === 'python' ? (code.flavor === 'rpi' ? 'Python 3 (RPi.GPIO / gpiozero)' : 'MicroPython') : code.flavor === 'rpi' ? 'C++ (wiringPi, int main)' : 'Arduino C++');
  return (
    <>
      {langs.map((l) => (
        <button key={l} role="radio" aria-checked={l === lang} className={l === lang ? 'on' : ''} data-lang={l} title={title(l)}
          onClick={() => { if (l !== lang) onLang?.(l); }}>{l === 'python' ? 'Python' : 'C++'}</button>
      ))}
    </>
  );
}

const Icon = ({ name }: { name: string }) => <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: icon(name, 14) }} />;
/** Status line above the editor: generated from the wiring, edited (with merge state), or the user's own file. */
function Banner({ code, onRegenerate, onRestart, onSetRun }: { code: CodeView; onRegenerate: () => void; onRestart?: () => void; onSetRun?: () => void }) {
  const runTag = code.file.run
    ? <span className="run-tag" title="Run uploads this file">▶ Run target</span>
    : <button className="btn" data-act="set-run" onClick={() => onSetRun?.()} title="Upload this file when you press Run">Set as run target</button>;
  return (
    <>
      {!code.file.main ? (
        <><Icon name="file" /><span>Your own program for this circuit. The generated sketch is not changed by it.</span><span className="sp" />{runTag}</>
      ) : code.auto ? (
        <><Icon name="link" /><span>Generated from your wiring and kept in sync as you connect parts. Edit it any time.</span><span className="sp" />{runTag}</>
      ) : (
        <>
          <Icon name="info" />
          <span>
            {code.stale && code.conflicts ? <><b style={{ color: 'var(--warn)' }}>The wiring changed lines you also edited — your version is kept.</b>{' '}</>
              : code.stale ? <><b>Wiring changed — it is merged in when you stop typing.</b>{' '}</> : null}
            Your edits are kept, and wiring changes are merged in automatically.
          </span>
          <span className="sp" />
          <button className="btn" data-act="regen" onClick={onRegenerate}>Regenerate from circuit</button>
          {runTag}
        </>
      )}
      {code.restart && <button className="btn run" data-act="restart" onClick={() => onRestart?.()}>Restart to apply changes</button>}
    </>
  );
}

const KW = new Set(['if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue', 'return', 'const', 'static', 'volatile', 'true', 'false', 'struct', 'sizeof', 'new', 'delete']);
const TYPES = new Set(['void', 'int', 'long', 'unsigned', 'float', 'double', 'bool', 'boolean', 'char', 'byte', 'word', 'short', 'String', 'uint8_t', 'uint16_t', 'uint32_t', 'int8_t', 'int16_t', 'int32_t', 'size_t']);
const CONSTS = new Set(['HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP', 'LED_BUILTIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5']);

const PY_KW = new Set(['False', 'None', 'True', 'and', 'as', 'assert', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield']);
const PY_BUILTINS = new Set(['print', 'range', 'len', 'int', 'float', 'str', 'bool', 'list', 'dict', 'tuple', 'set', 'abs', 'min', 'max', 'round', 'sum', 'enumerate', 'zip', 'sorted', 'isinstance', 'self']);

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Tiny C/C++ highlighter: comments, strings, preprocessor, numbers, keywords, types, constants, calls. */
export function highlight(code: string): string {
  const re = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(^[ \t]*#[^\n]*)|(\b\d+(?:\.\d+)?[uUlLfF]*\b|\b0x[0-9a-fA-F]+\b)|([A-Za-z_]\w*)(?=\s*\()|([A-Za-z_]\w*)/gm;
  let out = '', last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index));
    const [t] = m;
    let cls = null;
    if (m[1]) cls = 'com';
    else if (m[2]) cls = 'str';
    else if (m[3]) cls = 'pp';
    else if (m[4]) cls = 'num';
    else if (m[5]) cls = KW.has(t) ? 'kw' : TYPES.has(t) ? 'type' : 'fn';
    else if (m[6]) cls = KW.has(t) ? 'kw' : TYPES.has(t) ? 'type' : CONSTS.has(t) || /^[A-Z][A-Z0-9_]+$/.test(t) ? 'const' : null;
    out += cls ? `<span class="tk-${cls}">${esc(t)}</span>` : esc(t);
    last = m.index + t.length;
  }
  return out + esc(code.slice(last));
}

/** Python highlighter: comments, strings (incl. triple-quoted / f-strings), decorators, numbers, keywords, calls. */
export function highlightPy(code: string): string {
  const re = /(#[^\n]*)|([rbfRBF]{0,2}(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'))|(^[ \t]*@[\w.]+)|(\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|([A-Za-z_]\w*)(?=\s*\()|([A-Za-z_]\w*)/gm;
  let out = '', last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index));
    const [t] = m;
    let cls = null;
    if (m[1]) cls = 'com';
    else if (m[2]) cls = 'str';
    else if (m[3]) cls = 'pp';
    else if (m[4]) cls = 'num';
    else if (m[5]) cls = PY_KW.has(t) ? 'kw' : PY_BUILTINS.has(t) ? 'type' : 'fn';
    else if (m[6]) cls = PY_KW.has(t) ? 'kw' : PY_BUILTINS.has(t) ? 'type' : /^[A-Z][A-Z0-9_]+$/.test(t) ? 'const' : null;
    out += cls ? `<span class="tk-${cls}">${esc(t)}</span>` : esc(t);
    last = m.index + t.length;
  }
  return out + esc(code.slice(last));
}


export function buildCodePanel({ getCode, debug, onEdit, onRegenerate, onSerialSend, onRestart, onLang, onSetRun, onReveal, onCursor, onKeyboard, toast }: PanelOptions) {
  const el = document.createElement('section');
  el.className = 'panel code-widget';
  el.id = 'code-panel';
  el.innerHTML = `
    <div class="code-head">
      <span class="file-crumb">${icon('file', 14)}<span class="file-name">sketch.ino</span></span><span class="auto-badge"></span>
      <span class="sp"></span>
      <button class="btn gen-btn" data-act="generate" title="Generate the sketch from the wiring on the bench">${icon('rotate', 13)}Generate</button>
      <div class="lang-seg" role="radiogroup" aria-label="Code language"></div>
      <button class="ph-btn" data-act="copy" title="Copy code">${icon('copy', 15)}</button>
      <button class="ph-btn" data-act="download" title="Download this file">${icon('download', 15)}</button>
    </div>
    <div class="code-body" data-view="code">
      <div class="code-banner"></div>
      <div class="code-error" hidden></div>
      <div class="editor">
        <div class="gutter"></div>
        <div class="code-area"><div class="err-line" hidden></div><div class="dbg-line" hidden></div><div class="dbg-tip" hidden></div><pre aria-hidden="true"></pre><textarea spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Arduino sketch"></textarea></div>
      </div>
    </div>`;
  const ser = document.createElement('section');
  ser.className = 'panel serial-widget';
  ser.id = 'serial-panel';
  ser.innerHTML = `
    <div class="code-body serial-body" data-view="serial">
      <div class="code-banner"><span>9600 baud</span><button class="btn kbd-btn" data-act="kbd" role="switch" aria-checked="false" title="Use your PC keyboard as input to the running code (Esc stops)">⌨ Keyboard → board <i class="sw"></i></button><span class="sp"></span><label class="chk"><input type="checkbox" id="ser-auto" checked> Autoscroll</label><button class="btn" data-act="clear-serial">Clear</button></div>
      <pre class="serial-out"></pre>
      <form class="serial-in"><input type="text" placeholder="Send to the board (Serial.read)…" aria-label="Serial input"><button class="btn" type="submit">Send</button></form>
    </div>`;
  const q = <T extends Element = HTMLElement>(sel: string, root: HTMLElement = el) => root.querySelector<T>(sel)!;
  const ta = q<HTMLTextAreaElement>('textarea');
  const pre = q('pre');
  const gutter = q('.gutter');
  const banner = q('.code-banner');
  const badge = q('.auto-badge');
  const errBox = q('.code-error');
  const errLine = q('.err-line');
  const dbgLine = q('.dbg-line');
  const dbgTip = q('.dbg-tip');
  const serialOut = q('.serial-out', ser);
  let editTimer: ReturnType<typeof setTimeout> | undefined;
  let error: CodeError | null = null;
  let serialText = '';
  let serialPending = false;
  let lang = 'cpp';
  let fileId = 'main';
  const langSeg = q('.lang-seg');
  const fileName = q('.file-name');
  const bannerRoot: Root = createRoot(banner);
  const langRoot: Root = createRoot(langSeg);
  const errorHere = () => !!error && (error.file || 'main') === fileId;

  const paint = () => {
    pre.innerHTML = `${lang === 'python' ? highlightPy(ta.value) : highlight(ta.value)}\n`;
    const n = ta.value.split('\n').length;
    const errAt = errorHere() ? error!.line : -1;
    const bps = debug?.breakpoints(fileId);
    const at = pausedHere();
    gutter.innerHTML = Array.from({ length: n }, (_, i) => {
      const l = i + 1, b = bps?.get(l);
      const cls = [errAt === l ? 'err' : '', b ? (b.enabled ? (b.log ? 'bp log' : b.cond || b.hitCount ? 'bp cond' : 'bp') : 'bp off') : '', at?.line === l ? 'cur' : ''].filter(Boolean).join(' ');
      return cls ? `<span class="${cls}">${l}</span>` : String(l);
    }).join('\n');
    errLine.hidden = !errorHere();
    dbgLine.hidden = !at;
    dbgLine.classList.toggle('error', !!at?.error);
    syncScroll();
  };
  const syncScroll = () => {
    pre.scrollTop = ta.scrollTop;
    pre.scrollLeft = ta.scrollLeft;
    gutter.scrollTop = ta.scrollTop;
    if (errorHere()) errLine.style.transform = `translateY(${8 + (error!.line - 1) * 19 - ta.scrollTop}px)`;
    const at = pausedHere();
    if (at) dbgLine.style.transform = `translateY(${8 + (at.line - 1) * 19 - ta.scrollTop}px)`;
  };
  const pausedHere = () => { const p = debug?.paused(); return p && p.file === fileId ? p : null; };
  // Gutter: click toggles a breakpoint; right-click edits it (condition, hit count, log message).
  const lineAt = (clientY: number) => Math.floor((clientY - gutter.getBoundingClientRect().top - 8 + ta.scrollTop) / 19) + 1;
  gutter.addEventListener('click', (e) => {
    if (!debug) return;
    const l = lineAt(e.clientY);
    if (l < 1 || l > ta.value.split('\n').length) return;
    debug.toggle(fileId, l);
    paint();
  });
  gutter.addEventListener('contextmenu', (e) => {
    if (!debug) return;
    e.preventDefault();
    const l = lineAt(e.clientY);
    if (l >= 1 && l <= ta.value.split('\n').length) debug.edit(fileId, l, { x: e.clientX, y: e.clientY });
  });
  // While paused, the mouse over a name shows its value.
  let charW = 0;
  ta.addEventListener('mousemove', (e) => {
    if (!debug || !debug.paused()) { dbgTip.hidden = true; return; }
    if (!charW) { const m = document.createElement('span'); m.textContent = 'x'.repeat(40); m.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:inherit'; pre.append(m); charW = m.getBoundingClientRect().width / 40; m.remove(); }
    const r = ta.getBoundingClientRect();
    const line = Math.floor((e.clientY - r.top - 8 + ta.scrollTop) / 19);
    const col = Math.floor((e.clientX - r.left - 12 + ta.scrollLeft) / (charW || 7.8));
    const text = ta.value.split('\n')[line] || '';
    const w = /[A-Za-z0-9_.\[\]>-]/;
    if (!w.test(text[col] || '')) { dbgTip.hidden = true; return; }
    let a = col, b = col;
    while (a > 0 && w.test(text[a - 1])) a--;
    while (b < text.length && w.test(text[b])) b++;
    const word = text.slice(a, b).replace(/^[.>-]+|[.>-]+$/g, '');
    const v = word && /^[A-Za-z_]/.test(word) ? debug.hover(word) : null;
    if (!v) { dbgTip.hidden = true; return; }
    dbgTip.textContent = `${word} = ${v}`;
    dbgTip.hidden = false;
    dbgTip.style.transform = `translate(${Math.max(0, 12 + a * charW - ta.scrollLeft)}px, ${8 + (line + 1) * 19 - ta.scrollTop + 2}px)`;
  });
  ta.addEventListener('mouseleave', () => { dbgTip.hidden = true; });
  const cursor = () => {
    const before = ta.value.slice(0, ta.selectionStart);
    const line = before.split('\n').length;
    onCursor?.(line, ta.selectionStart - before.lastIndexOf('\n'));
  };

  function showTab(tab: 'code' | 'serial') { onReveal?.(tab); if (tab === 'serial') serialOut.scrollTop = serialOut.scrollHeight; }
  q('.serial-in', ser).addEventListener('submit', (e) => {
    e.preventDefault();
    const input = (e.target as HTMLFormElement).querySelector('input')!;
    onSerialSend?.(`${input.value}\n`);
    input.value = '';
  });

  function refresh() {
    const code = getCode();
    const { text, auto, stale, restart } = code;
    const fileChanged = code.file.id !== fileId;
    const langChanged = (code.lang || 'cpp') !== lang;
    fileId = code.file.id;
    lang = code.lang || 'cpp';
    if (fileChanged || (ta.value !== text && document.activeElement !== ta) || langChanged) {
      ta.value = text;
      if (fileChanged) { ta.scrollTop = 0; ta.setSelectionRange(0, 0); }
      paint();
    }
    fileName.textContent = code.file.name;
    el.dataset.file = code.file.id;
    ta.setAttribute('aria-label', lang === 'python' ? 'Python program' : 'Arduino sketch');
    q('.gen-btn').hidden = !code.file.main;
    langSeg.hidden = !code.file.main || (code.langs || ['cpp']).length < 2;
    badge.className = `auto-badge ${!code.file.main ? 'own' : auto ? 'auto' : 'manual'}`;
    badge.textContent = !code.file.main ? (lang === 'python' ? 'PY' : 'C++') : auto ? 'AUTO' : 'EDITED';
    errBox.hidden = !errorHere();
    flushSync(() => {
      langRoot.render(<LangSwitch code={code} onLang={onLang} />);
      bannerRoot.render(<Banner code={{ ...code, stale, restart }} onRegenerate={() => { onRegenerate(); ta.blur(); }} onRestart={onRestart} onSetRun={onSetRun} />);
    });
  }

  let before = '';
  ta.addEventListener('beforeinput', () => { before = ta.value; });
  ta.addEventListener('input', () => {
    // Breakpoints below an inserted / removed line move with their code.
    if (debug && before !== ta.value) {
      const d = ta.value.split('\n').length - before.split('\n').length;
      if (d) {
        let i = 0;
        while (i < before.length && before[i] === ta.value[i]) i++;
        const from = before.slice(0, i).split('\n').length + 1;
        debug.shift(fileId, d > 0 ? from - 1 : from, d);
      }
    }
    paint();
    clearTimeout(editTimer);
    editTimer = setTimeout(() => onEdit(ta.value), 250);
  });
  ta.addEventListener('blur', () => { clearTimeout(editTimer); onEdit(ta.value); });
  ta.addEventListener('scroll', syncScroll);
  ta.addEventListener('keyup', cursor);
  ta.addEventListener('click', cursor);
  ta.addEventListener('keydown', (e) => {
    // Tab inserts two spaces; Enter keeps the current indentation.
    // Python: four spaces, and a new indent level after a line ending in ':'.
    const unit = lang === 'python' ? '    ' : '  ';
    if (e.key === 'Tab') {
      e.preventDefault();
      document.execCommand('insertText', false, unit);
    } else if (e.key === 'Enter') {
      const start = ta.selectionStart;
      const lineStart = ta.value.lastIndexOf('\n', start - 1) + 1;
      const indent = ta.value.slice(lineStart, start).match(/^\s*/)![0];
      const before = ta.value.slice(lineStart, start).replace(lang === 'python' ? /#.*$/ : /\/\/.*$/, '').trimEnd();
      const extra = before.endsWith(lang === 'python' ? ':' : '{') ? unit : '';
      e.preventDefault();
      document.execCommand('insertText', false, `\n${indent}${extra}`);
    }
    // Keep bench shortcuts (Delete, R, W…) out of the editor; F5 and Ctrl+S / Ctrl+Shift+P still reach the app.
    if (!(/^F(5|6|9|10|11)$/.test(e.key) || ((e.ctrlKey || e.metaKey) && /^[spbj`\\]$/i.test(e.key)))) e.stopPropagation();
  });

  el.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'generate') { onRegenerate(); ta.blur(); }
    if (act === 'copy') navigator.clipboard?.writeText(ta.value).then(() => toast('Code copied to the clipboard.'), () => toast('Copy failed; select the code and press Ctrl+C.', 'warn'));
    if (act === 'download') {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([ta.value], { type: 'text/plain' }));
      a.download = getCode().file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  });
  ser.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-act=clear-serial]')) { serialText = ''; serialOut.textContent = ''; }
    const kb = (e.target as HTMLElement).closest('[data-act=kbd]');
    if (kb) onKeyboard?.(kb.getAttribute('aria-checked') !== 'true');
  });

  /** Show a compile/runtime error: red line in the editor plus a message bar (for the file it belongs to). */
  function setError(e: CodeError | null) {
    error = e;
    if (e) errBox.textContent = `${e.kind} on line ${e.line}: ${e.message}`;
    errBox.hidden = !errorHere();
    paint();
    if (e) {
      showTab('code');
      if (errorHere()) jumpTo(e.line);
    }
  }
  function jumpTo(line: number) {
    const top = (line - 1) * 19;
    if (top < ta.scrollTop || top > ta.scrollTop + ta.clientHeight - 40) ta.scrollTop = Math.max(0, top - 60);
    const lines = ta.value.split('\n');
    const pos = lines.slice(0, Math.max(0, line - 1)).reduce((n, l) => n + l.length + 1, 0);
    try { ta.setSelectionRange(pos, pos); } catch { /* hidden */ }
    syncScroll();
  }

  function serialAppend(text: string) {
    serialText += text;
    if (serialText.length > 60000) serialText = serialText.slice(-40000);
    if (serialPending) return;
    serialPending = true;
    requestAnimationFrame(() => {
      serialPending = false;
      serialOut.textContent = serialText;
      if (q<HTMLInputElement>('#ser-auto', ser).checked) serialOut.scrollTop = serialOut.scrollHeight;
    });
  }

  refresh();
  return {
    editorEl: el, serialEl: ser,
    refresh, setError, serialAppend, showTab, jumpTo,
    /** Breakpoints or the paused line changed: repaint the gutter and show the paused line. */
    debugChanged() { paint(); const at = pausedHere(); if (at) jumpTo(at.line); },
    focus() { ta.focus(); },
    serialClear() { serialText = ''; serialOut.textContent = ''; },
    /** Show the keyboard toggle state. */
    setKeyboard(on: boolean) {
      const b = q('[data-act=kbd]', ser);
      b.setAttribute('aria-checked', String(on));
      b.classList.toggle('on', on);
      b.querySelector('.sw')!.classList.toggle('on', on);
    },
    setText(t: string) { ta.value = t; paint(); },
    isEditing: () => document.activeElement === ta,
  };
}
