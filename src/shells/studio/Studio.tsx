// Studio workspace ("lab instrument"): command bar on top, an icon rail with ONE side panel holding every
// feature (parts, properties, assistant, code & run, build & cost, view & bench), the bench (3D / 2D
// breadboard / schematic) in the middle with a floating tool pill, and a dock for code files, the Serial
// Monitor, problems and output.
import { useEffect, useRef, useState } from 'react';
import { useApp, type ViewId } from '../../app/app.ts';
import { DebugButton, Avatar, CommandItem, CommandPalette, Dropdown, Icon, OutputList, ProblemsList, ProjectName, SaveBadge, SimClock, Slot, WorkspaceSwitch, useKeys, viewHooks, type AnyApp, type PaletteMode } from '../common.tsx';
import { Tour, tourSeen } from '../Tour.tsx';
import { DebugPanel } from '../../ui/DebugPanel.tsx';
import { RosPanel } from '../../ui/RosPanel.tsx';
import { VirtualBrowser } from '../../ui/VirtualBrowser.tsx';
import { PANEL_VIEWS, PanelBody, type PanelView } from '../SidePanel.tsx';

type DockTab = 'code' | 'serial' | 'problems' | 'output' | 'debug' | 'ros';
const VIEWS: [ViewId, string, string][] = [['bench', 'Bench 3D', 'cube'], ['breadboard', 'Breadboard 2D', 'breadboard'], ['schematic', 'Schematic', 'schematic'], ['pcb', 'PCB', 'chip'], ['play', 'Play area', 'arena'], ['browser', 'Browser', 'globe']];
const LS = 'openbench.studio';
const loadLayout = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch { return {}; } };

