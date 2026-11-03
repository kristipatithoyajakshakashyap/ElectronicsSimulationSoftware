// Axis gizmo in the corner of the bench: shows camera orientation, click an axis to look along it.
import * as THREE from 'three';

const AXES = [
  { key: 'x', dir: [1, 0, 0], color: '#e5534b', view: 'right' },
  { key: 'y', dir: [0, 1, 0], color: '#57c26d', view: 'top' },
  { key: 'z', dir: [0, 0, 1], color: '#4a8fe7', view: 'front' },
];

export class Gizmo {
  constructor(canvas, sceneView) {
    this.canvas = canvas;
    this.sv = sceneView;
    this.ctx = canvas.getContext('2d');
    this.hits = [];
    this.hover = null;
    canvas.addEventListener('pointerdown', (e) => e.stopPropagation());
    canvas.addEventListener('click', (e) => {
      const h = this.pick(e);
      if (h) sceneView.setView(h.view);
    });
    canvas.addEventListener('pointermove', (e) => { this.hover = this.pick(e)?.id ?? null; this.draw(); });
    canvas.addEventListener('pointerleave', () => { this.hover = null; this.draw(); });
    sceneView.onFrame.add(() => this.draw());
  }

  pick(e) {
    const r = this.canvas.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * this.canvas.width;
    const sy = ((e.clientY - r.top) / r.height) * this.canvas.height;
    let best = null;
    for (const h of this.hits) {
      const d = Math.hypot(h.x - sx, h.y - sy);
      if (d < h.r + 6 && (!best || h.depth > best.depth)) best = h;
    }
    return best;
  }

  draw() {
    const { ctx, canvas } = this;
    const W = canvas.width, c = W / 2, len = W * 0.32;
    ctx.clearRect(0, 0, W, W);
    const q = this.sv.camera.quaternion.clone().invert();
    const items = [];
    for (const a of AXES) {
      for (const sign of [1, -1]) {
        const v = new THREE.Vector3(...a.dir).multiplyScalar(sign).applyQuaternion(q);
        items.push({
          id: `${sign > 0 ? '+' : '-'}${a.key}`, a, sign, x: c + v.x * len, y: c - v.y * len, depth: v.z,
          view: sign > 0 ? a.view : { right: 'left', top: 'bottom', front: 'back' }[a.view],
        });
      }
    }
    items.sort((p, q2) => p.depth - q2.depth);
    this.hits = [];
    for (const it of items) {
      const hover = this.hover === it.id;
      if (it.sign > 0) {
        ctx.strokeStyle = it.a.color;
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(c, c); ctx.lineTo(it.x, it.y); ctx.stroke();
        ctx.fillStyle = it.a.color;
        ctx.beginPath(); ctx.arc(it.x, it.y, hover ? 17 : 15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = '700 17px "Segoe UI", Arial, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(it.a.key.toUpperCase(), it.x, it.y + 1);
        this.hits.push({ ...it, r: 15 });
      } else {
        ctx.strokeStyle = it.a.color;
        ctx.lineWidth = 3;
        ctx.fillStyle = hover ? it.a.color : 'rgba(23,25,28,0.9)';
        ctx.beginPath(); ctx.arc(it.x, it.y, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        this.hits.push({ ...it, r: 10 });
      }
    }
  }
}
