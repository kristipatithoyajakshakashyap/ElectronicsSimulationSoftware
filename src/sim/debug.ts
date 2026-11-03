// The in-app debugger, for C++ and Python on every board of the bench (the main board and the companions).
// The interpreters call `hook(interp, line, env)` before each statement; when a breakpoint, a step or a pause
// request matches, the hook yields `{ pause: true }`. The Simulator then stops the whole bench in place: no board
// runs, no time passes, physics stops, until Continue / Step. Resuming continues the same program; nothing is
// restarted. Conditions, hit counts and logpoints follow common IDE behaviour.

export interface Breakpoint {
  line: number;
  enabled: boolean;
  /** Pause only when this expression is true (in the program's language). */
  cond?: string;
  /** Pause on the Nth hit and after ("hit count"). */
  hitCount?: number;
  /** A logpoint: print this message ({expr} parts are evaluated) instead of pausing. */
  log?: string;
  hits?: number;
}
export interface Watchpoint { kind: 'var' | 'pin'; expr: string; board?: string; last?: string }
export type PauseReason = 'breakpoint' | 'step' | 'pause' | 'watch' | 'pin' | 'error' | 'entry';
export interface PausedAt { board: string; boardLabel: string; file: string; line: number; reason: PauseReason; detail?: string; interp: any; frames: Frame[]; error?: string }
export interface Frame { name: string; line: number; env: any; isr?: boolean }
type Mode = 'run' | 'pause' | 'into' | 'over' | 'out';

export class Debugger {
  /** fileId -> line -> breakpoint */
  breakpoints = new Map<string, Map<number, Breakpoint>>();
  watchpoints: Watchpoint[] = [];
  breakOnError = true;
  /** Debugging is on while the panel is used (or a breakpoint exists): the hooks cost a little time per statement. */
  enabled = false;
  paused: PausedAt | null = null;
  mode: Mode = 'run';
  private stepFrom: { interp: any; depth: number; line: number; frame: any } | null = null;
  /** Console / logpoint output sink and state-change listeners (the UI). */
  onLog: (text: string, kind?: 'log' | 'error' | 'info') => void = () => {};
  onChange: () => void = () => {};

  // ---------------------------------------------------------------- breakpoints
  list(file: string) { return this.breakpoints.get(file) || new Map<number, Breakpoint>(); }
  toggle(file: string, line: number) {
    const m = this.breakpoints.get(file) || new Map();
    if (m.has(line)) m.delete(line); else m.set(line, { line, enabled: true });
    this.breakpoints.set(file, m);
    this.enabled = true;
    this.onChange();
  }
  set(file: string, bp: Breakpoint) {
    const m = this.breakpoints.get(file) || new Map();
    m.set(bp.line, { ...bp, hits: 0 });
    this.breakpoints.set(file, m);
    this.enabled = true;
    this.onChange();
  }
  remove(file: string, line: number) { this.breakpoints.get(file)?.delete(line); this.onChange(); }
  clearAll() { this.breakpoints.clear(); this.onChange(); }
  /** Editing code moves breakpoints with their lines (inserted / removed lines above them). */
  shift(file: string, fromLine: number, delta: number) {
    const m = this.breakpoints.get(file);
    if (!m || !delta) return;
    const next = new Map<number, Breakpoint>();
    for (const [l, b] of m) {
      if (l < fromLine) { next.set(l, b); continue; }
      const nl = l + delta;
      if (nl >= fromLine && nl >= 1) next.set(nl, { ...b, line: nl });
    }
    this.breakpoints.set(file, next);
    this.onChange();
  }
  toJSON() {
    const out: Record<string, Breakpoint[]> = {};
    for (const [f, m] of this.breakpoints) if (m.size) out[f] = [...m.values()].map(({ hits, ...b }) => b);
    return { breakpoints: out, watches: this.watches, breakOnError: this.breakOnError };
  }
  load(d: any) {
    this.breakpoints.clear();
    for (const [f, list] of Object.entries(d?.breakpoints || {})) this.breakpoints.set(f, new Map((list as Breakpoint[]).map((b) => [b.line, { ...b, hits: 0 }])));
    this.watches = Array.isArray(d?.watches) ? d.watches.filter((w: any) => typeof w === 'string') : [];
    this.breakOnError = d?.breakOnError !== false;
    this.enabled = this.breakpoints.size > 0 || this.enabled;
  }
  /** Watch expressions shown in the panel (evaluated in the paused frame). */
  watches: string[] = [];

  // ---------------------------------------------------------------- run control
  /** A new run: hit counts restart, nothing is paused. */
  reset() { this.paused = null; this.mode = 'run'; this.stepFrom = null; for (const m of this.breakpoints.values()) for (const b of m.values()) b.hits = 0; for (const w of this.watchpoints) w.last = undefined; }
  requestPause() { this.enabled = true; this.mode = 'pause'; this.onChange(); }
  resume() { this.paused = null; this.mode = 'run'; this.stepFrom = null; this.onChange(); }
  step(kind: 'into' | 'over' | 'out') {
    const p = this.paused;
    if (!p) return;
    this.stepFrom = { interp: p.interp, depth: p.interp.frames?.length ?? 0, line: p.line, frame: p.interp.frames?.[p.interp.frames.length - 1] };
    this.mode = kind;
    this.paused = null;
    this.onChange();
  }

