// Code workspace: a VS Code-style workbench in the Palenight (mild contrast) colours. Title bar with menus,
// activity bar, side bar (Explorer of the generated files, Search, Run & Simulate, Circuit assistant, Parts
// library), editor groups with tabs (code files, 3D bench, 2D breadboard, schematic, docs), a bottom panel
// (Problems, Output, Serial Monitor), the inspector as secondary side bar and a status bar.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../../app/app.ts';
import { PartsWindow } from '../../ui/PartsWindow.tsx';
import { finalBuild, billOfMaterials, wiringGuide } from '../../ui/buildkit.js';
import { PANEL_VIEWS, PanelBody, type PanelView } from '../SidePanel.tsx';
import { DebugButton, Avatar, CommandItem, CommandPalette, Dropdown, Icon, OutputList, ProblemsList, SimClock, Slot, WorkspaceSwitch, useKeys, viewHooks, type AnyApp, type PaletteMode } from '../common.tsx';
import { Tour, tourSeen } from '../Tour.tsx';
import { DebugPanel } from '../../ui/DebugPanel.tsx';
import { RosPanel } from '../../ui/RosPanel.tsx';
import { VirtualBrowser } from '../../ui/VirtualBrowser.tsx';

type Activity = PanelView;
type PanelTab = 'problems' | 'output' | 'serial' | 'debug' | 'ros';
/** Tab keys: code:<file id>, view:bench|breadboard|schematic, doc:bom|guide|netlist */
type TabKey = string;
interface Group { tabs: TabKey[]; active: TabKey | null; preview: TabKey | null }
interface Layout { groups: Group[]; focused: number; activity: Activity | null; panelOpen: boolean; panelTab: PanelTab; panelH: number; sideW: number; aux: boolean; auxW?: number }

const LS = 'openbench.code';
const DEFAULT: Layout = { groups: [{ tabs: ['code:main', 'view:bench'], active: 'code:main', preview: null }, { tabs: ['view:breadboard', 'view:schematic'], active: 'view:breadboard', preview: null }], focused: 0, activity: 'explorer', panelOpen: true, panelTab: 'problems', panelH: 220, sideW: 250, aux: true };
const VIEW_FILES: Record<string, { name: string; icon: string; title: string }> = {
  bench: { name: 'bench.3d', icon: 'cube', title: '3D bench' },
  breadboard: { name: 'breadboard.2d', icon: 'breadboard', title: '2D breadboard diagram' },
  schematic: { name: 'schematic.sch', icon: 'schematic', title: 'Schematic' },
  pcb: { name: 'board.pcb', icon: 'chip', title: 'PCB: two-layer board, Gerber export' },
  play: { name: 'arena.play', icon: 'arena', title: 'Play area: test robots with physics' },
  browser: { name: 'browser.web', icon: 'globe', title: 'Web browser on the simulated network (boards\' web servers)' },
};
const DOC_FILES: Record<string, { name: string; icon: string; title: string }> = {
  bom: { name: 'parts.bom', icon: 'file', title: 'Parts & cost' },
  guide: { name: 'wiring-guide.md', icon: 'info', title: 'Step-by-step wiring guide' },
  netlist: { name: 'netlist.net', icon: 'link', title: 'KiCad netlist' },
};
const MENUS: [string, string[]][] = [
  ['File', ['file.new', 'example.browse', 'example.serial', 'file.open', 'file.save', 'file.copy', 'file.projects', '-', 'code.new', 'file.exportCode', '-', 'file.kit', 'file.parts', '-', 'account.settings', 'account.logout']],
  ['Edit', ['edit.undo', 'edit.redo', '-', 'edit.rotate', 'edit.duplicate', 'edit.delete', 'edit.straighten', '-', 'edit.selectAll', 'edit.clearSelection']],
  ['Selection', ['bench.select', 'bench.wire', '-', 'bench.searchParts']],
  ['Run', ['run.start', 'run.stop', 'run.restart', '-', 'run.verify', 'code.runThis', 'code.setRun', '-', 'code.regenerate', 'code.lang']],
  ['Help', ['help.tour', 'help.shortcuts']],
];

const loadLayout = (): Layout => {
  try {
    const l = { ...DEFAULT, ...JSON.parse(localStorage.getItem(LS) || '{}') } as Layout;
    if (!Array.isArray(l.groups) || !l.groups.length) l.groups = DEFAULT.groups;
    return l;
  } catch { return DEFAULT; }
};

