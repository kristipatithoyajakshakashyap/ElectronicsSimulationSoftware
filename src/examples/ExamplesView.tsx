// Examples tab of the side panel: ready-made projects to open and learn from (Wokwi-style), grouped by topic.
// Each card shows the finished circuit; "Open" loads it (every part separate and editable), "Steps" opens its
// doc with the 2D circuit after every build step. The example docs are registered here too.
import { useMemo, useState } from 'react';
import { EXAMPLES, type Example } from './list.ts';
import { CircuitDiagram } from '../docs/CircuitDiagram.tsx';
import { registerGuide } from '../docs/registry.ts';
import { Markdown } from '../docs/md.tsx';
import { partDef } from '../parts/registry.ts';
import { displayName } from '../core/world.ts';
import type { AnyApp } from '../shells/common.tsx';

const CATS: Example['category'][] = ['Basics', 'Sensors & displays', 'Communication', 'IoT', 'Robot cars', 'Drones', 'Robot arms', 'ROS 2'];
const open = (id: string) => window.dispatchEvent(new CustomEvent('openbench:example', { detail: id }));
const guide = (id: string) => window.dispatchEvent(new CustomEvent('openbench:doc', { detail: `example-${id}` }));

/** The finished circuit of an example (made once per example). */
const built = new Map<string, ReturnType<Example['make']>>();
const buildOf = (e: Example) => { if (!built.has(e.id)) built.set(e.id, e.make()); return built.get(e.id)!; };

function Card({ e }: { e: Example }) {
  const b = buildOf(e);
  return (
    <div className="ex-card" data-example={e.id}>
      <button className="ex-pic" title="Open this example" onClick={() => open(e.id)}><CircuitDiagram project={b.p} pad={4} className="ex-diagram" /></button>
      <div className="ex-body">
        <b>{e.title}</b>
        <div className="ex-tags"><span>{e.level}</span><span>{e.board}</span><span>{e.lang}</span></div>
        <p>{e.summary}</p>
        <div className="ex-acts">
          <button className="btn primary" data-act="example-open" onClick={() => open(e.id)}>Open</button>
          <button className="btn" onClick={() => guide(e.id)}>Steps &amp; wiring</button>
        </div>
      </div>
    </div>
  );
}

