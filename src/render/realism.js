// Material pass that makes the procedural models read as real objects instead of smooth CG plastic:
// metals get sharp, bright reflections; moulded plastics and epoxy get a fine surface grain (roughness and
// bump noise) so highlights break up; flat "pastel" colours are pushed toward the deeper, more saturated
// colours real parts have. Materials are tuned in place (many are shared between parts, and part update()
// code keeps references to them), and each one only once.
import * as THREE from 'three';

let grain = null;
/** Tiling fine-grain noise used as roughness and bump detail. */
function grainTexture() {
  if (grain) return grain;
  const n = 256;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    // Mostly bright (keeps the material's roughness), with sparse darker specks for a moulded texture.
    const v = 205 + Math.random() * 50 - (Math.random() < 0.04 ? 40 : 0);
    img.data.set([v, v, v, 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  grain = new THREE.CanvasTexture(c);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.colorSpace = THREE.NoColorSpace;
  return grain;
}

const hsl = {};
function tune(m) {
  if (!m || !m.isMeshStandardMaterial || m.userData.real) return;
  m.userData.real = true;
  if (m.transparent && m.opacity < 1) return;                 // glass, clear plastic, see-through clones
  if (m.isMeshPhysicalMaterial && m.transmission > 0) return;
  const metal = m.metalness >= 0.6;
  if (metal) {
    // Tinned / gold-plated pins and machined steel: crisp reflections of the studio.
    m.roughness = Math.min(m.roughness, 0.24);
    m.envMapIntensity = 1.35;
  } else if (m.map) {
    // Printed surfaces (PCB solder mask with silkscreen, labels): satin, slightly glossy.
    m.roughness = Math.min(m.roughness, 0.48);
    m.envMapIntensity = 1.0;
  } else {
    m.color.getHSL(hsl, THREE.SRGBColorSpace);
    if (hsl.s > 0.18 && hsl.l > 0.25 && hsl.l < 0.9) m.color.setHSL(hsl.h, Math.min(1, hsl.s * 1.18), hsl.l * 0.9, THREE.SRGBColorSpace);
    const dark = hsl.l < 0.2;
    // Black epoxy packages and connectors are matte; coloured mouldings are satin.
    m.roughness = dark ? Math.max(m.roughness, 0.62) : THREE.MathUtils.clamp(m.roughness, 0.38, 0.6);
    m.roughnessMap = grainTexture();
    m.bumpMap = grainTexture();
    m.bumpScale = 0.35;
    m.envMapIntensity = 0.9;
  }
  m.needsUpdate = true;
}

/** Tune every material under a part model. */
export function realize(root) {
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    if (Array.isArray(o.material)) o.material.forEach(tune); else tune(o.material);
  });
  return root;
}
