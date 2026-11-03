// rclpy for Python on the Raspberry Pi (ROS 2 on Ubuntu): the real API on the bench's ROS 2 graph (graph.ts).
// Node (subclass it as usual), publishers / subscriptions with QoS, timers, services and clients with futures,
// actions (client and server), parameters, logging, clocks, executors (spin, spin_once,
// spin_until_future_complete), the message packages (std_msgs, geometry_msgs, sensor_msgs, nav_msgs …), tf2_ros
// and tf_transformations.
import { CodeError } from '../../lang/lexer.js';
import { EXC, PyClass, PyInstance, builtin, str, nv, fl, truthy, PyFloat, repr } from '../../lang/python.js';
import { MSGS, SRVS, ACTIONS, fullType, defaultOf } from './msgs.ts';
import { QOS_DEFAULT, QOS_SENSOR, STATUS, RosGraph } from './graph.ts';

// ROS exceptions.
EXC.TransformException = new PyClass('TransformException', [EXC.Exception]);
EXC.LookupException = new PyClass('LookupException', [EXC.TransformException]);
EXC.ConnectivityException = new PyClass('ConnectivityException', [EXC.TransformException]);
EXC.ExtrapolationException = new PyClass('ExtrapolationException', [EXC.TransformException]);
EXC.ParameterNotDeclaredException = new PyClass('ParameterNotDeclaredException', [EXC.Exception]);
EXC.ExternalShutdownException = new PyClass('ExternalShutdownException', [EXC.Exception]);

