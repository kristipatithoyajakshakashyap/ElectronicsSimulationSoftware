// Renderer, camera, lighting, environment, bench surface and post-processing. Units: 1 = 1 mm.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { InkPass } from './inkpass.js';
import { illustrate } from './illustrate.js';
import { canvasTexture, setMaxAnisotropy } from './textures.ts';
import { benchSettings, tileTexture, overlayTexture } from './benchmat.js';

export const MAT = { width: 1600, depth: 1000, thickness: 4 };
const GRID = 2.54;          // fine grid: 0.1 inch, same as the breadboard pitch
const TILE = GRID * 10;     // one texture tile covers 10 × 10 cells

/** Bench colours per theme: the gray engineering mat (dark UI) or cream drafting paper (light UI). */
const BENCH = {
  dark: { bg: 0x1c1f23, mat: '#e4e8eb', major: '#c3cad0', minor: '#d2d8dc', edge: 0xf1f3f5 },
  light: { bg: 0xf3ead9, mat: '#f6eedf', major: '#e3d2b4', minor: '#ede1cb', edge: 0xeadcc2 },
};

function matTexture(theme = 'dark') {
  // Fine 2.54 mm grid, slightly stronger line every 5 cells.
  const c = BENCH[theme];
  const size = 1024;
  const tex = canvasTexture(size, size, (ctx, w) => {
    ctx.fillStyle = c.mat; ctx.fillRect(0, 0, w, w);
    const cell = w / 10;
    for (let i = 0; i < 10; i++) {
      const p = i * cell;
      ctx.fillStyle = i % 5 === 0 ? c.major : c.minor;
      const t = i % 5 === 0 ? 3 : 2;
      ctx.fillRect(p, 0, t, w);
      ctx.fillRect(0, p, w, t);
    }
  }, { repeat: true });
  tex.repeat.set(MAT.width / TILE, MAT.depth / TILE);
  return tex;
}

/** Bright, soft studio lighting shared by the bench and the part thumbnails. */
export function addStudioLights(scene, { shadows = true } = {}) {
  // Most of the light comes from the environment map (real reflections); the hemisphere only lifts shadows.
  scene.add(new THREE.HemisphereLight(0xffffff, 0xcfd6dc, 0.5));
  // Key light from the front-right, so soft shadows fall back and to the left.
  const key = new THREE.DirectionalLight(0xfff6ea, 2.2);
  key.position.set(220, 420, 260);
  if (shadows) {
    key.castShadow = true;
    key.shadow.mapSize.set(4096, 4096);
    const sc = key.shadow.camera;
    sc.left = -820; sc.right = 820; sc.top = 560; sc.bottom = -560; sc.near = 50; sc.far = 1600;
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.2;
    key.shadow.radius = 4;
    key.shadow.intensity = 0.78;
  }
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xe8f0ff, 0.55);
  fill.position.set(-300, 260, -120);
  scene.add(fill);
  return key;
}

export class SceneView {
  constructor(container) {
    this.container = container;
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // Neutral tone mapping keeps pastel PCB and plastic colors true (ACES would desaturate them).
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;
    setMaxAnisotropy(renderer.capabilities.getMaxAnisotropy());

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1c1f23);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 1.0;
    this.scene = scene;

    const camera = new THREE.PerspectiveCamera(30, 1, 2, 6000);
    camera.position.set(0, 330, 210);
    this.camera = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 25;
    controls.maxDistance = 1400;
    controls.screenSpacePanning = false;
    // Left-drag on empty space orbits; right- or middle-drag (or Shift+left-drag) pans; wheel zooms toward the cursor.
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    controls.zoomToCursor = true;
    this.controls = controls;

    this.key = addStudioLights(scene);

