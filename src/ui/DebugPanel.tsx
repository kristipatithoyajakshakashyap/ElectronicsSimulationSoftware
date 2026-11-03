// Debug panel (dock tab): run controls, call stack, variables, watches, breakpoints, pins, the Debug console and
// the timeline of pin changes. It reads the bench's Debugger (sim.debugger) and the paused interpreter.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, type App } from '../app/app.ts';
import { Timeline } from './Timeline.tsx';

type AnyApp = App & Record<string, any>;
interface Row { name: string; val: any }

/** One expandable variable row. */
function VarRow({ it, row, depth = 0, path }: { it: any; row: Row; depth?: number; path: string }) {
  const [open, setOpen] = useState(false);
  let text = '', kids: Row[] = [], type = '';
  try { text = it.show(row.val); kids = it.valueChildren(row.val) || []; type = it.typeOf(row.val); } catch (e: any) { text = `<${e.message}>`; }
  return (
    <>
      <div className="dbg-var" style={{ paddingLeft: 8 + depth * 14 }} data-var={path} onClick={() => kids.length && setOpen(!open)} title={type ? `${row.name}: ${type}` : row.name}>
        <span className="dbg-tw">{kids.length ? (open ? '▾' : '▸') : ''}</span>
        <span className="dbg-name">{row.name}</span>
        {type && <span className="dbg-type">{type}</span>}
        <span className="dbg-val">{text}</span>
      </div>
      {open && kids.slice(0, 200).map((k) => <VarRow key={k.name} it={it} row={k} depth={depth + 1} path={`${path}.${k.name}`} />)}
    </>
  );
}

function Section({ title, count, children, defaultOpen = true, actions }: { title: string; count?: number; children: any; defaultOpen?: boolean; actions?: any }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`dbg-sec${open ? ' open' : ''}`}>
      <div className="dbg-sec-head" onClick={() => setOpen(!open)}>
        <span className="dbg-tw">{open ? '▾' : '▸'}</span><b>{title}</b>{count !== undefined && <span className="dbg-count">{count}</span>}
        <span className="sp" />
        {actions && <span onClick={(e) => e.stopPropagation()}>{actions}</span>}
      </div>
      {open && <div className="dbg-sec-body">{children}</div>}
    </div>
  );
}

