// Pin markers: the hover ring under the cursor and rings on every pin of a highlighted net.
import * as THREE from 'three';

const ringGeo = new THREE.RingGeometry(1.0, 1.55, 32).rotateX(-Math.PI / 2);
const MAX = 2048;

export class Markers {
  constructor(scene) {
    this.hoverMat = new THREE.MeshBasicMaterial({ color: 0x3dff8a, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false });
    this.hover = new THREE.Mesh(ringGeo, this.hoverMat);
    this.hover.renderOrder = 20;
    this.hover.visible = false;
    scene.add(this.hover);

    this.netMat = new THREE.MeshBasicMaterial({ color: 0x35d0ff, transparent: true, opacity: 0.85, depthTest: false, toneMapped: false });
    this.net = new THREE.InstancedMesh(ringGeo, this.netMat, MAX);
    this.net.count = 0;
    this.net.renderOrder = 19;
    this.net.frustumCulled = false;
    scene.add(this.net);

    // Holes a dragged component will drop into: green when it fits, red where it cannot go.
    this.targetMat = new THREE.MeshBasicMaterial({ color: 0x3dff8a, transparent: true, opacity: 0.9, depthTest: false, toneMapped: false });
    this.targets = new THREE.InstancedMesh(ringGeo, this.targetMat, 256);
    this.targets.count = 0;
    this.targets.renderOrder = 20;
    this.targets.frustumCulled = false;
    scene.add(this.targets);

    // See-through mode: a ring on every hole that has a component leg in it.
    this.legMat = new THREE.MeshBasicMaterial({ color: 0xffb020, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false });
    this.legs = new THREE.InstancedMesh(ringGeo, this.legMat, MAX);
    this.legs.count = 0;
    this.legs.renderOrder = 19;
    this.legs.frustumCulled = false;
    scene.add(this.legs);

    // Start-of-wire marker while drawing a wire.
    this.anchor = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffc23d, depthTest: false, transparent: true, toneMapped: false }));
    this.anchor.renderOrder = 21;
    this.anchor.visible = false;
    scene.add(this.anchor);
    this._m = new THREE.Matrix4();
  }

  /** p: {x,y,z} or null. ok=false shows a red ring (pin taken). */
  setHover(p, ok = true) {
    this.hover.visible = !!p;
    if (!p) return;
    this.hover.position.set(p.x, p.y + 0.12, p.z);
    this.hoverMat.color.setHex(ok ? 0x3dff8a : 0xff4040);
  }

  setAnchor(p) {
    this.anchor.visible = !!p;
    if (p) this.anchor.position.set(p.x, p.y + 0.14, p.z);
  }

  /** Rings on the holes a dragged part's leads are over. ok=false: red (blocked). */
  setTargets(points, ok = true) {
    const n = Math.min(points.length, 256);
    for (let i = 0; i < n; i++) {
      const p = points[i];
      this._m.makeScale(0.75, 1, 0.75).setPosition(p.x, p.y + 0.15, p.z);
      this.targets.setMatrixAt(i, this._m);
    }
    this.targets.count = n;
    this.targets.instanceMatrix.needsUpdate = true;
    this.targetMat.color.setHex(ok ? 0x3dff8a : 0xff4040);
  }

  /** Rings on the holes component legs are plugged into. */
  setLegs(points) {
    const n = Math.min(points.length, MAX);
    for (let i = 0; i < n; i++) {
      const p = points[i];
      this._m.makeScale(0.62, 1, 0.62).setPosition(p.x, p.y + 0.08, p.z);
      this.legs.setMatrixAt(i, this._m);
    }
    this.legs.count = n;
    this.legs.instanceMatrix.needsUpdate = true;
  }

  /** Points of a net to ring. */
  setNet(points) {
    const n = Math.min(points.length, MAX);
    for (let i = 0; i < n; i++) {
      const p = points[i];
      this._m.makeScale(0.8, 1, 0.8).setPosition(p.x, p.y + 0.1, p.z);
      this.net.setMatrixAt(i, this._m);
    }
    this.net.count = n;
    this.net.instanceMatrix.needsUpdate = true;
  }
}
