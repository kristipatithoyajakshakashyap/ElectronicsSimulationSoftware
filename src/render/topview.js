// Flat, illustrated top views of parts for the 2D breadboard diagram: each part's own 3D model, seen straight
// from above with an orthographic camera, in the illustrated style (soft toon shading + ink lines). So every
// board and module in 2D looks like its 3D twin (headers, USB, chips, silkscreen) instead of a plain box.
// One shared offscreen renderer; pictures are cached per part type and appearance props and made on demand.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { InkPass } from './inkpass.js';
import { realize } from './realism.js';
import { illustrate } from './illustrate.js';
import { partDef } from '../parts/registry.ts';

const PX_PER_MM = 10;
const MAX_PX = 1800;
const cache = new Map();     // key -> { url, x0, z0, w, h, features } | 'pending' | 'failed'
const listeners = new Set();
const queue = [];
let renderer = null, scene, camera, composer, ink, busy = false;

/** Props that change how a part looks from above (not live readings while running). */
function keyOf(type, props) {
  const def = partDef(type);
  const look = {};
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'slots' || k === 'design' && typeof v === 'object' && JSON.stringify(v).length > 4000) continue;
    if (typeof v === 'object' && v !== null && JSON.stringify(v).length > 400) continue;
    if (def?.liveProps?.includes?.(k)) continue;
    look[k] = v;
  }
  return `${type}|${JSON.stringify(look)}`;
}

function init() {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NeutralToneMapping;
  scene = new THREE.Scene();
  // Flat, even light from above: an illustration, not a photo.
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa3ad, 2.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-0.35, 1, -0.55);
  scene.add(sun);
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
  camera.up.set(0, 0, -1);     // looking down: +x right, +z down in the picture (as in the SVG)
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType }));
  composer.addPass(new RenderPass(scene, camera, null, new THREE.Color(0x000000), 0));
  ink = new InkPass(scene, camera);
  composer.addPass(ink);
  composer.addPass(new OutputPass());
}

function renderNow(type, props) {
  if (!renderer) init();
  const def = partDef(type);
  const group = realize(def.build(structuredClone(props || def.defaults || {})));
  illustrate(group, true);
  scene.add(group);
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const w = Math.max(1, box.max.x - box.min.x), h = Math.max(1, box.max.z - box.min.z);
  const k = Math.min(PX_PER_MM, MAX_PX / Math.max(w, h));
  const pw = Math.max(8, Math.round(w * k)), ph = Math.max(8, Math.round(h * k));
  renderer.setSize(pw, ph, false);
  composer.setSize(pw, ph);
  ink.setSize?.(pw, ph);
  camera.left = -w / 2; camera.right = w / 2; camera.top = h / 2; camera.bottom = -h / 2;
  const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
  camera.position.set(cx, box.max.y + 50, cz);
  camera.near = 1; camera.far = box.max.y - box.min.y + 100;
  camera.lookAt(cx, box.min.y, cz);
  camera.updateProjectionMatrix();
  composer.render();
  const url = renderer.domElement.toDataURL('image/png');
  const features = (group.userData?.features || []).map((f) => ({ kind: f.kind, label: f.label, desc: f.desc, x: f.p[0], z: f.p[2] }));
  scene.remove(group);
  group.traverse((o) => { o.geometry?.dispose?.(); });
  return { url, x0: box.min.x, z0: box.min.z, w, h, features };
}

async function pump() {
  if (busy) return;
  busy = true;
  let done = 0;
  while (queue.length) {
    const { key, type, props } = queue.shift();
    try { cache.set(key, renderNow(type, props)); } catch (e) { console.warn('top view failed', type, e); cache.set(key, 'failed'); }
    done++;
    await new Promise((r) => setTimeout(r, 0));   // keep the UI responsive
    if (done % 4 === 0) for (const f of listeners) f();
  }
  busy = false;
  for (const f of listeners) f();
}

/** The cached top view of a part (null until ready; asks for it). */
export function topView(type, props) {
  const key = keyOf(type, props);
  const c = cache.get(key);
  if (c === 'failed') return null;
  if (c && c !== 'pending') return c;
  if (!c) { cache.set(key, 'pending'); queue.push({ key, type, props }); setTimeout(pump, 0); }
  return null;
}

/** Called when new pictures are ready (the diagram redraws). */
export function onTopViews(fn) { listeners.add(fn); return () => listeners.delete(fn); }
