// Dock tab "ROS 2": the bench's ROS 2 graph like rqt — nodes and their topics (rqt_graph), topic monitor with
// rates and a live message view (and the /map), /rosout log, a terminal with the ros2 CLI, keyboard teleop
// (teleop_twist_keyboard keys) and "Nav2 goal": click a point in the Play area to send navigate_to_pose.
import { useEffect, useRef, useState } from 'react';
import { useApp, type App } from '../app/app.ts';
import { runCli, yaml, type Running } from '../sim/ros/cli.ts';
import { RosGraph, quatYaw } from '../sim/ros/graph.ts';

type AnyApp = App & Record<string, any>;
const bags = new Map<string, any>();
let cliNode: any = null;
const LEVELS: Record<number, string> = { 10: 'DEBUG', 20: 'INFO', 30: 'WARN', 40: 'ERROR', 50: 'FATAL' };

function MapView({ msg }: { msg: any }) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = cv.current;
    if (!c || !msg?.info) return;
    const w = msg.info.width, h = msg.info.height;
    c.width = w; c.height = h;
    const g = c.getContext('2d')!;
    const img = g.createImageData(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const v = msg.data[j * w + i];
      const k = ((h - 1 - j) * w + i) * 4;   // row 0 of the map is the bottom
      const c2 = v < 0 ? 128 : v >= 50 ? 20 : 245;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = c2; img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, [msg]);
  return <canvas ref={cv} className="ros-map" />;
}

