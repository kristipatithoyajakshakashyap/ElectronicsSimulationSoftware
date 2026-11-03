// Project state (parts, wires) with change notifications and snapshot-based undo/redo.

import type { Project } from '../types.ts';

const LIMIT = 200;

/** Why the state changed: 'edit', 'drag' (live, not recorded), 'load', 'code', 'meta', 'live' … */
export type Reason = string;
export type Listener = (reason: Reason) => void;

export function emptyProject(): Project {
  return { version: 1, name: 'Untitled', nextId: 1, parts: {}, wires: {}, code: { text: '', auto: true } };
}

export class Store {
  state: Project;
  listeners = new Set<Listener>();
  undoStack: string[] = [];
  redoStack: string[] = [];
  gesture: string | null = null;
  depth = 0;

  constructor(project: Project = emptyProject()) {
    this.state = project;
  }

  subscribe(fn: Listener) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(reason: Reason) { for (const fn of this.listeners) fn(reason); }

  snapshot(): string { return JSON.stringify(this.state); }

  newId(prefix: string) { return `${prefix}${this.state.nextId++}`; }

  /** Apply a change. Recorded changes can be undone; live drag updates use record:false inside a gesture. */
  mutate(fn: (state: Project) => void, { record = true, reason = 'edit' }: { record?: boolean; reason?: Reason } = {}) {
    const before = record && !this.gesture ? this.snapshot() : null;
    fn(this.state);
    if (before !== null) this.pushUndo(before);
    this.emit(reason);
  }

  /** Start a multi-step edit (e.g. dragging) that becomes one undo step. */
  beginGesture() {
    if (this.gesture !== null) { this.depth++; return; }
    this.gesture = this.snapshot();
    this.depth = 0;
  }
  endGesture() {
    if (this.gesture === null) return;
    if (this.depth > 0) { this.depth--; return; }
    const before = this.gesture;
    this.gesture = null;
    if (before !== this.snapshot()) this.pushUndo(before);
  }
  cancelGesture() {
    if (this.gesture === null) return;
    this.state = JSON.parse(this.gesture);
    this.gesture = null;
    this.depth = 0;
    this.emit('load');
  }

  pushUndo(before: string) {
    this.undoStack.push(before);
    if (this.undoStack.length > LIMIT) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(this.snapshot());
    this.state = JSON.parse(this.undoStack.pop()!);
    this.emit('load');
    return true;
  }

  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(this.snapshot());
    this.state = JSON.parse(this.redoStack.pop()!);
    this.emit('load');
    return true;
  }

  load(project: Project, { record = true }: { record?: boolean } = {}) {
    if (record) this.pushUndo(this.snapshot());
    this.state = project;
    this.emit('load');
  }
}
