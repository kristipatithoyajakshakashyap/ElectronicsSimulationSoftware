// Play area picture: physically based rendering with a post-processing chain —
// ground-truth ambient occlusion (contact shadows under robots and objects), a gentle bloom on bright LEDs and
// sun glints, SMAA edge smoothing and AgX filmic tone mapping. Three quality levels; "auto" steps down by
// itself when the GPU cannot keep up (the simulation never slows down for the picture).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export type Quality = 'auto' | 'high' | 'medium' | 'low';
const KEY = 'openbench.playQuality';
export const loadQuality = (): Quality => { try { const q = localStorage.getItem(KEY); return q === 'high' || q === 'medium' || q === 'low' ? q : 'auto'; } catch { return 'auto'; } };

export class PlayGraphics {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  gtao: GTAOPass;
  bloom: UnrealBloomPass;
  smaa: SMAAPass;
  /** What the viewer chose; `level` is what is used now (auto picks it). */
  quality: Quality = loadQuality();
  level: 'high' | 'medium' | 'low' = 'high';
  private cost = 0;
  private frames = 0;
  private failed = false;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const size = renderer.getSize(new THREE.Vector2());
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    this.gtao = new GTAOPass(scene, camera, Math.max(1, size.x), Math.max(1, size.y));
    this.gtao.updateGtaoMaterial({ radius: 0.25, distanceExponent: 1.4, thickness: 1, scale: 1, samples: 12 });
    this.gtao.blendIntensity = 0.85;
    this.composer.addPass(this.gtao);
    // Only really bright things glow (LEDs, sun glints): a high threshold in linear HDR light.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.14, 0.35, 1.6);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.smaa = new SMAAPass();
    this.composer.addPass(this.smaa);
    this.setQuality(this.quality);
  }
  setQuality(q: Quality) {
    this.quality = q;
    try { localStorage.setItem(KEY, q); } catch { /* per-viewer setting only */ }
    this.apply(q === 'auto' ? 'high' : q);
  }
  private apply(level: 'high' | 'medium' | 'low') {
    this.level = level;
    this.gtao.enabled = level === 'high';
    this.bloom.enabled = level !== 'low';
    this.smaa.enabled = level !== 'low';
    this.renderer.shadowMap.type = level === 'low' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(level === 'low' ? 1 : Math.min(2, window.devicePixelRatio || 1));
    this.cost = 0; this.frames = 0;
  }
  setSize(w: number, h: number) {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }
  render() {
    if (this.level === 'low' || this.failed) { this.renderer.render(this.scene, this.camera); return; }
    const t0 = performance.now();
    try { this.composer.render(); } catch (e) {
      console.warn('[OpenBench] Play area effects failed; plain rendering', e);
      this.failed = true;
      this.renderer.render(this.scene, this.camera);
      return;
    }
    if (this.quality !== 'auto') return;
    // Auto: about 2 s of frames; slower than ~30 fps steps down one level.
    this.cost += performance.now() - t0;
    if (++this.frames >= 60) {
      const avg = this.cost / this.frames;
      if (avg > 30) this.apply(this.level === 'high' ? 'medium' : 'low');   // (low never gets here)
      this.cost = 0; this.frames = 0;
    }
  }
}