const FLOAT = /^float(32|64)$/;
/** A message object for Python: floats as Python floats, nested messages, and ROS-style repr(). */
export function pyMsg(type, init) {
  const t = fullType(type);
  const def = MSGS[t];
  if (!def) throw new CodeError(`unknown message type ${type}`, 1, 1, 'TypeError');
  const o = { __type: t };
  for (const [n, ft, d] of def.fields) o[n] = defaultOf(ft, (x) => pyMsg(x), (v) => fl(v), d);
  if (init) for (const [k, v] of init) { if (!(k in o)) throw new CodeError(`${t.split('/').pop()}.__init__() got an unexpected keyword argument '${k}'`, 1, 1, 'TypeError'); o[k] = v; }
  return decorate(o);
}
/** Received / built messages: floats where the definition says float, repr like rclpy. */
export function decorate(o, type = o?.__type) {
  if (!o || typeof o !== 'object') return o;
  const def = MSGS[type];
  if (def) {
    o.__type = type;
    for (const [n, ft] of def.fields) {
      const arr = /^(.*)\[\d*\]$/.exec(ft);
      const base = arr ? arr[1] : ft;
      const conv = (v) => (FLOAT.test(base) ? (v instanceof PyFloat ? v : fl(Number(v) || 0)) : MSGS[fullType(base)] ? decorate(v, fullType(base)) : typeof v === 'boolean' || base !== 'bool' ? v : !!v);
      if (arr) { if (Array.isArray(o[n])) o[n] = o[n].map(conv); } else if (n in o) o[n] = conv(o[n]);
    }
  }
  if (!Object.prototype.hasOwnProperty.call(o, '__repr__')) {
    Object.defineProperty(o, '__repr__', { enumerable: false, value: () => {
      const d = MSGS[o.__type];
      const name = o.__type.replace('/msg/', '.msg.').replace(/\//g, '.');
      return `${name}(${(d?.fields || []).map(([n]) => `${n}=${reprVal(o[n])}`).join(', ')})`;
    } });
  }
  return o;
}
const reprVal = (v) => (Array.isArray(v) ? `[${v.slice(0, 8).map(reprVal).join(', ')}${v.length > 8 ? ', …' : ''}]` : v && typeof v === 'object' && v.__repr__ ? v.__repr__() : repr(v));
const plainOf = (fields, init) => { const o = {}; for (const [n, ft, d] of fields) o[n] = defaultOf(ft, (x) => pyMsg(x), (v) => fl(v), d); if (init) for (const [k, v] of init) o[k] = v; return o; };

export function makeRclpy(sim, h) {
  const { pyClass, call, sleepMs, kw, num, interp } = h;
  const graph = () => sim.ros;
  const owner = () => sim.board?.()?.id || 'pi';
  const line = () => interp()?.line || 1;
  const err = (kind, msg) => { throw new CodeError(msg, line(), 1, kind); };
  const out = (s) => sim.consoleOut(`${s}\n`);
  let inited = false, shut = false;
  const nodes = [];   // this program's nodes (the executor serves all of them)
  const work = [];    // ready callbacks: { node, run: function* }
  const S = new WeakMap();   // Node instance -> state
  const st = (self) => { const x = S.get(self); if (!x) err('RuntimeError', 'Node.__init__() was not called (call super().__init__("name") first)'); return x; };
  const sec = () => sim.t / 1000;
  const typeOf = (cls) => cls?.__rosType || err('TypeError', `expected a message type, got ${typeof cls === 'function' ? cls.pyName : str(cls)}`);
  const qosOf = (q) => {
    if (q === undefined || q === null) return QOS_DEFAULT;
    if (typeof q === 'number') return { ...QOS_DEFAULT, depth: q };
    if (q.__qos) return q.__qos;
    return QOS_DEFAULT;
  };

  // ---------------------------------------------------------------- message modules
  const msgClass = (t) => {
    const short = t.split('/').pop();
    const c = pyClass(short, (args, k) => pyMsg(t, k), { __rosType: t, ...(MSGS[t].consts || {}) });
    return c;
  };
  const srvClass = (t) => {
    const short = t.split('/').pop();
    const d = SRVS[t];
    const Req = pyClass(`${short}_Request`, (a, k) => ({ __type: `${t}_Request`, ...plainOf(d.req, k) }));
    const Res = pyClass(`${short}_Response`, (a, k) => ({ __type: `${t}_Response`, ...plainOf(d.res, k) }));
    return pyClass(short, () => err('TypeError', `use ${short}.Request()`), { __rosType: t, Request: Req, Response: Res });
  };
  const actClass = (t) => {
    const short = t.split('/').pop();
    const d = ACTIONS[t];
    const mk = (part, fields) => pyClass(`${short}_${part}`, (a, k) => ({ __type: `${t}_${part}`, ...plainOf(fields, k) }));
    return pyClass(short, () => err('TypeError', `use ${short}.Goal()`), { __rosType: t, Goal: mk('Goal', d.goal), Result: mk('Result', d.result), Feedback: mk('Feedback', d.feedback) });
  };
  const pkgs = {};
  for (const t of Object.keys(MSGS)) { const [p, kind, n] = t.split('/'); ((pkgs[`${p}.${kind}`] ||= {}))[n] = msgClass(t); }
  for (const t of Object.keys(SRVS)) { const [p, kind, n] = t.split('/'); ((pkgs[`${p}.${kind}`] ||= {}))[n] = srvClass(t); }
  for (const t of Object.keys(ACTIONS)) { const [p, kind, n] = t.split('/'); ((pkgs[`${p}.${kind}`] ||= {}))[n] = actClass(t); }
  const parents = {};
  for (const k of Object.keys(pkgs)) { const [p, kind] = k.split('.'); ((parents[p] ||= {}))[kind] = pkgs[k]; }

  // ---------------------------------------------------------------- futures
  const future = () => {
    const f = { __type: 'Future', _done: false, _res: null, _cbs: [],
      done: () => f._done, result: () => f._res, cancelled: () => false, exception: () => null,
      add_done_callback([cb]) { if (f._done) work.push({ run: function* () { yield* call(cb, [f]); } }); else f._cbs.push(cb); return null; },
      set_result([v]) { f._set(v); return null; },
      _set(v) { if (f._done) return; f._done = true; f._res = v; for (const cb of f._cbs) work.push({ run: function* () { yield* call(cb, [f]); } }); f._cbs = []; },
    };
    return f;
  };

  // ---------------------------------------------------------------- logging, clock, parameters
  const LEVEL = { DEBUG: 10, INFO: 20, WARN: 30, ERROR: 40, FATAL: 50 };
  const logger = (name, node) => {
    const at = (lvl) => ([m], k) => {
      if (node && lvl < node.logLevel) return null;
      const once = k?.get('once');
      const key = `${name}|${str(m)}`;
      if (truthy(once) && logger.seen.has(key)) return null;
      logger.seen.add(key);
      // throttle_duration_sec: at most once per period for this call site (logger + level).
      const th = k?.get('throttle_duration_sec');
      if (th !== undefined && th !== null) { const tk = `${name}|${lvl}|${line()}`; const lastT = logger.last.get(tk); if (lastT !== undefined && sim.t - lastT < num(th) * 1000) return null; logger.last.set(tk, sim.t); }
      const label = Object.keys(LEVEL).find((x) => LEVEL[x] === lvl);
      out(`[${label}] [${sec().toFixed(9)}] [${name}]: ${str(m)}`);
      graph().rosout(lvl, `/${name}`, str(m));
      return null;
    };
    return { __type: 'RcutilsLogger', debug: at(10), info: at(20), warn: at(30), warning: at(30), error: at(40), fatal: at(50), get_child: ([n]) => logger(`${name}.${str(n)}`, node), set_level: ([l]) => { if (node) node.logLevel = num(l); return null; }, name };
  };
  logger.seen = new Set();
  logger.last = new Map();
  const timeObj = (ns) => ({ __type: 'Time', nanoseconds: ns, seconds_nanoseconds: () => [Math.floor(ns / 1e9), ns % 1e9], to_msg: () => decorate({ __type: 'builtin_interfaces/msg/Time', sec: Math.floor(ns / 1e9), nanosec: ns % 1e9 }), __repr__: () => `Time(nanoseconds=${ns}, clock_type=ROS_TIME)` });
  const clock = { __type: 'Clock', now: () => timeObj(Math.round(sim.t * 1e6)) };
  const PTYPE = { NOT_SET: 0, BOOL: 1, INTEGER: 2, DOUBLE: 3, STRING: 4 };
  const paramObj = (name, value) => {
    const t = value === null || value === undefined ? 0 : typeof value === 'boolean' ? 1 : value instanceof PyFloat ? 3 : typeof value === 'number' ? 2 : typeof value === 'string' ? 4 : 0;
    return { __type: 'Parameter', name, value, type_: t,
      get_parameter_value: () => ({ __type: 'ParameterValue', type: t, bool_value: t === 1 ? value : false, integer_value: t === 2 ? value : 0, double_value: t === 3 ? value : t === 2 ? fl(value) : fl(0), string_value: t === 4 ? value : '' }) };
  };
  const Parameter = pyClass('Parameter', (a, k) => paramObj(str(kw(k, 'name', a[0], ''))), { Type: PTYPE });
  // Parameter('x', Parameter.Type.DOUBLE, 1.0): value is the third argument.
  const ParameterCls = pyClass('Parameter', (a, k) => paramObj(str(kw(k, 'name', a[0], '')), kw(k, 'value', a.length >= 3 ? a[2] : a[1], null)), { Type: PTYPE });
  void Parameter;

  // ---------------------------------------------------------------- Node
  const m = (name, fn) => [name, builtin(name, fn)];
  const NodeCls = new PyClass('Node', [], new Map([
    m('__init__', ([self, name], k) => {
      if (!inited) err('RuntimeError', 'rclpy.init() has not been called');
      const nm = str(kw(k, 'node_name', name, ''));
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(nm)) err('ValueError', `Invalid node name: node name must not contain characters other than alphanumerics or '_': '${nm}'`);
      const ns = str(kw(k, 'namespace', null, '') ?? '');
      const info = graph().addNode(nm, ns, owner());
      S.set(self, { info, timers: [], subs: [], srvs: [], self, params: info.params, paramCbs: [], name: nm });
      nodes.push(self);
      return null;
    }),
    m('get_name', ([self]) => st(self).name),
    m('get_namespace', ([self]) => st(self).info.ns || '/'),
    m('get_fully_qualified_name', ([self]) => RosGraph.fq(st(self).name, st(self).info.ns)),
    m('get_logger', ([self]) => logger(st(self).name, st(self).info)),
    m('get_clock', () => clock),
    m('create_publisher', ([self, cls, topic, qos], k) => {
      const n = st(self), type = typeOf(cls);
      const p = graph().advertise(n.info, str(topic), type, qosOf(kw(k, 'qos_profile', qos, undefined)));
      return { __type: 'Publisher', topic_name: p.topic,
        publish([msg]) { if (msg?.__type && fullType(msg.__type) !== p.type) err('TypeError', `Expected ${p.type.replace('/msg/', '.msg.').replace(/\//g, '.')}, got ${msg.__type}`); graph().publish(p, msg); return null; },
        get_subscription_count: () => graph().subs.filter((s) => s.topic === p.topic).length,
        destroy: () => { graph().unadvertise(p); return null; } };
    }),
    m('create_subscription', ([self, cls, topic, cb, qos], k) => {
      const n = st(self), type = typeOf(cls);
      const s = graph().subscribe(n.info, str(topic), type, qosOf(kw(k, 'qos_profile', qos, undefined)));
      s.cb = kw(k, 'callback', cb, null);
      n.subs.push(s);
      return { __type: 'Subscription', topic_name: s.topic, destroy: () => { graph().unsubscribe(s); return null; } };
    }),
    m('create_timer', ([self, period, cb]) => {
      const n = st(self);
      const p = num(period) * 1000;
      if (!(p > 0)) err('ValueError', 'timer period must be > 0');
      const tm = { period: p, next: sim.t + p, cb, cancelled: false };
      n.timers.push(tm);
      return { __type: 'Timer', cancel: () => { tm.cancelled = true; return null; }, reset: () => { tm.cancelled = false; tm.next = sim.t + tm.period; return null; }, is_canceled: () => tm.cancelled, timer_period_ns: Math.round(p * 1e6) };
    }),
    m('create_rate', ([, hz]) => ({ __type: 'Rate', sleep: function* () { yield* sleepMs(1000 / num(hz)); return null; } })),
    m('create_service', ([self, cls, name, cb]) => {
      const n = st(self), type = typeOf(cls), d = SRVS[type];
      graph().service(n.info, str(name), type, (req, done) => {
        work.push({ node: self, run: function* () {
          const res = { __type: `${type}_Response`, ...plainOf(d.res) };
          const r = yield* call(cb, [req, res]);
          done(r ?? res);
        } });
      });
      return { __type: 'Service' };
    }),
    m('create_client', ([self, cls, name]) => {
      const n = st(self), type = typeOf(cls);
      const full = graph().resolve(str(name), n.info);
      const ready = () => graph().srvs.has(full);
      const c = { __type: 'Client', srv_name: full,
        service_is_ready: ready,
        wait_for_service: function* (a, k) { const t = kw(k, 'timeout_sec', a[0], null); const end = t === null ? Infinity : sim.t + num(t) * 1000; while (!ready() && sim.t < end) { graph().pump(); yield* sleepMs(5); } return ready(); },
        call_async([req]) { const f = future(); if (!graph().call(full, req, (res) => f._set(res))) graph().rosout(30, `/${n.name}`, `service ${full} is not available`); return f; },
        call: function* ([req]) { const f = c.call_async([req]); while (!f._done) { yield* serve(); yield* sleepMs(1); } return f._res; },
        destroy: () => null };
      return c;
    }),
    m('declare_parameter', ([self, name, value], k) => {
      const n = st(self), nm = str(name);
      const ov = paramOverrides.get(`${n.name}:${nm}`);
      const v = ov !== undefined ? ov : kw(k, 'value', value, null);
      if (!n.params.has(nm)) n.params.set(nm, v);
      return paramObj(nm, n.params.get(nm));
    }),
    m('declare_parameters', ([self, ns, list]) => {
      const n = st(self);
      return list.map((p) => { const nm = `${str(ns) ? `${str(ns)}.` : ''}${str(p[0])}`; if (!n.params.has(nm)) n.params.set(nm, p[1] ?? null); return paramObj(nm, n.params.get(nm)); });
    }),
    m('has_parameter', ([self, name]) => st(self).params.has(str(name))),
    m('get_parameter', ([self, name]) => { const n = st(self), nm = str(name); if (!n.params.has(nm)) { const e = new PyInstance(EXC.ParameterNotDeclaredException); e.attrs.set('args', [nm]); const x = new CodeError(`Parameter not declared: ${nm}`, line(), 1, 'ParameterNotDeclaredException'); throw x; } return paramObj(nm, n.params.get(nm)); }),
    m('get_parameter_or', ([self, name, dflt]) => { const n = st(self), nm = str(name); return n.params.has(nm) ? paramObj(nm, n.params.get(nm)) : (dflt ?? paramObj(nm, null)); }),
    m('set_parameters', function* ([self, list]) {
      const n = st(self);
      const results = [];
      for (const p of list) {
        let ok = true, reason = '';
        for (const cb of n.paramCbs) { const r = yield* call(cb, [[p]]); if (r && r.successful === false) { ok = false; reason = r.reason || ''; } }
        if (ok) n.params.set(p.name, p.value);
        results.push({ __type: 'SetParametersResult', successful: ok, reason });
      }
      return results;
    }),
    m('add_on_set_parameters_callback', ([self, cb]) => { st(self).paramCbs.push(cb); return null; }),
    m('count_publishers', ([self, topic]) => graph().pubs.filter((p) => p.topic === graph().resolve(str(topic), st(self).info)).length),
    m('count_subscribers', ([self, topic]) => graph().subs.filter((p) => p.topic === graph().resolve(str(topic), st(self).info)).length),
    m('get_topic_names_and_types', () => graph().topicNames().map(([n, t]) => [n, [t]])),
    m('get_node_names', () => [...graph().nodes.values()].map((x) => x.name)),
    m('destroy_node', ([self]) => { const n = S.get(self); if (n) { graph().removeNode(n.info); nodes.splice(nodes.indexOf(self), 1); S.delete(self); } return null; }),
  ]));
  const SetParametersResult = pyClass('SetParametersResult', (a, k) => ({ __type: 'SetParametersResult', successful: truthy(kw(k, 'successful', a[0], true)), reason: str(kw(k, 'reason', a[1], '')) }));
  const paramOverrides = new Map();

  // ---------------------------------------------------------------- executor
  /** Run what is ready: due timers, received messages, service requests, finished futures. */
  const serve = function* () {
    graph().pump();
    let ran = 0;
    for (const self of [...nodes]) {
      const n = S.get(self);
      if (!n) continue;
      for (const tm of n.timers) {
        if (tm.cancelled || tm.next > sim.t + 1e-9) continue;
        tm.next += tm.period;
        if (tm.next < sim.t) tm.next = sim.t + tm.period;   // the callback ran long: skip missed ticks
        yield* call(tm.cb, []);
        ran++;
      }
      for (const s of n.subs) {
        while (s.queue.length) { const msg = decorate(s.queue.shift()); yield* call(s.cb, [msg]); ran++; }
      }
    }
    while (work.length) { const w = work.shift(); yield* w.run(); ran++; }
    return ran;
  };
  const nextDue = () => { let d = Infinity; for (const self of nodes) { const n = S.get(self); if (n) for (const tm of n.timers) if (!tm.cancelled) d = Math.min(d, tm.next); } return d; };
  const idleWait = function* (until = Infinity) {
    const d = Math.min(nextDue(), until, sim.t + 5);
    yield* sleepMs(Math.max(0.5, d - sim.t));
  };
  const spin = function* () {
    if (!inited) err('RuntimeError', 'rclpy.init() has not been called');
    for (;;) {
      if (shut) return null;
      const ran = yield* serve();
      if (!ran) yield* idleWait();
    }
  };
  const spinOnce = function* (a, k) {
    const t = kw(k, 'timeout_sec', a[1], null);
    const end = t === null ? Infinity : sim.t + num(t) * 1000;
    for (;;) {
      const ran = yield* serve();
      if (ran || sim.t >= end) return null;
      yield* idleWait(end);
    }
  };
  const spinUntil = function* (a, k) {
    const f = a[1];
    const t = kw(k, 'timeout_sec', a[2], null);
    const end = t === null ? Infinity : sim.t + num(t) * 1000;
    while (!f._done && sim.t < end) { const ran = yield* serve(); if (!ran) yield* idleWait(end); }
    return null;
  };
  const Executor = (kind) => pyClass(kind, () => {
    const ex = { __type: kind, add_node([n]) { if (!nodes.includes(n)) nodes.push(n); return null; }, remove_node() { return null; },
      spin: function* () { return yield* spin(); }, spin_once: function* (a, k) { return yield* spinOnce([null, a[0]], k); },
      spin_until_future_complete: function* (a, k) { return yield* spinUntil([null, a[0], a[1]], k); }, shutdown: () => null, get_nodes: () => [...nodes] };
    return ex;
  });

  // ---------------------------------------------------------------- actions
  const ActionClient = pyClass('ActionClient', ([node, cls, name]) => {
    const n = st(node), type = typeOf(cls);
    const full = graph().resolve(str(name), n.info);
    const ready = () => graph().acts.has(full);
    const ac = { __type: 'ActionClient',
      server_is_ready: ready,
      wait_for_server: function* (a, k) { const t = kw(k, 'timeout_sec', a[0], null); const end = t === null ? Infinity : sim.t + num(t) * 1000; while (!ready() && sim.t < end) { graph().pump(); yield* sleepMs(5); } return ready(); },
      send_goal_async([goal], k) {
        const fb = kw(k, 'feedback_callback', null, null);
        const f = future();
        const resF = future();
        graph().sendGoal(full, goal, {
          onFeedback: (feedback) => { if (fb) work.push({ run: function* () { yield* call(fb, [{ __type: `${type}_FeedbackMessage`, feedback: decorateParts(feedback) }]); } }); },
          onDone: (status, result) => resF._set({ __type: `${type}_GetResult_Response`, status, result: decorateParts(result) }),
        }, (g) => {
          f._set(g ? { __type: 'ClientGoalHandle', accepted: true, goal_id: g.id, status: g.status, get_result_async: () => resF, cancel_goal_async: () => { g.cancel = true; const cf = future(); cf._set({ __type: 'CancelGoal_Response', return_code: 0 }); return cf; } }
            : { __type: 'ClientGoalHandle', accepted: false, get_result_async: () => resF, cancel_goal_async: () => future() });
        });
        return f;
      },
      send_goal: function* (a, k) { const f = ac.send_goal_async(a, k); while (!f._done) { yield* serve(); yield* sleepMs(1); } const gh = f._res; if (!gh.accepted) return null; const r = gh.get_result_async(); while (!r._done) { yield* serve(); yield* sleepMs(1); } return r._res; },
      destroy: () => null };
    return ac;
  });
  const decorateParts = (o) => { if (o && typeof o === 'object') for (const k of Object.keys(o)) if (o[k]?.__type && MSGS[o[k].__type]) decorate(o[k]); return o; };
  const ActionServer = pyClass('ActionServer', ([node, cls, name, execute], k) => {
    const n = st(node), type = typeOf(cls), d = ACTIONS[type];
    const exe = kw(k, 'execute_callback', execute, null);
    graph().actionServer(n.info, str(name), type, (g, ctl) => {
      work.push({ run: function* () {
        let state = 'executing';
        const gh = { __type: 'ServerGoalHandle', request: decorateParts(g.goal), goal_id: g.id,
          get is_cancel_requested() { return ctl.isCancel(); }, get is_active() { return state === 'executing'; },
          publish_feedback: ([fbk]) => { ctl.feedback(fbk); return null; },
          succeed: () => { state = 'succeeded'; return null; }, abort: () => { state = 'aborted'; return null; }, canceled: () => { state = 'canceled'; return null; }, canceled_: null };
        const res = (yield* call(exe, [gh])) ?? { __type: `${type}_Result`, ...plainOf(d.result) };
        if (state === 'aborted') ctl.abort(res); else if (state === 'canceled') ctl.canceled(res); else ctl.succeed(res);
      } });
    });
    return { __type: 'ActionServer', destroy: () => null };
  });

  // ---------------------------------------------------------------- QoS
  const POL = { ReliabilityPolicy: { RELIABLE: 1, BEST_EFFORT: 2, SYSTEM_DEFAULT: 0 }, HistoryPolicy: { KEEP_LAST: 1, KEEP_ALL: 2, SYSTEM_DEFAULT: 0 }, DurabilityPolicy: { VOLATILE: 2, TRANSIENT_LOCAL: 1, SYSTEM_DEFAULT: 0 } };
  const QoSProfile = pyClass('QoSProfile', (a, k) => {
    const depth = num(kw(k, 'depth', a[0], 10));
    const rel = kw(k, 'reliability', null, 1), dur = kw(k, 'durability', null, 2);
    return { __type: 'QoSProfile', depth, reliability: rel, durability: dur, history: kw(k, 'history', null, 1), __qos: { depth: Math.max(1, depth), reliable: num(rel) !== 2, transientLocal: num(dur) === 1 } };
  });
  const sensorQos = { __type: 'QoSProfile', depth: 5, reliability: 2, durability: 2, __qos: QOS_SENSOR };
  const defaultQos = { __type: 'QoSProfile', depth: 10, reliability: 1, durability: 2, __qos: QOS_DEFAULT };

  // ---------------------------------------------------------------- tf2
  const sendTf = (isStatic) => ([t]) => {
    const list = Array.isArray(t) ? t : [t];
    graph().pub(tfNode(), isStatic ? '/tf_static' : '/tf', 'tf2_msgs/msg/TFMessage', { __type: 'tf2_msgs/msg/TFMessage', transforms: list }, isStatic ? { depth: 1, reliable: true, transientLocal: true } : QOS_DEFAULT);
    return null;
  };
  let tfInfo = null;
  const tfNode = () => tfInfo || (tfInfo = graph().addNode(`tf_broadcaster_${owner()}`, '', owner()));
  const tfErr = (target, source) => { throw new CodeError(`"${target}" passed to lookupTransform argument target_frame does not exist. / Could not find a connection between '${target}' and '${source}' because they are not part of the same tree.`, line(), 1, 'LookupException'); };
  const Buffer = pyClass('Buffer', () => ({ __type: 'Buffer',
    lookup_transform([target, source]) {
      graph().pump();
      const r = graph().lookup(str(target), str(source));
      if (!r) tfErr(str(target), str(source));
      return decorate({ __type: 'geometry_msgs/msg/TransformStamped', header: { __type: 'std_msgs/msg/Header', stamp: graph().stamp(), frame_id: str(target) }, child_frame_id: str(source),
        transform: { __type: 'geometry_msgs/msg/Transform', translation: { __type: 'geometry_msgs/msg/Vector3', x: r.x, y: r.y, z: r.z }, rotation: { __type: 'geometry_msgs/msg/Quaternion', x: r.q[0], y: r.q[1], z: r.q[2], w: r.q[3] } } });
    },
    can_transform([target, source]) { return !!graph().lookup(str(target), str(source)); },
    all_frames_as_string: () => graph().frames().map((f) => `Frame ${f.child} exists with parent ${f.parent}.`).join('\n'),
  }));
  const tf2_ros = {
    TransformBroadcaster: pyClass('TransformBroadcaster', () => ({ __type: 'TransformBroadcaster', sendTransform: sendTf(false) })),
    StaticTransformBroadcaster: pyClass('StaticTransformBroadcaster', () => ({ __type: 'StaticTransformBroadcaster', sendTransform: sendTf(true) })),
    Buffer, TransformListener: pyClass('TransformListener', () => ({ __type: 'TransformListener' })),
    TransformException: EXC.TransformException, LookupException: EXC.LookupException, ConnectivityException: EXC.ConnectivityException, ExtrapolationException: EXC.ExtrapolationException,
  };
  tf2_ros.buffer = { Buffer };
  tf2_ros.transform_listener = { TransformListener: tf2_ros.TransformListener };
  tf2_ros.transform_broadcaster = { TransformBroadcaster: tf2_ros.TransformBroadcaster };
  tf2_ros.static_transform_broadcaster = { StaticTransformBroadcaster: tf2_ros.StaticTransformBroadcaster };
  const tf_transformations = {
    quaternion_from_euler: ([r, p, y]) => { const [cr, sr, cp, sp, cy, sy] = [Math.cos(nv(r) / 2), Math.sin(nv(r) / 2), Math.cos(nv(p) / 2), Math.sin(nv(p) / 2), Math.cos(nv(y) / 2), Math.sin(nv(y) / 2)]; return [sr * cp * cy - cr * sp * sy, cr * sp * cy + sr * cp * sy, cr * cp * sy - sr * sp * cy, cr * cp * cy + sr * sp * sy].map(fl); },
    euler_from_quaternion: ([q]) => { const [x, y, z, w] = (Array.isArray(q) ? q : [q.x, q.y, q.z, q.w]).map(nv); const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)); const pitch = Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x)))); const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)); return [roll, pitch, yaw].map(fl); },
  };

  // ---------------------------------------------------------------- rclpy
  const rclpy = {
    init: () => { inited = true; shut = false; return null; },
    shutdown: () => { shut = true; for (const n of [...nodes]) { const x = S.get(n); if (x) graph().removeNode(x.info); } nodes.length = 0; return null; },
    try_shutdown: () => rclpy.shutdown(),
    ok: () => inited && !shut,
    spin: function* () { return yield* spin(); },
    spin_once: function* (a, k) { return yield* spinOnce(a, k); },
    spin_until_future_complete: function* (a, k) { return yield* spinUntil(a, k); },
    create_node: (a, k) => { const inst = new PyInstance(NodeCls); NodeCls.find('__init__')([inst, a[0]], k); return inst; },
    node: { Node: NodeCls },
    qos: { QoSProfile, ...POL, qos_profile_sensor_data: sensorQos, qos_profile_system_default: defaultQos, QoSReliabilityPolicy: POL.ReliabilityPolicy, QoSDurabilityPolicy: POL.DurabilityPolicy, QoSHistoryPolicy: POL.HistoryPolicy },
    action: { ActionClient, ActionServer, GoalResponse: { ACCEPT: 2, REJECT: 1 }, CancelResponse: { ACCEPT: 2, REJECT: 1 } },
    executors: { SingleThreadedExecutor: Executor('SingleThreadedExecutor'), MultiThreadedExecutor: Executor('MultiThreadedExecutor'), ExternalShutdownException: EXC.ExternalShutdownException },
    parameter: { Parameter: ParameterCls },
    duration: { Duration: pyClass('Duration', (a, k) => ({ __type: 'Duration', nanoseconds: Math.round(num(kw(k, 'seconds', a[0], 0)) * 1e9 + num(kw(k, 'nanoseconds', a[1], 0))) })) },
    time: { Time: pyClass('Time', (a, k) => timeObj(Math.round(num(kw(k, 'seconds', a[0], 0)) * 1e9 + num(kw(k, 'nanoseconds', a[1], 0))))) },
    logging: { get_logger: ([n]) => logger(str(n), null), LoggingSeverity: LEVEL },
    callback_groups: { ReentrantCallbackGroup: pyClass('ReentrantCallbackGroup', () => ({ __type: 'ReentrantCallbackGroup' })), MutuallyExclusiveCallbackGroup: pyClass('MutuallyExclusiveCallbackGroup', () => ({ __type: 'MutuallyExclusiveCallbackGroup' })) },
    exceptions: { ParameterNotDeclaredException: EXC.ParameterNotDeclaredException },
    task: { Future: pyClass('Future', () => future()) },
  };
  const rcl_interfaces = { msg: { SetParametersResult, ParameterDescriptor: pyClass('ParameterDescriptor', (a, k) => ({ __type: 'ParameterDescriptor', description: str(kw(k, 'description', '', '')) })) } };

  const modules = {
    rclpy, 'rclpy.node': rclpy.node, 'rclpy.qos': rclpy.qos, 'rclpy.action': rclpy.action, 'rclpy.executors': rclpy.executors, 'rclpy.parameter': rclpy.parameter,
    'rclpy.duration': rclpy.duration, 'rclpy.time': rclpy.time, 'rclpy.logging': rclpy.logging, 'rclpy.callback_groups': rclpy.callback_groups, 'rclpy.exceptions': rclpy.exceptions, 'rclpy.task': rclpy.task,
    rcl_interfaces, 'rcl_interfaces.msg': rcl_interfaces.msg,
    tf2_ros, 'tf2_ros.buffer': tf2_ros.buffer, 'tf2_ros.transform_listener': tf2_ros.transform_listener, 'tf2_ros.transform_broadcaster': tf2_ros.transform_broadcaster, 'tf2_ros.static_transform_broadcaster': tf2_ros.static_transform_broadcaster,
    tf_transformations,
    ...pkgs, ...parents,
  };
  return { modules, nodes, serve, paramOverrides, STATUS };
}
