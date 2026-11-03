// Debug › Timeline: a waveform of every pin the programs changed (all boards), PWM as duty bars and serial
// output as markers, against simulated time. Wheel zooms, drag pans, "Live" follows the newest events. Hover
// shows the time and the gap to the previous edge; click an edge to jump to the line of code that made it.
import { useEffect, useRef, useState } from 'react';
import type { App } from '../app/app.ts';
import type { TraceEvent } from '../sim/trace.ts';

const ROW = 26, LABEL = 120, TOP = 18;
const fmt = (ms: number) => (Math.abs(ms) >= 1000 ? `${(ms / 1000).toFixed(3)} s` : Math.abs(ms) >= 1 ? `${ms.toFixed(2)} ms` : `${(ms * 1000).toFixed(1)} µs`);

export function Timeline({ app }: { app: App & Record<string, any> }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(true);
  const [span, setSpan] = useState(2000);           // visible ms
  const [end, setEnd] = useState(0);                // right edge (ms) when not live
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [info, setInfo] = useState('');
  const sim = app.sim as any;
  const trace = sim.trace;
  const tEnd = live ? Math.max(sim.t || 0, 1) : end;
  const t0 = tEnd - span;
  const sigs: { key: string; board: string; boardLabel: string; pin: string }[] = trace.signals();
  const multi = new Set(sigs.map((s) => s.board)).size > 1;
  const hasSerial = trace.events.some((e: TraceEvent) => e.kind === 'serial');
  const rows = sigs.length + (hasSerial ? 1 : 0);
  // Redraw on a timer while live (the simulation moves), else on changes.
  const [, setTick] = useState(0);
  useEffect(() => { if (!live) return; const id = setInterval(() => setTick((n) => n + 1), 100); return () => clearInterval(id); }, [live]);

  const xOf = (t: number, W: number) => LABEL + ((t - t0) / span) * (W - LABEL - 8);
  const tOf = (x: number, W: number) => t0 + ((x - LABEL) / (W - LABEL - 8)) * span;
  useEffect(() => {
    const c = cv.current, b = box.current;
    if (!c || !b) return;
    const W = b.clientWidth, H = Math.max(80, TOP + rows * ROW + 10);
    const dpr = window.devicePixelRatio || 1;
    c.width = W * dpr; c.height = H * dpr; c.style.width = `${W}px`; c.style.height = `${H}px`;
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(b);
    const fg = css.getPropertyValue('--text') || '#ddd', mute = css.getPropertyValue('--muted') || '#888', line = css.getPropertyValue('--line-2') || '#333', acc = css.getPropertyValue('--accent') || '#2bb3a3';
    g.clearRect(0, 0, W, H);
    g.font = '11px ui-monospace, monospace';
    // Time grid.
    const step = Math.pow(10, Math.floor(Math.log10(span / 6)));
    const st = [1, 2, 5].map((k) => k * step).find((s) => span / s <= 10) || step * 10;
    g.strokeStyle = line; g.fillStyle = mute; g.lineWidth = 1;
    for (let t = Math.ceil(t0 / st) * st; t <= tEnd; t += st) {
      const x = Math.round(xOf(t, W)) + 0.5;
      g.beginPath(); g.moveTo(x, TOP - 4); g.lineTo(x, H); g.stroke();
      g.fillText(fmt(t), x + 3, 11);
    }
    // Signals.
    const evs: TraceEvent[] = trace.events;
    sigs.forEach((s, i) => {
      const y0 = TOP + i * ROW, hi = y0 + 5, lo = y0 + ROW - 6;
      g.fillStyle = fg; g.fillText(multi ? `${s.boardLabel.slice(0, 8)} ${s.pin}` : s.pin, 6, y0 + ROW / 2 + 4);
      const mine = evs.filter((e) => e.kind === 'pin' && e.board === s.board && e.pin === s.pin);
      let level = 0, pwm: number | null = null, x = LABEL;
      // State at the left edge: the last event before t0.
      for (const e of mine) { if (e.t > t0) break; level = e.level || 0; pwm = e.pwm ?? null; }
      g.strokeStyle = acc; g.lineWidth = 1.5; g.beginPath(); g.moveTo(LABEL, level ? hi : lo);
      const draw = (xTo: number) => {
        if (pwm != null) { g.stroke(); g.fillStyle = `${acc}55`; g.fillRect(x, lo - ((lo - hi) * pwm) / 255, xTo - x, ((lo - hi) * pwm) / 255); g.beginPath(); g.moveTo(xTo, lo); }
        else g.lineTo(xTo, level ? hi : lo);
      };
      for (const e of mine) {
        if (e.t <= t0) continue;
        if (e.t > tEnd) break;
        const ex = xOf(e.t, W);
        draw(ex);
        level = e.level || 0; pwm = e.pwm ?? null;
        if (pwm == null) g.lineTo(ex, level ? hi : lo);
        x = ex;
      }
      draw(xOf(Math.min(tEnd, sim.t || tEnd), W));
      g.stroke();
      g.strokeStyle = line; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y0 + ROW - 0.5); g.lineTo(W, y0 + ROW - 0.5); g.stroke();
    });
    if (hasSerial) {
      const y0 = TOP + sigs.length * ROW;
      g.fillStyle = fg; g.fillText('Serial', 6, y0 + ROW / 2 + 4);
      g.fillStyle = '#f5b84a';
      let lastX = -99;
      for (const e of evs) {
        if (e.kind !== 'serial' || e.t < t0 || e.t > tEnd) continue;
        const ex = xOf(e.t, W);
        g.fillRect(ex - 1, y0 + 6, 2, ROW - 12);
        if (ex - lastX > 60) { g.fillText(JSON.stringify(e.text).slice(1, 12), ex + 3, y0 + ROW / 2 + 4); lastX = ex; }
      }
    }
    if (hover && hover.x > LABEL) {
      g.strokeStyle = fg; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(hover.x + 0.5, TOP - 4); g.lineTo(hover.x + 0.5, H); g.stroke(); g.setLineDash([]);
    }
  });

  /** The event nearest to the mouse on its row (within 6 px). */
  const nearest = (x: number, y: number): TraceEvent | null => {
    const W = box.current!.clientWidth;
    const r = Math.floor((y - TOP) / ROW);
    const s = sigs[r];
    const evs: TraceEvent[] = trace.events.filter((e: TraceEvent) => (s ? e.kind === 'pin' && e.board === s.board && e.pin === s.pin : r === sigs.length && e.kind === 'serial'));
    let best: TraceEvent | null = null, bd = 6;
    for (const e of evs) { const d = Math.abs(xOf(e.t, W) - x); if (d < bd) { bd = d; best = e; } }
    return best;
  };
  const pos = (e: React.MouseEvent) => { const r = cv.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const drag = useRef<{ x: number; end: number } | null>(null);
  return (
    <div className="tl">
      <div className="tl-bar">
        <button className={`dbg-mini${live ? ' on' : ''}`} onClick={() => { setLive(!live); setEnd(tEnd); }} title="Follow the newest events">● Live</button>
        <button className="dbg-mini" onClick={() => setSpan((s) => Math.max(0.05, s / 2))} title="Zoom in (mouse wheel)">+</button>
        <button className="dbg-mini" onClick={() => setSpan((s) => Math.min(600000, s * 2))} title="Zoom out">−</button>
        <span className="tl-span">{fmt(span)} visible</span>
        <button className="dbg-mini" onClick={() => { trace.clear(); app.changed(); }} title="Clear the timeline">Clear</button>
        <span className="tl-info">{info || 'Hover for times · click an edge to see its line of code'}</span>
      </div>
      <div className="tl-box" ref={box}>
        {!rows && <div className="dbg-empty">Run the program: every pin change and serial output appears here with the line that caused it.</div>}
        <canvas ref={cv} className="tl-canvas"
          onWheel={(e) => { const W = box.current!.clientWidth, p = pos(e); const at = tOf(p.x, W); const ns = Math.max(0.05, Math.min(600000, span * (e.deltaY > 0 ? 1.25 : 0.8))); setLive(false); setSpan(ns); setEnd(at + (tEnd - at) * (ns / span)); }}
          onMouseDown={(e) => { drag.current = { x: e.clientX, end: tEnd }; }}
          onMouseUp={(e) => {
            const d = drag.current; drag.current = null;
            if (d && Math.abs(e.clientX - d.x) > 3) return;
            const p = pos(e), ev = nearest(p.x, p.y);
            if (ev && ev.line) app.run('debug.showLine', { file: ev.file, line: ev.line });
          }}
          onMouseMove={(e) => {
            const p = pos(e), W = box.current!.clientWidth;
            const d = drag.current;
            if (d) { setLive(false); setEnd(d.end - ((e.clientX - d.x) / (W - LABEL - 8)) * span); return; }
            setHover(p);
            const ev = nearest(p.x, p.y);
            if (ev) {
              const prev = [...trace.events].reverse().find((x: TraceEvent) => x.t < ev.t && x.kind === ev.kind && x.pin === ev.pin && x.board === ev.board);
              setInfo(`${ev.pin || 'Serial'} ${ev.kind === 'serial' ? JSON.stringify(ev.text) : ev.pwm != null ? `PWM ${ev.pwm}` : ev.level ? 'HIGH' : 'LOW'} at ${fmt(ev.t)}${prev ? ` · ${fmt(ev.t - prev.t)} after the previous` : ''} · line ${ev.line}`);
            } else setInfo(p.x > LABEL ? `t = ${fmt(tOf(p.x, W))}` : '');
          }}
          onMouseLeave={() => { setHover(null); drag.current = null; }} />
      </div>
    </div>
  );
}
