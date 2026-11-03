// Mouse and keyboard interaction: placing, dragging (with breadboard snapping), wiring, selection.
import * as THREE from 'three';
import { partDef, partPins } from '../parts/registry.ts';
import { nodeKey } from '../circuit/netlist.ts';
import { rotXZ } from '../core/world.ts';
import { buildWire, disposeWire, AUTO_COLORS } from '../render/wires.js';
import { footprint } from '../render/footprints.js';
import { Physics } from './physics.js';

const PICK_PX = 14;       // pin pick radius in screen pixels
const CLICK_PX = 4;       // movement below this counts as a click, not an orbit drag
const LIFT = 4;           // mm a component is held above the holes while it is carried
const CAPTURE = 6;        // mm: on release, a component this close to a free fit is pulled into it

export class Controller {
  constructor({ sceneView, store, world, view, markers, ui }) {
    Object.assign(this, { sv: sceneView, store, world, view, markers, ui });
    this.physics = new Physics(store, world, footprint);
    this.mode = 'select';
    this.ray = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.drag = null;         // { kind: 'part' | 'waypoint' | 'place', ... }
    this.wiring = null;       // { start: target, waypoints: [] }
    this.preview = null;
    this.down = null;
    this.hoverTarget = null;
    this.targetsCache = null;

    const el = sceneView.renderer.domElement;
    this.el = el;
    // Capture phase on the container so we can veto OrbitControls before it sees the event.
    sceneView.container.addEventListener('pointerdown', (e) => this.onDown(e), { capture: true });
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    el.addEventListener('dblclick', (e) => this.onDoubleClick(e));
    el.addEventListener('contextmenu', (e) => { if (this.wiring || this.drag) { e.preventDefault(); this.cancel(); } });
    window.addEventListener('keydown', (e) => this.onKey(e));
    store.subscribe(() => { this.targetsCache = null; });
  }

  // ---------- helpers ----------

  setMode(mode) {
    if (mode === 'wire' && this.sim?.running) { this.ui.toast?.('Stop the simulation to draw wires.', 'warn'); return; }
    this.cancel();
    this.mode = mode;
    this.el.style.cursor = mode === 'wire' ? 'crosshair' : '';
    this.ui.onMode?.(mode);
  }

  pointer(e) {
    const r = this.el.getBoundingClientRect();
    this.mouse = { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
    this.ndc.set((this.mouse.x / r.width) * 2 - 1, -(this.mouse.y / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.sv.camera);
    this.inside = this.mouse.x >= 0 && this.mouse.y >= 0 && this.mouse.x <= r.width && this.mouse.y <= r.height;
  }

  hitObjects(roots) {
    return this.ray.intersectObjects(roots, true).filter((h) => h.object.visible);
  }

  partHit() {
    const h = this.hitObjects([this.view.root])[0];
    return h ? { id: h.object.userData.partId, point: h.point } : null;
  }

  wireHit() {
    const h = this.hitObjects([this.view.wireRoot])[0];
    return h ? { id: h.object.userData.wireId, point: h.point } : null;
  }

  handleHit() {
    const h = this.hitObjects([this.view.handleRoot])[0];
    return h ? { wireId: h.object.userData.wireId, index: h.object.userData.waypoint, point: h.point } : null;
  }

  /** Point on the horizontal plane y = height under the cursor. */
  planePoint(height = 0) {
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), p) ? p : null;
  }

  /** First surface under the cursor (parts or bench), optionally ignoring one part. */
  surfacePoint(ignorePartId = null) {
    const h = this.hitObjects([this.view.root, this.sv.bench]).find((x) => !ignorePartId || x.object.userData.partId !== ignorePartId);
    return h ? h.point : this.planePoint(0);
  }

  targets() {
    return (this.targetsCache ||= this.world.wireTargets());
  }

  /** Nearest visible wire target (socket or terminal) to the cursor, in screen space. */
  pickPin() {
    if (!this.inside) return null;
    const cam = this.sv.camera;
    const v = new THREE.Vector3();
    const cands = [];
    for (const t of this.targets()) {
      v.set(t.x, t.y, t.z).project(cam);
      if (v.z > 1) continue;
      const sx = (v.x + 1) / 2 * this.mouse.w, sy = (1 - v.y) / 2 * this.mouse.h;
      const d = Math.hypot(sx - this.mouse.x, sy - this.mouse.y);
      if (d < PICK_PX) cands.push({ t, d });
    }
    cands.sort((a, b) => a.d - b.d);
    const occluders = [this.view.root];
    for (const { t } of cands.slice(0, 6)) {
      const p = new THREE.Vector3(t.x, t.y, t.z);
      const dir = p.clone().sub(cam.position);
      const dist = dir.length();
      const r = new THREE.Raycaster(cam.position, dir.normalize(), 0, dist + 1);
      const hit = r.intersectObjects(occluders, true)[0];
      if (!hit || hit.distance > dist - 1.2) return t;
      // The pin's own header (a pin sticking up through its pad, the plastic strip) does not hide it.
      let o = hit.object;
      while (o && o.userData.partId === undefined) o = o.parent;
      if (o?.userData.partId === t.part && hit.distance > dist - 5) return t;
    }
    return null;
  }

