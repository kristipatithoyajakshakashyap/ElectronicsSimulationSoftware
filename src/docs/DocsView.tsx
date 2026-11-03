// Docs view of the side panel: docs of prebuilt robots on the bench (top), build guides and learning guides.
import { useEffect, useMemo, useState } from 'react';
import { docsFor, registerGuide, type Doc } from './registry.ts';
import { BuildGuide } from './BuildGuide.tsx';
import { Markdown } from './md.tsx';
import './guides.ts';
import type { AnyApp } from '../shells/common.tsx';
import { Icon } from '../shells/common.tsx';

registerGuide({
  id: 'build-guide', title: 'Build guide: choose robot & board', icon: 'robot', group: 'Build guides',
  summary: 'Pick robot car, robot arm or drone and your microcontroller: get the 2D wiring diagram, steps and code.',
  body: () => '', render: () => <BuildGuide />,
}, true);

export function DocsView({ app }: { app: AnyApp }) {
  // A doc asked for from elsewhere (an example's "Steps & wiring").
  const [open, setOpen] = useState<string | null>(() => { const d = (app as any).pendingDoc || null; (app as any).pendingDoc = null; return d; });
  useEffect(() => { const d = (app as any).pendingDoc; if (d) { (app as any).pendingDoc = null; setOpen(d); } });
  const [q, setQ] = useState('');
  const docs = docsFor(app.store.state, app.world);
  const doc = docs.find((d) => d.id === open) || null;
  const body = useMemo(() => (doc ? doc.body() : ''), [doc, app.version]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (doc) {
    return (
      <div className="docs-read" onClick={(e) => { const a = (e.target as HTMLElement).closest('a[data-doc]'); if (a) { e.preventDefault(); const id = a.getAttribute('data-doc')!; if (id.startsWith('cmd:')) { app.run(id.slice(4)); return; } if (docs.some((d) => d.id === id)) setOpen(id); else document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }); } }}>
        <button className="docs-back" onClick={() => setOpen(null)}><Icon name="chevron" size={14} /> All docs</button>
        {doc.render ? doc.render() : <Markdown text={body} />}
      </div>
    );
  }
  const shown = docs.filter((d) => !q.trim() || `${d.title} ${d.summary}`.toLowerCase().includes(q.trim().toLowerCase()));
  const groups: Doc['group'][] = ['On your bench', 'Build guides', 'Learn', 'Examples'];
  return (
    <div className="docs-list">
      <div className="docs-search"><Icon name="search" size={14} /><input placeholder="Search the docs" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /></div>
      {groups.map((g) => {
        const list = shown.filter((d) => d.group === g);
        if (!list.length) return null;
        return (
          <section key={g} className={`docs-group${g === 'On your bench' ? ' bench' : ''}`}>
            <div className="docs-group-title">{g}</div>
            {list.map((d) => (
              <button key={d.id} className="docs-item" onClick={() => setOpen(d.id)} data-doc={d.id}>
                <span className="docs-ico"><Icon name={d.icon} size={16} /></span>
                <span className="docs-text"><b>{d.title}</b><span>{d.summary}</span></span>
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
}
