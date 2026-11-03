// The simulated network of the bench: WiFi access points, DHCP, DNS (incl. mDNS *.local names), TCP connections,
// UDP datagrams, HTTP (boards' web servers and built-in "internet" services), and an MQTT broker. Everything is
// simulated inside the app: nothing reaches the real network. Messages are delivered after a small latency in
// simulated time, so code that waits for replies behaves as on a real board. One Net lives on the main simulator
// and serves every board (ESP32, Pico W, Raspberry Pi …) plus the app's own clients (IoT dashboard, browser).

export interface AccessPoint { ssid: string; pass: string; internet: boolean; rssi: number }
export interface NetConfig { aps?: AccessPoint[] }
export interface Packet { t: number; src: string; dst: string; proto: 'WiFi' | 'DHCP' | 'DNS' | 'TCP' | 'UDP' | 'HTTP' | 'MQTT'; info: string }
export interface HttpReq { method: string; path: string; query: Record<string, string>; headers: Record<string, string>; body: string; from: string; host: string; port: number }
export interface HttpRes { status: number; headers: Record<string, string>; body: string }
export interface Host {
  id: string; label: string; ip: string; name: string; mac: string;
  /** WiFi: connecting / connected / failed; app clients are always connected. */
  state: 'idle' | 'connecting' | 'connected' | 'failed' | 'nossid';
  ssid: string; since: number; rssi: number; kind: 'board' | 'app' | 'internet';
}
type Later = { at: number; fn: () => void };

export const WL = { IDLE: 0, NO_SSID: 1, SCAN_DONE: 2, CONNECTED: 3, CONNECT_FAILED: 4, CONNECTION_LOST: 5, DISCONNECTED: 6 } as const;
export const DEFAULT_AP: AccessPoint = { ssid: 'OpenBench-WiFi', pass: 'openbench', internet: true, rssi: -48 };

/** A byte stream one way (latency applied by the Net). */
export class Pipe {
  buf: number[] = [];
  closed = false;
  available() { return this.buf.length; }
  read() { return this.buf.length ? this.buf.shift()! : -1; }
  peek() { return this.buf.length ? this.buf[0] : -1; }
}
/** One TCP connection; `a` is what the client receives, `b` what the server receives. */
export class TcpConn {
  toClient = new Pipe();
  toServer = new Pipe();
  open = true;
  net: Net; client: string; server: string; port: number;
  constructor(net: Net, client: string, server: string, port: number) { this.net = net; this.client = client; this.server = server; this.port = port; }
  /** Bytes from one side to the other, delivered after the link latency. */
  send(fromClient: boolean, bytes: number[]) {
    if (!this.open || !bytes.length) return;
    const pipe = fromClient ? this.toServer : this.toClient;
    this.net.later(this.net.latency(), () => { pipe.buf.push(...bytes); this.onData?.(fromClient); });
  }
  close() {
    if (!this.open) return;
    this.open = false;
    this.net.later(this.net.latency(), () => { this.toClient.closed = true; this.toServer.closed = true; });
  }
  onData?: (fromClient: boolean) => void;
}

interface Listener { port: number; host: string; accept: TcpConn[]; http?: (req: HttpReq, reply: (r: HttpRes) => void) => void }
interface MqttSession {
  id: string; host: string; subs: Map<string, number>; will?: { topic: string; payload: string; retain: boolean };
  keepalive: number; lastSeen: number; connected: boolean;
  deliver: (topic: string, payload: string, retained: boolean) => void;
}

const enc = (s: string) => [...new TextEncoder().encode(s)];
const dec = (b: number[]) => new TextDecoder().decode(new Uint8Array(b));
export const bytesOfText = enc;
export const textOfBytes = dec;

/** MQTT topic filter match (+ one level, # the rest). */
export function topicMatch(filter: string, topic: string) {
  const f = filter.split('/'), t = topic.split('/');
  for (let i = 0; i < f.length; i++) {
    if (f[i] === '#') return i === f.length - 1 && !(i === 0 && t[0]?.startsWith('$'));
    if (i >= t.length) return false;
    if (f[i] === '+') { if (i === 0 && t[0].startsWith('$')) return false; continue; }
    if (f[i] !== t[i]) return false;
  }
  return f.length === t.length;
}

