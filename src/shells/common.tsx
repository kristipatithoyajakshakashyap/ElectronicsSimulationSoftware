// Building blocks both workspaces use: widget slots, icons, the command palette, menus, the problems and
// output lists, the simulation clock and the save badge.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { icon } from '../ui/icons.js';
import { PARTS } from '../parts/registry.ts';
import { searchEntries } from '../ui/search.js';
import { EXAMPLES } from '../examples/list.ts';
import { docsFor } from '../docs/registry.ts';
import { loadInventory } from '../shapes/shapes.ts';
import { avatarSvg } from '../../web/avatar.js';
import type { App, Command, Problem, WidgetId } from '../app/app.ts';

export type AnyApp = App & Record<string, any>;

export const Icon = ({ name, size = 16 }: { name: string; size?: number }) => (
  <span className="ico" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icon(name, size) }} />
);

/** Places a persistent widget (moved, not copied) while mounted; parks it again on unmount. */
export function Slot({ app, id, className = '', onShow, onHide }: { app: AnyApp; id: WidgetId; className?: string; onShow?: () => void; onHide?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = app.widget(id);
    ref.current!.append(el);
    onShow?.();
    return () => { onHide?.(); app.park(el); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app, id]);
  return <div ref={ref} className={`slot slot-${id} ${className}`} />;
}

/** What a widget needs when it becomes visible (the schematic and the 2D diagram draw on demand). */
export function viewHooks(app: AnyApp, id: WidgetId) {
  if (id === 'schematic') return { onShow: () => app.schematic.show(), onHide: () => { const s = app.widget('schematic').querySelector('#schematic') as HTMLElement | null; if (s) s.hidden = true; } };
  if (id === 'breadboard') return { onShow: () => app.breadboard.show(), onHide: () => app.breadboard.hide() };
  if (id === 'pcb') return { onShow: () => app.pcb.show(), onHide: () => app.pcb.hide() };
  if (id === 'play') return { onShow: () => app.play.show(), onHide: () => app.play.hide() };
  if (id === 'viewport') return { onShow: () => requestAnimationFrame(() => { app.sceneView.resize?.(); app.sceneView.invalidate(); }) };
  return {};
}

/** Simulation time, refreshed 10× a second while running (outside React's change signal). */
export function SimClock({ app }: { app: AnyApp }) {
  const [, tick] = useState(0);
  const running = app.sim.running;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => tick((n) => n + 1), 100);
    return () => clearInterval(t);
  }, [running]);
  const s = app.sim.t / 1000;
  return <span className={`sim-time${running ? ' live' : ''}`} id="sim-time">{running ? `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}` : 'stopped'}</span>;
}

const SAVE_TEXT: Record<string, string> = { pending: 'Unsaved changes', saving: 'Saving…', saved: 'Saved', error: 'Offline – retrying…', auth: 'Signed out – log in to save', loading: 'Loading…' };
export function SaveBadge({ app }: { app: AnyApp }) {
  const st = app.saveState as string;
  return <span className={`saved${st === 'pending' || st === 'saving' || st === 'loading' ? ' busy' : ''}${st === 'error' || st === 'auth' ? ' err' : ''}`} id="saved">{SAVE_TEXT[st] || 'Saved'}</span>;
}

/** Project name: edited in place, committed on Enter / blur. */
export function ProjectName({ app }: { app: AnyApp }) {
  const name = app.store.state.name;
  return (
    <input id="project-name" key={name} defaultValue={name} aria-label="Project name" spellCheck={false}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { (e.target as HTMLInputElement).value = name; (e.target as HTMLInputElement).blur(); } e.stopPropagation(); }}
      onBlur={(e) => { if (e.target.value.trim() !== name) app.setProjectName(e.target.value); }} />
  );
}

export function Avatar({ app, size = 28 }: { app: AnyApp; size?: number }) {
  if (!app.user) return null;
  return <span className="avatar" id="user-avatar" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: avatarSvg(app.user.avatar as any, app.user.name) }} />;
}

