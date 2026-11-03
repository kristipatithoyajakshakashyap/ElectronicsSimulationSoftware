// Right-hand panel: properties of the selected part or wire. Every change updates the 3D model live.
// React view; the Inspector class keeps the API main.js and the controller use (render, setRunning, focusLive).
// Each render() rebuilds the panel (a new key), like the DOM version did, so inputs always show the stored values.
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { partDef, partPins } from '../parts/registry.ts';
import { parseResistance, formatResistance, resistorBands, BAND_COLORS } from '../parts/resistor-code.js';
import { WIRE_COLORS } from '../render/wires.js';
import { nodeKey } from '../circuit/netlist.ts';
import { specsFor } from '../parts/specs.js';
import { designators } from '../render/labels.js';
import { displayName } from '../core/world.ts';
import { familyMember } from '../parts/catalog/families-pins.js';
import { serialTemplate } from '../code/serial-link.ts';
import { usbDevices } from '../sim/uart.ts';
import { freeName } from '../core/code-files.ts';
import type { Store } from '../core/store.ts';
import type { PartDef, PartInstance, Wire, InspectorField } from '../types.ts';

const COMMON_OHMS = ['10', '47', '100', '220', '330', '470', '1k', '2.2k', '4.7k', '10k', '22k', '47k', '100k', '1M'];

/** What is selected: one part, one wire, or several (Ctrl+A, Shift+click, box select). */
export type Selection = { kind: 'part'; id: string } | { kind: 'wire'; id: string } | { kind: 'multi'; parts: string[]; wires: string[] } | null;
interface Controller {
  world: any;
  view: any;
  sim?: { partInfo(id: string): string[] };
  rotateSelection(): void;
  deleteSelection(): void;
  select(sel: Selection): void;
}
interface Env {
  store: Store;
  controller: Controller;
  toast?: (msg: string, level?: string) => void;
  /** Re-render the panel with the same selection (after a change that alters which fields exist). */
  rerender: () => void;
  set: (id: string, fn: (p: PartInstance) => void, opts?: { record?: boolean }) => void;
}

/** Attach a native event handler (React's onChange on inputs fires per keystroke; these need the real 'change'). */
const nativeOn = (type: 'change' | 'blur', fn: (e: Event) => void) => (el: HTMLElement | null) => { if (el) (el as any)[`on${type}`] = fn; };
const fmtRange = (f: InspectorField, v: number) => (f.key === 'position' ? `${Math.round(v * 100)} %` : String(v));
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

function Row({ label, children, note }: { label: ReactNode; children: ReactNode; note?: ReactNode }) {
  return <label className="field"><span className="field-label">{label}</span>{children}{note}</label>;
}

// ------------------------------------------------------------------ fields
/** A prop as the part uses it: the saved value, or the part type default (older projects may lack it). */
const propOf = (part: PartInstance, key: string) => part.props[key] ?? partDef(part.type).defaults?.[key];

