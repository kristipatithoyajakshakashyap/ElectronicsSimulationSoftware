// Play-area arenas: the floor (drawn on a canvas, so line sensors and cameras see exactly the same thing),
// static obstacles and loose objects. Units are metres; +x right, +z towards the viewer, y up.
export type Vec3 = [number, number, number];
export interface ArenaObject {
  shape: 'box' | 'sphere' | 'cylinder' | 'ring' | 'pad' | 'marker' | 'bin';
  size: Vec3;              // box: w h d; sphere: r; cylinder: r h; ring: r tube; pad/marker: w d
  pos: Vec3;
  rotY?: number;
  color: string;
  /** Loose objects are pushed, picked and dropped; fixed ones never move. */
  dynamic?: boolean;
  mass?: number;
  /** Not solid (flight rings and gates): visual only. */
  ghost?: boolean;
  label?: string;
}
export interface Arena {
  id: string;
  name: string;
  hint: string;
  /** Floor size in metres. */
  w: number;
  d: number;
  floor: (g: CanvasRenderingContext2D, px: (m: number) => number, W: number, D: number) => void;
  objects: ArenaObject[];
  /** Where a robot starts: position and heading (radians, 0 = facing -z). */
  spawn: { x: number; z: number; heading: number };
  walls?: boolean;
  sky?: string;
  /** Surroundings: engineering lab, warehouse or outdoor field. */
  setting?: 'lab' | 'warehouse' | 'outdoor';
}

const grid = (g: CanvasRenderingContext2D, px: (m: number) => number, W: number, D: number, step = 0.5, base = '#e9ecef', line = 'rgba(40,50,60,.14)') => {
  g.fillStyle = base;
  g.fillRect(0, 0, px(W), px(D));
  g.strokeStyle = line;
  g.lineWidth = 2;
  for (let x = 0; x <= W + 1e-6; x += step) { g.beginPath(); g.moveTo(px(x), 0); g.lineTo(px(x), px(D)); g.stroke(); }
  for (let z = 0; z <= D + 1e-6; z += step) { g.beginPath(); g.moveTo(0, px(z)); g.lineTo(px(W), px(z)); g.stroke(); }
};

/** Black tape line (19 mm, like electrical tape on a white floor). */
const tape = (g: CanvasRenderingContext2D, px: (m: number) => number, draw: (p: Path2D, m: (v: number) => number) => void, width = 0.019) => {
  const p = new Path2D();
  draw(p, px);
  g.strokeStyle = '#111';
  g.lineWidth = px(width);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke(p);
};