export function DebugPanel({ app: a }: { app: App }) {
  const app = useApp(a) as AnyApp;
  const sim = app.sim as any;
  const dbg = sim.debugger;
  const p = dbg.paused;
  const [frameI, setFrameI] = useState(-1);
  const [tab, setTab] = useState<'vars' | 'timeline'>('vars');
  const [watchText, setWatchText] = useState('');
  const [consoleIn, setConsoleIn] = useState('');
  const log = app.debugLog as { text: string; kind: string }[];
  const logEnd = useRef<HTMLDivElement>(null);
  useEffect(() => { logEnd.current?.scrollIntoView({ block: 'nearest' }); }, [log.length]);
  useEffect(() => setFrameI(-1), [p]);
  const it = p?.interp;
  const frames: any[] = p?.frames || [];
  const fi = frameI < 0 ? frames.length - 1 : Math.min(frameI, frames.length - 1);
  const frame = frames[fi];
  const env = frame?.env;
  const locals: Row[] = useMemo(() => { try { return it && frame ? it.frameVars(frame) : []; } catch { return []; } }, [it, frame, app.version]);
  const globals: Row[] = useMemo(() => { try { return it ? it.globalVarList() : []; } catch { return []; } }, [it, app.version]);
  const running = sim.running || !!p;
  const C = (id: string, label: string, keys: string, enabled = true, ic?: string) => (
    <button className="dbg-btn" data-dbg={id} disabled={!enabled} title={`${label}${keys ? ` (${keys})` : ''}`} onClick={() => app.run(`debug.${id}`)}>{ic && <span className="dbg-ic">{ic}</span>}<span>{label}</span></button>
  );
  const evalIn = (text: string, pure: boolean) => it.evalText(text, env, { pure });
  const reason: Record<string, string> = { breakpoint: 'breakpoint', step: 'step', pause: 'paused', watch: 'value changed', pin: 'pin changed', error: 'error' };
  const fileName = (id: string) => (app.fileName ? app.fileName(id) : id);
  // Breakpoints of every file, for the list.
  const allBps: { file: string; line: number; bp: any }[] = [];
  for (const [file, m] of dbg.breakpoints) for (const [line, bp] of m) allBps.push({ file, line, bp });
  allBps.sort((x, y) => (x.file === y.file ? x.line - y.line : x.file < y.file ? -1 : 1));
  return (
    <div className="dbg" data-state={p ? (p.reason === 'error' ? 'error' : 'paused') : running ? 'running' : 'idle'}>
      <div className="dbg-bar">
        {!running && C('start', 'Start debugging', 'F5', true, '▶')}
        {running && p && p.reason !== 'error' && C('continue', 'Continue', 'F5', true, '▶')}
        {running && !p && C('pause', 'Pause', 'F6', true, '⏸')}
        {C('over', 'Step over', 'F10', !!p && p.reason !== 'error', '↷')}
        {C('into', 'Step into', 'F11', !!p && p.reason !== 'error', '↓')}
        {C('out', 'Step out', 'Shift+F11', !!p && p.reason !== 'error' && frames.length > 1, '↑')}
        {C('restart', 'Restart', 'Ctrl+Shift+F5', running, '⟲')}
        {C('stop', 'Stop', 'Shift+F5', running, '■')}
        <span className="sp" />
        <div className="dbg-tabs"><button className={tab === 'vars' ? 'on' : ''} onClick={() => setTab('vars')}>Variables</button><button className={tab === 'timeline' ? 'on' : ''} data-dbg-tab="timeline" onClick={() => setTab('timeline')}>Timeline</button></div>
      </div>
      <div className={`dbg-status${p ? ` ${p.reason}` : ''}`}>
        {p ? <>{p.reason === 'error' ? '⛔ Stopped on error' : '⏸ Paused'} at <a onClick={() => app.run('debug.showPaused')}>{fileName(p.file)}:{p.line}</a>{p.boardLabel && <> on {p.boardLabel}</>} — {reason[p.reason]}{p.detail ? `: ${p.detail}` : ''}</>
          : running ? <>Running{dbg.enabled ? ' with the debugger' : ''}. Click a line number to set a breakpoint, or press Pause.</>
            : <>Click a line number in the editor to set a breakpoint (right-click for a condition or log message), then Start debugging.</>}
      </div>
      {tab === 'timeline' ? <Timeline app={app} /> : (
        <div className="dbg-cols">
          <div className="dbg-col">
            <Section title="Call stack" count={frames.length}>
              {!frames.length && <div className="dbg-empty">{p ? 'Waiting outside any function.' : 'Shown while paused.'}</div>}
              {[...frames].reverse().map((f, ri) => {
                const i = frames.length - 1 - ri;
                return <div key={i} className={`dbg-frame${i === fi ? ' on' : ''}`} data-frame={f.name} onClick={() => { setFrameI(i); app.run('debug.showLine', { file: p!.file, line: f.line }); }}><span className="dbg-name">{f.name}{f.isr ? ' (interrupt)' : ''}</span><span className="dbg-line-no">{fileName(p!.file)}:{f.line}</span></div>;
              })}
            </Section>
            <Section title="Breakpoints" count={allBps.length} actions={<><label className="dbg-chk" title="Stop with the call stack and variables when the program hits an error"><input type="checkbox" checked={dbg.breakOnError} onChange={(e) => { dbg.breakOnError = e.target.checked; app.run('debug.save'); }} /> Errors</label>{allBps.length > 0 && <button className="dbg-mini" onClick={() => { dbg.clearAll(); app.run('debug.save'); }} title="Remove all breakpoints">Clear</button>}</>}>
              {!allBps.length && <div className="dbg-empty">None. Click a line number in the editor.</div>}
              {allBps.map(({ file, line, bp }) => (
                <div key={`${file}:${line}`} className="dbg-bp" data-bp={`${file}:${line}`}>
                  <input type="checkbox" checked={bp.enabled} onChange={(e) => { bp.enabled = e.target.checked; dbg.onChange(); app.run('debug.save'); }} title="Enabled" />
                  <a onClick={() => app.run('debug.showLine', { file, line })}>{fileName(file)}:{line}</a>
                  <span className="dbg-bp-info">{bp.log ? `log “${bp.log}”` : bp.cond ? `if ${bp.cond}` : ''}{bp.hitCount ? ` · from hit ${bp.hitCount}` : ''}{bp.hits ? ` · hit ${bp.hits}×` : ''}</span>
                  <button className="dbg-mini" title="Edit condition / log message" onClick={(e) => app.run('debug.editBreakpoint', { file, line, x: e.clientX, y: e.clientY })}>✎</button>
                  <button className="dbg-mini" title="Remove" onClick={() => { dbg.remove(file, line); app.run('debug.save'); }}>×</button>
                </div>
              ))}
            </Section>
          </div>
          <div className="dbg-col wide">
            <Section title={frame ? `Variables — ${frame.name}` : 'Variables'}>
              {!it && <div className="dbg-empty">Shown while paused.</div>}
              {it && <>
                <div className="dbg-group">Local</div>
                {!locals.length && <div className="dbg-empty">No local variables here.</div>}
                {locals.map((r) => <VarRow key={`l:${r.name}`} it={it} row={r} path={`l.${r.name}`} />)}
                <div className="dbg-group">Global</div>
                {globals.map((r) => <VarRow key={`g:${r.name}`} it={it} row={r} path={`g.${r.name}`} />)}
              </>}
            </Section>
            <Section title="Watch" count={dbg.watches.length}>
              {dbg.watches.map((w: string, i: number) => {
                let v = '';
                if (it) { try { v = it.show(evalIn(w, true)); } catch (e: any) { v = `<${e.message}>`; } }
                const wp = dbg.watchpoints.find((x: any) => x.kind === 'var' && x.expr === w);
                return <div key={i} className="dbg-var watch" data-watch={w}><span className="dbg-name">{w}</span><span className="dbg-val">{it ? v : '—'}</span>
                  <button className={`dbg-mini${wp ? ' on' : ''}`} title="Pause when this value changes (watchpoint)" onClick={() => { if (wp) dbg.watchpoints.splice(dbg.watchpoints.indexOf(wp), 1); else { dbg.watchpoints.push({ kind: 'var', expr: w }); dbg.enabled = true; } app.changed(); }}>⏸ on change</button>
                  <button className="dbg-mini" title="Remove" onClick={() => { if (wp) dbg.watchpoints.splice(dbg.watchpoints.indexOf(wp), 1); dbg.watches.splice(i, 1); app.run('debug.save'); }}>×</button></div>;
              })}
              <form className="dbg-add" onSubmit={(e) => { e.preventDefault(); const t = watchText.trim(); if (t) { dbg.watches.push(t); setWatchText(''); app.run('debug.save'); } }}>
                <input value={watchText} onChange={(e) => setWatchText(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Add a watch: count * 2, sensor.value, arr[i]" aria-label="Add a watch expression" />
              </form>
            </Section>
            <Section title="Pins" defaultOpen={false}>
              <PinsList app={app} board={p?.board} />
            </Section>
          </div>
          <div className="dbg-col">
            <Section title="Debug console">
              <div className="dbg-log">
                {log.map((l, i) => <div key={i} className={`dbg-log-${l.kind}`}>{l.text}</div>)}
                <div ref={logEnd} />
              </div>
              <form className="dbg-add" onSubmit={(e) => {
                e.preventDefault();
                const t = consoleIn.trim();
                if (!t) return;
                setConsoleIn('');
                app.debugLog.push({ text: `> ${t}`, kind: 'in' });
                if (!it) app.debugLog.push({ text: 'Pause the program first (breakpoint or Pause).', kind: 'error' });
                else { try { app.debugLog.push({ text: it.show(evalIn(t, false)), kind: 'out' }); } catch (err: any) { app.debugLog.push({ text: err.message, kind: 'error' }); } }
                app.changed();
              }}>
                <input value={consoleIn} onChange={(e) => setConsoleIn(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder={p ? 'Evaluate (can change values): x = 5, add(2, 3)' : 'Evaluate while paused'} aria-label="Debug console input" />
              </form>
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}

/** Pin states of the paused (or main) board: mode, level, PWM. */
function PinsList({ app, board }: { app: AnyApp; board?: string }) {
  const sim = app.sim as any;
  const s = (board && sim.simForBoard?.(board)) || sim;
  const rows: { pin: string; mode: string; val: string }[] = [];
  for (const [g, pin] of s.pins || []) {
    const name = s.mcu?.byGpio?.get(g)?.net || String(g);
    const mode = pin.mode === 1 ? 'OUTPUT' : pin.mode === 2 ? 'INPUT_PULLUP' : 'INPUT';
    const val = pin.pwm != null ? `PWM ${pin.pwm}` : pin.servo ? `servo ${Math.round(pin.servo.us ?? pin.servo.duty ?? 0)} µs` : pin.tone ? `tone ${pin.tone.freq} Hz` : pin.mode === 1 ? (pin.out ? 'HIGH' : 'LOW') : (pin.lastRead ? 'HIGH' : 'LOW');
    rows.push({ pin: name, mode, val });
  }
  if (!rows.length) return <div className="dbg-empty">No pins used yet.</div>;
  const dbg = sim.debugger;
  return <>{rows.map((r) => {
    const wp = dbg.watchpoints.find((x: any) => x.kind === 'pin' && x.expr === r.pin);
    return <div key={r.pin} className="dbg-var" data-pin={r.pin}><span className="dbg-name">{r.pin}</span><span className="dbg-type">{r.mode}</span><span className="dbg-val">{r.val}</span>
      <button className={`dbg-mini${wp ? ' on' : ''}`} title="Pause when this pin changes level" onClick={() => { if (wp) dbg.watchpoints.splice(dbg.watchpoints.indexOf(wp), 1); else { dbg.watchpoints.push({ kind: 'pin', expr: r.pin, board }); dbg.enabled = true; } app.changed(); }}>⏸ on change</button></div>;
  })}</>;
}
