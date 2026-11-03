// Component leads: a polyline swept into a tube with rounded bends, like real bent wire.
import * as THREE from 'three';

/**
 * @param {number[][]} points [x,y,z] corners of the lead
 * @param {number} radius     wire radius in mm
 * @param {number} bend       bend radius at each corner in mm
 */
export function leadGeometry(points, radius = 0.3, bend = 0.7) {
  const v = points.map((p) => new THREE.Vector3(...p));
  const path = new THREE.CurvePath();
  let start = v[0].clone();
  for (let i = 1; i < v.length - 1; i++) {
    const a = v[i - 1], b = v[i], c = v[i + 1];
    const inDir = b.clone().sub(a);
    const outDir = c.clone().sub(b);
    const r = Math.min(bend, inDir.length() / 2, outDir.length() / 2);
    const p1 = b.clone().addScaledVector(inDir.normalize(), -r);
    const p2 = b.clone().addScaledVector(outDir.normalize(), r);
    if (p1.distanceTo(start) > 1e-4) path.add(new THREE.LineCurve3(start, p1));
    path.add(new THREE.QuadraticBezierCurve3(p1, b.clone(), p2));
    start = p2;
  }
  path.add(new THREE.LineCurve3(start, v[v.length - 1].clone()));
  const length = path.getLength();
  return new THREE.TubeGeometry(path, Math.max(8, Math.ceil(length * 3)), radius, 8, false);
}