/** A click-to-open dropdown; closes on outside click or Esc. */
export function Dropdown({ button, children, className = '', align = 'left', id }: { button: (open: boolean, toggle: () => void) => ReactNode; children: (close: () => void) => ReactNode; className?: string; align?: 'left' | 'right'; id?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', off, true);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', off, true); window.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className={`dd ${className}${open ? ' open' : ''}`} ref={ref} id={id}>
      {button(open, () => setOpen(!open))}
      {open && <div className={`dd-menu ${align}`} role="menu">{children(() => setOpen(false))}</div>}
    </div>
  );
}

/** One menu row for a command: icon, label, shortcut, checked / disabled state. */
export function CommandItem({ app, id, label, close, arg, danger }: { app: AnyApp; id: string; label?: string; close: () => void; arg?: unknown; danger?: boolean }) {
  const c: Command | undefined = app.commands.get(id);
  if (!c || c.hidden?.()) return null;
  const disabled = c.enabled ? !c.enabled() : false;
  const active = c.active?.();
  return (
    <button role="menuitem" className={`dd-item${active ? ' on' : ''}${danger ? ' danger' : ''}`} disabled={disabled} title={c.title} data-cmd={id}
      onClick={() => { close(); app.run(id, arg); }}>
      <span className="dd-check">{active ? '✓' : ''}</span>
      {c.icon ? <Icon name={c.icon} size={15} /> : <span className="ico" />}
      <span className="dd-label">{label || c.label}</span>
      {c.keys && <kbd>{c.keys}</kbd>}
    </button>
  );
}

// ------------------------------------------------------------------ command palette
type PaletteItem = { key: string; label: string; hint?: string; icon?: string; group: string; run: () => void; disabled?: boolean };
export type PaletteMode = 'commands' | 'files' | 'all';