  /**
   * Can a wire end go on this pin? A breadboard / perfboard hole holds one thing (a leg or one jumper end).
   * Every other pin (screw terminals, header pins, board pins) takes several wires, as in real builds: an
   * L298N GND terminal gets the battery − and the Arduino GND together.
   */
  isFree(t) {
    const occ = this.world.occupant.get(t.key);
    if (!occ) return true;
    if (occ === 'lead') return false;
    const p = this.store.state.parts[t.part];
    return !!p && !/^(breadboard|perfboard|proto-board)/.test(p.type);
  }

  // ---------- pointer events ----------

  onDown(e) {
    if (e.button !== 0 || e.target !== this.el) return;   // ignore overlays (gizmo, view dock)
    this.pointer(e);
    this.down = { x: e.clientX, y: e.clientY };

    if (this.drag?.kind === 'place') {
      if (this.settle(this.drag)) this.finishPlace();
      e.stopPropagation();
      return;
    }

    // While the simulation runs, buttons can be pressed and pot knobs turned with the mouse.
    if (this.sim?.running) {
      const h = this.partHit();
      const part = h && this.store.state.parts[h.id];
      const how = part && partDef(part.type).interact;
      if (how === 'toggle') {
        const def = partDef(part.type);
        const key = def.toggleProp || 'on';
        // Multi-position parts (rotary switch, thumbwheel, centre-off toggle) step through toggleCount positions.
        this.store.mutate((st) => { st.parts[h.id].props[key] = ((Number(st.parts[h.id].props[key]) || 0) + 1) % (def.toggleCount || 2); });
        this.down = null;
        return;
      }
      if (how === 'press') {
        // Parts with several buttons (keypad) report which one is under the cursor.
        const def = partDef(part.type);
        if (def.keyAt) {
          const local = this.view.partGroup(h.id).worldToLocal(h.point.clone());
          this.sim.input(h.id).key = def.keyAt(local);
        }
        this.sim.press(h.id, true);
        this.pressing = h.id;
        this.sv.controls.enabled = false;
        this.down = null;
        return;
      }
      if (how === 'knob') {
        this.knob = { id: h.id, x0: e.clientX, pos0: part.props.position };
        this.store.beginGesture();
        this.sv.controls.enabled = false;
        this.down = null;
        return;
      }
      // Running: the bench is live, not editable. Nothing is picked, dragged, wired or selected; a click on a
      // part only brings its live controls up in the Properties panel.
      if (h) this.ui.onLiveFocus?.(h.id);
      this.down = null;
      return;
    }

    if (this.mode === 'wire') {
      const t = this.pickPin();
      if (t) {
        this.sv.controls.enabled = false;
        this.down.pin = t;
      }
      return;
    }

    const handle = this.handleHit();
    if (handle) {
      this.beginDrag({ kind: 'waypoint', wireId: handle.wireId, index: handle.index, y: this.store.state.wires[handle.wireId].waypoints[handle.index][1] });
      return;
    }
    const hit = this.partHit();
    const wire = this.wireHit();
    if (wire && (!hit || wire.point.distanceTo(this.sv.camera.position) < hit.point.distanceTo(this.sv.camera.position))) {
      this.down.select = { kind: 'wire', id: wire.id };
      return;
    }
    if (hit && (e.shiftKey || e.ctrlKey || e.metaKey)) {
      this.down.toggle = hit.id;   // toggled on pointer up, so a shift-drag can still orbit
      return;
    }
    if (hit) {
      const group = this.view.selection?.kind === 'multi' && this.view.selection.parts.includes(hit.id);
      if (!group) this.select({ kind: 'part', id: hit.id });
      // In a group, grabbing a part that is plugged into a selected board drags the board (no snapping jitter).
      const base = group && this.world.baseOf.get(hit.id);
      if (base && this.view.selection.parts.includes(base)) hit.id = base;
      const part = this.store.state.parts[hit.id];
      const pose = this.world.poses.get(hit.id);
      const grabY = hit.point.y;
      const p = this.planePoint(grabY);
      this.beginDrag({
        kind: 'part', id: hit.id, grabY,
        offset: { x: pose.x - p.x, z: pose.z - p.z },
        start: { x: part.x, z: part.z },
        children: this.movingWith(hit.id, group ? this.view.selection.parts : [hit.id]),
        waypoints: group ? this.groupWaypoints(this.view.selection) : [],
      });
      return;
    }
    if (e.shiftKey) {
      // Shift-drag on empty space: rubber-band selection.
      this.marquee = { x0: this.mouse.x, y0: this.mouse.y, add: this.view.selection };
      this.sv.controls.enabled = false;
      this.ui.onMarquee?.({ x: this.mouse.x, y: this.mouse.y, w: 0, h: 0 });
      e.stopPropagation();
    }
  }

