// The `ros2` command line for the ROS panel's terminal: the real command names and output formats on the
// bench's graph. node / topic / service / action / param / interface / bag / run, with YAML-style arguments
// ("{linear: {x: 0.2}, angular: {z: 0.5}}"). Long-running commands (echo, hz, pub -r) stop with Ctrl+C.
import { ALL_INTERFACES, MSGS, SRVS, ACTIONS, fullType, interfaceText, makeMsg, defaultOf } from './msgs.ts';
import { QOS_DEFAULT, RosGraph, type RosNodeInfo } from './graph.ts';

export interface CliHost { out: (s: string) => void; teleop?: (on: boolean) => void; bags: Map<string, { t0: number; dur: number; topics: Map<string, string>; msgs: { t: number; topic: string; msg: any }[] }> }
export interface Running { stop: () => void }

const num = (x: any) => (x && typeof x === 'object' && 'v' in x ? x.v : x);

/** "{a: 1, b: {c: 'x'}, d: [1, 2]}" (YAML flow style, as ros2 takes it) -> object. */
export function parseYamlFlow(src: string): any {
  const s = src.trim();
  if (!s) return {};
  let i = 0;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const value = (): any => {
    ws();
    if (s[i] === '{') {
      i++; const o: any = {};
      for (;;) { ws(); if (s[i] === '}') { i++; return o; } const k = scalar(true); ws(); if (s[i] !== ':') throw new Error(`expected ':' after ${k}`); i++; o[k] = value(); ws(); if (s[i] === ',') i++; else if (s[i] === '}') { i++; return o; } else if (i >= s.length) throw new Error('missing }'); }
    }
    if (s[i] === '[') { i++; const a: any[] = []; for (;;) { ws(); if (s[i] === ']') { i++; return a; } a.push(value()); ws(); if (s[i] === ',') i++; else if (s[i] === ']') { i++; return a; } else if (i >= s.length) throw new Error('missing ]'); } }
    return scalar(false);
  };
  const scalar = (key: boolean): any => {
    ws();
    if (s[i] === '"' || s[i] === "'") { const q = s[i++]; let out = ''; while (i < s.length && s[i] !== q) out += s[i++]; i++; return out; }
    let out = '';
    while (i < s.length && !(key ? /[:,}\]]/ : /[,}\]]/).test(s[i])) out += s[i++];
    out = out.trim();
    if (key) return out;
    if (/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(out)) return Number(out);
    if (/^(true|false)$/i.test(out)) return /^true$/i.test(out);
    if (out === 'null' || out === '~') return null;
    return out;
  };
  // "data: hello" without braces (a single field) is allowed too.
  if (!s.startsWith('{') && /^\w+\s*:/.test(s)) return parseYamlFlow(`{${s}}`);
  return value();
}
const merge = (dst: any, src: any) => { for (const [k, v] of Object.entries(src)) { if (v && typeof v === 'object' && !Array.isArray(v) && dst[k] && typeof dst[k] === 'object') merge(dst[k], v); else dst[k] = v; } return dst; };
const fieldsMsg = (fields: [string, string, unknown?][], init: any) => { const o: any = {}; for (const [n, t, d] of fields) o[n] = defaultOf(t, (x) => makeMsg(x), (v) => v, d); return merge(o, init || {}); };

