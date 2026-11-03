// Network modules for Python on the bench's simulated network (net.ts). MicroPython (ESP32, Pico W): network,
// urequests / requests, umqtt.simple / umqtt.robust, socket / usocket, ntptime. Raspberry Pi (Python 3): requests,
// paho.mqtt.client, socket. Blocking calls wait in simulated time and keep timers / callbacks running.
import { CodeError } from '../lang/lexer.js';
import { EXC, str, nv, fl, truthy } from '../lang/python.js';
import { WL, bytesOfText, textOfBytes } from './net.ts';
import { wifiCapable } from './netlibs.js';

export function makePyNet(sim, h) {
  const { pyClass, call, sleepMs, tasks, kw, num, tup, toJson, fromJson, interp } = h;
  const net = () => sim.net;
  const me = () => sim.board?.()?.id || 'board';
  const label = () => sim.label || 'board';
  const pi = sim.mcu?.id === 'bcm2711' || sim.mcu?.id === 'bcm2712';
  const line = () => interp()?.line || 1;
  const err = (kind, msg) => { throw new CodeError(msg, line(), 1, kind); };
  const wait = function* (test, ms) { const end = sim.t + ms; for (;;) { net().pump(); if (test() || sim.t >= end) return; yield* sleepMs(1); } };
  /** The Raspberry Pi is on the network from boot (its WiFi / Ethernet is set up in the OS). */
  const online = () => {
    if (pi) net().wired(me(), label());
    else if (!wifiCapable(sim)) err('OSError', `The ${label()} has no WiFi radio (use a Pico W or an ESP32 for network code)`);
  };
  const needOnline = () => { online(); if (!net().online(me())) err(pi ? 'ReqConnectionError' : 'OSError', pi ? 'Network is unreachable' : '[Errno 113] EHOSTUNREACH: connect to WiFi first (network.WLAN)'); };

  // ---------------------------------------------------------------- MicroPython: network
  const STAT = { STAT_IDLE: 0, STAT_CONNECTING: 1, STAT_WRONG_PASSWORD: -3, STAT_NO_AP_FOUND: -2, STAT_CONNECT_FAIL: -1, STAT_GOT_IP: 3 };
  const network = {
    STA_IF: 0, AP_IF: 1, ...STAT, AUTH_OPEN: 0, AUTH_WPA2_PSK: 3,
    hostname: ([n]) => { const hh = net().host(me(), label()); if (n !== undefined) hh.name = str(n).toLowerCase(); return hh.name; },
    WLAN: pyClass('WLAN', (args) => {
      if (!wifiCapable(sim)) err('OSError', `The ${label()} has no WiFi radio (use a Pico W or an ESP32)`);
      const ap = num(args[0]) === 1;
      let up = false;
      const hh = () => net().host(me(), label());
      return {
        active([v]) { if (v !== undefined) { up = truthy(v); if (!up) net().leave(me()); if (up && ap) { const x = hh(); x.state = 'connected'; x.ip = '192.168.4.1'; } } return up; },
        connect([ssid, pw], k) { if (!up) err('OSError', 'Wifi Internal State Error: call wlan.active(True) first'); net().join(me(), label(), str(kw(k, 'ssid', ssid, '')), str(kw(k, 'key', pw, ''))); return null; },
        isconnected: () => { net().pump(); return net().online(me()); },
        disconnect() { net().leave(me()); return null; },
        status([p]) {
          net().pump();
          if (p !== undefined) return str(p) === 'rssi' ? hh().rssi : null;
          const s = net().status(me());
          return s === WL.CONNECTED ? 3 : s === WL.CONNECT_FAILED ? -3 : s === WL.NO_SSID ? -2 : hh().state === 'connecting' ? 1 : 0;
        },
        ifconfig: () => { const ip = net().hosts.get(me())?.ip || '0.0.0.0'; return tup([ip, '255.255.255.0', ip === '0.0.0.0' ? '0.0.0.0' : ap ? '192.168.4.1' : '192.168.1.1', ap ? '0.0.0.0' : '192.168.1.1']); },
        ipconfig: ([k]) => (str(k) === 'addr4' ? tup([net().hosts.get(me())?.ip || '0.0.0.0', '255.255.255.0']) : null),
        config([k], kwa) {
          if (kwa?.has('essid') || kwa?.has('ssid')) { const x = hh(); x.ssid = str(kwa.get('essid') ?? kwa.get('ssid')); if (ap) { x.state = 'connected'; x.ip = '192.168.4.1'; } return null; }
          if (kwa?.has('hostname') || kwa?.has('dhcp_hostname')) { hh().name = str(kwa.get('hostname') ?? kwa.get('dhcp_hostname')).toLowerCase(); return null; }
          const n = str(k);
          if (n === 'mac') return [...hh().mac.split(':').map((x) => String.fromCharCode(parseInt(x, 16)))].join('');
          if (n === 'essid' || n === 'ssid') return hh().ssid;
          if (n === 'hostname') return hh().name;
          return null;
        },
        scan: function* () { yield* sleepMs(1500); return net().aps().map((a) => tup([a.ssid, '\x00\x11\x22\x33\x44\x55', 6, a.rssi, a.pass ? 3 : 0, false])); },
      };
    }),
  };

  // ---------------------------------------------------------------- HTTP: urequests / requests
  const Response = (r, url) => {
    const res = {
      status_code: r.status, reason: '', text: r.body, content: r.body, url, encoding: 'utf-8', ok: r.status < 400,
      headers: new Map(Object.entries(r.headers)),
      json: () => { try { return fromJson(JSON.parse(r.body)); } catch (e) { err(pi ? 'ValueError' : 'ValueError', `invalid JSON: ${e.message}`); } return null; },
      close: () => null,
      raise_for_status: () => { if (r.status >= 400) err('HTTPError', `${r.status} Error for url: ${url}`); return null; },
      __type: 'Response',
    };
    return res;
  };
  const request = function* (method, url, k) {
    needOnline();
    const headers = {};
    const hk = k?.get('headers');
    if (hk instanceof Map) for (const [a, b] of hk) headers[str(a)] = str(b);
    let body = '';
    if (k?.has('json') && k.get('json') !== null) { body = toJson(k.get('json')); headers['Content-Type'] ||= 'application/json'; }
    else if (k?.has('data') && k.get('data') !== null) {
      const d = k.get('data');
      if (d instanceof Map) { body = [...d].map(([a, b]) => `${encodeURIComponent(str(a))}=${encodeURIComponent(str(b))}`).join('&'); headers['Content-Type'] ||= 'application/x-www-form-urlencoded'; } else body = str(d);
    }
    let u = str(url);
    const params = k?.get('params');
    if (params instanceof Map && params.size) u += (u.includes('?') ? '&' : '?') + [...params].map(([a, b]) => `${encodeURIComponent(str(a))}=${encodeURIComponent(str(b))}`).join('&');
    const timeout = k?.has('timeout') && k.get('timeout') !== null ? num(k.get('timeout')) * 1000 : pi ? 30000 : 10000;
    let r = null;
    net().http(me(), method, u, body, headers, (x) => { r = x; }, timeout);
    yield* wait(() => r !== null, timeout + 100);
    if (!r || typeof r === 'string') {
      const why = r || 'timed out';
      if (pi) err(/timeout/.test(why) ? 'ReqTimeout' : 'ReqConnectionError', `HTTPConnectionPool: ${why} (${u})`);
      err('OSError', /timeout/.test(why) ? '[Errno 116] ETIMEDOUT' : /resolve/.test(why) ? '-202' : '[Errno 104] ECONNRESET');
    }
    return Response(r, u);
  };
  const requests = {
    get: function* ([url], k) { return yield* request('GET', url, k); },
    post: function* ([url, data], k) { if (data !== undefined) { k = new Map(k); k.set('data', data); } return yield* request('POST', url, k); },
    put: function* ([url, data], k) { if (data !== undefined) { k = new Map(k); k.set('data', data); } return yield* request('PUT', url, k); },
    patch: function* ([url, data], k) { if (data !== undefined) { k = new Map(k); k.set('data', data); } return yield* request('PATCH', url, k); },
    delete: function* ([url], k) { return yield* request('DELETE', url, k); },
    head: function* ([url], k) { return yield* request('HEAD', url, k); },
    request: function* ([m, url], k) { return yield* request(str(m).toUpperCase(), url, k); },
    exceptions: { RequestException: EXC.RequestException, ConnectionError: EXC.ReqConnectionError, Timeout: EXC.ReqTimeout, HTTPError: EXC.HTTPError },
    RequestException: EXC.RequestException, ConnectionError: EXC.ReqConnectionError, Timeout: EXC.ReqTimeout, HTTPError: EXC.HTTPError,
  };

  // ---------------------------------------------------------------- MQTT: umqtt (MicroPython)
  let mqttN = 0;
  const umqttClient = pyClass('MQTTClient', (args, k) => {
    const id = str(kw(k, 'client_id', args[0], `mpy-${++mqttN}`));
    const server = str(kw(k, 'server', args[1], 'broker.local'));
    const port = num(kw(k, 'port', args[2], 0)) || 1883;
    const keepalive = num(kw(k, 'keepalive', args[5], 0));
    let cb = null, will;
    const inbox = [];
    const c = {
      set_callback([f]) { cb = f; return null; },
      set_last_will([topic, msg, retain], kk) { will = { topic: str(topic), payload: str(msg), retain: truthy(kw(kk, 'retain', retain, false)) }; return null; },
      connect: function* () {
        needOnline();
        let res = null, why = '';
        if (port !== 1883 && port !== 8883) err('OSError', '[Errno 111] ECONNREFUSED');
        net().mqttConnect(me(), id, { keepalive: keepalive || 0, will }, (topic, payload) => inbox.push([topic, payload]), (ok, w) => { res = ok; why = w || ''; }, server);
        yield* wait(() => res !== null, 5000);
        if (!res) err('OSError', why ? `MQTT: ${why}` : '[Errno 110] ETIMEDOUT');
        return 0;
      },
      publish([topic, msg, retain], kk) { if (!net().mqttPublish(id, str(topic), str(msg), truthy(kw(kk, 'retain', retain, false)))) err('OSError', '[Errno 128] ENOTCONN'); return null; },
      subscribe([topic]) { if (!net().mqttSubscribe(id, str(topic))) err('OSError', '[Errno 128] ENOTCONN'); return null; },
      check_msg: function* () {
        net().pump();
        net().mqttSeen(id);
        if (!net().mqttConnected(id)) err('OSError', '[Errno 128] ENOTCONN');
        const m = inbox.shift();
        if (m && cb) yield* call(cb, [m[0], m[1]]);
        return null;
      },
      wait_msg: function* () {
        yield* wait(() => inbox.length > 0 || !net().mqttConnected(id), 1e9);
        net().mqttSeen(id);
        const m = inbox.shift();
        if (!m) err('OSError', '[Errno 128] ENOTCONN');
        if (cb) yield* call(cb, [m[0], m[1]]);
        return null;
      },
      ping() { net().mqttSeen(id); return null; },
      disconnect() { net().mqttDisconnect(id); return null; },
    };
    return c;
  });
  const umqtt = { simple: { MQTTClient: umqttClient }, robust: { MQTTClient: umqttClient } };

  // ---------------------------------------------------------------- MQTT: paho-mqtt (Raspberry Pi)
  const paho = pyClass('Client', (args, k) => {
    const id = str(kw(k, 'client_id', typeof args[0] === 'string' ? args[0] : '', '')) || `paho-${++mqttN}`;
    const v2 = nv(kw(k, 'callback_api_version', typeof args[0] === 'number' ? args[0] : 1, 1)) === 2;
    const inbox = [];
    let will, keepalive = 60, started = false, connectedOnce = false, task = null;
    const self = {
      on_connect: null, on_message: null, on_disconnect: null, on_subscribe: null, on_publish: null, userdata: kw(k, 'userdata', null, null),
      will_set([topic, payload, qos, retain], kk) { will = { topic: str(topic), payload: str(kw(kk, 'payload', payload, '')), retain: truthy(kw(kk, 'retain', retain, false)) }; void qos; return null; },
      username_pw_set() { return null; },
      tls_set() { return null; },
      user_data_set([u]) { self.userdata = u; return null; },
      connect: function* ([host, port, ka], kk) {
        needOnline();
        keepalive = num(kw(kk, 'keepalive', ka, 60));
        const p = num(kw(kk, 'port', port, 1883));
        let res = null, why = '';
        if (p !== 1883 && p !== 8883) err('ReqConnectionError', '[Errno 111] Connection refused');
        net().mqttConnect(me(), id, { keepalive, will }, (topic, payload, retained) => inbox.push({ topic, payload, retained }), (ok, w) => { res = ok; why = w || ''; }, str(kw(kk, 'host', host, 'localhost')));
        yield* wait(() => res !== null, 5000);
        if (!res) err('ReqConnectionError', why || 'timed out');
        connectedOnce = false;
        return 0;
      },
      connect_async: function* (a, kk) { return yield* self.connect(a, kk); },
      reconnect: function* () { return 0; },
      is_connected: () => net().mqttConnected(id),
      publish([topic, payload, qos, retain], kk) {
        const ok = net().mqttPublish(id, str(kw(kk, 'topic', topic, '')), payload === undefined || payload === null ? str(kw(kk, 'payload', '', '')) : typeof payload === 'number' || payload instanceof Object ? str(payload) : str(payload), truthy(kw(kk, 'retain', retain, false)));
        void qos;
        return { rc: ok ? 0 : 4, mid: 1, is_published: () => ok, wait_for_publish: () => null, __type: 'MQTTMessageInfo' };
      },
      subscribe([topic, qos]) {
        const list = Array.isArray(topic) ? topic.map((t) => (Array.isArray(t) ? str(t[0]) : str(t))) : [str(topic)];
        let ok = true;
        for (const t of list) ok = net().mqttSubscribe(id, t, num(qos)) && ok;
        return tup([ok ? 0 : 4, 1]);
      },
      unsubscribe([topic]) { net().mqttUnsubscribe(id, str(topic)); return tup([0, 1]); },
      disconnect() { net().mqttDisconnect(id); if (task) tasks.splice(tasks.indexOf(task), 1); task = null; return 0; },
      /** Process the network once: on_connect after connecting, then on_message for each message. */
      loop: function* () {
        net().pump();
        net().mqttSeen(id);
        if (net().mqttConnected(id) && !connectedOnce) {
          connectedOnce = true;
          if (self.on_connect) { const n = self.on_connect?.params?.length ?? 4; yield* call(self.on_connect, v2 || n >= 5 ? [self, self.userdata, new Map(), 0, null] : [self, self.userdata, new Map(), 0]); }
        }
        while (inbox.length) {
          const m = inbox.shift();
          const msg = { topic: m.topic, payload: m.payload, qos: 0, retain: !!m.retained, mid: 0, __type: 'MQTTMessage' };
          if (self.on_message) yield* call(self.on_message, [self, self.userdata, msg]);
        }
        return 0;
      },
      loop_start() {
        if (started) return 0;
        started = true;
        task = { due: sim.t + 5, period: 10, run: function* () { yield* self.loop(); } };
        tasks.push(task);
        return 0;
      },
      loop_stop() { started = false; if (task) tasks.splice(tasks.indexOf(task), 1); task = null; return 0; },
      loop_forever: function* () { for (;;) { yield* self.loop(); yield* sleepMs(10); } },
    };
    return self;
  });
  const pahoClient = { Client: paho, CallbackAPIVersion: { VERSION1: 1, VERSION2: 2 }, MQTT_ERR_SUCCESS: 0, MQTT_ERR_NO_CONN: 4, MQTTv311: 4, MQTTv5: 5 };
  const pahoMod = { mqtt: { client: pahoClient, publish: { single: function* ([topic, payload], k) { const c = paho([], new Map()); yield* c.connect([kw(k, 'hostname', 'localhost', 'localhost')], new Map()); c.publish([topic, payload], k); c.disconnect(); return null; } } } };

  // ---------------------------------------------------------------- socket / usocket
  const sock = pyClass('socket', (args) => {
    const dgram = num(args[1], 1) === 2;
    let conn = null, server = false, bound = 0, timeout = null, listening = false;
    const inPipe = () => (conn ? (server ? conn.toServer : conn.toClient) : null);
    const addr = (a) => [str(a[0]), num(a[1])];
    const s = {
      __type: 'socket',
      settimeout([t]) { timeout = t === null || t === undefined ? null : num(t) * 1000; return null; },
      setblocking([b]) { timeout = truthy(b) ? null : 0; return null; },
      setsockopt() { return null; },
      connect: function* ([a]) {
        needOnline();
        const [hst, port] = addr(a);
        let res = null;
        net().connect(me(), hst, port, (c) => { res = c; });
        yield* wait(() => res !== null, timeout ?? 10000);
        if (!res) err(pi ? 'TimeoutError' : 'OSError', 'timed out');
        if (typeof res === 'string') err(pi ? 'ConnectionError' : 'OSError', res === 'connection refused' ? '[Errno 111] Connection refused' : res);
        conn = res; server = false;
        return null;
      },
      send([b]) { if (!conn) err('OSError', '[Errno 128] ENOTCONN'); const d = typeof b === 'string' ? b : Array.isArray(b) ? String.fromCharCode(...b) : str(b); conn.send(!server, [...d].map((c) => c.charCodeAt(0) & 255)); return d.length; },
      sendall(a) { s.send(a); return null; },
      write(a) { return s.send(a); },
      recv: function* ([n]) {
        if (!conn) err('OSError', '[Errno 128] ENOTCONN');
        const end = sim.t + (timeout ?? 1e9);
        for (;;) {
          net().pump();
          const p = inPipe();
          if (p.buf.length) { const out = p.buf.splice(0, Math.max(1, num(n, 1024))); return String.fromCharCode(...out); }
          if (p.closed || sim.t >= end) { if (sim.t >= end && timeout !== 0) err(pi ? 'TimeoutError' : 'OSError', 'timed out'); return ''; }
          yield* sleepMs(1);
        }
      },
      read: function* ([n]) { return yield* s.recv([n ?? 4096]); },
      readline: function* () { let out = ''; for (;;) { const ch = yield* s.recv([1]); if (!ch) return out; out += ch; if (ch === '\n') return out; } },
      bind([a]) { bound = addr(a)[1]; if (dgram) net().udpBind(me(), bound); return null; },
      listen() { online(); net().listen(me(), bound); listening = true; return null; },
      accept: function* () {
        let c = null;
        yield* wait(() => (c = net().acceptFrom(me(), bound)) !== null, timeout ?? 1e9);
        if (!c) err(pi ? 'TimeoutError' : 'OSError', 'timed out');
        const peer = sock([2, 1]);
        peer.__attach(c);
        return tup([peer, tup([net().hosts.get(c.client)?.ip || '0.0.0.0', 40000 + Math.floor(Math.random() * 1000)])]);
      },
      __attach(c) { conn = c; server = true; },
      sendto([b, a]) { const [hst, port] = addr(a); net().udpSend(me(), hst, port, [...str(b)].map((c) => c.charCodeAt(0) & 255), bound); return str(b).length; },
      recvfrom: function* ([n]) {
        let p = null;
        yield* wait(() => (p = net().udpRecv(me(), bound)) !== null, timeout ?? 1e9);
        if (!p) err(pi ? 'TimeoutError' : 'OSError', 'timed out');
        return tup([String.fromCharCode(...p.data.slice(0, num(n, 1024))), tup([p.from, p.port])]);
      },
      close() { conn?.close(); if (listening) net().unlisten(me(), bound); return null; },
      makefile() { return s; },
      __enter__: () => s, __exit__: () => { s.close(); return false; },
    };
    return s;
  });
  const socket = {
    socket: sock, AF_INET: 2, AF_INET6: 10, SOCK_STREAM: 1, SOCK_DGRAM: 2, SOL_SOCKET: 1, SO_REUSEADDR: 4, IPPROTO_TCP: 6,
    getaddrinfo: ([hst, port]) => { needOnline(); const ip = net().resolve(str(hst)); if (!ip) err(pi ? 'OSError' : 'OSError', '-2 (name not known)'); return [tup([2, 1, 0, '', tup([ip, num(port)])])]; },
    gethostbyname: ([hst]) => { needOnline(); const ip = net().resolve(str(hst)); if (!ip) err('OSError', '[Errno -2] Name or service not known'); return ip; },
    gethostname: () => net().host(me(), label()).name,
    timeout: EXC.TimeoutError, error: EXC.OSError,
  };

  // ---------------------------------------------------------------- ntptime
  let ntpOffset = null;
  const ntptime = {
    host: 'pool.ntp.org',
    settime: function* () { needOnline(); if (!net().hasInternet(me())) err('OSError', '[Errno 110] ETIMEDOUT'); yield* sleepMs(40); ntpOffset = net().epoch; return null; },
    time: function* () { needOnline(); yield* sleepMs(40); return Math.floor((net().epoch + sim.t) / 1000) - 946684800; },
  };
  /** time.time() / localtime() after ntptime.settime(): the real date (simulated network time). */
  const clock = () => (ntpOffset !== null ? (ntpOffset + sim.t) / 1000 : null);

  return { network, requests, umqtt, paho: pahoMod, socket, ntptime, clock, online, fl, bytesOfText, textOfBytes };
}