    // Bench: a finite gridded mat (top surface at y = 0) floating over the dark backdrop.
    const top = new THREE.MeshStandardMaterial({ map: matTexture(), roughness: 0.9, metalness: 0 });
    const edge = new THREE.MeshStandardMaterial({ color: 0xf1f3f5, roughness: 0.8 });
    const bench = new THREE.Mesh(
      new THREE.BoxGeometry(MAT.width, MAT.thickness, MAT.depth).translate(0, -MAT.thickness / 2, 0),
      [edge, edge, top, edge, edge, edge],
    );
    bench.receiveShadow = true;
    bench.name = 'bench';
    scene.add(bench);
    this.bench = bench;
    // Large markings of the mat (major lines, rulers, angle guides) on a transparent sheet just above it.
    this.matOverlay = new THREE.Mesh(new THREE.PlaneGeometry(MAT.width, MAT.depth).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.matOverlay.position.y = 0.02;
    this.matOverlay.receiveShadow = true;
    this.matOverlay.name = 'bench-overlay';
    this.matOverlay.raycast = () => {};
    this.matOverlay.visible = false;
    scene.add(this.matOverlay);

    // Post-processing: MSAA HDR target, bloom only on very bright (emissive) pixels.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    const composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    // Ambient occlusion: contact shading where parts meet the board and in crevices (pins in headers,
    // legs in holes). Radius in mm.
    this.ao = new GTAOPass(scene, camera, 1, 1);
    this.ao.updateGtaoMaterial({ radius: 3.5, distanceExponent: 1.4, thickness: 2, scale: 1.1 });
    this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    this.ao.blendIntensity = 0.85;
    composer.addPass(this.ao);
    // Threshold well above lit surfaces and metal highlights so only emitters (LED dies) bloom.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.4, 6.0);
    // Off: parts never glow or bleed light (a lit LED still shows bright through its own emissive colour).
    this.bloom.enabled = false;
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());
    this.composer = composer;
    // Illustrated style: toon colours, then screen-space ink lines on every edge (no photo-real passes).
    const inkTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.inkComposer = new EffectComposer(renderer, inkTarget);
    this.inkComposer.addPass(new RenderPass(scene, camera));
    this.ink = new InkPass(scene, camera);
    this.inkComposer.addPass(this.ink);
    this.inkComposer.addPass(new OutputPass());
    this.illustrated = false;
    this.theme = 'dark';
    bench.material.forEach((m) => { m.userData.outlineParameters = { visible: false }; });

    // Render on demand: only while something changes (camera, input, edits, animations).
    this.onFrame = new Set();
    this.dirty = 2;
    this.continuous = new Set();   // reasons to keep rendering every frame (running sim, held keys)
    controls.addEventListener('change', () => this.invalidate());
    for (const ev of ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup']) {
      window.addEventListener(ev, () => this.invalidate(), { passive: true });
    }
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.timer = new THREE.Timer();
    renderer.setAnimationLoop((t) => this.frame(t));
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.inkComposer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  /** Request a redraw (a couple of frames, so damping and texture uploads settle). */
  invalidate() { this.dirty = 3; }

  /** Turn continuous rendering on/off for a named reason. */
  setContinuous(reason, on) {
    if (on) this.continuous.add(reason); else this.continuous.delete(reason);
    this.invalidate();
  }

  frame(t) {
    this.timer.update(t);
    const dt = Math.min(this.timer.getDelta(), 0.1);
    this.controls.update(dt);
    if (this.dirty <= 0 && !this.continuous.size) return;
    this.dirty--;
    // Depth precision: decals (breadboard faces, silkscreen) sit fractions of a mm above their surface, so the
    // near plane follows the camera distance (2 % of it); a fixed 2 mm near plane made them z-fight and vanish
    // in patches when seen from afar or in the isometric view.
    const near = Math.min(400, Math.max(1, this.camera.position.distanceTo(this.controls.target) * 0.02));
    if (Math.abs(near - this.camera.near) > near * 0.1) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
    for (const fn of this.onFrame) fn(dt);
    // Hidden (another view such as the Play area or the schematic is showing): keep the simulation going, skip drawing.
    const cv = this.renderer.domElement;
    if (!cv.isConnected || !cv.offsetParent || !cv.clientWidth) { this.dirty = Math.max(this.dirty, 1); return; }
    const t0 = performance.now();
    if (this.illustrated) {
      // Any problem in the illustrated renderer falls back to the realistic one instead of a blank bench.
      // Ink weight follows the zoom: bold up close, finer when parts are small on screen.
      const pxPerMm = (this.renderer.domElement.clientHeight / 2) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / Math.max(1, this.camera.position.distanceTo(this.controls.target));
      this.ink.zoom = Math.max(0.55, Math.min(1, pxPerMm / 4));
      try { illustrate(this.scene, true); this.inkComposer.render(dt); this.watchCost(performance.now() - t0); this.afterRender(); return; } catch (e) {
        console.warn('[OpenBench] illustrated style failed, using realistic rendering:', e);
        this.illustrated = false;
        try { illustrate(this.scene, false); } catch { /* keep going */ }
      }
    }
    this.composer.render(dt);
    this.watchCost(performance.now() - t0);
    this.afterRender();
  }