function SelectField({ part, f, env }: { part: PartInstance; f: InspectorField; env: Env }) {
  // swap: the choice changes the part type (e.g. a robot's controller board) and keeps every setting.
  const v = f.swap ? f.value : propOf(part, f.key);
  const opts = f.options || [];
  return (
    <Row label={f.label}>
      <select defaultValue={String(opts.find((o) => o.value === v)?.value ?? '')} onChange={(e) => {
        const raw = e.target.value;
        const val = typeof opts[0]?.value === 'number' ? Number(raw) : typeof opts[0]?.value === 'boolean' ? raw === 'true' : raw;
        if (f.swap) { const type = f.swap[val as string]; if (type && type !== part.type) { env.store.mutate((st) => { st.parts[part.id].type = type; }); env.rerender(); } return; }
        env.set(part.id, (p) => { p.props[f.key] = val; });
        if (part.type === 'resistor' || f.static) env.rerender();
      }}>
        {opts.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
      </select>
    </Row>
  );
}

function RangeField({ part, f, env }: { part: PartInstance; f: InspectorField; env: Env }) {
  const [val, setVal] = useState(Number(propOf(part, f.key)));
  return (
    <Row label={f.label}>
      <div className="range-row">
        <input type="range" min={f.min} max={f.max} step={f.step} defaultValue={val}
          onPointerDown={() => env.store.beginGesture()}
          onInput={(e) => { const x = Number((e.target as HTMLInputElement).value); setVal(x); env.set(part.id, (p) => { p.props[f.key] = x; }, { record: false }); }}
          ref={nativeOn('change', () => env.store.endGesture())} />
        <span className="value">{fmtRange(f, val)}</span>
      </div>
    </Row>
  );
}

function ResistanceField({ part, f, env }: { part: PartInstance; f: InspectorField; env: Env }) {
  const tol = (part.props.tolerance as number) ?? 5;
  const [ohms, setOhms] = useState(part.props[f.key] as number);
  const [bad, setBad] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const code = resistorBands(ohms, tol);
  const msg = note ?? (code ? code.bands.join(' · ') : 'Out of range (0.1 Ω – 99 GΩ)');
  return (
    <div>
      <Row label={f.label}>
        <input type="text" defaultValue={formatResistance(part.props[f.key]).replace(/\s/g, '')} list="ohm-presets" spellCheck={false} className={bad ? 'bad' : ''}
          onInput={(e) => {
            const x = parseResistance((e.target as HTMLInputElement).value);
            const ok = Number.isFinite(x) && resistorBands(x, tol);
            setBad(!ok);
            if (ok) {
              setOhms(ok.ohms); setNote(null);
              // Live: the 3D bands follow the typing.
              env.set(part.id, (p) => { p.props[f.key] = ok.ohms; }, { record: false });
            } else setNote('Try 220, 4.7k, 4k7, 10k or 1M');
          }}
          onFocus={() => env.store.beginGesture()}
          onBlur={() => env.store.endGesture()}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          ref={nativeOn('change', (e) => {
            const input = e.target as HTMLInputElement;
            const x = parseResistance(input.value);
            const c = Number.isFinite(x) && resistorBands(x, tol);
            if (c) {
              input.value = formatResistance(c.ohms).replace(/\s/g, '');
              if (Math.abs(c.ohms - x) / x > 1e-9) setNote(`Rounded to ${formatResistance(c.ohms)} for the ${c.bands.length}-band code`);
            }
          })} />
      </Row>
      <datalist id="ohm-presets">{COMMON_OHMS.map((v) => <option key={v} value={v} />)}</datalist>
      <div className="preset-row">
        {COMMON_OHMS.slice(1, 13).map((v) => (
          <button key={v} className="chip" onClick={() => { const x = parseResistance(v); env.set(part.id, (p) => { p.props[f.key] = x; }); env.rerender(); }}>{v}</button>
        ))}
      </div>
      <div className="band-preview">{code ? code.bands.map((c: string, i: number) => <span key={i} className="band" title={c} style={{ background: (BAND_COLORS as Record<string, string>)[c] }} />) : null}</div>
      <div className={`field-note${bad || !code ? ' bad' : ''}`}>{msg}</div>
    </div>
  );
}

/** Voice-module messages: record from the microphone, load an audio file, play or clear each slot. */
function AudioSlots({ part, f, env }: { part: PartInstance; f: InspectorField; env: Env }) {
  const slots = (part.props[f.key] as (string | null)[]) || [];
  const count = (f as any).count as number;
  const [recording, setRecording] = useState<number | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const setSlot = (i: number, data: string | null) => {
    env.store.mutate((st) => {
      const arr = [...((st.parts[part.id].props[f.key] as (string | null)[]) || [])];
      arr[i] = data;
      st.parts[part.id].props[f.key] = arr;
    });
    env.rerender();
  };
  const record = async (i: number) => {
    if (recorder.current) { recorder.current.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        clearTimeout(timer.current);
        recorder.current = null;
        setRecording(null);
        const r = new FileReader();
        r.onload = () => setSlot(i, r.result as string);
        r.readAsDataURL(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
      };
      rec.start();
      recorder.current = rec;
      setRecording(i);
      timer.current = setTimeout(() => rec.state === 'recording' && rec.stop(), 10000);
    } catch {
      env.toast?.('Microphone not available (permission denied or no microphone). You can load an audio file instead.', 'warn');
    }
  };
  return (
    <div className="field">
      <span className="field-label">{f.label}</span>
      {Array.from({ length: count }, (_, i) => {
        const has = !!slots[i];
        let file: HTMLInputElement | null = null;
        return (
          <div className="slot-row" key={i}>
            <span className="slot-name">{count === 8 ? `M${i}` : count === 1 ? 'MSG' : `${i + 1}`}</span>
            <span className={`slot-state${has ? ' on' : ''}`}>{has ? 'recorded' : 'empty (beep)'}</span>
            <button className="btn small" disabled={!has} title="Play" onClick={() => { new Audio(slots[i]!).play().catch(() => {}); }}>▶</button>
            <button className={`btn small${recording === i ? ' recording' : ''}`} title="Record from the microphone (click again to stop, max 10 s)" onClick={() => record(i)}>{recording === i ? '■ Stop' : '● Rec'}</button>
            <button className="btn small" title="Load an audio file" onClick={() => file?.click()}>Load</button>
            <button className="btn small" disabled={!has} title="Clear" onClick={() => setSlot(i, null)}>✕</button>
            <input type="file" accept="audio/*" hidden ref={(el) => { file = el; }} onChange={(e) => {
              const fl = e.target.files?.[0];
              if (!fl) return;
              if (fl.size > 1.5e6) { env.toast?.('That file is over 1.5 MB; please use a shorter clip.', 'warn'); return; }
              const r = new FileReader();
              r.onload = () => setSlot(i, r.result as string);
              r.readAsDataURL(fl);
            }} />
          </div>
        );
      })}
      <div className="field-note">Empty slots play a short tone sequence instead.</div>
    </div>
  );
}

function Field({ part, f, env }: { part: PartInstance; f: InspectorField; env: Env }) {
  if (f.type === 'resistance' as InspectorField['type']) return <ResistanceField part={part} f={f} env={env} />;
  if (f.type === 'select') return <SelectField part={part} f={f} env={env} />;
  if (f.type === 'audio-slots') return <AudioSlots part={part} f={f} env={env} />;
  if (f.type === 'range') return <RangeField part={part} f={f} env={env} />;
  if (f.type === 'toggle') return <ToggleField part={part} f={f} env={env} />;
  if (f.type === 'number') return <NumberField part={part} f={f} env={env} />;
  if (f.type === 'text') return <TextField part={part} f={f} env={env} />;
  return <div />;
}

/** On / off switch (a boolean prop). */
function ToggleField({ part, f, env }: { part: PartInstance; f: InspectorField; env: Env }) {
  const on = !!propOf(part, f.key);
  return (
    <label className="field toggle-field">
      <span className="field-label">{f.label}</span>
      <button type="button" role="switch" aria-checked={on} className={`sw-btn${on ? ' on' : ''}`}
        onClick={() => { env.set(part.id, (p) => { p.props[f.key] = !on; }); env.rerender(); }}><i className={`sw${on ? ' on' : ''}`} /><span>{on ? 'On' : 'Off'}</span></button>
      {f.note && <span className="field-note">{f.note}</span>}
    </label>
  );
}

/** A number with min / max / step and a unit. */
function NumberField({ part, f, env }: { part: PartInstance; f: InspectorField; env: Env }) {
  const v = Number(propOf(part, f.key));
  return (
    <Row label={f.label} note={f.note ? <span className="field-note">{f.note}</span> : undefined}>
      <div className="range-row">
        <input type="number" className="num-input" defaultValue={v} min={f.min} max={f.max} step={f.step ?? 1}
          ref={nativeOn('change', (e) => { const x = Number((e.target as HTMLInputElement).value); if (Number.isFinite(x)) env.set(part.id, (p) => { p.props[f.key] = Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, x)); }); })} />
        {f.unit && <span className="value">{f.unit}</span>}
      </div>
    </Row>
  );
}

