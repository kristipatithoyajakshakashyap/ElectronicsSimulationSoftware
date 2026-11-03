// Builds a project part by part, in steps. Examples and "Break into components" use it: every part is a real
// part on the bench (select it, change it in Properties, rewire it), and each step's circuit is drawn in the
// example's doc so it can be built by hand following the 2D diagrams.
import { partDef, partPins } from '../parts/registry.ts';
import { columnX, PITCH } from '../parts/breadboard-layout.js';
import { emptyProject } from '../core/store.ts';
import type { Project, PartInstance, Wire } from '../types.ts';

export interface BuildStep { title: string; text: string; parts: string[]; wires: string[] }

export class Build {
  p: Project;
  steps: BuildStep[] = [];
  constructor(name: string, nextId = 1) {
    this.p = emptyProject();
    this.p.name = name;
    this.p.nextId = nextId;
  }
  private get cur() {
    if (!this.steps.length) this.step('Parts', '');
    return this.steps[this.steps.length - 1];
  }
  /** Start a new step: the parts and wires added from now on belong to it. */
  step(title: string, text = '') { this.steps.push({ title, text, parts: [], wires: [] }); return this; }
  part(type: string, x: number, z: number, props: Record<string, unknown> = {}, rot = 0, label = '') {
    const def = partDef(type);
    if (!def) throw new Error(`example: unknown part type ${type}`);
    const id = `p${this.p.nextId++}`;
    this.p.parts[id] = { id, type, x, z, rot, props: { ...structuredClone(def.defaults || {}), ...props }, label } as PartInstance;
    this.cur.parts.push(id);
    return id;
  }
  wire(a: [string, string], b: [string, string], color = 'blue', waypoints: [number, number, number][] = []) {
    for (const [pid, pin] of [a, b]) {
      const part = this.p.parts[pid];
      if (!part || !partPins(part.type).byId.has(pin)) throw new Error(`example: ${part?.type || pid} has no pin ${pin}`);
    }
    const id = `w${this.p.nextId++}`;
    this.p.wires[id] = { id, a: { part: a[0], pin: a[1] }, b: { part: b[0], pin: b[1] }, color, waypoints } as Wire;
    this.cur.wires.push(id);
    return id;
  }
  /** The main program (runs on the active board). */
  code(text: string, lang: 'cpp' | 'python' = 'cpp') {
    this.p.code = { text, lang, auto: false, base: '' } as Project['code'];
    return this;
  }
  /** A program for another board (several boards talking to each other). */
  file(name: string, lang: 'cpp' | 'python', text: string, board?: string) {
    this.p.codeFiles = [...(this.p.codeFiles || []), { id: `f${this.p.nextId++}`, name, lang, text, ...(board ? { board } : {}) }];
    return this;
  }
  /** A part of the circuit up to (and including) step k, for the step-by-step diagrams. */
  upTo(k: number): Project {
    const parts: Record<string, PartInstance> = {}, wires: Record<string, Wire> = {};
    for (const s of this.steps.slice(0, k + 1)) {
      for (const id of s.parts) parts[id] = this.p.parts[id];
      for (const id of s.wires) wires[id] = this.p.wires[id];
    }
    return { ...this.p, parts, wires };
  }
}

// ---------------------------------------------------------------- breadboard helpers (830-point board at x = 0)
export const hole = (row: string, col: number) => `${row}${col}`;
/** An LED (cathode in column c, anode in c + 1, row e) with its resistor from column c − 4 to c (row b). */
export function ledOnBoard(b: Build, bb: string, c: number, color: string, ohms = 220) {
  const led = b.part('led', columnX(c) + PITCH / 2, 1.5 * PITCH, { color });
  const r = b.part('resistor', columnX(c - 2), 4.5 * PITCH, { ohms, tolerance: 5 });
  return { led, r, anode: hole('a', c + 1), gnd: hole('a', c - 4) };
}
/** A push button across the channel: legs in columns c − 1 and c + 1, rows e and f. */
export function buttonOnBoard(b: Build, bb: string, c: number, color = 'black') {
  const btn = b.part('pushbutton', columnX(c), 0, { color });
  return { btn, a: hole('a', c - 1), b: hole('a', c + 1) };
}
/** A hole of the bottom − rail near a column (all holes of the rail are one strip). */
export const railNear = (rail: 'tn' | 'tp' | 'bn' | 'bp', col: number) => `${rail}${Math.max(1, Math.min(50, Math.round((col / 63) * 50)))}`;
