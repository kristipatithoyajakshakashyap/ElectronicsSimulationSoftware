// OpenBench entry point: creates the engine (store, derived world, 3D view, interaction, simulator), the
// persistent widgets (viewport, parts library, assistant, inspector, editor, serial monitor, schematic,
// breadboard diagram), one command registry, and mounts a workspace (Studio or Code) that places them.
import { UsbCables } from './render/usb-cables.ts';
import { EXAMPLES, exampleById, exampleProject } from './examples/list.ts';
import { robotComponents, armFrameParts } from './robots/components.ts';
import { ARM_KITS } from './robots/arm.ts';
import { Vector3, Box3, Raycaster } from 'three';
import { Store } from './core/store.ts';
import { World, displayName } from './core/world.ts';
import { loadAutosave, autosave, starterProject, serialDemoProject, downloadProject, pickProjectFile, normalizeProject } from './core/project-io.ts';
import { MAIN, codeForRun, fileById, freeName, mainName, template, validName } from './core/code-files.ts';
import { SceneView } from './render/scene.js';
import { View } from './render/view.js';
import { Markers } from './render/markers.js';
import { Labels } from './render/labels.js';
import { Controller } from './interact/controller.js';
import { Inspector } from './ui/Inspector.tsx';
import { toWiringPi } from './code/wiringpi.js';
import { createBenchPanel } from './ui/benchpanel.js';
import { netSignal } from './parts/catalog/audio.js';
import { buildPartsPanel } from './ui/palette.js';
import { createSchematic } from './ui/schematic.js';
import { createBreadboard2D } from './ui/breadboard2d.tsx';
import { createPcbView } from './pcb/PcbView.ts';
import { createPlayWidget } from './play/PlayView.tsx';
import { expandRobots } from './robots/expand.ts';
import { downloadBuildKit } from './ui/buildkit.js';
import { openPartsWindow } from './ui/PartsWindow.tsx';
import { buildCodePanel } from './ui/code-panel.tsx';
import { buildPropertiesPanel } from './ui/properties.tsx';
import { Gizmo } from './ui/gizmo.js';
import { icon } from './ui/icons.js';
import { generateSketch } from './code/generate.js';
import { generatePython } from './code/generate-py.js';
import { merge3 } from './code/merge.js';
import { runChecks } from './circuit/checks.ts';
import { Simulator } from './sim/simulator.ts';
import { KeyNav } from './interact/keynav.js';
import { PARTS, CATEGORIES, partPins } from './parts/registry.ts';
import { emptyProject } from './core/store.ts';
import * as cloud from './core/cloud.ts';
import { hub, loadWorkspace, WORKSPACE_KEY } from './app/app.ts';
import { mountWorkspace } from './shells/mount.tsx';

const $ = (sel) => document.querySelector(sel);
const div = (cls, id, html = '') => { const el = document.createElement('div'); if (cls) el.className = cls; if (id) el.id = id; el.innerHTML = html; return el; };

