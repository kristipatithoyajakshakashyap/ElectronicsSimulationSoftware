// Circuit assistant (errors, warnings, suggestions and problems seen while running, each with numbered fix
// steps) and the slot of the selected item's inspector.
// The assistant is a React component; the inspector below it is the Inspector component (Inspector.tsx).
import { useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { icon } from './icons.js';
import type { Check } from '../types.ts';

type Level = 'error' | 'warning' | 'run' | 'suggestion';
const GROUPS: [Level, string, string][] = [
  ['error', 'Errors', 'Fix these first: they can damage parts or stop the circuit working.'],
  ['warning', 'Warnings', 'The circuit may not work as expected.'],
  ['run', 'Seen while running', 'Reported by the simulation; they stay until you change the circuit or run again without them.'],
  ['suggestion', 'Suggestions', 'Recommended wiring and safer values.'],
];

interface Handlers {
  onCheckClick: (c: Check) => void;
  onCheckHover?: (c: Check | null) => void;
}

/** Board pin names (D9, A0, GND, 5V, 3V3 …) and resistor values in fix steps get a chip style. */
function Highlighted({ text }: { text: string }) {
  const re = /(?<![\w.])(D\d{1,2}|A\d{1,2}|GPIO\d{1,2}|GP\d{1,2}|GND|5V|3V3|VIN|SDA|SCL|\d+(?:\.\d+)?\s?[kM]?Ω)(?![\w])/g;
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    out.push(<span className="pin" key={m.index}>{m[1]}</span>);
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out}</>;
}

function CheckCard({ c, open, setOpen, on }: { c: Check; open: boolean; setOpen: (o: boolean) => void; on: Handlers }) {
  const steps = c.steps?.length ? c.steps : c.fix ? [c.fix] : [];
  const tone = c.level === 'run' ? c.runLevel || 'warning' : c.level;
  return (
    <div className={`check ${tone}${open ? '' : ' collapsed'}`} onMouseEnter={() => on.onCheckHover?.(c)} onMouseLeave={() => on.onCheckHover?.(null)}>
      <span className="dot" />
      <div className="cbody">
        <button className="ctitle" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>
          <b>{c.title}</b><span className="caret">▸</span>
        </button>
        <div className="cmore">
          <p className="detail">{c.detail}</p>
          {steps.length > 0 && (
            <>
              <p className="fix">{c.level === 'suggestion' ? 'How to wire it' : 'How to fix'}</p>
              <ol className="steps">{steps.map((s, i) => <li key={i}><Highlighted text={s} /></li>)}</ol>
            </>
          )}
          {(c.partId || c.pins?.length) ? <button className="show" onClick={(e) => { e.stopPropagation(); on.onCheckClick(c); }}>Show on bench</button> : null}
        </div>
      </div>
    </div>
  );
}

function Assistant({ checks, on }: { checks: Check[]; on: Handlers }) {
  // Groups the user folded, and each card's open state (errors and warnings start open, suggestions closed).
  const [folded, setFolded] = useState<Set<Level>>(() => new Set());
  const [openCards, setOpenCards] = useState<Map<string, boolean>>(() => new Map());
  if (!checks.length) {
    return (
      <div className="check ok"><span className="dot" /><div><b>No problems found</b><p>Wiring looks right. Checks update as you build and while the circuit runs.</p></div></div>
    );
  }
  return (
    <>
      {GROUPS.map(([level, label, hint]) => {
        const items = checks.filter((c) => c.level === level);
        if (!items.length) return null;
        const isFolded = folded.has(level);
        return (
          <div key={level} className={`cgroup ${level}${isFolded ? ' folded' : ''}`}>
            <button className="cg-head" title={hint} onClick={() => setFolded((f) => { const n = new Set(f); if (n.has(level)) n.delete(level); else n.add(level); return n; })}>
              <span className="cg-title">{label}</span><span className="cg-n">{items.length}</span>
            </button>
            {items.map((c) => (
              <CheckCard key={c.key} c={c} on={on}
                open={openCards.get(c.key) ?? c.level !== 'suggestion'}
                setOpen={(o) => setOpenCards((m) => new Map(m).set(c.key, o))} />
            ))}
          </div>
        );
      })}
    </>
  );
}

/** Summary next to the "Circuit assistant" title: "2 errors · 1 warning", "3 tips", "all good". */
function summary(checks: Check[]) {
  const errors = checks.filter((c) => c.level === 'error' || (c.level === 'run' && c.runLevel === 'error')).length;
  const warnings = checks.filter((c) => c.level === 'warning' || (c.level === 'run' && c.runLevel !== 'error')).length;
  const tips = checks.filter((c) => c.level === 'suggestion').length;
  const s = (n: number) => (n > 1 ? 's' : '');
  return {
    cls: `count${errors ? ' err' : warnings ? ' warn' : tips ? ' tip' : ''}`,
    text: errors ? `${errors} error${s(errors)}${warnings ? ` · ${warnings} warning${s(warnings)}` : ''}`
      : warnings ? `${warnings} warning${s(warnings)}` : tips ? `${tips} tip${s(tips)}` : 'all good',
  };
}

/** The circuit assistant and the inspector as two widgets: the workspaces place them (Studio's right drawer,
 * Code's Assistant view and secondary side bar). */
export function buildPropertiesPanel(on: Handlers) {
  const assistantEl = document.createElement('div');
  assistantEl.className = 'sec assistant-widget';
  assistantEl.id = 'sec-checks';
  assistantEl.innerHTML = `<button class="sec-head">${icon('chevron', 15, 'chev')}<span>Circuit assistant</span><span class="count"></span></button><div class="sec-body" id="checks"></div>`;
  const inspectorWidget = document.createElement('div');
  inspectorWidget.className = 'sec inspector-widget';
  inspectorWidget.id = 'sec-insp';
  inspectorWidget.innerHTML = `<button class="sec-head">${icon('chevron', 15, 'chev')}<span id="insp-title">Selection</span></button><div class="sec-body" id="inspector"></div>`;
  for (const w of [assistantEl, inspectorWidget]) w.querySelector('.sec-head')!.addEventListener('click', () => w.classList.toggle('closed'));
  const count = assistantEl.querySelector<HTMLElement>('.count')!;
  const root = createRoot(assistantEl.querySelector('#checks')!);

  function setChecks(checks: Check[]) {
    const { cls, text } = summary(checks);
    count.className = cls;
    count.textContent = text;
    // Synchronous, like the DOM version: callers (and tests) read the panel right after a change.
    flushSync(() => root.render(<Assistant checks={checks} on={on} />));
  }

  return { setChecks, assistantEl, inspectorWidget, inspectorEl: inspectorWidget.querySelector<HTMLElement>('#inspector')! };
}