export function RosPanel({ app: a }: { app: App }) {
  const app = useApp(a) as AnyApp;
  const g: RosGraph = (app.sim as any).ros;
  const [tab, setTab] = useState<'graph' | 'topics' | 'log' | 'term'>('graph');
  const [sel, setSel] = useState<string | null>(null);
  const [lines, setLines] = useState<string[]>(['Type ros2 commands, e.g.  ros2 topic list -t   ·   help']);
  const [input, setInput] = useState('');
  const [hist, setHist] = useState<string[]>([]);
  const [hi, setHi] = useState(-1);
  const running = useRef<Running | null>(null);
  const [teleop, setTeleop] = useState(false);
  const [goalMode, setGoalMode] = useState(false);
  const termEnd = useRef<HTMLDivElement>(null);
  useEffect(() => { termEnd.current?.scrollIntoView({ block: 'nearest' }); }, [lines.length]);
  // Refresh the live views a few times a second while the graph changes.
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 400); return () => clearInterval(id); }, []);

  const self = () => {
    if (!cliNode || !g.nodes.has(RosGraph.fq(cliNode.name, ''))) cliNode = g.addNode(`ros2cli_${Math.floor(Math.random() * 9000 + 1000)}`, '', 'app');
    return cliNode;
  };
  const print = (s: string) => setLines((l) => (s === '\f' ? [] : [...l, ...s.split('\n')].slice(-800)));
  const exec = (cmd: string) => {
    print(`$ ${cmd}`);
    if (!app.sim.running && /^ros2\s+(topic|node|service|action|param|bag|run)/.test(cmd)) print('(the simulation is not running: press Run; ROS 2 nodes live while the boards run)');
    running.current?.stop();
    running.current = runCli(g, cmd, { out: print, teleop: (on) => setTeleop(on), bags }, self);
  };
  // Keyboard teleop: teleop_twist_keyboard's keys, 10 Hz while on.
  const keys = useRef(new Set<string>());
  const speed = useRef({ lin: 0.2, ang: 1.0 });
  useEffect(() => {
    if (!teleop) return;
    const typing = (t: any) => !!t?.closest?.('input, textarea, select');
    const down = (e: KeyboardEvent) => {
      if (typing(e.target) || e.ctrlKey || e.metaKey) return;
      const k = e.key.toLowerCase();
      if ('uiojklm,.qz'.includes(k)) { e.preventDefault(); e.stopImmediatePropagation(); }
      if (k === 'q') { speed.current.lin *= 1.1; speed.current.ang *= 1.1; }
      else if (k === 'z') { speed.current.lin /= 1.1; speed.current.ang /= 1.1; }
      else keys.current.add(k);
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    addEventListener('keydown', down, true); addEventListener('keyup', up, true);
    const node = g.addNode('teleop_twist_keyboard', '', 'app');
    const MOVE: Record<string, [number, number]> = { i: [1, 0], o: [1, -1], j: [0, 1], l: [0, -1], u: [1, 1], ',': [-1, 0], '.': [-1, 1], m: [-1, -1], k: [0, 0] };
    const id = setInterval(() => {
      if (!app.sim.running) return;
      const k = [...keys.current].find((x) => MOVE[x]);
      const [x, z] = k ? MOVE[k] : [0, 0];
      g.pub(node, '/cmd_vel', 'geometry_msgs/msg/Twist', g.msg('geometry_msgs/msg/Twist', { linear: g.msg('geometry_msgs/msg/Vector3', { x: x * speed.current.lin }), angular: g.msg('geometry_msgs/msg/Vector3', { z: z * speed.current.ang }) }));
    }, 100);
    return () => { removeEventListener('keydown', down, true); removeEventListener('keyup', up, true); clearInterval(id); g.removeNode(node); keys.current.clear(); };
  }, [teleop, g]);
  // Nav2 goal: one click on the Play area floor.
  useEffect(() => {
    if (!goalMode) return;
    const area = app.playArea?.();
    const cv: HTMLCanvasElement | undefined = area?.renderer?.domElement;
    if (!area || !cv) { app.toast('Open the Play area first.', 'warn'); setGoalMode(false); return; }
    app.reveal('play');
    const click = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      const ndc = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 };
      const p = area.groundAt?.(ndc.x, ndc.y);
      e.stopPropagation();
      setGoalMode(false);
      if (!p) return;
      const action = [...g.acts.keys()].find((n) => n.endsWith('navigate_to_pose'));
      if (!action) { app.toast('No navigate_to_pose server: turn on ROS 2 navigation in the robot\'s Properties and press Run.', 'warn'); return; }
      const goal = { pose: g.msg('geometry_msgs/msg/PoseStamped', { header: g.msg('std_msgs/msg/Header', { frame_id: 'map', stamp: g.stamp() }), pose: g.msg('geometry_msgs/msg/Pose', { position: g.msg('geometry_msgs/msg/Point', { x: p.x, y: -p.z }), orientation: quatYaw(0) }) }), behavior_tree: '' };
      print(`Nav2 goal → (${p.x.toFixed(2)}, ${(-p.z).toFixed(2)}) on ${action}`);
      g.sendGoal(action, goal, { onDone: (st) => print(`navigate_to_pose finished: ${['UNKNOWN', 'ACCEPTED', 'EXECUTING', 'CANCELING', 'SUCCEEDED', 'CANCELED', 'ABORTED'][st]}`) }, (h) => { if (!h) print('goal rejected'); });
    };
    cv.addEventListener('pointerdown', click, { capture: true, once: true });
    return () => cv.removeEventListener('pointerdown', click, { capture: true } as any);
  }, [goalMode]);

  const topics = g.topicNames();
  const nodes = [...g.nodes.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1));
  const last = sel ? g.last.get(sel) : null;
  return (
    <div className="ros">
      <div className="ros-bar">
        <div className="dbg-tabs">{([['graph', 'Graph'], ['topics', 'Topics'], ['log', 'Log'], ['term', 'Terminal']] as const).map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} data-ros-tab={k} onClick={() => setTab(k)}>{l}</button>)}</div>
        <span className="ros-stat">{app.sim.running ? `${g.nodes.size} nodes · ${topics.length} topics` : 'Not running'}</span>
        <span className="sp" />
        <button className={`dbg-mini${teleop ? ' on' : ''}`} onClick={() => setTeleop(!teleop)} title="teleop_twist_keyboard: i forward, , back, j / l turn, k stop, u o m . arcs, q / z speed">⌨ Teleop {teleop ? 'on' : 'off'}</button>
        <button className={`dbg-mini${goalMode ? ' on' : ''}`} onClick={() => setGoalMode(!goalMode)} title="Click a point in the Play area to send a navigate_to_pose goal (needs ROS 2 navigation on the robot)">⚑ Nav2 goal</button>
      </div>
      {tab === 'graph' && (
        <div className="ros-graph">
          {!nodes.length && <div className="dbg-empty">No nodes. Turn on "ROS 2 interface" on a robot (Properties) and/or write an rclpy node on a Raspberry Pi, then press Run.</div>}
          {nodes.map(([fq, n]) => {
            const pubs = g.pubs.filter((p) => p.node === n), subs = g.subs.filter((s) => s.node === n);
            const srvs = [...g.srvs.values()].filter((s) => s.node === n), acts = [...g.acts.values()].filter((s) => s.node === n);
            return (
              <div key={fq} className="ros-node" data-node={fq}>
                <b>{fq}</b><span className="ros-owner">{n.owner === 'play' ? 'robot / Nav2-lite' : n.owner === 'app' ? 'tool' : 'program'}</span>
                <div className="ros-io">
                  {subs.map((s, i) => <span key={`s${i}`} className="ros-t sub" onClick={() => { setSel(s.topic); setTab('topics'); }} title={s.type}>→ {s.topic}</span>)}
                  {pubs.map((p, i) => <span key={`p${i}`} className="ros-t pub" onClick={() => { setSel(p.topic); setTab('topics'); }} title={p.type}>{p.topic} →</span>)}
                  {srvs.map((s) => <span key={s.name} className="ros-t srv" title={s.type}>⇄ {s.name}</span>)}
                  {acts.map((s) => <span key={s.name} className="ros-t act" title={s.type}>⚑ {s.name}</span>)}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {tab === 'topics' && (
        <div className="ros-topics">
          <div className="ros-tlist">
            {topics.map(([n, t]) => (
              <div key={n} className={`ros-trow${sel === n ? ' on' : ''}`} data-topic={n} onClick={() => setSel(n)}>
                <span className="ros-tn">{n}</span><span className="ros-tt">{t.replace('/msg/', '/')}</span><span className="ros-hz">{g.hz(n) ? `${g.hz(n).toFixed(1)} Hz` : ''}</span>
              </div>
            ))}
          </div>
          <div className="ros-echo">
            {!sel && <div className="dbg-empty">Pick a topic to see its latest message.</div>}
            {sel && !last && <div className="dbg-empty">{sel}: no message yet.</div>}
            {sel && last && (last.type === 'nav_msgs/msg/OccupancyGrid' ? <><MapView msg={last.msg} /><div className="ros-meta">{last.msg.info.width} × {last.msg.info.height} cells · {last.msg.info.resolution} m/cell</div></> : <pre>{yaml(last.msg, '', false)}</pre>)}
          </div>
        </div>
      )}
      {tab === 'log' && (
        <div className="ros-log">
          {g.log.slice(-300).map((l, i) => <div key={i} className={`lv${l.level}`}><span>[{LEVELS[l.level] || l.level}] [{(l.t / 1000).toFixed(3)}] [{l.node.replace(/^\//, '')}]</span> {l.msg}</div>)}
          {!g.log.length && <div className="dbg-empty">/rosout is empty.</div>}
        </div>
      )}
      {tab === 'term' && (
        <div className="ros-term" onClick={(e) => (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}>
          <div className="ros-out">{lines.map((l, i) => <div key={i}>{l || ' '}</div>)}<div ref={termEnd} /></div>
          <form onSubmit={(e) => { e.preventDefault(); const c = input.trim(); if (!c) return; setHist((h) => [...h, c].slice(-100)); setHi(-1); setInput(''); exec(c); }}>
            <span>$</span>
            <input value={input} spellCheck={false} aria-label="ros2 command" placeholder="ros2 topic echo /odom --once"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.ctrlKey && e.key.toLowerCase() === 'c') { e.preventDefault(); if (running.current) { running.current.stop(); running.current = null; print('^C'); } }
                else if (e.key === 'ArrowUp') { e.preventDefault(); const n = hi < 0 ? hist.length - 1 : Math.max(0, hi - 1); if (hist[n]) { setHi(n); setInput(hist[n]); } }
                else if (e.key === 'ArrowDown') { e.preventDefault(); const n = hi < 0 ? -1 : hi + 1; if (n >= 0 && n < hist.length) { setHi(n); setInput(hist[n]); } else { setHi(-1); setInput(''); } }
              }} />
          </form>
        </div>
      )}
    </div>
  );
}
