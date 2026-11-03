// The world around an arena, so testing looks like the real place it would happen: an engineering lab
// (wood floor, painted walls with windows, benches, shelves, plants), a warehouse (concrete, racking, pallets,
// floor markings) or an outdoor field (grass, trees, buildings, hills, sky). All textures are drawn
// procedurally (works offline). Walls of rooms are solid for the physics too.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import * as CANNON from 'cannon-es';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type Setting = 'lab' | 'warehouse' | 'outdoor';

const rnd = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat: [number, number] = [1, 1]) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}
const cache = new Map<string, THREE.Texture>();
const tex = (key: string, make: () => THREE.Texture) => { let t = cache.get(key); if (!t) { t = make(); cache.set(key, t); } return t; };

/** Oak floor planks with grain and varied boards. */
const wood = () => canvasTex(1024, 1024, (g) => {
  const r = rnd(7);
  const plankH = 64;
  for (let y = 0; y < 1024; y += plankH) {
    let x = -Math.floor(r() * 300);
    while (x < 1024) {
      const len = 260 + r() * 280;
      const base = 150 + r() * 40;
      g.fillStyle = `rgb(${base + 40}, ${base}, ${base - 55})`;
      g.fillRect(x, y, len, plankH);
      for (let i = 0; i < 26; i++) {
        g.strokeStyle = `rgba(90, 60, 30, ${0.05 + r() * 0.1})`;
        g.lineWidth = 1 + r() * 1.5;
        g.beginPath();
        const yy = y + r() * plankH;
        g.moveTo(x, yy);
        g.bezierCurveTo(x + len * 0.3, yy + (r() - 0.5) * 8, x + len * 0.6, yy + (r() - 0.5) * 8, x + len, yy + (r() - 0.5) * 6);
        g.stroke();
      }
      g.fillStyle = 'rgba(40, 25, 10, .55)';
      g.fillRect(x, y, 2, plankH);
      x += len;
    }
    g.fillStyle = 'rgba(40, 25, 10, .5)';
    g.fillRect(0, y, 1024, 2);
  }
}, [4, 4]);
/** Concrete with speckles, stains and saw-cut joints. */
const concrete = () => canvasTex(1024, 1024, (g) => {
  const r = rnd(11);
  g.fillStyle = '#9da3a6'; g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 14000; i++) { const v = 120 + r() * 70; g.fillStyle = `rgba(${v},${v + 3},${v + 6},.35)`; g.fillRect(r() * 1024, r() * 1024, 1 + r() * 2, 1 + r() * 2); }
  for (let i = 0; i < 18; i++) { const gr = g.createRadialGradient(r() * 1024, r() * 1024, 0, 0, 0, 0); void gr; g.fillStyle = `rgba(70,72,74,${0.04 + r() * 0.05})`; g.beginPath(); g.ellipse(r() * 1024, r() * 1024, 40 + r() * 120, 30 + r() * 80, r() * 3, 0, 7); g.fill(); }
  g.strokeStyle = 'rgba(60,62,64,.6)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, 512); g.lineTo(1024, 512); g.moveTo(512, 0); g.lineTo(512, 1024); g.stroke();
}, [3, 3]);
/** Grass with blades and patches. */
const grass = () => canvasTex(1024, 1024, (g) => {
  const r = rnd(5);
  g.fillStyle = '#5f8f3e'; g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${70 + r() * 40},${110 + r() * 40},${40 + r() * 20},.25)`; g.beginPath(); g.ellipse(r() * 1024, r() * 1024, 60 + r() * 160, 40 + r() * 100, r() * 3, 0, 7); g.fill(); }
  for (let i = 0; i < 26000; i++) { const x = r() * 1024, y = r() * 1024; g.strokeStyle = `rgba(${50 + r() * 60},${100 + r() * 70},${30 + r() * 30},.55)`; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y - 3 - r() * 5); g.stroke(); }
}, [24, 24]);
/** Painted wall with a slight roller texture. */
const paint = (color: string) => canvasTex(512, 512, (g) => {
  const r = rnd(3);
  g.fillStyle = color; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.035})`; g.fillRect(r() * 512, r() * 512, 2, 2); }
}, [6, 2]);

function box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
const mat = (color: number | string, roughness = 0.7, metalness = 0, map?: THREE.Texture) => new THREE.MeshStandardMaterial({ color, roughness, metalness, map });

/** A sky dome: gradient from horizon to zenith (and the sun's glow for outdoors). */
function sky(top: string, horizon: string, radius = 120) {
  const geo = new THREE.SphereGeometry(radius, 32, 16);
  const c1 = new THREE.Color(top), c2 = new THREE.Color(horizon);
  const pos = geo.attributes.position;
  const colors: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, pos.getY(i) / radius);
    const c = c2.clone().lerp(c1, Math.pow(t, 0.55));
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
}

let envMap: THREE.Texture | null = null;
/** Image-based lighting for metals and plastics (reflections), made once per renderer. */
export function environment(renderer: THREE.WebGLRenderer) {
  if (!envMap) {
    const pm = new THREE.PMREMGenerator(renderer);
    envMap = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
  }
  return envMap;
}