export function CodeWorkbench({ app: a }: { app: AnyApp }) {
  const app = useApp(a) as AnyApp;
  const [L, setL] = useState<Layout>(loadLayout);
  const [palette, setPalette] = useState<PaletteMode | null>(null);
  // First-run guided tour (once; Help › Take the tour opens it again).
  const [tour, setTour] = useState(false);
  useEffect(() => { const t = setTimeout(() => { if (!tourSeen()) setTour(true); }, 900); (app as any).openTour = () => setTour(true); return () => { clearTimeout(t); (app as any).openTour = null; }; }, [app]);
  const [ctx, setCtx] = useState<{ x: number; y: number; file: string } | null>(null);
  const files = app.files();
  const fileIds = new Set(files.map((f: { id: string }) => `code:${f.id}`));
  const valid = (k: TabKey) => (k.startsWith('code:') ? fileIds.has(k) : k.startsWith('view:') ? !!VIEW_FILES[k.slice(5)] : !!DOC_FILES[k.slice(4)]);
  // Drop tabs of deleted files.
  const groups = L.groups.map((g) => ({ ...g, tabs: g.tabs.filter(valid), active: g.active && valid(g.active) ? g.active : g.tabs.filter(valid)[0] || null }));
  const set = (fn: (l: Layout) => Layout) => setL((l) => { const n = fn({ ...l, groups: l.groups.map((g) => ({ ...g, tabs: g.tabs.filter(valid) })) }); try { localStorage.setItem(LS, JSON.stringify(n)); } catch { /* storage off */ } return n; });

  /** Which group shows the code editor: the focused one if it shows code, else the first that does. */
  const editorGroup = (() => {
    const isCode = (g: Group) => g.active?.startsWith('code:');
    if (groups[L.focused] && isCode(groups[L.focused])) return L.focused;
    return groups.findIndex(isCode);
  })();

  const open = (key: TabKey, opts: { preview?: boolean; group?: number } = {}) => {
    if (key.startsWith('code:')) app.setOpenFile(key.slice(5), true);
    set((l) => {
      const gs = l.groups.map((g) => ({ ...g, tabs: [...g.tabs] }));
      const at = gs.findIndex((g) => g.tabs.includes(key));
      if (at >= 0) {
        gs[at].active = key;
        if (!opts.preview && gs[at].preview === key) gs[at].preview = null;
        return { ...l, groups: gs, focused: at };
      }
      const gi = Math.min(opts.group ?? l.focused, gs.length - 1);
      const g = gs[gi];
      if (opts.preview && g.preview && g.tabs.includes(g.preview)) g.tabs[g.tabs.indexOf(g.preview)] = key;
      else g.tabs.splice(g.active ? g.tabs.indexOf(g.active) + 1 : g.tabs.length, 0, key);
      g.active = key;
      g.preview = opts.preview ? key : null;
      return { ...l, groups: gs, focused: gi };
    });
  };
  const activate = (gi: number, key: TabKey) => {
    if (key.startsWith('code:')) app.setOpenFile(key.slice(5), true);
    set((l) => ({ ...l, focused: gi, groups: l.groups.map((g, i) => (i === gi ? { ...g, active: key } : g)) }));
  };
  const close = (gi: number, key: TabKey) => set((l) => {
    let gs = l.groups.map((g, i) => {
      if (i !== gi) return g;
      const idx = g.tabs.indexOf(key);
      const tabs = g.tabs.filter((t) => t !== key);
      return { ...g, tabs, active: g.active === key ? tabs[Math.min(idx, tabs.length - 1)] || null : g.active, preview: g.preview === key ? null : g.preview };
    });
    if (gs.length > 1) gs = gs.filter((g) => g.tabs.length);
    return { ...l, groups: gs, focused: Math.min(l.focused, gs.length - 1) };
  });
  const moveTab = (key: TabKey, toGroup: number, before?: TabKey) => set((l) => {
    let gs = l.groups.map((g) => ({ ...g, tabs: g.tabs.filter((t) => t !== key), active: g.active === key ? null : g.active }));
    if (toGroup >= gs.length) gs.push({ tabs: [], active: null, preview: null });
    const g = gs[toGroup];
    const at = before ? g.tabs.indexOf(before) : -1;
    if (at >= 0) g.tabs.splice(at, 0, key); else g.tabs.push(key);
    g.active = key;
    gs = gs.map((x) => ({ ...x, active: x.active || x.tabs[0] || null }));
    const kept = gs.filter((x) => x.tabs.length);
    return { ...l, groups: kept.length ? kept : [{ tabs: [], active: null, preview: null }], focused: Math.max(0, kept.indexOf(g)) };
  });
  const splitRight = () => { const g = groups[L.focused]; if (g?.active && g.tabs.length > 1) moveTab(g.active, L.focused + 1); };

  // The app asks to show something.
  useEffect(() => {
    app.onReveal = (what: string) => {
      if (what === 'bench' || what === 'breadboard' || what === 'schematic' || what === 'pcb' || what === 'play' || what === 'browser') open(`view:${what}`);
      else if (what === 'code') open(`code:${app.openFile}`);
      else if (what === 'serial' || what === 'problems' || what === 'output' || what === 'debug' || what === 'ros') set((l) => ({ ...l, panelOpen: true, panelTab: what }));
      else if (what === 'parts') set((l) => ({ ...l, activity: 'parts' }));
      else if (what === 'docs' || what === 'examples' || what === 'shapes' || what === 'iot') set((l) => ({ ...l, activity: what }));
      else if (what === 'inspector') set((l) => ({ ...l, aux: true }));
    };
    app.onViewClosed = (id: string) => { const gi = groups.findIndex((g) => g.tabs.includes(`view:${id}`)); if (gi >= 0) close(gi, `view:${id}`); };
    app.openPalette = () => setPalette('commands');
    return () => { app.onReveal = null; app.onViewClosed = null; app.openPalette = null; };
  });
  useKeys((e) => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && !e.shiftKey && k === 'p') { setPalette('files'); return true; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'k') { setPalette('all'); return true; }
    if (mod && !e.shiftKey && k === 'b') { set((l) => ({ ...l, activity: l.activity ? null : 'explorer' })); return true; }
    if (mod && k === 'j') { set((l) => ({ ...l, panelOpen: !l.panelOpen })); return true; }
    if (mod && e.key === '`') { set((l) => ({ ...l, panelOpen: true, panelTab: 'serial' })); return true; }
    if (mod && e.key === '\\') { splitRight(); return true; }
    if (mod && k === 'w' && !e.shiftKey) { const g = groups[L.focused]; if (g?.active) close(L.focused, g.active); return true; }
    if (e.ctrlKey && e.key === 'Tab') { const g = groups[L.focused]; if (g?.tabs.length) { const i = g.tabs.indexOf(g.active!); activate(L.focused, g.tabs[(i + (e.shiftKey ? -1 : 1) + g.tabs.length) % g.tabs.length]); } return true; }
    return false;
  });
  // A click on a code tab elsewhere (Studio dock, palette) keeps the tab list in step with the open file.
  useEffect(() => {
    const key = `code:${app.openFile}`;
    if (!groups.some((g) => g.tabs.includes(key))) open(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.openFile]);

  const problems = app.problems();
  const nErr = problems.filter((p: { level: string }) => p.level === 'error').length;
  const nWarn = problems.length - nErr;
  const running = app.sim.running;
  const runId = app.runFile();
  const activeKey = groups[L.focused]?.active || '';
  const dragSide = (e: React.PointerEvent, which: 'side' | 'panel' | 'aux') => {
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, w0 = L.sideW, h0 = L.panelH, a0 = L.auxW || 300;
    const move = (ev: PointerEvent) => set((l) => (which === 'aux' ? { ...l, auxW: Math.max(220, Math.min(520, a0 - (ev.clientX - x0))) } : which === 'side' ? { ...l, sideW: Math.max(180, Math.min(520, w0 + ev.clientX - x0)) } : { ...l, panelH: Math.max(110, Math.min(window.innerHeight - 220, h0 + y0 - ev.clientY)) }));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const tabInfo = (k: TabKey) => {
    if (k.startsWith('code:')) {
      const f = files.find((x: { id: string }) => x.id === k.slice(5));
      return { name: f?.name || k, icon: 'file', title: f?.main ? 'Generated from the wiring' : 'Your code file', folder: 'code', lang: f?.lang, run: f?.id === runId, main: !!f?.main, dirty: f?.main && !f.auto };
    }
    if (k.startsWith('view:')) return { ...VIEW_FILES[k.slice(5)], folder: 'circuit' };
    return { ...DOC_FILES[k.slice(4)], folder: 'docs' };
  };

  return (
    <div className={`vs-app${L.activity ? '' : ' no-side'}`} onClick={() => ctx && setCtx(null)}>
      {/* ---------------------------------------------------------------- title bar */}
      <header className="vs-title" id="topbar">
        <span className="vs-logo"><Icon name="cube" size={15} /></span>
        <nav className="vs-menus">
          {MENUS.map(([name, ids]) => (
            <Dropdown key={name} className="vs-menu" button={(o, toggle) => <button className={`vs-menu-btn${o ? ' on' : ''}`} onClick={toggle}>{name}</button>}>
              {(closeMenu) => ids.map((id, i) => (id === '-' ? <hr key={i} /> : <CommandItem key={id} app={app} id={id} close={closeMenu} />))}
            </Dropdown>
          ))}
        </nav>
        <Dropdown className="vs-menu vs-burger" button={(o, toggle) => <button className={`vs-menu-btn${o ? ' on' : ''}`} title="Menu" onClick={toggle}>☰</button>}>
          {(closeMenu) => MENUS.map(([name, ids]) => (
            <div key={name}><div className="dd-title">{name}</div>{ids.filter((id) => id !== '-').map((id) => <CommandItem key={id} app={app} id={id} close={closeMenu} />)}</div>
          ))}
        </Dropdown>
        <button className="vs-center" onClick={() => setPalette('all')} title="Search files, commands and parts (Ctrl+P, Ctrl+Shift+P)">
          <Icon name="search" size={13} /><span>{app.store.state.name}</span>
        </button>
        <div className="vs-title-right">
          <button id="btn-run" className={`vs-run ${running ? 'stop' : 'go'}`} title={running ? 'Stop (F5)' : `Run ${app.fileName(runId)} (F5)`} onClick={() => app.run('run.toggle')}>
            <Icon name={running ? 'stop' : 'play'} size={13} />{running ? 'Stop' : 'Run'}
          </button>
          <button className="vs-icon" id="btn-restart" title="Restart" disabled={!running} onClick={() => app.run('run.restart')}><Icon name="rotate" size={14} /></button>
          <DebugButton app={app} cls="vs-icon wide" />
          <button className="vs-icon" title="Verify the open file (Ctrl+Shift+B)" onClick={() => app.run('run.verify')}><Icon name="check" size={15} /></button>
          <WorkspaceSwitch app={app} />
          <span className="vs-saved"><SaveSmall app={app} /></span>
        </div>
      </header>

      <div className="vs-main">
        {/* ---------------------------------------------------------------- activity bar */}
        <nav className="vs-activity" aria-label="Activity bar">
          {([['explorer', 'file', 'Explorer'], ['search', 'search', 'Search'], ...PANEL_VIEWS.map((v) => [v.id, v.icon, v.title] as const)] as [PanelView, string, string][]).map(([id, ic, label]) => (
            <button key={id} className={`act-btn${(id === 'properties' ? L.aux : L.activity === id) ? ' on' : ''}`} title={id === 'properties' ? 'Properties panel on the right (show / hide)' : label} aria-label={label} data-activity={id}
              onClick={() => set((l) => (id === 'properties' ? { ...l, aux: !l.aux } : { ...l, activity: l.activity === id ? null : id }))}>
              <Icon name={ic} size={22} />
              {id === 'assistant' && nErr > 0 && <i className="act-badge">{nErr}</i>}
            </button>
          ))}
          <span className="sp" />
          {app.user ? (
            <Dropdown className="user-menu" id="user-menu" align="left" button={(_o, toggle) => <button className="act-btn" title="Account" onClick={toggle}><Avatar app={app} size={24} /></button>}>
              {(closeMenu) => (<>
                <div className="who"><b id="user-name">{app.user!.name}</b><span id="user-email">{app.user!.email}</span></div>
                <hr />
                <CommandItem app={app} id="file.projects" close={closeMenu} />
                <CommandItem app={app} id="account.settings" close={closeMenu} />
                <button className="dd-item" data-act="logout" onClick={() => { closeMenu(); app.run('account.logout'); }}><span className="dd-check" /><Icon name="upload" size={15} /><span className="dd-label">Log out</span></button>
              </>)}
            </Dropdown>
          ) : null}
          <Dropdown align="left" className="act-settings" button={(_o, toggle) => <button className="act-btn" title="Manage" onClick={toggle}><Icon name="keyboard" size={21} /></button>}>
            {(closeMenu) => (<>
              <CommandItem app={app} id="view.palette" close={closeMenu} />
              <CommandItem app={app} id="help.shortcuts" close={closeMenu} />
              <CommandItem app={app} id="view.problems" close={closeMenu} />
              <CommandItem app={app} id="view.output" close={closeMenu} />
              <CommandItem app={app} id="view.serial" close={closeMenu} />
              <hr />
              <CommandItem app={app} id="view.workspace" close={closeMenu} label="Switch to the Studio workspace" arg="studio" />
            </>)}
          </Dropdown>
        </nav>

        {/* ---------------------------------------------------------------- side bar */}
        {L.activity && (
          <aside className="vs-side side-panel" style={{ width: L.sideW }}>
            <PanelBody app={app} view={L.activity === 'properties' ? 'explorer' : L.activity} extra={{
              explorer: <Explorer app={app} files={files} runId={runId} activeKey={activeKey} open={open} onContext={(e, file) => { e.preventDefault(); e.stopPropagation(); setCtx({ x: e.clientX, y: e.clientY, file }); }} />,
              search: <SearchView app={app} files={files} open={open} />,
            }} />
            <div className="vs-sash v" onPointerDown={(e) => dragSide(e, 'side')} />
          </aside>
        )}

        {/* ---------------------------------------------------------------- editors + panel */}
        <div className="vs-work">
          <div className="vs-groups">
            {groups.map((g, gi) => (
              <section key={gi} className={`vs-group${gi === L.focused ? ' focused' : ''}`} onPointerDownCapture={() => gi !== L.focused && set((l) => ({ ...l, focused: gi }))}>
                <div className="vs-tabs" role="tablist" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const k = e.dataTransfer.getData('text/tab'); if (k) moveTab(k, gi); }}>
                  {g.tabs.map((k) => {
                    const t = tabInfo(k);
                    return (
                      <div key={k} role="tab" aria-selected={g.active === k} className={`vs-tab${g.active === k ? ' on' : ''}${g.preview === k ? ' preview' : ''}`} draggable data-tab={k} title={t.title}
                        onDragStart={(e) => e.dataTransfer.setData('text/tab', k)}
                        onDrop={(e) => { e.stopPropagation(); const from = e.dataTransfer.getData('text/tab'); if (from && from !== k) moveTab(from, gi, k); }}
                        onClick={() => activate(gi, k)} onDoubleClick={() => set((l) => ({ ...l, groups: l.groups.map((x, i) => (i === gi ? { ...x, preview: null } : x)) }))}
                        onAuxClick={(e) => { if (e.button === 1) close(gi, k); }}>
                        <span className={`tab-ico ${t.folder}`}><Icon name={t.icon} size={14} /></span>
                        <span className="tab-name">{t.name}</span>
                        {'run' in t && t.run && <i className="tab-run" title="Run target">▶</i>}
                        <button className="tab-x" title="Close (Ctrl+W)" onClick={(e) => { e.stopPropagation(); close(gi, k); }}>×</button>
                      </div>
                    );
                  })}
                  <span className="sp" />
                  {g.active?.startsWith('code:') && <button className="vs-icon" title="Run this file" onClick={() => app.run('code.runThis', g.active!.slice(5))}><Icon name="play" size={13} /></button>}
                  <button className="vs-icon" title="Split editor right (Ctrl+\)" disabled={g.tabs.length < 2} onClick={() => { set((l) => ({ ...l, focused: gi })); if (g.active) moveTab(g.active, gi + 1); }}><Icon name="viewRight" size={14} /></button>
                </div>
                {g.active && <Breadcrumbs app={app} info={tabInfo(g.active)} />}
                <div className="vs-editor">
                  {!g.active && <EmptyGroup app={app} />}
                  {g.active && <TabBody app={app} k={g.active} ownsEditor={gi === editorGroup} onShowHere={() => activate(gi, g.active!)} />}
                </div>
              </section>
            ))}
          </div>
          {L.panelOpen && (
            <section className="vs-panel" style={{ height: L.panelH }}>
              <div className="vs-sash h" onPointerDown={(e) => dragSide(e, 'panel')} />
              <div className="vs-panel-tabs">
                {([['problems', 'Problems'], ['output', 'Output'], ['serial', 'Serial Monitor'], ['debug', 'Debug'], ['ros', 'ROS 2']] as const).map(([id, label]) => (
                  <button key={id} className={`ptab${L.panelTab === id ? ' on' : ''}`} data-tab={id} onClick={() => { set((l) => ({ ...l, panelTab: id })); if (id === 'serial') app.serialUnread = false; }}>
                    {label}{id === 'problems' && problems.length > 0 && <i className="ptab-count">{problems.length}</i>}{id === 'serial' && app.serialUnread && L.panelTab !== 'serial' && <i className="unread" />}
                  </button>
                ))}
                <span className="sp" />
                {L.panelTab === 'output' && <button className="vs-icon" title="Clear output" onClick={() => { app.output.length = 0; app.changed(); }}><Icon name="trash" size={14} /></button>}
                <button className="vs-icon" title={L.panelH > 400 ? 'Restore panel size' : 'Maximize panel'} onClick={() => set((l) => ({ ...l, panelH: l.panelH > 400 ? 220 : window.innerHeight - 260 }))}><Icon name="maximize" size={13} /></button>
                <button className="vs-icon" title="Close panel (Ctrl+J)" onClick={() => set((l) => ({ ...l, panelOpen: false }))}>×</button>
              </div>
              <div className="vs-panel-body">
                {L.panelTab === 'problems' && <ProblemsList app={app} />}
                {L.panelTab === 'output' && <OutputList app={app} />}
                {L.panelTab === 'serial' && <Slot app={app} id="serial" />}
                {L.panelTab === 'debug' && <DebugPanel app={app} />}
                {L.panelTab === 'ros' && <RosPanel app={app} />}
              </div>
            </section>
          )}
        </div>

        {/* ---------------------------------------------------------------- properties (right) */}
        {L.aux && (
          <aside className="vs-side vs-props side-panel right" id="props-panel" style={{ width: L.auxW || 300 }}>
            <button className="sp-close" title="Hide Properties" onClick={() => set((l) => ({ ...l, aux: false }))}>×</button>
            <PanelBody app={app} view="properties" />
            <div className="vs-sash v left" onPointerDown={(e) => dragSide(e, 'aux')} />
          </aside>
        )}
      </div>

      {/* ---------------------------------------------------------------- status bar */}
      <footer className="vs-status" id="statusbar">
        <button className="sb-item sb-remote" title="Workspace: Code. Click for Studio." onClick={() => app.setWorkspace('studio')}><Icon name="cube" size={12} />OpenBench</button>
        <button className={`sb-item${running ? ' live' : ''}`} title={running ? 'Stop (F5)' : 'Run (F5)'} onClick={() => app.run('run.toggle')}><Icon name={running ? 'stop' : 'play'} size={11} />{running ? 'Running' : 'Stopped'}{running && <> <SimClock app={app} /></>}</button>
        {app.keyboardOn && <button className="sb-item kbd-badge" title="Your keys go to the running code. Click or press Esc to stop." onClick={() => app.run('run.keyboard')}>⌨ Keyboard input ON · Esc</button>}
        <button id="st-problems" className={`sb-item${nErr ? ' has' : ''}`} onClick={() => set((l) => ({ ...l, panelOpen: true, panelTab: 'problems' }))} title="Problems">
          <span>{nErr ? `${nErr} problem${nErr > 1 ? 's' : ''}` : 'No problems'}</span><span className="sb-warn">⚠ {nWarn}</span>
        </button>
        <span className="sb-item lo" id="st-xy">X — Z —</span>
        <span className="grow" />
        {activeKey.startsWith('code:') && <span className="sb-item">Ln {app.cursor.line}, Col {app.cursor.col}</span>}
        <span className="sb-item lo">Spaces: {(tabInfo(activeKey) as { lang?: string }).lang === 'python' ? 4 : 2}</span>
        <span className="sb-item">{(tabInfo(activeKey) as { lang?: string }).lang === 'python' ? 'Python' : activeKey.startsWith('code:') ? 'Arduino C++' : 'Circuit'}</span>
        <span className="sb-item" title="Run target">▶ {app.fileName(runId)}</span>
        <span className="sb-item">{app.world.circuitDescription().board?.name || 'No board'}</span>
        <span className="sb-item lo" id="st-count">{Object.keys(app.store.state.parts).length} parts · {Object.keys(app.store.state.wires).length} wires</span>
      </footer>

      {ctx && (
        <div className="ctx-menu" style={{ left: ctx.x, top: ctx.y }} onClick={(e) => e.stopPropagation()}>
          {[['code.open', 'Open'], ['code.runThis', 'Run this file'], ['code.setRun', 'Set as run target'], ['run.verify', 'Verify'], ['-'], ['code.duplicate', 'Duplicate'], ['code.rename', 'Rename…'], ['code.delete', 'Delete']].map(([id, label], i) => (
            id === '-' ? <hr key={i} /> : (
              <button key={id} className="dd-item" disabled={(id === 'code.rename' || id === 'code.delete') && ctx.file === 'main'}
                onClick={() => { const f = ctx.file; setCtx(null); if (id === 'code.open') open(`code:${f}`); else app.run(id, f); }}>
                <span className="dd-check" /><span className="dd-label">{label}</span>
              </button>
            )
          ))}
        </div>
      )}
      {palette && <CommandPalette app={app} mode={palette} onClose={() => setPalette(null)} />}
      {tour && <Tour onClose={() => setTour(false)} />}
    </div>
  );
}

