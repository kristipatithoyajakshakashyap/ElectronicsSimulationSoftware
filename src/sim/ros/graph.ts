// The bench's ROS 2 graph (one DDS domain for every board and the app): nodes, topics with QoS, services,
// actions, parameters, TF and /rosout. Simulated inside the app, following ROS 2 semantics: publish/subscribe with
// keep-last queues, reliable vs best-effort compatibility, transient-local latching, services with futures,
// actions with goal / feedback / result / cancel. Clients: rclpy (rclpy.js), the robot bridge and built-in nodes
// (bridge.ts, nav.ts), the ros2 CLI and the ROS panel.
import { fullType, makeMsg } from './msgs.ts';

export interface Qos { depth: number; reliable: boolean; transientLocal: boolean }
export const QOS_DEFAULT: Qos = { depth: 10, reliable: true, transientLocal: false };
export const QOS_SENSOR: Qos = { depth: 5, reliable: false, transientLocal: false };
export const QOS_LATCHED: Qos = { depth: 1, reliable: true, transientLocal: true };

export interface RosNodeInfo { name: string; ns: string; owner: string; params: Map<string, any>; logLevel: number }
interface Pub { node: RosNodeInfo; topic: string; type: string; qos: Qos }
interface Sub { node: RosNodeInfo; topic: string; type: string; qos: Qos; queue: any[]; onMsg?: (m: any) => void }
interface Srv { node: RosNodeInfo; name: string; type: string; handle: (req: any, done: (res: any) => void) => void }
export interface Goal { id: string; goal: any; status: number; feedback: any[]; result: any; cancel: boolean; onFeedback?: (f: any) => void; onDone?: (status: number, result: any) => void }
interface ActSrv { node: RosNodeInfo; name: string; type: string; execute: (g: Goal, ctl: GoalCtl) => void }
export interface GoalCtl { feedback: (f: any) => void; succeed: (r: any) => void; abort: (r?: any) => void; canceled: (r?: any) => void; isCancel: () => boolean }
export const STATUS = { UNKNOWN: 0, ACCEPTED: 1, EXECUTING: 2, CANCELING: 3, SUCCEEDED: 4, CANCELED: 5, ABORTED: 6 };

/** Deep copy of a message (Python float objects keep their class: `clone` is given by the caller). */
const copy = (m: any, leaf: (x: any) => any): any => {
  if (Array.isArray(m)) return m.map((x) => copy(x, leaf));
  if (m && typeof m === 'object' && (m.constructor === Object || m.__type)) { const o: any = {}; for (const k of Object.keys(m)) o[k] = copy(m[k], leaf); return o; }
  return leaf(m);
};

export class RosGraph {
  nodes = new Map<string, RosNodeInfo>();
  pubs: Pub[] = [];
  subs: Sub[] = [];
  srvs = new Map<string, Srv>();
  acts = new Map<string, ActSrv>();
  /** Latest message per topic (ros2 topic echo, transient-local), counts and arrival times (topic hz). */
  last = new Map<string, { msg: any; type: string; t: number; count: number; times: number[]; bytes: number }>();
  /** TF: child frame -> { parent, transform, t, static } */
  tf = new Map<string, { parent: string; tr: any; t: number; static: boolean }>();
  log: { t: number; level: number; node: string; msg: string }[] = [];
  /** QoS problems (incompatible reliability), shown like rcl warnings. */
  warnings = new Set<string>();
  version = 0;
  private queue: { at: number; fn: () => void }[] = [];
  /** JS values for leaf copies (rclpy passes one that clones its float objects). */
  leaf: (x: any) => any = (x) => (x && typeof x === 'object' && 'v' in x && Object.keys(x).length === 1 ? { ...x, __proto__: Object.getPrototypeOf(x) } : x);
  now: () => number;
  constructor(now: () => number) { this.now = now; }