export interface Built { group: THREE.Group; bodies: CANNON.Body[]; background: THREE.Color; fog: THREE.Fog; sky?: Sky }

/** Daylight from a physically based sky (Rayleigh + Mie scattering), with the sun where the shadows come from. */
function daySky() {
  const s = new Sky();
  s.scale.setScalar(150);
  const u = s.material.uniforms;
  u.turbidity.value = 5; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82;
  u.sunPosition.value.set(4, 9, 5).normalize();
  return s;
}
let skyEnv: THREE.Texture | null = null;
/** Reflections and soft light from that sky (made once). */
export function skyEnvironment(renderer: THREE.WebGLRenderer, sky: Sky) {
  if (!skyEnv) {
    const pm = new THREE.PMREMGenerator(renderer);
    const sc = new THREE.Scene();
    const s = daySky(); sc.add(s);
    skyEnv = pm.fromScene(sc, 0).texture;
    pm.dispose();
  }
  void sky;
  return skyEnv;
}

/** Build the surroundings of an arena of size w × d (metres) in the given setting. */
export function buildScenery(setting: Setting, w: number, d: number, ground: CANNON.Material): Built {
  const g = new THREE.Group();
  const bodies: CANNON.Body[] = [];
  const solid = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
    const b = new CANNON.Body({ mass: 0, material: ground, shape: new CANNON.Box(new CANNON.Vec3(sx / 2, sy / 2, sz / 2)) });
    b.position.set(x, y, z);
    bodies.push(b);
  };
  const r = rnd(19);
  if (setting === 'outdoor') {
    const field = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshStandardMaterial({ map: tex('grass', grass), roughness: 1 }));
    field.rotation.x = -Math.PI / 2; field.position.y = -0.003; field.receiveShadow = true;
    g.add(field);
    const atmosphere = daySky();
    g.add(atmosphere);
    // Distant hills and a tree line, buildings to one side.
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2, R = 80 + r() * 20;
      const hill = new THREE.Mesh(new THREE.SphereGeometry(18 + r() * 14, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x5b7d45, 1));
      hill.scale.y = 0.35 + r() * 0.25; hill.position.set(Math.cos(a) * R, -1, Math.sin(a) * R);
      g.add(hill);
    }
    const trunk = mat(0x6b4a2b, 0.9), leaves = mat(0x2f6b2f, 0.85), leaves2 = mat(0x3c7d36, 0.85);
    for (let i = 0; i < 46; i++) {
      const a = r() * Math.PI * 2, R = 16 + r() * 30;
      const x = Math.cos(a) * R, z = Math.sin(a) * R;
      if (Math.abs(x) < w / 2 + 3 && Math.abs(z) < d / 2 + 3) continue;
      const s = 0.8 + r() * 0.9;
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.18 * s, 2 * s, 8), trunk); t.position.set(x, s, z); t.castShadow = true; g.add(t);
      const c = new THREE.Mesh(r() > 0.5 ? new THREE.ConeGeometry(1.1 * s, 3 * s, 10) : new THREE.SphereGeometry(1.3 * s, 12, 10), r() > 0.5 ? leaves : leaves2);
      c.position.set(x, 2 * s + 1.1 * s, z); c.castShadow = true; g.add(c);
    }
    for (let i = 0; i < 5; i++) {
      const h = 6 + r() * 14, x = -40 + i * 16, z = -48 - r() * 8;
      const b = box(10, h, 10, mat(i % 2 ? 0xb8bcc2 : 0xd4cfc7, 0.8), x, h / 2, z);
      g.add(b);
      for (let k = 0; k < Math.floor(h / 3); k++) g.add(box(8.6, 1.1, 0.05, mat(0x6d8fb0, 0.15, 0.6), x, 2 + k * 3, z + 5.03));
    }
    // A white line fence around the field.
    for (let i = -12; i <= 12; i += 2) for (const [x, z] of [[i, -13], [i, 13], [-13, i], [13, i]]) g.add(box(0.06, 0.8, 0.06, mat(0xf0f0f0, 0.5), x, 0.4, z));
    return { group: g, bodies, background: new THREE.Color('#9fc4e8'), fog: new THREE.Fog('#c9dbe9', 70, 220), sky: atmosphere };
  }
  // Rooms: floor, four walls with skirting, ceiling lights, furniture.
  const RW = Math.max(w + 5, 10), RD = Math.max(d + 5, 10), H = 3.2;
  const lab = setting === 'lab';
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(RW, RD), new THREE.MeshStandardMaterial({ map: tex(lab ? 'wood' : 'concrete', lab ? wood : concrete), roughness: lab ? 0.55 : 0.85 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.002; floor.receiveShadow = true;
  g.add(floor);
  const wallMat = new THREE.MeshStandardMaterial({ map: tex(lab ? 'paintLab' : 'paintWh', () => paint(lab ? '#e9e6df' : '#c9ccd1')), roughness: 0.9 });
  const skirting = mat(lab ? 0x5d4a3a : 0xf2c21b, 0.6);
  for (const [sx, sz, x, z] of [[RW, 0.2, 0, -RD / 2], [RW, 0.2, 0, RD / 2], [0.2, RD, -RW / 2, 0], [0.2, RD, RW / 2, 0]] as const) {
    const wall = box(sx, H, sz, wallMat, x, H / 2, z);
    wall.castShadow = false;   // the sun comes in through the windows; walls must not shade the whole room
    g.add(wall);
    g.add(box(sx === 0.2 ? 0.22 : sx, 0.12, sz === 0.2 ? 0.22 : sz, skirting, x, 0.06, z));
    solid(sx, H, sz, x, H / 2, z);
  }
  // Windows on the back wall (bright, they light the room) and ceiling light panels.
  for (let i = -1; i <= 1; i++) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.3), new THREE.MeshBasicMaterial({ color: lab ? 0xdff0ff : 0xf2f6fa }));
    win.position.set(i * RW * 0.28, 1.8, -RD / 2 + 0.11);
    g.add(win);
    g.add(box(1.7, 0.06, 0.08, mat(0xffffff, 0.4), i * RW * 0.28, 1.12, -RD / 2 + 0.13));
  }
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(RW, RD), mat(0xf4f4f2, 1));
  ceil.rotation.x = Math.PI / 2; ceil.position.y = H;
  g.add(ceil);
  for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z += 2) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    panel.rotation.x = Math.PI / 2; panel.position.set(x * RW * 0.3, H - 0.01, z * RD * 0.2);
    g.add(panel);
  }
  if (lab) {
    // Work benches with monitors, a shelf with boxes, a plant.
    const benchTop = mat(0xd9d4c7, 0.6), legs = mat(0x3a3f47, 0.4, 0.6);
    for (const [x, z, ry] of [[-RW / 2 + 0.6, -1, Math.PI / 2], [RW / 2 - 0.6, 1, -Math.PI / 2]] as const) {
      g.add(box(2.2, 0.05, 0.75, benchTop, x, 0.9, z, ry));
      for (const s of [-1, 1]) for (const t of [-1, 1]) g.add(box(0.05, 0.9, 0.05, legs, x + (ry ? t * 0.3 : s * 1), 0.45, z + (ry ? s * 1 : t * 0.3)));
      g.add(box(0.05, 0.36, 0.56, mat(0x111214, 0.3), x + (ry > 0 ? -0.2 : 0.2), 1.18, z));
      solid(0.75, 0.95, 2.2, x, 0.47, z);
    }
    const shelf = mat(0x8d6e4f, 0.7);
    g.add(box(1.6, 1.8, 0.4, shelf, RW * 0.3, 0.9, -RD / 2 + 0.35));
    for (let i = 0; i < 6; i++) g.add(box(0.3, 0.22, 0.3, mat([0x3d7dd8, 0xe4572e, 0x20bf6b, 0xf7b731][i % 4], 0.6), RW * 0.3 - 0.55 + (i % 3) * 0.5, 0.5 + Math.floor(i / 3) * 0.6, -RD / 2 + 0.35));
    solid(1.6, 1.8, 0.4, RW * 0.3, 0.9, -RD / 2 + 0.35);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.35, 16), mat(0xb5651d, 0.8));
    pot.position.set(-RW / 2 + 0.5, 0.18, RD / 2 - 0.5); g.add(pot);
    const plant = new THREE.Mesh(new THREE.SphereGeometry(0.35, 14, 10), mat(0x2f7d32, 0.9));
    plant.position.set(-RW / 2 + 0.5, 0.6, RD / 2 - 0.5); g.add(plant);
  } else {
    // Warehouse racking with pallets and boxes, yellow floor lanes.
    const rack = mat(0x1f5fbf, 0.5, 0.4), beam = mat(0xf07c1a, 0.5, 0.3), carton = mat(0xc49a6c, 0.85);
    for (const z of [-RD / 2 + 0.7, RD / 2 - 0.7]) {
      for (let x = -RW / 2 + 1; x <= RW / 2 - 1; x += 2.2) {
        for (const s of [-1, 1]) g.add(box(0.08, 2.6, 0.08, rack, x + s * 1, 1.3, z));
        for (const y of [0.15, 1.1, 2.0]) {
          g.add(box(2.1, 0.08, 0.9, beam, x, y, z));
          if (r() > 0.3) g.add(box(0.5 + r() * 0.5, 0.35 + r() * 0.3, 0.6, carton, x + (r() - 0.5) * 0.8, y + 0.25, z));
        }
      }
      solid(RW - 1, 2.6, 0.9, 0, 1.3, z);
    }
    for (const x of [-RW / 2 + 1.6, RW / 2 - 1.6]) {
      const lane = new THREE.Mesh(new THREE.PlaneGeometry(0.1, RD - 3), new THREE.MeshBasicMaterial({ color: 0xf2c21b }));
      lane.rotation.x = -Math.PI / 2; lane.position.set(x, 0.001, 0);
      g.add(lane);
    }
  }
  return { group: g, bodies, background: new THREE.Color(lab ? '#dcd8d0' : '#b9bec4'), fog: new THREE.Fog(lab ? '#dcd8d0' : '#b9bec4', 18, 60) };
}
