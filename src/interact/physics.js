// Bench physics for direct manipulation: parts are solid (footprints cannot overlap), a dragged part slides
// around whatever it bumps into, and leaded parts only drop into holes where their body has room.
//
// Layers: boards, breadboards and modules sit on the bench ("base"). Leaded parts either sit in sockets
// ("plugged", above a base part) or stand loose on the bench ("loose", which then collides like a base part).
import { partDef } from '../parts/registry.ts';
import { rotXZ } from '../core/world.ts';

const GAP = 0.2;        // mm: parts may touch, not interpenetrate
const STEP = 0.5;       // mm per sweep step

export class Physics {
  /** footprint(type, props) -> local {x0, x1, z0, z1, h} */
  constructor(store, world, footprint) {
    Object.assign(this, { store, world, footprint });
    this.enabled = true;      // off: parts pass through each other (holes must still be free to plug in)
  }

  /** World-space XZ box of a part at a pose (rot in quarter turns). */
  box(id, x, z, rot) {
    const p = this.store.state.parts[id];
    const f = this.footprint(p.type, p.props);
    const [ax, az] = rotXZ(f.x0, f.z0, rot), [bx, bz] = rotXZ(f.x1, f.z1, rot);
    return { x0: x + Math.min(ax, bx) + GAP, x1: x + Math.max(ax, bx) - GAP, z0: z + Math.min(az, bz) + GAP, z1: z + Math.max(az, bz) - GAP };
  }

  layer(id) {
    const def = partDef(this.store.state.parts[id].type);
    if (def.decks) return 'frame';   // frames carry parts on their decks: never in the way
    if (!def.leaded) return 'base';
    return this.world.baseOf.has(id) ? 'plugged' : 'loose';
  }

  /** Other parts (not in `ignore`) of the given layers whose boxes overlap `b`. */
  overlaps(b, layers, ignore) {
    const out = [];
    if (!this.enabled) return out;
    for (const id of Object.keys(this.store.state.parts)) {
      if (ignore.has(id) || !layers.includes(this.layer(id))) continue;
      const pose = this.world.poses.get(id);
      if (!pose) continue;
      const o = this.box(id, pose.x, pose.z, pose.rot);
      if (b.x0 < o.x1 && b.x1 > o.x0 && b.z0 < o.z1 && b.z1 > o.z0) out.push({ id, o });
    }
    return out;
  }

  /** True if a leaded part's body at (x, z) would hit another component's body (used to pick holes). */
  bodyBlocked(id, x, z, rot, ignore = new Set([id])) {
    return this.overlaps(this.box(id, x, z, rot), ['plugged', 'loose'], ignore).length > 0;
  }

  /** True if a loose leaded part standing at (x, z) would sit inside a board or another part. */
  looseBlocked(id, x, z, rot, ignore = new Set([id])) {
    return this.overlaps(this.box(id, x, z, rot), ['base', 'plugged', 'loose'], ignore).length > 0;
  }

  /**
   * Height (world y) of the tallest part whose footprint lies under a part at (x, z): a carried component
   * is held above it, so it passes over a sensor or a board instead of through it. Collision off: 0.
   */
  topUnder(id, x, z, rot, ignore = new Set([id])) {
    let top = this.world.deckUnder?.(id, x, z)?.y || 0;   // carried over a frame: just above its deck
    for (const { id: o } of this.overlaps(this.box(id, x, z, rot), ['base', 'plugged', 'loose'], ignore)) {
      const p = this.store.state.parts[o], pose = this.world.poses.get(o);
      top = Math.max(top, (pose?.y || 0) + this.footprint(p.type, p.props).h);
    }
    return top;
  }

  /** True if any moving part, offset by (dx, dz) from its start pose, overlaps a solid part. */
  groupBlocked(moves, dx, dz, ignore) {
    return moves.some((m) => this.overlaps(this.box(m.id, m.x + dx, m.z + dz, m.rot), ['base', 'loose'], ignore).length > 0);
  }

  /**
   * Swept move of a group of bench-level parts from offset (fx, fz) towards (tx, tz), in small steps.
   * Each step tries the full step, then each axis alone, so a part pushed against an obstacle stops at
   * its edge and slides along it instead of passing through. moves: [{ id, x, z, rot }] start poses.
   */
  sweep(moves, fx, fz, tx, tz, ignore) {
    if (!moves.length) return { dx: tx, dz: tz };
    const n = Math.max(1, Math.ceil(Math.hypot(tx - fx, tz - fz) / STEP));
    const sx = (tx - fx) / n, sz = (tz - fz) / n;
    let dx = fx, dz = fz;
    for (let i = 0; i < n; i++) {
      if (!this.groupBlocked(moves, dx + sx, dz + sz, ignore)) { dx += sx; dz += sz; continue; }
      const canX = sx && !this.groupBlocked(moves, dx + sx, dz, ignore);
      const canZ = sz && !this.groupBlocked(moves, dx, dz + sz, ignore);
      if (canX) dx += sx; else if (canZ) dz += sz; else break;
    }
    return { dx, dz };
  }
}
