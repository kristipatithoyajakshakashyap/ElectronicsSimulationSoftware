// Play area: a separate 3D world with real rigid-body physics (cannon-es) where robots built on the bench are
// tested. The bench simulator keeps running the code; every frame robots turn the board's outputs (ESC / servo
// pulses, motor voltages) into forces, physics steps, and sensors read this world back (raycasts for distance,
// the floor image for line sensors, the body state for IMU / altitude / GPS, a rendered view for cameras).
import { RosBridge } from './rosbridge.ts';
import * as THREE from 'three';
import { PlayGraphics } from './graphics.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as CANNON from 'cannon-es';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ARENAS, arenaById, type Arena, type ArenaObject } from './arenas.ts';
import { robotsOnBench, type PlayRobot, type PlayCtx } from './robots.ts';
import { buildScenery, environment, skyEnvironment } from './scenery.ts';

export type CamMode = 'orbit' | 'chase' | 'top' | 'fpv';
const FLOOR_PX = 400;   // floor texture pixels per metre (line sensors sample it; 2.5 mm per pixel)
const STEP = 1 / 240;

export interface PlayOptions { store: any; world: any; sim: () => any; toast?: (m: string, l?: string) => void; onChange?: () => void; shapes?: () => any[] }

export class PlayArea {
  /** ROS 2 interface of the robots (Gazebo-style plugins) and the RViz-lite overlay. */
  ros!: RosBridge;
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 1, 0.01, 200);
  controls: OrbitControls;
  physics = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.81, 0) });
  arena: Arena = ARENAS[0];
  camMode: CamMode = 'orbit';
  robots: PlayRobot[] = [];
  paused = false;
  visible = false;
  /** The code is running: physics keeps going (and sensors keep reading) even while the view is hidden. */
  active = false;
  wind = 0;
  /** Floor image for line sensors and cameras (same pixels as the drawn floor). */
  private floorData: ImageData | null = null;
  private floorW = 1;
  private floorD = 1;
  private arenaRoot = new THREE.Group();
  private robotRoot = new THREE.Group();
  private loose: { body: CANNON.Body; mesh: THREE.Object3D; start: CANNON.Vec3; label?: string }[] = [];
  private statics: CANNON.Body[] = [];
  private raf = 0;
  private last = 0;
  private acc = 0;
  private robotsKey = '';
  readonly opts: PlayOptions;
  readonly materials = { ground: new CANNON.Material('ground'), wheel: new CANNON.Material('wheel'), object: new CANNON.Material('object') };
  readonly raycaster = new THREE.Raycaster();
  /** Objects sensors can see (arena objects and loose objects; robots add their own). */
  readonly solids: THREE.Object3D[] = [];

  constructor(host: HTMLElement, opts: PlayOptions) {
    this.opts = opts;
    this.el = document.createElement('div');
    this.el.id = 'play-area';
    this.el.hidden = true;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'play-canvas';
    this.el.append(this.canvas);
    host.append(this.el);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.scene.add(this.arenaRoot, this.robotRoot);
    this.ros = new RosBridge(this);
    this.scene.add(this.ros.overlay);
    // Light: soft sky + a sun with shadows.
    this.scene.add(new THREE.HemisphereLight(0xf2f6ff, 0x8a8f80, 0.9));
    const sun = new THREE.DirectionalLight(0xfff4e6, 2.6);
    sun.position.set(4, 9, 5);
    sun.castShadow = true;
    // A tight shadow box that follows the robot (sharp, soft-edged shadows) — see followSun().
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 30 });
    sun.shadow.bias = -0.00025;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 4;
    this.scene.add(sun, sun.target);
    this.sun = sun;
    this.gfx = new PlayGraphics(this.renderer, this.scene, this.camera);
    // Physics: friction pairs (rubber wheel on floor grips, objects slide a little).
    this.physics.broadphase = new CANNON.SAPBroadphase(this.physics);
    (this.physics.solver as CANNON.GSSolver).iterations = 14;
    this.physics.allowSleep = false;
    this.physics.addContactMaterial(new CANNON.ContactMaterial(this.materials.wheel, this.materials.ground, { friction: 1.1, restitution: 0 }));
    this.physics.addContactMaterial(new CANNON.ContactMaterial(this.materials.object, this.materials.ground, { friction: 0.5, restitution: 0.1 }));
    this.physics.addContactMaterial(new CANNON.ContactMaterial(this.materials.object, this.materials.object, { friction: 0.6, restitution: 0.05 }));
    this.physics.addContactMaterial(new CANNON.ContactMaterial(this.materials.wheel, this.materials.object, { friction: 0.9, restitution: 0 }));
    new ResizeObserver(() => this.resize()).observe(this.el);
    this.setArena(opts.store.state.arena?.id || 'sandbox');
  }

  // ---------------------------------------------------------------- arena
  setArena(id: string) {
    this.arena = arenaById(id);
    for (const b of [...this.statics, ...this.loose.map((l) => l.body)]) this.physics.removeBody(b);
    this.statics = [];
    this.loose = [];
    this.solids.length = 0;
    this.arenaRoot.clear();
    const a = this.arena;
    this.scene.environment = environment(this.renderer);
    this.scene.environmentIntensity = 0.55;
    // Floor: canvas texture (kept as ImageData for the line sensors) on a box, and a ground plane beyond it.
    const c = document.createElement('canvas');
    const px = (m: number) => m * FLOOR_PX * Math.min(1, 4096 / (Math.max(a.w, a.d) * FLOOR_PX));
    c.width = Math.round(px(a.w));
    c.height = Math.round(px(a.d));
    const g = c.getContext('2d', { willReadFrequently: true })!;
    a.floor(g, px, a.w, a.d);
    this.floorData = g.getImageData(0, 0, c.width, c.height);
    this.floorW = a.w;
    this.floorD = a.d;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(a.w, a.d), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = 'floor';
    this.arenaRoot.add(floor);
    // The world around the arena: a lab, a warehouse or an outdoor field (solid walls included).
    const sc = buildScenery(a.setting || (a.id === 'flight' ? 'outdoor' : a.id === 'maze' || a.id === 'warehouse' ? 'warehouse' : 'lab'), a.w, a.d, this.materials.ground);
    this.arenaRoot.add(sc.group);
    for (const b of sc.bodies) { this.physics.addBody(b); this.statics.push(b); }
    this.scene.background = sc.background;
    // The open sky is far brighter than a room (HDR): expose for it, like a camera stopping down outdoors.
    this.renderer.toneMappingExposure = sc.sky ? 0.5 : 1.05;
    if (sc.sky) { this.scene.environment = skyEnvironment(this.renderer, sc.sky); this.scene.environmentIntensity = 0.35; }
    this.scene.fog = sc.fog;
    const ground = new CANNON.Body({ mass: 0, material: this.materials.ground, shape: new CANNON.Plane() });
    ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.physics.addBody(ground);
    this.statics.push(ground);
    if (a.walls) {
      const h = 0.25, t = 0.04;
      for (const [w, d, x, z] of [[a.w, t, 0, -a.d / 2], [a.w, t, 0, a.d / 2], [t, a.d, -a.w / 2, 0], [t, a.d, a.w / 2, 0]] as const) {
        this.addObject({ shape: 'box', size: [w, h, d], pos: [x, h / 2, z], color: '#b2bec3', label: 'wall' });
      }
    }
    for (const o of a.objects) this.addObject(o);
    for (const o of this.opts.store.state.arena?.extra || []) this.addObject(o);
    this.robotsKey = '';
    this.syncRobots(true);
    this.resetCamera();
    this.render();
  }

  /** Put an object in the arena: a mesh (sensors see it) and, unless it is a ghost, a physics body. */
  addObject(o: ArenaObject) {
    const mat = new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.55, metalness: 0.05 });
    let geo: THREE.BufferGeometry;
    let shape: CANNON.Shape | null = null;
    const [a, b, c] = o.size;
    switch (o.shape) {
      case 'sphere': geo = new THREE.SphereGeometry(a, 32, 20); shape = new CANNON.Sphere(a); break;
      case 'cylinder': geo = new THREE.CylinderGeometry(a, a, b, 28); shape = new CANNON.Cylinder(a, a, b, 16); break;
      case 'ring': geo = new THREE.TorusGeometry(a, b, 12, 48); break;
      case 'pad': case 'marker': geo = new THREE.PlaneGeometry(a, b); break;
      case 'bin': {
        // Open tray: a floor and four walls (3 mm), so dropped objects land inside it.
        const t = 0.003, parts: [number, number, number, number, number, number][] = [[a, t, c, 0, -b / 2 + t / 2, 0], [t, b, c, -a / 2 + t / 2, 0, 0], [t, b, c, a / 2 - t / 2, 0, 0], [a, b, t, 0, 0, -c / 2 + t / 2], [a, b, t, 0, 0, c / 2 - t / 2]];
        geo = mergeGeometries(parts.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));
        const body = new CANNON.Body({ mass: 0, material: this.materials.object });
        for (const [w, h, d, x, y, z] of parts) body.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)), new CANNON.Vec3(x, y, z));
        body.position.set(...o.pos);
        if (o.rotY) body.quaternion.setFromEuler(0, o.rotY, 0);
        this.physics.addBody(body);
        this.statics.push(body);
        break;
      }
      default: geo = new THREE.BoxGeometry(a, b, c); shape = new CANNON.Box(new CANNON.Vec3(a / 2, b / 2, c / 2));
    }
    const mesh = new THREE.Mesh(geo, mat);
    if (o.shape === 'marker') {
      mesh.rotation.x = -Math.PI / 2;
      mat.map = markerTexture(o.label || 'tag');
      mat.color.set('#ffffff');
    }
    mesh.castShadow = o.shape !== 'marker' && o.shape !== 'pad';
    mesh.receiveShadow = true;
    mesh.position.set(...o.pos);
    if (o.rotY) mesh.rotation.y = o.rotY;
    mesh.userData.label = o.label || o.shape;
    mesh.userData.color = o.color;
    this.arenaRoot.add(mesh);
    if (!o.ghost && o.shape !== 'marker' && o.shape !== 'pad') this.solids.push(mesh);
    if (!shape || o.ghost) return;
    const body = new CANNON.Body({ mass: o.dynamic ? (o.mass ?? 0.1) : 0, material: this.materials.object, shape, linearDamping: 0.05, angularDamping: o.shape === 'sphere' ? 0.35 : 0.15 });   // rolling resistance: a ball slows and stops
    body.position.set(...o.pos);
    if (o.rotY) body.quaternion.setFromEuler(0, o.rotY, 0);
    this.physics.addBody(body);
    if (o.dynamic) this.loose.push({ body, mesh, start: body.position.clone(), label: o.label });
    else this.statics.push(body);
  }

  // ---------------------------------------------------------------- robots
  /** Robots on the bench (prebuilt robot parts, or frames with parts mounted on them) appear here. */
  syncRobots(force = false) {
    const found = robotsOnBench(this.opts.store.state, this.opts.world).sort((a, b) => Number(!!a.object) - Number(!!b.object));
    const key = found.map((f) => `${f.id}:${f.sig}`).join('|');
    if (!force && key === this.robotsKey) return;
    this.robotsKey = key;
    for (const r of this.robots) r.dispose();
    this.robots = [];
    this.robotRoot.clear();
    let i = 0;
    for (const f of found) {
      const r = f.make(this.ctx());
      const s = this.arena.spawn;
      r.spawn(f.object ? { x: s.x, z: s.z, heading: s.heading } : { x: s.x + i * 0.5, z: s.z, heading: s.heading });
      this.robots.push(r);
      if (!f.object) i++;
    }
    this.opts.onChange?.();
  }

  ctx(): PlayCtx {
    return {
      THREE, CANNON, scene: this.robotRoot, physics: this.physics, materials: this.materials,
      sim: this.opts.sim, store: this.opts.store, world: this.opts.world,
      floor: (x: number, z: number) => this.floorAt(x, z),
      ray: (from: THREE.Vector3, dir: THREE.Vector3, max: number, ignore?: THREE.Object3D) => this.ray(from, dir, max, ignore),
      solids: this.solids,
      // Loose arena objects, and shapes from the bench that can be pushed / picked.
      loose: () => [...this.loose, ...this.robots.map((r) => (r as any).loose?.()).filter(Boolean)],
      wind: () => this.wind,
      arena: () => this.arena,
    };
  }

  /** Floor brightness 0 (black tape) .. 1 (white) at a point (metres, arena centre is 0, 0). */
  floorAt(x: number, z: number) {
    const d = this.floorData;
    if (!d) return 1;
    const u = (x + this.floorW / 2) / this.floorW, v = (z + this.floorD / 2) / this.floorD;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return 0.75;
    const i = (Math.floor(v * d.height) * d.width + Math.floor(u * d.width)) * 4;
    return (0.2126 * d.data[i] + 0.7152 * d.data[i + 1] + 0.0722 * d.data[i + 2]) / 255;
  }

  /** The floor point under a screen position (normalized device coordinates), or null. */
  groundAt(nx: number, ny: number) {
    this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const r = this.raycaster.ray;
    if (Math.abs(r.direction.y) < 1e-6) return null;
    const t = -r.origin.y / r.direction.y;
    return t > 0 ? r.origin.clone().addScaledVector(r.direction, t) : null;
  }

  /** Distance to the first solid along a ray (metres), or Infinity. */
  ray(from: THREE.Vector3, dir: THREE.Vector3, max: number, ignore?: THREE.Object3D) {
    this.raycaster.set(from, dir.clone().normalize());
    this.raycaster.far = max;
    const targets = [...this.solids, ...this.robots.flatMap((r) => r.solids?.() || []).filter((o) => o !== ignore)];
    for (const hit of this.raycaster.intersectObjects(targets, true)) {
      let o: THREE.Object3D | null = hit.object, mine = false;
      while (o) { if (o === ignore) { mine = true; break; } o = o.parent; }
      if (!mine) return hit.distance;
    }
    // The ground counts too (a downward rangefinder sees the floor).
    if (dir.y < -1e-3) { const t = -from.y / dir.clone().normalize().y; if (t > 0 && t <= max) return t; }
    return Infinity;
  }

  // ---------------------------------------------------------------- loop
  show() {
    this.visible = true;
    this.el.hidden = false;
    this.syncRobots();
    this.resize();
    if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); }
  }
  hide() {
    this.visible = false;
    this.el.hidden = true;
    if (this.raf && !this.active) { cancelAnimationFrame(this.raf); this.raf = 0; }
  }
  setActive(on: boolean) {
    this.active = on;
    if (on) { this.syncRobots(); if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); } }
  }
  /** Reset robots and loose objects to their start. */
  reset() {
    for (const l of this.loose) { l.body.position.copy(l.start); l.body.velocity.setZero(); l.body.angularVelocity.setZero(); l.body.quaternion.set(0, 0, 0, 1); }
    let i = 0;
    for (const r of this.robots) { const s = this.arena.spawn; r.reset({ x: s.x + i * 0.5, z: s.z, heading: s.heading }); if (r.kind !== 'object') i++; }
    this.render();
  }
  private frame = (now: number) => {
    if (!this.visible && !this.active) { this.raf = 0; const s = this.opts.sim(); if (s) s.lockstep = false; return; }
    this.raf = requestAnimationFrame(this.frame);
    // Real elapsed time (up to 1/4 s per frame), so a slow GPU slows the picture, not the physics.
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    // Flight controllers run their code in step with the physics (the bench clock then waits).
    const sim = this.opts.sim();
    const lock = !!sim?.running && !sim.manual && this.robots.some((r) => (r as any).lockstep);
    this.publishCamera();
    if (sim) sim.lockstep = lock;
    // The debugger holds the bench: the arena waits too (robots must not drive on with frozen code).
    if ((sim as any)?.paused) { this.acc = 0; return; }
    if (!this.paused) {
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n < 60) {
        if (lock) sim.advance(STEP * 1000);
        for (const r of this.robots) r.step(STEP);
        this.physics.step(STEP);
        this.ros.step(STEP);
        this.acc -= STEP;
        n++;
      }
      if (n === 60) this.acc = 0;   // far too slow: drop time rather than spiral
      for (const l of this.loose) { l.mesh.position.copy(l.body.position as any); l.mesh.quaternion.copy(l.body.quaternion as any); }
      for (const r of this.robots) r.sync();
    }
    if (!this.visible) return;
    this.updateCamera(dt);
    this.render();
    this.hudTick += dt;
    if (this.hudTick > 0.2) { this.hudTick = 0; this.opts.onChange?.(); }
  };
  private hudTick = 0;

  /** Picture-in-picture of the robot's camera (bottom-left), shown while a robot carries a camera. */
  pipOn = true;
  sun!: THREE.DirectionalLight;
  gfx!: PlayGraphics;
  /** Keep the sun's shadow box on the robot being watched: crisp shadows wherever it goes. */
  private followSun() {
    const r = this.robots.find((x) => x.kind !== 'object');
    const p = r?.position?.() || new THREE.Vector3();
    this.sun.target.position.set(p.x, 0, p.z);
    this.sun.position.set(p.x + 4, 9, p.z + 5);
    this.sun.target.updateMatrixWorld();
  }
  readonly pip = new THREE.PerspectiveCamera(62, 4 / 3, 0.005, 120);
  private camRT: THREE.WebGLRenderTarget | null = null;
  private camShot: { t: number; w: number; h: number; img: any } | null = null;
  /**
   * What the robot camera sees, for the camera libraries (sim.camera.frame): BGR, rows top to bottom.
   * Rendered at most every 33 ms of simulated time (a 30 fps camera).
   */
  cameraFrame(w = 320, h = 240) {
    const rob = this.camRobot();
    rob?.sync();   // the camera rides on the mesh: bring it to where the body is now
    const pose = rob?.cameraPose?.();
    if (!pose) return null;
    const t = this.opts.sim()?.t ?? 0;
    if (this.camShot && this.camShot.w === w && this.camShot.h === h && t - this.camShot.t < 33) return this.camShot.img;
    if (!this.camRT || this.camRT.width !== w || this.camRT.height !== h) {
      this.camRT?.dispose();
      this.camRT = new THREE.WebGLRenderTarget(w, h);
      this.camRT.texture.colorSpace = THREE.SRGBColorSpace;
    }
    const cam = this.pip.clone();
    cam.position.copy(pose.pos); cam.quaternion.copy(pose.quat); cam.fov = pose.fov; cam.aspect = w / h; cam.updateProjectionMatrix();
    const r = this.renderer;
    r.setRenderTarget(this.camRT);
    r.render(this.scene, cam);
    const buf = new Uint8Array(w * h * 4);
    r.readRenderTargetPixels(this.camRT, 0, 0, w, h, buf);
    r.setRenderTarget(null);
    const data = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = ((h - 1 - y) * w + x) * 4, d = (y * w + x) * 3;
      data[d] = buf[s + 2]; data[d + 1] = buf[s + 1]; data[d + 2] = buf[s];
    }
    const img = { w, h, ch: 3, data };
    this.camShot = { t, w, h, img };
    return img;
  }
  /** Tell the simulator where camera pictures come from (while a robot with a camera is here). */
  private publishCamera() {
    const sim = this.opts.sim();
    if (!sim) return;
    sim.camera = this.camRobot() ? { frame: (w?: number, h?: number) => this.cameraFrame(w, h) } : null;
  }
  static PIP = { x: 12, y: 12, w: 256, h: 192 };
  /** The robot whose camera feeds the picture-in-picture (and FPV), if any. */
  camRobot() { return this.robots.find((r) => r.hasCamera?.()) || null; }
  render() {
    // OrbitControls re-aims the camera on update(): only in the free camera, or it fights chase / FPV.
    if (this.camMode === 'orbit') this.controls.update();
    const r = this.renderer;
    const size = r.getSize(new THREE.Vector2());
    r.setScissorTest(false);
    r.setViewport(0, 0, size.x, size.y);
    this.followSun();
    this.gfx.render();
    const rob = this.camRobot();
    const pose = rob && this.pipOn && this.camMode !== 'fpv' ? rob.cameraPose?.() : null;
    if (pose && size.x > 420) {
      const P = PlayArea.PIP;
      this.pip.position.copy(pose.pos);
      this.pip.quaternion.copy(pose.quat);
      this.pip.fov = pose.fov;
      this.pip.aspect = P.w / P.h;
      this.pip.updateProjectionMatrix();
      r.setViewport(P.x, P.y, P.w, P.h);
      r.setScissor(P.x, P.y, P.w, P.h);
      r.setScissorTest(true);
      r.render(this.scene, this.pip);
      r.setScissorTest(false);
      r.setViewport(0, 0, size.x, size.y);
    }
  }

  resize() {
    const r = this.el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.renderer.setSize(r.width, r.height, false);
    this.gfx?.setSize(r.width, r.height);
    this.camera.aspect = r.width / r.height;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  // ---------------------------------------------------------------- cameras
  setCamMode(m: CamMode) {
    this.camMode = m;
    this.controls.enabled = m === 'orbit';
    this.camera.up.set(0, 1, 0);
    if (m !== 'fpv' && this.camera.fov !== 50) { this.camera.fov = 50; this.camera.updateProjectionMatrix(); }
    const r = this.robots[0];
    if (r?.position) this.chaseLook.copy(r.position());
    if (m === 'orbit') this.resetCamera();
  }
  resetCamera() {
    const a = this.arena;
    const r = this.robots[0];
    if (r?.position) {
      // Close to the robot, looking over it into the arena.
      const p = r.position(), k = Math.max(0.35, (r.size?.() || 0.3) * 4);
      this.controls.target.set(p.x, p.y, p.z - k * 0.4);
      this.camera.position.set(p.x + k * 0.55, p.y + k * 0.75, p.z + k * 1.1);
    } else {
      // The whole arena from a three-quarter view (large fields: the area around the start).
      const s = Math.min(Math.max(a.w, a.d), 8);
      this.controls.target.set(0, 0, a.w > 10 ? a.spawn.z - 2 : 0);
      this.camera.position.set(s * 0.35, s * 0.62, (a.w > 10 ? a.spawn.z : 0) + s * 0.85);
    }
    this.controls.update();
  }
  private chaseLook = new THREE.Vector3();
  private updateCamera(dt: number) {
    const r = this.camMode === 'fpv' ? this.camRobot() || this.robots[0] : this.robots[0];
    if (!r || this.camMode === 'orbit') return;
    const p = r.position!();
    // Forward on the floor from the body's orientation (no Euler angles: no flips when it tilts).
    const fwd = r.forward?.() || new THREE.Vector3(-Math.sin(r.heading!()), 0, -Math.cos(r.heading!()));
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    const size = Math.max(0.15, r.size?.() || 0.3);
    const k = 1 - Math.exp(-dt * 5);
    if (this.camMode === 'top') {
      this.camera.position.lerp(new THREE.Vector3(p.x, p.y + Math.max(1.6, size * 9), p.z + 0.001), k);
      this.camera.up.set(fwd.x, 0, fwd.z);   // robot's forward is "up" on screen
      this.camera.lookAt(p);
    } else if (this.camMode === 'chase') {
      this.camera.up.set(0, 1, 0);
      const want = p.clone().addScaledVector(fwd, -size * 3.4).add(new THREE.Vector3(0, size * 1.5, 0));
      this.camera.position.lerp(want, k);
      this.chaseLook.lerp(p.clone().addScaledVector(fwd, size * 1.2).add(new THREE.Vector3(0, size * 0.25, 0)), k * 1.4);
      this.camera.lookAt(this.chaseLook);
    } else if (this.camMode === 'fpv') {
      this.camera.up.set(0, 1, 0);
      const cam = r.cameraPose?.();
      if (cam) {
        this.camera.position.copy(cam.pos);
        this.camera.quaternion.copy(cam.quat);
        if (Math.abs(this.camera.fov - cam.fov) > 0.1) { this.camera.fov = cam.fov; this.camera.updateProjectionMatrix(); }
      }
    }
  }

  /** Step physics and the code together for a fixed time (tests, and stepping while paused). */
  advance(ms: number) {
    const sim = this.opts.sim();
    const n = Math.round(ms / 1000 / STEP);
    this.publishCamera();
    for (let i = 0; i < n; i++) {
      if (sim?.running) sim.advance(STEP * 1000);
      for (const r of this.robots) r.step(STEP);
      this.physics.step(STEP);
      this.ros.step(STEP);
    }
    for (const l of this.loose) { l.mesh.position.copy(l.body.position as any); l.mesh.quaternion.copy(l.body.quaternion as any); }
    for (const r of this.robots) r.sync();
  }

  /** Telemetry of the first robot for the HUD. */
  telemetry(): Record<string, string> { return this.robots[0]?.telemetry() || {}; }

  fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else this.el.closest<HTMLElement>('.play-host')?.requestFullscreen?.().catch(() => this.opts.toast?.('Full screen is not available here.', 'warn'));
  }
}

/** A printed fiducial marker (simple 4×4 bit pattern from the label). */
function markerTexture(label: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 120;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, 120, 120);
  g.fillStyle = '#000'; g.fillRect(10, 10, 100, 100);
  let h = 7;
  for (const ch of label) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  for (let i = 0; i < 16; i++) if ((h >> i) & 1) { g.fillStyle = '#fff'; g.fillRect(25 + (i % 4) * 18, 25 + Math.floor(i / 4) * 18, 18, 18); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