  /** Parts that move along with the dragged one: the other selected parts plus everything plugged into them. */
  movingWith(dragId, selected) {
    const st = this.store.state;
    const ids = new Set();
    for (const id of selected) {
      if (!st.parts[id]) continue;
      ids.add(id);
      if (!partDef(st.parts[id].type).leaded) for (const c of this.world.childrenOf(id)) ids.add(c);
    }
    ids.delete(dragId);
    return [...ids].map((id) => ({ id, x: st.parts[id].x, z: st.parts[id].z }));
  }

  /** Bend points of selected wires, which translate with the group. */
  groupWaypoints(sel) {
    return (sel.wires || []).filter((id) => this.store.state.wires[id]).map((id) => ({ id, pts: structuredClone(this.store.state.wires[id].waypoints) }));
  }

  beginDrag(drag) {
    this.drag = { ...drag, moved: false };
    this.sv.controls.enabled = false;
    this.store.beginGesture();
  }

  onMove(e) {
    this.pointer(e);
    if (this.inside) {
      const p = this.planePoint(0);
      this.ui.onCursor?.(p);
    }
    if (this.knob) {
      const k = this.knob;
      const pos = Math.round(Math.min(1, Math.max(0, k.pos0 + (e.clientX - k.x0) / 180)) * 100) / 100;
      this.store.mutate((st) => { st.parts[k.id].props.position = pos; }, { record: false, reason: 'drag' });
      this.ui.onTooltip?.({ title: 'Potentiometer', lines: [`Knob: ${Math.round(pos * 100)} %`, ...(this.sim?.partInfo(k.id) || [])] }, this.mouse);
      return;
    }
    const d = this.drag;
    if (d?.kind === 'part' || d?.kind === 'place') {
      // A new part follows the surface under the cursor (e.g. the breadboard top); a dragged part
      // moves on the horizontal plane through the point where it was grabbed.
      const p = d.kind === 'place' ? this.surfacePoint(d.id) : this.planePoint(d.grabY);
      if (!p) return;
      const part = this.store.state.parts[d.id];
      let x = p.x + (d.offset?.x || 0), z = p.z + (d.offset?.z || 0);
      if (partDef(part.type).leaded && !d.children?.length) {
        // A component is carried just above the board; it can only drop into holes where all its leads
        // land on free sockets and its body has room next to its neighbours.
        const ignore = new Set([d.id]);
        const accept = (sx, sz) => !this.physics.bodyBlocked(d.id, sx, sz, part.rot, ignore);
        const s = this.world.snap(part, x, z, part.rot, { accept });
        x = s.x; z = s.z;
        d.inserted = s.inserted;
        d.blocked = !s.inserted && this.physics.looseBlocked(d.id, x, z, part.rot, ignore);
        this.showTargets(part, x, z, s);
        // Held just above the holes it will drop into; anywhere else held above whatever is under it
        // (breadboard, sensor, board), never through it.
        const rest = s.inserted ? s.y : partDef(part.type).insertDepth;
        const lift = s.inserted ? LIFT : Math.max(LIFT, this.physics.topUnder(d.id, x, z, part.rot, ignore) - rest + LIFT);
        if (this.view.lift.get(d.id) !== lift) this.view.setLift(d.id, lift);
      } else if (partDef(part.type).leaded) {
        const s = this.world.snap(part, x, z, part.rot);
        x = s.x; z = s.z;
      } else {
        x = Math.round(x * 2) / 2; z = Math.round(z * 2) / 2;
        // Boards and modules are solid: slide along anything they bump into instead of passing through it.
        // Parts it already overlapped when the drag began (an old project) do not trap it.
        d.ignore ||= new Set([...this.movingIds(d), ...this.solidMoves(d, part).flatMap((m) => this.physics.overlaps(this.physics.box(m.id, m.x, m.z, m.rot), ['base', 'loose'], this.movingIds(d)).map((o) => o.id))]);
        const r = this.physics.sweep(this.solidMoves(d, part), part.x - d.start.x, part.z - d.start.z, x - d.start.x, z - d.start.z, d.ignore);
        x = round(d.start.x + r.dx); z = round(d.start.z + r.dz);
      }
      if (Math.abs(x - part.x) < 1e-6 && Math.abs(z - part.z) < 1e-6) return;
      d.moved = true;
      this.store.mutate((st) => {
        const dx = x - d.start.x, dz = z - d.start.z;
        st.parts[d.id].x = x; st.parts[d.id].z = z;
        for (const c of d.children || []) { st.parts[c.id].x = c.x + dx; st.parts[c.id].z = c.z + dz; }
        for (const w of d.waypoints || []) st.wires[w.id].waypoints = w.pts.map(([px, py, pz]) => [round(px + dx), py, round(pz + dz)]);
      }, { record: false, reason: 'drag' });
      return;
    }
    if (d?.kind === 'waypoint') {
      const p = this.planePoint(d.y);
      if (!p) return;
      d.moved = true;
      this.store.mutate((st) => { st.wires[d.wireId].waypoints[d.index] = [round(p.x), d.y, round(p.z)]; }, { record: false, reason: 'drag' });
      return;
    }
    if (this.marquee) {
      const m = this.marquee;
      this.ui.onMarquee?.({ x: Math.min(m.x0, this.mouse.x), y: Math.min(m.y0, this.mouse.y), w: Math.abs(this.mouse.x - m.x0), h: Math.abs(this.mouse.y - m.y0) });
      return;
    }
    if (!this.inside) return;
    this.updateHover();
  }

