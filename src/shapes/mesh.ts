// Editable polygon meshes for the shape designer (Blender-style Edit mode): vertices + polygons (any number of
// corners, counter-clockwise seen from outside). Pure operations, each returns a new mesh: extrude, inset,
// subdivide, merge, fill, delete, flip, and the modifiers (Catmull–Clark subdivision surface, mirror, array).
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export interface PolyMesh { v: number[]; f: number[][] }
export type V3 = [number, number, number];

export const vert = (m: PolyMesh, i: number): V3 => [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const avg = (ps: V3[]): V3 => mul(ps.reduce(add, [0, 0, 0] as V3), 1 / Math.max(1, ps.length));
const clone = (m: PolyMesh): PolyMesh => ({ v: [...m.v], f: m.f.map((p) => [...p]) });
const push = (m: PolyMesh, p: V3) => { m.v.push(p[0], p[1], p[2]); return m.v.length / 3 - 1; };
export const vcount = (m: PolyMesh) => m.v.length / 3;

/** Face normal (Newell's method, works for any polygon). */
export function faceNormal(m: PolyMesh, f: number[]): V3 {
  let n: V3 = [0, 0, 0];
  for (let i = 0; i < f.length; i++) {
    const a = vert(m, f[i]), b = vert(m, f[(i + 1) % f.length]);
    n = add(n, [(a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1])]);
  }
  return norm(n);
}
export const faceCenter = (m: PolyMesh, f: number[]) => avg(f.map((i) => vert(m, i)));
const ekey = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`);
/** Every edge once: [a, b]. */
export function edges(m: PolyMesh): [number, number][] {
  const seen = new Map<string, [number, number]>();
  for (const f of m.f) for (let i = 0; i < f.length; i++) { const a = f[i], b = f[(i + 1) % f.length]; const k = ekey(a, b); if (!seen.has(k)) seen.set(k, [a, b]); }
  return [...seen.values()];
}

// ---------------------------------------------------------------- conversion
/** Any three.js geometry as a polygon mesh: welded vertices, coplanar triangle pairs joined into quads. */
export function fromGeometry(g: THREE.BufferGeometry): PolyMesh {
  const ng = g.index ? g.toNonIndexed() : g.clone();
  ng.deleteAttribute('normal'); ng.deleteAttribute('uv');
  const w = mergeVertices(ng, 1e-4);
  const pos = w.getAttribute('position'), idx = w.getIndex()!;
  const v: number[] = [];
  for (let i = 0; i < pos.count; i++) v.push(pos.getX(i), pos.getY(i), pos.getZ(i));
  const tris: number[][] = [];
  for (let i = 0; i < idx.count; i += 3) {
    const t = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
    if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) tris.push(t);
  }
  const m: PolyMesh = { v, f: [] };
  // Join two triangles sharing an edge when they are coplanar and the quad is convex.
  const byEdge = new Map<string, number[]>();
  tris.forEach((t, ti) => { for (let k = 0; k < 3; k++) { const key = ekey(t[k], t[(k + 1) % 3]); if (!byEdge.has(key)) byEdge.set(key, []); byEdge.get(key)!.push(ti); } });
  const used = new Set<number>();
  tris.forEach((t, ti) => {
    if (used.has(ti)) return;
    const n0 = faceNormal(m, t);
    for (let k = 0; k < 3; k++) {
      const a = t[k], b = t[(k + 1) % 3], c = t[(k + 2) % 3];
      const other = (byEdge.get(ekey(a, b)) || []).find((o) => o !== ti && !used.has(o));
      if (other === undefined) continue;
      const u = tris[other], d = u.find((x) => x !== a && x !== b)!;
      const n1 = faceNormal(m, u);
      if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] < 0.9999) continue;
      const quad = [c, a, d, b];
      // Convex check: every corner turns the same way as the normal.
      const ok = quad.every((_, i) => { const p = vert(m, quad[i]), q = vert(m, quad[(i + 1) % 4]), r = vert(m, quad[(i + 2) % 4]); const cr = cross(sub(q, p), sub(r, q)); return cr[0] * n0[0] + cr[1] * n0[1] + cr[2] * n0[2] > 1e-9; });
      if (!ok) continue;
      m.f.push(quad); used.add(ti); used.add(other);
      return;
    }
    m.f.push(t); used.add(ti);
  });
  return m;
}
/** Triangulated geometry (flat or smooth normals) for drawing. faceOf maps each triangle to its polygon. */
export function toGeometry(m: PolyMesh, smooth = false) {
  const pos: number[] = [], faceOf: number[] = [];
  m.f.forEach((f, fi) => { for (let i = 1; i < f.length - 1; i++) { for (const k of [f[0], f[i], f[i + 1]]) pos.push(...vert(m, k)); faceOf.push(fi); } });
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // uv too: the boolean (CSG) operations expect it.
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  if (smooth) { g = mergeVertices(g, 1e-4); g.computeVertexNormals(); } else g.computeVertexNormals();
  (g as any).userData = { faceOf };
  return g;
}

// ---------------------------------------------------------------- edit operations
/** Vertices of a selection (vertex indices, edges [a,b] or face indices). */
export function selVerts(m: PolyMesh, mode: 'vert' | 'edge' | 'face', sel: number[]): number[] {
  if (mode === 'vert') return [...new Set(sel)];
  if (mode === 'edge') { const E = edges(m); return [...new Set(sel.flatMap((e) => E[e] || []))]; }
  return [...new Set(sel.flatMap((f) => m.f[f] || []))];
}
/** Move / rotate / scale vertices with a matrix (about their own centre for rotate and scale). */
export function transformVerts(m: PolyMesh, ids: number[], mat: THREE.Matrix4): PolyMesh {
  const out = clone(m), p = new THREE.Vector3();
  for (const i of ids) { p.set(...vert(m, i)).applyMatrix4(mat); out.v[i * 3] = p.x; out.v[i * 3 + 1] = p.y; out.v[i * 3 + 2] = p.z; }
  return out;
}
/** Extrude a region of faces along its average normal by `dist` (mm); side walls join it to the rest. */
export function extrude(m: PolyMesh, faces: number[], dist: number): { mesh: PolyMesh; faces: number[] } {
  const out = clone(m);
  const sel = new Set(faces);
  const n = norm(avg(faces.map((f) => faceNormal(m, m.f[f]))));
  // Boundary edges of the region: used by exactly one selected face (in that face's winding).
  const count = new Map<string, number>();
  for (const f of faces) { const p = m.f[f]; for (let i = 0; i < p.length; i++) { const k = ekey(p[i], p[(i + 1) % p.length]); count.set(k, (count.get(k) || 0) + 1); } }
  const dup = new Map<number, number>();
  for (const f of faces) for (const i of m.f[f]) if (!dup.has(i)) dup.set(i, push(out, add(vert(m, i), mul(n, dist))));
  for (const f of faces) {
    const p = m.f[f];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      if (count.get(ekey(a, b)) === 1) out.f.push([a, b, dup.get(b)!, dup.get(a)!]);
    }
    out.f[f] = p.map((i) => dup.get(i)!);
  }
  void sel;
  return { mesh: out, faces };
}
/** Inset each face: a smaller copy inside it, joined by a ring of quads (t = 0..1 of the way to the centre). */
export function inset(m: PolyMesh, faces: number[], t: number): { mesh: PolyMesh; faces: number[] } {
  const out = clone(m);
  for (const f of faces) {
    const p = m.f[f], c = faceCenter(m, p);
    const inner = p.map((i) => push(out, add(vert(m, i), mul(sub(c, vert(m, i)), t))));
    for (let i = 0; i < p.length; i++) out.f.push([p[i], p[(i + 1) % p.length], inner[(i + 1) % p.length], inner[i]]);
    out.f[f] = inner;
  }
  return { mesh: out, faces };
}
/** Split faces: every edge at its middle, quads into 4 quads, other polygons into a fan around their centre. */
export function subdivide(m: PolyMesh, faces?: number[]): PolyMesh {
  const out = clone(m);
  const which = new Set(faces ?? m.f.map((_, i) => i));
  const mid = new Map<string, number>();
  const midOf = (a: number, b: number) => { const k = ekey(a, b); if (!mid.has(k)) mid.set(k, push(out, mul(add(vert(m, a), vert(m, b)), 0.5))); return mid.get(k)!; };
  const keep: number[][] = [];
  m.f.forEach((p, fi) => {
    if (!which.has(fi)) {
      // Unselected neighbours take the new edge midpoints into their outline (no cracks).
      const q: number[] = [];
      for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; q.push(a); const k = ekey(a, b); if (mid.has(k)) q.push(mid.get(k)!); }
      keep.push(q);
      return;
    }
    const c = push(out, faceCenter(m, p));
    for (let i = 0; i < p.length; i++) {
      const a = p[i], prev = p[(i - 1 + p.length) % p.length], next = p[(i + 1) % p.length];
      keep.push([a, midOf(a, next), c, midOf(prev, a)]);
    }
  });
  // Faces that were processed before a neighbour created a midpoint: re-check outlines.
  out.f = keep.map((p) => {
    const q: number[] = [];
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; q.push(a); const k = ekey(a, b); const mm = mid.get(k); if (mm !== undefined && mm !== b && mm !== a && !p.includes(mm)) q.push(mm); }
    return q;
  });
  return out;
}
/** Catmull–Clark subdivision surface (the smooth "Subdivision Surface" modifier), level times. */
export function catmullClark(m0: PolyMesh, level = 1): PolyMesh {
  let m = m0;
  for (let l = 0; l < level; l++) {
    const nv = vcount(m);
    const out: PolyMesh = { v: [], f: [] };
    const fp = m.f.map((f) => faceCenter(m, f));
    const edgeFaces = new Map<string, number[]>();
    m.f.forEach((f, fi) => { for (let i = 0; i < f.length; i++) { const k = ekey(f[i], f[(i + 1) % f.length]); if (!edgeFaces.has(k)) edgeFaces.set(k, []); edgeFaces.get(k)!.push(fi); } });
    const vFaces: number[][] = Array.from({ length: nv }, () => []), vEdges: string[][] = Array.from({ length: nv }, () => []);
    m.f.forEach((f, fi) => f.forEach((i) => vFaces[i].push(fi)));
    for (const k of edgeFaces.keys()) { const [a, b] = k.split('_').map(Number); vEdges[a].push(k); vEdges[b].push(k); }
    // New vertex points.
    for (let i = 0; i < nv; i++) {
      const P = vert(m, i), es = vEdges[i];
      const boundary = es.filter((k) => edgeFaces.get(k)!.length === 1);
      if (boundary.length) {
        const ends = boundary.map((k) => { const [a, b] = k.split('_').map(Number); return vert(m, a === i ? b : a); });
        out.v.push(...add(mul(P, 0.75), mul(avg(ends), 0.25)));
        continue;
      }
      const n = vFaces[i].length || 1;
      const F = avg(vFaces[i].map((f) => fp[f]));
      const R = avg(es.map((k) => { const [a, b] = k.split('_').map(Number); return mul(add(vert(m, a), vert(m, b)), 0.5); }));
      out.v.push(...mul(add(add(F, mul(R, 2)), mul(P, n - 3)), 1 / n));
    }
    const fIdx = fp.map((p) => push(out, p));
    const eIdx = new Map<string, number>();
    for (const [k, fs] of edgeFaces) {
      const [a, b] = k.split('_').map(Number);
      const e = fs.length === 2 ? avg([vert(m, a), vert(m, b), fp[fs[0]], fp[fs[1]]]) : mul(add(vert(m, a), vert(m, b)), 0.5);
      eIdx.set(k, push(out, e));
    }
    m.f.forEach((f, fi) => {
      for (let i = 0; i < f.length; i++) {
        const a = f[i], prev = f[(i - 1 + f.length) % f.length], next = f[(i + 1) % f.length];
        out.f.push([a, eIdx.get(ekey(a, next))!, fIdx[fi], eIdx.get(ekey(prev, a))!]);
      }
    });
    m = out;
  }
  return m;
}
/** Merge vertices into one at their centre (faces that collapse are removed). */
export function mergeAt(m: PolyMesh, ids: number[]): PolyMesh {
  if (ids.length < 2) return m;
  const out = clone(m);
  const c = avg(ids.map((i) => vert(m, i))), keep = ids[0];
  out.v[keep * 3] = c[0]; out.v[keep * 3 + 1] = c[1]; out.v[keep * 3 + 2] = c[2];
  const s = new Set(ids);
  out.f = out.f.map((p) => { const q = p.map((i) => (s.has(i) ? keep : i)); return q.filter((x, i) => x !== q[(i + 1) % q.length]); }).filter((p) => p.length >= 3);
  return compact(out);
}
/** A new face through the selected vertices (ordered around their centre, facing outward). */
export function fill(m: PolyMesh, ids: number[]): PolyMesh {
  if (ids.length < 3) return m;
  const out = clone(m);
  const ps = ids.map((i) => vert(m, i)), c = avg(ps);
  let n = norm(cross(sub(ps[1], ps[0]), sub(ps[2], ps[0])));
  // Facing away from the mesh centre.
  const mc = avg(Array.from({ length: vcount(m) }, (_, i) => vert(m, i)));
  if ((c[0] - mc[0]) * n[0] + (c[1] - mc[1]) * n[1] + (c[2] - mc[2]) * n[2] < 0) n = mul(n, -1);
  const u = norm(sub(ps[0], c)), w = cross(n, u);
  const order = ids.map((i, k) => ({ i, a: Math.atan2((ps[k][0] - c[0]) * w[0] + (ps[k][1] - c[1]) * w[1] + (ps[k][2] - c[2]) * w[2], (ps[k][0] - c[0]) * u[0] + (ps[k][1] - c[1]) * u[1] + (ps[k][2] - c[2]) * u[2]) })).sort((p, q) => p.a - q.a).map((o) => o.i);
  out.f.push(order);
  return out;
}
/** Delete faces (and the vertices left unused). */
export function deleteFaces(m: PolyMesh, faces: number[]): PolyMesh {
  const s = new Set(faces);
  return compact({ v: [...m.v], f: m.f.filter((_, i) => !s.has(i)) });
}
/** Delete vertices and every face that uses them. */
export const deleteVerts = (m: PolyMesh, ids: number[]) => { const s = new Set(ids); return compact({ v: [...m.v], f: m.f.filter((p) => !p.some((i) => s.has(i))) }); };
export const flip = (m: PolyMesh, faces: number[]): PolyMesh => { const out = clone(m); for (const f of faces) out.f[f] = [...out.f[f]].reverse(); return out; };
/** Drop unused vertices and renumber. */
export function compact(m: PolyMesh): PolyMesh {
  // Kept in their order (vertex numbers do not change when nothing is dropped).
  const inUse = new Set<number>(m.f.flat()), used = new Map<number, number>(), v: number[] = [];
  for (let i = 0; i < vcount(m); i++) if (inUse.has(i)) { used.set(i, v.length / 3); v.push(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]); }
  return { v, f: m.f.map((p) => p.map((i) => used.get(i)!)) };
}
/** Mirror modifier: the mesh and its mirror image across a plane through the origin, welded at the seam. */
export function mirror(m: PolyMesh, axis: 0 | 1 | 2): PolyMesh {
  const out = clone(m), n = vcount(m), map = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const p = vert(m, i);
    if (Math.abs(p[axis]) < 1e-3) { map.set(i, i); continue; }   // on the mirror plane: shared
    const q: V3 = [...p]; q[axis] = -q[axis];
    map.set(i, push(out, q));
  }
  for (const f of m.f) out.f.push([...f].reverse().map((i) => map.get(i)!));
  return out;
}
/** Array modifier: count copies, each offset by (dx, dy, dz) mm. */
export function arrayMod(m: PolyMesh, count: number, off: V3): PolyMesh {
  const out = clone(m), n = vcount(m);
  for (let k = 1; k < count; k++) {
    const base = vcount(out);
    for (let i = 0; i < n; i++) push(out, add(vert(m, i), mul(off, k)));
    for (const f of m.f) out.f.push(f.map((i) => i + base));
  }
  return out;
}
/** Bounding box of a mesh. */
export function bounds(m: PolyMesh) {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vcount(m); i++) { const p = vert(m, i); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } }
  return { lo, hi };
}
