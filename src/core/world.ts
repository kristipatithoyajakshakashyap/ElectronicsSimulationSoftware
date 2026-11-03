// Derived scene facts computed from the project state: part poses, pin positions,
// which leads sit in which sockets, which sockets are taken, and the electrical nets.
import { partDef, partPins } from '../parts/registry.ts';
import { buildNetlist, nodeKey } from '../circuit/netlist.ts';
import { formatResistance } from '../parts/resistor-code.js';
import { specsFor } from '../parts/specs.js';
import type { PartInstance, Project, CircuitDescription, Deck } from '../types.ts';
import type { Netlist, Net } from '../circuit/netlist.ts';

/** Anything with the project state (the Store, or a plain { state } for an offline copy). */
export interface StateSource { state: Project }
/** A hole / terminal a lead or wire can go into, in world coordinates. */
export interface Socket { key: string; part: string; pin: string; x: number; y: number; z: number; male: boolean }
export interface Pose { x: number; y: number; z: number; rot: number }
export interface Fit { y: number; sockets: Socket[]; leads: { id: string; x: number; z: number }[] }
export interface Vec3 { x: number; y: number; z: number }

const TOL = 0.35;   // mm: a lead within this distance of a socket is inserted

/** Human name for a part, e.g. "red LED", "220 Ω resistor", or the user's label. */
export function displayName(p: PartInstance): string {
  if (p.label) return p.label;
  if (p.type === 'led') return `${p.props.color} LED`;
  if (p.type === 'resistor') return `${formatResistance(p.props.ohms as number)} resistor`;
  return partDef(p.type).name;
}
const CELL = 2;

/** Rotate a local (x, z) by rot * 90° about +Y, matching Object3D.rotation.y = rot * PI / 2. */
export function rotXZ(x: number, z: number, rot: number): [number, number] {
  switch (((rot % 4) + 4) % 4) {
    case 1: return [z, -x];
    case 2: return [-x, -z];
    case 3: return [-z, x];
    default: return [x, z];
  }
}

class SocketIndex {
  cells = new Map<string, Socket[]>();
  all: Socket[] = [];
  add(s: Socket) {
    this.all.push(s);
    const k = `${Math.floor(s.x / CELL)},${Math.floor(s.z / CELL)}`;
    if (!this.cells.has(k)) this.cells.set(k, []);
    this.cells.get(k)!.push(s);
  }
  /** Sockets within radius of (x, z), nearest first. */
  near(x: number, z: number, radius: number): Socket[] {
    const out: { s: Socket; d: number }[] = [];
    const r = Math.ceil(radius / CELL);
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      for (const s of this.cells.get(`${cx + i},${cz + j}`) || []) {
        const d = Math.hypot(s.x - x, s.z - z);
        if (d <= radius) out.push({ s, d });
      }
    }
    return out.sort((a, b) => a.d - b.d).map((o) => o.s);
  }
}

export class World {
  store: StateSource;
  poses!: Map<string, Pose>;
  sockets!: SocketIndex;
  /** Male header pins on boards: female connectors plug onto them. */
  males!: SocketIndex;
  socketByKey!: Map<string, Socket>;
  /** Lead node key -> socket node key. */
  leadIn!: Map<string, string>;
  /** Socket / terminal node key -> 'lead' or the id of a wire ending there. */
  occupant!: Map<string, string>;
  /** Leaded part id -> base part id it is plugged into. */
  baseOf!: Map<string, string>;
  /** Part id -> frame (chassis, drone frame, motor …) it stands on, and which deck of it. */
  mountOf!: Map<string, { frame: string; deck: Deck }>;
  netlist!: Netlist;

  constructor(store: StateSource) {
    this.store = store;
    this.update();
  }