  /** Select every part whose center projects inside the rubber band (added to the previous selection). */
  finishMarquee() {
    const m = this.marquee;
    this.marquee = null;
    this.ui.onMarquee?.(null);
    this.sv.controls.enabled = true;
    const x0 = Math.min(m.x0, this.mouse.x), x1 = Math.max(m.x0, this.mouse.x);
    const y0 = Math.min(m.y0, this.mouse.y), y1 = Math.max(m.y0, this.mouse.y);
    if (x1 - x0 < 3 && y1 - y0 < 3) return;
    const v = new THREE.Vector3();
    const box = new THREE.Box3();
    const parts = [];
    for (const id of Object.keys(this.store.state.parts)) {
      const g = this.view.partGroup(id);
      if (!g) continue;
      box.setFromObject(g).getCenter(v).project(this.sv.camera);
      const sx = (v.x + 1) / 2 * this.mouse.w, sy = (1 - v.y) / 2 * this.mouse.h;
      if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) parts.push(id);
    }
    const all = new Set([...(m.add ? this.view.selectedParts() : []), ...parts]);
    const wires = Object.values(this.store.state.wires).filter((w) => all.has(w.a.part) && all.has(w.b.part)).map((w) => w.id);
    this.selectSet([...all], [...new Set([...this.view.selectedWires(), ...wires])]);
  }

  /** Select a set of parts and wires (collapses to a single selection when there is just one thing). */
  selectSet(parts, wires = []) {
    if (parts.length + wires.length === 0) this.select(null);
    else if (parts.length === 1 && !wires.length) this.select({ kind: 'part', id: parts[0] });
    else if (!parts.length && wires.length === 1) this.select({ kind: 'wire', id: wires[0] });
    else this.select({ kind: 'multi', parts, wires });
  }

  selectAll() {
    this.cancel();
    const st = this.store.state;
    this.selectSet(Object.keys(st.parts), Object.keys(st.wires));
    const n = Object.keys(st.parts).length, w = Object.keys(st.wires).length;
    if (n + w > 1) this.ui.toast?.(`Selected ${plural(n, 'part')} and ${plural(w, 'wire')}. Drag any of them to move all, R rotates, Delete removes.`);
  }

  /** Shift/Ctrl-click: add the part (or wire) to the selection, or take it out again. */
  toggleSelected(kind, id) {
    const parts = new Set(this.view.selectedParts());
    const wires = new Set(this.view.selectedWires());
    const set = kind === 'part' ? parts : wires;
    if (set.has(id)) set.delete(id); else set.add(id);
    this.selectSet([...parts], [...wires]);
  }

  onUp(e) {
    if (e.button !== 0) return;
    this.pointer(e);
    if (this.pressing) {
      this.sim?.press(this.pressing, false);
      this.pressing = null;
      this.sv.controls.enabled = true;
      return;
    }
    if (this.knob) {
      this.knob = null;
      this.store.endGesture();
      this.sv.controls.enabled = true;
      return;
    }
    if (this.marquee) { this.finishMarquee(); this.down = null; return; }
    const moved = this.down ? Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > CLICK_PX : true;
    const d = this.drag;
    if (d?.kind === 'place' && d.viaDrag) {
      // Dropped from the parts panel: keep it if released over the bench, otherwise cancel.
      if (this.inside && this.settle(d)) this.finishPlace(); else this.cancel();
      return;
    }
    if (d && d.kind !== 'place') {
      if (d.kind === 'part' && d.moved) this.settle(d);
      else if (d.kind === 'part') { this.view.setLift(d.id, 0); this.markers.setTargets([]); }
      this.drag = null;
      this.sv.controls.enabled = true;
      this.store.endGesture();
      this.down = null;
      return;
    }
    this.sv.controls.enabled = true;
    const down = this.down;
    this.down = null;
    if (!down || moved || !this.inside) return;

    if (this.mode === 'wire') {
      if (down.pin) this.clickPin(down.pin);
      else if (this.wiring) {
        // Click on empty space while wiring adds a routing waypoint.
        const p = this.surfacePoint();
        if (p) this.wiring.waypoints.push([round(p.x), round(p.y + 10), round(p.z)]);
        this.updatePreview();
      }
      return;
    }
    if (down.toggle) this.toggleSelected('part', down.toggle);
    else if (down.select && (e.shiftKey || e.ctrlKey || e.metaKey)) this.toggleSelected(down.select.kind, down.select.id);
    else if (down.select) this.select(down.select);
    else if (!this.partHit()) this.select(null);
  }

  onDoubleClick(e) {
    this.pointer(e);
    if (this.mode !== 'select') return;
    const handle = this.handleHit();
    if (handle) {
      this.store.mutate((st) => { st.wires[handle.wireId].waypoints.splice(handle.index, 1); });
      this.view.refreshHighlight();
      return;
    }
    const wire = this.wireHit();
    if (wire) {
      // Insert a waypoint where the wire was clicked, in path order.
      const w = this.store.state.wires[wire.id];
      const pts = [this.world.wirePoint(w.a.part, w.a.pin), ...w.waypoints.map(([x, y, z]) => ({ x, y, z })), this.world.wirePoint(w.b.part, w.b.pin)];
      let best = 0, bestD = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const d = distToSegmentXZ(wire.point, pts[i], pts[i + 1]);
        if (d < bestD) { bestD = d; best = i; }
      }
      this.store.mutate((st) => { st.wires[wire.id].waypoints.splice(best, 0, [round(wire.point.x), round(wire.point.y), round(wire.point.z)]); });
      this.select({ kind: 'wire', id: wire.id });
    }
  }

  onKey(e) {
    if (e.target.closest?.('input, textarea, select')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); this.redo(); return; }
    // Editing and selection shortcuts are off while the simulation runs.
    if (this.sim?.running && (['delete', 'backspace', 'r', 'w'].includes(k) || ((e.ctrlKey || e.metaKey) && (k === 'a' || k === 'd')))) return;
    if ((e.ctrlKey || e.metaKey) && k === 'd') { e.preventDefault(); this.duplicateSelection(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'a') { e.preventDefault(); this.selectAll(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === 'escape') { if (!this.drag && !this.wiring && this.view.selection) this.select(null); this.cancel(); }
    else if (k === 'delete' || k === 'backspace') this.deleteSelection();
    else if (k === 'r') this.rotateSelection();
    else if (k === 'w') this.setMode('wire');
    else if (k === 'v' || k === 's') this.setMode('select');
  }

  // ---------- hover ----------

  updateHover() {
    if (this.drag) return;
    if (this.sim?.running) return this.runningHover();
    const pin = this.pickPin();
    this.hoverTarget = pin;
    // A hole that already holds a component leg or a wire end gets no rings, only its tooltip.
    const filled = pin && !this.isFree(pin);
    if (filled) {
      this.markers.setHover(null);
      if (this.mode === 'wire') this.updatePreview();
    } else if (this.mode === 'wire') {
      const ok = pin && (this.isFree(pin) || false) && (!this.wiring || pin.key !== this.wiring.start.key);
      this.markers.setHover(pin, !!ok);
      this.updatePreview();
    } else {
      this.markers.setHover(pin, true);
    }
    let net = null;
    let tip = null;
    if (pin) {
      net = this.world.netOf(pin.key);
      tip = this.pinTooltip(pin, net);
    } else {
      const wire = this.wireHit();
      const part = this.partHit();
      if (wire && (!part || wire.point.distanceTo(this.sv.camera.position) < part.point.distanceTo(this.sv.camera.position))) {
        const w = this.store.state.wires[wire.id];
        net = this.world.netOf(nodeKey(w.a.part, w.a.pin));
        tip = { title: `${cap(w.color)} jumper wire`, lines: [`Net: ${net?.name ?? '—'}`, 'Double-click to add a bend point'] };
      } else if (part) {
        const p = this.store.state.parts[part.id];
        const def = partDef(p.type);
        tip = { title: p.label || def.name, lines: [def.summary?.(p.props) ?? '', ...(this.sim?.partInfo(part.id) || [])].filter(Boolean) };
        const how = this.sim?.running && def.interact;
        if (how === 'press') tip.lines.push('Click and hold to press');
        if (how === 'knob') tip.lines.push('Drag left/right to turn the knob');
        if (how === 'toggle') tip.lines.push('Click to switch');
      }
    }
    this.view.setHighlightNet(net);
    this.ui.onHoverPart?.(pin ? pin.part : this.partHit()?.id ?? null);
    this.markers.setNet(net && !filled ? this.netPoints(net) : []);
    this.ui.onTooltip?.(tip, this.mouse);
  }

  /** While running nothing is highlighted: only the tooltip (live voltage, readings, how to interact). */
  runningHover() {
    this.hoverTarget = null;
    this.markers.setHover(null);
    this.markers.setNet([]);
    this.view.setHighlightNet(null);
    this.ui.onHoverPart?.(null);
    if (!this.mouse || !this.inside) { this.ui.onTooltip?.(null); return; }   // pointer not over the bench
    const pin = this.pickPin();
    let tip = null;
    if (pin) tip = this.pinTooltip(pin, this.world.netOf(pin.key));
    else {
      const part = this.partHit();
      if (part) {
        const p = this.store.state.parts[part.id];
        const def = partDef(p.type);
        tip = { title: p.label || def.name, lines: [def.summary?.(p.props) ?? '', ...(this.sim?.partInfo(part.id) || [])].filter(Boolean) };
        if (def.interact === 'press') tip.lines.push('Click and hold to press');
        if (def.interact === 'knob') tip.lines.push('Drag left/right to turn the knob');
        if (def.interact === 'toggle') tip.lines.push('Click to switch');
      }
    }
    this.ui.onTooltip?.(tip, this.mouse);
  }

  /** Simulation started or stopped: a running bench drops every highlight and selection. */
  onRunState(running) {
    if (!running) { if (this.mouse) this.updateHover(); return; }
    this.cancel();
    if (this.mode === 'wire') this.setMode('select');
    this.select(null);
    this.runningHover();
  }

  pinTooltip(t, net) {
    const part = this.store.state.parts[t.part];
    const def = partDef(part.type);
    const pin = partPins(part.type).byId.get(t.pin);
    const occ = this.world.occupant.get(t.key);
    const lines = [`${part.label || def.name}`, `Net: ${net?.name ?? '—'}`];
    if (this.sim?.running && net) lines.push(`Voltage: ${this.sim.netVoltage(net.id).toFixed(2)} V`);
    if (occ) lines.push(occ === 'lead' ? 'Occupied by a component lead' : 'Occupied by a wire');
    return { title: pin.label, lines };
  }

  /** World positions of every pin on a net (sockets, terminals and inserted lead entry points). */
  netPoints(net) {
    const pts = [];
    for (const key of net.nodes) {
      const [part, pin] = key.split(':');
      if (!this.store.state.parts[part]) continue;
      // Holes filled by a component leg (and the leg itself) stay unringed.
      if (this.world.leadIn.has(key) || this.world.occupant.get(key) === 'lead') continue;
      pts.push(this.world.wirePoint(part, pin));
    }
    return pts;
  }

  // ---------- wiring ----------

  clickPin(t) {
    if (!this.wiring) {
      if (!this.isFree(t)) { this.ui.toast?.('That hole already has something in it: a breadboard hole takes one leg or one wire. Use another hole in the same column.', 'warn'); return; }
      this.wiring = { start: t, waypoints: [] };
      this.markers.setAnchor(t);
      this.updatePreview();
      return;
    }
    if (t.key === this.wiring.start.key) { this.cancel(); return; }
    if (!this.isFree(t)) { this.ui.toast?.('That hole already has something in it: a breadboard hole takes one leg or one wire. Use another hole in the same column.', 'warn'); return; }
    const a = this.wiring.start;
    const color = this.autoColor(a, t);
    const waypoints = this.wiring.waypoints;
    this.clearWiring();
    let id;
    this.store.mutate((st) => {
      id = this.store.newId('w');
      st.wires[id] = { id, a: { part: a.part, pin: a.pin }, b: { part: t.part, pin: t.pin }, color, waypoints };
    });
    this.updateHover();
  }

  autoColor(a, b) {
    const names = [a, b].flatMap((t) => this.world.netOf(t.key)?.named || []);
    if (names.some((n) => ['GND', 'BAT−'].includes(n))) return 'black';
    if (names.some((n) => ['5V', '3V3', 'VIN', '+9V'].includes(n))) return 'red';
    // Least-used signal color, so neighbouring wires are easy to tell apart.
    const used = Object.values(this.store.state.wires).map((w) => w.color);
    const count = (c) => used.filter((u) => u === c).length;
    return AUTO_COLORS.reduce((best, c) => (count(c) < count(best) ? c : best), AUTO_COLORS[0]);
  }

  updatePreview() {
    if (this.preview) { this.sv.scene.remove(this.preview); disposeWire(this.preview); this.preview = null; }
    if (!this.wiring) return;
    const a = this.endOf(this.wiring.start);
    let b;
    const t = this.hoverTarget;
    if (t && t.key !== this.wiring.start.key && this.isFree(t)) b = this.endOf(t);
    else {
      const p = this.surfacePoint();
      if (!p) return;
      b = { x: p.x, y: p.y + 17, z: p.z, free: true };
    }
    // Preview in the colour the wire will actually get (so it does not change colour when it is placed).
    const color = this.autoColor(this.wiring.start, b.free ? this.wiring.start : t);
    this.preview = buildWire(a, b, { color, waypoints: this.wiring.waypoints });
    this.preview.traverse((o) => { o.raycast = () => {}; if (o.material?.transparent !== undefined) o.castShadow = false; });
    this.preview.userData.material.transparent = true;
    this.preview.userData.material.opacity = 0.75;
    this.sv.scene.add(this.preview);
  }

  endOf(t) {
    const pin = partPins(this.store.state.parts[t.part].type).byId.get(t.pin);
    const kind = pin.kind === 'lead' && pin.padY !== undefined ? 'terminal' : pin.kind;
    return { x: t.x, y: t.y, z: t.z, kind };
  }

  clearWiring() {
    this.wiring = null;
    this.markers.setAnchor(null);
    if (this.preview) { this.sv.scene.remove(this.preview); disposeWire(this.preview); this.preview = null; }
  }

  // ---------- placing / editing ----------

  /** Start placing a new part from the palette; it follows the cursor until clicked. */
  /** While the simulation runs the circuit is locked: nothing is added, removed, moved or rewired. */
  locked() {
    if (!this.sim?.running) return false;
    this.ui.toast?.('The simulation is running: stop it to add, remove or change parts and wires.', 'warn');
    return true;
  }

  startPlace(type, { props, rot = 0, label = '', viaDrag = false, event } = {}) {
    if (this.locked()) return;
    this.cancel();
    this.setMode('select');
    const def = partDef(type);
    const t = this.sv.controls.target;
    this.store.beginGesture();
    let id;
    this.store.mutate((st) => {
      id = this.store.newId('p');
      st.parts[id] = { id, type, x: Math.round(t.x), z: Math.round(t.z), rot, props: structuredClone(props || def.defaults), label };
    }, { record: false });
    this.drag = { kind: 'place', id, start: { x: t.x, z: t.z }, grabY: 0, viaDrag };
    this.select({ kind: 'part', id });
    if (event) this.onMove(event);
    if (!viaDrag) this.ui.toast?.(`Click to place the ${def.name}. Press R to rotate, Esc to cancel.`);
  }

  duplicateSelection() {
    if (this.locked()) return;
    const sel = this.view.selection;
    if (sel?.kind !== 'part') return;
    const p = this.store.state.parts[sel.id];
    this.startPlace(p.type, { props: p.props, rot: p.rot, label: p.label });
  }

  finishPlace() {
    this.drag = null;
    this.store.endGesture();
  }

  cancel() {
    if (this.drag?.id) this.view.setLift(this.drag.id, 0);
    this.markers.setTargets([]);
    if (this.drag?.kind === 'place') {
      this.drag = null;
      this.store.cancelGesture();
      this.select(null);
    } else if (this.drag) {
      this.drag = null;
      this.store.cancelGesture();
    }
    this.sv.controls.enabled = true;
    this.clearWiring();
  }

  select(sel) {
    if (sel && this.sim?.running) return;   // nothing is selectable while the simulation runs
    this.view.select(sel);
    this.ui.onSelect?.(sel);
    this.sv.invalidate();
  }

  deleteSelection() {
    if (this.locked()) return;
    const sel = this.view.selection;
    if (!sel) return;
    if (this.drag?.kind === 'place') { this.cancel(); return; }
    const parts = new Set(this.view.selectedParts());
    const wires = this.view.selectedWires();
    this.store.mutate((st) => {
      for (const id of wires) delete st.wires[id];
      for (const id of parts) delete st.parts[id];
      for (const w of Object.values(st.wires)) if (parts.has(w.a.part) || parts.has(w.b.part)) delete st.wires[w.id];
    });
    if (parts.size + wires.length > 1) this.ui.toast?.(`Deleted ${plural(parts.size, 'part')} and ${plural(wires.length, 'wire')}. Ctrl+Z brings them back.`);
    this.select(null);
  }

  rotateSelection() {
    if (this.locked()) return;
    const sel = this.view.selection;
    if (sel?.kind === 'multi') { this.rotateGroup(sel); return; }
    if (sel?.kind !== 'part') return;
    const part = this.store.state.parts[sel.id];
    const leaded = partDef(part.type).leaded;
    if (!leaded && this.drag?.kind !== 'place') {
      const ignore = new Set([sel.id, ...this.world.childrenOf(sel.id)]);
      if (this.physics.overlaps(this.physics.box(sel.id, part.x, part.z, (part.rot + 1) % 4), ['base', 'loose'], ignore).length) {
        this.ui.toast?.('No room to turn it here: it would hit another part. Move it to a clear spot first.', 'warn');
        return;
      }
    }
    const children = leaded ? [] : this.world.childrenOf(sel.id);
    const live = this.drag?.kind === 'place';
    this.store.mutate((st) => {
      const p = st.parts[sel.id];
      p.rot = (p.rot + 1) % 4;
      if (leaded) {
        const s = this.world.snap(p, p.x, p.z, p.rot);
        p.x = s.x; p.z = s.z;
      }
      // Children rotate with their base around its origin.
      for (const cid of children) {
        const c = st.parts[cid];
        const [dx, dz] = rotXZ(c.x - p.x, c.z - p.z, 1);
        c.x = p.x + dx; c.z = p.z + dz; c.rot = (c.rot + 1) % 4;
      }
    }, { record: !live });
  }

  /** Turn a multi-selection 90° about its center; plugged-in parts turn with their base. */
  rotateGroup(sel) {
    const st0 = this.store.state;
    const moving = new Set();
    for (const id of sel.parts) {
      if (!st0.parts[id]) continue;
      moving.add(id);
      if (!partDef(st0.parts[id].type).leaded) for (const c of this.world.childrenOf(id)) moving.add(c);
    }
    if (!moving.size) return;
    const ps = [...moving].map((id) => st0.parts[id]);
    const mid = (k) => Math.round((Math.min(...ps.map((p) => p[k])) + Math.max(...ps.map((p) => p[k]))) / 2 / 2.54) * 2.54;
    const cx = mid('x'), cz = mid('z');
    const turn = (x, z) => { const [dx, dz] = rotXZ(x - cx, z - cz, 1); return [round(cx + dx), round(cz + dz)]; };
    this.store.mutate((st) => {
      for (const id of moving) {
        const p = st.parts[id];
        [p.x, p.z] = turn(p.x, p.z);
        p.rot = (p.rot + 1) % 4;
      }
      for (const wid of sel.wires) {
        const w = st.wires[wid];
        if (w) w.waypoints = w.waypoints.map(([x, y, z]) => { const [nx, nz] = turn(x, z); return [nx, y, nz]; });
      }
    });
  }

  // ---------- bench physics ----------

  /** Ids that move together in this drag (they never collide with each other). */
  movingIds(d) {
    return new Set([d.id, ...(d.children || []).map((c) => c.id)]);
  }

  /** Start poses of the moving parts that are solid on the bench (boards, modules, loose components). */
  solidMoves(d, part) {
    const st = this.store.state;
    const out = [{ id: d.id, x: d.start.x, z: d.start.z, rot: part.rot }];
    for (const c of d.children || []) {
      if (!st.parts[c.id] || this.world.baseOf.has(c.id)) continue;   // plugged parts ride on their board
      out.push({ id: c.id, x: c.x, z: c.z, rot: st.parts[c.id].rot });
    }
    return out;
  }

  /** Green rings on the holes a carried component will go into, red rings when it does not fit there. */
  showTargets(part, x, z, s) {
    if (s.inserted) { this.markers.setTargets(s.sockets, true); return; }
    const pts = [];
    for (const lead of partPins(part.type).list) {
      if (lead.kind !== 'lead') continue;
      const [dx, dz] = rotXZ(lead.x, lead.z, part.rot);
      const hole = this.world.targets(part).map((index) => index.near(x + dx, z + dz, 1.4)[0]).find(Boolean);
      if (hole) pts.push(hole);
    }
    this.markers.setTargets(pts, false);
  }

  /**
   * Put a carried part down. Components drop into the nearest free fit within CAPTURE mm; a component that
   * would end up inside a board or another part goes back where it came from. Returns false if a new part
   * (being placed) cannot go here.
   */
  settle(d) {
    const st = this.store.state;
    const part = st.parts[d.id];
    this.markers.setTargets([]);
    if (!part) return true;
    if (!partDef(part.type).leaded || d.children?.length) { this.view.setLift(d.id, 0); return true; }
    const ignore = new Set([d.id]);
    const accept = (sx, sz) => !this.physics.bodyBlocked(d.id, sx, sz, part.rot, ignore);
    let s = this.world.snap(part, part.x, part.z, part.rot, { accept });
    if (!s.inserted && d.blocked) s = this.world.snap(part, part.x, part.z, part.rot, { radius: CAPTURE, accept });
    if (s.inserted) {
      if (Math.abs(s.x - part.x) > 1e-6 || Math.abs(s.z - part.z) > 1e-6) {
        this.store.mutate((st2) => { st2.parts[d.id].x = s.x; st2.parts[d.id].z = s.z; }, { record: false, reason: 'drag' });
      }
      this.view.drop(d.id, 'press');
      return true;
    }
    if (this.physics.looseBlocked(d.id, part.x, part.z, part.rot, ignore)) {
      if (d.kind === 'place') {
        this.ui.toast?.('It does not fit there: its leads need free holes and its body needs room. Try another spot.', 'warn');
        return false;
      }
      this.store.mutate((st2) => { st2.parts[d.id].x = d.start.x; st2.parts[d.id].z = d.start.z; }, { record: false, reason: 'drag' });
      this.ui.toast?.('No free holes there (or it would hit another part), so it went back.', 'warn');
      this.view.drop(d.id, this.world.baseOf.has(d.id) ? 'press' : 'fall');
      return true;
    }
    this.view.drop(d.id, 'fall');   // stands on the bench on its leads
    return true;
  }

  undo() { if (this.locked()) return; this.cancel(); this.store.undo(); this.select(null); }
  redo() { if (this.locked()) return; this.cancel(); this.store.redo(); this.select(null); }
}

const round = (v) => Math.round(v * 100) / 100;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function distToSegmentXZ(p, a, b) {
  const abx = b.x - a.x, abz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / (abx * abx + abz * abz || 1)));
  return Math.hypot(p.x - (a.x + abx * t), p.z - (a.z + abz * t));
}
