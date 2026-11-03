// Illustrated (hand-drawn look) materials: each realistic material gets a toon twin with three flat shading
// bands and an ink outline. The twin shares the realistic material's colour objects and passes its glow,
// opacity and textures straight through, so part visuals (LED glow, screens) work in both styles and
// switching styles never loses state.
import * as THREE from 'three';

let bands = null;
const gradient = () => {
  if (bands) return bands;
  // Soft, continuous shading (a smoothed ramp, not hard cel bands): clean technical-illustration look rather
  // than a cartoon.
  const data = new Uint8Array([150, 150, 150, 255, 196, 196, 196, 255, 228, 228, 228, 255, 246, 246, 246, 255, 255, 255, 255, 255]);
  bands = new THREE.DataTexture(data, 5, 1, THREE.RGBAFormat);
  bands.minFilter = bands.magFilter = THREE.LinearFilter;
  bands.needsUpdate = true;
  return bands;
};

const twins = new WeakMap();   // realistic material -> toon material
const PASS = ['emissiveIntensity', 'opacity', 'transparent', 'visible', 'side', 'alphaTest', 'depthWrite'];

function twinOf(m) {
  if (twins.has(m)) return twins.get(m);
  let t = null;
  if (m.isMeshStandardMaterial || m.isMeshPhongMaterial || m.isMeshLambertMaterial) {
    t = new THREE.MeshToonMaterial({ gradientMap: gradient() });
    // Same colour as the realistic part (shared object): only shading and ink change between styles.
    t.color = m.color;
    t.emissive = m.emissive || new THREE.Color(0);
    for (const k of PASS) Object.defineProperty(t, k, { get: () => m[k], set: (v) => { m[k] = v; }, configurable: true });
    // Textures: follow the realistic material; recompile when one appears or disappears.
    for (const k of ['map', 'emissiveMap']) {
      Object.defineProperty(t, k, { get: () => m[k] || null, set: (v) => { const had = !!m[k]; m[k] = v; if (had !== !!v) t.needsUpdate = true; }, configurable: true });
    }
    t.userData.toonSource = m;

  }
  twins.set(m, t);
  return t;
}

// Stand-in for placeholder (non-material) entries in multi-material meshes: never drawn, never outlined.
const HIDDEN = new THREE.MeshBasicMaterial({ visible: false });
HIDDEN.userData.outlineParameters = { visible: false };

/** Switch every mesh under `root` to its toon twin (on) or back to the realistic material (off). */
export function illustrate(root, on) {
  root.traverse((o) => {
    if (!o.isMesh || !o.material || o.name === 'bench') return;
    const swap = (m) => {
      // Only real materials (some multi-material meshes keep placeholder entries).
      if (!m?.isMaterial) return HIDDEN;
      if (on) {
        if (m.userData.toonSource) return m;
        // Additive / see-through overlays (current flow, halos, rings) are not outlined.
        if (m.blending === THREE.AdditiveBlending || (m.transparent && m.opacity < 0.6 && !m.isMeshPhysicalMaterial)) {
          m.userData.outlineParameters ||= { visible: false };
          return m;
        }
        return twinOf(m) || m;
      }
      return m.userData.toonSource || m;
    };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
  });
}