/** A message as ros2 prints it (YAML block style). */
export function yaml(m: any, indent = '', arrays = true): string {
  if (m === null || m === undefined) return `${indent}null\n`;
  const lines: string[] = [];
  const val = (v: any) => { v = num(v); return typeof v === 'string' ? `'${v}'` : typeof v === 'number' ? (Number.isFinite(v) ? (Number.isInteger(v) && !String(v).includes('.') ? String(v) : String(+v.toPrecision(7))) : v > 0 ? '.inf' : v < 0 ? '-.inf' : '.nan') : typeof v === 'boolean' ? String(v) : String(v); };
  for (const [k, v0] of Object.entries(m)) {
    if (k.startsWith('__')) continue;
    const v = v0 as any;
    if (Array.isArray(v)) {
      if (!v.length) { lines.push(`${indent}${k}: []`); continue; }
      if (!arrays) { lines.push(`${indent}${k}: '<sequence, length: ${v.length}>'`); continue; }
      lines.push(`${indent}${k}:`);
      for (const x of v.slice(0, 64)) { if (x && typeof x === 'object' && !('v' in x)) { const sub = yaml(x, `${indent}  `, arrays).replace(/^\s+/, ''); lines.push(`${indent}- ${sub.trimEnd().split('\n').join(`\n${indent}  `)}`); } else lines.push(`${indent}- ${val(x)}`); }
      if (v.length > 64) lines.push(`${indent}- '...' # ${v.length - 64} more`);
    } else if (v && typeof v === 'object' && !('v' in v && Object.keys(v).length === 1)) { lines.push(`${indent}${k}:`); lines.push(yaml(v, `${indent}  `, arrays).trimEnd()); }
    else lines.push(`${indent}${k}: ${val(v)}`);
  }
  return `${lines.join('\n')}\n`;
}