export function ExamplesView({ app }: { app: AnyApp }) {
  void app;
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('All');
  const list = EXAMPLES.filter((e) => (cat === 'All' || e.category === cat) && (!q.trim() || `${e.title} ${e.summary} ${e.board} ${e.lang}`.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <div className="ex-view">
      <input className="ex-search" placeholder="Search examples" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      <div className="ex-cats" role="tablist">
        {['All', ...CATS].map((c) => <button key={c} role="tab" aria-selected={cat === c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      {CATS.filter((c) => list.some((e) => e.category === c)).map((c) => (
        <section key={c} className="ex-group">
          <div className="docs-group-title">{c}</div>
          {list.filter((e) => e.category === c).map((e) => <Card key={e.id} e={e} />)}
        </section>
      ))}
      {!list.length && <div className="field-note">No example matches.</div>}
    </div>
  );
}

// ---------------------------------------------------------------- the example docs: step by step with diagrams
function ExampleDoc({ e }: { e: Example }) {
  const b = buildOf(e);
  const steps = useMemo(() => b.steps.map((s, i) => ({ s, project: b.upTo(i), hi: new Set([...s.parts, ...s.wires]) })), [b]);
  const files = [{ name: e.lang.includes('Python') && !e.lang.includes('C++') ? 'main.py' : 'sketch.ino', lang: b.p.code.lang || 'cpp', text: b.p.code.text }, ...(b.p.codeFiles || []).map((f) => ({ name: f.name, lang: f.lang, text: f.text }))];
  return (
    <div className="md ex-doc">
      <h2>{e.title}</h2>
      <p>{e.summary}</p>
      <div className="ex-tags"><span>{e.level}</span><span>{e.board}</span><span>{e.lang}</span>{e.arena && <span>Play area</span>}</div>
      <p><button className="btn primary" onClick={() => open(e.id)}>Open this example</button></p>
      <h3>What you need</h3>
      <ul>{[...Object.values(b.p.parts).reduce((m, p) => { const k = displayName(p); m.set(k, (m.get(k) || 0) + 1); return m; }, new Map<string, number>())].map(([k, n]) => <li key={k}>{n > 1 ? `${n} × ` : ''}{k}</li>)}</ul>
      {steps.map(({ s, project, hi }, i) => (
        <section key={i} className="ex-step">
          <h3>{`Step ${i + 1}: ${s.title}`}</h3>
          {s.text && <p>{s.text}</p>}
          <CircuitDiagram project={project} highlight={hi} />
          {s.wires.length > 0 && <details><summary>{`${s.wires.length} wire${s.wires.length === 1 ? '' : 's'} in this step`}</summary><ul>{s.wires.map((id) => { const w = b.p.wires[id]; const n = (pid: string) => displayName(b.p.parts[pid]); return <li key={id}>{`${n(w.a.part)} ${w.a.pin} → ${n(w.b.part)} ${w.b.pin} (${w.color})`}</li>; })}</ul></details>}
        </section>
      ))}
      <h3>Code</h3>
      {files.map((f) => <div key={f.name}><p><b>{f.name}</b>{f.name !== files[0].name ? ' (runs on the second board)' : ''}</p><Markdown text={`\`\`\`${f.lang === 'python' ? 'python' : 'cpp'}\n${f.text}\n\`\`\``} /></div>)}
      <h3>Try it</h3>
      <p>{e.tryIt}</p>
      <p>Every part is separate: click one on the bench to change it in Properties (another sensor, board, battery, colour …), move it or rewire it, then press Run again.</p>
    </div>
  );
}

for (const e of EXAMPLES) {
  registerGuide({ id: `example-${e.id}`, title: e.title, icon: e.arena ? 'robot' : 'chip', group: 'Examples', summary: `${e.level} · ${e.board} · ${e.lang} — step-by-step wiring`, body: () => '', render: () => <ExampleDoc e={e} /> });
}

const EX_CSS = `
.ex-view { display: flex; flex-direction: column; gap: 8px; }
.ex-search { width: 100%; padding: 6px 9px; border-radius: 7px; border: 1px solid var(--line-2); background: var(--panel-2); color: var(--text); font: 13px var(--font); }
.ex-cats { display: flex; flex-wrap: wrap; gap: 4px; }
.ex-cats button { padding: 3px 9px; border-radius: 12px; border: 1px solid var(--line-2); background: transparent; color: var(--muted); font: 600 11.5px var(--font); cursor: pointer; }
.ex-cats button.on { border-color: var(--accent); color: var(--accent); background: var(--accent-bg); }
.ex-group { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; }
.ex-card { border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: var(--panel-2); }
.ex-pic { display: block; width: 100%; padding: 0; border: 0; border-bottom: 1px solid var(--line); background: #1e2126; cursor: pointer; }
.ex-diagram svg, .md-diagram svg { display: block; width: 100%; height: auto; }
.ex-diagram svg { height: 130px; }
.ex-body { padding: 8px 10px 10px; display: flex; flex-direction: column; gap: 4px; }
.ex-body b { font-size: 13px; }
.ex-body p { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.4; }
.ex-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.ex-tags span { font: 600 10.5px var(--font); padding: 1px 7px; border-radius: 9px; background: var(--panel); color: var(--muted); border: 1px solid var(--line); }
.ex-acts { display: flex; gap: 6px; margin-top: 4px; }
.md-diagram { border: 1px solid var(--line); border-radius: 8px; overflow: hidden; margin: 6px 0 10px; background: #1e2126; }
.md-diagram svg { max-height: 360px; }
.ex-step { margin-top: 10px; }
`;
// Styles for the tab and the example docs (the docs can be open without the tab).
if (typeof document !== 'undefined' && !document.getElementById('ex-css')) {
  const st = document.createElement('style');
  st.id = 'ex-css';
  st.textContent = EX_CSS;
  document.head.append(st);
}
