// Shapes: objects you design from basic shapes (the shape designer) and keep in your inventory. Each object is
// a list of primitives (cube, sphere, cylinder, cone, torus, pyramid, capsule, wedge, tube, plate) with size,
// position, rotation and colour, plus a mass and whether it can be pushed. Objects stand on the bench (other
// parts can sit on top) and take part in the Play area as obstacles or things to push, pick and detect.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';
import { fromGeometry, toGeometry, catmullClark, mirror, arrayMod, bounds, type PolyMesh, type V3 } from './mesh.ts';
import { partDef } from '../parts/registry.ts';
import { registerRobotProvider, type PlayCtx, type PlayRobot, type Spawn } from '../play/robots.ts';
import type { Deck, PartDef } from '../types.ts';

export type Prim = 'cube' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'pyramid' | 'capsule' | 'wedge' | 'tube' | 'plate';
export const PRIMS: { id: Prim; label: string; size: [number, number, number] }[] = [
  { id: 'cube', label: 'Cube', size: [40, 40, 40] },
  { id: 'sphere', label: 'Sphere', size: [40, 40, 40] },
  { id: 'cylinder', label: 'Cylinder', size: [40, 50, 40] },
  { id: 'cone', label: 'Cone', size: [40, 50, 40] },
  { id: 'torus', label: 'Torus', size: [50, 14, 50] },
  { id: 'pyramid', label: 'Pyramid', size: [50, 45, 50] },
  { id: 'capsule', label: 'Capsule', size: [24, 60, 24] },
  { id: 'wedge', label: 'Wedge (ramp)', size: [60, 30, 40] },
  { id: 'tube', label: 'Tube', size: [40, 50, 40] },
  { id: 'plate', label: 'Plate', size: [100, 4, 100] },
];
/** One primitive of a design: size (mm, x / y / z), position of its centre (mm, y up from the ground), rotation (degrees), colour. */
/** hole: this shape is cut out of the others (like a drilled hole or a pocket) instead of added. */
/** Modifiers (applied in this order, like Blender's modifier stack): mirror, array, subdivision surface. */
export interface Mods { mirror?: [boolean, boolean, boolean]; array?: { count: number; off: V3 }; subdiv?: number; smooth?: boolean }
export interface ShapeItem {
  prim: Prim; size: [number, number, number]; pos: [number, number, number]; rot: [number, number, number]; color: string;
  /** Legacy: a hole (same as op 'cut'). */
  hole?: boolean;
  /** Boolean operation with the solids before it: add (union), cut (difference), intersect. */
  op?: 'add' | 'cut' | 'intersect';
  /** An editable mesh (Edit mode): vertices in mm around the item's position; replaces the primitive. */
  mesh?: PolyMesh;
  mods?: Mods;
}
export const opOf = (it: ShapeItem) => it.op || (it.hole ? 'cut' : 'add');
export interface Design { id: string; name: string; items: ShapeItem[]; mass: number; dynamic: boolean }

export const itemOf = (prim: Prim, color = '#e17055'): ShapeItem => {
  const s = PRIMS.find((p) => p.id === prim)!.size;
  return { prim, size: [...s] as [number, number, number], pos: [0, s[1] / 2, 0], rot: [0, 0, 0], color };
};

