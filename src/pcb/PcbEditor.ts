// Custom PCB designer (the PCB view's "Custom design" mode): your own board, started from the circuit's board
// or from a blank one. Place and move footprints, draw tracks with 45° corners on either copper layer (V drops
// a via and changes layer), vias, silkscreen text, the board outline; assign nets; autoroute what is left;
// run the design-rule check, compare with the circuit's netlist, probe continuity, check the current capacity
// of every net (IPC-2221); export Gerber + drill, BOM, pick & place and the IPC-D-356 test netlist. The design
// is saved in the project; undo / redo inside the editor.
import { pcbSvg } from './PcbView.ts';
import { gerberZip } from './gerber.ts';
import { makeBoard, type Comp, type Pad, type Track } from './pcb.ts';
import {
  DEFAULT_RULES, LIBRARY, autorouteMissing, bomCsv, cloneDesign, compareNetlist, fullDrc, ipc356, loadDesign, moveC, netReport, newBlank, newNet,
  pickPlaceCsv, placeFootprint, probe, ratsnest, rotateC, saveDesign, segmentHits, testPointsCsv, type Design, type Pt, type Violation,
} from './edit.ts';

const NS = 'http://www.w3.org/2000/svg';
const f = (n: number) => Math.round(n * 1000) / 1000;
const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const GRID = 0.635;
const snap = (v: number) => Math.round(v / GRID) * GRID;
type Tool = 'select' | 'route' | 'via' | 'text' | 'measure' | 'probe' | 'outline';
type Sel = { kind: 'comp'; i: number } | { kind: 'track'; i: number } | { kind: 'via'; i: number } | { kind: 'pad'; c: number; p: number } | { kind: 'text'; i: number } | null;

const CSS = `
#pcbedit { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
#pcbedit[hidden] { display: none; }
#pcbedit .pe-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 5px 8px; border-bottom: 1px solid var(--line); background: var(--panel); font-size: 12px; }
#pcbedit .pe-bar .sep { width: 1px; height: 20px; background: var(--line-2); margin: 0 3px; }
#pcbedit button, #pcbedit select, #pcbedit input { font: 600 12px var(--font); color: var(--text); background: var(--panel-2); border: 1px solid var(--line-2); border-radius: 6px; padding: 4px 8px; }
#pcbedit button { cursor: pointer; white-space: nowrap; }
#pcbedit button:hover { border-color: var(--accent); }
#pcbedit button.on { background: var(--accent-bg); border-color: var(--accent); color: var(--accent); }
#pcbedit .pe-main { flex: 1; display: flex; min-height: 0; }
#pcbedit svg.pe-svg { flex: 1; min-width: 0; height: 100%; display: block; background: #15181c; background-image: linear-gradient(rgba(255,255,255,.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.03) 1px, transparent 1px); background-size: 24px 24px; cursor: crosshair; user-select: none; }
#pcbedit svg.pe-svg.select { cursor: default; }
#pcbedit .pe-side { width: 300px; flex: none; border-left: 1px solid var(--line); background: var(--panel); display: flex; flex-direction: column; min-height: 0; }
#pcbedit .pe-tabs { display: flex; flex-wrap: wrap; gap: 2px; padding: 6px; border-bottom: 1px solid var(--line); }
#pcbedit .pe-tabs button { padding: 3px 7px; font-size: 11.5px; }
#pcbedit .pe-body { flex: 1; overflow: auto; padding: 8px 10px; font-size: 12px; color: var(--text); }
#pcbedit .pe-body h4 { margin: 10px 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); }
#pcbedit .pe-body .row { display: flex; align-items: center; gap: 6px; margin: 4px 0; }
#pcbedit .pe-body .row label { flex: 1; color: var(--muted); }
#pcbedit .pe-body .row input, #pcbedit .pe-body .row select { width: 120px; }
#pcbedit .pe-body .v { display: block; width: 100%; text-align: left; margin: 3px 0; padding: 5px 7px; border-radius: 6px; font-weight: 500; }
#pcbedit .pe-body .v.error { border-color: #b3443e; } #pcbedit .pe-body .v.warning { border-color: #a5802c; }
#pcbedit .pe-body table { width: 100%; border-collapse: collapse; font-size: 11.5px; } #pcbedit .pe-body td, #pcbedit .pe-body th { padding: 3px 4px; border-bottom: 1px solid var(--line); text-align: left; }
#pcbedit .pe-ok { color: #3fb950; font-weight: 700; } #pcbedit .pe-bad { color: #f85149; font-weight: 700; }
#pcbedit .pe-start { flex: 1; display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 10px; color: var(--muted); }
#pcbedit .pe-start button { font-size: 13px; padding: 8px 14px; }
#pcbedit .pe-status { padding: 4px 10px; border-top: 1px solid var(--line); background: var(--panel); color: var(--muted); font-size: 11.5px; min-height: 22px; }
`;

interface Opts { host: HTMLElement; store: any; circuit: { state: any }; world: any; toast?: (m: string, l?: string) => void }

