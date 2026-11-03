// ROS 2 for the robots in the Play area (like a Gazebo robot with its plugins). A robot with "ROS 2 interface"
// on becomes ROS nodes on the bench's graph:
//   car:   sub /cmd_vel (Twist)  pub /odom (Odometry), /tf odom→base_link, /scan (LaserScan, with the LiDAR),
//          /imu (Imu), /joint_states (wheels), static base_link→laser / imu_link
//   arm:   sub /joint_trajectory (JointTrajectory), action /arm_controller/follow_joint_trajectory, pub /joint_states
//   drone: sub /cmd_vel (Twist: velocity), services /takeoff /land (std_srvs/Trigger), pub /odom, /imu
// Built-in navigation nodes (Nav2-lite) on request: map_server (/map from the arena), slam (online mapping from
// /scan), planner + controller with the action /navigate_to_pose and the /plan path.
// Frames follow REP 103 / 105: map and odom have x forward from the start, y left, z up; base_link x forward.
import * as THREE from 'three';
import { QOS_LATCHED, QOS_SENSOR, RosGraph, yawOf, quatYaw, type RosNodeInfo } from '../sim/ros/graph.ts';
import type { PlayRobot } from './robots.ts';

const num = (x: any) => (x && typeof x === 'object' && 'v' in x ? Number(x.v) : Number(x) || 0);
const RES = 0.05;   // map resolution (m / cell)

/** World (Play area: x right, z towards the viewer) <-> ROS map frame (x right, y away from the viewer). */
const toRos = (x: number, z: number) => ({ x, y: -z });
const yawRos = (fwd: THREE.Vector3) => Math.atan2(-fwd.z, fwd.x);

interface Grid { w: number; h: number; ox: number; oy: number; data: Int8Array; logodds?: Float32Array }
interface Nav { node?: RosNodeInfo; goal: { x: number; y: number; yaw: number } | null; path: { x: number; y: number }[]; ctl: any; t0: number; lastProgress: number; best: number; recoveries: number; mode: 'map' | 'slam' }
interface RState {
  node: RosNodeInfo; ns: string; cmd: { vx: number; vy: number; wz: number; t: number } | null;
  last: Record<string, number>; scan: number[] | null; trail: { x: number; y: number }[];
  nav?: Nav; joints?: Record<string, number> | null;
}