  reset() {
    this.nodes.clear(); this.pubs = []; this.subs = []; this.srvs.clear(); this.acts.clear(); this.last.clear(); this.tf.clear();
    this.log = []; this.warnings.clear(); this.queue = []; this.version++;
  }
  later(ms: number, fn: () => void) { this.queue.push({ at: this.now() + ms, fn }); }
  pump() {
    const t = this.now();
    for (let n = 0; n < 5000 && this.queue.length; n++) {
      let i = -1, best = Infinity;
      for (let k = 0; k < this.queue.length; k++) if (this.queue[k].at <= t && this.queue[k].at < best) { best = this.queue[k].at; i = k; }
      if (i < 0) break;
      this.queue.splice(i, 1)[0].fn();
    }
  }
  stamp() { const t = this.now(); return { __type: 'builtin_interfaces/msg/Time', sec: Math.floor(t / 1000), nanosec: Math.round((t % 1000) * 1e6) }; }

  // ---------------------------------------------------------------- nodes
  static fq(name: string, ns = '') { const n = name.startsWith('/') ? name : `${(ns || '').replace(/\/$/, '')}/${name}`; return n.startsWith('/') ? n : `/${n}`; }
  /** Topic / service names relative to a node: "cmd_vel" in namespace "/robot1" is "/robot1/cmd_vel"; "~/x" is private. */
  resolve(name: string, node: RosNodeInfo) {
    if (name.startsWith('/')) return name;
    if (name.startsWith('~/')) return `${RosGraph.fq(node.name, node.ns)}/${name.slice(2)}`;
    return `${(node.ns || '').replace(/\/$/, '')}/${name}`.replace(/^([^/])/, '/$1');
  }
  addNode(name: string, ns: string, owner: string): RosNodeInfo {
    const fq = RosGraph.fq(name, ns);
    if (this.nodes.has(fq)) this.rosout(30, fq, `Publisher already registered for provided node name. If this is due to multiple nodes with the same name then all logs for that logger name will go out over the existing publisher. As soon as any node with that name is destructed it will unregister the publisher, preventing any further logs for that name from being published on the rosout topic.`);
    const n: RosNodeInfo = { name, ns: ns || '', owner, params: new Map(), logLevel: 20 };
    this.nodes.set(fq, n);
    this.version++;
    return n;
  }
  removeNode(n: RosNodeInfo) {
    const fq = RosGraph.fq(n.name, n.ns);
    if (this.nodes.get(fq) === n) this.nodes.delete(fq);
    this.pubs = this.pubs.filter((p) => p.node !== n);
    this.subs = this.subs.filter((s) => s.node !== n);
    for (const [k, s] of this.srvs) if (s.node === n) this.srvs.delete(k);
    for (const [k, s] of this.acts) if (s.node === n) this.acts.delete(k);
    this.version++;
  }
  /** Everything a board owned goes away when its program stops. */
  removeOwner(owner: string) { for (const n of [...this.nodes.values()]) if (n.owner === owner) this.removeNode(n); }
  rosout(level: number, node: string, msg: string) {
    this.log.push({ t: this.now(), level, node, msg });
    if (this.log.length > 1000) this.log.splice(0, 200);
    this.version++;
  }

