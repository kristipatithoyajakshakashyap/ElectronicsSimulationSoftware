// Keyboard navigation of the 3D bench.
//   Pan mode (default):  arrows move the view left/right/forward/back across the bench.
//   Camera mode (C):     arrows orbit the camera: left/right around the target, up/down tilt.
// Hold Shift to go faster. Press C again to return to panning with the new camera angle kept.
import * as THREE from 'three';

const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const PAN_SPEED = 0.8;              // fraction of the camera distance per second
const ORBIT_SPEED = Math.PI / 2;    // radians per second (90°/s)

export class KeyNav {
  constructor(sceneView, { onMode } = {}) {
    this.sv = sceneView;
    this.onMode = onMode;
    this.mode = 'pan';
    this.keys = new Set();
    this.shift = false;

    window.addEventListener('keydown', (e) => {
      if (isTyping(e)) return;
      this.shift = e.shiftKey;
      if (ARROWS.has(e.key)) {
        e.preventDefault();
        this.keys.add(e.key);
        this.sv.setContinuous('keys', true);
      } else if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
        this.setMode(this.mode === 'pan' ? 'orbit' : 'pan');
      }
    });
    window.addEventListener('keyup', (e) => {
      this.shift = e.shiftKey;
      if (!ARROWS.has(e.key)) return;
      this.keys.delete(e.key);
      if (!this.keys.size) this.sv.setContinuous('keys', false);
    });
    // Losing focus would otherwise leave a key "stuck" down.
    window.addEventListener('blur', () => { this.keys.clear(); this.sv.setContinuous('keys', false); });
    sceneView.onFrame.add((dt) => this.step(dt));
  }

  setMode(mode) {
    this.mode = mode;
    this.onMode?.(mode);
  }

  step(dt) {
    if (!this.keys.size) return;
    const k = this.keys;
    const x = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
    const y = (k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0);
    const boost = this.shift ? 3 : 1;
    if (this.mode === 'pan') this.pan(x, y, dt * boost);
    else this.orbit(x, y, dt * boost);
    this.sv.invalidate();
  }

  /** Slide camera and target together across the bench, relative to the view direction. */
  pan(x, y, dt) {
    const { camera, controls } = this.sv;
    const forward = controls.target.clone().sub(camera.position);
    const dist = forward.length();
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) forward.set(0, 1, 0).applyQuaternion(camera.quaternion).setY(0);  // looking straight down: "forward" is screen-up
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
    const move = right.multiplyScalar(x).add(forward.multiplyScalar(y)).multiplyScalar(dist * PAN_SPEED * dt);
    camera.position.add(move);
    controls.target.add(move);
  }

  /** Orbit around the target: x turns around it, y tilts between top-down and the bench edge. */
  orbit(x, y, dt) {
    const { camera, controls } = this.sv;
    const offset = camera.position.clone().sub(controls.target);
    const s = new THREE.Spherical().setFromVector3(offset);
    s.theta -= x * ORBIT_SPEED * dt;
    s.phi = THREE.MathUtils.clamp(s.phi - y * ORBIT_SPEED * dt, 0.02, controls.maxPolarAngle);
    offset.setFromSpherical(s);
    camera.position.copy(controls.target).add(offset);
    camera.lookAt(controls.target);
  }
}

function isTyping(e) {
  return !!e.target.closest?.('input, textarea, select, [contenteditable]');
}