/** The polygon mesh of an item (its own, or its primitive's) with its modifiers applied. */
export function itemMesh(it: ShapeItem, withMods = true): PolyMesh {
  let m = it.mesh || fromGeometry(primGeometry(it));
  if (!withMods || !it.mods) return m;
  const md = it.mods;
  md.mirror?.forEach((on, a) => { if (on) m = mirror(m, a as 0 | 1 | 2); });
  if (md.array && md.array.count > 1) m = arrayMod(m, Math.min(50, md.array.count), md.array.off);
  if (md.subdiv) m = catmullClark(m, Math.min(3, md.subdiv));
  return m;
}
export function geometry(it: ShapeItem): THREE.BufferGeometry {
  if (it.mesh || (it.mods && (it.mods.mirror?.some(Boolean) || (it.mods.array?.count || 0) > 1 || it.mods.subdiv || it.mods.smooth))) return toGeometry(itemMesh(it), !!it.mods?.smooth || !!it.mods?.subdiv);
  return primGeometry(it);
}
function primGeometry(it: ShapeItem): THREE.BufferGeometry {
  const [x, y, z] = it.size;
  switch (it.prim) {
    case 'sphere': return new THREE.SphereGeometry(0.5, 32, 20).scale(x, y, z);
    case 'cylinder': return new THREE.CylinderGeometry(0.5, 0.5, 1, 32).scale(x, y, z);
    case 'cone': return new THREE.ConeGeometry(0.5, 1, 32).scale(x, y, z);
    case 'torus': return new THREE.TorusGeometry(0.5 - 0.14, 0.14, 16, 40).rotateX(Math.PI / 2).scale(x, y / 0.28, z);
    case 'pyramid': return new THREE.ConeGeometry(0.5 * Math.SQRT2, 1, 4).rotateY(Math.PI / 4).scale(x, y, z);
    case 'capsule': return new THREE.CapsuleGeometry(0.5, 1, 8, 20).scale(x, y / 2, z);
    case 'wedge': {
      const s = new THREE.Shape();
      s.moveTo(-0.5, -0.5); s.lineTo(0.5, -0.5); s.lineTo(-0.5, 0.5); s.closePath();
      return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).scale(x, y, z);
    }
    case 'tube': {
      const s = new THREE.Shape(); s.absarc(0, 0, 0.5, 0, Math.PI * 2, false);
      const h = new THREE.Path(); h.absarc(0, 0, 0.36, 0, Math.PI * 2, true); s.holes.push(h);
      return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 32 }).rotateX(-Math.PI / 2).translate(0, -0.5, 0).scale(x, y, z);
    }
    default: return new THREE.BoxGeometry(x, y, z);
  }
}

/** The 3D model of a design (millimetres, standing on y = 0). */
export function buildDesign(d: Design) {
  const g = new THREE.Group();
  if (d.items.some((it) => opOf(it) !== 'add') && d.items.some((it) => opOf(it) === 'add')) {
    try { g.add(carve(d)); return g; } catch (e) { console.warn('[OpenBench] shape cut failed, showing the parts', e); }
  }
  for (const it of d.items) {
    if (opOf(it) !== 'add') continue;
    const m = new THREE.Mesh(geometry(it), new THREE.MeshStandardMaterial({ color: it.color, roughness: 0.55, metalness: 0.05 }));
    m.position.set(...it.pos);
    m.rotation.set(...(it.rot.map((a) => (a * Math.PI) / 180) as [number, number, number]));
    m.castShadow = true; m.receiveShadow = true;
    m.userData.item = it;
    g.add(m);
  }
  return g;
}

/** Solid shapes added together, then every hole cut out of them (constructive solid geometry). */
function carve(d: Design) {
  const ev = new Evaluator();
  ev.useGroups = true;
  const brush = (it: ShapeItem) => {
    const b = new Brush(geometry(it).toNonIndexed(), new THREE.MeshStandardMaterial({ color: it.color, roughness: 0.55, metalness: 0.05 }));
    b.position.set(...it.pos);
    b.rotation.set(...(it.rot.map((a) => (a * Math.PI) / 180) as [number, number, number]));
    b.updateMatrixWorld();
    return b;
  };
  // In list order: each item is added to, cut from, or intersected with what is above it.
  const first = d.items.findIndex((it) => opOf(it) === 'add');
  let acc = brush(d.items[first]);
  for (const it of d.items.slice(first + 1)) acc = ev.evaluate(acc, brush(it), opOf(it) === 'cut' ? SUBTRACTION : opOf(it) === 'intersect' ? INTERSECTION : ADDITION);
  for (const it of d.items.slice(0, first)) if (opOf(it) === 'cut') acc = ev.evaluate(acc, brush(it), SUBTRACTION);
  acc.castShadow = true; acc.receiveShadow = true;
  return acc;
}

