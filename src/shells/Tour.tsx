// First-run guided tour: a highlight around one element of the workspace and a card explaining it, step by step.
// Shown once (remembered in localStorage), skippable, and re-opened from Help › Take the tour. Steps whose
// element is not on screen in this workspace are skipped.
import { useEffect, useLayoutEffect, useState } from 'react';

interface Step { sel: string; title: string; text: string }
const STEPS: Step[] = [
  { sel: '[data-panel="parts"], [data-activity="parts"]', title: 'Parts library', text: 'Boards, sensors, motors, displays and robot kits. Click a part, then click the bench to place it. Parts snap into breadboards and headers.' },
  { sel: '[data-cmd="bench.wire"]', title: 'Wiring', text: 'Pick Wire, click a pin or a breadboard hole, then another. Click empty space to add a bend. Esc cancels.' },
  { sel: '[data-panel="code"], [data-activity="explorer"]', title: 'Code', text: 'The code is written for you from the wiring, or write your own: C++ on Arduino, C++ or MicroPython on ESP32 / Pico, Python on Raspberry Pi.' },
  { sel: '#btn-run', title: 'Run', text: 'Power the circuit and run the program (F5). LEDs light, motors turn and the Serial Monitor shows the output.' },
  { sel: '.st-views, .vs-views, [data-view="bench"]', title: 'Views', text: '3D bench, 2D breadboard, schematic, PCB layout and the Play area, where robots drive, fly and pick things up.' },
  { sel: '[data-panel="examples"], [data-activity="examples"]', title: 'Examples', text: 'Ready-made projects to open and learn from: circuits, serial between boards, robot cars, drones and arms.' },
  { sel: '[data-panel="docs"], [data-activity="docs"]', title: 'Docs', text: 'Step-by-step build guides with a circuit diagram at every step, and the docs of the robots on your bench.' },
  { sel: '.st-search, .vs-center', title: 'Search everything', text: 'Ctrl+K finds any command, part, example, doc or file. Press ? for all keyboard shortcuts.' },
];
const KEY = 'openbench.tour.v1';
export const tourSeen = () => { try { return localStorage.getItem(KEY) === 'done'; } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(KEY, 'done'); } catch { /* storage off */ } };

const visible = (el: Element | null): el is HTMLElement => {
  if (!el) return false;
  const r = (el as HTMLElement).getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
};
const find = (s: Step) => [...document.querySelectorAll(s.sel)].find(visible) as HTMLElement | undefined;

export function Tour({ onClose }: { onClose: () => void }) {
  const steps = STEPS.filter((s) => find(s));
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const step = steps[i];
  useLayoutEffect(() => {
    if (!step) return;
    const upd = () => setRect(find(step)?.getBoundingClientRect() || null);
    upd();
    addEventListener('resize', upd);
    return () => removeEventListener('resize', upd);
  }, [step]);
  const end = () => { markSeen(); onClose(); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); }
      else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); setI((n) => Math.max(0, n - 1)); }
    };
    addEventListener('keydown', k, true);
    return () => removeEventListener('keydown', k, true);
  });
  if (!step || !rect) return null;
  const next = () => (i + 1 < steps.length ? setI(i + 1) : end());
  // The card goes beside the element: below it when there is room, else above; kept on screen.
  const W = Math.min(320, innerWidth - 24), pad = 8;
  const below = rect.bottom + 180 < innerHeight;
  const right = rect.right + W + 16 < innerWidth && rect.width < 80;
  const top = right ? Math.min(innerHeight - 190, Math.max(12, rect.top)) : below ? rect.bottom + 12 : Math.max(12, rect.top - 172);
  const left = right ? rect.right + 12 : Math.min(innerWidth - W - 12, Math.max(12, rect.left));
  return (
    <div className="tour" role="dialog" aria-label="Guided tour" aria-live="polite">
      <div className="tour-hole" style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />
      <div className="tour-card" style={{ left, top, width: W }}>
        <div className="tour-step">{i + 1} / {steps.length}</div>
        <b>{step.title}</b>
        <p>{step.text}</p>
        <div className="tour-btns">
          <button className="tour-skip" onClick={end}>Skip tour</button>
          {i > 0 && <button onClick={() => setI(i - 1)}>Back</button>}
          <button className="tour-next" onClick={next} autoFocus>{i + 1 < steps.length ? 'Next' : 'Done'}</button>
        </div>
      </div>
    </div>
  );
}