  // ---------------------------------------------------------------- topics
  advertise(node: RosNodeInfo, topic: string, type: string, qos: Qos = QOS_DEFAULT) {
    const name = this.resolve(topic, node);
    const t = fullType(type);
    const other = this.pubs.find((p) => p.topic === name && p.type !== t) || this.subs.find((s) => s.topic === name && s.type !== t);
    if (other) this.rosout(40, RosGraph.fq(node.name, node.ns), `Topic ${name} is used with two types: ${other.type} and ${t}`);
    const p: Pub = { node, topic: name, type: t, qos };
    this.pubs.push(p);
    this.version++;
    return p;
  }
  subscribe(node: RosNodeInfo, topic: string, type: string, qos: Qos = QOS_DEFAULT, onMsg?: (m: any) => void) {
    const s: Sub = { node, topic: this.resolve(topic, node), type: fullType(type), qos, queue: [], onMsg };
    this.subs.push(s);
    // Transient local: the latest message of a latched publisher is delivered to a late joiner.
    const l = this.last.get(s.topic);
    if (l && this.pubs.some((p) => p.topic === s.topic && p.qos.transientLocal) && s.qos.transientLocal) this.later(0.5, () => this.deliver(s, l.msg));
    this.version++;
    return s;
  }
  unsubscribe(s: Sub) { this.subs = this.subs.filter((x) => x !== s); this.version++; }
  unadvertise(p: Pub) { this.pubs = this.pubs.filter((x) => x !== p); this.version++; }
  private deliver(s: Sub, msg: any) {
    if (!this.subs.includes(s)) return;
    if (s.onMsg) { s.onMsg(msg); return; }
    s.queue.push(msg);
    while (s.queue.length > Math.max(1, s.qos.depth)) s.queue.shift();
  }
  publish(p: Pub, msg: any) {
    const m = copy(msg, this.leaf);
    if (m && typeof m === 'object' && !m.__type) m.__type = p.type;
    const l = this.last.get(p.topic) || { msg: null, type: p.type, t: 0, count: 0, times: [], bytes: 0 };
    l.msg = m; l.type = p.type; l.t = this.now(); l.count++; l.times.push(l.t);
    if (l.times.length > 50) l.times.shift();
    this.last.set(p.topic, l);
    for (const s of this.subs) {
      if (s.topic !== p.topic) continue;
      // A reliable subscription does not get messages from a best-effort publisher (incompatible QoS).
      if (s.qos.reliable && !p.qos.reliable) {
        const w = `New publisher discovered on topic '${p.topic}', offering incompatible QoS. No messages will be received from it. Last incompatible policy: RELIABILITY`;
        if (!this.warnings.has(w)) { this.warnings.add(w); this.rosout(30, RosGraph.fq(s.node.name, s.node.ns), w); }
        continue;
      }
      this.later(0.3 + Math.random() * 0.4, () => this.deliver(s, m));
    }
    if (p.topic === '/tf' || p.topic === '/tf_static') for (const tr of m.transforms || []) this.setTf(tr, p.topic === '/tf_static');
    this.version++;
  }
  /** Built-in nodes publish with a one-shot helper. */
  pub(node: RosNodeInfo, topic: string, type: string, msg: any, qos: Qos = QOS_DEFAULT) {
    let p = this.pubs.find((x) => x.node === node && x.topic === this.resolve(topic, node));
    if (!p) p = this.advertise(node, topic, type, qos);
    this.publish(p, msg);
  }
  topicNames() {
    const names = new Map<string, string>();
    for (const p of this.pubs) names.set(p.topic, p.type);
    for (const s of this.subs) if (!names.has(s.topic)) names.set(s.topic, s.type);
    return [...names.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }
  hz(topic: string) { const l = this.last.get(topic); if (!l || l.times.length < 2 || this.now() - l.t > 3000) return 0; const ts = l.times; return ((ts.length - 1) * 1000) / (ts[ts.length - 1] - ts[0]); }

  // ---------------------------------------------------------------- services
  service(node: RosNodeInfo, name: string, type: string, handle: Srv['handle']) {
    const n = this.resolve(name, node);
    this.srvs.set(n, { node, name: n, type: fullType(type), handle });
    this.version++;
    return n;
  }
  /** Call a service: done(response) after the server answers, or done(null) when there is no server. */
  call(name: string, req: any, done: (res: any) => void) {
    const s = this.srvs.get(name);
    if (!s) { this.later(1, () => done(null)); return false; }
    this.later(0.5, () => s.handle(copy(req, this.leaf), (res) => this.later(0.5, () => done(res))));
    return true;
  }

  // ---------------------------------------------------------------- actions
  actionServer(node: RosNodeInfo, name: string, type: string, execute: ActSrv['execute']) {
    const n = this.resolve(name, node);
    this.acts.set(n, { node, name: n, type: fullType(type), execute });
    this.version++;
    return n;
  }
  private goalN = 0;
  /** Send a goal; accepted(goal | null) tells whether a server took it. */
  sendGoal(name: string, goal: any, h: { onFeedback?: (f: any) => void; onDone?: (status: number, result: any) => void }, accepted: (g: Goal | null) => void) {
    const a = this.acts.get(name);
    if (!a) { this.later(1, () => accepted(null)); return; }
    const g: Goal = { id: `goal-${++this.goalN}`, goal: copy(goal, this.leaf), status: STATUS.ACCEPTED, feedback: [], result: null, cancel: false, ...h };
    const finish = (status: number, result: any) => {
      if (g.status >= STATUS.SUCCEEDED) return;
      g.status = status; g.result = result ?? {};
      this.later(0.5, () => g.onDone?.(status, g.result));
      this.version++;
    };
    this.later(0.5, () => {
      accepted(g);
      g.status = STATUS.EXECUTING;
      a.execute(g, {
        feedback: (f) => { g.feedback.push(f); if (g.feedback.length > 20) g.feedback.shift(); this.later(0.3, () => g.onFeedback?.(f)); },
        succeed: (r) => finish(STATUS.SUCCEEDED, r),
        abort: (r) => finish(STATUS.ABORTED, r),
        canceled: (r) => finish(STATUS.CANCELED, r),
        isCancel: () => g.cancel,
      });
    });
  }

  // ---------------------------------------------------------------- TF
  setTf(tr: any, isStatic: boolean) {
    const child = String(tr.child_frame_id || '').replace(/^\//, '');
    const parent = String(tr.header?.frame_id || '').replace(/^\//, '');
    if (!child || !parent) return;
    this.tf.set(child, { parent, tr: tr.transform, t: this.now(), static: isStatic });
  }
  /** Transform from `source` frame into `target` frame: { x, y, z, yaw, q } or null (frames not connected). */
  lookup(target: string, source: string): { x: number; y: number; z: number; q: [number, number, number, number] } | null {
    const chain = (f: string) => { const out: string[] = [f]; for (let i = 0; i < 50; i++) { const e = this.tf.get(out[out.length - 1]); if (!e) break; out.push(e.parent); } return out; };
    const a = chain(source), b = chain(target);
    const common = a.find((f) => b.includes(f));
    if (!common) return null;
    // Compose source -> common, then invert target -> common.
    const up = (frames: string[], to: string) => { let T = ident(); for (const f of frames) { if (f === to) break; const e = this.tf.get(f)!; T = mul(trOf(e.tr), T); } return T; };
    const S = up(a, common), Tg = up(b, common);
    const R = mul(inv(Tg), S);
    return { x: R.p[0], y: R.p[1], z: R.p[2], q: R.q };
  }
  frames() { return [...this.tf.entries()].map(([child, e]) => ({ child, parent: e.parent, static: e.static, age: this.now() - e.t })); }

  /** A message of a type with fields from `init`, plain JS numbers (built-in nodes). */
  msg(type: string, init?: Record<string, any>) { return makeMsg(type, init); }
}

// ---------------------------------------------------------------- tiny rigid-transform math (quaternion x,y,z,w)
type Tr = { p: [number, number, number]; q: [number, number, number, number] };
const num = (x: any) => (x && typeof x === 'object' && 'v' in x ? x.v : Number(x) || 0);
const trOf = (t: any): Tr => ({ p: [num(t?.translation?.x), num(t?.translation?.y), num(t?.translation?.z)], q: [num(t?.rotation?.x), num(t?.rotation?.y), num(t?.rotation?.z), t?.rotation ? num(t.rotation.w) : 1] });
const ident = (): Tr => ({ p: [0, 0, 0], q: [0, 0, 0, 1] });
const qmul = (a: number[], b: number[]): [number, number, number, number] => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const rot = (q: number[], v: number[]): [number, number, number] => { const r = qmul(qmul(q, [v[0], v[1], v[2], 0]), [-q[0], -q[1], -q[2], q[3]]); return [r[0], r[1], r[2]]; };
const mul = (A: Tr, B: Tr): Tr => { const p = rot(A.q, B.p); return { p: [A.p[0] + p[0], A.p[1] + p[1], A.p[2] + p[2]], q: qmul(A.q, B.q) }; };
const inv = (A: Tr): Tr => { const qi: [number, number, number, number] = [-A.q[0], -A.q[1], -A.q[2], A.q[3]]; const p = rot(qi, A.p); return { p: [-p[0], -p[1], -p[2]], q: qi }; };
export const yawOf = (q: { x: any; y: any; z: any; w: any }) => { const x = num(q.x), y = num(q.y), z = num(q.z), w = num(q.w); return Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)); };
export const quatYaw = (yaw: number) => ({ __type: 'geometry_msgs/msg/Quaternion', x: 0, y: 0, z: Math.sin(yaw / 2), w: Math.cos(yaw / 2) });