  /** Called by an interpreter before a statement. Yields { pause: true } to stop the bench here. */
  *hook(interp: any, line: number, env: any, node: any = null): Generator<any, void, any> {
    if (!this.enabled) return;
    const file = interp.dbgFile as string;
    const depth = interp.frames.length;
    const top = interp.frames[depth - 1];
    // One stop per line: a second statement on the same line (`a = 1; b = 2;`) does not stop again. The same
    // statement running again (the next loop iteration) does.
    const last = interp.dbgLast;
    const sameLine = !!last && last.line === line && last.frame === top && last.node !== node;
    interp.dbgLast = { line, frame: top, node };
    let why: PauseReason | null = null, detail = '';
    const from = this.stepFrom;
    switch (this.mode) {
      case 'pause': why = 'pause'; break;
      case 'into': if (!sameLine || from?.interp !== interp) why = 'step'; break;
      case 'over': if (from && from.interp === interp && (depth < from.depth || (depth === from.depth && (line !== from.line || top !== from.frame)))) why = 'step'; break;
      case 'out': if (from && from.interp === interp && depth < from.depth) why = 'step'; break;
    }
    if (!why && !sameLine) {
      const bp = this.breakpoints.get(file)?.get(line);
      if (bp?.enabled) {
        let hit = true;
        if (bp.cond) {
          try { const r = interp.evalText(bp.cond, env); hit = interp.truth ? interp.truth(r) : truthy(r); } catch (e: any) { this.onLog(`Breakpoint condition at line ${line}: ${e.message}`, 'error'); hit = true; }
        }
        if (hit) {
          bp.hits = (bp.hits || 0) + 1;
          if (bp.hitCount && bp.hits < bp.hitCount) hit = false;
        }
        if (hit && bp.log) { this.onLog(`[${interp.dbgBoardLabel || 'board'}:${line}] ${this.interpolate(interp, bp.log, env)}`, 'log'); hit = false; }
        if (hit) { why = 'breakpoint'; detail = bp.cond ? `when ${bp.cond}` : ''; }
      }
    }
    if (!why && this.watchpoints.length) {
      for (const w of this.watchpoints) {
        if (w.kind !== 'var' || (w.board && w.board !== interp.dbgBoard)) continue;
        let now: string;
        try { now = interp.show(interp.evalText(w.expr, env)); } catch { continue; }
        if (w.last !== undefined && now !== w.last) { why = 'watch'; detail = `${w.expr}: ${w.last} → ${now}`; }
        w.last = now;
        if (why) break;
      }
    }
    if (!why) return;
    yield* this.stop(interp, line, why, detail);
  }

  /** A watched pin changed (called by the Simulator from setPinOut / pinMode). */
  pinChanged(sim: any, pin: string, text: string) {
    if (!this.enabled || this.paused) return;
    const w = this.watchpoints.find((x) => x.kind === 'pin' && x.expr === pin && (!x.board || x.board === sim.board?.()?.id));
    if (!w) return;
    this.mode = 'pause';
    this.pinDetail = `${pin} ${text}`;
  }
  pinDetail = '';

  *stop(interp: any, line: number, reason: PauseReason, detail = ''): Generator<any, void, any> {
    if (reason === 'pause' && this.pinDetail) { reason = 'pin'; detail = this.pinDetail; this.pinDetail = ''; }
    this.mode = 'run';
    this.stepFrom = null;
    this.paused = { board: interp.dbgBoard, boardLabel: interp.dbgBoardLabel, file: interp.dbgFile, line, reason, detail, interp, frames: interp.frames.map((f: Frame) => ({ ...f })) };
    this.onChange();
    yield { pause: true };
  }

  /** The program stopped on an uncaught error: show where, with the call stack and variables at that moment. */
  stoppedOnError(interp: any, err: any, board: string, boardLabel: string, file: string) {
    if (!this.breakOnError || !interp) return false;
    const frames = (err?.frames || interp.frames || []).map((f: Frame) => ({ ...f }));
    this.paused = { board, boardLabel, file, line: err?.line || interp.line, reason: 'error', detail: err?.message, error: err?.message, interp, frames };
    this.onChange();
    return true;
  }

  /** "{expr}" parts of a logpoint message, evaluated. */
  interpolate(interp: any, msg: string, env: any) {
    return msg.replace(/\{([^}]+)\}/g, (_, ex) => { try { return interp.show(interp.evalText(ex, env)); } catch (e: any) { return `<${e.message}>`; } });
  }
}

const truthy = (r: any) => {
  if (r == null) return false;
  if (typeof r === 'object' && 'v' in r) return !!r.v && r.v !== '';
  return !!r;
};
