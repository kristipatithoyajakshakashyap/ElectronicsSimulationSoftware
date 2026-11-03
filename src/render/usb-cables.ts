// USB cables drawn between boards: a board whose Properties › USB cable goes to a Raspberry Pi gets a cable
// from its USB socket, lying on the bench behind the circuit, to one of the Pi's USB-A ports.
import * as THREE from 'three';
import { partDef } from '../parts/registry.ts';
import type { Store } from '../core/store.ts';

const R = 1.7;   // cable radius, mm
const jacket = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.62, metalness: 0 });
const shell = new THREE.MeshStandardMaterial({ color: 0x2a2b30, roughness: 0.5 });
const metal = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.3, metalness: 0.9 });

export class UsbCables {
  root = new THREE.Group();
  private sig = '';
  constructor(scene: THREE.Scene, private view: any, private store: Store) {
    this.root.name = 'usb-cables';
    scene.add(this.root);
  }

  sync() {
    const parts = this.store.state.parts;
    const links = Object.values(parts).filter((p) => p.props?.usbTo && p.props.usbTo !== 'pc' && parts[p.props.usbTo as string] && partDef(p.type).mcu);
    const sig = links.map((p) => { const h = parts[p.props.usbTo as string]; return `${p.id}:${p.x},${p.z},${p.rot}>${h.id}:${h.x},${h.z},${h.rot}`; }).join('|');
    if (sig === this.sig) return;
    // Wait until the 3D models of both boards exist (the view builds them after the project loads).
    if (links.some((p) => !this.view.partGroup(p.id) || !this.view.partGroup(p.props.usbTo as string))) return;
    this.sig = sig;
    for (const c of [...this.root.children]) { this.root.remove(c); c.traverse((o: any) => o.geometry?.dispose()); }
    const used = new Map<string, number>();
    for (const p of links) {
      const hostId = p.props.usbTo as string;
      const a = this.view.partGroup(p.id), b = this.view.partGroup(hostId);
      if (!a || !b) continue;
      const k = used.get(hostId) || 0;
      used.set(hostId, k + 1);
      this.root.add(cable(new THREE.Box3().setFromObject(a), new THREE.Box3().setFromObject(b), k));
    }
  }
}

/** Plug at the board's USB socket (left edge), cable behind the bench, USB-A plug into the Pi (right edge). */
function cable(ba: THREE.Box3, bb: THREE.Box3, port: number) {
  const g = new THREE.Group();
  const ya = ba.min.y + 4, yb = bb.min.y + 6;
  const za = ba.min.z + (ba.max.z - ba.min.z) * 0.3;
  const zb = bb.min.z + (bb.max.z - bb.min.z) * (0.18 + port * 0.17);
  const back = Math.min(ba.min.z, bb.min.z) - 30;
  const x0 = ba.min.x - 10, x1 = bb.max.x + 12;
  const pts = [
    new THREE.Vector3(x0, ya, za), new THREE.Vector3(x0 - 18, R, za - 6), new THREE.Vector3(x0 - 22, R, back + 10),
    new THREE.Vector3(x0, R, back), new THREE.Vector3((x0 + x1) / 2, R, back - 8), new THREE.Vector3(x1, R, back),
    new THREE.Vector3(x1 + 22, R, back + 10), new THREE.Vector3(x1 + 18, R, zb + 6), new THREE.Vector3(x1, yb, zb),
  ];
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.4);
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 160, R, 10, false), jacket);
  tube.castShadow = true;
  g.add(tube);
  // USB-B plug body on the board side (12 mm square-ish) and USB-A plug body on the Pi side with its metal shell.
  const plugB = new THREE.Mesh(new THREE.BoxGeometry(14, 10, 12), shell);
  plugB.position.set(x0 + 2, ya, za);
  const plugA = new THREE.Mesh(new THREE.BoxGeometry(16, 7, 13), shell);
  plugA.position.set(x1 - 1, yb, zb);
  const tipA = new THREE.Mesh(new THREE.BoxGeometry(6, 4.6, 12), metal);
  tipA.position.set(x1 - 11, yb, zb);
  for (const m of [plugB, plugA, tipA]) { m.castShadow = true; g.add(m); }
  return g;
}