export function CommandPalette({ app, mode, onClose, initial = '' }: { app: AnyApp; mode: PaletteMode; onClose: () => void; initial?: string }) {
  const [q, setQ] = useState(initial);
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const effective: PaletteMode = q.startsWith('>') ? 'commands' : mode;
  const text = q.replace(/^>\s*/, '').trim().toLowerCase();
  const items = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];
    if (effective !== 'commands') {
      for (const f of app.files()) {
        if (!text || f.name.toLowerCase().includes(text)) out.push({ key: `f:${f.id}`, label: f.name, hint: f.main ? 'generated from the wiring' : 'code file', icon: 'file', group: 'Files', run: () => app.run('code.open', f.id) });
      }
      for (const [id, label, ic] of [['bench', 'bench.3d — 3D bench', 'cube'], ['breadboard', 'breadboard.2d — 2D breadboard diagram', 'breadboard'], ['schematic', 'schematic.sch — schematic', 'schematic'], ['pcb', 'board.pcb — PCB layout', 'chip'], ['play', 'arena.play — Play area', 'cube']] as const) {
        if (!text || label.toLowerCase().includes(text)) out.push({ key: `v:${id}`, label, icon: ic, group: 'Files', run: () => app.reveal(id) });
      }
    }
    if (effective !== 'files') {
      for (const c of app.commands.values()) {
        if (c.hidden?.()) continue;
        const label = `${c.group}: ${c.label}`;
        if (text && !label.toLowerCase().includes(text) && !(c.title || '').toLowerCase().includes(text)) continue;
        out.push({ key: `c:${c.id}`, label, hint: c.keys, icon: c.icon, group: 'Commands', disabled: c.enabled ? !c.enabled() : false, run: () => app.run(c.id) });
      }
    }
    if (effective === 'all' && text.length >= 2) {
      const has = (...xs: string[]) => xs.some((x) => x.toLowerCase().includes(text));
      for (const ex of EXAMPLES) if (has(ex.title, ex.summary, ex.category, ex.board, ex.lang)) out.push({ key: `e:${ex.id}`, label: ex.title, hint: `${ex.board} · ${ex.lang}`, icon: 'file', group: 'Examples — open', run: () => app.run('example.load', ex.id) });
      try {
        for (const d of docsFor(app.store.state, app.world)) if (has(d.title, d.summary)) out.push({ key: `d:${d.id}`, label: d.title, hint: d.group, icon: 'book', group: 'Docs', run: () => { (app as any).pendingDoc = d.id; app.reveal('docs'); app.changed(); } });
      } catch { /* docs unavailable */ }
      for (const o of loadInventory()) if (has(o.name)) out.push({ key: `o:${o.id}`, label: o.name, hint: 'my object', icon: 'cube', group: 'My objects — click to place', run: () => { app.reveal('bench'); app.controller.startPlace('custom-object', { props: { design: structuredClone(o), dynamic: o.dynamic } }); } });
      const all = Object.values(PARTS).filter((d: any) => !d.hidden);
      const seen = new Set<string>();
      for (const e of searchEntries(all, text) as { d: any; v?: { id: string; name: string; props: Record<string, unknown> } }[]) {
        const key = `${e.d.type}|${e.v?.id || ''}`;
        if (seen.has(key) || seen.size >= 12) continue;
        seen.add(key);
        out.push({ key: `p:${key}`, label: e.v ? `${e.v.name} · ${e.d.name}` : e.d.name, hint: e.d.category, icon: 'chip', group: 'Parts — click to place', run: () => { app.reveal('bench'); app.controller.startPlace(e.d.type, e.v ? { props: e.v.props } : {}); } });
      }
    }
    return out.slice(0, 80);
  }, [app, effective, text]);
  useEffect(() => setI(0), [q]);
  const go = (it?: PaletteItem) => { if (!it || it.disabled) return; onClose(); it.run(); };
  let lastGroup = '';
  return (
    <div className="palette-back" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="palette" role="dialog" aria-label="Command palette">
        <input ref={input} value={q} placeholder={mode === 'files' ? 'Go to file (type > for commands)' : mode === 'commands' ? '> Run a command' : 'Search commands, files and parts…'}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowDown') { e.preventDefault(); setI((n) => Math.min(items.length - 1, n + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setI((n) => Math.max(0, n - 1)); }
            else if (e.key === 'Enter') { e.preventDefault(); go(items[i]); }
          }} />
        <div className="palette-list">
          {!items.length && <div className="palette-empty">No matches.</div>}
          {items.map((it, n) => {
            const head = it.group !== lastGroup ? <div className="palette-group" key={`g:${it.group}`}>{it.group}</div> : null;
            lastGroup = it.group;
            return [head,
              <button key={it.key} className={`palette-item${n === i ? ' on' : ''}`} disabled={it.disabled} onMouseEnter={() => setI(n)} onClick={() => go(it)}>
                {it.icon ? <Icon name={it.icon} size={15} /> : <span className="ico" />}
                <span className="pi-label">{it.label}</span>
                {it.hint && <span className="pi-hint">{it.hint}</span>}
              </button>];
          })}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ problems & output
export function ProblemsList({ app, empty = 'No problems: the wiring checks and the code are fine.' }: { app: AnyApp; empty?: string }) {
  const list: Problem[] = app.problems();
  if (!list.length) return <div className="problems-empty"><Icon name="check" size={15} /> {empty}</div>;
  return (
    <ul className="problems">
      {list.map((p) => (
        <li key={p.key} className={`problem ${p.level}`} onClick={() => app.goTo(p)} title="Show it">
          <span className="pdot" />
          <span className="ptitle">{p.title}</span>
          <span className="psrc">{p.file ? `${app.fileName(p.file)}${p.line ? `:${p.line}` : ''}` : p.source === 'circuit' ? 'circuit' : ''}</span>
        </li>
      ))}
    </ul>
  );
}