export function Studio({ app: a }: { app: AnyApp }) {
  const app = useApp(a) as AnyApp;
  const saved = useRef(loadLayout()).current;
  const [viewId, setViewId] = useState<ViewId>('bench');
  // Left panel: every feature except Properties, which has its own panel on the right.
  const [panel, setPanel] = useState<PanelView | null>(saved.panel === null ? null : PANEL_VIEWS.some((v) => v.id === saved.panel && v.id !== 'properties') ? saved.panel : 'parts');
  const [props, setProps] = useState<boolean>(saved.props !== false);
  const [propsW, setPropsW] = useState<number>(saved.propsW || 320);
  const [panelW, setPanelW] = useState<number>(saved.panelW || 320);
  const [dock, setDock] = useState<DockTab>('code');
  const [dockOpen, setDockOpen] = useState<boolean>(saved.dockOpen !== false);
  const [dockH, setDockH] = useState<number>(saved.dockH || 260);
  const [palette, setPalette] = useState<PaletteMode | null>(null);
  // First-run guided tour (once; Help › Take the tour opens it again).
  const [tour, setTour] = useState(false);
  useEffect(() => { const t = setTimeout(() => { if (!tourSeen()) setTour(true); }, 900); (app as any).openTour = () => setTour(true); return () => { clearTimeout(t); (app as any).openTour = null; }; }, [app]);
  const focus = document.body.classList.contains('focus');
  useEffect(() => { try { localStorage.setItem(LS, JSON.stringify({ panel, panelW, props, propsW, dockOpen, dockH })); } catch { /* storage off */ } }, [panel, panelW, props, propsW, dockOpen, dockH]);

  // The app asks to show something (an error in the code, Serial output, a part to inspect …).
  useEffect(() => {
    app.onReveal = (what: string) => {
      if (what === 'bench' || what === 'breadboard' || what === 'schematic' || what === 'pcb' || what === 'play' || what === 'browser') setViewId(what);
      else if (what === 'code' || what === 'serial' || what === 'problems' || what === 'output' || what === 'debug' || what === 'ros') { setDock(what); setDockOpen(true); if (what === 'serial') app.serialUnread = false; }
      else if (what === 'parts') { setPanel('parts'); document.body.classList.remove('focus'); }
      else if (what === 'docs' || what === 'examples' || what === 'shapes' || what === 'iot') { setPanel(what); document.body.classList.remove('focus'); }
      else if (what === 'inspector') { if (!document.body.classList.contains('focus')) setProps(true); }
    };
    app.onViewClosed = () => setViewId('bench');
    app.openPalette = () => setPalette('all');
    return () => { app.onReveal = null; app.onViewClosed = null; app.openPalette = null; };
  }, [app]);
  useKeys((e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'p') { setPalette('files'); return true; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'k') { setPalette('all'); return true; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'b') { setPanel((p) => (p ? null : 'parts')); return true; }
    if (mod && e.key.toLowerCase() === 'j') { setDockOpen((o) => !o); return true; }
    if (mod && e.key === '`') { setDock('serial'); setDockOpen(true); return true; }
    return false;
  });

  const files = app.files();
  const runId = app.runFile();
  const problems = app.problems();
  const nErr = problems.filter((p: { level: string }) => p.level === 'error').length;
  const running = app.sim.running;
  // The hint and panels inside the view start below the floating tools, however many rows they wrap to.
  const stageRef = useRef<HTMLDivElement>(null), toolsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = toolsRef.current, st = stageRef.current;
    if (!t || !st) return;
    const ro = new ResizeObserver(() => st.style.setProperty('--st-tools-h', `${Math.ceil(t.getBoundingClientRect().height)}px`));
    ro.observe(t);
    return () => ro.disconnect();
  }, []);
  const C = (id: string, label?: string) => {
    const c = app.commands.get(id);
    if (!c) return null;
    const disabled = c.enabled ? !c.enabled() : false;
    return (
      <button className={`pill-btn${c.active?.() ? ' on' : ''}`} disabled={disabled} title={`${c.title || c.label}${c.keys ? ` (${c.keys})` : ''}`} onClick={() => app.run(id)} data-cmd={id}>
        <Icon name={c.icon || 'dots'} size={17} />{label && <span>{label}</span>}
      </button>
    );
  };
  const drag = (e: React.PointerEvent, which: 'dock' | 'panel' | 'props') => {
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, h0 = dockH, w0 = which === 'props' ? propsW : panelW;
    const move = (ev: PointerEvent) => {
      if (which === 'dock') setDockH(Math.max(140, Math.min(window.innerHeight - 240, h0 + y0 - ev.clientY)));
      else if (which === 'props') setPropsW(Math.max(240, Math.min(Math.min(560, window.innerWidth * 0.45), w0 - (ev.clientX - x0))));
      else setPanelW(Math.max(240, Math.min(Math.min(560, window.innerWidth * 0.45), w0 + ev.clientX - x0)));
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const showPanel = panel && !focus;
  const showProps = props && !focus;

  return (
    <div className={`st-app${focus ? ' focus' : ''}`}>
      {/* ---------------------------------------------------------------- command bar */}
      <header className="st-bar" id="topbar">
        <div className="st-brand"><span className="st-logo"><Icon name="cube" size={16} /></span><b>OpenBench</b></div>
        <div className="st-project">
          <ProjectName app={app} />
          <SaveBadge app={app} />
          <Dropdown className="st-filemenu" id="file-menu" button={(open, toggle) => <button className="bar-btn icon" aria-expanded={open} title="Project menu" onClick={toggle}><Icon name="chevron" size={15} /></button>}>
            {(close) => (<>
              <CommandItem app={app} id="file.new" close={close} />
              <CommandItem app={app} id="example.browse" close={close} />
              <CommandItem app={app} id="file.projects" close={close} />
              <CommandItem app={app} id="file.copy" close={close} />
              <CommandItem app={app} id="file.open" close={close} />
              <CommandItem app={app} id="file.save" close={close} />
              <hr />
              <CommandItem app={app} id="file.kit" close={close} />
              <CommandItem app={app} id="file.parts" close={close} />
              <CommandItem app={app} id="file.exportCode" close={close} />
              <hr />
              <CommandItem app={app} id="help.tour" close={close} />
              <CommandItem app={app} id="help.shortcuts" close={close} />
            </>)}
          </Dropdown>
        </div>
        <div className="st-history">
          <button className="bar-btn icon" id="btn-undo" title="Undo (Ctrl+Z)" disabled={!app.store.undoStack.length} onClick={() => app.run('edit.undo')}><Icon name="undo" size={16} /></button>
          <button className="bar-btn icon" id="btn-redo" title="Redo (Ctrl+Y)" disabled={!app.store.redoStack.length} onClick={() => app.run('edit.redo')}><Icon name="redo" size={16} /></button>
        </div>
        <div className="st-run">
          <button id="btn-run" className={`run-btn ${running ? 'stop' : 'go'}`} title={running ? 'Stop the simulation (F5)' : `Run ${app.fileName(runId)} and power the circuit (F5)`} onClick={() => app.run('run.toggle')}>
            <Icon name={running ? 'stop' : 'play'} size={14} /><span>{running ? 'Stop' : 'Run'}</span>
          </button>
          <button className="bar-btn icon" id="btn-restart" title="Restart (reset the board)" disabled={!running} onClick={() => app.run('run.restart')}><Icon name="rotate" size={15} /></button>
          <DebugButton app={app} cls="bar-btn" />
          <SimClock app={app} />
          <button className="st-target" title="Run target — change it in Code & run" onClick={() => setPanel('code')}>{app.fileName(runId)}</button>
        </div>
        <span className="sp" />
        <button className="st-search" onClick={() => setPalette('all')} title="Commands, files, parts, examples and docs (Ctrl+K)"><Icon name="search" size={15} /><span>Search everything</span><kbd>Ctrl K</kbd></button>
        <WorkspaceSwitch app={app} />
        {app.user && (
          <Dropdown className="user-menu" id="user-menu" align="right" button={(_open, toggle) => <button className="avatar-btn" title="Account" onClick={toggle}><Avatar app={app} /></button>}>
            {(close) => (<>
              <div className="who"><b id="user-name">{app.user!.name}</b><span id="user-email">{app.user!.email}</span></div>
              <hr />
              <CommandItem app={app} id="file.projects" close={close} />
              <CommandItem app={app} id="account.settings" close={close} />
              <hr />
              <button className="dd-item" data-act="logout" onClick={() => { close(); app.run('account.logout'); }}><span className="dd-check" /><Icon name="upload" size={15} /><span className="dd-label">Log out</span></button>
            </>)}
          </Dropdown>
        )}
      </header>

      <div className="st-body">
        {/* ---------------------------------------------------------------- rail + the side panel */}
        <nav className="st-rail" aria-label="Side panel">
          {PANEL_VIEWS.map((v) => (
            <button key={v.id} className={`rail-btn${(v.id === 'properties' ? showProps : showPanel && panel === v.id) ? ' on' : ''}`} title={v.id === 'properties' ? 'Properties panel on the right (show / hide)' : v.title} data-panel={v.id}
              onClick={() => { document.body.classList.remove('focus'); if (v.id === 'properties') setProps(!showProps); else setPanel(showPanel && panel === v.id ? null : v.id); }}>
              <Icon name={v.icon} size={19} /><span>{v.label}</span>
              {v.id === 'assistant' && nErr > 0 && <i className="rail-badge">{nErr}</i>}
            </button>
          ))}
          <span className="sp" />
          <button className={`rail-btn${focus ? ' on' : ''}`} title="Focus the bench: hide the panels (F)" onClick={() => app.run('view.focus')}><Icon name="maximize" size={19} /></button>
        </nav>
        {showPanel && (
          <aside className="side-panel" style={{ width: panelW }} aria-label="Side panel">
            <button className="sp-close" title="Hide the panel (Ctrl+B)" onClick={() => setPanel(null)}>×</button>
            <PanelBody app={app} view={panel!} />
            <div className="sp-sash" onPointerDown={(e) => drag(e, 'panel')} />
          </aside>
        )}

        {/* ---------------------------------------------------------------- centre */}
        <main className="st-center">
          <div className="st-stage" ref={stageRef}>
            <div className="st-tools" ref={toolsRef}>
              <div className="st-views" role="tablist" aria-label="View">
                {VIEWS.map(([id, label, ic]) => (
                  <button key={id} role="tab" aria-selected={viewId === id} className={viewId === id ? 'on' : ''} data-view={id} title={label} onClick={() => setViewId(id)}><Icon name={ic} size={15} /><span>{label}</span></button>
                ))}
              </div>
              {viewId === 'bench' && (
                <div className="st-pill" role="toolbar" aria-label="Bench tools">
                  {C('bench.select', 'Select')}{C('bench.wire', 'Wire')}
                  <i className="pill-sep" />
                  {C('edit.rotate', 'Rotate')}{C('edit.duplicate', 'Duplicate')}{C('edit.delete', 'Delete')}{C('edit.straighten', 'Straighten')}
                  <i className="pill-sep" />
                  {C('view.labels', 'Labels')}
                </div>
              )}
            </div>
            <div className="st-viewbox">
              {viewId === 'bench' && <Slot app={app} id="viewport" {...viewHooks(app, 'viewport')} />}
              {viewId === 'breadboard' && <Slot app={app} id="breadboard" {...viewHooks(app, 'breadboard')} />}
              {viewId === 'schematic' && <Slot app={app} id="schematic" {...viewHooks(app, 'schematic')} />}
              {viewId === 'pcb' && <Slot app={app} id="pcb" {...viewHooks(app, 'pcb')} />}
              {viewId === 'play' && <Slot app={app} id="play" {...viewHooks(app, 'play')} />}
              {viewId === 'browser' && <VirtualBrowser app={app} />}
            </div>
          </div>

          {/* ---------------------------------------------------------------- dock */}
          <section className={`st-dock${dockOpen ? '' : ' closed'}`} style={dockOpen ? { height: dockH } : undefined}>
            {dockOpen && <div className="dock-resize" onPointerDown={(e) => drag(e, 'dock')} title="Drag to resize" />}
            <div className="dock-tabs" role="tablist">
              {files.map((f) => (
                <button key={f.id} role="tab" aria-selected={dock === 'code' && app.openFile === f.id} className={`dock-tab file${dock === 'code' && app.openFile === f.id ? ' on' : ''}`} data-file={f.id}
                  title={f.main ? 'Generated from the wiring' : 'Your own code file'} onClick={() => { app.setOpenFile(f.id); setDock('code'); setDockOpen(true); }}>
                  {f.id === runId && <i className="run-dot" title="Run target" />}<Icon name="file" size={13} />{f.name}
                </button>
              ))}
              <button className="dock-tab add" title="New code file for this circuit" onClick={() => app.run('code.new')}><Icon name="plus" size={14} /></button>
              <i className="dock-sep" />
              <button role="tab" className={`dock-tab${dock === 'serial' ? ' on' : ''}`} data-tab="serial" onClick={() => { setDock('serial'); setDockOpen(true); app.serialUnread = false; }}>Serial monitor{app.serialUnread && dock !== 'serial' && <i className="unread" />}</button>
              <button role="tab" className={`dock-tab${dock === 'problems' ? ' on' : ''}`} onClick={() => { setDock('problems'); setDockOpen(true); }}>Problems{problems.length > 0 && <i className={`count ${nErr ? 'err' : 'warn'}`}>{problems.length}</i>}</button>
              <button role="tab" className={`dock-tab${dock === 'output' ? ' on' : ''}`} onClick={() => { setDock('output'); setDockOpen(true); }}>Output</button>
              <button role="tab" className={`dock-tab${dock === 'debug' ? ' on' : ''}`} data-tab="debug" onClick={() => { setDock('debug'); setDockOpen(true); }}>Debug{(app.sim as any).debugger.paused && <i className="unread" />}</button>
              <button role="tab" className={`dock-tab${dock === 'ros' ? ' on' : ''}`} data-tab="ros" onClick={() => { setDock('ros'); setDockOpen(true); }}>ROS 2</button>
              <span className="sp" />
              {dock === 'code' && (<>
                <button className="dock-act" title="Compile the open file without running it (Ctrl+Shift+B)" onClick={() => app.run('run.verify')}><Icon name="check" size={14} /><span>Verify</span></button>
                <button className="dock-act icon" title="Code & run panel: files, run target, language" onClick={() => setPanel('code')}><Icon name="dots" size={15} /></button>
              </>)}
              <button className="dock-act icon" title={dockOpen ? 'Hide the dock (Ctrl+J)' : 'Show the dock (Ctrl+J)'} onClick={() => setDockOpen(!dockOpen)}><span style={{ display: 'inline-flex', transform: dockOpen ? 'none' : 'rotate(180deg)' }}><Icon name="chevron" size={16} /></span></button>
            </div>
            {dockOpen && (
              <div className="dock-body">
                {dock === 'code' && <Slot app={app} id="editor" />}
                {dock === 'serial' && <Slot app={app} id="serial" />}
                {dock === 'problems' && <ProblemsList app={app} />}
                {dock === 'output' && <OutputList app={app} />}
                {dock === 'debug' && <DebugPanel app={app} />}
                {dock === 'ros' && <RosPanel app={app} />}
              </div>
            )}
          </section>
        </main>

        {/* ---------------------------------------------------------------- properties (right) */}
        {showProps && (
          <aside className="side-panel right" id="props-panel" style={{ width: propsW }} aria-label="Properties">
            <button className="sp-close" title="Hide Properties" onClick={() => setProps(false)}>×</button>
            <PanelBody app={app} view="properties" />
            <div className="sp-sash" onPointerDown={(e) => drag(e, 'props')} />
          </aside>
        )}
      </div>

      {/* ---------------------------------------------------------------- status bar */}
      <footer className="st-status" id="statusbar">
        <span className={`st-state${running ? ' live' : ''}`}><i />{running ? 'Running' : 'Stopped'}</span>
        {app.keyboardOn && <button className="kbd-badge" title="Your keys go to the running code. Click or press Esc to stop." onClick={() => app.run('run.keyboard')}>⌨ Keyboard input ON · Esc</button>}
        <span className="lo">{app.world.circuitDescription().board?.name || 'No board'}</span>
        <span id="st-count">Parts <b>{Object.keys(app.store.state.parts).length}</b> · Wires <b>{Object.keys(app.store.state.wires).length}</b></span>
        <span id="st-xy" className="lo">X — Z —</span>
        <span id="st-nav" className="lo">Arrows <b>{app.navMode === 'orbit' ? 'camera' : 'pan'}</b></span>
        <span className="grow" id="st-sel">{app.selectionText() ? `Selected: ${app.selectionText()}` : 'Nothing selected'}</span>
        <button id="st-problems" className={nErr ? 'has' : ''} onClick={() => { setDock('problems'); setDockOpen(true); }}><Icon name="alert" size={12} /><span>{nErr ? `${nErr} problem${nErr > 1 ? 's' : ''}` : 'No problems'}</span></button>
      </footer>
      {palette && <CommandPalette app={app} mode={palette} onClose={() => setPalette(null)} />}
      {tour && <Tour onClose={() => setTour(false)} />}
    </div>
  );
}