export function createPcbEditor({ host, store, circuit, world, toast }: Opts) {
  if (!document.getElementById('pcbedit-css')) { const st = document.createElement('style'); st.id = 'pcbedit-css'; st.textContent = CSS; document.head.append(st); }
  const el = document.createElement('div');
  el.id = 'pcbedit';
  el.hidden = true;
  host.append(el);
  let d: Design | null = null;
  let tool: Tool = 'select', layer: 0 | 1 = 0, style: 'real' | 'layers' = 'real', side: 'top' | 'bottom' = 'top';
  let sel: Sel = null, tab = 'select';
  let view = { k: 6, x: 0, y: 0 }, fitted = false;
  let route: { net: number; pts: Pt[]; layer: 0 | 1; w: number } | null = null;
  let cursor: Pt = [0, 0];
  let measure: Pt[] = [];
  let probeA: { c: number; p: number } | null = null, probeResult = '';
  let drcList: Violation[] | null = null, marker: Pt | null = null;
  let width: number | 'auto' = 'auto';
  let textValue = 'TEXT';
  const undo: string[] = [], redo: string[] = [];

  // ---------------------------------------------------------------- the design (saved in the project)
  const load = () => { d = loadDesign(store.state.pcbCustom); };
  const save = () => { if (!d) return; const j = saveDesign(d); store.mutate((st: any) => { st.pcbCustom = j; }, { reason: 'meta' }); };
  const edit = (fn: () => void) => { if (!d) return; undo.push(JSON.stringify(saveDesign(d))); if (undo.length > 100) undo.shift(); redo.length = 0; fn(); drcList = null; save(); render(); };
  const doUndo = () => { if (!d || !undo.length) return; redo.push(JSON.stringify(saveDesign(d))); d = loadDesign(JSON.parse(undo.pop()!)); sel = null; save(); render(); };
  const doRedo = () => { if (!d || !redo.length) return; undo.push(JSON.stringify(saveDesign(d))); d = loadDesign(JSON.parse(redo.pop()!)); sel = null; save(); render(); };
  const startFrom = (kind: 'circuit' | 'blank') => {
    if (kind === 'circuit') {
      const b = makeBoard(circuit.state, world);
      d = { board: b, rules: { ...DEFAULT_RULES }, texts: [], fromCircuit: true, nextRef: 1 };
    } else d = newBlank(store.state.name || 'My board');
    undo.length = 0; redo.length = 0; fitted = false; sel = null;
    save(); render();
  };
  const net = (n: number | null) => (n === null || !d ? 'no net' : d.board.nets.get(n) || `Net ${n}`);
  const trackWidth = (n: number) => (width !== 'auto' ? width : /^(GND|VIN|VCC|5V|12V|VM|V\+|BAT|\+|−|-|VBUS|VSYS|3V3)/i.test(net(n)) ? d!.rules.powerTrack : d!.rules.signalTrack);

  // ---------------------------------------------------------------- layout
  el.innerHTML = `<div class="pe-bar">
      <button data-t="select" title="Select / move (S). R rotates, Delete removes">Select</button>
      <button data-t="route" title="Route a track (W): click a pad, click corners, click the target pad. V: via + change layer. Esc: finish">Route</button>
      <button data-t="via" title="Place a via">Via</button>
      <button data-t="text" title="Place silkscreen text">Text</button>
      <button data-t="outline" title="Drag the board corners to resize the outline">Outline</button>
      <button data-t="measure" title="Measure a distance (M)">Measure</button>
      <button data-t="probe" title="Continuity probe: click two pads">Probe</button>
      <span class="sep"></span>
      <button data-a="layer" title="Copper layer for new tracks (L)">Top copper</button>
      <select data-a="width" title="Track width"><option value="auto">Width: by net</option><option>0.25</option><option>0.3</option><option>0.4</option><option>0.5</option><option>0.8</option><option>1.0</option><option>1.5</option></select>
      <span class="sep"></span>
      <button data-a="autoroute" title="Route every connection still missing (keeps your tracks)">Autoroute</button>
      <button data-a="ripup" title="Remove every track and via">Rip-up all</button>
      <button data-a="undo" title="Undo (Ctrl+Z)">Undo</button><button data-a="redo" title="Redo (Ctrl+Y)">Redo</button>
      <span class="sep"></span>
      <button data-a="style">Realistic</button><button data-a="side">Top view</button><button data-a="fit">Fit</button>
    </div>
    <div class="pe-main"><svg xmlns="${NS}" class="pe-svg"><g class="cam"></g></svg>
      <div class="pe-side"><div class="pe-tabs">${[['select', 'Selection'], ['library', 'Footprints'], ['drc', 'DRC'], ['test', 'Testing'], ['rules', 'Rules'], ['out', 'Outputs']].map(([k, t]) => `<button data-tab="${k}">${t}</button>`).join('')}</div><div class="pe-body"></div></div></div>
    <div class="pe-status"></div>`;
  const svg = el.querySelector('svg.pe-svg') as SVGSVGElement, cam = svg.querySelector('.cam') as SVGGElement;
  const body = el.querySelector('.pe-body') as HTMLElement, status = el.querySelector('.pe-status') as HTMLElement;
  const startEl = document.createElement('div');
  startEl.className = 'pe-start';
  startEl.innerHTML = `<b style="font-size:15px;color:var(--text)">Design your own PCB</b><span>Start from the board the circuit makes (keeps its nets, so the netlist check works), or from a blank board.</span>
    <div style="display:flex;gap:8px"><button data-s="circuit" class="on">Start from this circuit</button><button data-s="blank">Blank board</button></div>`;
  el.querySelector('.pe-main')!.prepend(startEl);
  startEl.addEventListener('click', (e) => { const k = (e.target as HTMLElement).closest('button')?.dataset.s; if (k) startFrom(k as 'circuit' | 'blank'); });

  // ---------------------------------------------------------------- coordinates
  const toBoard = (e: { clientX: number; clientY: number }): Pt => {
    const r = svg.getBoundingClientRect();
    let x = (e.clientX - r.left - view.x) / view.k;
    const y = (e.clientY - r.top - view.y) / view.k;
    if (side === 'bottom' && d) x = 2 * d.board.x + d.board.w - x;
    return [x, y];
  };
  const fit = () => {
    if (!d) return;
    const r = svg.getBoundingClientRect();
    if (!r.width) return;
    const b = d.board, pad = 30;
    const k = Math.min((r.width - pad * 2) / b.w, (r.height - pad * 2) / b.h);
    view = { k, x: r.width / 2 - (b.x + b.w / 2) * k, y: r.height / 2 - (b.y + b.h / 2) * k };
    fitted = true;
  };
  /** The point of a 45° route from a to c: straight along the long axis, then the diagonal. */
  const bend = (a: Pt, c: Pt): Pt => {
    const dx = c[0] - a[0], dy = c[1] - a[1];
    return Math.abs(dx) > Math.abs(dy) ? [a[0] + Math.sign(dx) * (Math.abs(dx) - Math.abs(dy)), a[1]] : [a[0], a[1] + Math.sign(dy) * (Math.abs(dy) - Math.abs(dx))];
  };

  // ---------------------------------------------------------------- drawing
  function overlay(): string {
    if (!d) return '';
    const b = d.board, o: string[] = [];
    // Ratsnest: what still has to be connected.
    for (const r of ratsnest(b)) o.push(`<line x1="${f(r.a.x)}" y1="${f(r.a.y)}" x2="${f(r.b.x)}" y2="${f(r.b.y)}" stroke="#e8f0ff" stroke-width=".12" stroke-dasharray=".6 .4" opacity=".85" pointer-events="none"/>`);
    // Silkscreen texts.
    for (const [i, t] of d.texts.entries()) o.push(`<text data-text="${i}" x="${f(t.x)}" y="${f(t.y)}" fill="#f3f3ee" font-size="${t.size}" font-weight="700" font-family="'DejaVu Sans', Arial, sans-serif">${esc(t.text)}</text>`);
    // Selection.
    if (sel?.kind === 'comp') { const c = b.comps[sel.i]; if (c) o.push(`<polygon points="${c.outline.map((p) => `${f(p[0])},${f(p[1])}`).join(' ')}" fill="rgba(255,176,32,.12)" stroke="#ffb020" stroke-width=".3" pointer-events="none"/>`); }
    if (sel?.kind === 'track') { const t = b.tracks[sel.i]; if (t) o.push(`<polyline points="${t.pts.map((p) => `${f(p[0])},${f(p[1])}`).join(' ')}" fill="none" stroke="#ffb020" stroke-width="${f(t.w + 0.3)}" stroke-linecap="round" stroke-linejoin="round" opacity=".7" pointer-events="none"/>`); }
    if (sel?.kind === 'via') { const v = b.vias[sel.i]; if (v) o.push(`<circle cx="${f(v.x)}" cy="${f(v.y)}" r=".8" fill="none" stroke="#ffb020" stroke-width=".25" pointer-events="none"/>`); }
    if (sel?.kind === 'pad') { const p = b.comps[sel.c]?.pads[sel.p]; if (p) o.push(`<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(p.r + 0.4)}" fill="none" stroke="#ffb020" stroke-width=".25" pointer-events="none"/>`); }
    // Route in progress.
    if (route) {
      const last = route.pts[route.pts.length - 1], m = bend(last, cursor);
      const pts = [...route.pts, m, cursor];
      const blocked = blockedBy(last, m) || blockedBy(m, cursor);
      o.push(`<polyline points="${pts.map((p) => `${f(p[0])},${f(p[1])}`).join(' ')}" fill="none" stroke="${route.layer ? '#5b82ff' : '#ff5555'}" stroke-width="${route.w}" stroke-linecap="round" stroke-linejoin="round" opacity=".75" pointer-events="none"/>`);
      if (blocked) o.push(`<polyline points="${[last, m, cursor].map((p) => `${f(p[0])},${f(p[1])}`).join(' ')}" fill="none" stroke="#ffffff" stroke-width="${f(route.w * 0.4)}" stroke-dasharray=".5 .4" pointer-events="none"/><text x="${f(cursor[0] + 1)}" y="${f(cursor[1] - 1)}" fill="#ff6b6b" font-size="1.4" font-weight="700" pointer-events="none">blocked by ${esc(blocked)}</text>`);
    }
    // Board outline handles.
    if (tool === 'outline') for (const [hx, hy] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]) o.push(`<rect data-corner="${hx === b.x ? 'l' : 'r'}${hy === b.y ? 't' : 'b'}" x="${f(hx - 1.2)}" y="${f(hy - 1.2)}" width="2.4" height="2.4" fill="#ffb020" stroke="#000" stroke-width=".15"/>`);
    // Measure.
    if (tool === 'measure' && measure.length) {
      const a = measure[0], c = measure[1] || cursor, dist = Math.hypot(c[0] - a[0], c[1] - a[1]);
      o.push(`<line x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(c[0])}" y2="${f(c[1])}" stroke="#ffd166" stroke-width=".15" pointer-events="none"/><text x="${f((a[0] + c[0]) / 2)}" y="${f((a[1] + c[1]) / 2 - 1)}" fill="#ffd166" font-size="1.6" pointer-events="none">${dist.toFixed(2)} mm (${(dist / 0.0254).toFixed(0)} mil)</text>`);
    }
    // DRC markers.
    for (const v of drcList || []) o.push(`<circle cx="${f(v.at[0])}" cy="${f(v.at[1])}" r="${v === (drcList as any).focus ? 1.6 : 0.9}" fill="none" stroke="${v.severity === 'error' ? '#ff4d4d' : '#ffb020'}" stroke-width=".25" pointer-events="none"/>`);
    if (marker) o.push(`<circle cx="${f(marker[0])}" cy="${f(marker[1])}" r="2.4" fill="none" stroke="#ff4d4d" stroke-width=".35" stroke-dasharray=".6 .4" pointer-events="none"/>`);
    return o.join('');
  }
  function render() {
    if (el.hidden) return;
    const has = !!d;
    startEl.style.display = has ? 'none' : 'flex';
    svg.style.display = has ? 'block' : 'none';
    (el.querySelector('.pe-side') as HTMLElement).style.display = has ? 'flex' : 'none';
    el.querySelectorAll('[data-t]').forEach((bt) => bt.classList.toggle('on', (bt as HTMLElement).dataset.t === tool));
    el.querySelectorAll('[data-tab]').forEach((bt) => bt.classList.toggle('on', (bt as HTMLElement).dataset.tab === tab));
    (el.querySelector('[data-a="layer"]') as HTMLElement).textContent = layer ? 'Bottom copper' : 'Top copper';
    (el.querySelector('[data-a="layer"]') as HTMLElement).classList.toggle('on', layer === 1);
    (el.querySelector('[data-a="style"]') as HTMLElement).textContent = style === 'real' ? 'Realistic' : 'Layers';
    (el.querySelector('[data-a="side"]') as HTMLElement).textContent = side === 'top' ? 'Top view' : 'Bottom view';
    svg.classList.toggle('select', tool === 'select');
    if (!d) { status.textContent = ''; return; }
    if (!fitted) fit();
    const selIds = new Set<string>(sel?.kind === 'comp' && d.board.comps[sel.i] ? [d.board.comps[sel.i].part] : []);
    const mirror = side === 'bottom' ? ` transform="translate(${f(2 * d.board.x + d.board.w)} 0) scale(-1 1)"` : '';
    cam.innerHTML = pcbSvg(d.board, style, side, selIds) + `<g${mirror}>${overlay()}</g>`;
    cam.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
    const rn = ratsnest(d.board).length;
    status.innerHTML = `${d.board.w.toFixed(1)} × ${d.board.h.toFixed(1)} mm · ${d.board.comps.length} footprints · ${d.board.tracks.length} tracks · ${d.board.vias.length} vias · ${rn ? `<span class="pe-bad">${rn} connection${rn > 1 ? 's' : ''} to route</span>` : '<span class="pe-ok">all connections routed</span>'} · cursor ${cursor[0].toFixed(2)}, ${cursor[1].toFixed(2)} mm · tool: ${tool}${route ? ` · routing ${esc(net(route.net))} on ${route.layer ? 'bottom' : 'top'} (V = via, Esc = finish)` : ''}`;
    panel();
  }

  // ---------------------------------------------------------------- side panel
  function panel() {
    if (!d) return;
    const b = d.board;
    const h: string[] = [];
    const row = (label: string, input: string) => `<div class="row"><label>${label}</label>${input}</div>`;
    if (tab === 'select') {
      if (!sel) h.push(`<p>Click a footprint, pad, track or via. Drag a footprint to move it, <b>R</b> rotates, <b>Delete</b> removes.</p><p><b>Route</b>: click a pad, click corners (45°), finish on a pad of the same net. <b>V</b> drops a via and changes layer.</p>`);
      else if (sel.kind === 'comp') {
        const c = b.comps[sel.i];
        h.push(`<h4>Footprint ${esc(c.ref)}</h4>`, row('Designator', `<input data-f="ref" value="${esc(c.ref)}">`), row('Value', `<input data-f="value" value="${esc(c.value || '')}">`), `<div class="row"><label>${c.pads.length} pads · ${esc(c.name)}</label></div>`,
          `<div class="row"><button data-x="rotate">Rotate 90° (R)</button><button data-x="delete">Delete</button></div>`);
      } else if (sel.kind === 'pad') {
        const c = b.comps[sel.c], p = c.pads[sel.p];
        h.push(`<h4>Pad ${esc(c.ref)}.${esc(p.label)}</h4>`, row('Net', `<input data-f="net" value="${esc(p.net === null ? '' : net(p.net))}" placeholder="no net">`), `<p style="color:var(--muted)">Type a net name: pads with the same name are connected (the ratsnest shows what to route).</p>`,
          row('Pad size (mm)', `<input data-f="padr" type="number" step="0.1" value="${f(p.r * 2)}">`), row('Drill (mm)', `<input data-f="drill" type="number" step="0.05" value="${p.drill}">`));
      } else if (sel.kind === 'track') {
        const t = b.tracks[sel.i];
        const len = t.pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - t.pts[i][0], q[1] - t.pts[i][1]), 0);
        h.push(`<h4>Track · ${esc(net(t.net))}</h4>`, row('Width (mm)', `<input data-f="tw" type="number" step="0.05" value="${t.w}">`), row('Layer', `<select data-f="tl"><option value="0"${t.layer ? '' : ' selected'}>Top</option><option value="1"${t.layer ? ' selected' : ''}>Bottom</option></select>`), `<div class="row"><label>Length ${len.toFixed(2)} mm · ${t.pts.length - 1} segments</label></div>`, `<div class="row"><button data-x="delete">Delete track</button></div>`);
      } else if (sel.kind === 'via') h.push(`<h4>Via · ${esc(net(b.vias[sel.i].net))}</h4><p>0.9 mm pad, 0.3 mm drill, plated through both layers.</p><div class="row"><button data-x="delete">Delete via</button></div>`);
      else if (sel.kind === 'text') { const t = d.texts[sel.i]; h.push(`<h4>Silkscreen text</h4>`, row('Text', `<input data-f="tt" value="${esc(t.text)}">`), row('Size (mm)', `<input data-f="ts" type="number" step="0.1" value="${t.size}">`), `<div class="row"><button data-x="delete">Delete</button></div>`); }
      h.push(`<h4>Board</h4>`, row('Width (mm)', `<input data-f="bw" type="number" step="0.5" value="${f(b.w)}">`), row('Height (mm)', `<input data-f="bh" type="number" step="0.5" value="${f(b.h)}">`), row('Title', `<input data-f="title" value="${esc(b.title)}">`), row('Text to place', `<input data-f="textval" value="${esc(textValue)}">`));
    } else if (tab === 'library') {
      h.push('<p>Click a footprint to put it in the middle of the board, then drag it into place.</p>');
      for (const L of LIBRARY) h.push(`<button class="v" data-lib="${L.id}">${esc(L.name)}</button>`);
    } else if (tab === 'drc') {
      h.push(`<div class="row"><button data-x="drc">Run design-rule check</button></div>`);
      if (drcList) {
        const errs = drcList.filter((v) => v.severity === 'error').length, warns = drcList.length - errs;
        h.push(`<p>${drcList.length ? `<span class="pe-bad">${errs} error${errs === 1 ? '' : 's'}</span>, ${warns} warning${warns === 1 ? '' : 's'}` : '<span class="pe-ok">No errors: the board meets every rule.</span>'}</p>`);
        h.push(`<p style="color:var(--muted)">Checks: clearance, shorts, track width, drill, annular ring, hole spacing, copper to edge, mounting holes, unconnected nets, dangling tracks, acute angles.</p>`);
        drcList.slice(0, 200).forEach((v, i) => h.push(`<button class="v ${v.severity}" data-v="${i}">${v.severity === 'error' ? '✖' : '⚠'} ${esc(v.rule)}: ${esc(v.text)}</button>`));
      }
    } else if (tab === 'test') {
      const cmp = compareNetlist(b);
      h.push(`<h4>Netlist compare${d.fromCircuit ? ' (board vs circuit)' : ''}</h4><p>${cmp.nets} nets · ${cmp.opens ? `<span class="pe-bad">${cmp.opens} open</span>` : '<span class="pe-ok">no opens</span>'} · ${cmp.shorts ? `<span class="pe-bad">${cmp.shorts} short</span>` : '<span class="pe-ok">no shorts</span>'}</p>`);
      h.push(`<h4>Continuity probe</h4><p>Choose the <b>Probe</b> tool and click two pads.</p><p>${probeResult || ''}</p>`);
      h.push(`<h4>Current capacity (IPC-2221, outer layer, ${d.rules.copperOz} oz, ΔT ${d.rules.tempRise} °C)</h4><table><tr><th>Net</th><th>Length</th><th>Width</th><th>Max</th><th>Vias</th></tr>${netReport(b, d.rules).map((r) => `<tr><td>${esc(r.net)}</td><td>${r.length.toFixed(1)} mm</td><td>${Number.isFinite(r.minW) ? r.minW : '—'}</td><td>${r.maxA === null ? '—' : `${r.maxA.toFixed(2)} A`}</td><td>${r.vias}</td></tr>`).join('')}</table>`);
    } else if (tab === 'rules') {
      const R = d.rules;
      const n = (k: string, label: string, step = 0.05) => row(label, `<input data-rule="${k}" type="number" step="${step}" value="${(R as any)[k]}">`);
      h.push('<h4>Design rules (mm)</h4>', n('clearance', 'Clearance'), n('minTrack', 'Minimum track'), n('signalTrack', 'Signal track'), n('powerTrack', 'Power track'), n('minDrill', 'Minimum drill'), n('minAnnular', 'Minimum annular ring'), n('edgeClear', 'Copper to edge'), n('holeToHole', 'Hole to hole'), '<h4>Copper</h4>', n('copperOz', 'Copper weight (oz)', 0.5), n('tempRise', 'Temperature rise (°C)', 1), '<p style="color:var(--muted)">Defaults match common 2-layer prototype fabs (0.127 mm minimum; 0.2 mm used for margin).</p>');
    } else if (tab === 'out') {
      h.push('<h4>Manufacturing</h4>', '<button class="v" data-o="gerber">Gerber + drill (zip): copper, mask, silkscreen, outline, Excellon</button>', '<button class="v" data-o="bom">Bill of materials (CSV)</button>', '<button class="v" data-o="cpl">Pick &amp; place / centroid (CSV)</button>', '<h4>Testing</h4>', '<button class="v" data-o="ipc">IPC-D-356A netlist (bare-board electrical test)</button>', '<button class="v" data-o="tp">Test points per net (CSV)</button>', '<h4>Picture</h4>', '<button class="v" data-o="svg">Board picture (SVG)</button>', '<h4>Design</h4>', '<button class="v" data-o="reset">Start over (circuit board / blank)</button>');
    }
    body.innerHTML = h.join('');
  }
  body.addEventListener('change', (e) => {
    if (!d) return;
    const t = e.target as HTMLInputElement, k = t.dataset.f, r = t.dataset.rule;
    if (r) { edit(() => { (d!.rules as any)[r] = Number(t.value); }); return; }
    if (!k) return;
    const b = d.board;
    edit(() => {
      if (k === 'ref' && sel?.kind === 'comp') b.comps[sel.i].ref = t.value.trim() || b.comps[sel.i].ref;
      if (k === 'value' && sel?.kind === 'comp') b.comps[sel.i].value = t.value;
      if (k === 'net' && sel?.kind === 'pad') {
        const p = b.comps[sel.c].pads[sel.p], name = t.value.trim();
        if (!name) p.net = null;
        else { const found = [...b.nets].find(([, n]) => n === name); p.net = found ? found[0] : newNet(b, name); }
      }
      if (k === 'padr' && sel?.kind === 'pad') b.comps[sel.c].pads[sel.p].r = Math.max(0.3, Number(t.value) / 2);
      if (k === 'drill' && sel?.kind === 'pad') b.comps[sel.c].pads[sel.p].drill = Math.max(0.2, Number(t.value));
      if (k === 'tw' && sel?.kind === 'track') b.tracks[sel.i].w = Math.max(0.1, Number(t.value));
      if (k === 'tl' && sel?.kind === 'track') b.tracks[sel.i].layer = Number(t.value) as 0 | 1;
      if (k === 'tt' && sel?.kind === 'text') d!.texts[sel.i].text = t.value;
      if (k === 'ts' && sel?.kind === 'text') d!.texts[sel.i].size = Math.max(0.6, Number(t.value));
      if (k === 'bw') b.w = Math.max(10, Number(t.value));
      if (k === 'bh') b.h = Math.max(10, Number(t.value));
      if (k === 'title') b.title = t.value;
      if (k === 'textval') textValue = t.value;
    });
  });
  const download = (name: string, data: BlobPart, type: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500); };
  body.addEventListener('click', (e) => {
    if (!d) return;
    const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!btn) return;
    const b = d.board, base = (b.title || 'board').replace(/[^\w-]+/g, '_');
    if (btn.dataset.lib) { edit(() => { const c = placeFootprint(d!, btn.dataset.lib!, snap(b.x + b.w / 2), snap(b.y + b.h / 2)); if (c) sel = { kind: 'comp', i: b.comps.indexOf(c) }; }); tab = 'select'; tool = 'select'; render(); return; }
    if (btn.dataset.v) { const v = drcList![Number(btn.dataset.v)]; marker = v.at; zoomTo(v.at); render(); return; }
    const x = btn.dataset.x, o = btn.dataset.o;
    if (x === 'rotate') rotateSel();
    if (x === 'delete') deleteSel();
    if (x === 'drc') { drcList = fullDrc(b, d.rules); marker = null; render(); }
    if (o === 'gerber') { const errs = fullDrc(b, d.rules).filter((v) => v.severity === 'error'); download(`${base}-gerber.zip`, gerberZip(b, base), 'application/zip'); toast?.(errs.length ? `Gerber saved, but the DRC has ${errs.length} error(s): fix them before ordering.` : 'Gerber + drill files saved: upload the zip to a PCB factory.', errs.length ? 'warn' : undefined); }
    if (o === 'bom') download(`${base}-bom.csv`, bomCsv(b), 'text/csv');
    if (o === 'cpl') download(`${base}-pick-place.csv`, pickPlaceCsv(b), 'text/csv');
    if (o === 'ipc') download(`${base}.ipc`, ipc356(b, b.title), 'text/plain');
    if (o === 'tp') download(`${base}-test-points.csv`, testPointsCsv(b), 'text/csv');
    if (o === 'svg') { const pad = 4; download(`${base}-pcb.svg`, `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="${NS}" viewBox="${f(b.x - pad)} ${f(b.y - pad)} ${f(b.w + 2 * pad)} ${f(b.h + 2 * pad)}" width="${Math.round((b.w + 2 * pad) * 8)}" height="${Math.round((b.h + 2 * pad) * 8)}"><rect x="${f(b.x - pad)}" y="${f(b.y - pad)}" width="${f(b.w + 2 * pad)}" height="${f(b.h + 2 * pad)}" fill="#15181c"/>${pcbSvg(b, style, side)}</svg>`, 'image/svg+xml'); }
    if (o === 'reset') { d = null; store.mutate((st: any) => { delete st.pcbCustom; }, { reason: 'meta' }); render(); }
  });
  const zoomTo = (p: Pt) => { const r = svg.getBoundingClientRect(); view.k = Math.max(view.k, 12); view.x = r.width / 2 - p[0] * view.k; view.y = r.height / 2 - p[1] * view.k; };

  // ---------------------------------------------------------------- editing actions
  const rotateSel = () => { if (sel?.kind === 'comp') { const i = sel.i; edit(() => rotateC(d!.board.comps[i])); } };
  const deleteSel = () => {
    if (!d || !sel) return;
    const s = sel;
    edit(() => {
      const b = d!.board;
      if (s.kind === 'comp') b.comps.splice(s.i, 1);
      if (s.kind === 'track') b.tracks.splice(s.i, 1);
      if (s.kind === 'via') b.vias.splice(s.i, 1);
      if (s.kind === 'text') d!.texts.splice(s.i, 1);
    });
    sel = null; render();
  };
  /** The interactive router does not let a track run into copper of another net (as "highlight / block collisions"). */
  const blockedBy = (a: Pt, c: Pt) => (route && d && Math.hypot(c[0] - a[0], c[1] - a[1]) > 1e-6 ? segmentHits(d.board, a, c, route.w, route.layer, route.net, d.rules.clearance) : null);
  const hitPad = (t: Element | null) => { const a = t?.closest?.('[data-pad]')?.getAttribute('data-pad'); if (!a) return null; const [c, p] = a.split(':').map(Number); return { c, p }; };
  const finishRoute = () => {
    if (!route || !d) return;
    const r = route;
    route = null;
    if (r.pts.length >= 2) edit(() => d!.board.tracks.push({ net: r.net, layer: r.layer, pts: r.pts, w: r.w } as Track));
    else render();
  };
  const addVia = () => {
    if (!route || !d) return;
    const last = route.pts[route.pts.length - 1], r = route;
    edit(() => {
      if (r.pts.length >= 2) d!.board.tracks.push({ net: r.net, layer: r.layer, pts: [...r.pts], w: r.w } as Track);
      d!.board.vias.push({ x: last[0], y: last[1], net: r.net });
    });
    route = { net: r.net, pts: [last], layer: (1 - r.layer) as 0 | 1, w: r.w };
    layer = route.layer;
    render();
  };

  // ---------------------------------------------------------------- pointer
  let drag: { kind: 'pan' | 'comp' | 'corner' | 'text'; x: number; y: number; vx: number; vy: number; i?: number; corner?: string; last?: Pt; moved?: boolean } | null = null;
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const k = Math.min(200, Math.max(0.5, view.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    view = { k, x: mx - ((mx - view.x) / view.k) * k, y: my - ((my - view.y) / view.k) * k };
    render();
  }, { passive: false });
  svg.addEventListener('contextmenu', (e) => { e.preventDefault(); if (route) finishRoute(); });
  svg.addEventListener('pointerdown', (e) => {
    if (!d || e.button === 2) return;
    try { svg.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    const b = d.board, t = e.target as Element, p = toBoard(e), sp: Pt = [snap(p[0]), snap(p[1])];
    if (e.button === 1 || (tool === 'select' && !t.closest('[data-part],[data-track],[data-via],[data-text]'))) { drag = { kind: 'pan', x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; sel = tool === 'select' ? null : sel; render(); return; }
    if (tool === 'outline') { const c = t.closest('[data-corner]')?.getAttribute('data-corner'); if (c) { undo.push(JSON.stringify(saveDesign(d))); drag = { kind: 'corner', x: e.clientX, y: e.clientY, vx: 0, vy: 0, corner: c }; } else drag = { kind: 'pan', x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; return; }
    if (tool === 'select') {
      const pad = hitPad(t), tr = t.closest('[data-track]')?.getAttribute('data-track'), via = t.closest('[data-via]')?.getAttribute('data-via'), tx = t.closest('[data-text]')?.getAttribute('data-text');
      const cp = t.closest('[data-part]')?.getAttribute('data-part');
      if (tx !== null && tx !== undefined) { sel = { kind: 'text', i: Number(tx) }; undo.push(JSON.stringify(saveDesign(d))); drag = { kind: 'text', x: e.clientX, y: e.clientY, vx: 0, vy: 0, i: Number(tx), last: sp }; }
      else if (tr !== null && tr !== undefined) sel = { kind: 'track', i: Number(tr) };
      else if (via !== null && via !== undefined) sel = { kind: 'via', i: Number(via) };
      else if (pad && e.altKey) sel = { kind: 'pad', c: pad.c, p: pad.p };
      else if (cp) {
        const i = b.comps.findIndex((c) => c.part === cp);
        if (pad && !e.shiftKey && sel?.kind === 'comp' && sel.i === i) sel = { kind: 'pad', c: pad.c, p: pad.p };
        else sel = { kind: 'comp', i };
        undo.push(JSON.stringify(saveDesign(d)));
        drag = { kind: 'comp', x: e.clientX, y: e.clientY, vx: 0, vy: 0, i, last: sp, moved: false };
      }
      tab = 'select';
      render();
      return;
    }
    if (tool === 'route') {
      const pad = hitPad(t);
      const padObj: Pad | null = pad ? b.comps[pad.c].pads[pad.p] : null;
      const tr = t.closest('[data-track]')?.getAttribute('data-track'), via = t.closest('[data-via]')?.getAttribute('data-via');
      const hitNet = padObj ? padObj.net : tr != null ? b.tracks[Number(tr)].net : via != null ? b.vias[Number(via)].net : undefined;
      const at: Pt = padObj ? [padObj.x, padObj.y] : via != null ? [b.vias[Number(via)].x, b.vias[Number(via)].y] : sp;
      if (!route) {
        if (hitNet === undefined) { toast?.('Start a track on a pad, a via or a track.', 'warn'); return; }
        let n = hitNet;
        if (n === null && padObj) edit(() => { n = newNet(b); padObj.net = n; });
        route = { net: n as number, pts: [at], layer, w: trackWidth(n as number) };
        render();
        return;
      }
      const last = route.pts[route.pts.length - 1];
      if (padObj || tr != null || via != null) {
        // Finish on copper: same net (or a pad without a net, which joins it).
        if (hitNet !== null && hitNet !== undefined && hitNet !== route.net) { toast?.(`That is ${net(hitNet)}: joining it to ${net(route.net)} would be a short circuit.`, 'warn'); return; }
        const m = bend(last, at);
        const hitA = blockedBy(last, m) || blockedBy(m, at);
        if (hitA) { toast?.(`Blocked by ${hitA}: route around it (add corners) or change layer with V.`, 'warn'); return; }
        if (padObj && padObj.net === null) { const n = route.net; padObj.net = n; }
        route.pts.push(m, at);
        route.pts = route.pts.filter((q, i, a) => i === 0 || Math.hypot(q[0] - a[i - 1][0], q[1] - a[i - 1][1]) > 1e-6);
        finishRoute();
        return;
      }
      const m = bend(last, sp);
      const hitB = blockedBy(last, m) || blockedBy(m, sp);
      if (hitB) { toast?.(`Blocked by ${hitB}: route around it or change layer with V.`, 'warn'); return; }
      route.pts.push(m, sp);
      route.pts = route.pts.filter((q, i, a) => i === 0 || Math.hypot(q[0] - a[i - 1][0], q[1] - a[i - 1][1]) > 1e-6);
      render();
      return;
    }
    if (tool === 'via') {
      const tr = t.closest('[data-track]')?.getAttribute('data-track');
      edit(() => { const n = tr != null ? b.tracks[Number(tr)].net : newNet(b); b.vias.push({ x: sp[0], y: sp[1], net: n }); });
      return;
    }
    if (tool === 'text') { edit(() => d!.texts.push({ x: sp[0], y: sp[1], text: textValue || 'TEXT', size: 1.5 })); return; }
    if (tool === 'measure') { measure = measure.length === 1 ? [measure[0], p] : [p]; render(); return; }
    if (tool === 'probe') {
      const pad = hitPad(t);
      if (!pad) return;
      if (!probeA) { probeA = pad; probeResult = `First pad: ${esc(b.comps[pad.c].ref)}.${esc(b.comps[pad.c].pads[pad.p].label)}. Click the second pad.`; }
      else {
        const A = b.comps[probeA.c].pads[probeA.p], B = b.comps[pad.c].pads[pad.p];
        const r = probe(b, A, B, d.rules);
        probeResult = `${esc(b.comps[probeA.c].ref)}.${esc(A.label)} → ${esc(b.comps[pad.c].ref)}.${esc(B.label)}: ${r.connected ? `<span class="pe-ok">CONNECTED</span> · ${r.length.toFixed(2)} mm of track · ${(r.ohms * 1000).toFixed(1)} mΩ` : '<span class="pe-bad">OPEN (not connected)</span>'}`;
        probeA = null;
      }
      tab = 'test';
      render();
    }
  });
  svg.addEventListener('pointermove', (e) => {
    if (!d) return;
    const p = toBoard(e);
    cursor = [snap(p[0]), snap(p[1])];
    if (drag?.kind === 'pan') { view.x = drag.vx + e.clientX - drag.x; view.y = drag.vy + e.clientY - drag.y; render(); return; }
    if (drag?.kind === 'comp' && drag.last) {
      const dx = cursor[0] - drag.last[0], dy = cursor[1] - drag.last[1];
      if (dx || dy) { moveC(d.board.comps[drag.i!], dx, dy); drag.last = cursor; drag.moved = true; }
      render();
      return;
    }
    if (drag?.kind === 'text' && drag.last) { const t = d.texts[drag.i!]; t.x += cursor[0] - drag.last[0]; t.y += cursor[1] - drag.last[1]; drag.last = cursor; render(); return; }
    if (drag?.kind === 'corner') {
      const b = d.board, c = drag.corner!;
      if (c[0] === 'l') { const x1 = b.x + b.w; b.x = Math.min(cursor[0], x1 - 10); b.w = x1 - b.x; } else b.w = Math.max(10, cursor[0] - b.x);
      if (c[1] === 't') { const y1 = b.y + b.h; b.y = Math.min(cursor[1], y1 - 10); b.h = y1 - b.y; } else b.h = Math.max(10, cursor[1] - b.y);
      render();
      return;
    }
    if (route || tool === 'measure') render();
    else status.innerHTML = status.innerHTML.replace(/cursor [-\d.]+, [-\d.]+ mm/, `cursor ${cursor[0].toFixed(2)}, ${cursor[1].toFixed(2)} mm`);
  });
  svg.addEventListener('pointerup', () => {
    if (!d || !drag) { drag = null; return; }
    const k = drag.kind, moved = drag.moved;
    drag = null;
    if (k === 'comp' && !moved) undo.pop();
    if (k === 'comp' || k === 'corner' || k === 'text') { redo.length = 0; drcList = null; save(); render(); }
  });

  // ---------------------------------------------------------------- toolbar and keys
  el.querySelector('.pe-bar')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!btn) return;
    if (btn.dataset.t) { if (route) finishRoute(); tool = btn.dataset.t as Tool; measure = []; probeA = null; if (tool === 'probe') tab = 'test'; render(); return; }
    const a = btn.dataset.a;
    if (a === 'layer') { layer = (1 - layer) as 0 | 1; if (route) addVia(); render(); }
    if (a === 'autoroute' && d) { const before = d.board.tracks.length; edit(() => { autorouteMissing(d!); }); const left = ratsnest(d.board).length; toast?.(left ? `Autoroute added ${d.board.tracks.length - before} tracks; ${left} connection(s) could not be routed (move parts to make room).` : `Autoroute added ${d.board.tracks.length - before} tracks: every connection is routed.`, left ? 'warn' : undefined); }
    if (a === 'ripup' && d) edit(() => { d!.board.tracks = []; d!.board.vias = []; });
    if (a === 'undo') doUndo();
    if (a === 'redo') doRedo();
    if (a === 'style') { style = style === 'real' ? 'layers' : 'real'; render(); }
    if (a === 'side') { side = side === 'top' ? 'bottom' : 'top'; render(); }
    if (a === 'fit') { fitted = false; render(); }
  });
  (el.querySelector('[data-a="width"]') as HTMLSelectElement).addEventListener('change', (e) => { const v = (e.target as HTMLSelectElement).value; width = v === 'auto' ? 'auto' : Number(v); if (route) route.w = typeof width === 'number' ? width : trackWidth(route.net); });
  el.querySelector('.pe-tabs')!.addEventListener('click', (e) => { const k = (e.target as HTMLElement).closest('button')?.dataset.tab; if (k) { tab = k; if (k === 'drc' && d && !drcList) drcList = fullDrc(d.board, d.rules); render(); } });
  window.addEventListener('keydown', (e) => {
    if (el.hidden || !d) return;
    const tag = (document.activeElement as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    let used = true;
    if (mod && k === 'z') doUndo();
    else if (mod && (k === 'y' || (e.shiftKey && k === 'z'))) doRedo();
    else if (k === 'escape') { if (route) finishRoute(); else { sel = null; measure = []; marker = null; render(); } }
    else if (k === 'v' && route) addVia();
    else if (k === 'r' && sel?.kind === 'comp') rotateSel();
    else if ((k === 'delete' || k === 'backspace') && sel) deleteSel();
    else if (k === 'w') { tool = 'route'; render(); }
    else if (k === 's') { if (route) finishRoute(); tool = 'select'; render(); }
    else if (k === 'm') { tool = 'measure'; measure = []; render(); }
    else if (k === 'l') { layer = (1 - layer) as 0 | 1; if (route) addVia(); render(); }
    else if (k === 'f') { fitted = false; render(); }
    else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  new ResizeObserver(() => { if (!el.hidden) { if (!fitted) fit(); render(); } }).observe(svg);

  return {
    el,
    show() { el.hidden = false; load(); fitted = false; requestAnimationFrame(() => render()); },
    hide() { el.hidden = true; },
    refresh() { if (!el.hidden) render(); },
    get design() { return d; },
    start: startFrom,
    _debug: () => ({ tool, sel, route, layer }),
  };
}

export type { Comp };
export { cloneDesign };