function SaveSmall({ app }: { app: AnyApp }) {
  const st = app.saveState as string;
  return <span className={`saved${st === 'saving' || st === 'pending' || st === 'loading' ? ' busy' : ''}${st === 'error' || st === 'auth' ? ' err' : ''}`} id="saved">{({ pending: 'Unsaved changes', saving: 'Saving…', saved: 'Saved', error: 'Offline – retrying…', auth: 'Signed out – log in to save', loading: 'Loading…' } as Record<string, string>)[st] || 'Saved'}</span>;
}

function Breadcrumbs({ app, info }: { app: AnyApp; info: { name: string; folder: string; icon: string } }) {
  return (
    <div className="vs-crumbs">
      <span>{app.store.state.name}</span><Icon name="chevronRight" size={12} /><span>{info.folder}</span><Icon name="chevronRight" size={12} />
      <span className="crumb-file"><Icon name={info.icon} size={13} />{info.name}</span>
    </div>
  );
}

function EmptyGroup({ app }: { app: AnyApp }) {
  return (
    <div className="vs-empty">
      <div className="vs-empty-logo"><Icon name="cube" size={64} /></div>
      <table>
        <tbody>
          {[['Show all commands', 'Ctrl+Shift+P'], ['Go to file', 'Ctrl+P'], ['Run / stop', 'F5'], ['Verify the open file', 'Ctrl+Shift+B'], ['Toggle panel', 'Ctrl+J']].map(([l, k]) => <tr key={l}><td>{l}</td><td><kbd>{k}</kbd></td></tr>)}
        </tbody>
      </table>
      <button className="vs-link" onClick={() => app.reveal('bench')}>Open the 3D bench</button>
    </div>
  );
}

