// What the workspaces (Studio, Code) see of the running app: the engine objects, one command registry,
// the persistent widgets (3D viewport, parts library, editor …) and a change signal for React.
// The engine is created once in main.js; switching workspace only moves the widgets into new slots.
import { useSyncExternalStore } from 'react';
import type { Store } from '../core/store.ts';
import type { World } from '../core/world.ts';
import type { Simulator } from '../sim/simulator.ts';
import type { Check, CodeFile } from '../types.ts';

export type Workspace = 'studio' | 'code';
/** Views that can show in the centre (Studio) or as editor tabs (Code). */
export type ViewId = 'bench' | 'breadboard' | 'schematic' | 'pcb' | 'play' | 'browser';
/** Persistent DOM widgets owned by the app; shells place them into slots. */
export type WidgetId = 'viewport' | 'parts' | 'assistant' | 'inspector' | 'editor' | 'serial' | 'schematic' | 'breadboard' | 'pcb' | 'play';

export interface Command {
  id: string;
  label: string;
  /** Menu / palette group: File, Edit, View, Run, Code, Help … */
  group: string;
  icon?: string;
  /** Shortcut text shown in menus ("Ctrl+S"); key handling stays in main.js. */
  keys?: string;
  title?: string;
  run: (arg?: unknown) => void;
  enabled?: () => boolean;
  active?: () => boolean;
  /** Commands that only make sense in one workspace or mode. */
  hidden?: () => boolean;
}

export interface Problem { key: string; level: 'error' | 'warning'; source: 'circuit' | 'code' | 'verify'; title: string; detail?: string; partId?: string; file?: string; line?: number; check?: Check }
export interface OutputLine { at: number; text: string; level: 'info' | 'ok' | 'error' }
export type SaveState = 'saved' | 'saving' | 'pending' | 'error' | 'auth' | 'loading';

export interface User { name: string; email: string; avatar: any }
/** A code file as the workspaces list it: the generated sketch ('main') first, then the user's files. */
export type FileEntry = CodeFile & { main: boolean; auto?: boolean };

export interface App {
  store: Store;
  world: World;
  sim: Simulator;
  controller: any;
  sceneView: any;
  view: any;
  schematic: any;
  cloud: boolean;
  user: User | null;
  [extra: string]: any;
  workspace: Workspace;
  setWorkspace(w: Workspace): void;
  commands: Map<string, Command>;
  run(id: string, arg?: unknown): void;
  widget(id: WidgetId): HTMLElement;
  /** Put a widget back in the hidden parking lot (its slot unmounted). */
  park(el: HTMLElement): void;
  /** Ask the shell to show something (the Serial monitor after Serial.print, the editor after an error …). */
  reveal(what: 'serial' | 'code' | 'problems' | 'output' | ViewId | 'parts' | 'inspector' | 'docs' | 'examples' | 'shapes' | 'debug' | 'iot' | 'ros'): void;
  onReveal?: ((what: string) => void) | null;
  // ---- state shown by the shells
  saveState: SaveState;
  checks: Check[];
  problems(): Problem[];
  output: OutputLine[];
  codeError: { kind: string; line: number; message: string; file: string } | null;
  // ---- code files
  files(): FileEntry[];
  openFile: string;
  setOpenFile(id: string, quiet?: boolean): void;
  runFile(): string;
  fileName(id: string): string;
  // ---- change signal
  version: number;
  changed(): void;
  subscribe(fn: () => void): () => void;
  toast(msg: string, level?: string): void;
}

/** Re-render a React component whenever the app signals a change. */
export function useApp(app: App) {
  useSyncExternalStore(app.subscribe, () => app.version);
  return app;
}

/** The change hub main.js mixes into the app object. */
export function hub() {
  const listeners = new Set<() => void>();
  let pending = false;
  const h = {
    version: 0,
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    /** Coalesced to one notification per frame: many store / sim events collapse into one React render. */
    changed() {
      if (pending) return;
      pending = true;
      queueMicrotask(() => {
        pending = false;
        h.version++;
        for (const fn of [...listeners]) fn();
      });
    },
  };
  return h;
}

export const WORKSPACE_KEY = 'openbench.ui';
export function loadWorkspace(): Workspace {
  const q = new URLSearchParams(location.search).get('ui');
  if (q === 'code' || q === 'studio') return q;
  try { const v = localStorage.getItem(WORKSPACE_KEY); if (v === 'code' || v === 'studio') return v; } catch { /* storage off */ }
  return 'studio';
}