export function runCli(g: RosGraph, line: string, host: CliHost, self: () => RosNodeInfo): Running | null {
  const out = host.out;
  // Split respecting quotes.
  const args: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let mm: RegExpExecArray | null;
  while ((mm = re.exec(line))) args.push(mm[1] ?? mm[2] ?? mm[3]);
  if (!args.length) return null;
  if (args[0] !== 'ros2') {
    if (args[0] === 'help' || args[0] === '?') { out(HELP); return null; }
    if (args[0] === 'clear') { out('\f'); return null; }
    out(`${args[0]}: command not found (this terminal runs ros2 commands; try "ros2 topic list")`);
    return null;
  }
  const [, verb, sub, ...rest] = args;
  const flag = (f: string) => rest.includes(f);
  const pos = rest.filter((a, i) => !a.startsWith('-') && !(i > 0 && ['-r', '--rate', '-t', '--times', '-o', '--output'].includes(rest[i - 1])));
  const opt = (f: string[], d?: string) => { const i = rest.findIndex((a) => f.includes(a)); return i >= 0 ? rest[i + 1] : d; };
  const nodeName = (n: RosNodeInfo) => RosGraph.fq(n.name, n.ns);
  try {
    switch (verb) {
      case undefined: case '--help': case '-h': out(HELP); return null;
      case 'node': {
        if (sub === 'list') { out([...g.nodes.keys()].sort().join('\n') || ''); return null; }
        if (sub === 'info') {
          const n = g.nodes.get(pos[0]);
          if (!n) { out(`Unable to find node '${pos[0]}'`); return null; }
          const fmt = (list: { topic: string; type: string }[]) => list.map((x) => `    ${x.topic}: ${x.type}`).join('\n');
          out(`${pos[0]}\n  Subscribers:\n${fmt(g.subs.filter((s) => s.node === n))}\n  Publishers:\n${fmt(g.pubs.filter((p) => p.node === n))}\n  Service Servers:\n${[...g.srvs.values()].filter((s) => s.node === n).map((s) => `    ${s.name}: ${s.type}`).join('\n')}\n  Action Servers:\n${[...g.acts.values()].filter((s) => s.node === n).map((s) => `    ${s.name}: ${s.type}`).join('\n')}`);
          return null;
        }
        break;
      }
      case 'topic': {
        if (sub === 'list') { out(g.topicNames().map(([n, t]) => (flag('-t') || flag('--show-types') ? `${n} [${t}]` : n)).join('\n')); return null; }
        const topic = pos[0];
        const type = g.topicNames().find(([n]) => n === topic)?.[1];
        if (sub === 'type') { out(type || `Unknown topic '${topic}'`); return null; }
        if (sub === 'info') { out(`Type: ${type || 'unknown'}\nPublisher count: ${g.pubs.filter((p) => p.topic === topic).length}\nSubscription count: ${g.subs.filter((s) => s.topic === topic).length}`); return null; }
        if (sub === 'echo') {
          const once = flag('--once');
          const arrays = !flag('--no-arr');
          const field = pos[1];
          const node = self();
          const sb = g.subscribe(node, topic, type || pos[1] || 'std_msgs/msg/String', { ...QOS_DEFAULT, reliable: false }, (msg) => {
            let m = msg;
            if (field) for (const k of field.split('.')) m = m?.[k];
            out(`${m && typeof m === 'object' ? yaml(m, '', arrays) : `${num(m)}\n`}---`);
            if (once) g.unsubscribe(sb);
          });
          if (!type) out(`WARNING: topic [${topic}] does not appear to be published yet\nCould not determine the type for the passed topic`);
          return once ? null : { stop: () => g.unsubscribe(sb) };
        }
        if (sub === 'hz') {
          const id = setInterval(() => { const hz = g.hz(topic); out(hz ? `average rate: ${hz.toFixed(3)}\n\tmin: ${(1 / hz * 0.95).toFixed(3)}s max: ${(1 / hz * 1.05).toFixed(3)}s std dev: 0.00100s window: ${Math.min(50, g.last.get(topic)?.count || 0)}` : 'no new messages'); }, 1000);
          return { stop: () => clearInterval(id) };
        }
        if (sub === 'bw') { const id = setInterval(() => { const l = g.last.get(topic); const hz = g.hz(topic); const size = l ? JSON.stringify(l.msg).length : 0; out(l ? `${((size * hz) / 1000).toFixed(2)} KB/s from ${Math.min(50, l.count)} messages\n\tMessage size mean: ${(size / 1000).toFixed(2)} KB` : 'no messages'); }, 1000); return { stop: () => clearInterval(id) }; }
        if (sub === 'pub') {
          const t = fullType(pos[1] || '');
          if (!MSGS[t]) { out(`The passed message type '${pos[1]}' is invalid`); return null; }
          const msg = merge(makeMsg(t), parseYamlFlow(pos[2] || '{}'));
          const node = self();
          const p = g.advertise(node, topic, t);
          const once = flag('--once') || flag('-1');
          const times = Number(opt(['-t', '--times'], '0'));
          const rate = Number(opt(['-r', '--rate'], '1'));
          let n = 0;
          const send = () => { g.publish(p, msg); n++; out(`publishing #${n}: ${t.replace('/msg/', '.msg.').replace(/\//g, '.')}(${Object.entries(msg).filter(([k]) => !k.startsWith('__')).map(([k, v]) => `${k}=${JSON.stringify(v, (kk, vv) => (kk === '__type' ? undefined : vv))}`).join(', ')})\n`); };
          out(`publisher: beginning loop`);
          send();
          if (once || times === 1) { g.unadvertise(p); return null; }
          const id = setInterval(() => { send(); if (times && n >= times) { clearInterval(id); g.unadvertise(p); } }, 1000 / Math.max(0.1, rate));
          return { stop: () => { clearInterval(id); g.unadvertise(p); } };
        }
        break;
      }
      case 'service': {
        if (sub === 'list') { out([...g.srvs.values()].map((s) => (flag('-t') ? `${s.name} [${s.type}]` : s.name)).sort().join('\n')); return null; }
        if (sub === 'type') { out(g.srvs.get(pos[0])?.type || 'unknown service'); return null; }
        if (sub === 'call') {
          const t = fullType(pos[1] || '');
          const d = SRVS[t];
          if (!d) { out(`The passed service type '${pos[1]}' is invalid`); return null; }
          const req = fieldsMsg(d.req, parseYamlFlow(pos[2] || '{}'));
          out(`waiting for service to become available...\nrequester: making request: ${t.replace(/\//g, '.')}_Request(${Object.entries(req).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')})\n`);
          if (!g.call(pos[0], req, (res) => out(res ? `response:\n${t.replace(/\//g, '.')}_Response(${Object.entries(res).filter(([k]) => !k.startsWith('__')).map(([k, v]) => `${k}=${JSON.stringify(num(v))}`).join(', ')})\n` : 'service not available'))) out(`service '${pos[0]}' is not available (yet?)`);
          return null;
        }
        break;
      }
      case 'action': {
        if (sub === 'list') { out([...g.acts.values()].map((a) => (flag('-t') ? `${a.name} [${a.type}]` : a.name)).sort().join('\n')); return null; }
        if (sub === 'info') { const a = g.acts.get(pos[0]); out(a ? `Action: ${a.name}\nAction clients: 0\nAction servers: 1\n    ${nodeName(a.node)}` : 'no such action'); return null; }
        if (sub === 'send_goal') {
          const t = fullType(pos[1] || '');
          const d = ACTIONS[t];
          if (!d) { out(`The passed action type '${pos[1]}' is invalid`); return null; }
          const goal = fieldsMsg(d.goal, parseYamlFlow(pos[2] || '{}'));
          const fb = flag('--feedback') || flag('-f');
          out(`Waiting for an action server to become available...\nSending goal:\n${yaml(goal, '     ')}`);
          g.sendGoal(pos[0], goal, {
            onFeedback: fb ? (f) => out(`Feedback:\n${yaml(f, '    ', false)}`) : undefined,
            onDone: (status, result) => out(`Result:\n${yaml(result, '    ', false)}\nGoal finished with status: ${['UNKNOWN', 'ACCEPTED', 'EXECUTING', 'CANCELING', 'SUCCEEDED', 'CANCELED', 'ABORTED'][status]}`),
          }, (h) => out(h ? `Goal accepted with ID: ${h.id}\n` : `Action server '${pos[0]}' is not available`));
          return null;
        }
        break;
      }
      case 'param': {
        if (sub === 'list') { for (const n of g.nodes.values()) { if (pos[0] && nodeName(n) !== pos[0]) continue; if (!n.params.size && !pos[0]) continue; out(`${nodeName(n)}:\n${[...n.params.keys()].map((k) => `  ${k}`).join('\n')}`); } return null; }
        const n = g.nodes.get(pos[0]);
        if (!n) { out(`Node not found: ${pos[0]}`); return null; }
        if (sub === 'get') { out(n.params.has(pos[1]) ? `${typeof num(n.params.get(pos[1])) === 'number' ? (Number.isInteger(num(n.params.get(pos[1]))) && !(n.params.get(pos[1]) && typeof n.params.get(pos[1]) === 'object') ? 'Integer' : 'Double') : typeof n.params.get(pos[1]) === 'boolean' ? 'Boolean' : 'String'} value is: ${num(n.params.get(pos[1]))}` : 'Parameter not set'); return null; }
        if (sub === 'set') { const v = parseYamlFlow(`{v: ${pos[2]}}`).v; const old = n.params.get(pos[1]); n.params.set(pos[1], old && typeof old === 'object' && 'v' in old ? Object.assign(Object.create(Object.getPrototypeOf(old)), { v: Number(v) }) : v); g.version++; out('Set parameter successful'); return null; }
        break;
      }
      case 'interface': {
        if (sub === 'list') { out(ALL_INTERFACES().join('\n')); return null; }
        if (sub === 'show') { out(interfaceText(pos[0])); return null; }
        break;
      }
      case 'run': {
        if (sub === 'teleop_twist_keyboard') { host.teleop?.(true); out(TELEOP); return { stop: () => host.teleop?.(false) }; }
        out(`Package '${sub}' not found. Programs run on a board: write a node in Python (rclpy) on a Raspberry Pi and press Run.`);
        return null;
      }
      case 'bag': {
        const name = opt(['-o', '--output']) || pos[0] || `rosbag2_${new Date().toISOString().replace(/[-:T]/g, '_').slice(0, 19)}`;
        if (sub === 'record') {
          const topics = flag('-a') || flag('--all') ? g.topicNames().map(([n]) => n) : pos;
          const bag = { t0: g.now(), dur: 0, topics: new Map<string, string>(), msgs: [] as { t: number; topic: string; msg: any }[] };
          const node = self();
          const subs = topics.map((tp) => { const ty = g.topicNames().find(([n]) => n === tp)?.[1] || 'std_msgs/msg/String'; bag.topics.set(tp, ty); return g.subscribe(node, tp, ty, { ...QOS_DEFAULT, reliable: false }, (m) => { bag.msgs.push({ t: g.now() - bag.t0, topic: tp, msg: m }); if (bag.msgs.length > 50000) bag.msgs.shift(); }); });
          host.bags.set(name, bag);
          out(`[INFO] [rosbag2_recorder]: Press SPACE for pausing/resuming\n[INFO] [rosbag2_storage]: Opened database '${name}/${name}_0.db3' for READ_WRITE.\n${topics.map((tp) => `[INFO] [rosbag2_recorder]: Subscribed to topic '${tp}'`).join('\n')}\n[INFO] [rosbag2_recorder]: Recording...`);
          return { stop: () => { for (const s of subs) g.unsubscribe(s); bag.dur = g.now() - bag.t0; out(`[INFO] [rosbag2_recorder]: Recording stopped: ${bag.msgs.length} messages`); } };
        }
        const bag = host.bags.get(name);
        if (!bag) { out(`[ERROR] [ros2bag]: No storage could be initialized from the inputs: '${name}' (bags recorded: ${[...host.bags.keys()].join(', ') || 'none'})`); return null; }
        if (sub === 'info') { out(`Files:             ${name}_0.db3\nDuration:          ${(bag.dur / 1000).toFixed(3)}s\nMessages:          ${bag.msgs.length}\nTopic information: ${[...bag.topics].map(([tp, ty]) => `Topic: ${tp} | Type: ${ty} | Count: ${bag.msgs.filter((m) => m.topic === tp).length} | Serialization Format: cdr`).join('\n                   ')}`); return null; }
        if (sub === 'play') {
          const node = self();
          const pubs = new Map([...bag.topics].map(([tp, ty]) => [tp, g.advertise(node, tp, ty)]));
          const t0 = g.now();
          let i = 0;
          const id = setInterval(() => { const t = g.now() - t0; while (i < bag.msgs.length && bag.msgs[i].t <= t) { const m = bag.msgs[i++]; g.publish(pubs.get(m.topic)!, m.msg); } if (i >= bag.msgs.length) { clearInterval(id); out('[INFO] [rosbag2_player]: Playback until end'); } }, 5);
          out(`[INFO] [rosbag2_player]: Playing ${bag.msgs.length} messages`);
          return { stop: () => clearInterval(id) };
        }
        break;
      }
      case 'launch': out('ros2 launch: start robots and navigation from the robot\'s Properties (ROS 2 interface, ROS 2 navigation), and your own nodes by pressing Run.'); return null;
      case 'doctor': out(`All ${g.nodes.size} nodes on one simulated DDS domain (ROS_DOMAIN_ID=0). Distribution: humble-compatible API subset (simulated).`); return null;
    }
    out(`usage: ros2 ${verb} … (unknown sub-command "${sub ?? ''}")\n${HELP}`);
  } catch (e: any) {
    out(`error: ${e.message}`);
  }
  return null;
}

const HELP = `ros2 commands (simulated ROS 2, real command names):
  ros2 node list | info /name
  ros2 topic list [-t] | info /t | type /t | echo /t [field] [--once] [--no-arr] | hz /t | bw /t
  ros2 topic pub [--once | -r 10 | -t 5] /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.2}, angular: {z: 0.5}}"
  ros2 service list [-t] | type /s | call /s pkg/srv/Type "{a: 1, b: 2}"
  ros2 action list [-t] | info /a | send_goal [--feedback] /a pkg/action/Type "{...}"
  ros2 param list [/node] | get /node name | set /node name value
  ros2 interface list | show pkg/msg/Type
  ros2 bag record -a | /t1 /t2 [-o name] · ros2 bag info name · ros2 bag play name
  ros2 run teleop_twist_keyboard teleop_twist_keyboard
Ctrl+C stops a running command.`;
const TELEOP = `This node takes keypresses from the keyboard and publishes them as Twist messages on /cmd_vel.
---------------------------
Moving around:
   u    i    o
   j    k    l
   m    ,    .
q/z : increase/decrease max speeds by 10%
anything else : stop
CTRL-C to quit`;