function TabBody({ app, k, ownsEditor, onShowHere }: { app: AnyApp; k: TabKey; ownsEditor: boolean; onShowHere: () => void }) {
  if (k.startsWith('code:')) {
    if (ownsEditor && app.openFile === k.slice(5)) return <Slot app={app} id="editor" className="fill" />;
    return <div className="vs-elsewhere"><p>{app.fileName(k.slice(5))} is shown in the other editor group.</p><button className="vs-link" onClick={onShowHere}>Show it here</button></div>;
  }
  if (k === 'view:browser') return <VirtualBrowser app={app} />;
  if (k.startsWith('view:')) {
    const id = k.slice(5) as 'bench' | 'breadboard' | 'schematic' | 'pcb' | 'play';
    const wid = id === 'bench' ? 'viewport' : id;
    return <Slot app={app} id={wid} className="fill" {...viewHooks(app, wid)} />;
  }
  return <DocView app={app} id={k.slice(4)} />;
}

/** Generated documents: parts & cost, the wiring guide and the KiCad netlist (read-only). */
function DocView({ app, id }: { app: AnyApp; id: string }) {
  const ctx = { store: app.store, world: app.world, schematic: app.schematic, sceneView: app.sceneView, view: app.view, onKit: (cur: string) => app.run('file.kit', cur) };
  const text = useMemo(() => {
    if (id === 'bom') return '';
    if (id === 'netlist') return app.schematic.netlist();
    const fin = finalBuild(ctx);
    try {
      const bom = billOfMaterials(fin);
      return wiringGuide({ ...fin, bom: bom as any, cur: (() => { try { return localStorage.getItem('openbench.currency') || 'USD'; } catch { return 'USD'; } })(), info: fin.info as any, fileNames: { code: app.fileName(app.runFile()) } });
    } finally { fin.cleanup(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, app.version]);
  if (id === 'bom') return <div className="vs-doc bom"><PartsWindow ctx={ctx} onClose={() => {}} inline /></div>;
  return (
    <div className="vs-doc">
      <div className="doc-bar"><span>{id === 'guide' ? 'Step-by-step wiring guide (the final build)' : 'KiCad netlist: File › Import › Netlist in the PCB editor'}</span><span className="sp" />
        <button className="vs-btn" onClick={() => navigator.clipboard?.writeText(text).then(() => app.toast('Copied.'))}>Copy</button></div>
      <pre className="doc-text">{text}</pre>
    </div>
  );
}

// ------------------------------------------------------------------ side bar views
function Section({ title, children, actions, defaultOpen = true }: { title: string; children: ReactNode; actions?: ReactNode; defaultOpen?: boolean }) {
  const [openS, setOpen] = useState(defaultOpen);
  return (
    <div className={`side-sec${openS ? '' : ' closed'}`}>
      <div className="side-sec-head" onClick={() => setOpen(!openS)}><span className="caret">{openS ? '▾' : '▸'}</span><b>{title}</b><span className="sp" /><span onClick={(e) => e.stopPropagation()} className="sec-acts">{actions}</span></div>
      {openS && <div className="side-sec-body">{children}</div>}
    </div>
  );
}

function Explorer({ app, files, runId, activeKey, open, onContext }: { app: AnyApp; files: any[]; runId: string; activeKey: string; open: (k: string, o?: { preview?: boolean }) => void; onContext: (e: React.MouseEvent, file: string) => void }) {
  const [folders, setFolders] = useState<Record<string, boolean>>({ code: true, circuit: true, docs: true });
  const Folder = ({ id, children }: { id: string; children: ReactNode }) => (
    <>
      <div className="tree-row folder" onClick={() => setFolders((f) => ({ ...f, [id]: !f[id] }))}><span className="caret">{folders[id] ? '▾' : '▸'}</span><Icon name={folders[id] ? 'layers' : 'layers'} size={14} />{id}</div>
      {folders[id] && children}
    </>
  );
  const Row = ({ k, name, icon, badge, run, onCtx }: { k: string; name: string; icon: string; badge?: string; run?: boolean; onCtx?: (e: React.MouseEvent) => void }) => (
    <div className={`tree-row file${activeKey === k ? ' on' : ''}`} data-file={k} onClick={() => open(k, { preview: true })} onDoubleClick={() => open(k)} onContextMenu={onCtx}>
      <span className={`tab-ico ${k.split(':')[0]}`}><Icon name={icon} size={14} /></span><span className="tree-name">{name}</span>
      {run && <i className="tab-run" title="Run target">▶</i>}{badge && <i className={`tree-badge ${badge.toLowerCase()}`}>{badge}</i>}
    </div>
  );
  return (
    <>
      <div className="side-title">Explorer</div>
      <div className="side-scroll">
        <Section title={app.store.state.name} actions={<>
          <button className="vs-icon" title="New File…" onClick={() => app.run('code.new')}><Icon name="newFile" size={16} /></button>
          <button className="vs-icon" title="Expand All" onClick={() => setFolders({ code: true, circuit: true, docs: true })}><Icon name="expandAll" size={16} /></button>
          <button className="vs-icon" title="Refresh Explorer" onClick={() => { app.schematic.refresh(); app.breadboard.refresh(); app.changed(); }}><Icon name="refresh" size={16} /></button>
          <button className="vs-icon" title="Collapse All" onClick={() => setFolders({ code: false, circuit: false, docs: false })}><Icon name="collapseAll" size={16} /></button>
        </>}>
          <Folder id="code">
            {files.map((f) => <Row key={f.id} k={`code:${f.id}`} name={f.name} icon="file" run={f.id === runId} badge={f.main ? (f.auto ? 'AUTO' : 'EDITED') : undefined} onCtx={(e) => onContext(e, f.id)} />)}
          </Folder>
          <Folder id="circuit">
            {Object.entries(VIEW_FILES).map(([id, v]) => <Row key={id} k={`view:${id}`} name={v.name} icon={v.icon} />)}
          </Folder>
          <Folder id="docs">
            {Object.entries(DOC_FILES).map(([id, v]) => <Row key={id} k={`doc:${id}`} name={v.name} icon={v.icon} />)}
          </Folder>
        </Section>
        <Section title="Outline · parts on the bench">
          {app.partsList().map((p: { id: string; name: string; category: string }) => (
            <div key={p.id} className={`tree-row part${app.view.selection?.kind === 'part' && app.view.selection.id === p.id ? ' on' : ''}`} onClick={() => { app.reveal('bench'); app.controller.select({ kind: 'part', id: p.id }); }}>
              <Icon name="chip" size={13} /><span className="tree-name">{p.name}</span><span className="tree-dim">{p.category}</span>
            </div>
          ))}
          {!app.partsList().length && <div className="side-note">The bench is empty. Open the Parts library to add parts.</div>}
        </Section>
      </div>
    </>
  );
}

function SearchView({ app, files, open }: { app: AnyApp; files: any[]; open: (k: string) => void }) {
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    return files.map((f) => ({ f, lines: f.text.split('\n').map((l: string, i: number) => ({ l, i })).filter(({ l }: { l: string }) => l.toLowerCase().includes(t)).slice(0, 50) })).filter((x) => x.lines.length);
  }, [q, files]);
  return (
    <>
      <div className="side-title">Search</div>
      <div className="side-search"><input ref={input} placeholder="Search code" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /></div>
      <div className="side-scroll">
        {hits.map(({ f, lines }) => (
          <div key={f.id} className="search-file">
            <div className="tree-row folder"><Icon name="file" size={13} />{f.name}<span className="tree-dim">{lines.length}</span></div>
            {lines.map(({ l, i }: { l: string; i: number }) => (
              <div key={i} className="tree-row hit" onClick={() => { open(`code:${f.id}`); setTimeout(() => app.codePanel.jumpTo(i + 1), 0); }}>
                <span className="hit-ln">{i + 1}</span><span className="hit-text">{l.trim()}</span>
              </div>
            ))}
          </div>
        ))}
        {q.trim().length >= 2 && !hits.length && <div className="side-note">No results in the code files.</div>}
        {q.trim().length >= 2 && <button className="vs-btn wide" onClick={() => { app.reveal('parts'); app.searchParts(q.trim()); }}>Search parts for “{q.trim()}”</button>}
      </div>
    </>
  );
}