  update() {
    const { parts, wires } = this.store.state;
    this.poses = new Map();
    this.sockets = new SocketIndex();
    this.males = new SocketIndex();   // male header pins on boards: female connectors plug onto them
    this.socketByKey = new Map();
    this.leadIn = new Map();      // lead node key -> socket node key
    this.occupant = new Map();    // socket/terminal node key -> 'lead' | wire id
    this.baseOf = new Map();      // leaded part id -> base part id it is plugged into

    this.mountOf = new Map();
    // 1. Base parts (boards, breadboards, batteries) sit on the bench, or on the deck of a frame they stand on.
    const bases = Object.values(parts).filter((p) => !partDef(p.type).leaded);
    for (const p of bases) this.poses.set(p.id, { x: p.x, y: 0, z: p.z, rot: p.rot });
    for (let pass = 0; pass < 3; pass++) {   // frames on frames (a prop on a motor on a drone frame)
      for (const p of bases) {
        const m = this.deckUnder(p.id, p.x, p.z);
        if (m) { this.poses.get(p.id)!.y = m.y; this.mountOf.set(p.id, { frame: m.frame, deck: m.deck }); }
      }
    }
    for (const p of bases) {
      for (const pin of partPins(p.type).list) {
        if (pin.kind !== 'socket' && pin.kind !== 'terminal') continue;
        const w = this.pinWorld(p.id, pin.id);
        const s: Socket = { key: nodeKey(p.id, pin.id), part: p.id, pin: pin.id, ...w, male: pin.kind === 'terminal' };
        (s.male ? this.males : this.sockets).add(s);
        this.socketByKey.set(s.key, s);
      }
    }
    // 2. Wire ends occupy sockets/terminals.
    for (const w of Object.values(wires)) {
      for (const end of [w.a, w.b]) this.occupant.set(nodeKey(end.part, end.pin), w.id);
    }
    // 3. Leaded parts: plugged in if every lead lands on a free socket at one height.
    for (const p of Object.values(parts)) {
      const def = partDef(p.type);
      if (!def.leaded) continue;
      const fit = this.fit(p, p.x, p.z, p.rot);
      if (fit) {
        this.poses.set(p.id, { x: p.x, y: fit.y, z: p.z, rot: p.rot });
        fit.sockets.forEach((s, i) => {
          this.leadIn.set(nodeKey(p.id, fit.leads[i].id), s.key);
          this.occupant.set(s.key, 'lead');
        });
        this.baseOf.set(p.id, fit.sockets[0].part);
      } else if (p.props?.headers === 'up' || p.props?.headers === 'none') {
        // No legs below: the board lies flat on the bench (its PCB bottom at y = 0).
        const lead = partPins(p.type).list.find((q) => q.kind === 'lead' && q.padY !== undefined);
        this.poses.set(p.id, { x: p.x, y: lead ? -(lead.padY! - 1.6) : 0, z: p.z, rot: p.rot });
      } else {
        const m = this.deckUnder(p.id, p.x, p.z);
        if (m) this.mountOf.set(p.id, { frame: m.frame, deck: m.deck });
        this.poses.set(p.id, { x: p.x, y: (def.insertDepth ?? 0) + (m?.y ?? 0), z: p.z, rot: p.rot });
      }
    }
    this.buildNets();
  }

  /** Indexes a part's leads can go into: holes, and for female connectors also male header pins. */
  targets(part: PartInstance): SocketIndex[] { return partDef(part.type).mates === 'male' ? [this.sockets, this.males] : [this.sockets]; }

  /** Sockets (or male pins) that the part's leads would occupy at (x, z, rot), or null. */
  fit(part: PartInstance, x: number, z: number, rot: number, opts: { ignoreWires?: boolean } = {}): Fit | null {
    if (part.props?.headers === 'up' || part.props?.headers === 'none') return null;   // no legs pointing down
    for (const index of this.targets(part)) {
      const f = this.fitIn(index, part, x, z, rot, opts);
      if (f) return f;
    }
    return null;
  }

