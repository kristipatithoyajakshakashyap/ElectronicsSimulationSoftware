// The one side panel both workspaces use: every feature in one place, picked from the rail / activity bar.
// Parts library, Properties (inspector + live controls), Circuit assistant, Code & run (generate, files,
// run target, verify), Build & cost (parts list, build kit, exports) and View & bench settings.
import { ExamplesView } from '../examples/ExamplesView.tsx';
import { useMemo, useState, type ReactNode } from 'react';
import { finalBuild, billOfMaterials } from '../ui/buildkit.js';
import { money } from '../parts/prices.ts';
import { DocsView } from '../docs/DocsView.tsx';
import { ShapeDesigner } from '../shapes/Designer.tsx';
import { IotPanel } from '../ui/IotPanel.tsx';
import { CommandItem, Dropdown, Icon, Slot, WorkspaceSwitch, type AnyApp } from './common.tsx';

export type PanelView = 'explorer' | 'search' | 'parts' | 'properties' | 'assistant' | 'code' | 'build' | 'docs' | 'examples' | 'shapes' | 'iot' | 'view';
export const PANEL_VIEWS: { id: PanelView; icon: string; label: string; title: string }[] = [
  { id: 'parts', icon: 'apps', label: 'Parts', title: 'Parts library' },
  { id: 'properties', icon: 'layers', label: 'Properties', title: 'Properties of the selected part or wire; live controls while running' },
  { id: 'assistant', icon: 'alert', label: 'Assistant', title: 'Circuit assistant: wiring errors, warnings and suggestions' },
  { id: 'code', icon: 'play', label: 'Code', title: 'Code & run: generate the code, code files, run target, Verify' },
  { id: 'build', icon: 'download', label: 'Build', title: 'Build & cost: parts list with prices, build kit, exports' },
  { id: 'docs', icon: 'book', label: 'Docs', title: 'Docs: docs of the robots on your bench, build guides and how-tos' },
  { id: 'examples', icon: 'cube', label: 'Examples', title: 'Examples: ready-made projects to open and learn from (circuits, serial between boards, robot cars, drones, arms)' },
  { id: 'shapes', icon: 'shapes', label: 'Shapes', title: 'Shapes: design objects from basic shapes, keep them in your inventory, place them on the bench and in the Play area' },
  { id: 'iot', icon: 'wifi', label: 'IoT', title: 'IoT: dashboard bound to MQTT topics, MQTT explorer, the simulated WiFi network and its devices' },
  { id: 'view', icon: 'eye', label: 'View', title: 'View & bench: workspace, theme, camera, display and bench options' },
];

const download = (name: string, text: string, type = 'text/plain') => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};

function Section({ title, children, actions, open: initial = true }: { title: string; children: ReactNode; actions?: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial);
  return (
    <section className={`sp-sec${open ? '' : ' closed'}`}>
      <div className="sp-sec-head" onClick={() => setOpen(!open)}>
        <span className="sp-caret">{open ? '▾' : '▸'}</span><b>{title}</b><span className="sp" />
        {actions && <span className="sp-acts" onClick={(e) => e.stopPropagation()}>{actions}</span>}
      </div>
      {open && <div className="sp-sec-body">{children}</div>}
    </section>
  );
}

/** A button that runs a command, with its enabled / active state. */
function Cmd({ app, id, label, primary, arg, wide }: { app: AnyApp; id: string; label?: string; primary?: boolean; arg?: unknown; wide?: boolean }) {
  const c = app.commands.get(id);
  if (!c || c.hidden?.()) return null;
  return (
    <button className={`sp-btn${primary ? ' primary' : ''}${c.active?.() ? ' on' : ''}${wide ? ' wide' : ''}`} disabled={c.enabled ? !c.enabled() : false}
      title={`${c.title || c.label}${c.keys ? ` (${c.keys})` : ''}`} onClick={() => app.run(id, arg)} data-cmd={id}>
      {c.icon && <Icon name={c.icon} size={15} />}<span>{label || c.label}</span>
    </button>
  );
}
/** An on/off row for a toggle command. */
function Toggle({ app, id, label }: { app: AnyApp; id: string; label?: string }) {
  const c = app.commands.get(id);
  if (!c || c.hidden?.()) return null;
  const on = !!c.active?.();
  return (
    <button className="sp-toggle" role="switch" aria-checked={on} title={c.title} onClick={() => app.run(id)} data-cmd={id}>
      {c.icon && <Icon name={c.icon} size={15} />}<span>{label || c.label}</span><i className={`sw${on ? ' on' : ''}`} />
    </button>
  );
}

