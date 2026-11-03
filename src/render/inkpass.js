// Ink lines for the illustrated style: a screen-space edge detector over view-space normals and linear depth.
// Every crease and silhouette (not only each mesh's outline) gets an even navy line, like a technical
// illustration. Transparent overlays (current flow, halos, markers) are left out of the edge buffer.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const normalDepthMat = new THREE.ShaderMaterial({
  vertexShader: `
    varying vec3 vN; varying float vZ;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      #ifdef USE_INSTANCING
        mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
      #else
        vN = normalize(normalMatrix * normal);
      #endif
      vZ = -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    varying vec3 vN; varying float vZ;
    void main() { vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; gl_FragColor = vec4(n * 0.5 + 0.5, vZ); }`,
  side: THREE.DoubleSide,
});

const inkShader = {
  uniforms: { tDiffuse: { value: null }, tND: { value: null }, texel: { value: new THREE.Vector2() }, ink: { value: new THREE.Color(0x232a36) }, width: { value: 1.2 }, strength: { value: 0.72 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform sampler2D tND; uniform vec2 texel; uniform vec3 ink; uniform float width; uniform float strength;
    varying vec2 vUv;
    // x: silhouette / depth step, y: crease (normal change).
    vec2 edgeAt(vec2 uv, vec4 c) {
      vec4 o = texture2D(tND, uv);
      if (c.a <= 0.0 && o.a <= 0.0) return vec2(0.0);
      if (c.a <= 0.0 || o.a <= 0.0) return vec2(1.0, 0.0);              // object against background
      float dz = abs(o.a - c.a) / max(min(c.a, o.a), 1.0);
      float dn = 1.0 - dot(normalize(c.rgb * 2.0 - 1.0), normalize(o.rgb * 2.0 - 1.0));
      return vec2(smoothstep(0.006, 0.02, dz), smoothstep(0.3, 0.6, dn));
    }
    // Bold outlines (full width) and finer creases (half width), sampled in 8 directions so diagonals
    // are as even as straight lines.
    float edgeOf(vec2 uv) {
      vec4 c = texture2D(tND, uv);
      vec2 d = texel * width;
      float e = 0.0;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.785398;
        vec2 dir = vec2(cos(a), sin(a));
        e = max(e, edgeAt(uv + dir * d, c).x);
        e = max(e, edgeAt(uv + dir * d * 0.5, c).y);
      }
      return e;
    }
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      // 4 sub-pixel samples: anti-aliased, smooth ink instead of stair-stepped pixels.
      vec2 q = texel * 0.25;
      float e = 0.25 * (edgeOf(vUv + vec2(q.x, q.y)) + edgeOf(vUv + vec2(-q.x, q.y)) + edgeOf(vUv + vec2(q.x, -q.y)) + edgeOf(vUv + vec2(-q.x, -q.y)));
      gl_FragColor = vec4(mix(base.rgb, ink, e * strength), base.a);
    }`,
};

export class InkPass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, samples: 0 });
    this.material = new THREE.ShaderMaterial(inkShader);
    this.quad = new FullScreenQuad(this.material);
    this.hidden = [];
  }

  setSize(w, h) {
    // Normal/depth buffer at 2× (within ~9 Mpx) so the 4 sub-pixel ink samples land on distinct texels.
    const ss = w * h * 4 <= 9e6 ? 2 : 1;
    this.target.setSize(w * ss, h * ss);
    this.material.uniforms.texel.value.set(1 / w, 1 / h);
  }

  render(renderer, writeBuffer, readBuffer) {
    const { scene } = this;
    // Normals + linear depth of solid geometry only.
    const bg = scene.background;
    scene.background = null;
    this.hidden.length = 0;
    scene.traverse((o) => {
      if (!o.visible || !(o.isMesh || o.isSprite || o.isLine || o.isPoints)) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (o.isSprite || o.isLine || o.isPoints || !m || m.blending === THREE.AdditiveBlending || (m.transparent && m.opacity < 0.6) || m.depthWrite === false || m.visible === false || o.name === 'wire-halo') {
        o.visible = false;
        this.hidden.push(o);
      }
    });
    const prevOverride = scene.overrideMaterial;
    scene.overrideMaterial = normalDepthMat;
    const prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, this.camera);
    scene.overrideMaterial = prevOverride;
    for (const o of this.hidden) o.visible = true;
    scene.background = bg;
    renderer.setClearColor(prevClear, prevAlpha);
    // Fine, even outlines (about 1.3 CSS pixels): drawn, not cartoon-thick.
    this.material.uniforms.width.value = 1.3 * (this.zoom ?? 1) * renderer.getPixelRatio();
    // Compose: colour + ink.
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    this.material.uniforms.tND.value = this.target.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() { this.target.dispose(); this.material.dispose(); this.quad.dispose(); }
}