function TextField({ part, f, env }: { part: PartInstance; f: InspectorField; env: Env }) {
  return (
    <Row label={f.label}>
      <input type="text" defaultValue={String(propOf(part, f.key) ?? '')} maxLength={f.maxLength ?? 80}
        ref={nativeOn('change', (e) => env.set(part.id, (p) => { p.props[f.key] = (e.target as HTMLInputElement).value; }))} />
    </Row>
  );
}

// ------------------------------------------------------------------ part sections
/** Size of a family part (pins, rows, style …): switching swaps the part in place, keeping its wires. */
function FamilyFields({ part, def, env }: { part: PartInstance; def: PartDef; env: Env }) {
  const fam = def.family;
  return (
    <>
      {Object.entries(fam.labels as Record<string, string>).map(([key, label]) => {
        const values = [...new Set(fam.members.map((m: any) => m.params[key]))].sort((a: any, b: any) => (typeof a === 'number' ? a - b : String(a).localeCompare(String(b))));
        return (
          <Row key={key} label={label}>
            <select defaultValue={String(def.familyParams[key])} onChange={(e) => {
              const raw = e.target.value;
              const val = typeof values[0] === 'number' ? Number(raw) : raw;
              const type = familyMember(fam, { ...def.familyParams, [key]: val });
              if (!type || type === part.type) return;
              env.store.mutate((st) => {
                const p = st.parts[part.id];
                p.type = type;
                p.props = { ...structuredClone(partDef(type).defaults || {}) };
                // Wires on pins the new size does not have are removed.
                const ids = new Set(partPins(type).list.map((q) => q.id));
                for (const w of Object.values(st.wires)) if ((w.a.part === part.id && !ids.has(w.a.pin)) || (w.b.part === part.id && !ids.has(w.b.pin))) delete st.wires[w.id];
              });
              env.rerender();
            }}>
              {values.map((v: any) => <option key={String(v)} value={String(v)}>{String(v)}</option>)}
            </select>
          </Row>
        );
      })}
    </>
  );
}