export function parseUrl(url: string) {
  const m = /^(?:(https?):\/\/)?([^/:?#]+)(?::(\d+))?([^?#]*)(?:\?([^#]*))?/.exec(url.trim());
  if (!m) return null;
  const query: Record<string, string> = {};
  for (const kv of (m[5] || '').split('&')) { if (!kv) continue; const [k, v = ''] = kv.split('='); query[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); }
  return { scheme: m[1] || 'http', host: m[2].toLowerCase(), port: m[3] ? +m[3] : m[1] === 'https' ? 443 : 80, path: m[4] || '/', search: m[5] || '', query };
}

export class Net {
  hosts = new Map<string, Host>();
  log: Packet[] = [];
  version = 0;
  private queue: Later[] = [];
  private listeners = new Map<string, Listener>();   // "ip:port"
  private udp = new Map<string, { buf: { from: string; port: number; data: number[] }[] }>();
  private nextIp = 100;
  /** MQTT broker state. */
  sessions = new Map<string, MqttSession>();
  retained = new Map<string, string>();
  topics = new Map<string, { payload: string; t: number; count: number; retained: boolean }>();
  /** Numeric history per topic (for dashboard charts): [t, value], the last 400. */
  history = new Map<string, [number, number][]>();
  /** Requests received by the webhook inbox (built-in internet service). */
  inbox: { t: number; method: string; url: string; body: string }[] = [];
  /** Wall-clock date at simulated time 0 (NTP / time APIs). */
  epoch = Date.now();
  now: () => number;
  config: () => NetConfig;
  env: () => { temperature?: number };
  constructor(now: () => number, config: () => NetConfig, env: () => { temperature?: number } = () => ({})) { this.now = now; this.config = config; this.env = env; }

  // ---------------------------------------------------------------- time
  later(ms: number, fn: () => void) { this.queue.push({ at: this.now() + ms, fn }); }
  latency() { return 3 + Math.random() * 4; }
  /** Deliver everything due by now (called before every read and once per simulation step). */
  pump() {
    const t = this.now();
    for (let guard = 0; guard < 10000 && this.queue.length; guard++) {
      let i = -1, best = Infinity;
      for (let k = 0; k < this.queue.length; k++) if (this.queue[k].at <= t && this.queue[k].at < best) { best = this.queue[k].at; i = k; }
      if (i < 0) break;
      const [q] = this.queue.splice(i, 1);
      q.fn();
    }
    // MQTT keepalive: a client that stopped calling loop() for 1.5 × keepalive is gone (its last will is sent).
    for (const s of this.sessions.values()) if (s.connected && s.keepalive && t - s.lastSeen > s.keepalive * 1500) this.mqttDrop(s, true);
  }
  packet(p: Omit<Packet, 't'>) {
    this.log.push({ t: this.now(), ...p });
    if (this.log.length > 2000) this.log.splice(0, 500);
    this.version++;
  }
  reset() {
    this.hosts.clear(); this.log = []; this.queue = []; this.listeners.clear(); this.udp.clear(); this.sessions.clear();
    this.retained.clear(); this.topics.clear(); this.history.clear(); this.inbox = []; this.nextIp = 100; this.epoch = Date.now(); this.version++;
  }

  // ---------------------------------------------------------------- WiFi / DHCP / DNS
  aps(): AccessPoint[] { const a = this.config()?.aps; return a?.length ? a : [DEFAULT_AP]; }
  host(id: string, label = id, kind: Host['kind'] = 'board'): Host {
    let h = this.hosts.get(id);
    if (!h) {
      const n = this.hosts.size + 1;
      h = { id, label, ip: '0.0.0.0', name: `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'device'}`, mac: `24:6F:28:${[n >> 8, n & 255, 0x5a].map((x) => x.toString(16).padStart(2, '0').toUpperCase()).join(':')}`, state: 'idle', ssid: '', since: 0, rssi: 0, kind };
      if (kind === 'app') { h.state = 'connected'; h.ip = `192.168.1.${this.nextIp++}`; }
      this.hosts.set(id, h);
      this.version++;
    }
    return h;
  }
  /** WiFi.begin(ssid, pass): associates after ~1.5 s (or fails: wrong password / no such network). */
  join(id: string, label: string, ssid: string, pass: string) {
    const h = this.host(id, label);
    const ap = this.aps().find((a) => a.ssid === ssid);
    h.ssid = ssid; h.state = 'connecting'; h.since = this.now(); h.ip = '0.0.0.0';
    this.packet({ src: h.label, dst: ssid || '(none)', proto: 'WiFi', info: `association request to "${ssid}"` });
    const wait = 1200 + Math.random() * 900;
    this.later(wait, () => {
      if (h.state !== 'connecting' || h.ssid !== ssid) return;
      if (!ap) { h.state = 'nossid'; this.packet({ src: ssid, dst: h.label, proto: 'WiFi', info: 'no network with this name (SSID)' }); return; }
      if (ap.pass && ap.pass !== pass) { h.state = 'failed'; this.packet({ src: ssid, dst: h.label, proto: 'WiFi', info: 'authentication failed (wrong password)' }); return; }
      h.state = 'connected'; h.rssi = ap.rssi + Math.round(Math.random() * 6 - 3);
      if (h.ip === '0.0.0.0') h.ip = `192.168.1.${this.nextIp++}`;
      this.packet({ src: 'router', dst: h.label, proto: 'DHCP', info: `lease ${h.ip} (gateway 192.168.1.1)` });
      this.version++;
    });
  }
  /** A device that is on the network from boot (Raspberry Pi: WiFi / Ethernet set up in its OS). */
  wired(id: string, label: string) {
    const h = this.host(id, label);
    if (h.state === 'connected') return h;
    const ap = this.aps()[0];
    h.state = 'connected'; h.ssid = ap.ssid; h.rssi = ap.rssi; h.since = this.now();
    if (h.ip === '0.0.0.0') h.ip = `192.168.1.${this.nextIp++}`;
    this.packet({ src: 'router', dst: h.label, proto: 'DHCP', info: `lease ${h.ip}` });
    this.version++;
    return h;
  }
  leave(id: string) { const h = this.hosts.get(id); if (h) { h.state = 'idle'; h.ip = '0.0.0.0'; this.version++; } }
  status(id: string): number {
    const h = this.hosts.get(id);
    if (!h) return WL.IDLE;
    return h.state === 'connected' ? WL.CONNECTED : h.state === 'failed' ? WL.CONNECT_FAILED : h.state === 'nossid' ? WL.NO_SSID : h.state === 'connecting' ? WL.IDLE : WL.DISCONNECTED;
  }
  online(id: string) { return this.hosts.get(id)?.state === 'connected'; }
  /** Name or dotted IP -> IP; '' when unknown. Board names: their hostname, hostname.local, mDNS names. */
  resolve(name: string): string {
    const n = name.toLowerCase().replace(/\.$/, '');
    if (/^\d+\.\d+\.\d+\.\d+$/.test(n)) return n;
    for (const h of this.hosts.values()) if (h.state === 'connected' && (h.name === n || `${h.name}.local` === n)) return h.ip;
    if (INTERNET[n] || n === 'localhost') return INTERNET[n]?.ip || '127.0.0.1';
    if (n === 'broker.local' || n === 'test.mosquitto.org' || n === 'broker.hivemq.com' || n === 'broker.emqx.io' || n === 'mqtt') return BROKER_IP;
    return '';
  }
  hostByIp(ip: string) { for (const h of this.hosts.values()) if (h.ip === ip && h.state === 'connected') return h; return null; }
  hasInternet(id: string) { const h = this.hosts.get(id); return !!h && h.state === 'connected' && (h.kind === 'app' || !!this.aps().find((a) => a.ssid === h.ssid)?.internet); }

  // ---------------------------------------------------------------- TCP
  listen(hostId: string, port: number, http?: Listener['http']) {
    const h = this.hosts.get(hostId);
    const key = `${hostId}:${port}`;
    const l: Listener = { port, host: hostId, accept: [], http };
    this.listeners.set(key, l);
    if (h) this.packet({ src: h.label, dst: '*', proto: 'TCP', info: `listening on port ${port}${http ? ' (HTTP)' : ''}` });
    return l;
  }
  unlisten(hostId: string, port: number) { this.listeners.delete(`${hostId}:${port}`); }
  private listenerAt(ip: string, port: number) {
    const h = this.hostByIp(ip);
    return h ? this.listeners.get(`${h.id}:${port}`) || null : null;
  }
  /**
   * Open a TCP connection. Resolves (in simulated time) to the connection, or to an error text. HTTP targets (a
   * board's web server, a built-in internet service) get a bridge that parses the request bytes and writes the reply.
   */
  connect(fromId: string, hostName: string, port: number, done: (c: TcpConn | string) => void) {
    const from = this.hosts.get(fromId);
    if (!from || from.state !== 'connected') { this.later(1, () => done('not connected to WiFi')); return; }
    const ip = this.resolve(hostName);
    if (!ip) { this.packet({ src: from.label, dst: 'DNS', proto: 'DNS', info: `${hostName}: not found` }); this.later(20, () => done(`cannot resolve "${hostName}"`)); return; }
    if (hostName !== ip) this.packet({ src: from.label, dst: 'DNS', proto: 'DNS', info: `${hostName} → ${ip}` });
    const svc = INTERNET_BY_IP[ip];
    if (svc && !this.hasInternet(fromId)) { this.later(3000, () => done('no internet on this network')); return; }
    this.later(this.latency() * 2, () => {
      const target = this.hostByIp(ip);
      const l = svc ? null : this.listenerAt(ip, port);
      if (!svc && !l) { this.packet({ src: from.label, dst: `${ip}:${port}`, proto: 'TCP', info: 'connection refused' }); done('connection refused'); return; }
      const c = new TcpConn(this, fromId, target?.id || svc!.name, port);
      this.packet({ src: from.label, dst: `${target?.label || svc!.name}:${port}`, proto: 'TCP', info: 'connected' });
      if (svc || l?.http) this.httpBridge(c, from.label, (req, reply) => (svc ? svc.handle(req, this, reply) : l!.http!(req, reply)), svc?.name || target?.name || ip, port);
      else l!.accept.push(c);
      done(c);
    });
  }
  /** Raw TCP server: next pending connection (WiFiServer.available()). */
  acceptFrom(hostId: string, port: number) { return this.listeners.get(`${hostId}:${port}`)?.accept.shift() || null; }

  /** Parse HTTP/1.1 requests arriving on a connection, answer each, close after (Connection: close). */
  private httpBridge(c: TcpConn, fromLabel: string, handle: NonNullable<Listener['http']>, hostName: string, port: number) {
    let raw: number[] = [];
    c.onData = (fromClient) => {
      if (!fromClient) return;
      raw = raw.concat(c.toServer.buf.splice(0));
      const text = dec(raw);
      const he = text.indexOf('\r\n\r\n') >= 0 ? text.indexOf('\r\n\r\n') : text.indexOf('\n\n');
      if (he < 0) return;
      const head = text.slice(0, he).split(/\r?\n/);
      const [method = 'GET', target = '/'] = head[0].split(' ');
      const headers: Record<string, string> = {};
      for (const l of head.slice(1)) { const i = l.indexOf(':'); if (i > 0) headers[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim(); }
      const sep = text.slice(he).startsWith('\r\n\r\n') ? 4 : 2;
      const body = text.slice(he + sep);
      const len = +(headers['content-length'] || 0);
      if (body.length < len) return;
      raw = [];
      const u = parseUrl(`http://${hostName}${target}`)!;
      const req: HttpReq = { method: method.toUpperCase(), path: u.path, query: u.query, headers, body: body.slice(0, len || undefined), from: fromLabel, host: headers.host || hostName, port };
      this.packet({ src: fromLabel, dst: hostName, proto: 'HTTP', info: `${req.method} ${target}` });
      handle(req, (res) => {
        const reason = STATUS[res.status] || '';
        const h = { 'Content-Type': 'text/plain', ...res.headers, 'Content-Length': String(enc(res.body).length), Connection: 'close' };
        const out = `HTTP/1.1 ${res.status} ${reason}\r\n${Object.entries(h).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n${res.body}`;
        this.packet({ src: hostName, dst: fromLabel, proto: 'HTTP', info: `${res.status} ${reason} (${res.body.length} bytes)` });
        c.send(false, enc(out));
        this.later(this.latency() + 1, () => c.close());
      });
    };
  }

  /**
   * A whole HTTP exchange for clients that work on requests (HTTPClient, urequests, requests, the in-app
   * browser): connect, send, read the reply. `done` gets the response or an error text.
   */
  http(fromId: string, method: string, url: string, body: string, headers: Record<string, string>, done: (r: HttpRes | string) => void, timeoutMs = 5000) {
    const u = parseUrl(url);
    if (!u) { this.later(1, () => done('bad URL')); return; }
    if (u.scheme === 'https') headers = { ...headers, 'X-Simulated-TLS': '1' };
    let finished = false;
    const finish = (r: HttpRes | string) => { if (!finished) { finished = true; done(r); } };
    this.later(timeoutMs, () => finish('read timeout'));
    this.connect(fromId, u.host, u.port, (c) => {
      if (typeof c === 'string') { finish(c); return; }
      const hdr = { Host: u.host, 'User-Agent': 'OpenBench', Connection: 'close', ...headers, ...(body ? { 'Content-Length': String(enc(body).length) } : {}) };
      c.send(true, enc(`${method} ${u.path}${u.search ? `?${u.search}` : ''} HTTP/1.1\r\n${Object.entries(hdr).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n${body}`));
      let raw: number[] = [];
      const read = () => {
        raw = raw.concat(c.toClient.buf.splice(0));
        if (!c.toClient.closed) { this.later(2, read); return; }
        const text = dec(raw);
        const he = text.indexOf('\r\n\r\n');
        if (he < 0) { finish('bad reply'); return; }
        const lines = text.slice(0, he).split('\r\n');
        const status = +(lines[0].split(' ')[1] || 0);
        const hs: Record<string, string> = {};
        for (const l of lines.slice(1)) { const i = l.indexOf(':'); if (i > 0) hs[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim(); }
        finish({ status, headers: hs, body: text.slice(he + 4) });
      };
      this.later(2, read);
    });
  }

  // ---------------------------------------------------------------- UDP
  udpBind(hostId: string, port: number) { this.udp.set(`${hostId}:${port}`, { buf: [] }); }
  udpSend(fromId: string, toHost: string, port: number, data: number[], fromPort = 0) {
    const from = this.hosts.get(fromId);
    if (!from || from.state !== 'connected') return false;
    const ip = this.resolve(toHost);
    if (!ip) return false;
    this.packet({ src: from.label, dst: `${toHost}:${port}`, proto: 'UDP', info: `${data.length} bytes` });
    // NTP (port 123) on a time server: answer with the current time.
    if (port === 123 && INTERNET_BY_IP[ip]) {
      if (!this.hasInternet(fromId)) return true;
      this.later(this.latency() * 3, () => { const box = this.udp.get(`${fromId}:${fromPort}`); if (box) box.buf.push({ from: ip, port: 123, data: ntpReply(this.epoch + this.now()) }); });
      return true;
    }
    const dst = this.hostByIp(ip);
    if (dst) this.later(this.latency(), () => this.udp.get(`${dst.id}:${port}`)?.buf.push({ from: from.ip, port: fromPort, data }));
    return true;
  }
  udpRecv(hostId: string, port: number) { return this.udp.get(`${hostId}:${port}`)?.buf.shift() || null; }

  // ---------------------------------------------------------------- MQTT broker (MQTT 3.1.1 semantics)
  mqttConnect(fromId: string, clientId: string, opts: { keepalive?: number; will?: MqttSession['will']; clean?: boolean }, deliver: MqttSession['deliver'], done: (ok: boolean, why?: string) => void, brokerHost = 'broker.local') {
    const from = this.hosts.get(fromId);
    if (!from || from.state !== 'connected') { this.later(1, () => done(false, 'not connected to WiFi')); return; }
    const ip = this.resolve(brokerHost);
    if (ip !== BROKER_IP) { const h = this.hostByIp(ip); this.later(30, () => done(false, h ? 'connection refused (no MQTT broker on that device)' : `cannot resolve "${brokerHost}"`)); return; }
    if (brokerHost !== 'broker.local' && brokerHost !== 'mqtt' && !this.hasInternet(fromId)) { this.later(3000, () => done(false, 'no internet on this network')); return; }
    this.later(this.latency() * 2, () => {
      const old = this.sessions.get(clientId);
      if (old?.connected) this.mqttDrop(old, false);   // same client id: the older connection is closed (as brokers do)
      const s: MqttSession = { id: clientId, host: fromId, subs: opts.clean === false && old ? old.subs : new Map(), will: opts.will, keepalive: opts.keepalive ?? 15, lastSeen: this.now(), connected: true, deliver };
      this.sessions.set(clientId, s);
      this.packet({ src: from.label, dst: 'broker', proto: 'MQTT', info: `CONNECT ${clientId}` });
      done(true);
    });
  }
  mqttSeen(clientId: string) { const s = this.sessions.get(clientId); if (s?.connected) s.lastSeen = this.now(); }
  mqttConnected(clientId: string) { return !!this.sessions.get(clientId)?.connected; }
  mqttSubscribe(clientId: string, filter: string, qos = 0) {
    const s = this.sessions.get(clientId);
    if (!s?.connected) return false;
    s.subs.set(filter, qos);
    this.packet({ src: this.hosts.get(s.host)?.label || clientId, dst: 'broker', proto: 'MQTT', info: `SUBSCRIBE ${filter}` });
    // Retained messages on matching topics are sent right away.
    for (const [topic, payload] of this.retained) if (topicMatch(filter, topic)) this.later(this.latency(), () => s.connected && s.deliver(topic, payload, true));
    return true;
  }
  mqttUnsubscribe(clientId: string, filter: string) { this.sessions.get(clientId)?.subs.delete(filter); }
  mqttPublish(clientId: string, topic: string, payload: string, retain = false) {
    const s = this.sessions.get(clientId);
    if (!s?.connected || !topic || /[+#]/.test(topic)) return false;
    s.lastSeen = this.now();
    this.publishBroker(topic, payload, retain, this.hosts.get(s.host)?.label || clientId);
    return true;
  }
  /** Publish from the app (IoT dashboard, MQTT explorer): no session needed. */
  publishFrom(src: string, topic: string, payload: string, retain = false) { if (topic && !/[+#]/.test(topic)) this.publishBroker(topic, payload, retain, src); }
  private publishBroker(topic: string, payload: string, retain: boolean, src: string) {
    this.packet({ src, dst: 'broker', proto: 'MQTT', info: `PUBLISH ${topic} ${payload.length > 40 ? `${payload.slice(0, 40)}…` : payload}${retain ? ' (retained)' : ''}` });
    const tp = this.topics.get(topic);
    this.topics.set(topic, { payload, t: this.now(), count: (tp?.count || 0) + 1, retained: retain || !!tp?.retained });
    const num = Number.parseFloat(payload);
    if (Number.isFinite(num)) { const h = this.history.get(topic) || []; h.push([this.now(), num]); if (h.length > 400) h.splice(0, h.length - 400); this.history.set(topic, h); }
    if (retain) { if (payload === '') this.retained.delete(topic); else this.retained.set(topic, payload); }
    for (const s of this.sessions.values()) {
      if (!s.connected) continue;
      for (const f of s.subs.keys()) if (topicMatch(f, topic)) { this.later(this.latency(), () => s.connected && s.deliver(topic, payload, false)); break; }
    }
    this.version++;
  }
  mqttDisconnect(clientId: string) { const s = this.sessions.get(clientId); if (s) this.mqttDrop(s, false); }
  /** A client went away; an unexpected drop sends its last will. */
  private mqttDrop(s: MqttSession, unexpected: boolean) {
    s.connected = false;
    this.packet({ src: this.hosts.get(s.host)?.label || s.id, dst: 'broker', proto: 'MQTT', info: unexpected ? `${s.id} timed out (keepalive)` : `DISCONNECT ${s.id}` });
    if (unexpected && s.will) this.publishBroker(s.will.topic, s.will.payload, s.will.retain, `${s.id} (last will)`);
  }
  /** A board stopped (program ended, power off): its connections drop, wills fire. */
  dropHost(id: string) {
    for (const s of this.sessions.values()) if (s.host === id && s.connected) this.mqttDrop(s, true);
    for (const [k] of this.listeners) if (k.startsWith(`${id}:`)) this.listeners.delete(k);
    this.leave(id);
  }
}

export const BROKER_IP = '192.168.1.2';
const STATUS: Record<number, string> = { 200: 'OK', 201: 'Created', 204: 'No Content', 301: 'Moved Permanently', 302: 'Found', 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 429: 'Too Many Requests', 500: 'Internal Server Error', 503: 'Service Unavailable' };
const json = (o: any, status = 200): HttpRes => ({ status, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });

/** NTP reply: a 48-byte packet with the transmit timestamp (seconds since 1900) in bytes 40–43. */
function ntpReply(ms: number) {
  const b = new Array(48).fill(0);
  b[0] = 0x24; b[1] = 2;
  const secs = Math.floor(ms / 1000) + 2208988800;
  b[40] = (secs >>> 24) & 255; b[41] = (secs >>> 16) & 255; b[42] = (secs >>> 8) & 255; b[43] = secs & 255;
  return b;
}

/**
 * Built-in "internet" services, all simulated and deterministic. Names that tutorials use (worldtimeapi.org,
 * httpbin.org, api.thingspeak.com) answer here so example code runs unchanged; the docs say they are simulated.
 */
interface Service { name: string; ip: string; handle: (req: HttpReq, net: Net, reply: (r: HttpRes) => void) => void }
const svc = (name: string, ip: string, handle: Service['handle']): Service => ({ name, ip, handle });
const SERVICES: Service[] = [
  svc('api.weather.sim', '203.0.113.10', (req, net, reply) => {
    const t = net.now() / 1000, city = req.query.city || req.query.q || 'OpenBench City';
    const base = net.env().temperature ?? 24;
    reply(json({ city, temperature: +(base + 3 * Math.sin(t / 60)).toFixed(1), humidity: Math.round(55 + 10 * Math.sin(t / 90)), wind: +(3 + 2 * Math.sin(t / 30)).toFixed(1), condition: Math.sin(t / 120) > 0.3 ? 'cloudy' : 'clear', simulated: true }));
  }),
  svc('worldtimeapi.org', '203.0.113.11', (req, net, reply) => {
    const d = new Date(net.epoch + net.now());
    reply(json({ datetime: d.toISOString(), unixtime: Math.floor(d.getTime() / 1000), timezone: req.path.split('/').slice(3).join('/') || 'Etc/UTC', utc_offset: '+00:00' }));
  }),
  svc('pool.ntp.org', '203.0.113.12', (_req, _net, reply) => reply({ status: 400, headers: {}, body: 'NTP uses UDP port 123' })),
  svc('time.nist.gov', '203.0.113.13', (_req, _net, reply) => reply({ status: 400, headers: {}, body: 'NTP uses UDP port 123' })),
  svc('httpbin.org', '203.0.113.14', (req, net, reply) => {
    const m = /^\/status\/(\d+)/.exec(req.path);
    if (m) { reply({ status: +m[1], headers: {}, body: '' }); return; }
    const d = /^\/delay\/(\d+)/.exec(req.path);
    const echo = () => json({ args: req.query, headers: req.headers, origin: req.from, url: `http://httpbin.org${req.path}`, ...(req.method !== 'GET' ? { data: req.body, json: (() => { try { return JSON.parse(req.body); } catch { return null; } })() } : {}) });
    if (d) { net.later(Math.min(10, +d[1]) * 1000, () => reply(echo())); return; }
    if (req.path === '/ip') { reply(json({ origin: '198.51.100.7' })); return; }
    reply(echo());
  }),
  svc('api.thingspeak.com', '203.0.113.15', (req, net, reply) => {
    net.inbox.push({ t: net.now(), method: req.method, url: `api.thingspeak.com${req.path}`, body: req.body || JSON.stringify(req.query) });
    reply({ status: 200, headers: {}, body: String(net.inbox.length) });
  }),
  svc('webhook.sim', '203.0.113.16', (req, net, reply) => {
    net.inbox.push({ t: net.now(), method: req.method, url: `webhook.sim${req.path}`, body: req.body || JSON.stringify(req.query) });
    reply(json({ ok: true, received: net.inbox.length }));
  }),
  svc('example.com', '203.0.113.17', (_req, _net, reply) => reply({ status: 200, headers: { 'Content-Type': 'text/html' }, body: '<!doctype html><html><head><title>Example Domain</title></head><body><h1>Example Domain</h1><p>A page on the simulated internet.</p></body></html>' })),
];
const INTERNET: Record<string, Service> = Object.fromEntries(SERVICES.map((s) => [s.name, s]));
INTERNET['www.example.com'] = INTERNET['example.com'];
INTERNET['api.open-meteo.com'] = INTERNET['api.weather.sim'];
const INTERNET_BY_IP: Record<string, Service> = Object.fromEntries(SERVICES.map((s) => [s.ip, s]));
export const SERVICE_NAMES = SERVICES.map((s) => s.name);