export function OutputList({ app }: { app: AnyApp }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollTo({ top: 1e9 }); }, [app.output.length]);
  return (
    <div className="output" ref={ref}>
      {app.output.map((o: { at: number; text: string; level: string }, i: number) => (
        <div key={i} className={`out-line ${o.level}`}><span className="out-time">{new Date(o.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>{o.text}</div>
      ))}
    </div>
  );
}

/** Studio / Code switch (both workspaces show it in their top bar). */
export function WorkspaceSwitch({ app }: { app: AnyApp }) {
  return (
    <div className="ws-switch" role="radiogroup" aria-label="Workspace">
      {(['studio', 'code'] as const).map((w) => (
        <button key={w} role="radio" aria-checked={app.workspace === w} className={app.workspace === w ? 'on' : ''} data-ws={w}
          title={w === 'studio' ? 'Studio: the 3D bench first' : 'Code: files, tabs and editors like VS Code'}
          onClick={() => app.setWorkspace(w)}>
          <Icon name={w === 'studio' ? 'cube' : 'file'} size={14} /><span>{w === 'studio' ? 'Studio' : 'Code'}</span>
        </button>
      ))}
    </div>
  );
}

/** Keyboard shortcuts a workspace adds while mounted. */
export function useKeys(handler: (e: KeyboardEvent) => boolean | void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const fn = (e: KeyboardEvent) => { if (ref.current(e)) { e.preventDefault(); e.stopPropagation(); } };
    window.addEventListener('keydown', fn, true);
    return () => window.removeEventListener('keydown', fn, true);
  }, []);
}

/** Theme (dark / light) and parts style (realistic / illustrated): quick switches in both top bars. */
export function AppearanceSwitch({ app }: { app: AnyApp }) {
  const { theme, style } = app.appearance as { theme: string; style: string };
  return (
    <div className="ap-switch">
      <div className="ws-switch" role="radiogroup" aria-label="Theme">
        {(['dark', 'light'] as const).map((t) => (
          <button key={t} role="radio" aria-checked={theme === t} className={theme === t ? 'on' : ''} data-theme-opt={t} title={t === 'dark' ? 'Dark theme' : 'Light theme'} onClick={() => app.run('view.theme', t)}>
            <Icon name={t === 'dark' ? 'moon' : 'sun'} size={14} /><span>{t === 'dark' ? 'Dark' : 'Light'}</span>
          </button>
        ))}
      </div>
      <div className="ws-switch" role="radiogroup" aria-label="Parts style">
        {(['realistic', 'illustrated'] as const).map((s) => (
          <button key={s} role="radio" aria-checked={style === s} className={style === s ? 'on' : ''} data-style-opt={s} title={s === 'realistic' ? 'Realistic parts (photo-real materials)' : 'Illustrated parts (flat shading with outlines)'} onClick={() => app.run('view.style', s)}>
            <Icon name={s === 'realistic' ? 'cube' : 'eye'} size={14} /><span>{s === 'realistic' ? 'Realistic' : 'Illustrated'}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Run with the debugger / continue when paused (beside Run in both top bars). */
export function DebugButton({ app, cls }: { app: AnyApp; cls: string }) {
  const d = (app.sim as any).debugger;
  const paused = !!d.paused && d.paused.reason !== 'error';
  const id = paused ? 'debug.continue' : app.sim.running ? 'debug.pause' : 'debug.start';
  const label = paused ? 'Continue' : app.sim.running ? 'Pause' : 'Debug';
  const tip = paused ? 'Continue (F5)' : app.sim.running ? 'Pause the program (F6)' : 'Run with the debugger: breakpoints, stepping, variables';
  return <button className={`${cls} dbg-top${paused ? ' paused' : ''}`} id="btn-debug" title={tip} onClick={() => { app.run(id); app.reveal('debug' as any); }}><Icon name="bug" size={14} /><span>{label}</span></button>;
}
