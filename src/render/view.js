// Keeps three.js objects in sync with the project state: one group per part, one per wire.
import * as THREE from 'three';
import { partDef, partPins } from '../parts/registry.ts';
import { nodeKey } from '../circuit/netlist.ts';
import { buildWire, disposeWire, waypointHandle, setWireHalo, setWireFlow, stepWireFlow, FLOW_COLORS } from './wires.js';
import { realize } from './realism.js';

export class View {
  constructor(sceneView, store, world) {
    this.sv = sceneView;
    this.store = store;
    this.world = world;
    this.root = new THREE.Group();
    this.wireRoot = new THREE.Group();
    this.handleRoot = new THREE.Group();
    sceneView.scene.add(this.root, this.wireRoot, this.handleRoot);
    this.parts = new Map();   // id -> { group, type, props }
    this.wires = new Map();   // id -> { group, sig }
    this.selection = null;    // { kind: 'part' | 'wire', id }
    this.highlightNet = null;
    this.selBoxes = [];       // pool of Box3Helpers, one per selected part
    this.selRoot = new THREE.Group();
    sceneView.scene.add(this.selRoot);
    // Height a part is held above its resting pose (picked up while dragging), and running drop animations.
    this.lift = new Map();
    this.anims = new Map();
    this.xray = false;        // see-through components (boards and breadboards stay solid)
    sceneView.onFrame.add((dt) => this.stepAnims(dt));
  }

  /** See-through mode: components become glassy so the holes their legs go into stay visible. */
  setXray(on) {
    this.xray = on;
    for (const [id, v] of this.parts) this.applyXray(id, v.group);
    this.sv.invalidate();
  }

  /**
   * Parts that turn see-through: every component, module and board. Breadboards / perfboards stay solid,
   * so you can see which holes the legs and wires go into.
   */
  xrayable(id) {
    const p = this.store.state.parts[id];
    return !!p && !/^(breadboard|perfboard|proto-board)/.test(p.type);
  }

