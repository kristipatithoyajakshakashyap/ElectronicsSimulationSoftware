// Collects many small geometries and merges them per material, so a detailed part costs few draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

/** Matrix from position, Euler rotation (radians) and scale. */
export function mat(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _q.setFromEuler(_e.set(rx, ry, rz));
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q, new THREE.Vector3(sx, sy, sz));
}

function normalize(geometry) {
  let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  for (const name of Object.keys(g.attributes)) {
    if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  g.clearGroups();
  return g;
}

export class MeshBuilder {
  constructor() { this.byMaterial = new Map(); }

  /** Add a geometry with a transform (Matrix4). The source geometry is not modified. */
  add(geometry, material, matrix = _m.identity()) {
    const g = normalize(geometry).applyMatrix4(matrix);
    if (!this.byMaterial.has(material)) this.byMaterial.set(material, []);
    this.byMaterial.get(material).push(g);
    return this;
  }

  box(w, h, d, material, matrix) { return this.add(new THREE.BoxGeometry(w, h, d), material, matrix); }

  cylinder(rTop, rBottom, h, material, matrix, segments = 24) {
    return this.add(new THREE.CylinderGeometry(rTop, rBottom, h, segments), material, matrix);
  }

  /** Merge into one Mesh per material inside a Group. */
  build({ castShadow = true, receiveShadow = true, name = '' } = {}) {
    const group = new THREE.Group();
    group.name = name;
    for (const [material, geoms] of this.byMaterial) {
      const mesh = new THREE.Mesh(mergeGeometries(geoms, false), material);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      group.add(mesh);
      geoms.forEach((g) => g.dispose());
    }
    this.byMaterial.clear();
    return group;
  }
}
