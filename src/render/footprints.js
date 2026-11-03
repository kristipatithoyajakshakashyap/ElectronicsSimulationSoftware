// Part footprints for collision: the axis-aligned box a part's model covers on the bench, in part-local mm.
// Leaded parts only count their body (everything above the socket top), so leads in neighbouring holes never collide.
import * as THREE from 'three';
import { partDef } from '../parts/registry.ts';

const cache = new Map();
const tmp = new THREE.Box3();

/** Local footprint {x0, x1, z0, z1, h} of a part type (cached per model signature). */
export function footprint(type, props = {}) {
  const def = partDef(type);
  const key = `${type}|${def.modelProps ? JSON.stringify(def.modelProps.map((k) => props[k])) : ''}`;
  let f = cache.get(key);
  if (f) return f;
  const g = def.build(props);
  g.updateMatrixWorld(true);
  const box = new THREE.Box3();
  g.traverse((o) => {
    if (!o.isMesh || o.visible === false) return;
    tmp.makeEmpty().expandByObject(o, false);
    if (tmp.isEmpty()) return;
    // Leads, pins below the surface and glow sprites do not block anything.
    if (def.leaded && tmp.max.y < 0.6) return;
    if (o.material?.blending === THREE.AdditiveBlending) return;
    if (def.leaded) tmp.min.y = Math.max(tmp.min.y, 0);
    box.union(tmp);
  });
  if (box.isEmpty()) box.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1, 1));
  f = { x0: box.min.x, x1: box.max.x, z0: box.min.z, z1: box.max.z, h: box.max.y };
  cache.set(key, f);
  return f;
}