/** A physics body for a design (metres): each primitive as a box, sphere or cylinder of its size. */
export function designBody(d: Design) {
  const body = new CANNON.Body({ mass: d.dynamic ? Math.max(0.005, d.mass / 1000) : 0, linearDamping: 0.05, angularDamping: 0.3 });   // rolling resistance
  for (const it of d.items) {
    if (opOf(it) !== 'add') continue;   // cut / intersect items are not in the collision shape (an approximation)
    if (it.mesh || it.mods) {
      // An edited mesh: its bounding box.
      const b = bounds(itemMesh(it));
      const half = new CANNON.Vec3(Math.max(0.0005, (b.hi[0] - b.lo[0]) / 2000), Math.max(0.0005, (b.hi[1] - b.lo[1]) / 2000), Math.max(0.0005, (b.hi[2] - b.lo[2]) / 2000));
      const q = new CANNON.Quaternion().setFromEuler(...(it.rot.map((a) => (a * Math.PI) / 180) as [number, number, number]));
      const c = q.vmult(new CANNON.Vec3((b.lo[0] + b.hi[0]) / 2000, (b.lo[1] + b.hi[1]) / 2000, (b.lo[2] + b.hi[2]) / 2000));
      body.addShape(new CANNON.Box(half), new CANNON.Vec3(it.pos[0] / 1000 + c.x, it.pos[1] / 1000 + c.y, it.pos[2] / 1000 + c.z), q);
      continue;
    }
    const [x, y, z] = it.size.map((v) => v / 1000);
    const shape = it.prim === 'sphere' ? new CANNON.Sphere(Math.max(x, y, z) / 2)
      : it.prim === 'cylinder' || it.prim === 'tube' || it.prim === 'cone' || it.prim === 'capsule' ? new CANNON.Cylinder(x / 2, x / 2, y, 16)
        : new CANNON.Box(new CANNON.Vec3(x / 2, y / 2, z / 2));
    const q = new CANNON.Quaternion().setFromEuler(...(it.rot.map((a) => (a * Math.PI) / 180) as [number, number, number]));
    body.addShape(shape, new CANNON.Vec3(it.pos[0] / 1000, it.pos[1] / 1000, it.pos[2] / 1000), q);
  }
  return body;
}

// ---------------------------------------------------------------- inventory (saved objects)
const KEY = 'openbench.shapes';
export const loadInventory = (): Design[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
export const saveInventory = (list: Design[]) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage off: kept for this session only */ } };

// ---------------------------------------------------------------- part types
const designFrom = (props: Record<string, any>, prim?: Prim): Design => {
  if (props.design?.items) return props.design as Design;
  const it = itemOf(prim || 'cube', props.color || '#e17055');
  it.size = [Number(props.w) || it.size[0], Number(props.h) || it.size[1], Number(props.d) || it.size[2]];
  it.pos = [0, it.size[1] / 2, 0];
  return { id: prim || 'cube', name: PRIMS.find((p) => p.id === prim)?.label || 'Shape', items: [it], mass: Number(props.mass) || 50, dynamic: props.dynamic !== false };
};
/** The top face of a box-like design is a deck: parts dropped on it stand on it. */
const topDeck = (d: Design): Deck[] => {
  const box = new THREE.Box3().setFromObject(buildDesign(d));
  return box.isEmpty() ? [] : [{ x0: box.min.x, x1: box.max.x, z0: box.min.z, z1: box.max.z, y: box.max.y, kind: 'top' }];
};
const common = {
  category: 'Shapes', simulated: true, leaded: false, pins: () => [],
  modelProps: ['w', 'h', 'd', 'color', 'design'],
};
const primDef = (p: (typeof PRIMS)[number]) => ({
  ...common,
  type: `shape-${p.id}`, name: `${p.label}`, aliases: [p.id, 'shape', 'object', 'obstacle', 'block', 'basic shape'],
  description: `A ${p.label.toLowerCase()} for the bench and the Play area: an obstacle, a target to detect, or something to push and pick. Set its size, colour and mass in Properties, or combine shapes in the Shape designer (side panel › Shapes).`,
  defaults: { w: p.size[0], h: p.size[1], d: p.size[2], color: '#e17055', mass: 50, dynamic: true },
  inspector: [
    { key: 'w', label: 'Width (mm)', type: 'number', min: 2, max: 2000, step: 1 },
    { key: 'h', label: 'Height (mm)', type: 'number', min: 2, max: 2000, step: 1 },
    { key: 'd', label: 'Depth (mm)', type: 'number', min: 2, max: 2000, step: 1 },
    { key: 'color', label: 'Colour', type: 'select', options: ['#e17055', '#0984e3', '#00b894', '#fdcb6e', '#6c5ce7', '#2d3436', '#dfe6e9', '#d63031'].map((value) => ({ value, label: value })) },
    { key: 'mass', label: 'Mass (g)', type: 'number', min: 1, max: 50000, step: 1 },
    { key: 'dynamic', label: 'Can be pushed / picked (else fixed)', type: 'toggle' },
  ],
  summary: (props: any) => `${p.label} ${props.w}×${props.h}×${props.d} mm`,
  decks: (props: any) => (p.id === 'cube' || p.id === 'plate' || p.id === 'cylinder' ? topDeck(designFrom(props, p.id)) : []),
  build: (props: any) => buildDesign(designFrom(props, p.id)),
});
const customDef = {
  ...common,
  type: 'custom-object', name: 'My object', hidden: true, aliases: ['my object', 'custom shape'],
  description: 'An object you designed in the Shape designer (side panel › Shapes).',
  defaults: { design: { id: 'empty', name: 'My object', items: [itemOf('cube')], mass: 50, dynamic: true } },
  inspector: [{ key: 'dynamic', label: 'Can be pushed / picked (else fixed)', type: 'toggle' }],
  summary: (props: any) => props.design?.name || 'My object',
  decks: (props: any) => topDeck(designFrom(props)),
  build: (props: any) => buildDesign(designFrom(props)),
};
export const SHAPE_PARTS = [...PRIMS.map(primDef), customDef] as unknown as PartDef[];
export const isShape = (type: string) => type === 'custom-object' || type.startsWith('shape-');