  fitIn(index: SocketIndex, part: PartInstance, x: number, z: number, rot: number, { ignoreWires = false }: { ignoreWires?: boolean } = {}): Fit | null {
    const leads = partPins(part.type).list.filter((pin) => pin.kind === 'lead');
    const sockets: Socket[] = [];
    for (const lead of leads) {
      const [dx, dz] = rotXZ(lead.x, lead.z, rot);
      const s = index.near(x + dx, z + dz, TOL)[0];
      if (!s) return null;
      const occ = this.occupant.get(s.key);
      if (occ && occ !== 'lead' && !ignoreWires) return null;
      if (occ === 'lead' && !this.isOwnLead(part.id, s.key)) return null;
      if (sockets.length && Math.abs(s.y - sockets[0].y) > 0.01) return null;
      sockets.push(s);
    }
    if (!sockets.length) return null;
    // On male pins the connector housing sits on the header plastic, the pins inside its receptacles.
    const y = sockets[0].male ? sockets[0].y - (partDef(part.type).mateDepth ?? 6.1) : sockets[0].y;
    return { y, sockets, leads };
  }

  isOwnLead(partId: string, socketKey: string) {
    for (const [lead, sock] of this.leadIn) if (sock === socketKey && lead.startsWith(`${partId}:`)) return true;
    return false;
  }

  /**
   * Snap a leaded part being dragged to (x, z): if its first lead is near a socket and all leads fit,
   * return the snapped position. Otherwise return the free position.
   */
  snap(part: PartInstance, x: number, z: number, rot: number, { radius = 3.0, accept }: { radius?: number; accept?: (x: number, z: number) => boolean } = {}): { x: number; z: number; y: number; inserted: boolean; sockets?: Socket[] } {
    const leads = partPins(part.type).list.filter((pin) => pin.kind === 'lead');
    const [l0x, l0z] = rotXZ(leads[0].x, leads[0].z, rot);
    // `accept(x, z)` lets the caller veto a fit (e.g. the body would hit a neighbouring component).
    const cands = this.targets(part).flatMap((index) => index.near(x + l0x, z + l0z, radius).slice(0, radius > 3 ? 40 : 12));
    for (const s of cands) {
      const sx = s.x - l0x, sz = s.z - l0z;
      const fit = this.fit(part, sx, sz, rot);
      if (fit && (!accept || accept(sx, sz))) return { x: sx, z: sz, y: fit.y, inserted: true, sockets: fit.sockets };
    }
    return { x, z, y: partDef(part.type).insertDepth ?? 0, inserted: false };
  }

  pinWorld(partId: string, pinId: string): Vec3 {
    const part = this.store.state.parts[partId];
    const pose = this.poses.get(partId)!;
    const pin = partPins(part.type).byId.get(pinId)!;
    const [dx, dz] = rotXZ(pin.x, pin.z, pose.rot);
    return { x: pose.x + dx, y: pose.y + pin.y, z: pose.z + dz };
  }

  /**
   * Where a wire attaches to a pin: the pin itself, or for a board / module leg (header pin pointing down)
   * the top of its pad, where a female jumper clips on.
   */
  wirePoint(partId: string, pinId: string): Vec3 {
    const pin = partPins(this.store.state.parts[partId].type).byId.get(pinId)!;
    const w = this.pinWorld(partId, pinId);
    if (pin.kind === 'lead' && pin.padY !== undefined) {
      // Pins up: the jumper slides over the male pin (tip 8.6 mm above the PCB); otherwise it clips on the pad.
      const up = this.store.state.parts[partId].props?.headers === 'up';
      w.y = this.poses.get(partId)!.y + pin.padY + (up ? 8.6 : 0.05);
    }
    return w;
  }