export const ARENAS: Arena[] = [
  {
    id: 'sandbox', name: 'Sandbox', hint: 'An open floor with a 0.5 m grid. Good for first tests of driving, flying and the arm.',
    w: 8, d: 8, spawn: { x: 0, z: 1, heading: 0 }, walls: true,
    floor: (g, px, W, D) => grid(g, px, W, D),
    objects: [
      { shape: 'box', size: [0.08, 0.08, 0.08], pos: [0.6, 0.04, -0.6], color: '#e4572e', dynamic: true, mass: 0.05, label: 'red cube' },
      { shape: 'sphere', size: [0.04, 0, 0], pos: [-0.6, 0.04, -0.4], color: '#2e86de', dynamic: true, mass: 0.03, label: 'blue ball' },
    ],
  },
  {
    id: 'line', name: 'Line track', hint: 'Black 19 mm tape on white: an oval with a figure-8 crossing. Line sensors and cameras read this floor.',
    w: 5, d: 3.4, spawn: { x: 0, z: 1.1, heading: Math.PI / 2 }, walls: false,
    floor: (g, px, W, D) => {
      g.fillStyle = '#f7f7f4'; g.fillRect(0, 0, px(W), px(D));
      const cx = W / 2, cz = D / 2;
      tape(g, px, (p, m) => {
        // Rounded-rectangle oval: straights of 2.4 m, 1.1 m radius ends.
        const r = 1.1, s = 1.2;
        p.moveTo(m(cx - s), m(cz - r));
        p.lineTo(m(cx + s), m(cz - r));
        p.arc(m(cx + s), m(cz), m(r), -Math.PI / 2, Math.PI / 2);
        p.lineTo(m(cx - s), m(cz + r));
        p.arc(m(cx - s), m(cz), m(r), Math.PI / 2, (3 * Math.PI) / 2);
      });
      // Start / finish mark.
      g.fillStyle = '#1b9c5a'; g.fillRect(px(cx - 0.02), px(cz + 1.1 - 0.12), px(0.04), px(0.24));
    },
    objects: [],
  },
  {
    id: 'figure8', name: 'Figure-8 & junctions', hint: 'A figure-8 with a crossing, a T junction and a gap: harder line following and path decisions.',
    w: 5, d: 3.4, spawn: { x: -1.2, z: 1.2, heading: Math.PI / 2 }, walls: false,
    floor: (g, px, W, D) => {
      g.fillStyle = '#f7f7f4'; g.fillRect(0, 0, px(W), px(D));
      const cx = W / 2, cz = D / 2;
      tape(g, px, (p, m) => {
        p.ellipse(m(cx - 1.05), m(cz), m(0.95), m(0.95), 0, 0, Math.PI * 2);
        p.moveTo(m(cx + 2.0), m(cz));
        p.ellipse(m(cx + 1.05), m(cz), m(0.95), m(0.95), 0, 0, Math.PI * 2);
        p.moveTo(m(cx + 1.05), m(cz - 0.95)); p.lineTo(m(cx + 1.05), m(cz - 1.55));
      });
      // A 6 cm gap in the line (sensors see white: keep going straight).
      g.fillStyle = '#f7f7f4'; g.fillRect(px(cx - 1.05 - 0.03), px(cz + 0.9), px(0.06), px(0.1));
    },
    objects: [],
  },
  {
    id: 'maze', name: 'Obstacle maze', hint: 'Walls and boxes: test ultrasonic / IR obstacle avoidance and path finding.',
    w: 4, d: 4, spawn: { x: -1.6, z: 1.6, heading: 0 }, walls: true,
    floor: (g, px, W, D) => grid(g, px, W, D, 0.25, '#dfe6e9'),
    objects: [
      { shape: 'box', size: [2.4, 0.2, 0.05], pos: [-0.4, 0.1, 0.6], color: '#8395a7' },
      { shape: 'box', size: [2.4, 0.2, 0.05], pos: [0.4, 0.1, -0.5], color: '#8395a7' },
      { shape: 'box', size: [0.05, 0.2, 1.2], pos: [1.0, 0.1, 1.3], color: '#8395a7' },
      { shape: 'box', size: [0.3, 0.3, 0.3], pos: [-1.1, 0.15, -1.3], color: '#ee5253', dynamic: true, mass: 0.6, label: 'box' },
      { shape: 'cylinder', size: [0.12, 0.3, 0], pos: [1.3, 0.15, -1.2], color: '#10ac84', label: 'pillar' },
    ],
  },
  {
    id: 'warehouse', name: 'Pick & place', hint: 'A work table with coloured cubes and a ball in front of the robot arm, and two bins to sort them into (A on the right, B on the left).',
    w: 3, d: 3, spawn: { x: 0, z: 0.1, heading: 0 }, walls: true,
    floor: (g, px, W, D) => { grid(g, px, W, D, 0.25, '#e8e4dc'); g.strokeStyle = 'rgba(40,50,60,.35)'; g.lineWidth = 2; g.beginPath(); g.arc(px(W / 2), px(D / 2 + 0.1), px(0.22), 0, Math.PI * 2); g.stroke(); },
    objects: [
      { shape: 'box', size: [0.04, 0.04, 0.04], pos: [0, 0.02, -0.08], color: '#e4572e', dynamic: true, mass: 0.03, label: 'red cube' },
      { shape: 'box', size: [0.04, 0.04, 0.04], pos: [0.11, 0.02, -0.03], color: '#2e86de', dynamic: true, mass: 0.03, label: 'blue cube' },
      { shape: 'box', size: [0.04, 0.04, 0.04], pos: [-0.11, 0.02, -0.03], color: '#20bf6b', dynamic: true, mass: 0.03, label: 'green cube' },
      { shape: 'sphere', size: [0.02, 0, 0], pos: [0, 0.02, -0.2], color: '#f7b731', dynamic: true, mass: 0.02, label: 'yellow ball' },
      { shape: 'bin', size: [0.12, 0.04, 0.12], pos: [0.2, 0.02, 0.12], color: '#4b6584', label: 'bin A' },
      { shape: 'bin', size: [0.12, 0.04, 0.12], pos: [-0.2, 0.02, 0.12], color: '#4b6584', label: 'bin B' },
      { shape: 'marker', size: [0.05, 0.05, 0], pos: [0.18, 0.001, -0.18], color: '#111', label: 'tag 1' },
    ],
  },
  {
    id: 'flight', name: 'Flight field', hint: 'A 20 m field with a landing pad, height poles and gates to fly through. Drones start on the pad.',
    w: 20, d: 20, spawn: { x: 0, z: 4, heading: 0 }, walls: false, sky: '#bcd9f2',
    floor: (g, px, W, D) => {
      g.fillStyle = '#7fb069'; g.fillRect(0, 0, px(W), px(D));
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 3;
      for (let x = 0; x <= W; x += 2) { g.beginPath(); g.moveTo(px(x), 0); g.lineTo(px(x), px(D)); g.stroke(); }
      for (let z = 0; z <= D; z += 2) { g.beginPath(); g.moveTo(0, px(z)); g.lineTo(px(W), px(z)); g.stroke(); }
      // Landing pad "H".
      const cx = W / 2, cz = D / 2 + 4;
      g.fillStyle = '#2d3436'; g.beginPath(); g.arc(px(cx), px(cz), px(0.6), 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#fdcb6e'; g.lineWidth = px(0.05); g.beginPath(); g.arc(px(cx), px(cz), px(0.52), 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#fff'; g.font = `bold ${px(0.6)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', px(cx), px(cz));
    },
    objects: [
      { shape: 'ring', size: [0.9, 0.05, 0], pos: [0, 1.5, -2], color: '#ff7f50', ghost: true, label: 'gate 1 (1.5 m)' },
      { shape: 'ring', size: [0.9, 0.05, 0], pos: [3, 2.5, -6], rotY: 0.6, color: '#ff7f50', ghost: true, label: 'gate 2 (2.5 m)' },
      { shape: 'cylinder', size: [0.04, 3, 0], pos: [-3, 1.5, 0], color: '#dfe6e9', label: 'height pole 3 m' },
      { shape: 'cylinder', size: [0.04, 3, 0], pos: [3, 1.5, 0], color: '#dfe6e9', label: 'height pole 3 m' },
      { shape: 'box', size: [1.2, 1.2, 1.2], pos: [-5, 0.6, -5], color: '#b2bec3', label: 'building' },
    ],
  },
  {
    id: 'vision', name: 'Vision room', hint: 'Coloured objects and markers on a plain floor: for camera colour / object detection.',
    w: 4, d: 4, spawn: { x: 0, z: 1.4, heading: 0 }, walls: true,
    floor: (g, px, W, D) => grid(g, px, W, D, 1, '#f1f2f6', 'rgba(40,50,60,.06)'),
    objects: [
      { shape: 'box', size: [0.2, 0.2, 0.2], pos: [-0.8, 0.1, -0.8], color: '#e84118', label: 'red box' },
      { shape: 'sphere', size: [0.12, 0, 0], pos: [0, 0.12, -1.1], color: '#0097e6', label: 'blue ball' },
      { shape: 'cylinder', size: [0.1, 0.3, 0], pos: [0.9, 0.15, -0.7], color: '#44bd32', label: 'green can' },
      { shape: 'box', size: [0.2, 0.2, 0.2], pos: [1.2, 0.1, 0.3], color: '#fbc531', dynamic: true, mass: 0.3, label: 'yellow box' },
      { shape: 'marker', size: [0.2, 0.2, 0], pos: [-1.2, 0.001, 0.4], color: '#111', label: 'tag 7' },
    ],
  },
];

export const arenaById = (id: string | undefined) => ARENAS.find((a) => a.id === id) || ARENAS[0];