  applyXray(id, group) {
    const on = this.xray && this.xrayable(id);
    group.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      if (on && !o.userData.xrayOrig) {
        o.userData.xrayOrig = o.material;
        const glass = (m) => {
          if (!m?.isMaterial) return m;
          const c = m.clone();
          // Share the live state with the original, so LED glow, status LEDs and screens keep working
          // while see-through is on.
          if (m.color) c.color = m.color;
          if (m.emissive) c.emissive = m.emissive;
          for (const k of ['emissiveIntensity', 'map', 'emissiveMap', 'visible']) {
            if (k in m) Object.defineProperty(c, k, { get: () => m[k], set: (v) => { m[k] = v; }, configurable: true });
          }
          // Thin metal (legs, pins) stays fairly solid so you can follow it into the holes; bodies and big
          // metal parts (sensor cans, USB shells, heat sinks) turn to glass.
          let thin = false;
          if (o.geometry) { o.geometry.boundingBox || o.geometry.computeBoundingBox(); const sz = o.geometry.boundingBox.getSize(new o.position.constructor()); thin = Math.min(sz.x, sz.y, sz.z) < 1.4; }
          const metal = (m.metalness ?? 0) > 0.6 && thin;
          c.transparent = true;
          c.opacity = Math.min(m.opacity ?? 1, metal ? 0.85 : 0.22);
          c.depthWrite = metal;
          return c;
        };
        o.material = Array.isArray(o.material) ? o.material.map(glass) : glass(o.material);
        o.userData.xrayCast = o.castShadow;
        o.castShadow = false;
      } else if (!on && o.userData.xrayOrig) {
        const m = o.material;
        (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
        o.material = o.userData.xrayOrig;
        o.castShadow = o.userData.xrayCast ?? o.castShadow;
        delete o.userData.xrayOrig;
      }
    });
  }

  /** Hold a part h mm above where it rests (0 puts it down at once). */
  setLift(id, h) {
    this.anims.delete(id);
    if (h) this.lift.set(id, h); else this.lift.delete(id);
    this.placeY(id);
  }

  /**
   * Animate a held part down onto its pose. 'press': quick push into the sockets with a small rebound;
   * 'fall': drops under gravity and bounces once on the bench.
   */
  drop(id, kind = 'press') {
    const from = this.lift.get(id) ?? (kind === 'press' ? 3 : 6);
    this.lift.set(id, from);
    this.anims.set(id, { from, t: 0, kind });
    this.sv.setContinuous(`drop:${id}`, true);
  }

  stepAnims(dt) {
    for (const [id, a] of this.anims) {
      a.t += dt;
      let h;
      if (a.kind === 'press') {
        // Ease-in push (120 ms), then a 0.25 mm spring back (90 ms).
        const T = 0.12, R = 0.09;
        if (a.t < T) h = a.from * (1 - (a.t / T) ** 2);
        else if (a.t < T + R) h = -0.25 * Math.sin(Math.PI * (a.t - T) / R);
        else h = 0;
        if (a.t >= T + R) this.endAnim(id);
      } else {
        // Visual gravity (scaled so the fall is visible) with one damped bounce.
        const g = 1400;   // mm/s²
        const T = Math.sqrt((2 * a.from) / g);
        const v = g * T * 0.3, B = (2 * v) / g;
        if (a.t < T) h = a.from - 0.5 * g * a.t * a.t;
        else if (a.t < T + B) { const u = a.t - T; h = v * u - 0.5 * g * u * u; }
        else h = 0;
        if (a.t >= T + B) this.endAnim(id);
      }
      if (this.anims.has(id)) this.lift.set(id, h);
      this.placeY(id);
    }
  }

  endAnim(id) {
    this.anims.delete(id);
    this.lift.delete(id);
    this.sv.setContinuous(`drop:${id}`, false);
  }

  placeY(id) {
    const v = this.parts.get(id), pose = this.world.poses.get(id);
    if (!v || !pose) return;
    v.group.position.y = pose.y + (this.lift.get(id) || 0);
    this.sv.invalidate();
  }

  /** Part ids in the current selection (one part, or all parts of a multi-selection). */
  selectedParts() {
    const s = this.selection;
    if (s?.kind === 'part') return [s.id];
    if (s?.kind === 'multi') return s.parts;
    return [];
  }

  selectedWires() {
    const s = this.selection;
    if (s?.kind === 'wire') return [s.id];
    if (s?.kind === 'multi') return s.wires;
    return [];
  }

  selBox(i) {
    while (this.selBoxes.length <= i) {
      const b = new THREE.Box3Helper(new THREE.Box3(), 0x35d0ff);
      b.material.depthTest = false;
      b.renderOrder = 18;
      this.selBoxes.push(b);
      this.selRoot.add(b);
    }
    return this.selBoxes[i];
  }

  sync() {
    const { parts, wires } = this.store.state;
    // Parts.
    for (const [id, v] of this.parts) {
      if (!parts[id] || parts[id].type !== v.type) {
        this.root.remove(v.group);
        this.parts.delete(id);
      }
    }
    for (const p of Object.values(parts)) {
      const def = partDef(p.type);
      let v = this.parts.get(p.id);
      const propsSig = JSON.stringify(p.props);
      if (!v) {
        const group = realize(def.build(p.props));
        group.userData.partId = p.id;
        group.traverse((o) => { o.userData.partId = p.id; });
        this.root.add(group);
        v = { group, type: p.type, propsSig, modelSig: def.modelProps ? JSON.stringify(def.modelProps.map((k) => p.props[k])) : null };
        this.parts.set(p.id, v);
        if (this.xray) this.applyXray(p.id, group);
      } else if (v.propsSig !== propsSig) {
        const modelSig = def.modelProps ? JSON.stringify(def.modelProps.map((k) => p.props[k])) : null;
        if (def.update) def.update(v.group, p.props);
        else if (modelSig !== null && modelSig !== v.modelSig) {
          // The model itself depends on these props (printed value, size, part marking): rebuild it.
          v.modelSig = modelSig;
          this.root.remove(v.group);
          v.group = realize(def.build(p.props));
          v.group.userData.partId = p.id;
          v.group.traverse((o) => { o.userData.partId = p.id; });
          this.root.add(v.group);
          if (this.xray) this.applyXray(p.id, v.group);
        }
        v.propsSig = propsSig;
      }
      const pose = this.world.poses.get(p.id);
      v.group.position.set(pose.x, pose.y + (this.lift.get(p.id) || 0), pose.z);
      v.group.rotation.y = (pose.rot * Math.PI) / 2;
    }
    // Wires: rebuild only those whose geometry inputs changed.
    for (const [id, v] of this.wires) {
      if (!wires[id]) { this.wireRoot.remove(v.group); disposeWire(v.group); this.wires.delete(id); }
    }
    for (const w of Object.values(wires)) {
      const a = this.endInfo(w.a), b = this.endInfo(w.b);
      // Chosen jumper type: M = male pin end, F = female housing end (automatic: whatever fits the pin).
      if (w.ends) { a.kind = w.ends[0] === 'M' ? 'socket' : 'terminal'; b.kind = w.ends[1] === 'M' ? 'socket' : 'terminal'; }
      const sig = JSON.stringify([a, b, w.color, w.waypoints]);
      const v = this.wires.get(w.id);
      if (v && v.sig === sig) continue;
      if (v) { this.wireRoot.remove(v.group); disposeWire(v.group); }
      const group = buildWire(a, b, { color: w.color, waypoints: w.waypoints });
      group.traverse((o) => { o.userData.wireId = w.id; });
      this.wireRoot.add(group);
      this.wires.set(w.id, { group, sig });
    }
    this.refreshHighlight();
  }

  /**
   * Current-flow pulses on the wires while the simulation runs. `currents` (wire id -> amps, a -> b) is
   * refreshed a few times a second; every frame the pulses move by their speed.
   */
  updateFlow(currents, dtMs) {
    const on = this.flowEnabled !== false;
    for (const [id, v] of this.wires) {
      if (currents) {
        const c = currents.get(id);
        // Data lines (no real current) show amber signal pulses; power / load wires show the current.
        v.flowSpeed = !on ? setWireFlow(v.group, 0) : typeof c === 'object' && c ? setWireFlow(v.group, c.signal, FLOW_COLORS.signal, true) : setWireFlow(v.group, c || 0, FLOW_COLORS[this.flowTheme || 'dark']);
      }
      if (v.flowSpeed) stepWireFlow(v.group, v.flowSpeed, dtMs);
    }
  }

  clearFlow() { for (const v of this.wires.values()) { v.flowSpeed = 0; setWireFlow(v.group, 0); } }

  endInfo(end) {
    const pos = this.world.wirePoint(end.part, end.pin);
    const pin = partPins(this.store.state.parts[end.part].type).byId.get(end.pin);
    // A jumper on a board pad clips on like on a terminal (no male pin sticking out under the housing).
    return { x: +pos.x.toFixed(3), y: +pos.y.toFixed(3), z: +pos.z.toFixed(3), kind: pin.kind === 'lead' && pin.padY !== undefined ? 'terminal' : pin.kind };
  }

  select(sel) {
    this.selection = sel;
    this.refreshHighlight();
  }

  setHighlightNet(net) {
    if (net === this.highlightNet) return;
    this.highlightNet = net;
    this.refreshHighlight();
  }

  refreshHighlight() {
    const sel = this.selection;
    // Selection boxes around the selected parts.
    const ids = this.selectedParts().filter((id) => this.parts.has(id));
    ids.forEach((id, i) => {
      const b = this.selBox(i);
      b.box.setFromObject(this.parts.get(id).group).expandByScalar(0.8);
      b.visible = true;
    });
    for (let i = ids.length; i < this.selBoxes.length; i++) this.selBoxes[i].visible = false;
    // Wire halo: selected wires strong, wires in the hovered net soft. The wire keeps its own color.
    const netKeys = new Set(this.highlightNet?.nodes || []);
    const selWires = new Set(this.selectedWires());
    for (const [id, v] of this.wires) {
      const w = this.store.state.wires[id];
      let level = null;
      if (w && (netKeys.has(nodeKey(w.a.part, w.a.pin)) || netKeys.has(nodeKey(w.b.part, w.b.pin)))) level = 'net';
      if (selWires.has(id)) level = 'sel';
      setWireHalo(v.group, level);
    }
    // Waypoint handles for the selected wire.
    this.handleRoot.clear();
    if (sel?.kind === 'wire') {
      const w = this.store.state.wires[sel.id];
      (w?.waypoints || []).forEach((p, i) => {
        const h = waypointHandle(p, i);
        h.userData.wireId = sel.id;
        this.handleRoot.add(h);
      });
    }
  }

  partGroup(id) { return this.parts.get(id)?.group; }
}