// ------------------------------------------------------------------ views
function CodeRun({ app }: { app: AnyApp }) {
  const files = app.files();
  const runId = app.runFile();
  const running = app.sim.running;
  const board = app.world.circuitDescription().board;
  const langs: string[] = board?.langs || ['cpp'];
  const main = files[0];
  return (
    <>
      <Section title="Run">
        <div className="sp-row">
          <button className={`sp-btn primary${running ? ' stop' : ''}`} onClick={() => app.run('run.toggle')} title="F5"><Icon name={running ? 'stop' : 'play'} size={14} />{running ? 'Stop' : 'Run'}</button>
          <Cmd app={app} id="run.restart" label="Restart" />
          <Cmd app={app} id="run.verify" label="Verify" />
        </div>
        <label className="sp-field"><span>Run target</span>
          <select value={runId} onChange={(e) => app.run('code.setRun', e.target.value)}>
            {files.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <div className="sp-note">{board ? `Runs on the ${board.name}.` : 'Add a microcontroller board to run code.'}</div>
      </Section>
      <Section title="Generate code">
        <p className="sp-note">{main.auto ? 'The sketch is generated from your wiring and updates as you connect parts.' : 'You edited the sketch: wiring changes are merged into your version. Generate again to start from the wiring.'}</p>
        <Cmd app={app} id="code.regenerate" label={main.auto ? 'Generate code from the circuit' : 'Regenerate from the circuit'} primary wide />
        {langs.length > 1 && (
          <div className="sp-seg" role="radiogroup" aria-label="Code language">
            {langs.map((l) => (
              <button key={l} role="radio" aria-checked={main.lang === l} className={main.lang === l ? 'on' : ''} onClick={() => app.run('code.lang', l)}>{l === 'python' ? 'Python' : 'C++'}</button>
            ))}
          </div>
        )}
      </Section>
      <Section title="Code files" actions={<button className="sp-icon" title="New code file" onClick={() => app.run('code.new')}><Icon name="newFile" size={16} /></button>}>
        <ul className="sp-files">
          {files.map((f) => (
            <li key={f.id} className={app.openFile === f.id ? 'on' : ''}>
              <button className="sp-file" onClick={() => app.setOpenFile(f.id)} title={f.main ? 'Generated from the wiring' : 'Your own code file'}>
                <Icon name="file" size={14} /><span>{f.name}</span>
                {f.id === runId && <i className="sp-run" title="Run target">▶ run</i>}
                {f.main && <i className={`sp-tag ${f.auto ? 'auto' : 'edited'}`}>{f.auto ? 'AUTO' : 'EDITED'}</i>}
              </button>
              <Dropdown align="right" button={(_o, toggle) => <button className="sp-icon" title="File actions" onClick={toggle}><Icon name="dots" size={14} /></button>}>
                {(close) => (<>
                  <CommandItem app={app} id="code.runThis" close={close} arg={f.id} label="Run this file" />
                  <CommandItem app={app} id="code.setRun" close={close} arg={f.id} />
                  <CommandItem app={app} id="run.verify" close={close} arg={f.id} label="Verify" />
                  <CommandItem app={app} id="code.duplicate" close={close} arg={f.id} />
                  {!f.main && <CommandItem app={app} id="code.rename" close={close} arg={f.id} />}
                  {!f.main && <CommandItem app={app} id="code.delete" close={close} arg={f.id} danger />}
                </>)}
              </Dropdown>
            </li>
          ))}
        </ul>
        <Cmd app={app} id="code.new" label="New code file" wide />
      </Section>
      <Section title="Tools">
        <div className="sp-grid">
          <button className="sp-tile" onClick={() => app.reveal('code')}><Icon name="file" size={16} />Editor</button>
          <button className="sp-tile" onClick={() => app.reveal('serial')}><Icon name="keyboard" size={16} />Serial</button>
          <button className="sp-tile" onClick={() => app.reveal('problems')}><Icon name="alert" size={16} />Problems</button>
          <button className="sp-tile" onClick={() => app.reveal('output')}><Icon name="info" size={16} />Output</button>
          <button className="sp-tile" onClick={() => app.run('file.exportCode')}><Icon name="download" size={16} />Download</button>
        </div>
      </Section>
    </>
  );
}

function BuildCost({ app }: { app: AnyApp }) {
  const cur = (() => { try { return localStorage.getItem('openbench.currency') || 'USD'; } catch { return 'USD'; } })();
  const sum = useMemo(() => {
    if (!Object.keys(app.store.state.parts).length) return null;
    const fin = finalBuild({ store: app.store, world: app.world, schematic: app.schematic });
    try {
      const bom = billOfMaterials(fin) as { rows: { tool: boolean; qty: number }[]; total: number };
      return { total: bom.total, items: bom.rows.filter((r) => !r.tool).reduce((n, r) => n + r.qty, 0), fromRun: (fin.info as { fromRun: boolean }).fromRun };
    } finally { fin.cleanup(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.store.state.parts, app.store.state.wires, app.store.state.finalBuild]);
  const name = (app.store.state.name || 'circuit').replace(/[^\w-]+/g, '-');
  return (
    <>
      <Section title="Parts & cost">
        {sum ? (
          <div className="sp-cost">
            <div><b>{money(sum.total, cur)}</b><span>{sum.items} item{sum.items === 1 ? '' : 's'} · typical retail prices</span></div>
            <p className="sp-note">{sum.fromRun ? 'From your last successful run (the final build).' : 'From the current bench. Run it without errors, then Stop, to lock in the final build.'}</p>
          </div>
        ) : <p className="sp-note">Place parts on the bench to see the parts list and the total.</p>}
        <Cmd app={app} id="file.parts" label="Open parts list & prices" wide primary />
      </Section>
      <Section title="Build it for real">
        <p className="sp-note">One zip: step-by-step wiring guide, parts list with prices, schematic, breadboard diagram, code and KiCad netlist.</p>
        <Cmd app={app} id="file.kit" label="Download build kit (.zip)" wide />
      </Section>
      <Section title="Export">
        <div className="sp-grid">
          <button className="sp-tile" onClick={() => { download(`${name}-schematic.svg`, app.schematic.svgText(), 'image/svg+xml'); app.toast('Schematic saved as SVG.'); }}><Icon name="schematic" size={16} />Schematic</button>
          <button className="sp-tile" onClick={() => { download(`${name}-breadboard.svg`, app.breadboard.svgText(), 'image/svg+xml'); app.toast('Breadboard diagram saved as SVG.'); }}><Icon name="breadboard" size={16} />Breadboard</button>
          <button className="sp-tile" onClick={() => { download(`${name}.net`, app.schematic.netlist()); app.toast('KiCad netlist saved.'); }}><Icon name="link" size={16} />KiCad net</button>
          <button className="sp-tile" onClick={() => { download(`${name}-bom.csv`, app.schematic.bom(), 'text/csv'); app.toast('Bill of materials saved (CSV).'); }}><Icon name="file" size={16} />BOM CSV</button>
          <button className="sp-tile" onClick={() => app.run('file.exportCode')}><Icon name="download" size={16} />Code</button>
          <button className="sp-tile" onClick={() => app.run('file.save')}><Icon name="save" size={16} />Project</button>
        </div>
      </Section>
      <Section title="Project">
        <CommandItem app={app} id="file.new" close={() => {}} />
        <CommandItem app={app} id="example.browse" close={() => {}} />
        <CommandItem app={app} id="file.open" close={() => {}} />
        <CommandItem app={app} id="file.save" close={() => {}} />
        <CommandItem app={app} id="file.copy" close={() => {}} />
        <CommandItem app={app} id="file.projects" close={() => {}} />
      </Section>
    </>
  );
}

function ViewBench({ app }: { app: AnyApp }) {
  const cam = ['view.home', 'view.top', 'view.front', 'view.right', 'view.fit', 'view.fitSelection'];
  return (
    <>
      <Section title="Workspace">
        <WorkspaceSwitch app={app} />
        {(
          <div className="sp-seg" role="radiogroup" aria-label="Theme">
            {(['dark', 'light'] as const).map((t) => <button key={t} role="radio" aria-checked={app.appearance.theme === t} className={app.appearance.theme === t ? 'on' : ''} onClick={() => app.run('view.theme', t)}>{t === 'dark' ? 'Dark' : 'Light'}</button>)}
          </div>
        )}
        <div className="sp-seg" role="radiogroup" aria-label="Parts style">
          {(['realistic', 'illustrated'] as const).map((s) => <button key={s} role="radio" aria-checked={app.appearance.style === s} className={app.appearance.style === s ? 'on' : ''} onClick={() => app.run('view.style', s)}>{s === 'realistic' ? 'Realistic parts' : 'Illustrated'}</button>)}
        </div>
      </Section>
      <Section title="Show">
        <div className="sp-grid">
          <button className="sp-tile" onClick={() => app.reveal('bench')}><Icon name="cube" size={16} />3D bench</button>
          <button className="sp-tile" onClick={() => app.reveal('breadboard')}><Icon name="breadboard" size={16} />Breadboard</button>
          <button className="sp-tile" onClick={() => app.reveal('schematic')}><Icon name="schematic" size={16} />Schematic</button>
          <button className="sp-tile" onClick={() => app.reveal('play')}><Icon name="arena" size={16} />Play area</button>
        </div>
      </Section>
      <Section title="Camera">
        <div className="sp-grid">
          {cam.map((id) => { const c = app.commands.get(id)!; return <button key={id} className="sp-tile" disabled={c.enabled ? !c.enabled() : false} onClick={() => app.run(id)}><Icon name={c.icon!} size={16} />{c.label.replace('Camera: ', '')}</button>; })}
        </div>
        <Toggle app={app} id="view.iso" />
      </Section>
      <Section title="On the bench">
        {['view.labels', 'view.pins', 'view.readings', 'view.callouts', 'view.shadows', 'view.flow'].map((id) => <Toggle key={id} app={app} id={id} />)}
      </Section>
      <Section title="Bench">
        <Toggle app={app} id="bench.xray" />
        <Toggle app={app} id="bench.collision" />
        <Cmd app={app} id="bench.mat" label="Bench mat & background…" wide />
      </Section>
      <Section title="Help">
        <Cmd app={app} id="help.tour" wide />
        <Cmd app={app} id="help.shortcuts" wide />
        <Cmd app={app} id="view.palette" wide />
      </Section>
    </>
  );
}

/** The panel body for a view (Explorer / Search are added by the Code workspace). */
export function PanelBody({ app, view, extra }: { app: AnyApp; view: PanelView; extra?: Partial<Record<PanelView, ReactNode>> }) {
  if (extra?.[view]) return <>{extra[view]}</>;
  const running = app.sim.running;
  const title = view === 'properties' ? (running ? 'Live controls' : 'Properties') : PANEL_VIEWS.find((v) => v.id === view)?.title.split(':')[0] || '';
  return (
    <>
      <div className="sp-title">{({ parts: 'Parts library', properties: running ? 'Live controls' : 'Properties', assistant: 'Circuit assistant', code: 'Code & run', build: 'Build & cost', docs: 'Docs', examples: 'Examples', shapes: 'Shape designer', iot: 'IoT & network', view: 'View & bench' } as Record<string, string>)[view] || title}</div>
      <div className={`sp-body sp-${view}`}>
        {view === 'parts' && <Slot app={app} id="parts" />}
        {view === 'properties' && <Slot app={app} id="inspector" />}
        {view === 'assistant' && <Slot app={app} id="assistant" />}
        {view === 'code' && <CodeRun app={app} />}
        {view === 'build' && <BuildCost app={app} />}
        {view === 'view' && <ViewBench app={app} />}
        {view === 'docs' && <DocsView app={app} />}
        {view === 'examples' && <ExamplesView app={app} />}
        {view === 'shapes' && <ShapeDesigner app={app} />}
        {view === 'iot' && <IotPanel app={app} />}
      </div>
    </>
  );
}