/** Part-number picker for families (2N3904 / BC548 …, 74HC00 / 74LS00 …). */
function VariantField({ part, def, env }: { part: PartInstance; def: PartDef; env: Env }) {
  const variants = def.variants as { id: string; name: string; props: Record<string, unknown> }[];
  const cur = variants.find((v) => Object.entries(v.props).every(([k, x]) => part.props[k] === x));
  return (
    <Row label={`Part number (${variants.length})`}>
      <select defaultValue={cur?.id ?? ''} onChange={(e) => {
        const v = variants.find((x) => x.id === e.target.value);
        if (v) env.set(part.id, (p) => { Object.assign(p.props, v.props); });
        env.rerender();
      }}>
        {!cur && <option value="">Custom</option>}
        {variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
      </select>
    </Row>
  );
}

/** Which board runs the sketch (only one board is programmed at a time). */
function BoardField({ part, env }: { part: PartInstance; env: Env }) {
  const st = env.store.state;
  const boards = Object.values(st.parts).filter((p) => partDef(p.type).mcu);
  const active = boards.find((b) => b.id === st.activeBoard) || boards[0];
  const mcu = partDef(part.type).mcu!;
  return (
    <div className="field">
      <span className="field-label">Microcontroller</span>
      <div className="field-note">{`${mcu.name} · ${mcu.vcc} V logic · ADC 0–${mcu.adcMax}`}</div>
      {active?.id === part.id
        ? <div className="field-note" style={{ color: 'var(--ok)', textTransform: 'none' }}>{boards.length > 1 ? 'Main board: runs the run target (Run / F5).' : 'This board runs the sketch.'}</div>
        : <button className="btn" onClick={() => { env.store.mutate((s) => { s.activeBoard = part.id; }); env.rerender(); }}>Make this the main board</button>}
      {boards.length > 1 && active?.id !== part.id && <BoardProgram part={part} env={env} />}
      {boards.length > 1 && mcu.id !== 'bcm2711' && <UsbCable part={part} env={env} boards={boards} />}
    </div>
  );
}

/** A board beside the main one runs its own program at the same time (several boards talking over serial). */
function BoardProgram({ part, env }: { part: PartInstance; env: Env }) {
  const st = env.store.state;
  const mcu = partDef(part.type).mcu!;
  const langs = mcu.langs || ['cpp'];
  const files = (st.codeFiles || []).filter((f) => langs.includes(f.lang) && (!f.board || f.board === part.id));
  const mine = (st.codeFiles || []).find((f) => f.board === part.id);
  const assign = (fid: string) => env.store.mutate((s) => {
    for (const f of s.codeFiles || []) {
      if (f.board === part.id) delete f.board;
      if (f.id === fid) { f.board = part.id; if (s.runFile === fid) s.runFile = 'main'; }
    }
  }, { reason: 'code' } as any);
  const create = () => {
    const t = serialTemplate(st, part.id);
    const base = displayName(part).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'board';
    const taken = new Set((st.codeFiles || []).map((f) => f.name.toLowerCase()));
    const name = taken.has(`${base}.${t.ext}`) ? freeName(st, base, t.ext) : `${base}.${t.ext}`;
    const id = `f${Date.now().toString(36)}`;
    env.store.mutate((s) => {
      for (const f of s.codeFiles || []) if (f.board === part.id) delete f.board;
      s.codeFiles = [...(s.codeFiles || []), { id, name, lang: t.lang, text: t.text, board: part.id }];
    }, { reason: 'code' } as any);
    window.dispatchEvent(new CustomEvent('openbench:open-file', { detail: id }));
    env.toast?.(`${name} created for ${displayName(part)}. It runs together with the main board when you press Run.`);
    env.rerender();
  };
  return (
    <>
      <span className="field-label" style={{ marginTop: 8 }}>Program on this board</span>
      <select data-board-program={part.id} defaultValue={mine?.id || ''} onChange={(e) => { assign(e.target.value); env.rerender(); }}>
        <option value="">None (board idle)</option>
        {files.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
      <button className="btn" data-act="board-new-program" onClick={create}>New program for this board</button>
      <div className="field-note" style={{ textTransform: 'none' }}>Runs at the same time as the main board, so the two can talk over serial.</div>
    </>
  );
}

/** Where the board's USB cable goes: the computer (Serial Monitor) or a Raspberry Pi's USB port. */
function UsbCable({ part, env, boards }: { part: PartInstance; env: Env; boards: PartInstance[] }) {
  const pis = boards.filter((b) => b.id !== part.id && partDef(b.type).mcu?.id === 'bcm2711');
  if (!pis.length) return null;
  const v = (part.props.usbTo as string) || 'pc';
  return (
    <>
      <span className="field-label" style={{ marginTop: 8 }}>USB cable</span>
      <select data-usb={part.id} defaultValue={v} onChange={(e) => { const to = e.target.value; env.set(part.id, (p) => { p.props.usbTo = to; }); env.rerender(); }}>
        <option value="pc">Computer (Serial Monitor)</option>
        {pis.map((b) => <option key={b.id} value={b.id}>{`${displayName(b)} USB port`}</option>)}
      </select>
      {v !== 'pc' && <div className="field-note" style={{ textTransform: 'none' }}>{`On the Pi this board is ${usbDevices(env.store.state, v).find((d) => d.id === part.id)?.path || '/dev/ttyACM0'}. The cable also powers it and joins the GNDs.`}</div>}
    </>
  );
}

/** Datasheet facts for the part. */
function Specs({ def, props }: { def: PartDef; props: Record<string, unknown> }) {
  const specs = specsFor(def, props) as Record<string, string> | null;
  if (!specs) return null;
  return (
    <details className="insp-section" open>
      <summary>Specifications</summary>
      <table className="spec-table"><tbody>{Object.entries(specs).map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>
    </details>
  );
}

/** Every pin with what it is connected to, so wiring can be checked from the panel. */
function Pins({ part, env }: { part: PartInstance; env: Env }) {
  const world = env.controller.world;
  const parts = env.store.state.parts;
  const pins = partPins(part.type).list;
  if (/^breadboard/.test(part.type) || (pins.length > 64 && !partDef(part.type).mcu)) return null;
  const rows = pins.map((pin) => {
    const net = world.netOf(nodeKey(part.id, pin.id));
    const others: string[] = net ? net.nodes.filter((k: string) => !k.startsWith(`${part.id}:`)).map((k: string) => k.split(':')[0]).filter((id: string) => parts[id] && !/^breadboard/.test(parts[id].type)) : [];
    const to = [...new Set(others)].map((id) => displayName(parts[id])).slice(0, 2).join(', ');
    return { pin, to, text: to || (net?.named?.length ? net.named.join(' / ') : '—') };
  });
  const connected = rows.filter((r) => r.to).length;
  return (
    <details className="insp-section" open={pins.length <= 16}>
      <summary>{`Pins (${pins.length}) · ${connected} connected`}</summary>
      <table className="pin-table"><tbody>{rows.map(({ pin, to, text }) => <tr key={pin.id} data-wired={to ? '1' : ''}><td>{(pin.label || pin.id).split(' (')[0]}</td><td>{text}</td></tr>)}</tbody></table>
    </details>
  );
}

function PartView({ part, env }: { part: PartInstance; env: Env }) {
  const def = partDef(part.type);
  const des = designators(env.store.state.parts).get(part.id);
  return (
    <>
      <div className="insp-head">
        <div className="insp-cat">{`${def.category}${des ? ` · ${des}` : ''}${def.simulated === false ? ' · 3D only' : ''}`}</div>
        <h3>{part.label || def.name}</h3>
        <p>{def.description}</p>
      </div>
      <div className="insp-body">
        {def.mcu && <BoardField part={part} env={env} />}
        {/^frame-arm/.test(part.type) && (
          <div className="field">
            <span className="field-label">Board and program</span>
            <button className="btn" data-act="arm-autowire" onClick={() => window.dispatchEvent(new CustomEvent('openbench:arm-autowire', { detail: part.id }))}>Wire it to an Uno + load the program</button>
            <div className="field-note" style={{ textTransform: 'none' }}>Adds an Arduino Uno on the base plate and a 4 × AA servo battery, wires every servo signal, the servo power (and the camera), and writes the pick-and-place program for this arm, its link lengths included.</div>
          </div>
        )}
        {(def as any).robot && (
          <div className="field">
            <span className="field-label">Components</span>
            <button className="btn" data-act="robot-components" onClick={() => window.dispatchEvent(new CustomEvent('openbench:robot-components', { detail: part.id }))}>Break into components</button>
            <div className="field-note" style={{ textTransform: 'none' }}>Replaces the robot with its frame and every component as a separate part (board, driver, motors, sensors, battery), wired exactly as now, with the same program. Change any of them on its own; Undo brings the prebuilt robot back.</div>
          </div>
        )}
        {def.family && <FamilyFields part={part} def={def} env={env} />}
        {def.variants?.length > 1 && !def.variantsSearchOnly && <VariantField part={part} def={def} env={env} />}
        {(def.inspector || []).map((f) => <Field key={f.key} part={part} f={f} env={env} />)}
        <Row label="Label">
          <input type="text" defaultValue={part.label || ''} placeholder={def.name} maxLength={40}
            ref={nativeOn('change', (e) => env.set(part.id, (p) => { p.label = (e.target as HTMLInputElement).value.trim(); }))} />
        </Row>
        <Row label="Rotation">
          <div className="btn-row"><span className="value">{`${part.rot * 90}°`}</span><button className="btn" onClick={() => { env.controller.rotateSelection(); env.rerender(); }}>Rotate 90°</button></div>
        </Row>
        <button className="btn danger wide" onClick={() => env.controller.deleteSelection()}>Delete part</button>
        <Specs def={def} props={part.props} />
        <Pins part={part} env={env} />
      </div>
    </>
  );
}

const WIRE_ENDS: [string, string][] = [['auto', 'Automatic (fits each pin)'], ['MM', 'Male – Male'], ['MF', 'Male – Female'], ['FM', 'Female – Male'], ['FF', 'Female – Female']];
function WireView({ w, env }: { w: Wire; env: Env }) {
  const st = env.store.state;
  const end = (e: Wire['a']) => `${displayName(st.parts[e.part])} · ${partPins(st.parts[e.part].type).byId.get(e.pin)?.label?.split(' (')[0] ?? e.pin}`;
  return (
    <>
      <div className="insp-head">
        <div className="insp-cat">Wire</div>
        <h3>{`${w.color[0].toUpperCase()}${w.color.slice(1)} jumper wire`}</h3>
        <p>Double-click the wire to add a bend point, drag points to reroute, double-click a point to remove it.</p>
      </div>
      <div className="insp-body">
        <table className="pin-table"><tbody><tr><td>From</td><td>{end(w.a)}</td></tr><tr><td>To</td><td>{end(w.b)}</td></tr></tbody></table>
        <Row label="Color">
          <div className="swatches">{Object.entries(WIRE_COLORS as Record<string, number>).map(([name, c]) => (
            <button key={name} className={`swatch${w.color === name ? ' on' : ''}`} title={name} style={{ background: hex(c) }}
              onClick={() => { env.store.mutate((s) => { s.wires[w.id].color = name; }); env.rerender(); }} />
          ))}</div>
        </Row>
        <Row label="Jumper ends">
          <select defaultValue={w.ends || 'auto'} onChange={(e) => { const v = e.target.value; env.store.mutate((s) => { s.wires[w.id].ends = v === 'auto' ? undefined : (v as Wire['ends']); }); }}>
            {WIRE_ENDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Row>
        <Row label="Bend points">
          <div className="btn-row"><span className="value">{String(w.waypoints.length)}</span>
            <button className="btn" disabled={!w.waypoints.length} onClick={() => { env.store.mutate((s) => { s.wires[w.id].waypoints = []; }); env.controller.view.refreshHighlight(); env.rerender(); }}>Straighten</button></div>
        </Row>
        <button className="btn danger wide" onClick={() => env.controller.deleteSelection()}>Delete wire</button>
      </div>
    </>
  );
}

/** Several parts / wires selected: group actions. */
function MultiView({ sel, env }: { sel: Extract<Selection, { kind: 'multi' }>; env: Env }) {
  const st = env.store.state;
  const parts = sel.parts.filter((id) => st.parts[id]);
  const wires = sel.wires.filter((id) => st.wires[id]);
  const des = designators(st.parts);
  return (
    <>
      <div className="insp-head">
        <div className="insp-cat">Selection</div>
        <h3>{`${parts.length} part${parts.length === 1 ? '' : 's'} · ${wires.length} wire${wires.length === 1 ? '' : 's'}`}</h3>
        <p>Drag any selected part to move them all together. R rotates the group, Delete removes it, Esc clears the selection.</p>
      </div>
      <div className="insp-body">
        <ul className="multi-list">{parts.map((id) => <li key={id}><b>{des.get(id) || '—'}</b>{displayName(st.parts[id])}</li>)}</ul>
        {wires.length > 0 && (
          <Row label="Wire colour (all selected)">
            <div className="swatches">{Object.entries(WIRE_COLORS as Record<string, number>).map(([name, c]) => (
              <button key={name} className="swatch" title={name} style={{ background: hex(c) }}
                onClick={() => { env.store.mutate((s) => { for (const id of wires) if (s.wires[id]) s.wires[id].color = name; }); }} />
            ))}</div>
          </Row>
        )}
        <div className="btn-row">
          <button className="btn" onClick={() => env.controller.rotateSelection()}>Rotate 90°</button>
          <button className="btn" onClick={() => env.controller.select(null)}>Clear selection</button>
        </div>
        <button className="btn danger wide" onClick={() => env.controller.deleteSelection()}>{`Delete ${parts.length + wires.length} items`}</button>
      </div>
    </>
  );
}

function EmptyView() {
  return (
    <div className="insp-empty">
      <h3>Nothing selected</h3>
      <p>Click a part or wire to edit it.</p>
      <ul className="hints">
        <li><kbd>W</kbd> Wire mode: click a pin, then another pin</li>
        <li><kbd>V</kbd> Select mode: drag parts, snap onto the breadboard</li>
        <li><kbd>R</kbd> Rotate selection</li>
        <li><kbd>Del</kbd> Delete selection</li>
        <li><kbd>Ctrl+Z</kbd> Undo · <kbd>Ctrl+Y</kbd> Redo</li>
        <li>Left-drag empty space to orbit, right-drag to pan, wheel to zoom</li>
      </ul>
    </div>
  );
}

/** Inputs that can change while the sketch runs: sensor readings, positions, settings (not ones that rebuild the model). */
export function liveFields(def: PartDef): InspectorField[] {
  return (def.inspector || []).filter((f) => ['range', 'select', 'resistance', 'toggle', 'number'].includes(f.type) && !(def.modelProps || []).includes(f.key) && !f.static);
}

/** While running: live controls for every part's inputs, readings refreshed 4× a second. */
function LiveView({ env, focus }: { env: Env; focus: string | null }) {
  const st = env.store.state;
  const des = designators(st.parts);
  const order = ['Sensors', 'Inputs', 'Communication', 'Power', 'Passives', 'Audio & Voice', 'Motors', 'Outputs', 'Displays', 'ICs', 'Semiconductors'];
  const rank = (d: PartDef) => { const i = order.indexOf(d.category); return i < 0 ? order.length : i; };
  const parts = Object.values(st.parts).map((p) => [p, partDef(p.type)] as const).filter(([, d]) => d && liveFields(d).length)
    .sort(([a, da], [b, db]) => (Number(b.id === focus) - Number(a.id === focus)) || rank(da) - rank(db) || (des.get(a.id) || '').localeCompare(des.get(b.id) || '', undefined, { numeric: true }));
  const info = (id: string) => (env.controller.sim?.partInfo(id) || []).filter(Boolean).join(' · ');
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(t); }, []);
  const focusRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { focusRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [focus]);
  return (
    <>
      <div className="insp-head">
        <div className="insp-cat">Simulation running</div>
        <h3>Live controls</h3>
        <p>Change any reading or setting while the code runs: the circuit and the sketch see it at once. Click a part on the bench to jump to it.</p>
      </div>
      <div className="insp-body">
        {!parts.length && <p className="field-note">No part on the bench has adjustable inputs. Buttons, switches and knobs are used directly on the bench.</p>}
        {parts.map(([p, def]) => (
          <div key={p.id} className={`live-card${p.id === focus ? ' focus' : ''}`} data-part={p.id} ref={p.id === focus ? focusRef : undefined}>
            <div className="live-title"><b>{des.get(p.id) || ''}</b> {p.label || def.name}</div>
            <div className="live-info">{info(p.id)}</div>
            {liveFields(def).map((f) => <Field key={f.key} part={p} f={f} env={env} />)}
          </div>
        ))}
      </div>
    </>
  );
}

export class Inspector {
  el: HTMLElement;
  store: Store;
  controller: Controller;
  toast?: (msg: string, level?: string) => void;
  sel: Selection = null;
  running = false;
  focus: string | null = null;
  private root: Root;
  private version = 0;

  constructor(el: HTMLElement, { store, controller, toast }: { store: Store; controller: Controller; toast?: (msg: string, level?: string) => void }) {
    this.el = el;
    this.store = store;
    this.controller = controller;
    this.toast = toast;
    this.root = createRoot(el);
    // Re-render after edits (new wires change the pin table) unless the user is typing / dragging in the panel.
    store.subscribe((reason) => {
      if (reason === 'load') this.render(this.sel);
      else if (reason !== 'drag' && reason !== 'code' && !this.el.contains(document.activeElement)) this.render(this.sel);
    });
  }

  /** Simulation started / stopped: while running, the panel shows live controls for every part's inputs. */
  setRunning(running: boolean) {
    this.running = running;
    this.focus = null;
    this.render(null);
  }

  /** A part was clicked on the running bench: bring its live controls into view. */
  focusLive(id: string) {
    if (!this.running) return;
    this.focus = id;
    this.render(null);
  }

  render(sel: Selection) {
    this.sel = sel;
    const env: Env = {
      store: this.store, controller: this.controller, toast: this.toast,
      rerender: () => this.render(this.sel),
      set: (id, fn, opts) => this.store.mutate((st) => fn(st.parts[id]), opts),
    };
    const st = this.store.state;
    let view: ReactNode;
    if (this.running && !sel) view = <LiveView env={env} focus={this.focus} />;
    else if (sel?.kind === 'part' && st.parts[sel.id]) view = <PartView part={st.parts[sel.id]} env={env} />;
    else if (sel?.kind === 'wire' && st.wires[sel.id]) view = <WireView w={st.wires[sel.id]} env={env} />;
    else if (sel?.kind === 'multi') view = <MultiView sel={sel} env={env} />;
    else view = <EmptyView />;
    // A new key per render: the panel is rebuilt with the stored values (no stale input state).
    const key = ++this.version;
    flushSync(() => this.root.render(<Fragment key={key}>{view}</Fragment>));
  }
}