  /** Every pin a wire can attach to: sockets, terminals and the pads of board / module header legs. */
  wireTargets(): (Vec3 & { part: string; pin: string; key: string })[] {
    const out: (Vec3 & { part: string; pin: string; key: string })[] = [];
    for (const p of Object.values(this.store.state.parts)) {
      for (const pin of partPins(p.type).list) {
        if (pin.kind === 'lead' && pin.padY === undefined) continue;
        out.push({ part: p.id, pin: pin.id, key: nodeKey(p.id, pin.id), ...this.wirePoint(p.id, pin.id) });
      }
    }
    return out;
  }

  /** Parts plugged into the given base part, and everything standing on it if it is a frame (they move with it). */
  childrenOf(baseId: string): string[] {
    const out = new Set<string>();
    const visit = (id: string) => {
      for (const [c, b] of this.baseOf) if (b === id && !out.has(c)) { out.add(c); visit(c); }
      for (const [c, m] of this.mountOf || []) if (m.frame === id && !out.has(c)) { out.add(c); visit(c); }
    };
    visit(baseId);
    out.delete(baseId);
    return [...out];
  }

  /** Decks of a part (world rectangles at world height), if it is a frame. */
  decksOf(id: string): (Deck & { frame: string })[] {
    const p = this.store.state.parts[id];
    const def = p && partDef(p.type);
    if (!def?.decks) return [];
    const pose = this.poses.get(id);
    if (!pose) return [];
    const list = typeof def.decks === 'function' ? def.decks({ ...(def.defaults || {}), ...p.props }) : def.decks;
    return list.map((d, i) => {
      const [ax, az] = rotXZ(d.x0, d.z0, pose.rot), [bx, bz] = rotXZ(d.x1, d.z1, pose.rot);
      return { ...d, index: d.index ?? i, frame: id, x0: pose.x + Math.min(ax, bx), x1: pose.x + Math.max(ax, bx), z0: pose.z + Math.min(az, bz), z1: pose.z + Math.max(az, bz), y: pose.y + d.y };
    });
  }

  /** The highest frame deck under a point (not the part's own, nor one of its own children). */
  deckUnder(id: string | null, x: number, z: number): { frame: string; deck: Deck; y: number } | null {
    let best: { frame: string; deck: Deck; y: number } | null = null;
    for (const f of Object.values(this.store.state.parts)) {
      if (f.id === id || !partDef(f.type)?.decks) continue;
      if (id && this.isMountedOn(f.id, id)) continue;
      for (const d of this.decksOf(f.id)) {
        if (x >= d.x0 && x <= d.x1 && z >= d.z0 && z <= d.z1 && (!best || d.y > best.y)) best = { frame: f.id, deck: d, y: d.y };
      }
    }
    return best;
  }

  /** True if part a stands (directly or through other parts) on part b. */
  isMountedOn(a: string, b: string): boolean {
    for (let cur = this.mountOf?.get(a), n = 0; cur && n < 8; cur = this.mountOf.get(cur.frame), n++) if (cur.frame === b) return true;
    return false;
  }

  buildNets() {
    const { parts, wires } = this.store.state;
    const nodes: string[] = [], groups: string[][] = [], links: [string, string][] = [], names: Record<string, string> = {};
    for (const p of Object.values(parts)) {
      const def = partDef(p.type);
      for (const pin of partPins(p.type).list) {
        const k = nodeKey(p.id, pin.id);
        nodes.push(k);
        if (pin.net) names[k] = pin.net;
      }
      for (const g of def.groups?.() || []) groups.push(g.map((pin: string) => nodeKey(p.id, pin)));
    }
    for (const w of Object.values(wires)) links.push([nodeKey(w.a.part, w.a.pin), nodeKey(w.b.part, w.b.pin)]);
    for (const [lead, sock] of this.leadIn) links.push([lead, sock]);
    this.netlist = buildNetlist({ nodes, groups, links, names });
  }

