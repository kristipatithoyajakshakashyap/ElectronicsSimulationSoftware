// Timeline of what the programs did to the hardware: every pin change (level, PWM duty, mode) and serial
// output, with the simulated time and the code line that caused it. Kept for the whole bench (all boards) in a
// ring buffer; the Debug panel's Timeline draws it as waveforms and jumps to the line of an edge.

export interface TraceEvent {
  /** Simulated time, ms. */
  t: number;
  board: string;
  boardLabel: string;
  kind: 'pin' | 'serial';
  /** Pin name on the board (D13, GPIO17, A0 …). */
  pin?: string;
  /** Digital level after the change (0 / 1); PWM duty 0–255 when pwm is set. */
  level?: number;
  pwm?: number | null;
  mode?: number;
  text?: string;
  file: string;
  line: number;
}

export class Trace {
  max = 20000;
  events: TraceEvent[] = [];
  /** Bumped on every change, so views redraw only when needed. */
  version = 0;
  clear() { this.events = []; this.version++; }
  push(e: TraceEvent) {
    this.events.push(e);
    if (this.events.length > this.max) this.events.splice(0, this.events.length - this.max * 0.9);
    this.version++;
  }
  /** Signals (board · pin) seen so far, in order of first appearance. */
  signals() {
    const seen = new Map<string, { board: string; boardLabel: string; pin: string }>();
    for (const e of this.events) if (e.kind === 'pin' && e.pin) { const k = `${e.board}|${e.pin}`; if (!seen.has(k)) seen.set(k, { board: e.board, boardLabel: e.boardLabel, pin: e.pin }); }
    return [...seen.entries()].map(([key, v]) => ({ key, ...v }));
  }
}