// ---------------------------------------------------------------- Play area: shapes on the bench are objects in the arena
class ShapeObject implements PlayRobot {
  kind = 'object' as const;
  id: string; name: string; ctx: PlayCtx; design: Design; benchPos: { x: number; z: number };
  mesh!: THREE.Object3D; body!: CANNON.Body; start = new CANNON.Vec3();
  constructor(p: any, ctx: PlayCtx) {
    this.id = p.id; this.ctx = ctx;
    const prim = p.type.startsWith('shape-') ? (p.type.slice(6) as Prim) : undefined;
    this.design = { ...designFrom({ ...(partDef(p.type)?.defaults || {}), ...p.props }, prim) };
    if (p.props.dynamic !== undefined) this.design.dynamic = !!p.props.dynamic;
    this.name = this.design.name;
    this.benchPos = { x: p.x, z: p.z };
  }
  spawn(at: Spawn) {
    this.mesh = buildDesign(this.design);
    this.mesh.scale.setScalar(0.001);
    // (A cut / intersected object has one material per boolean group: its first colour names it.)
    this.mesh.traverse((o) => {
      o.userData.label = this.design.name;
      const m = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).material : null;
      const mat = (Array.isArray(m) ? m.find((x: any) => x?.color) : m) as THREE.MeshStandardMaterial | null;
      o.userData.color = mat?.color ? '#' + mat.color.getHexString() : undefined;
    });
    this.ctx.scene.add(this.mesh);
    this.ctx.solids.push(this.mesh);
    this.body = designBody(this.design);
    this.body.material = this.ctx.materials.object;
    this.ctx.physics.addBody(this.body);
    // Where it stands relative to the first robot on the bench is where it stands relative to the robot here.
    const st = this.ctx.store.state, anchor = Object.values(st.parts as Record<string, any>).find((q) => partDef(q.type)?.robot || q.type === 'frame-drone' || /^chassis-/.test(q.type));
    const dx = (this.benchPos.x - (anchor?.x ?? 0)) / 1000, dz = (this.benchPos.z - (anchor?.z ?? 0)) / 1000;
    this.start.set(at.x + dx, 0, at.z + dz);
    this.reset();
  }
  reset() {
    this.body.position.copy(this.start);
    this.body.quaternion.set(0, 0, 0, 1);
    this.body.velocity.setZero(); this.body.angularVelocity.setZero();
    this.sync();
  }
  step() {}
  sync() { this.mesh.position.copy(this.body.position as any); this.mesh.quaternion.copy(this.body.quaternion as any); }
  dispose() {
    this.ctx.physics.removeBody(this.body);
    const i = this.ctx.solids.indexOf(this.mesh);
    if (i >= 0) this.ctx.solids.splice(i, 1);
    this.mesh.removeFromParent();
  }
  telemetry() { return { Object: this.design.name, Mass: `${this.design.mass} g`, Kind: this.design.dynamic ? 'can be pushed' : 'fixed' }; }
  position() { return new THREE.Vector3(this.body.position.x, this.body.position.y, this.body.position.z); }
  /** A loose object the robot arm can pick (dynamic shapes only). */
  loose() { return this.design.dynamic ? { body: this.body, mesh: this.mesh, label: this.design.name } : null; }
}

registerRobotProvider((state) => Object.values(state.parts as Record<string, any>).filter((p) => isShape(p.type)).map((p) => ({
  id: p.id, object: true,
  sig: `${p.type}|${Math.round(p.x)},${Math.round(p.z)}|${JSON.stringify(p.props)}`,
  make: (ctx: PlayCtx) => new ShapeObject(p, ctx),
})));