// New projects start empty and untitled; #demo=blink opens the blink demo circuit (used by the tests).
const demo = /(^|[#&])demo=blink/.test(location.hash);
const demoSerial = /(^|[#&])demo=serial/.test(location.hash);
const newProject = () => { const p = emptyProject(); p.name = 'Untitled'; return p; };
const store = new Store(normalizeProject(cloud.CLOUD ? emptyProject() : demo ? starterProject() : demoSerial ? exampleProject(exampleById('serial')) : (/(^|[#&])example=([\w-]+)/.exec(location.hash) && exampleById(/(^|[#&])example=([\w-]+)/.exec(location.hash)[2])) ? exampleProject(exampleById(/(^|[#&])example=([\w-]+)/.exec(location.hash)[2])) : (loadAutosave() || newProject())));
// Account defaults (code language …) once signed in; empty offline.
let userPrefs = {};
const world = new World(store);
/** The app object the workspaces see (assigned below, once the engine and widgets exist). */
let app = null;

// ---------- persistent widgets (placed by the workspace; parked here while no slot shows them) ----------
const parking = div('', 'widgets');
parking.hidden = true;
document.body.append(parking);
const viewportEl = div('', 'viewport', `
  <div class="mode-pill" id="mode-pill"></div>
  <canvas id="gizmo" width="168" height="168" title="Click an axis to look along it"></canvas>
  <div class="view-dock" id="view-dock"></div>
  <div id="tooltip" hidden></div>`);
parking.append(viewportEl);
const toastsEl = div('', 'toasts');
document.body.append(toastsEl);

const sceneView = new SceneView(viewportEl);
const view = new View(sceneView, store, world);
const usbCables = new UsbCables(sceneView.scene, view, store);   // boards plugged into a Raspberry Pi
sceneView.onFrame.add(() => usbCables.sync());   // cheap: rebuilds only when a linked board moves
const markers = new Markers(sceneView.scene);
const labels = new Labels(sceneView, view, store, world, viewportEl);
let checks = [];

// ---------- toasts & tooltip ----------
const tooltip = viewportEl.querySelector('#tooltip');
function toast(message, level = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${level}`;
  el.textContent = message;
  toastsEl.append(el);
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3700);
}

// The schematic and the 2D diagram see prebuilt robots as their real parts and wires (expandRobots).
let expVer = 0, expAt = -1, expState = null, expWorld = null;
store.subscribe(() => { expVer++; });
function expanded() {
  if (expAt !== expVer) {
    expState = expandRobots(store.state);
    expWorld = expState === store.state ? world : new World({ state: expState });
    expAt = expVer;
  }
  return { state: expState, world: expWorld };
}
const docStore = { get state() { return expanded().state; }, subscribe() {} };
const docWorld = new Proxy({}, { get(_, k) { const w = expanded().world; const v = w[k]; return typeof v === 'function' ? v.bind(w) : v; } });
/** A click on a part inside a prebuilt robot selects the robot. */
const outerSel = (sel) => (sel?.id && sel.id.includes('#') ? { kind: 'part', id: sel.id.split('#')[0] } : sel);
let schematic = null;   // created after the controller (see below)
const ui = {
  toast,
  onLiveFocus: (id) => { inspector.focusLive(id); app.reveal('inspector'); },
  // A selection shows its properties (not while a part being placed follows the mouse).
  onSelect: (sel) => { inspector.render(sel); if (sel && controller?.drag?.kind !== 'place') app.reveal('inspector'); app.changed(); schematic?.refresh(); breadboard?.refresh(); },
  onMode: (mode) => {
    const pill = viewportEl.querySelector('#mode-pill');
    pill.className = `mode-pill${mode === 'wire' ? ' wire' : ''}`;
    pill.innerHTML = mode === 'wire'
      ? '<b>WIRE</b> · click a pin or hole, then another. Click empty space to add a bend. Esc cancels.'
      : '<b>BUILD</b> · drag parts to move them · arrows pan, <b>C</b> camera · right-drag pans, wheel zooms';
    if (mode === 'select') markers.setHover(null);
    app?.changed();
  },
  onTooltip: (tip, mouse) => {
    if (!tip || !mouse) { tooltip.hidden = true; return; }
    tooltip.hidden = false;
    tooltip.replaceChildren();
    const t = document.createElement('strong');
    t.textContent = tip.title;
    tooltip.append(t);
    for (const line of tip.lines) {
      const d = document.createElement('div');
      d.textContent = line;
      tooltip.append(d);
    }
    const x = Math.min(mouse.x + 16, mouse.w - tooltip.offsetWidth - 8);
    const y = Math.min(mouse.y + 18, mouse.h - tooltip.offsetHeight - 8);
    tooltip.style.transform = `translate(${x}px, ${y}px)`;
  },
  onHoverPart: (id) => labels.setHover(id),
  onMarquee: (r) => {
    let m = $('#marquee');
    if (!r) { m?.remove(); return; }
    if (!m) { m = document.createElement('div'); m.id = 'marquee'; m.className = 'marquee'; viewportEl.append(m); }
    Object.assign(m.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
  },
  // Written straight into the status bar (many times a second while the mouse moves; no React render).
  onCursor: (p) => { const el = $('#st-xy'); if (el) el.innerHTML = p ? `X <b>${p.x.toFixed(1)}</b> Z <b>${p.z.toFixed(1)}</b>` : 'X — Z —'; },
};

const controller = new Controller({ sceneView, store, world, view, markers, ui });
// 2D schematic of the bench circuit, drawn live from the netlist.
const schematicEl = div('widget-host', 'schematic-host');
parking.append(schematicEl);
schematic = createSchematic({
  host: schematicEl, store: docStore, world: docWorld, toast: (m) => toast(m),
  getSelection: () => view.selection,
  onSelect: (sel) => controller.select(outerSel(sel)),
});
// Its Close button: back to the bench (Studio) or close the tab (Code).
schematic.onToggle = (open) => { if (!open) app.onViewClosed?.('schematic'); app.changed(); };
// 2D breadboard diagram: a flat top view of the bench with the real wire colours.
const breadboardEl = div('widget-host', 'breadboard-host');
parking.append(breadboardEl);
const breadboard = createBreadboard2D({
  host: breadboardEl, store: docStore, world: docWorld, toast,
  getSelection: () => view.selection,
  onSelect: (sel) => controller.select(outerSel(sel)),
  sim: () => sim,
});

// PCB: the circuit as a two-layer printed circuit board (autorouted), with Gerber export.
const pcbEl = div('widget-host', 'pcb-host');
parking.append(pcbEl);
const pcb = createPcbView({
  host: pcbEl, store: docStore, world: docWorld, toast, editStore: store,
  getSelection: () => view.selection,
  onSelect: (sel) => controller.select(outerSel(sel)),
});

// Play area: robots built on the bench are tested here with real physics (its own 3D world).
const play = createPlayWidget({
  store, world, sim: () => sim, toast: (m, l) => toast(m, l),
  onArena: (id) => store.mutate((st) => { st.arena = { ...(st.arena || {}), id }; }, { reason: 'meta', record: false }),
});
parking.append(play.el);

// ---------- simulation ----------
const sim = new Simulator({
  store, world, view, toast,
  onSerial: (s) => {
    codePanel.serialAppend(s);
    if (!app.serialUnread) { app.serialUnread = true; app.changed(); }
  },
  onError: (e) => {
    runFailed = true;
    // e.board: the program of another board (it stopped; the other boards keep running).
    app.codeError = { kind: e.kind, line: e.line, message: e.board ? `${e.board}: ${e.message}` : e.message, file: e.file || sim.fileAtStart || codeForRun(store.state).id };
    codePanel.setError(app.codeError);
    // Debugging: keep the Debug tab (call stack and variables at the error) in front.
    if (sim.debugger.paused?.reason === 'error') setTimeout(() => app.reveal('debug'), 0);
    app.output.push({ at: Date.now(), level: 'error', text: `${fileLabel(app.codeError.file)}:${e.line}  ${e.kind}: ${e.message}` });
    app.changed();
    toast(`${e.kind} on line ${e.line}: ${app.codeError.message}`, 'warn');
  },
  onState: () => onSimState(),
});
controller.sim = sim;

// ---------- debugger ----------
const dbg = sim.debugger;
const debugLog = [];
const logDebug = (text, kind = 'log') => { debugLog.push({ text, kind }); if (debugLog.length > 500) debugLog.splice(0, 100); app?.changed(); };
dbg.onLog = logDebug;
let lastPausedKey = '';
dbg.onChange = () => {
  codePanel.debugChanged();
  const p = dbg.paused;
  const key = p ? `${p.file}:${p.line}:${p.reason}` : '';
  if (p && key !== lastPausedKey) {
    // Show the paused line: open its file, show the Debug tab.
    if (app.openFile !== p.file) app.setOpenFile(p.file);
    app.reveal('debug');
    if (p.reason === 'error') logDebug(`Stopped on error at ${fileLabel(p.file)}:${p.line}: ${p.error}`, 'error');
    setTimeout(() => codePanel.debugChanged(), 0);
  }
  lastPausedKey = key;
  app?.changed();
};
const saveDebug = () => store.mutate((st) => { st.debug = dbg.toJSON(); }, { record: false, reason: 'meta' });
/** Breakpoint editor (right-click a line number, or ✎ in the list): condition, hit count, log message. */
function editBreakpoint(file, line, x, y) {
  document.querySelector('.bp-editor')?.remove();
  const bp = dbg.list(file).get(line) || { line, enabled: true };
  const el = document.createElement('form');
  el.className = 'bp-editor';
  el.innerHTML = `<b>Breakpoint · ${fileLabel(file)}:${line}</b>
    <label>Condition <input name="cond" placeholder="e.g. count > 10" /></label>
    <label>Hit count <input name="hit" type="number" min="0" placeholder="pause from the Nth hit" /></label>
    <label>Log message <input name="log" placeholder="value = {value} (logs, no pause)" /></label>
    <div class="bp-btns"><button type="button" data-a="remove">Remove</button><span class="sp"></span><button type="button" data-a="cancel">Cancel</button><button type="submit" class="primary">Save</button></div>`;
  el.style.left = `${Math.min(innerWidth - 320, Math.max(8, x))}px`;
  el.style.top = `${Math.min(innerHeight - 220, Math.max(8, y))}px`;
  el.cond.value = bp.cond || ''; el.hit.value = bp.hitCount || ''; el.log.value = bp.log || '';
  el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') el.remove(); });
  el.addEventListener('click', (e) => {
    const a = e.target.closest?.('[data-a]')?.dataset.a;
    if (a === 'cancel') el.remove();
    if (a === 'remove') { dbg.remove(file, line); saveDebug(); el.remove(); }
  });
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    dbg.set(file, { line, enabled: true, cond: el.cond.value.trim() || undefined, hitCount: +el.hit.value || undefined, log: el.log.value.trim() || undefined });
    saveDebug();
    el.remove();
  });
  document.body.append(el);
  el.cond.focus();
}
/** Debugging needs the hook on: on with any breakpoint / watchpoint, or while the Debug tab drives the run. */
function startDebugging() { dbg.enabled = true; if (!sim.running) runSim(); else app.changed(); }

// The final build: the circuit and code of the last run that worked (no code error, ran at least 1.5 s).
// The build kit and the parts list use it, so parts tried out and abandoned later are not in the guide.
let runFailed = false, wasRunning = false;
function recordFinalBuild() {
  if (runFailed || sim.t < 1500) return;
  const parts = structuredClone(store.state.parts);
  for (const p of Object.values(parts)) delete p.props.slots;   // recorded audio is not needed to build it
  const run = { text: sim.codeAtStart ?? codeForRun(store.state).text, lang: (fileById(store.state, sim.fileAtStart)?.lang) || (sim.fileAtStart && sim.fileAtStart !== MAIN ? 'cpp' : store.state.code.lang || 'cpp'), file: sim.fileAtStart || MAIN };
  const snap = { at: Date.now(), name: store.state.name, parts, wires: structuredClone(store.state.wires), code: run, activeBoard: store.state.activeBoard };
  store.mutate((st) => { st.finalBuild = snap; }, { record: false, reason: 'meta' });
}

function runSim() {
  runFailed = false;
  app.codeError = null;
  sim.unlockAudio();   // inside the Run click / F5 key: the browser allows sound from here on
  controller.cancel();
  codePanel.setError(null);
  codePanel.serialClear();
  if (sim.start()) {
    app.output.push({ at: Date.now(), level: 'info', text: `Running ${fileLabel(sim.fileAtStart)} on ${world.circuitDescription().board?.name || 'the board'}` });
    for (const c of sim.companions) app.output.push({ at: Date.now(), level: 'info', text: `Running ${fileLabel(c.fileAtStart)} on ${c.label}` });
    if (checks.some((c) => c.level === 'error')) toast('Running, but the circuit checks found a problem. See the circuit assistant.', 'warn');
  }
  app.changed();
}
window.addEventListener('openbench:robot-components', (e) => { if (app) app.run('robot.components', e.detail); });
window.addEventListener('openbench:arm-autowire', (e) => { if (app) app.run('arm.autowire', e.detail); });
// Examples tab: open an example / show its step-by-step doc.
window.addEventListener('openbench:example', (e) => { if (app) app.run('example.load', e.detail); });
window.addEventListener('openbench:doc', (e) => { if (app) { app.pendingDoc = e.detail; app.reveal('docs'); app.changed(); } });
// Properties › New program for this board: show the new file.
window.addEventListener('openbench:open-file', (e) => { if (app) app.setOpenFile(e.detail); });
function toggleRun() { if (sim.running) sim.stop(); else runSim(); }
// Any click or key while running wakes the audio if the browser suspended it (tab switch, power saving).
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => { if (sim.running) sim.unlockAudio(); }, { capture: true });
function restartSim() { if (sim.running) runSim(); }

function onSimState() {
  const running = sim.running;
  if (wasRunning && !running) recordFinalBuild();
  wasRunning = running;
  document.body.classList.toggle('running', running);
  sceneView.setContinuous('sim', running);
  controller.onRunState(running);
  inspector.setRunning(running);
  play.area.setActive(running);
  updateReadings();
  sceneView.invalidate();
  codePanel.refresh();
  breadboard.refresh();
  app.changed();
}

let readTick = 0;
sceneView.onFrame.add((dt) => {
  if (!sim.running || sim.manual) return;   // manual: automated tests step time themselves
  if (sim.lockstep) { if ((readTick += dt) > 0.25) { readTick = 0; updateReadings(); breadboard.live(); } return; }   // the Play area runs the code in step with its physics
  sim.advance(dt * 1000);
  if (!sim.running) return;
  if ((readTick += dt) > 0.25) { readTick = 0; updateReadings(); breadboard.live(); }
});

/** Live readings shown on the bench tags (current, voltage, angle, temperature …). */
function updateReadings() {
  const map = new Map();
  if (sim.running && labels.prefs.readings) for (const [id, p] of Object.entries(store.state.parts)) {
    if (PARTS[p.type].mcu) continue;   // boards: their pins tell the story; keep the tag short
    const lines = sim.partInfo(id);
    if (lines.length) map.set(id, lines);
  }
  labels.setReadings(map);
}

// ---------- parts library ----------
const partsEl = document.createElement('section');
partsEl.className = 'panel';
partsEl.id = 'parts-panel';
parking.append(partsEl);
const partsPanel = buildPartsPanel(partsEl, {
  onPick: (type, props) => { app.reveal('bench'); controller.startPlace(type, props ? { props } : {}); },
  onDragStart: (type, event, props) => controller.startPlace(type, { viaDrag: true, event, ...(props ? { props } : {}) }),
});

// ---------- appearance & bench preferences ----------
const sel = () => view.selection;
const partSelected = () => sel()?.kind === 'part';
const partsSelected = () => sel()?.kind === 'part' || sel()?.kind === 'multi';
const PIN_MODES = { auto: 'Pin names on boards and modules when zoomed in, and on the selected part', all: 'Pin names on every part', off: 'No pin names' };
const TAG_MODES = { hover: 'Part labels on the hovered and selected part', all: 'Part labels on every part (overlapping ones hidden)', off: 'No part labels' };
// Bench options (see-through, collision), remembered in this browser.
const BENCH_KEY = 'openbench.bench';
// Appearance: UI theme, part style, isometric camera and current-flow animation.
const APPEAR_KEY = 'openbench.appearance';
const appearance = { theme: 'dark', style: 'realistic', iso: false, flow: true, bench: {} };
try { Object.assign(appearance, JSON.parse(localStorage.getItem(APPEAR_KEY) || '{}')); } catch { /* storage unavailable */ }
function setAppearance(k, v) {
  appearance[k] = v;
  try { localStorage.setItem(APPEAR_KEY, JSON.stringify(appearance)); } catch { /* storage unavailable */ }
  if (cloud.CLOUD && ['theme', 'style', 'bench'].includes(k)) cloud.savePrefs({ theme: appearance.theme, style: appearance.style, bench: appearance.bench || {} });
  applyAppearance();
  app.changed();
}
let benchPanel = null;
/** Both workspaces follow the theme: Studio graphite / warm paper, Code Palenight / Material Lighter. */
const effectiveTheme = () => appearance.theme;
function applyAppearance() {
  const theme = effectiveTheme();
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.ws = app.workspace;
  sceneView.setTheme(theme);
  sceneView.setBench(appearance.bench || {}, theme);
  benchPanel?.refresh();
  sceneView.setIllustrated(appearance.style === 'illustrated');
  sceneView.setIsometric(appearance.iso);
  view.flowEnabled = appearance.flow;
  view.flowTheme = theme;
  if (!appearance.flow) view.clearFlow();
  sceneView.invalidate();
  breadboard?.refresh();
}

const benchPrefs = { xray: false, collision: true };
try { Object.assign(benchPrefs, JSON.parse(localStorage.getItem(BENCH_KEY) || '{}')); } catch { /* storage unavailable */ }
function setBenchPref(k, v) {
  benchPrefs[k] = v;
  try { localStorage.setItem(BENCH_KEY, JSON.stringify(benchPrefs)); } catch { /* storage unavailable */ }
  applyBenchPrefs();
  if (k === 'xray') toast(v ? 'See-through on: components are glass, amber rings mark the holes their legs are in.' : 'See-through off.');
  if (k === 'collision') toast(v ? 'Collision on: parts are solid.' : 'Collision off: parts can overlap (legs still need free holes).');
  app.changed();
}
function applyBenchPrefs() {
  view.setXray(benchPrefs.xray);
  controller.physics.enabled = benchPrefs.collision;
  updateLegMarkers();
}
/** Amber rings on every occupied hole while see-through is on. */
function updateLegMarkers() {
  if (!benchPrefs.xray) { markers.setLegs([]); return; }
  const pts = [];
  for (const sock of world.leadIn.values()) { const s = world.socketByKey.get(sock); if (s) pts.push(s); }
  markers.setLegs(pts);
  sceneView.invalidate();
}

// ---------- view dock + gizmo (inside the viewport) ----------
viewportEl.querySelector('#view-dock').innerHTML = `
  <button data-view="home" title="Home view">${icon('viewIso', 16)}</button>
  <button data-view="top" title="Top view">${icon('viewTop', 16)}</button>
  <button data-view="front" title="Front view">${icon('viewFront', 16)}</button>
  <button data-view="right" title="Right view">${icon('viewRight', 16)}</button>
  <span class="sepv"></span>
  <button id="vd-fit" title="Fit everything">${icon('fit', 16)}</button>
  <span class="sepv"></span>
  <button id="vd-out" title="Zoom out">${icon('minus', 16)}</button>
  <button id="vd-in" title="Zoom in">${icon('plus', 16)}</button>
  <span class="sepv"></span>
  <button id="vd-nav" class="nav-toggle" title="Arrow keys: pan the view or turn the camera (press C to switch)"></button>`;
viewportEl.querySelectorAll('#view-dock [data-view]').forEach((b) => b.addEventListener('click', () => sceneView.setView(b.dataset.view)));
viewportEl.querySelector('#vd-fit').addEventListener('click', () => fitAll());
viewportEl.querySelector('#vd-out').addEventListener('click', () => sceneView.zoom(1.3));
viewportEl.querySelector('#vd-in').addEventListener('click', () => sceneView.zoom(1 / 1.3));
new Gizmo(viewportEl.querySelector('#gizmo'), sceneView);

// Arrow keys pan the view; C switches them to orbiting the camera and back.
const keyNav = new KeyNav(sceneView, { onMode: (mode) => showNavMode(mode, true) });
function showNavMode(mode, announce = false) {
  const cam = mode === 'orbit';
  const b = viewportEl.querySelector('#vd-nav');
  b.classList.toggle('on', cam);
  b.innerHTML = `${icon(cam ? 'rotate' : 'move', 15)}<span>${cam ? 'Camera' : 'Pan'}</span><kbd>C</kbd>`;
  app.navMode = mode;
  app.changed();
  if (announce) toast(cam ? 'Camera mode: arrows turn and tilt the camera. Press C to go back to panning.' : 'Pan mode: arrows move the view across the bench. Press C to turn the camera.');
}
viewportEl.querySelector('#vd-nav').addEventListener('click', () => keyNav.setMode(keyNav.mode === 'pan' ? 'orbit' : 'pan'));

function fitAll(ms = 450) {
  const box = new Box3().setFromObject(view.root);
  if (box.isEmpty()) box.set(new Vector3(-100, 0, -60), new Vector3(100, 10, 60));
  sceneView.fitBox(box, { dir: [0, 0.84, 0.54], ms });
}
function fitSelection() {
  const g = partSelected() && view.partGroup(sel().id);
  if (g) sceneView.fitBox(new Box3().setFromObject(g).expandByScalar(15));
}
function toggleFocus() {
  document.body.classList.toggle('focus');
  app.changed();
}

// ---------- assistant + inspector ----------
const props = buildPropertiesPanel({
  onCheckClick: (c) => {
    if (c.partId && store.state.parts[c.partId]) {
      app.reveal('bench');
      controller.select({ kind: 'part', id: c.partId });
      fitSelection();
    }
    showCheckPins(c);
  },
  onCheckHover: (c) => showCheckPins(c),
});
parking.append(props.assistantEl, props.inspectorWidget);
/** Green rings on the part legs and board pins a check talks about (hover or click a card). */
function showCheckPins(c) {
  const pts = [];
  for (const h of c?.pins || []) {
    if (!h || !store.state.parts[h.part]) continue;
    let pin = h.pin;
    if (!pin && h.net) pin = partPins(store.state.parts[h.part].type).list.find((q) => (q.net || q.id) === h.net)?.id;
    if (!pin) continue;
    try { const p = world.pinWorld(h.part, pin); if (p) pts.push(p); } catch { /* pin gone */ }
  }
  markers.setTargets(pts, true);
  sceneView.invalidate();
}

// ---------- circuit assistant: wiring checks + problems reported while running ----------
const RUN_ERROR = /damage|short|burn|destroy|too much|above its|exceed|backwards/i;
function runMessages() {
  return [...(sim.messages?.values() || [])].map((m) => {
    const cut = m.msg.search(/[.:]\s/);
    return {
      key: `run:${m.key}`, level: 'run', runLevel: RUN_ERROR.test(m.msg) ? 'error' : 'warning',
      title: cut > 0 ? m.msg.slice(0, cut) : m.msg, detail: cut > 0 ? m.msg.slice(cut + 2) : 'Seen while the simulation ran.',
      steps: [], partId: m.partId,
    };
  });
}
function refreshChecks({ announce = false } = {}) {
  const next = [...runChecks(world.circuitDescription()), ...runMessages()];
  if (announce) {
    const now = new Set(next.map((c) => c.key));
    // Only real problems get a "Fixed" note (not a part that simply got plugged in or wired up).
    const fixed = checks.filter((c) => (c.level === 'error' || c.level === 'warning') && !now.has(c.key) && !/^(unplugged|open|idle|wire|sig|power):/.test(c.key));
    if (fixed.length) toast(`Fixed: ${fixed[0].title}${fixed.length > 1 ? ` (and ${fixed.length - 1} more)` : ''}`);
  }
  checks = next;
  props.setChecks(checks);
  app.checks = checks;
  app.changed();
}
const inspector = new Inspector(props.inspectorEl, { store, controller, toast });

// ---------- code files + editor ----------
function regenerate() {
  store.mutate((st) => { st.code.auto = true; }, { reason: 'code' });
  syncCode();
  codePanel.refresh();
  toast('Code regenerated from the circuit.');
}
const isPi = () => world.circuitDescription().board?.mcu === 'bcm2711';
/** Shown name of a code file ('main' = the generated sketch). */
function fileLabel(id) {
  if (!id || id === MAIN) return mainName(store.state.code.lang, isPi());
  return fileById(store.state, id)?.name || id;
}
function openFileData() {
  const id = app ? app.openFile : MAIN;   // the editor is built before the app object
  const f = id === MAIN ? null : fileById(store.state, id);
  return f;
}
const codePanel = buildCodePanel({
  debug: {
    breakpoints: (file) => dbg.list(file),
    toggle: (file, line) => { dbg.toggle(file, line); saveDebug(); },
    edit: (file, line, at) => editBreakpoint(file, line, at.x, at.y),
    shift: (file, from, delta) => { dbg.shift(file, from, delta); saveDebug(); },
    paused: () => (dbg.paused ? { file: dbg.paused.file, line: dbg.paused.line, error: dbg.paused.reason === 'error' } : null),
    hover: (word) => {
      const p = dbg.paused;
      if (!p?.interp) return null;
      const f = p.frames[p.frames.length - 1];
      try { return p.interp.show(p.interp.evalText(word, f?.env)); } catch { return null; }
    },
  },
  getCode: () => {
    const board = world.circuitDescription().board;
    const f = openFileData();
    const runId = codeForRun(store.state).id;
    const restart = sim.running && codeForRun(store.state).text !== sim.codeAtStart;
    const file = { id: f ? f.id : MAIN, name: fileLabel(f ? f.id : MAIN), main: !f, run: (f ? f.id : MAIN) === runId };
    if (f) return { text: f.text, auto: false, lang: f.lang, langs: [f.lang], flavor: flavorOf(board), restart, file };
    return { ...store.state.code, lang: store.state.code.lang || 'cpp', langs: board?.langs || ['cpp'], flavor: flavorOf(board), restart, file };
  },
  onLang: (lang) => {
    store.mutate((st) => switchLang(st.code, lang), { reason: 'code' });
    syncCode();
    codePanel.refresh();
    toast(lang === 'python' ? 'Python selected. Your C++ code is kept; switch back any time.' : `C++ (${flavorOf(world.circuitDescription().board) === 'rpi' ? 'wiringPi' : 'Arduino'}) selected. Your Python program is kept; switch back any time.`);
  },
  onSerialSend: (text) => { if (sim.running) sim.sendSerial(text); else toast('Run the simulation to send serial data.', 'warn'); },
  onRestart: () => restartSim(),
  onSetRun: () => app.run('code.setRun'),
  onReveal: (what) => app.reveal(what),
  onCursor: (line, col) => { app.cursor = { line, col }; app.changed(); },
  onKeyboard: (on) => setKeyboard(on),
  onEdit: (text) => {
    const f = openFileData();
    if (f) {
      if (text === f.text) return;
      store.mutate((st) => { const g = fileById(st, f.id); if (g) g.text = text; }, { record: false, reason: 'code' });
      return;
    }
    if (text === store.state.code.text) return;
    store.mutate((st) => {
      if (st.code.auto) st.code.base = st.code.text;
      st.code.text = text;
      st.code.auto = false;
    }, { record: false, reason: 'code' });
    // Wiring may have changed while the user was typing: merge it in now.
    if (store.state.code.stale) { syncCode(); codePanel.refresh(); }
  },
  onRegenerate: () => regenerate(),
  toast,
});
parking.append(codePanel.editorEl, codePanel.serialEl);

function flavorOf(board) { return board?.mcu === 'bcm2711' ? 'rpi' : 'micropython'; }

/** Change the code language, keeping the other language's text (and its edited/auto state) to switch back to. */
function switchLang(code, lang) {
  const cur = code.lang || 'cpp';
  if (cur === lang) return;
  code.other ||= {};
  code.other[cur] = { text: code.text, auto: code.auto, base: code.base };
  const saved = code.other[lang];
  code.lang = lang;
  if (saved && !saved.auto) Object.assign(code, { text: saved.text, auto: false, base: saved.base });
  else code.auto = true;
}

/** Keep the generated sketch in step with the wiring (only while auto-update is on). */
function syncCode() {
  const code = store.state.code;
  const desc = world.circuitDescription();
  // A board that cannot run the current language (e.g. a Raspberry Pi 4 and C++) switches it.
  const langs = desc.board?.langs;
  if (langs && !langs.includes(code.lang || 'cpp')) switchLang(code, langs[0]);
  // A newly placed board starts in its primary language (Python for every Raspberry Pi, C++ for Arduino-style
  // boards) while the code is still auto-generated; the C++ / Python switch then changes it freely.
  // A project opened from a file just records its board (its saved language stays); an empty bench
  // records "no board", so the first board placed on it switches to that board's primary language.
  const mcuNow = desc.board?.mcu ?? null;
  // Every Raspberry Pi product (Pi 3 / 4 / 5 / Zero / 400 and the Pico family) is Python-first.
  const primary = /^rpi/.test(desc.board?.type || '') && langs?.includes('python') ? 'python' : userPrefs.lang && langs?.includes(userPrefs.lang) ? userPrefs.lang : langs?.[0];
  if (code.boardMcu === undefined) {
    code.boardMcu = mcuNow;
    // Untouched generated code of a project opened on a Raspberry Pi starts in Python.
    if (primary === 'python' && code.auto && code.lang !== 'python') switchLang(code, 'python');
  } else if (mcuNow !== code.boardMcu) {
    code.boardMcu = mcuNow;
    if (mcuNow && code.auto && primary && primary !== (code.lang || 'cpp')) switchLang(code, primary);
  }
  const pi = desc.board?.mcu === 'bcm2711';
  // A prebuilt robot is wired inside: its own starter program replaces the code generated from the wiring.
  const robot = desc.board && PARTS[desc.board.type]?.starterCode ? store.state.parts[desc.board.id] : null;
  const generated = robot ? PARTS[robot.type].starterCode(robot.props, code.lang || 'cpp') : code.lang === 'python' ? generatePython(desc, flavorOf(desc.board)) : pi ? toWiringPi(generateSketch(desc)) : generateSketch(desc);
  if (code.auto) {
    code.text = generated;
    code.base = generated;
    code.stale = false;
  } else if (generated !== code.base) {
    // Edited code: merge the wiring change into the user's text (never while they are typing in it).
    if (codePanel?.isEditing?.() && app?.openFile === MAIN) { code.stale = true; return; }
    const r = merge3(code.base, code.text, generated);
    if (r.conflicts) {
      code.stale = true;
      code.conflicts = r.conflicts;
    } else {
      const changed = r.text !== code.text;
      code.text = r.text;
      code.base = generated;
      code.stale = false;
      code.conflicts = 0;
      if (changed) toast('Code updated for the new wiring — your own edits were kept.');
    }
  } else {
    code.stale = false;
    code.conflicts = 0;
  }
}

/** A small dialog for file names (new file, rename). Resolves to the text, or null on cancel. */
function askName(title, value, okLabel = 'OK') {
  let d = $('#name-dialog');
  if (!d) {
    d = document.createElement('dialog');
    d.id = 'name-dialog';
    d.className = 'name-dialog';
    d.innerHTML = '<form method="dialog"><h3></h3><input type="text" spellcheck="false" maxlength="48"><p class="hint"></p><div class="row"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="ok"></button></div></form>';
    document.body.append(d);
  }
  d.querySelector('h3').textContent = title;
  d.querySelector('.hint').textContent = 'Letters, numbers, - and _. The extension is added for you.';
  d.querySelector('button[value=ok]').textContent = okLabel;
  const input = d.querySelector('input');
  input.value = value;
  d.showModal();
  input.select();
  return new Promise((resolve) => { d.onclose = () => resolve(d.returnValue === 'ok' ? input.value.trim() : null); });
}

/** Compile a code file without running it: errors go to Problems / Output and the editor. */
function verifyFile(id = app.openFile) {
  const st = store.state;
  const f = id === MAIN ? null : fileById(st, id);
  const code = f ? f.text : st.code.text, lang = f ? f.lang : st.code.lang || 'cpp';
  const name = fileLabel(id);
  const e = sim.verify(code, lang);
  app.verifyErrors = app.verifyErrors.filter((v) => v.file !== id);
  if (e) {
    app.verifyErrors.push({ file: id, line: e.line, kind: e.kind, message: e.message });
    app.output.push({ at: Date.now(), level: 'error', text: `${name}:${e.line}  ${e.kind}: ${e.message}` });
    if (!sim.running) { app.codeError = { kind: e.kind, line: e.line, message: e.message, file: id }; codePanel.setError(app.codeError); }
    toast(`${name}: ${e.kind} on line ${e.line}: ${e.message}`, 'warn');
  } else {
    app.output.push({ at: Date.now(), level: 'ok', text: `${name}: compiled without errors for ${world.circuitDescription().board?.name || 'the board'} (${lang === 'python' ? 'Python' : 'C++'}).` });
    if (app.codeError?.file === id && !sim.running) { app.codeError = null; codePanel.setError(null); }
    toast(`${name} compiles without errors.`);
  }
  app.changed();
  return !e;
}

// ---------- commands (menus, tool pill, palette and shortcuts all run these) ----------
function exportCode() {
  const id = app.openFile;
  const f = id === MAIN ? null : fileById(store.state, id);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([f ? f.text : store.state.code.text], { type: 'text/plain' }));
  a.download = f ? f.name : `${slug(store.state.name)}.${store.state.code.lang === 'python' ? 'py' : isPi() ? 'cpp' : 'ino'}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const C = (id, label, group, run, extra = {}) => ({ id, label, group, run, ...extra });
const commandList = [
  // File
  C('file.new', 'New project', 'File', () => {
    if (cloud.CLOUD) { location.href = '/app'; return; }
    controller.cancel();
    store.load(normalizeProject(newProject()));
    app.openFile = MAIN;
    controller.select(null);
    fitAll();
    toast('Started a new project. Undo (Ctrl+Z) brings the previous one back.');
  }, { icon: 'plus' }),
  C('example.serial', 'Example: Arduino button → Raspberry Pi LED (serial)', 'File', () => app.run('example.load', 'serial'), { icon: 'file', title: 'Two boards talking over serial: Arduino C++ and Raspberry Pi Python' }),
  C('example.browse', 'Examples…', 'File', () => app.reveal('examples'), { icon: 'apps', title: 'Ready-made projects to open and learn from' }),
  C('example.load', 'Open example', 'File', (id) => {
    const e = exampleById(typeof id === 'string' ? id : '');
    if (!e) return;
    if (sim.running) sim.stop();
    controller.cancel();
    store.load(normalizeProject(exampleProject(e)));
    app.openFile = MAIN;
    controller.select(null);
    fitAll();
    if (e.arena) play.setArena?.(e.arena);
    toast(`${e.title}: ${e.tryIt} Undo (Ctrl+Z) brings your previous project back.`);
  }, { icon: 'file', hidden: () => true }),
  C('arm.autowire', 'Wire the arm to an Uno and load its program', 'Edit', (id) => {
    const fr = store.state.parts[typeof id === 'string' ? id : ''];
    if (!fr || !ARM_KITS[fr.type]) return;
    const r = armFrameParts(fr.type, fr.props, fr.x, fr.z, store.state.name || 'Robot arm');
    if ('error' in r) { toast(r.error, 'warn'); return; }
    if (sim.running) sim.stop();
    const b = r.build.p;
    const frameInBuild = Object.values(b.parts).find((q) => q.type === fr.type).id;
    store.mutate((st) => {
      const map = new Map([[frameInBuild, fr.id]]);
      for (const q of Object.values(b.parts)) if (q.id !== frameInBuild) map.set(q.id, `p${st.nextId++}`);
      // Wires already on the arm's connectors are replaced by the new ones.
      for (const [wid, w] of Object.entries(st.wires)) if (w.a.part === fr.id || w.b.part === fr.id) delete st.wires[wid];
      for (const q of Object.values(b.parts)) if (q.id !== frameInBuild) st.parts[map.get(q.id)] = { ...q, id: map.get(q.id) };
      for (const w of Object.values(b.wires)) { const nid = `w${st.nextId++}`; st.wires[nid] = { ...w, id: nid, a: { ...w.a, part: map.get(w.a.part) }, b: { ...w.b, part: map.get(w.b.part) } }; }
      st.activeBoard = map.get(r.board);
      st.code = { ...st.code, text: b.code.text, lang: 'cpp', auto: false, base: '' };
      st.runFile = 'main';
    });
    controller.select(null);
    fitAll();
    toast('An Uno and a servo battery are wired to the arm, with the pick-and-place program for this exact arm. Press Run, then open the Play area (Pick & place).');
  }, { icon: 'wire', hidden: () => true }),
  C('robot.components', 'Break the robot into components', 'Edit', (id) => {
    const p = store.state.parts[typeof id === 'string' ? id : ''];
    if (!p) return;
    const r = robotComponents(p.type, p.props, p.x, p.z, '', store.state.code.lang === 'python' ? 'python' : 'cpp');
    if ('error' in r) { toast(r.error, 'warn'); return; }
    if (sim.running) sim.stop();
    const b = r.build.p;
    const wasActive = !store.state.activeBoard || store.state.activeBoard === p.id || !Object.values(store.state.parts).some((q) => q.id !== p.id && PARTS[q.type].mcu);
    store.mutate((st) => {
      // New ids after the project's own, so nothing clashes.
      const map = new Map();
      for (const id of Object.keys(b.parts)) map.set(id, `p${st.nextId++}`);
      delete st.parts[p.id];
      for (const [wid, w] of Object.entries(st.wires)) if (w.a.part === p.id || w.b.part === p.id) delete st.wires[wid];
      for (const q of Object.values(b.parts)) { const nid = map.get(q.id); st.parts[nid] = { ...q, id: nid, props: { ...q.props, ...(q.props.usbTo ? { usbTo: map.get(q.props.usbTo) || q.props.usbTo } : {}) } }; }
      for (const w of Object.values(b.wires)) { const nid = `w${st.nextId++}`; st.wires[nid] = { ...w, id: nid, a: { ...w.a, part: map.get(w.a.part) }, b: { ...w.b, part: map.get(w.b.part) } }; }
      if (wasActive) {
        st.activeBoard = map.get(r.board);
        st.code = { ...st.code, text: b.code.text, lang: b.code.lang, auto: false, base: '' };
        st.runFile = 'main';
      }
    });
    controller.select(null);
    fitAll();
    toast(`The robot is now its separate components on the frame, wired as before${wasActive ? ' with the same program' : ''}. Click any part to change it; the Play area still runs it.`);
  }, { icon: 'layers', hidden: () => true }),
  C('file.open', 'Open project file…', 'File', async () => {
    try {
      if (cloud.CLOUD) {
        const p = await cloud.createProject(normalizeProject(await pickProjectFile()));
        location.href = `/app?project=${p.id}`;
        return;
      }
      store.load(normalizeProject(await pickProjectFile()));
      app.openFile = MAIN;
      controller.select(null);
      fitAll();
      toast('Project opened.');
    } catch (e) { toast(e.message, 'warn'); }
  }, { icon: 'upload' }),
  C('file.save', 'Save project file', 'File', () => downloadProject(store.state, slug(store.state.name)), { icon: 'save', keys: 'Ctrl+S' }),
  C('file.copy', 'Save a copy to My projects', 'File', async () => {
    try {
      const p = await cloud.createProject({ ...structuredClone(store.state), name: `${store.state.name} (copy)` }, await sceneView.snapshot(480, 300, { box: new Box3().setFromObject(view.root) }));
      toast(`Saved a copy: “${p.name}”. It is in My projects.`);
    } catch (e) { toast(e.message, 'warn'); }
  }, { icon: 'copy', hidden: () => !cloud.CLOUD }),
  C('file.projects', 'My projects', 'File', () => { location.href = '/profile'; }, { icon: 'cube', hidden: () => !cloud.CLOUD }),
  C('file.kit', 'Download build kit (.zip)', 'File', (cur) => buildKit(cur), { icon: 'download', title: 'Everything to build it for real: schematic, step-by-step wiring guide, parts list with prices, code, KiCad netlist' }),
  C('file.parts', 'Parts & cost', 'File', () => openPartsWindow(kitCtx()), { icon: 'file', title: 'Parts list with prices and the total cost' }),
  C('file.exportCode', 'Download the open code file', 'File', () => exportCode(), { icon: 'download' }),
  C('account.settings', 'Account settings', 'File', () => { location.href = '/profile#settings'; }, { hidden: () => !cloud.CLOUD }),
  C('account.logout', 'Log out', 'File', async () => { try { await cloud.logout(); } finally { location.href = '/'; } }, { hidden: () => !cloud.CLOUD }),
  // Edit
  C('edit.undo', 'Undo', 'Edit', () => controller.undo(), { icon: 'undo', keys: 'Ctrl+Z', enabled: () => store.undoStack.length > 0 }),
  C('edit.redo', 'Redo', 'Edit', () => controller.redo(), { icon: 'redo', keys: 'Ctrl+Y', enabled: () => store.redoStack.length > 0 }),
  C('edit.selectAll', 'Select all parts and wires', 'Edit', () => controller.selectAll(), { icon: 'cursor', keys: 'Ctrl+A' }),
  C('edit.rotate', 'Rotate 90°', 'Edit', () => controller.rotateSelection(), { icon: 'rotate', keys: 'R', enabled: partsSelected }),
  C('edit.duplicate', 'Duplicate', 'Edit', () => controller.duplicateSelection(), { icon: 'copy', keys: 'Ctrl+D', enabled: partSelected }),
  C('edit.delete', 'Delete', 'Edit', () => controller.deleteSelection(), { icon: 'trash', keys: 'Del', enabled: () => !!sel() }),
  C('edit.straighten', 'Straighten wire', 'Edit', () => { store.mutate((st) => { st.wires[sel().id].waypoints = []; }); view.refreshHighlight(); },
    { icon: 'straighten', title: 'Remove the bend points of the selected wire', enabled: () => sel()?.kind === 'wire' && store.state.wires[sel().id]?.waypoints.length > 0 }),
  C('edit.clearSelection', 'Clear selection', 'Edit', () => controller.select(null), { keys: 'Esc', enabled: () => !!sel() }),
  // Bench tools
  C('bench.select', 'Select / move', 'Bench', () => controller.setMode('select'), { icon: 'cursor', keys: 'V', active: () => controller.mode === 'select' }),
  C('bench.wire', 'Wire', 'Bench', () => controller.setMode('wire'), { icon: 'wire', keys: 'W', title: 'Draw wires: click a pin, then another', active: () => controller.mode === 'wire' }),
  C('bench.xray', 'See-through', 'Bench', () => setBenchPref('xray', !benchPrefs.xray), { icon: 'xray', keys: 'X', title: 'Look through parts to the holes their legs are in', active: () => benchPrefs.xray }),
  C('bench.collision', 'Collision', 'Bench', () => setBenchPref('collision', !benchPrefs.collision), { icon: 'collide', title: 'Solid parts: boards and components cannot pass through each other', active: () => benchPrefs.collision }),
  C('bench.mat', 'Bench mat & background…', 'Bench', () => { app.reveal('bench'); benchPanel.toggle(); app.changed(); }, { icon: 'layers', title: 'Work mat: cutting mat, ESD, engineering grid … colours, grid, rulers and background', active: () => !!benchPanel?.open }),
  C('bench.searchParts', 'Search parts', 'Bench', () => { app.reveal('parts'); setTimeout(() => partsPanel.focusSearch(), 0); }, { icon: 'search' }),
  // View
  C('view.bench', 'Show 3D bench', 'View', () => app.reveal('bench'), { icon: 'cube' }),
  C('view.breadboard', 'Show 2D breadboard diagram', 'View', () => app.reveal('breadboard'), { icon: 'breadboard' }),
  C('view.pcb', 'Show the PCB (printed circuit board)', 'View', () => app.reveal('pcb'), { icon: 'chip' }),
  C('view.play', 'Show Play area (test robots with physics)', 'View', () => app.reveal('play'), { icon: 'arena' }),
  C('view.playFullscreen', 'Play area full screen', 'View', () => { app.reveal('play'); setTimeout(() => play.area.fullscreen(), 60); }, { icon: 'maximize' }),
  C('view.schematic', 'Show schematic', 'View', () => app.reveal('schematic'), { icon: 'schematic', title: 'The 2D schematic of how everything on the bench is connected' }),
  C('view.home', 'Camera: home', 'View', () => { app.reveal('bench'); sceneView.setView('home'); }, { icon: 'viewIso' }),
  C('view.top', 'Camera: top', 'View', () => { app.reveal('bench'); sceneView.setView('top'); }, { icon: 'viewTop' }),
  C('view.front', 'Camera: front', 'View', () => { app.reveal('bench'); sceneView.setView('front'); }, { icon: 'viewFront' }),
  C('view.right', 'Camera: right', 'View', () => { app.reveal('bench'); sceneView.setView('right'); }, { icon: 'viewRight' }),
  C('view.fit', 'Fit all', 'View', () => { app.reveal('bench'); fitAll(); }, { icon: 'fit' }),
  C('view.fitSelection', 'Fit selection', 'View', () => { app.reveal('bench'); fitSelection(); }, { icon: 'fit', enabled: partSelected }),
  C('view.shadows', 'Shadows', 'View', () => { sceneView.key.castShadow = !sceneView.key.castShadow; sceneView.invalidate(); app.changed(); }, { icon: 'shadow', active: () => sceneView.key.castShadow }),
  C('view.labels', 'Part labels: Hover → All → Off', 'View', () => { const order = ['hover', 'all', 'off']; const next = order[(order.indexOf(labels.prefs.tags) + 1) % 3]; labels.setPref('tags', next); toast(TAG_MODES[next]); app.changed(); },
    { icon: 'tag', title: 'Part names and values on the bench (R1 · 220 Ω): on hover / selection, on every part, or off', active: () => labels.prefs.tags !== 'off' }),
  C('view.pins', 'Pin names: Auto → All → Off', 'View', () => { const order = ['auto', 'all', 'off']; const next = order[(order.indexOf(labels.prefs.pins) + 1) % 3]; labels.setPref('pins', next); toast(PIN_MODES[next]); app.changed(); },
    { icon: 'pin', active: () => labels.prefs.pins !== 'off' }),
  C('view.readings', 'Live readings', 'View', () => { labels.setPref('readings', !labels.prefs.readings); updateReadings(); app.changed(); }, { icon: 'gauge', title: 'Live voltage / current / sensor readings on the parts while running', active: () => labels.prefs.readings }),
  C('view.callouts', 'Callouts', 'View', () => { labels.setPref('callouts', !labels.prefs.callouts); app.changed(); }, { icon: 'tag', title: 'Cards with leader lines naming each part on the bench', active: () => !!labels.prefs.callouts }),
  C('view.iso', 'Isometric camera', 'View', () => setAppearance('iso', !appearance.iso), { icon: 'viewIso', active: () => appearance.iso }),
  C('view.flow', 'Current flow animation', 'View', () => setAppearance('flow', !appearance.flow), { icon: 'wire', active: () => appearance.flow }),
  C('view.theme', 'Theme: dark / light', 'View', (v) => setAppearance('theme', typeof v === 'string' ? v : appearance.theme === 'dark' ? 'light' : 'dark'), { icon: 'sun', active: () => appearance.theme === 'light' }),
  C('view.style', 'Parts: realistic / illustrated', 'View', (v) => setAppearance('style', typeof v === 'string' ? v : appearance.style === 'realistic' ? 'illustrated' : 'realistic'), { icon: 'eye', active: () => appearance.style === 'illustrated' }),
  C('view.focus', 'Focus the bench (hide side panels)', 'View', () => toggleFocus(), { icon: 'maximize', keys: 'F', active: () => document.body.classList.contains('focus') }),
  C('view.workspace', 'Switch workspace: Studio / Code', 'View', (w) => app.setWorkspace(typeof w === 'string' ? w : app.workspace === 'code' ? 'studio' : 'code'), { icon: 'apps' }),
  C('view.serial', 'Serial Monitor', 'View', () => app.reveal('serial'), { icon: 'keyboard' }),
  C('view.problems', 'Problems', 'View', () => app.reveal('problems'), { icon: 'alert' }),
  C('view.output', 'Output', 'View', () => app.reveal('output'), { icon: 'info' }),
  C('view.palette', 'Command palette', 'View', () => app.openPalette?.(), { icon: 'search', keys: 'Ctrl+Shift+P' }),
  // Run
  C('run.toggle', 'Run / stop', 'Run', () => toggleRun(), { icon: 'play', keys: 'F5' }),
  C('run.start', 'Run', 'Run', () => runSim(), { icon: 'play', title: 'Upload the run target and power the circuit (F5)', enabled: () => !sim.running }),
  C('run.stop', 'Stop', 'Run', () => sim.stop(), { icon: 'stop', enabled: () => sim.running }),
  C('run.restart', 'Restart', 'Run', () => restartSim(), { icon: 'rotate', title: 'Reset the board and run again', enabled: () => sim.running }),
  C('debug.start', 'Start debugging', 'Run', () => startDebugging(), { icon: 'bug', title: 'Run with the debugger: breakpoints, stepping, variables (F5 continues when paused)', enabled: () => !sim.running }),
  C('debug.continue', 'Continue', 'Run', () => dbg.resume(), { icon: 'play', keys: 'F5', enabled: () => !!dbg.paused && dbg.paused.reason !== 'error' }),
  C('debug.pause', 'Pause', 'Run', () => { dbg.requestPause(); }, { icon: 'stop', keys: 'F6', enabled: () => sim.running && !dbg.paused }),
  C('debug.over', 'Step over', 'Run', () => dbg.step('over'), { icon: 'play', keys: 'F10', enabled: () => !!dbg.paused && dbg.paused.reason !== 'error' }),
  C('debug.into', 'Step into', 'Run', () => dbg.step('into'), { icon: 'play', keys: 'F11', enabled: () => !!dbg.paused && dbg.paused.reason !== 'error' }),
  C('debug.out', 'Step out', 'Run', () => dbg.step('out'), { icon: 'play', keys: 'Shift+F11', enabled: () => !!dbg.paused && dbg.paused.reason !== 'error' }),
  C('debug.restart', 'Restart debugging', 'Run', () => { dbg.enabled = true; runSim(); }, { icon: 'rotate', keys: 'Ctrl+Shift+F5', enabled: () => sim.running || !!dbg.paused }),
  C('debug.stop', 'Stop debugging', 'Run', () => { sim.stop(); dbg.resume(); }, { icon: 'stop', keys: 'Shift+F5', enabled: () => sim.running || !!dbg.paused }),
  C('debug.toggleBreakpoint', 'Toggle breakpoint', 'Run', () => { dbg.toggle(app.openFile || MAIN, app.cursor?.line || 1); saveDebug(); }, { icon: 'bug', keys: 'F9' }),
  C('debug.showPaused', 'Show the paused line', 'Run', () => { const p = dbg.paused; if (p) { app.setOpenFile(p.file); app.reveal('code'); setTimeout(() => codePanel.jumpTo(p.line), 0); } }, { icon: 'file', hidden: () => true }),
  C('debug.showLine', 'Show a line', 'Run', (a) => { if (!a) return; app.setOpenFile(a.file); app.reveal('code'); setTimeout(() => codePanel.jumpTo(a.line), 0); }, { icon: 'file', hidden: () => true }),
  C('debug.editBreakpoint', 'Edit breakpoint', 'Run', (a) => a && editBreakpoint(a.file, a.line, a.x, a.y), { icon: 'bug', hidden: () => true }),
  C('debug.save', 'Save debugger settings', 'Run', () => { saveDebug(); app.changed(); }, { icon: 'bug', hidden: () => true }),
  C('view.browser', 'Web browser', 'View', (u) => { if (typeof u === 'string') app.browserPending = u; app.reveal('browser'); app.changed(); }, { icon: 'globe', title: 'Browse the web servers of the boards on the simulated network' }),
  C('view.iot', 'IoT dashboard & network', 'View', () => app.reveal('iot'), { icon: 'wifi', title: 'Dashboard bound to MQTT topics, MQTT explorer, WiFi networks and devices' }),
  C('view.ros', 'ROS 2 panel', 'View', () => app.reveal('ros'), { icon: 'ros', title: 'ROS 2 graph, topics, /rosout, ros2 terminal, teleop and Nav2 goals' }),
  C('view.debug', 'Debug panel', 'View', () => app.reveal('debug'), { icon: 'bug', title: 'Breakpoints, stepping, variables, watches and the pin timeline' }),
  C('run.keyboard', 'Keyboard → board (use the PC keyboard as input)', 'Run', () => setKeyboard(!app.keyboardOn), { icon: 'keyboard', active: () => !!app.keyboardOn }),
  C('run.verify', 'Verify (compile without running)', 'Run', (id) => verifyFile(typeof id === 'string' ? id : app.openFile), { icon: 'check', keys: 'Ctrl+Shift+B' }),
  // Code files
  C('code.new', 'New code file…', 'Code', async (copyFrom) => {
    const pi = isPi();
    const lang = store.state.code.lang === 'python' ? 'python' : 'cpp';
    const ext = lang === 'python' ? 'py' : pi ? 'cpp' : 'ino';
    const suggested = freeName(store.state, lang === 'python' ? 'program' : 'sketch', ext, [fileLabel(MAIN)]);
    const raw = await askName(copyFrom ? 'Duplicate code file' : 'New code file', suggested.replace(/\.\w+$/, ''), 'Create');
    if (raw === null) return;
    const name = validName(raw, lang);
    if (!name) { toast('Use letters, numbers, spaces, - or _ for file names.', 'warn'); return; }
    if ([fileLabel(MAIN), ...(store.state.codeFiles || []).map((f) => f.name)].some((n) => n.toLowerCase() === name.toLowerCase())) { toast(`There is already a file called ${name}.`, 'warn'); return; }
    const src = typeof copyFrom === 'string' ? (copyFrom === MAIN ? { text: store.state.code.text, lang: store.state.code.lang || 'cpp' } : fileById(store.state, copyFrom)) : null;
    const id = `f${Date.now().toString(36)}`;
    store.mutate((st) => { st.codeFiles = [...(st.codeFiles || []), { id, name, lang: src?.lang || lang, text: src ? src.text : template(lang, pi) }]; }, { reason: 'code' });
    app.setOpenFile(id);
    toast(`${name} created. Write your program, Verify it, then “Set as run target” to run it.`);
  }, { icon: 'plus', title: 'Write another program for the same circuit' }),
  C('code.duplicate', 'Duplicate code file', 'Code', (id) => app.run('code.new', typeof id === 'string' ? id : app.openFile), { icon: 'copy' }),
  C('code.rename', 'Rename code file…', 'Code', async (id) => {
    const fid = typeof id === 'string' ? id : app.openFile;
    const f = fileById(store.state, fid);
    if (!f) { toast('The generated sketch is named after the board and language; duplicate it to get a file you can rename.', 'warn'); return; }
    const raw = await askName('Rename code file', f.name.replace(/\.\w+$/, ''), 'Rename');
    if (raw === null) return;
    const name = validName(raw, f.lang);
    if (!name) { toast('Use letters, numbers, spaces, - or _ for file names.', 'warn'); return; }
    store.mutate((st) => { const g = fileById(st, fid); if (g) g.name = name; }, { reason: 'code' });
    app.changed();
  }, { icon: 'file', enabled: () => app.openFile !== MAIN }),
  C('code.delete', 'Delete code file', 'Code', (id) => {
    const fid = typeof id === 'string' ? id : app.openFile;
    const f = fileById(store.state, fid);
    if (!f) return;
    store.mutate((st) => {
      st.codeFiles = (st.codeFiles || []).filter((g) => g.id !== fid);
      if (st.runFile === fid) st.runFile = MAIN;
    }, { reason: 'code' });
    if (app.openFile === fid) app.setOpenFile(MAIN);
    app.verifyErrors = app.verifyErrors.filter((v) => v.file !== fid);
    toast(`${f.name} deleted. Undo (Ctrl+Z) brings it back.`);
  }, { icon: 'trash', enabled: () => app.openFile !== MAIN }),
  C('code.setRun', 'Set as run target', 'Code', (id) => {
    const fid = typeof id === 'string' ? id : app.openFile;
    store.mutate((st) => { st.runFile = fid; }, { reason: 'code' });
    codePanel.refresh();
    toast(`Run now uploads ${fileLabel(fid)}.`);
    app.changed();
  }, { icon: 'play' }),
  C('code.runThis', 'Run this file', 'Code', (id) => {
    const fid = typeof id === 'string' ? id : app.openFile;
    if (store.state.runFile !== fid) store.mutate((st) => { st.runFile = fid; }, { reason: 'code' });
    runSim();
  }, { icon: 'play' }),
  C('code.open', 'Open code file', 'Code', (id) => app.setOpenFile(typeof id === 'string' ? id : MAIN), { icon: 'file', hidden: () => true }),
  C('code.regenerate', 'Regenerate the sketch from the circuit', 'Code', () => regenerate(), { icon: 'rotate' }),
  C('code.lang', 'Code language: C++ / Python', 'Code', (l) => {
    const langs = world.circuitDescription().board?.langs || ['cpp'];
    const next = typeof l === 'string' ? l : langs.find((x) => x !== (store.state.code.lang || 'cpp'));
    if (next && langs.includes(next)) { store.mutate((st) => switchLang(st.code, next), { reason: 'code' }); syncCode(); codePanel.refresh(); }
  }, { icon: 'python', enabled: () => (world.circuitDescription().board?.langs || []).length > 1 }),
  // Help
  C('help.tour', 'Take the tour', 'Help', () => app.openTour?.(), { icon: 'play', title: 'A short guided tour of the workspace' }),
  C('help.shortcuts', 'Keyboard shortcuts', 'Help', () => $('#shortcuts').classList.add('open'), { icon: 'keyboard', keys: '?' }),
];

// ---------- the app object the workspaces use ----------
const h = hub();
app = Object.assign(h, {
  store, world, sim, controller, sceneView, view, schematic, breadboard, pcb, play, partsPanel, codePanel, inspector,
  cloud: cloud.CLOUD,
  user: null,
  workspace: loadWorkspace(),
  commands: new Map(commandList.map((c) => [c.id, c])),
  run(id, arg) {
    const c = app.commands.get(id);
    if (!c) { console.warn('unknown command', id); return; }
    if (c.enabled && !c.enabled()) return;
    c.run(arg);
    app.changed();
  },
  widget(id) {
    return { viewport: viewportEl, parts: partsEl, assistant: props.assistantEl, inspector: props.inspectorWidget, editor: codePanel.editorEl, serial: codePanel.serialEl, schematic: schematicEl, breadboard: breadboardEl, pcb: pcbEl, play: play.el }[id];
  },
  park(el) { parking.append(el); },
  reveal(what) { app.onReveal?.(what); },
  onReveal: null,
  onViewClosed: null,
  openPalette: null,
  openTour: null,
  saveState: 'saved',
  checks: [],
  output: [{ at: Date.now(), level: 'info', text: 'OpenBench ready.' }],
  codeError: null,
  verifyErrors: [],
  serialUnread: false,
  debugLog,
  playArea: () => play.area,
  cursor: { line: 1, col: 1 },
  navMode: 'pan',
  problems() {
    const list = [];
    for (const c of app.checks) {
      const err = c.level === 'error' || (c.level === 'run' && c.runLevel === 'error');
      const warn = c.level === 'warning' || (c.level === 'run' && c.runLevel !== 'error');
      if (err || warn) list.push({ key: c.key, level: err ? 'error' : 'warning', source: 'circuit', title: c.title, detail: c.detail, partId: c.partId, check: c });
    }
    if (app.codeError) list.unshift({ key: 'code', level: 'error', source: 'code', title: `${app.codeError.kind}: ${app.codeError.message}`, file: app.codeError.file, line: app.codeError.line });
    for (const v of app.verifyErrors) if (!(app.codeError && app.codeError.file === v.file && app.codeError.line === v.line)) list.push({ key: `verify:${v.file}`, level: 'error', source: 'verify', title: `${v.kind}: ${v.message}`, file: v.file, line: v.line });
    return list;
  },
  /** Problems counted in the status bar: wiring errors (and errors seen while running) + code errors. */
  problemCount() { return app.problems().filter((p) => p.level === 'error').length; },
  files() {
    return [{ id: MAIN, name: fileLabel(MAIN), lang: store.state.code.lang || 'cpp', text: store.state.code.text, main: true, auto: store.state.code.auto },
      ...(store.state.codeFiles || []).map((f) => ({ ...f, main: false }))];
  },
  openFile: MAIN,
  /** Show a code file in the editor; quiet: the workspace already shows it (no reveal). */
  setOpenFile(id, quiet = false) {
    if (id !== MAIN && !fileById(store.state, id)) id = MAIN;
    const same = app.openFile === id;
    app.openFile = id;
    if (!same) { codePanel.refresh(); codePanel.setError(app.codeError); }
    if (!quiet) app.reveal('code');
    app.changed();
  },
  runFile: () => codeForRun(store.state).id,
  fileName: (id) => fileLabel(id),
  /** Jump to a problem: select the part, or open the code file at the line. */
  goTo(p) {
    if (p.file) { app.setOpenFile(p.file); setTimeout(() => codePanel.jumpTo(p.line || 1), 0); return; }
    if (p.check) props && app.reveal('bench');
    if (p.partId && store.state.parts[p.partId]) { controller.select({ kind: 'part', id: p.partId }); fitSelection(); }
    if (p.check) showCheckPins(p.check);
  },
  setWorkspace(w) {
    if (w === app.workspace) return;
    app.workspace = w;
    try { localStorage.setItem(WORKSPACE_KEY, w); } catch { /* storage off */ }
    if (cloud.CLOUD) cloud.savePrefs({ ui: w });
    if (new URLSearchParams(location.search).has('ui')) { const u = new URL(location.href); u.searchParams.delete('ui'); history.replaceState(null, '', u); }
    applyAppearance();
    mountWorkspace(app);
    app.changed();
    requestAnimationFrame(() => sceneView.resize?.());
  },
  setProjectName(name) { store.mutate((st) => { st.name = name.trim() || 'Untitled circuit'; }, { reason: 'meta' }); },
  appearance, benchPrefs, labels, keyNav, fitAll, toast,
  selectionText() {
    const { parts, wires } = store.state;
    const s = view.selection;
    if (s?.kind === 'part' && parts[s.id]) return `${displayName(parts[s.id])}`;
    if (s?.kind === 'wire' && wires[s.id]) return `${wires[s.id].color} wire`;
    if (s?.kind === 'multi') return `${s.parts.length} part${s.parts.length === 1 ? '' : 's'}, ${s.wires.length} wire${s.wires.length === 1 ? '' : 's'}`;
    return '';
  },
  partsList() {
    return Object.values(store.state.parts).map((p) => ({ id: p.id, name: displayName(p), type: p.type, category: PARTS[p.type]?.category || '' }));
  },
  searchParts: (q) => partsPanel.search(q),
});

// ---------- keyboard → code ----------
// While on, the PC keyboard is an input device of the running program, as in the real world: characters go
// to the board's Serial (what a serial terminal sends), held keys are visible to Python's keyboard module.
// Bench shortcuts are paused; Esc or the toggle turns it off. Typing in the editor or a field is not captured.
const KEY_NAMES = { ' ': 'space', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'enter', Escape: 'esc', Backspace: 'backspace', Tab: 'tab', Shift: 'shift', Control: 'ctrl', Alt: 'alt' };
const keyName = (k) => KEY_NAMES[k] || (k.length === 1 ? k.toLowerCase() : k.toLowerCase());
const ANSI = { ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', ArrowRight: '\x1b[C', ArrowLeft: '\x1b[D', Enter: '\n', Backspace: '\b', Tab: '\t' };
function setKeyboard(on) {
  app.keyboardOn = on;
  if (!on) sim.keys.clear();
  codePanel.setKeyboard(on);
  document.body.classList.toggle('kbd-on', on);
  if (on) toast(sim.running ? 'Keyboard → board on: your keys go to the running code. Esc stops.' : 'Keyboard → board on. Run the code, then press keys. Esc stops.');
  app.changed();
}
const typingTarget = (t) => !!t?.closest?.('input, textarea, select, [contenteditable]');
window.addEventListener('keydown', (e) => {
  if (!app?.keyboardOn || typingTarget(e.target) || e.ctrlKey || e.metaKey) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setKeyboard(false); return; }
  if (e.key === 'F5') return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (!e.repeat) sim.keyInput(keyName(e.key), true);
  const ch = e.key.length === 1 ? e.key : ANSI[e.key];
  if (ch && sim.running) sim.sendSerial(ch);
}, { capture: true });
window.addEventListener('keyup', (e) => {
  if (!app?.keyboardOn) return;
  sim.keyInput(keyName(e.key), false);
  if (!typingTarget(e.target)) e.stopImmediatePropagation();
}, { capture: true });
window.addEventListener('blur', () => sim.keys.clear());

// ---------- shortcuts ----------
$('#shortcuts').innerHTML = `<div class="modal" role="dialog" aria-label="Keyboard shortcuts"><h3>Keyboard shortcuts</h3><table>
  ${[['Arrow keys', 'Pan the view (or turn the camera in Camera mode)'], ['C', 'Switch arrows between Pan and Camera'], ['Shift + arrows', 'Move or turn faster'],
    ['F5', 'Run / stop the simulation'], ['Ctrl + Shift + B', 'Verify the open code file'], ['Ctrl + Shift + P', 'Command palette'], ['F', 'Focus the bench (hide side panels)'], ['X', 'See-through components (show where legs plug in)'], ['V', 'Build / select mode'], ['W', 'Wire mode'], ['R', 'Rotate selection 90°'], ['Ctrl + D', 'Duplicate selection'], ['Delete', 'Delete selection'], ['Ctrl + A', 'Select all parts and wires'], ['Shift + click', 'Add or remove a part / wire from the selection'], ['Shift + drag (empty space)', 'Box-select parts'],
    ['Esc', 'Cancel placing or wiring'], ['Ctrl + Z / Ctrl + Y', 'Undo / redo'], ['Ctrl + S', 'Save project file'], ['Ctrl + K', 'Search everything (commands, parts, examples, docs)'], ['F9', 'Toggle a breakpoint on the cursor line'], ['F10 / F11 / Shift + F11', 'Step over / into / out (paused)'], ['F6', 'Pause the running program'],
    ['Ctrl + P', 'Open a file (Code workspace)'], ['Ctrl + B / Ctrl + J', 'Side bar / bottom panel (Code workspace)'],
    ['Left-drag (empty space)', 'Orbit the camera'], ['Right-drag', 'Pan'], ['Wheel', 'Zoom'], ['Double-click a wire', 'Add a bend point']]
    .map(([k, v]) => `<tr><td><kbd>${k}</kbd></td><td>${v}</td></tr>`).join('')}
  </table><div class="foot"><button class="btn" id="sc-close">Close</button></div></div>`;
$('#shortcuts').addEventListener('click', (e) => { if (e.target.id === 'shortcuts' || e.target.id === 'sc-close') $('#shortcuts').classList.remove('open'); });
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  // Work everywhere (also from the editor): run, save, verify, palette.
  if (e.key === 'F5' || e.key === 'F6' || e.key === 'F9' || e.key === 'F10' || e.key === 'F11') {
    e.preventDefault();
    const p = dbg.paused;
    if (e.key === 'F5' && mod && e.shiftKey) app.run('debug.restart');
    else if (e.key === 'F5' && e.shiftKey) app.run('debug.stop');
    else if (e.key === 'F5') { if (p && p.reason !== 'error') dbg.resume(); else toggleRun(); }
    else if (e.key === 'F6') app.run('debug.pause');
    else if (e.key === 'F9') app.run('debug.toggleBreakpoint');
    else if (e.key === 'F10') app.run('debug.over');
    else if (e.key === 'F11') app.run(e.shiftKey ? 'debug.out' : 'debug.into');
    return;
  }
  if (mod && !e.shiftKey && k === 's') { e.preventDefault(); app.run('file.save'); return; }
  if (mod && e.shiftKey && k === 'b') { e.preventDefault(); app.run('run.verify'); return; }
  if (mod && e.shiftKey && k === 'p') { e.preventDefault(); app.run('view.palette'); return; }
  if (e.target.closest?.('input, textarea, select')) return;
  // Ctrl+K: search everything (commands, files, parts, examples, docs): handled by the workspace shell.
  if (e.key === '?') app.run('help.shortcuts');
  else if (k === 'f' && !mod && !e.altKey) toggleFocus();
  else if (k === 'x' && !mod && !e.altKey) setBenchPref('xray', !benchPrefs.xray);
  else if (e.key === 'Escape') $('#shortcuts').classList.remove('open');
});

// ---------- store wiring ----------
let saveTimer = null;
dbg.load(store.state.debug);
store.subscribe((reason) => {
  if (reason === 'load') { dbg.load(store.state.debug); codePanel.debugChanged(); }
  if (reason !== 'code' && reason !== 'meta') {
    world.update();
    view.sync();
    usbCables.sync();
    updateLegMarkers();
    sceneView.invalidate();
    syncCode();
    // A change to the circuit may resolve what the last run reported: forget it (it comes back if not).
    if (reason !== 'drag') sim.clearMessages();
    refreshChecks({ announce: reason !== 'drag' && reason !== 'load' });
    sim.invalidate();
    if (sim.running) sim.updateVisuals();
    schematic.refresh();
    breadboard.refresh();
    pcb.refresh();
    play.refresh();
  }
  if (reason === 'load' && app.openFile !== MAIN && !fileById(store.state, app.openFile)) app.openFile = MAIN;
  codePanel.refresh();
  app.changed();
  if (cloud.CLOUD) return;   // account mode: the server save reports its own state (setSaveState)
  app.saveState = 'saving';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { app.saveState = 'saved'; app.changed(); }, 600);
});
if (!cloud.CLOUD) autosave(store);

function setSaveState(state) {
  app.saveState = state;
  app.changed();
  if (state === 'auth') toast('You were signed out. Log in again to keep saving this project.', 'warn');
}

// ---------- first paint ----------
mountWorkspace(app);
view.sync();
applyBenchPrefs();
benchPanel = createBenchPanel(viewportEl, { get: () => appearance.bench || {}, set: (b) => setAppearance('bench', b), theme: () => effectiveTheme() });
applyAppearance();
syncCode();
refreshChecks();
sim.onMessage = () => refreshChecks();
codePanel.refresh();
ui.onMode('select');
showNavMode('pan');
inspector.render(null);
{
  fitAll(0);
  // Optional camera from the URL: #cam=px,py,pz,tx,ty,tz
  const m = location.hash.match(/cam=([-\d.,]+)/);
  if (m) {
    const [px, py, pz, tx, ty, tz] = m[1].split(',').map(Number);
    sceneView.camera.position.set(px, py, pz);
    sceneView.controls.target.set(tx, ty, tz);
  }
}

// ---------- account mode: the signed-in user's project ----------
async function startCloud() {
  const user = await cloud.currentUser();
  if (!user) return;
  userPrefs = user.prefs || {};
  app.user = { name: user.name, email: user.email, avatar: user.avatar };
  // The account's defaults (set in Settings or by the last View choice) win over this browser's.
  for (const k of ['theme', 'style', 'bench']) if (userPrefs[k] !== undefined) appearance[k] = userPrefs[k];
  const urlUi = new URLSearchParams(location.search).get('ui');
  if (!urlUi && (userPrefs.ui === 'studio' || userPrefs.ui === 'code') && userPrefs.ui !== app.workspace) {
    app.workspace = userPrefs.ui;
    try { localStorage.setItem(WORKSPACE_KEY, app.workspace); } catch { /* storage off */ }
    mountWorkspace(app);
  }
  applyAppearance();
  app.changed();
  const id = new URLSearchParams(location.search).get('project');
  let proj = null;
  if (id) {
    try { proj = await cloud.getProject(id); } catch (e) { toast(e.status === 404 ? 'That project was not found; started a new one.' : e.message, 'warn'); }
  }
  if (!proj) {
    const data = normalizeProject(newProject());
    proj = { ...(await cloud.createProject(data)), data };
    history.replaceState(null, '', `/app?project=${proj.id}${urlUi ? `&ui=${urlUi}` : ''}`);
  }
  store.load(normalizeProject(proj.data), { record: false });
  controller.select(null);
  fitAll(0);
  document.title = `${store.state.name} – OpenBench`;
  setSaveState('saved');
  cloud.cloudAutosave(store, proj.id, { status: setSaveState, thumbnail: () => sceneView.snapshot(480, 300, { box: new Box3().setFromObject(view.root) }) });
}
if (cloud.CLOUD) {
  app.saveState = 'loading';
  startCloud().catch((e) => { setSaveState('error'); toast(`Could not open the project: ${e.message}`, 'warn'); });
}

// ---------- build kit & parts list ----------
function kitCtx() { if (sim.running) recordFinalBuild(); return { store, world, schematic, sceneView, view, Box3, onKit: (cur) => buildKit(cur) }; }
async function buildKit(cur) {
  if (!Object.keys(store.state.parts).length) { toast('Place some parts first.', 'warn'); return; }
  if (sim.running) recordFinalBuild();
  try {
    const files = await downloadBuildKit({ ...kitCtx(), cur: typeof cur === 'string' ? cur : (localStorage.getItem('openbench.currency') || 'USD') });
    toast(`Build kit downloaded: ${files.length} files (wiring guide, parts list with prices, schematic, code …).`);
  } catch (e) { toast(`Could not build the kit: ${e.message}`, 'warn'); }
}

function slug(s) {
  return (s || 'circuit').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'circuit';
}

// Debug handle for the console and automated UI tests.
window.openbench = {
  examples: () => EXAMPLES,
  app,
  netSignal: (net) => netSignal(sim, net),
  gen: { sketch: generateSketch, python: generatePython, wiringpi: toWiringPi },
  schematic: () => schematic,
  breadboard: () => breadboard,
  pcb: () => pcb,
  play: () => play,
  store, world, view, sceneView, controller, sim, labels, PARTS, partPins, CATEGORIES, Box3, THREE: { Vector3, Raycaster }, run: () => runSim(), generateSketch, generatePython,
  /** Client (page) coordinates of a world point. */
  screenOf(x, y, z) {
    const v = new Vector3(x, y, z).project(sceneView.camera);
    const r = sceneView.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  },
  pinScreen(part, pin) { const p = world.pinWorld(part, pin); return this.screenOf(p.x, p.y, p.z); },
};