  /** Callbacks that need the freshly drawn canvas (e.g. a thumbnail): run once, right after the render. */
  afterRender() {
    if (!this.shots?.length) return;
    const list = this.shots;
    this.shots = [];
    for (const fn of list) { try { fn(this.renderer.domElement); } catch { /* ignore */ } }
  }

  /**
   * Resolve with a thumbnail image. With `box`, a separate camera frames that box (the whole circuit) from a
   * three-quarter view; it is drawn and read back inside one frame, then the editor view is drawn again, so
   * the screen never shows it. Without `box`, the current view is used.
   */
  snapshot(w = 320, h = 200, { box = null, type = 'image/jpeg' } = {}) {
    return new Promise((resolve) => {
      (this.shots ||= []).push((src) => {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#1c1f23';
        ctx.fillRect(0, 0, w, h);
        let sx = 0, sy = 0, sw = src.width, sh = src.height;
        if (box && !box.isEmpty()) {
          const cam = this.camera.clone();
          cam.fov = 30;
          cam.aspect = src.width / src.height;
          // The thumbnail is a w:h crop from the middle of the canvas; fit the circuit's bounding sphere in
          // whichever of the crop's height or width is tighter.
          const center = box.getCenter(new THREE.Vector3());
          const r = box.getBoundingSphere(new THREE.Sphere()).radius;
          const cropW = Math.min(src.width, src.height * (w / h)), cropH = cropW / (w / h);
          const halfV = THREE.MathUtils.degToRad(cam.fov / 2) * (cropH / src.height);
          const halfH = Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect * (cropW / src.width));
          const dist = Math.max(60, (r * 0.78) / Math.sin(Math.min(halfV, halfH)));
          const dir = new THREE.Vector3(0.2, 0.8, 0.56).normalize();
          cam.position.copy(center).addScaledVector(dir, dist);
          cam.near = Math.max(1, dist * 0.02); cam.far = dist * 20;
          cam.lookAt(center);
          cam.updateProjectionMatrix();
          this.renderer.render(this.scene, cam);
          sx = (src.width - cropW) / 2; sy = (src.height - cropH) / 2; sw = cropW; sh = cropH;
          ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
          resolve(c.toDataURL(type, 0.85));
          // Back to the editor's own view before the browser shows the canvas.
          if (this.illustrated) this.inkComposer.render(0); else this.composer.render(0);
          return;
        }
        const k = Math.max(w / sw, h / sh);
        ctx.drawImage(src, (sw - w / k) / 2, (sh - h / k) / 2, w / k, h / k, 0, 0, w, h);
        resolve(c.toDataURL(type, 0.85));
      });
      this.invalidate();
    });
  }

  /**
   * Ambient occlusion is the most expensive pass. On a GPU too slow for it (frames above ~45 ms on
   * average), it is switched off so the bench stays responsive; everything else looks the same.
   */
  watchCost(ms) {
    if (!this.ao?.enabled) return;
    this.cost = this.cost === undefined ? ms : this.cost * 0.85 + ms * 0.15;
    this.costFrames = (this.costFrames || 0) + 1;
    if (this.costFrames > 12 && this.cost > 45) {
      this.ao.enabled = false;
      console.info('[OpenBench] ambient occlusion off: this GPU renders too slowly for it');
    }
  }

  /** Dark (gray mat, dark backdrop) or light (cream drafting paper) bench. */
  setTheme(theme) {
    if (theme === this.theme) return;
    this.theme = theme;
    this.benchKey = null;   // the default work mat depends on the theme
    this.invalidate();
  }

  /**
   * Work-mat look: preset (green cutting mat, ESD, engineering grid …) plus overrides for colours, grid size,
   * rulers, angle guides and the background. `prefs` as stored in the appearance settings.
   */
  setBench(prefs, theme = this.theme) {
    const st = benchSettings(prefs, theme);
    const key = JSON.stringify(st);
    if (key === this.benchKey) return;
    this.benchKey = key;
    const [edge, , top] = this.bench.material;
    top.map?.dispose();
    top.map = tileTexture(st, MAT.width, MAT.depth);
    top.needsUpdate = true;
    edge.color.set(st.edge);
    this.scene.background = new THREE.Color(st.bg);
    const ov = this.matOverlay.material;
    ov.map?.dispose();
    ov.map = overlayTexture(st, MAT.width, MAT.depth);
    ov.needsUpdate = true;
    this.matOverlay.visible = true;
    this.invalidate();
    return st;
  }

  /** Illustrated parts (toon shading + outlines) or the realistic renderer. */
  setIllustrated(on) {
    this.illustrated = !!on;
    // Illustrations are lit almost flat: strong ambient, a gentle key light and very light shadows.
    const hemi = this.scene.children.find((o) => o.isHemisphereLight);
    if (hemi) hemi.intensity = on ? 1.9 : 0.5;
    this.key.intensity = on ? 1.5 : 2.2;
    if (this.key.shadow) this.key.shadow.intensity = on ? 0.22 : 0.78;
    this.renderer.toneMappingExposure = on ? 1.18 : 1.0;
    if (!on) { try { illustrate(this.scene, false); } catch (e) { console.warn('[OpenBench] could not restore materials:', e); } }
    this.invalidate();
  }

  /**
   * Isometric look: a long, narrow-angle lens (almost orthographic, parallel edges) at the classic isometric
   * direction. Off returns to the normal 30° lens. The framing stays the same either way.
   */
  setIsometric(on) {
    const fov = on ? 8 : 30;
    if (this.camera.fov === fov) return;
    const t = this.controls.target;
    const off = this.camera.position.clone().sub(t);
    const k = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(fov / 2));
    this.camera.fov = fov;
    this.camera.far = on ? 30000 : 6000;
    this.controls.maxDistance = on ? 1400 * 3.8 : 1400;
    this.controls.minDistance = on ? 25 * 3.8 : 25;
    this.camera.updateProjectionMatrix();
    this.isometric = !!on;
    const dir = on ? new THREE.Vector3(1, 1, 1).normalize() : off.clone().normalize();
    this.flyTo(t.toArray(), dir.multiplyScalar(off.length() * k).toArray(), 350);
  }

  /** Standard views. Keeps the current target and distance. */
  setView(name) {
    const dirs = {
      home: [0, 0.84, 0.54], top: [0, 1, 0.0001], bottom: [0, 1, 0.0001],
      front: [0, 0.38, 1], back: [0, 0.38, -1], right: [1, 0.38, 0], left: [-1, 0.38, 0],
    };
    const d = new THREE.Vector3(...(dirs[name] || dirs.home)).normalize();
    const dist = this.camera.position.distanceTo(this.controls.target);
    this.flyTo(this.controls.target.toArray(), d.multiplyScalar(dist).toArray());
  }

  /** Dolly in (factor < 1) or out (factor > 1). */
  zoom(factor) {
    const t = this.controls.target;
    const off = this.camera.position.clone().sub(t).multiplyScalar(factor);
    const len = THREE.MathUtils.clamp(off.length(), this.controls.minDistance, this.controls.maxDistance);
    this.flyTo(t.toArray(), off.setLength(len).toArray(), 220);
  }

  /** Frame a world-space box from the current viewing direction. */
  fitBox(box, { dir, ms = 450 } = {}) {
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const d = dir ? new THREE.Vector3(...dir).normalize() : this.camera.position.clone().sub(this.controls.target).normalize();
    // Fit width against the horizontal FOV and depth/height against the vertical FOV.
    const vfov = (this.camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    const elev = Math.asin(Math.min(1, Math.abs(d.y)));
    const h = size.z * Math.sin(elev) + size.y * Math.cos(elev);
    const w = Math.max(size.x, size.z * Math.abs(d.x));
    const dist = Math.max(60, Math.max((w / 2) / Math.tan(hfov / 2), (h / 2) / Math.tan(vfov / 2)) * 1.15 + size.y);
    this.flyTo(center.toArray(), d.multiplyScalar(dist).toArray(), ms);
  }

  /** Smoothly move the camera to look at target from a given offset. */
  flyTo(target, offset, ms = 450) {
    const fromT = this.controls.target.clone(), fromP = this.camera.position.clone();
    const toT = new THREE.Vector3(...target), toP = toT.clone().add(new THREE.Vector3(...offset));
    const start = performance.now();
    const step = () => {
      const k = ms > 0 ? Math.min(1, (performance.now() - start) / ms) : 1;
      const e = k * k * (3 - 2 * k);
      this.controls.target.lerpVectors(fromT, toT, e);
      this.camera.position.lerpVectors(fromP, toP, e);
      this.invalidate();
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  }
}
