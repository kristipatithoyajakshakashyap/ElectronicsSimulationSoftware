// Renders small pictures of parts with the same models and lighting as the bench.
// On demand (only cards that scroll into view), one shared offscreen renderer, cached per type.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { addStudioLights } from './scene.js';
import { realize } from './realism.js';

export function createThumbnailer({ width = 220, height = 160 } = {}) {
  let renderer = null, scene, camera;
  const cache = new Map();
  const queue = [];
  let busy = false;
  const dir = new THREE.Vector3(0.45, 0.85, 0.75).normalize();

  function init() {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.NeutralToneMapping;
    scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 1.0;
    addStudioLights(scene, { shadows: false });
    camera = new THREE.PerspectiveCamera(28, width / height, 0.5, 5000);
  }

  function renderNow(def, props) {
    if (!renderer) init();
    const group = realize(def.build(structuredClone(props || def.defaults)));
    scene.add(group);
    const box = new THREE.Box3().setFromObject(group);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const dist = sphere.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.92;
    camera.position.copy(sphere.center).addScaledVector(dir, dist);
    camera.lookAt(sphere.center);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/png');
    scene.remove(group);
    return url;
  }

  async function pump() {
    if (busy) return;
    busy = true;
    while (queue.length) {
      const job = queue.shift();
      if (cache.has(job.key)) { job.resolve(cache.get(job.key)); continue; }
      try {
        const url = renderNow(job.def, job.props);
        cache.set(job.key, url);
        job.resolve(url);
      } catch (e) { job.reject(e); }
      // Yield so the UI stays responsive while thumbnails render.
      await new Promise((r) => setTimeout(r, 0));
    }
    busy = false;
  }

  return {
    cached: (key) => cache.get(key),
    /** Promise of a PNG data URL for a part type (optionally a variant's props). */
    get(def, props = null, key = def.type) {
      if (cache.has(key)) return Promise.resolve(cache.get(key));
      return new Promise((resolve, reject) => { queue.push({ def, props, key, resolve, reject }); pump(); });
    },
    /** Move a key to the front of the queue (it just scrolled into view). */
    prioritize(key) {
      const i = queue.findIndex((j) => j.key === key);
      if (i > 0) queue.unshift(...queue.splice(i, 1));
    },
  };
}

/** Render every type up-front (used by tests and tooling). */
export async function renderThumbnails(defs, { width = 220, height = 160, onEach } = {}) {
  const t = createThumbnailer({ width, height });
  const out = {};
  for (const def of defs) { out[def.type] = await t.get(def); onEach?.(def.type, out[def.type]); }
  return out;
}