  /** Plain description of the circuit for the code generator and checks. */
  circuitDescription({ includeUnplugged = false }: { includeUnplugged?: boolean } = {}): CircuitDescription {
    const { parts } = this.store.state;
    // devices: how many distinct non-breadboard parts touch each net.
    const out: CircuitDescription = {
      hasBoard: false, parts: [], unplugged: [],
      nets: this.netlist.nets.map((n) => ({
        id: n.id, named: n.named,
        devices: new Set(n.nodes.map((k) => k.split(':')[0]).filter((id) => parts[id] && !/^breadboard/.test(parts[id].type))).size,
        // Part pins on this net (breadboard holes left out), and the number of wires touching it.
        members: n.nodes.map((k) => { const i = k.indexOf(':'); return { part: k.slice(0, i), pin: k.slice(i + 1) }; })
          .filter((m) => parts[m.part] && !/^breadboard/.test(parts[m.part].type)),
        wires: n.nodes.filter((k) => { const o = this.occupant.get(k); return !!o && o !== 'lead'; }).length,
      })),
    };
    const boards = Object.values(parts).filter((p) => partDef(p.type).mcu);
    const active = boards.find((b) => b.id === this.store.state.activeBoard) || boards[0];
    if (active) {
      const mcu = partDef(active.type).mcu!;
      out.hasBoard = true;
      out.board = {
        id: active.id, type: active.type, name: partDef(active.type).name, vcc: mcu.vcc, adcMax: mcu.adcMax, ledBuiltin: mcu.ledBuiltin,
        mcu: mcu.id, langs: mcu.langs || ['cpp'], i2c: mcu.i2c || null,
        io: Object.fromEntries(mcu.pins.map((p: any) => [p.net, { code: p.code, gpio: p.gpio, pwm: p.pwm, adc: p.adc, out: p.out, note: p.note }])),
      };
    }
    for (const p of Object.values(this.store.state.parts)) {
      if (partDef(p.type).mcu) continue;
      const def = partDef(p.type);
      if (/^breadboard/.test(p.type) || p.type === 'perfboard') continue;
      // A component counts when its legs are in holes, or when jumper wires go straight to its pins (a module on
      // the bench wired with female jumpers is a normal, working connection).
      const wired = def.leaded && partPins(p.type).list.some((pin) => { const o = this.occupant.get(nodeKey(p.id, pin.id)); return !!o && o !== 'lead'; });
      if (def.leaded && !this.baseOf.has(p.id) && !wired && !includeUnplugged) {
        out.unplugged.push({ id: p.id, type: p.type, name: displayName(p), props: p.props, category: def.category, pins: {}, holes: {}, pinLabels: Object.fromEntries(partPins(p.type).list.map((q) => [q.id, q.label || q.id])) });
        continue;
      }
      const pins: Record<string, number> = {};
      for (const pin of partPins(p.type).list) pins[pin.id] = this.netlist.netOf.get(nodeKey(p.id, pin.id))!;
      // Where each leg sits on the breadboard ("j30"), and the supply rating from the datasheet table.
      const holes: Record<string, string> = {};
      for (const pin of partPins(p.type).list) { const sk = this.leadIn.get(nodeKey(p.id, pin.id)); if (sk) holes[pin.id] = sk.split(':')[1]; }
      let spec: Record<string, string> = {};
      try { spec = specsFor(def, p.props) || {}; } catch { /* no specs */ }
      const supply = spec.Supply || spec['Operating voltage'] || spec['Logic level'] || spec.Voltage || '';
      out.parts.push({ id: p.id, type: p.type, name: displayName(p), props: p.props, pins, holes, supply: String(supply), category: def.category, leaded: !!def.leaded, pinLabels: Object.fromEntries(partPins(p.type).list.map((q) => [q.id, q.label || q.id])) });
    }
    return out;
  }

  netOf(key: string): Net | null {
    const id = this.netlist.netOf.get(key);
    return id === undefined ? null : this.netlist.nets[id];
  }
}