export class RosBridge {
  private st = new Map<string, RState>();
  private graph: RosGraph | null = null;
  private grid: Grid | null = null;
  private mapNode: RosNodeInfo | null = null;
  private gen = -1;
  overlay = new THREE.Group();
  private scanPts: THREE.Points;
  private planLine: THREE.Line;
  private trailLine: THREE.Line;
  private goalMark: THREE.Mesh;
  private play: any;
  constructor(play: any) {
    this.play = play;
    this.overlay.name = 'ros-overlay';
    const pm = new THREE.PointsMaterial({ color: 0xff2d55, size: 0.035, sizeAttenuation: true, depthTest: false });
    this.scanPts = new THREE.Points(new THREE.BufferGeometry(), pm); this.scanPts.renderOrder = 10;
    this.planLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x22c55e, depthTest: false })); this.planLine.renderOrder = 10;
    this.trailLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x3b82f6, depthTest: false })); this.trailLine.renderOrder = 10;
    this.goalMark = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 12), new THREE.MeshBasicMaterial({ color: 0xf59e0b, depthTest: false }));
    this.goalMark.rotation.z = -Math.PI / 2; this.goalMark.visible = false; this.goalMark.renderOrder = 10;
    this.overlay.add(this.scanPts, this.planLine, this.trailLine, this.goalMark);
  }
  private props(r: PlayRobot) { return (this.play.opts.store.state.parts[r.id.split('#')[0]]?.props || {}) as Record<string, any>; }
  enabled(r: PlayRobot) { return !!this.props(r).ros; }

  /** One physics step (240 Hz): commands in, sensors out at their rates. */
  step(dt: number) {
    const sim = this.play.opts.sim();
    if (!sim?.running) { if (this.st.size) this.clear(); return; }
    const g: RosGraph = sim.ros;
    // A new run (the graph was reset): register again.
    if (g !== this.graph || this.gen !== g.version && !g.nodes.size) { this.graph = g; this.st.clear(); this.grid = null; this.mapNode = null; }
    this.gen = g.version;
    const t = sim.t;
    for (const r of this.play.robots as PlayRobot[]) {
      if (r.kind === 'object') continue;
      const on = this.enabled(r);
      let s = this.st.get(r.id);
      const p = this.props(r), key = `${p.rosNs || ''}|${p.rosNav || ''}`;
      if (s && (s as any).key !== key) { g.removeNode(s.node); for (const n of [...g.nodes.values()]) if (n.owner === 'play' && n.ns === s.ns) g.removeNode(n); this.st.delete(r.id); s = undefined; this.grid = null; }
      if (!on) { if (s) { g.removeNode(s.node); this.st.delete(r.id); (r as any).rosTwist = null; (r as any).rosJoints = null; } continue; }
      if (!s) { s = this.register(g, r); (s as any).key = key; }
      this.run(g, r, s, t, dt);
    }
    if (++this.ovTick % 24 === 0) this.drawOverlay();
  }
  private ovTick = 0;
  clear() {
    for (const [, s] of this.st) this.graph?.removeNode(s.node);
    this.st.clear();
    for (const r of this.play.robots as PlayRobot[]) { (r as any).rosTwist = null; (r as any).rosJoints = null; }
    this.scanPts.visible = this.planLine.visible = this.trailLine.visible = this.goalMark.visible = false;
  }

  private register(g: RosGraph, r: PlayRobot): RState {
    const p = this.props(r);
    const ns = String(p.rosNs || '').replace(/\/$/, '');
    const node = g.addNode(r.kind === 'car' ? 'diff_drive_controller' : r.kind === 'arm' ? 'arm_controller' : 'flight_controller', ns, 'play');
    const s: RState = { node, ns, cmd: null, last: {}, scan: null, trail: [] };
    if (r.kind === 'car' || r.kind === 'drone') {
      g.subscribe(node, 'cmd_vel', 'geometry_msgs/msg/Twist', undefined, (m) => { s.cmd = { vx: num(m.linear?.x), vy: num(m.linear?.y), wz: num(m.angular?.z), t: g.now() }; });
    }
    if (r.kind === 'car') {
      // Static transforms of the sensors on the robot.
      const L = (r.size?.() || 0.2);
      g.pub(node, '/tf_static', 'tf2_msgs/msg/TFMessage', { transforms: [this.tfMsg(g, 'base_link', 'laser', 0.02, 0, 0.12, 0), this.tfMsg(g, 'base_link', 'imu_link', 0, 0, 0.05, 0)] }, QOS_LATCHED);
      void L;
    }
    if (r.kind === 'drone') {
      const api = () => this.play.opts.sim()?.drone;
      g.service(node, 'takeoff', 'std_srvs/srv/Trigger', (_q, done) => { const a = api(); if (a) { a.arm?.(true); a.takeoff?.(1.0, this.play.opts.sim().t); } done({ success: !!a, message: a ? 'taking off to 1 m' : 'no flight controller' }); });
      g.service(node, 'land', 'std_srvs/srv/Trigger', (_q, done) => { const a = api(); a?.mode?.('LAND'); done({ success: !!a, message: 'landing' }); });
    }
    if (r.kind === 'arm') {
      g.subscribe(node, 'joint_trajectory', 'trajectory_msgs/msg/JointTrajectory', undefined, (m) => this.armTraj(r, s, m, null));
      g.actionServer(node, 'arm_controller/follow_joint_trajectory', 'control_msgs/action/FollowJointTrajectory', (goal, ctl) => this.armTraj(r, s, goal.goal.trajectory, ctl));
    }
    // Navigation (Nav2-lite) for cars.
    const nav = p.rosNav === 'map' || p.rosNav === 'slam' ? p.rosNav : null;
    if (r.kind === 'car' && nav) {
      s.nav = { goal: null, path: [], ctl: null, t0: 0, lastProgress: 0, best: Infinity, recoveries: 0, mode: nav };
      const bt = g.addNode('bt_navigator', ns, 'play');
      g.addNode('planner_server', ns, 'play');
      s.nav.node = g.addNode('controller_server', ns, 'play');
      g.actionServer(bt, 'navigate_to_pose', 'nav2_msgs/action/NavigateToPose', (goal, ctl) => {
        const ps = goal.goal.pose?.pose;
        if (!ps) { ctl.abort({ error_code: 1 }); return; }
        if (s.nav!.ctl) s.nav!.ctl.abort({ error_code: 2 });   // a new goal replaces the old one (preempt)
        s.nav!.goal = { x: num(ps.position?.x), y: num(ps.position?.y), yaw: yawOf(ps.orientation || { x: 0, y: 0, z: 0, w: 1 }) };
        s.nav!.ctl = ctl; s.nav!.path = []; s.nav!.t0 = g.now(); s.nav!.lastProgress = g.now(); s.nav!.best = Infinity; s.nav!.recoveries = 0;
        g.rosout(20, `${ns}/bt_navigator`, `Begin navigating from current location to (${s.nav!.goal.x.toFixed(2)}, ${s.nav!.goal.y.toFixed(2)})`);
      });
      this.ensureMap(g, nav);
    }
    this.st.set(r.id, s);
    return s;
  }

  private tfMsg(g: RosGraph, parent: string, child: string, x: number, y: number, z: number, yaw: number) {
    return { __type: 'geometry_msgs/msg/TransformStamped', header: { __type: 'std_msgs/msg/Header', stamp: g.stamp(), frame_id: parent }, child_frame_id: child,
      transform: { __type: 'geometry_msgs/msg/Transform', translation: { __type: 'geometry_msgs/msg/Vector3', x, y, z }, rotation: quatYaw(yaw) } };
  }
  private due(s: RState, key: string, hz: number, t: number) { if (t - (s.last[key] ?? -1e9) < 1000 / hz - 1e-6) return false; s.last[key] = t; return true; }

  private run(g: RosGraph, r: PlayRobot, s: RState, t: number, dt: number) {
    const car = r as any;
    const pos = r.position?.(), fwd = r.forward?.();
    if (!pos || !fwd) return;
    const { x, y } = toRos(pos.x, pos.z);
    const yaw = yawRos(fwd);
    // Commands: cmd_vel is followed while fresh (0.5 s watchdog, as diff_drive_controller does).
    const fresh = s.cmd && t - s.cmd.t < 500;
    if (r.kind === 'car') car.rosTwist = fresh ? { vx: s.cmd!.vx, vy: s.cmd!.vy, wz: s.cmd!.wz } : null;
    if (r.kind === 'drone' && fresh) { const a = this.play.opts.sim()?.drone; const vxm = s.cmd!.vx * Math.cos(yaw) - s.cmd!.vy * Math.sin(yaw), vym = s.cmd!.vx * Math.sin(yaw) + s.cmd!.vy * Math.cos(yaw); a?.velocity?.(vym, vxm, 0, 0.5, t); }
    // Odometry + TF at 30 Hz.
    if ((r.kind === 'car' || r.kind === 'drone') && this.due(s, 'odom', 30, t)) {
      const v = car.body?.velocity, w = car.body?.angularVelocity;
      const vf = v ? v.x * fwd.x + v.z * fwd.z : 0;
      const stamp = g.stamp();
      const z = r.kind === 'drone' ? pos.y : 0;
      g.pub(s.node, 'odom', 'nav_msgs/msg/Odometry', { __type: 'nav_msgs/msg/Odometry', header: { __type: 'std_msgs/msg/Header', stamp, frame_id: 'odom' }, child_frame_id: 'base_link',
        pose: { __type: 'geometry_msgs/msg/PoseWithCovariance', pose: { __type: 'geometry_msgs/msg/Pose', position: { __type: 'geometry_msgs/msg/Point', x, y, z }, orientation: quatYaw(yaw) }, covariance: new Array(36).fill(0) },
        twist: { __type: 'geometry_msgs/msg/TwistWithCovariance', twist: { __type: 'geometry_msgs/msg/Twist', linear: { __type: 'geometry_msgs/msg/Vector3', x: vf, y: 0, z: 0 }, angular: { __type: 'geometry_msgs/msg/Vector3', x: 0, y: 0, z: w ? w.y : 0 } }, covariance: new Array(36).fill(0) } });
      g.pub(s.node, '/tf', 'tf2_msgs/msg/TFMessage', { transforms: [this.tfMsg(g, 'odom', `${s.ns ? `${s.ns.replace(/^\//, '')}/` : ''}base_link`, x, y, z, yaw), this.tfMsg(g, 'map', 'odom', 0, 0, 0, 0)] });
      const last = s.trail[s.trail.length - 1];
      if (!last || Math.hypot(last.x - x, last.y - y) > 0.03) { s.trail.push({ x, y }); if (s.trail.length > 600) s.trail.shift(); }
    }
    // IMU at 50 Hz.
    if ((r.kind === 'car' || r.kind === 'drone') && this.due(s, 'imu', 50, t)) {
      const w = car.body?.angularVelocity;
      g.pub(s.node, 'imu', 'sensor_msgs/msg/Imu', { __type: 'sensor_msgs/msg/Imu', header: { __type: 'std_msgs/msg/Header', stamp: g.stamp(), frame_id: 'imu_link' }, orientation: quatYaw(yaw), orientation_covariance: new Array(9).fill(0),
        angular_velocity: { __type: 'geometry_msgs/msg/Vector3', x: 0, y: 0, z: w ? w.y + (Math.random() - 0.5) * 0.004 : 0 }, angular_velocity_covariance: new Array(9).fill(0),
        linear_acceleration: { __type: 'geometry_msgs/msg/Vector3', x: 0, y: 0, z: 9.81 + (Math.random() - 0.5) * 0.02 }, linear_acceleration_covariance: new Array(9).fill(0) }, QOS_SENSOR);
    }
    // LiDAR scan at 10 Hz.
    if (r.kind === 'car' && this.props(r).lidar && this.due(s, 'scan', 10, t)) {
      s.scan = this.scan(r, pos, fwd);
      g.pub(s.node, 'scan', 'sensor_msgs/msg/LaserScan', { __type: 'sensor_msgs/msg/LaserScan', header: { __type: 'std_msgs/msg/Header', stamp: g.stamp(), frame_id: 'laser' },
        angle_min: -Math.PI, angle_max: Math.PI - (2 * Math.PI) / 360, angle_increment: (2 * Math.PI) / 360, time_increment: 0.1 / 360, scan_time: 0.1, range_min: 0.15, range_max: 12, ranges: s.scan, intensities: s.scan.map((d) => (Number.isFinite(d) ? 47 : 0)) }, QOS_SENSOR);
      if (s.nav?.mode === 'slam') this.slamUpdate(x, y, yaw, s.scan);
    }
    // Wheel / arm joint states at 30 Hz.
    if (this.due(s, 'joints', 30, t)) {
      if (r.kind === 'car' && car.encAngle) g.pub(s.node, 'joint_states', 'sensor_msgs/msg/JointState', { __type: 'sensor_msgs/msg/JointState', header: { __type: 'std_msgs/msg/Header', stamp: g.stamp(), frame_id: '' }, name: ['left_wheel_joint', 'right_wheel_joint'], position: [car.encAngle.L, car.encAngle.R], velocity: [], effort: [] });
      if (r.kind === 'arm' && car.angles) {
        const names = Object.keys(car.angles);
        g.pub(s.node, 'joint_states', 'sensor_msgs/msg/JointState', { __type: 'sensor_msgs/msg/JointState', header: { __type: 'std_msgs/msg/Header', stamp: g.stamp(), frame_id: '' }, name: names.map((n) => `${n}_joint`), position: names.map((n) => ((car.angles[n] - 90) * Math.PI) / 180), velocity: names.map((n) => ((car.vel?.[n] || 0) * Math.PI) / 180), effort: [] });
      }
    }
    if (s.nav) this.navigate(g, r, s, x, y, yaw, t, dt);
    if (s.nav && this.due(s, 'map', 1, t) && this.grid) this.publishMap(g);
  }

  // ---------------------------------------------------------------- LiDAR
  /** 360 beams, 1° apart, counter-clockwise from the robot's forward direction (ROS convention). */
  private scan(r: PlayRobot, pos: THREE.Vector3, fwd: THREE.Vector3) {
    const from = pos.clone().add(new THREE.Vector3(0, 0.12, 0));
    const ignore = (r as any).mesh;
    const out: number[] = new Array(360);
    const base = Math.atan2(-fwd.z, fwd.x);
    for (let i = 0; i < 360; i++) {
      const a = base - Math.PI + (i * 2 * Math.PI) / 360;
      const dir = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
      const d = this.play.ray(from, dir, 12, ignore);
      out[i] = Number.isFinite(d) && d >= 0.15 ? +(d + (Math.random() - 0.5) * 0.01).toFixed(3) : Infinity;
    }
    return out;
  }

  // ---------------------------------------------------------------- map server / SLAM
  private ensureMap(g: RosGraph, mode: 'map' | 'slam') {
    if (this.grid) return;
    const a = this.play.arena;
    const w = Math.ceil(a.w / RES), h = Math.ceil(a.d / RES);
    const grid: Grid = { w, h, ox: -a.w / 2, oy: -a.d / 2, data: new Int8Array(w * h).fill(mode === 'slam' ? -1 : 0) };
    if (mode === 'map') {
      // Cells with a solid between 3 cm and 1 m above the floor are occupied (static scenery only).
      const rc = new THREE.Raycaster();
      const down = new THREE.Vector3(0, -1, 0);
      const solids = this.play.solids as THREE.Object3D[];
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const cx = grid.ox + (i + 0.5) * RES, cy = grid.oy + (j + 0.5) * RES;
        rc.set(new THREE.Vector3(cx, 1, -cy), down); rc.far = 0.97;
        grid.data[j * w + i] = rc.intersectObjects(solids, true).length ? 100 : 0;
      }
      if (a.walls) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (i === 0 || j === 0 || i === w - 1 || j === h - 1) grid.data[j * w + i] = 100;
    } else grid.logodds = new Float32Array(w * h);
    this.grid = grid;
    this.mapNode = g.addNode(mode === 'slam' ? 'slam_toolbox' : 'map_server', '', 'play');
    this.publishMap(g);
  }
  private slamUpdate(x: number, y: number, yaw: number, ranges: number[]) {
    const G = this.grid;
    if (!G?.logodds) return;
    const cell = (px: number, py: number) => { const i = Math.floor((px - G.ox) / RES), j = Math.floor((py - G.oy) / RES); return i < 0 || j < 0 || i >= G.w || j >= G.h ? -1 : j * G.w + i; };
    for (let k = 0; k < ranges.length; k += 2) {
      const d = ranges[k], a = yaw - Math.PI + (k * 2 * Math.PI) / 360;
      const dist = Number.isFinite(d) ? Math.min(d, 6) : 6;
      for (let s = 0; s < dist - RES; s += RES) { const c = cell(x + Math.cos(a) * s, y + Math.sin(a) * s); if (c >= 0) G.logodds[c] = Math.max(-4, G.logodds[c] - 0.4); }
      if (Number.isFinite(d) && d < 6) { const c = cell(x + Math.cos(a) * d, y + Math.sin(a) * d); if (c >= 0) G.logodds[c] = Math.min(4, G.logodds[c] + 0.9); }
    }
    for (let c = 0; c < G.data.length; c++) { const l = G.logodds[c]; G.data[c] = l > 0.6 ? 100 : l < -0.6 ? 0 : -1; }
  }
  private publishMap(g: RosGraph) {
    const G = this.grid!;
    g.pub(this.mapNode!, '/map', 'nav_msgs/msg/OccupancyGrid', { __type: 'nav_msgs/msg/OccupancyGrid', header: { __type: 'std_msgs/msg/Header', stamp: g.stamp(), frame_id: 'map' },
      info: { __type: 'nav_msgs/msg/MapMetaData', map_load_time: g.stamp(), resolution: RES, width: G.w, height: G.h, origin: { __type: 'geometry_msgs/msg/Pose', position: { __type: 'geometry_msgs/msg/Point', x: G.ox, y: G.oy, z: 0 }, orientation: quatYaw(0) } },
      data: Array.from(G.data) }, QOS_LATCHED);
  }

  // ---------------------------------------------------------------- Nav2-lite: planner + controller
  private plan(sx: number, sy: number, gx: number, gy: number, radius: number) {
    const G = this.grid;
    if (!G) return null;
    const W = G.w, H = G.h, inflate = Math.ceil(radius / RES);
    const blocked = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (G.data[j * W + i] === 100) {
      for (let dj = -inflate; dj <= inflate; dj++) for (let di = -inflate; di <= inflate; di++) {
        const a = i + di, b = j + dj;
        if (a >= 0 && b >= 0 && a < W && b < H && di * di + dj * dj <= inflate * inflate) blocked[b * W + a] = 1;
      }
    }
    const idx = (x: number, y: number) => { const i = Math.floor((x - G.ox) / RES), j = Math.floor((y - G.oy) / RES); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; };
    const s = idx(sx, sy), goal = idx(gx, gy);
    if (s < 0 || goal < 0 || blocked[goal]) return null;
    blocked[s] = 0;
    const gs = new Float64Array(W * H).fill(Infinity), came = new Int32Array(W * H).fill(-1), open: number[] = [s], inOpen = new Uint8Array(W * H);
    const hfn = (c: number) => Math.hypot((c % W) - (goal % W), Math.floor(c / W) - Math.floor(goal / W));
    const f = new Float64Array(W * H).fill(Infinity);
    gs[s] = 0; f[s] = hfn(s); inOpen[s] = 1;
    for (let it = 0; it < 200000 && open.length; it++) {
      let bi = 0;
      for (let k = 1; k < open.length; k++) if (f[open[k]] < f[open[bi]]) bi = k;
      const c = open[bi]; open[bi] = open[open.length - 1]; open.pop(); inOpen[c] = 0;
      if (c === goal) break;
      const ci = c % W, cj = Math.floor(c / W);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const a = ci + di, b = cj + dj;
        if (a < 0 || b < 0 || a >= W || b >= H) continue;
        const n = b * W + a;
        if (blocked[n] || (di && dj && (blocked[cj * W + a] || blocked[b * W + ci]))) continue;
        const cost = gs[c] + (di && dj ? Math.SQRT2 : 1) + (G.data[n] === -1 ? 0.3 : 0);
        if (cost < gs[n]) { gs[n] = cost; came[n] = c; f[n] = cost + hfn(n); if (!inOpen[n]) { open.push(n); inOpen[n] = 1; } }
      }
    }
    if (came[goal] < 0 && goal !== s) return null;
    const cells: number[] = [];
    for (let c = goal; c !== -1; c = came[c]) cells.unshift(c);
    const pts = cells.map((c) => ({ x: G.ox + ((c % W) + 0.5) * RES, y: G.oy + (Math.floor(c / W) + 0.5) * RES }));
    // Thin the path to every 4th cell (smooth enough for pure pursuit), keep the exact goal.
    const out = pts.filter((_, i) => i % 4 === 0);
    out.push({ x: gx, y: gy });
    return out;
  }
  private navigate(g: RosGraph, r: PlayRobot, s: RState, x: number, y: number, yaw: number, t: number, dt: number) {
    const n = s.nav!;
    if (!n.goal || !n.ctl) return;
    void dt;
    const ctl = n.ctl;
    // The controller publishes /cmd_vel (as controller_server does); the base follows it like any other command.
    const twist = (vx: number, wz: number) => g.pub(n.node!, 'cmd_vel', 'geometry_msgs/msg/Twist', { __type: 'geometry_msgs/msg/Twist', linear: { __type: 'geometry_msgs/msg/Vector3', x: vx, y: 0, z: 0 }, angular: { __type: 'geometry_msgs/msg/Vector3', x: 0, y: 0, z: wz } });
    const stop = () => twist(0, 0);
    if (ctl.isCancel()) { stop(); ctl.canceled({ error_code: 0 }); n.goal = null; n.ctl = null; n.path = []; return; }
    const dist = Math.hypot(n.goal.x - x, n.goal.y - y);
    if (dist < 0.12) {
      stop();
      g.rosout(20, `${s.ns}/bt_navigator`, 'Goal succeeded');
      ctl.succeed({ error_code: 0 }); n.goal = null; n.ctl = null; n.path = [];
      return;
    }
    // Re-plan at 2 Hz (the SLAM map grows; obstacles appear).
    if (!n.path.length || this.due(s, 'plan', 2, t)) {
      const p = this.plan(x, y, n.goal.x, n.goal.y, Math.max(0.12, ((r.size?.() || 0.2) * 0.6)));
      if (!p) {
        if (t - n.t0 > 3000 || n.mode === 'map') { stop(); g.rosout(40, `${s.ns}/planner_server`, 'GridBased: failed to create plan, no valid path found'); ctl.abort({ error_code: 204 }); n.goal = null; n.ctl = null; return; }
      } else n.path = p;
      g.pub(s.node, 'plan', 'nav_msgs/msg/Path', { __type: 'nav_msgs/msg/Path', header: { __type: 'std_msgs/msg/Header', stamp: g.stamp(), frame_id: 'map' }, poses: n.path.map((q) => ({ __type: 'geometry_msgs/msg/PoseStamped', header: { __type: 'std_msgs/msg/Header', stamp: g.stamp(), frame_id: 'map' }, pose: { __type: 'geometry_msgs/msg/Pose', position: { __type: 'geometry_msgs/msg/Point', x: q.x, y: q.y, z: 0 }, orientation: quatYaw(0) } })) });
    }
    // Regulated pure pursuit at 20 Hz: a look-ahead point on the path; turn in place when far off heading.
    if (!this.due(s, 'ctl', 20, t)) return;
    let k = 0;
    while (k < n.path.length - 1 && Math.hypot(n.path[k].x - x, n.path[k].y - y) < 0.3) k++;
    const tgt = n.path[Math.min(k, n.path.length - 1)];
    const ang = Math.atan2(tgt.y - y, tgt.x - x);
    let err = ang - yaw;
    while (err > Math.PI) err -= 2 * Math.PI;
    while (err < -Math.PI) err += 2 * Math.PI;
    const vmax = Math.min(0.26, ((r as any).vmax || 0.3) * 0.7);
    const front = s.scan ? Math.min(...s.scan.slice(165, 196).filter(Number.isFinite), 12) : 12;
    let vx = Math.abs(err) > 0.9 ? 0 : vmax * Math.max(0.25, Math.cos(err)) * Math.min(1, dist / 0.4 + 0.3);
    if (front < 0.22) vx = Math.min(vx, 0);   // something right in front: rotate only (re-plan goes round it)
    const wz = Math.max(-1.6, Math.min(1.6, 2.2 * err));
    twist(vx, wz);
    // Progress and recovery: no progress for 6 s -> back up a little, then abort after 3 recoveries.
    if (dist < n.best - 0.05) { n.best = dist; n.lastProgress = t; }
    if (t - n.lastProgress > 6000) {
      n.recoveries++; n.lastProgress = t;
      g.rosout(30, `${s.ns}/behavior_server`, `Running backup recovery (${n.recoveries})`);
      twist(-0.1, 0.8);
      if (n.recoveries > 3) { stop(); ctl.abort({ error_code: 105 }); n.goal = null; n.ctl = null; return; }
    }
    if (this.due(s, 'fb', 5, t)) ctl.feedback({ __type: 'nav2_msgs/action/NavigateToPose_Feedback', current_pose: { __type: 'geometry_msgs/msg/PoseStamped', header: { __type: 'std_msgs/msg/Header', stamp: g.stamp(), frame_id: 'map' }, pose: { __type: 'geometry_msgs/msg/Pose', position: { __type: 'geometry_msgs/msg/Point', x, y, z: 0 }, orientation: quatYaw(yaw) } },
      navigation_time: { __type: 'builtin_interfaces/msg/Duration', sec: Math.floor((t - n.t0) / 1000), nanosec: 0 }, estimated_time_remaining: { __type: 'builtin_interfaces/msg/Duration', sec: Math.round(dist / Math.max(0.05, vmax)), nanosec: 0 }, number_of_recoveries: n.recoveries, distance_remaining: dist });
  }

  // ---------------------------------------------------------------- arm
  private armTraj(r: PlayRobot, s: RState, traj: any, ctl: any) {
    const names: string[] = (traj?.joint_names || []).map((n: any) => String(n).replace(/_joint$/, ''));
    const pts: any[] = traj?.points || [];
    if (!pts.length) { ctl?.abort({ error_code: -1, error_string: 'empty trajectory' }); return; }
    const g = this.graph!;
    const t0 = g.now();
    const steps = pts.map((p) => ({ at: t0 + (num(p.time_from_start?.sec) * 1000 + num(p.time_from_start?.nanosec) / 1e6), pos: (p.positions || []).map(num) }));
    const tick = () => {
      const now = g.now();
      let cur = steps[0];
      for (const st of steps) if (st.at <= now) cur = st;
      const joints: Record<string, number> = {};
      names.forEach((n, i) => { if (cur.pos[i] !== undefined) joints[n] = 90 + (cur.pos[i] * 180) / Math.PI; });
      (r as any).rosJoints = joints;
      s.joints = joints;
      if (now < steps[steps.length - 1].at + 400) { g.later(20, tick); ctl?.feedback({ __type: 'control_msgs/action/FollowJointTrajectory_Feedback', joint_names: names.map((n) => `${n}_joint`), actual: { __type: 'trajectory_msgs/msg/JointTrajectoryPoint', positions: names.map((n) => (((r as any).angles?.[n] ?? 90) - 90) * Math.PI / 180) } }); }
      else ctl?.succeed({ error_code: 0, error_string: '' });
    };
    tick();
  }

  // ---------------------------------------------------------------- RViz-lite overlay
  private drawOverlay() {
    const first = [...this.st.entries()][0];
    const s = first?.[1];
    const r = first && (this.play.robots as PlayRobot[]).find((x) => x.id === first[0]);
    const show = !!s && this.props(r!).rosViz !== false;
    this.scanPts.visible = this.planLine.visible = this.trailLine.visible = show;
    if (!show || !r) { this.goalMark.visible = false; return; }
    const pos = r.position!(), fwd = r.forward!();
    const yaw = yawRos(fwd);
    const P = (x: number, y: number, h = 0.02) => new THREE.Vector3(x, h, -y);
    if (s.scan) {
      const pts: THREE.Vector3[] = [];
      const { x, y } = toRos(pos.x, pos.z);
      s.scan.forEach((d, i) => { if (!Number.isFinite(d)) return; const a = yaw - Math.PI + (i * 2 * Math.PI) / 360; pts.push(P(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.12)); });
      this.scanPts.geometry.dispose(); this.scanPts.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    }
    this.trailLine.geometry.dispose(); this.trailLine.geometry = new THREE.BufferGeometry().setFromPoints(s.trail.map((q) => P(q.x, q.y, 0.006)));
    this.planLine.geometry.dispose(); this.planLine.geometry = new THREE.BufferGeometry().setFromPoints((s.nav?.goal ? s.nav.path : []).map((q) => P(q.x, q.y, 0.01)));
    this.goalMark.visible = !!s.nav?.goal;
    if (s.nav?.goal) { this.goalMark.position.copy(P(s.nav.goal.x, s.nav.goal.y, 0.08)); this.goalMark.rotation.set(0, s.nav.goal.yaw, -Math.PI / 2); }
  }
  /** The occupancy grid (for the ROS panel's map view). */
  map() { return this.grid; }
}
