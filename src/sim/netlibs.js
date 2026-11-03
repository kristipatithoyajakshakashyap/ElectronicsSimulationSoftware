// Network libraries for the C++ interpreter, on the bench's simulated network (net.ts): WiFi (ESP32 WiFi.h,
// ESP8266WiFi.h, Pico W, UNO R4 WiFi), WiFiClient / WiFiServer / WiFiUDP, HTTPClient, WebServer, PubSubClient
// (MQTT), NTPClient, ESPmDNS and ArduinoJson. Calls that wait on the network (connect, GET, MQTT connect) block in
// simulated time like on the board. Nothing reaches the real internet.
import { CodeError } from '../lang/lexer.js';
import { WL, bytesOfText, textOfBytes } from './net.ts';

/** Boards with a radio. */
export function wifiCapable(sim) {
  const b = sim.board?.();
  const id = sim.mcu?.id || '';
  return /^esp/.test(id) || id === 'bcm2711' || id === 'bcm2712' || /pico-w|pico-wh|pico-2-w|uno-r4-wifi|nano-esp32|nano-rp2040|nano-33-iot|mkr.*wifi/.test(b?.type || '');
}

const S = (a) => (a == null ? '' : typeof a === 'object' && 'v' in a ? (a.v == null ? '' : typeof a.v === 'object' && a.v.__print ? a.v.__print() : String(a.v)) : String(a));
const N = (a) => Number(a?.v ?? a ?? 0);
const isFn = (a) => a && typeof a === 'object' && a.v && typeof a.v === 'object' && (a.v.constructor?.name === 'FnRef' || a.v.constructor?.name === 'Closure' || 'fn' in a.v);

class IPAddress {
  constructor(a = 0, b = 0, c = 0, d = 0) { this.o = typeof a === 'string' ? a.split('.').map(Number) : [a, b, c, d].map((x) => N(x)); }
  toString() { return this.o.join('.'); }
  __print() { return this.toString(); }
  __bool() { return this.o.some((x) => x); }
  __index(i) { return { get: () => this.o[i] ?? 0, set: (v) => { this.o[i] = +v; } }; }
}

// ------------------------------------------------------------------ ArduinoJson
const loc = (get, set) => ({ get, set });
const child = (parent, key) => loc(
  () => { const p = parent.get(); return p != null && typeof p === 'object' ? p[key] : undefined; },
  (v) => { let p = parent.get(); if (p == null || typeof p !== 'object') { p = typeof key === 'number' ? [] : {}; parent.set(p); } p[key] = v; },
);
const plain = (x) => (x instanceof JsonRef ? structuredClone(x.l.get() ?? null) : x instanceof JsonDocument ? structuredClone(x.root ?? null) : x);
/** A position inside a JSON document: doc["a"]["b"], doc["list"][0]. */
class JsonRef {
  constructor(l) { this.l = l; }
  __index(k) { return new JsonRef(child(this.l, k)); }
  /** The value for C++: a number / string / bool, or this reference for an object / array. */
  get() { const v = this.l.get(); return v != null && typeof v === 'object' ? this : v === null ? undefined : v; }
  set(x) { this.l.set(plain(x)); }
  as(type) {
    const v = this.l.get(), t = S(type);
    if (/String|char|const char/.test(t)) return v == null ? (t.includes('char') ? null : '') : typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (/bool/.test(t)) return !!v;
    if (/float|double/.test(t)) return Number(v) || 0;
    if (/int|long|short|byte|uint|size_t/.test(t)) return Math.trunc(Number(v) || 0);
    if (/JsonObject|JsonArray|JsonVariant/.test(t)) return this;
    return v ?? 0;
  }
  is(type) {
    const v = this.l.get(), t = S(type);
    if (/String|char/.test(t)) return typeof v === 'string';
    if (/bool/.test(t)) return typeof v === 'boolean';
    if (/float|double/.test(t)) return typeof v === 'number';
    if (/int|long|short|byte/.test(t)) return Number.isInteger(v);
    if (/JsonObject/.test(t)) return !!v && typeof v === 'object' && !Array.isArray(v);
    if (/JsonArray/.test(t)) return Array.isArray(v);
    return v != null;
  }
  to(type) { const t = S(type); this.l.set(/JsonArray/.test(t) ? [] : {}); return this; }
  isNull() { return this.l.get() == null; }
  size() { const v = this.l.get(); return Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : 0; }
  containsKey(k) { const v = this.l.get(); return !!v && typeof v === 'object' && S(k) in v; }
  remove(k) { const v = this.l.get(); if (Array.isArray(v)) v.splice(N(k), 1); else if (v && typeof v === 'object') delete v[S(k)]; }
  clear() { const v = this.l.get(); this.l.set(Array.isArray(v) ? [] : v && typeof v === 'object' ? {} : null); }
  /** list.add(3) / list.add<JsonObject>() (ArduinoJson 7) */
  add(x) {
    let v = this.l.get();
    if (!Array.isArray(v)) { v = []; this.l.set(v); }
    const t = typeof x?.v === 'string' && /^Json(Object|Array)$/.test(x.v) ? x.v : null;
    if (t) { v.push(t === 'JsonArray' ? [] : {}); return new JsonRef(child(this.l, v.length - 1)); }
    v.push(x?.t === 'o' ? plain(x.v) : x?.v);
    return true;
  }
  createNestedObject(k) { if (k === undefined) return this.add({ v: 'JsonObject', t: 's' }); const r = this.__index(S(k)); r.l.set({}); return r; }
  createNestedArray(k) { if (k === undefined) return this.add({ v: 'JsonArray', t: 's' }); const r = this.__index(S(k)); r.l.set([]); return r; }
  __print() { return JSON.stringify(this.l.get() ?? null); }
  __bool() { return this.l.get() != null; }
}
class JsonDocument extends JsonRef {
  constructor() { super(null); this.root = null; this.l = loc(() => this.root, (v) => { this.root = v; }); }
  overflowed() { return false; }
  memoryUsage() { return JSON.stringify(this.root ?? null).length; }
  shrinkToFit() {}
  garbageCollect() {}
}
class DeserializationError {
  constructor(code) { this.code_ = code; }
  __bool() { return this.code_ !== 'Ok'; }
  c_str() { return this.code_; }
  f_str() { return this.code_; }
  code() { return this.code_ === 'Ok' ? 0 : this.code_ === 'EmptyInput' ? 1 : this.code_ === 'IncompleteInput' ? 2 : this.code_ === 'InvalidInput' ? 3 : 4; }
  __print() { return this.code_; }
}

export function makeNetLibs(sim) {
  const net = () => sim.net;
  const me = () => sim.board?.()?.id || 'board';
  const wait = function* (test, ms) { const end = sim.t + ms; for (;;) { net().pump(); if (test() || sim.t >= end) return; yield { delay: 1 }; } };
  const needWifi = (line) => { if (!wifiCapable(sim)) throw new CodeError(`The ${sim.label || 'board'} has no WiFi radio. Use an ESP32, ESP8266, Pico W, UNO R4 WiFi or Raspberry Pi for network code.`, line ?? sim.interp?.line ?? 1, 1, 'Error'); };
  const host = () => net().host(me(), sim.label || 'board');
  const callback = function* (fn, args) { if (fn && sim.interp?.callBack) yield* sim.interp.callBack(fn, args); };

  // ---------------------------------------------------------------- WiFi
  let scan = [];
  const WiFi = {
    mode() { return true; },
    persistent() {}, setAutoReconnect() {}, setSleep() {}, setTxPower() {},
    setHostname(n) { host().name = S(n).toLowerCase(); return true; },
    getHostname() { return host().name; },
    hostname(n) { if (n !== undefined) host().name = S(n).toLowerCase(); return host().name; },
    begin(ssid, pass) {
      needWifi();
      if (ssid === undefined) { const h = host(); if (h.ssid) net().join(me(), sim.label, h.ssid, h.pass || ''); return WL.IDLE; }
      host().pass = S(pass);
      net().join(me(), sim.label, S(ssid), S(pass));
      return WL.IDLE;
    },
    status() { net().pump(); return net().status(me()); },
    isConnected() { return net().online(me()); },
    disconnect() { net().leave(me()); return true; },
    reconnect() { const h = host(); if (h.ssid) net().join(me(), sim.label, h.ssid, h.pass || ''); return true; },
    *waitForConnectResult(ms) { yield* wait(() => net().status(me()) !== WL.IDLE, ms ? N(ms) : 10000); return net().status(me()); },
    localIP() { return new IPAddress(net().hosts.get(me())?.ip || '0.0.0.0'); },
    gatewayIP() { return new IPAddress(net().online(me()) ? '192.168.1.1' : '0.0.0.0'); },
    subnetMask() { return new IPAddress('255.255.255.0'); },
    dnsIP() { return new IPAddress(net().online(me()) ? '192.168.1.1' : '0.0.0.0'); },
    macAddress() { return host().mac; },
    SSID(i) { if (i !== undefined) return scan[N(i)]?.ssid || ''; return net().online(me()) ? host().ssid : ''; },
    RSSI(i) { if (i !== undefined) return scan[N(i)]?.rssi || 0; return net().online(me()) ? host().rssi : 0; },
    encryptionType(i) { return scan[N(i)]?.pass ? 3 : 0; },
    *scanNetworks() { needWifi(); yield { delay: 1800 }; scan = net().aps(); net().packet({ src: sim.label, dst: '*', proto: 'WiFi', info: `scan: ${scan.length} network(s)` }); return scan.length; },
    scanDelete() { scan = []; },
    softAP(ssid) { needWifi(); const h = host(); h.state = 'connected'; h.ssid = S(ssid); h.ip = '192.168.4.1'; net().packet({ src: sim.label, dst: '*', proto: 'WiFi', info: `access point "${S(ssid)}" at 192.168.4.1` }); net().version++; return true; },
    softAPIP() { return new IPAddress('192.168.4.1'); },
    softAPgetStationNum() { return 0; },
    *hostByName(name, out) { yield { delay: 20 }; const ip = net().resolve(S(name)); if (out?.v instanceof IPAddress) out.v.o = (ip || '0.0.0.0').split('.').map(Number); return ip ? 1 : 0; },
    __bool() { return true; },
  };

  // ---------------------------------------------------------------- TCP client (a Stream)
  class WiFiClient {
    constructor(conn = null, server = false) { this.c = conn; this.server = server; this.timeout = 1000; }
    get inPipe() { return this.c ? (this.server ? this.c.toServer : this.c.toClient) : null; }
    *connect(h, port) {
      needWifi();
      let res = null;
      const target = h?.v instanceof IPAddress ? h.v.toString() : S(h);
      net().connect(me(), target, N(port), (c) => { res = c; });
      yield* wait(() => res !== null, 5000);
      if (res && typeof res === 'object') { this.c = res; this.server = false; return 1; }
      return 0;
    }
    connected() { net().pump(); return !!this.c && (this.c.open || this.inPipe.buf.length > 0) && !(this.inPipe.closed && !this.inPipe.buf.length) ? 1 : 0; }
    __bool() { return !!this.c && this.connected() === 1; }
    available() { net().pump(); return this.inPipe?.buf.length || 0; }
    read() { net().pump(); return this.inPipe ? this.inPipe.read() : -1; }
    peek() { net().pump(); return this.inPipe ? this.inPipe.peek() : -1; }
    send(s) { if (this.c) this.c.send(!this.server, bytesOfText(s)); return s.length; }
    print(x) { return this.send(S(x)); }
    println(x) { return this.send(`${x === undefined ? '' : S(x)}\r\n`); }
    write(x, n) { if (x?.t === 'a') return this.send(textOfBytes(x.v.value.slice(0, n ? N(n) : undefined))); return this.send(typeof x?.v === 'number' ? String.fromCharCode(x.v) : S(x)); }
    printf() { return 0; }
    flush() {}
    setTimeout(ms) { this.timeout = N(ms); }
    stop() { this.c?.close(); }
    *readStringUntil(term) {
      const t = typeof term?.v === 'number' ? term.v : S(term).charCodeAt(0);
      let out = '';
      const end = sim.t + this.timeout;
      for (;;) {
        net().pump();
        while (this.inPipe?.buf.length) { const b = this.inPipe.read(); if (b === t) return out; out += String.fromCharCode(b); }
        if (sim.t >= end || !this.c || this.inPipe.closed) return out;
        yield { delay: 1 };
      }
    }
    *readString() {
      let out = '';
      const end = sim.t + this.timeout;
      for (;;) {
        net().pump();
        while (this.inPipe?.buf.length) out += String.fromCharCode(this.inPipe.read());
        if (sim.t >= end || !this.c || this.inPipe.closed) return textOfBytes([...out].map((ch) => ch.charCodeAt(0)));
        yield { delay: 1 };
      }
    }
    remoteIP() { return new IPAddress(net().hosts.get(this.server ? this.c?.client : this.c?.server)?.ip || '0.0.0.0'); }
  }
  class WiFiServer {
    constructor(port = 80) { this.port = N(port); }
    begin() { needWifi(); net().listen(me(), this.port); }
    available() { net().pump(); const c = net().acceptFrom(me(), this.port); return new WiFiClient(c, true); }
    accept() { return this.available(); }
    stop() { net().unlisten(me(), this.port); }
  }
  class WiFiUDP {
    constructor() { this.port = 0; this.out = null; this.pkt = null; this.rd = 0; }
    begin(p) { this.port = N(p); net().udpBind(me(), this.port); return 1; }
    beginPacket(h, p) { this.out = { host: h?.v instanceof IPAddress ? h.v.toString() : S(h), port: N(p), data: [] }; if (!this.port) this.begin({ v: 40000 + Math.floor(Math.random() * 1000) }); return 1; }
    write(x, n) { if (!this.out) return 0; if (x?.t === 'a') { const d = x.v.value.slice(0, n ? N(n) : undefined); this.out.data.push(...d); return d.length; } const s = typeof x?.v === 'number' ? String.fromCharCode(x.v) : S(x); this.out.data.push(...bytesOfText(s)); return s.length; }
    print(x) { return this.write({ v: S(x), t: 's' }); }
    endPacket() { if (!this.out) return 0; const ok = net().udpSend(me(), this.out.host, this.out.port, this.out.data, this.port); this.out = null; return ok ? 1 : 0; }
    parsePacket() { net().pump(); this.pkt = net().udpRecv(me(), this.port); this.rd = 0; return this.pkt ? this.pkt.data.length : 0; }
    available() { return this.pkt ? this.pkt.data.length - this.rd : 0; }
    read(buf, n) {
      if (!this.pkt) return -1;
      if (buf?.t === 'a') { const k = Math.min(N(n) || buf.v.value.length, this.pkt.data.length - this.rd); for (let i = 0; i < k; i++) buf.v.value[i] = this.pkt.data[this.rd++]; return k; }
      return this.rd < this.pkt.data.length ? this.pkt.data[this.rd++] : -1;
    }
    remoteIP() { return new IPAddress(this.pkt?.from || '0.0.0.0'); }
    remotePort() { return this.pkt?.port || 0; }
    stop() {}
  }

  // ---------------------------------------------------------------- HTTPClient
  class HTTPClient {
    constructor() { this.url = ''; this.headers = {}; this.res = null; this.timeout = 5000; this.collect = []; }
    begin(a, b) { this.url = S(b !== undefined && a?.t === 'o' ? b : a); this.headers = {}; this.res = null; return true; }
    addHeader(k, v) { this.headers[S(k)] = S(v); }
    setTimeout(ms) { this.timeout = N(ms); }
    setConnectTimeout() {}
    setReuse() {}
    setFollowRedirects() {}
    setAuthorization(u, p) { this.headers.Authorization = `Basic ${btoa(`${S(u)}:${S(p)}`)}`; }
    collectHeaders(names) { this.collect = Array.isArray(names?.v?.value) ? names.v.value.map(String) : []; }
    *request(method, body = '') {
      needWifi();
      if (!net().online(me())) return -1;
      let r = null;
      net().http(me(), method, this.url, body, this.headers, (x) => { r = x; }, this.timeout);
      yield* wait(() => r !== null, this.timeout + 100);
      if (!r) return -11;
      if (typeof r === 'string') { this.res = null; this.err = r; return /timeout/.test(r) ? -11 : /resolve|refused/.test(r) ? -1 : -4; }
      this.res = r;
      return r.status;
    }
    *GET() { return yield* this.request('GET'); }
    *POST(b) { return yield* this.request('POST', S(b)); }
    *PUT(b) { return yield* this.request('PUT', S(b)); }
    *PATCH(b) { return yield* this.request('PATCH', S(b)); }
    *sendRequest(m, b) { return yield* this.request(S(m), b === undefined ? '' : S(b)); }
    getString() { return this.res?.body ?? ''; }
    getSize() { return this.res ? new TextEncoder().encode(this.res.body).length : -1; }
    header(n) { return this.res?.headers[S(n).toLowerCase()] ?? ''; }
    hasHeader(n) { return !!this.res && S(n).toLowerCase() in this.res.headers; }
    errorToString(code) { return { '-1': 'connection refused', '-4': 'not connected', '-11': 'read Timeout' }[String(N(code))] || this.err || 'error'; }
    end() { this.res = this.res; }
  }

  // ---------------------------------------------------------------- WebServer (ESP32 WebServer / ESP8266WebServer)
  const METHOD = { 0: 'ANY', 1: 'GET', 2: 'HEAD', 3: 'POST', 4: 'PUT', 5: 'PATCH', 6: 'DELETE', 7: 'OPTIONS' };
  class WebServer {
    constructor(port = 80) { this.port = N(port); this.routes = []; this.notFound = null; this.q = []; this.cur = null; this.outHeaders = {}; }
    on(path, a, b) { const fn = b !== undefined ? b : a; const m = b !== undefined ? METHOD[N(a)] || 'ANY' : 'ANY'; this.routes.push({ path: S(path), method: m, fn: fn?.v }); }
    onNotFound(fn) { this.notFound = fn?.v; }
    begin() { needWifi(); net().listen(me(), this.port, (req, reply) => { this.q.push({ req, reply }); }); }
    close() { net().unlisten(me(), this.port); }
    stop() { this.close(); }
    *handleClient() {
      net().pump();
      const job = this.q.shift();
      if (!job) return;
      this.cur = job; this.outHeaders = {};
      const r = this.routes.find((x) => x.path === job.req.path && (x.method === 'ANY' || x.method === job.req.method));
      const fn = r?.fn || this.notFound;
      if (fn) yield* callback(fn, []);
      if (this.cur === job) job.reply(fn ? { status: 500, headers: {}, body: 'The handler did not call server.send()' } : { status: 404, headers: {}, body: 'Not found' });
      this.cur = null;
    }
    send(code, type, body) {
      const job = this.cur;
      if (!job) return;
      job.reply({ status: N(code), headers: { 'Content-Type': type === undefined ? 'text/plain' : S(type), ...this.outHeaders }, body: body === undefined ? '' : S(body) });
      this.cur = null;
    }
    send_P(code, type, body) { this.send(code, type, body); }
    sendHeader(k, v) { this.outHeaders[S(k)] = S(v); }
    sendContent(s) { if (this.cur) this.cur.chunks = (this.cur.chunks || '') + S(s); }
    setContentLength() {}
    arg(name) {
      const req = this.cur?.req;
      if (!req) return '';
      if (typeof name?.v === 'number') return Object.values(this.args())[name.v] ?? '';
      const n = S(name);
      if (n === 'plain') return req.body;
      return this.args()[n] ?? '';
    }
    args() { const req = this.cur?.req; if (!req) return {}; const form = {}; if (/x-www-form-urlencoded/.test(req.headers['content-type'] || '')) for (const kv of req.body.split('&')) { const [k, v = ''] = kv.split('='); if (k) form[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); } return { ...req.query, ...form }; }
    argName(i) { return Object.keys(this.args())[N(i)] ?? ''; }
    hasArg(n) { return S(n) === 'plain' ? !!this.cur?.req.body : S(n) in this.args(); }
    uri() { return this.cur?.req.path ?? ''; }
    method() { const m = this.cur?.req.method; return +(Object.keys(METHOD).find((k) => METHOD[k] === m) || 1); }
    header(n) { return this.cur?.req.headers[S(n).toLowerCase()] ?? ''; }
    hasHeader(n) { return !!this.cur && S(n).toLowerCase() in this.cur.req.headers; }
    client() { return new WiFiClient(null, true); }
  }

  // ---------------------------------------------------------------- PubSubClient (MQTT)
  let mqttN = 0;
  class PubSubClient {
    constructor(client) { this.host = 'broker.local'; this.port = 1883; this.cb = null; this.inbox = []; this.id = null; this.st = -1; this.keep = 15; this.max = 256; void client; }
    setClient() { return this; }
    setServer(h, p) { this.host = h?.v instanceof IPAddress ? h.v.toString() : S(h); this.port = p === undefined ? 1883 : N(p); return this; }
    setCallback(fn) { this.cb = fn?.v; return this; }
    setKeepAlive(s) { this.keep = N(s); return this; }
    setBufferSize(n) { this.max = N(n); return true; }
    setSocketTimeout() { return this; }
    *connect(id, ...rest) {
      needWifi();
      const a = rest.map((x) => x);
      // connect(id) | connect(id, user, pass) | connect(id, willTopic, willQos, willRetain, willMessage) | connect(id, user, pass, willTopic, willQos, willRetain, willMessage)
      let will;
      if (a.length === 4) will = { topic: S(a[0]), payload: S(a[3]), retain: !!N(a[2]) };
      if (a.length >= 7) will = { topic: S(a[2]), payload: S(a[5]), retain: !!N(a[4]) };
      this.id = S(id) || `client-${++mqttN}`;
      let res = null;
      if (this.port !== 1883 && this.port !== 8883) { yield { delay: 30 }; this.st = -2; return false; }
      net().mqttConnect(me(), this.id, { keepalive: this.keep, will }, (topic, payload) => this.inbox.push({ topic, payload }), (ok) => { res = ok; }, this.host);
      yield* wait(() => res !== null, 5000);
      this.st = res ? 0 : -2;
      return !!res;
    }
    connected() { net().pump(); return !!this.id && net().mqttConnected(this.id); }
    state() { return this.connected() ? 0 : this.st === 0 ? -3 : this.st; }
    publish(topic, payload, a, b) {
      let p = S(payload), retain = false;
      if (payload?.t === 'a') p = textOfBytes(payload.v.value.slice(0, a !== undefined && typeof a.v === 'number' && b !== undefined ? N(a) : undefined));
      if (a !== undefined && (b === undefined || payload?.t !== 'a')) retain = !!N(b !== undefined ? b : a);
      if (p.length > this.max) return false;
      return this.id ? net().mqttPublish(this.id, S(topic), p, retain) : false;
    }
    subscribe(topic, qos) { return this.id ? net().mqttSubscribe(this.id, S(topic), N(qos)) : false; }
    unsubscribe(topic) { if (this.id) net().mqttUnsubscribe(this.id, S(topic)); return true; }
    *loop() {
      if (!this.id) return false;
      net().pump();
      net().mqttSeen(this.id);
      while (this.inbox.length) {
        const m = this.inbox.shift();
        const bytes = bytesOfText(m.payload);
        yield* callback(this.cb, [{ str: m.topic }, { bytes }, { int: bytes.length }]);
      }
      return net().mqttConnected(this.id);
    }
    disconnect() { if (this.id) net().mqttDisconnect(this.id); }
  }

  // ---------------------------------------------------------------- NTPClient / mDNS
  class NTPClient {
    constructor(udp, server = 'pool.ntp.org', offset = 0, interval = 60000) { this.server = typeof server === 'string' ? server : 'pool.ntp.org'; this.offset = typeof server === 'number' ? server : N(offset); this.synced = false; void udp; void interval; }
    begin() {}
    end() {}
    setTimeOffset(s) { this.offset = N(s); }
    setPoolServerName(s) { this.server = S(s); }
    *update() { if (!net().hasInternet(me())) return false; yield { delay: 30 }; this.synced = true; return true; }
    *forceUpdate() { return yield* this.update(); }
    isTimeSet() { return this.synced; }
    getEpochTime() { return this.synced ? Math.floor((net().epoch + sim.t) / 1000) + this.offset : Math.floor(sim.t / 1000) + this.offset; }
    getDay() { return new Date(this.getEpochTime() * 1000).getUTCDay(); }
    getHours() { return new Date(this.getEpochTime() * 1000).getUTCHours(); }
    getMinutes() { return new Date(this.getEpochTime() * 1000).getUTCMinutes(); }
    getSeconds() { return new Date(this.getEpochTime() * 1000).getUTCSeconds(); }
    getFormattedTime() { return new Date(this.getEpochTime() * 1000).toISOString().slice(11, 19); }
  }
  const MDNS = {
    begin(name) { needWifi(); host().name = S(name).toLowerCase(); net().packet({ src: sim.label, dst: '*', proto: 'DNS', info: `mDNS: ${host().name}.local` }); return true; },
    addService() { return true; }, end() {}, update() {},
  };

  // ---------------------------------------------------------------- JSON functions
  const toText = (x) => (x?.v instanceof JsonRef ? JSON.stringify(x.v.l.get() ?? null) : x?.v instanceof JsonDocument ? JSON.stringify(x.v.root ?? null) : 'null');
  const write = (dest, text) => {
    if (dest?.v && typeof dest.v.print === 'function') { dest.v.print({ v: text, t: 's' }); return text.length; }
    if (dest?.assign) { dest.assign(text); return text.length; }
    return text.length;
  };
  const pretty = (x) => JSON.stringify(JSON.parse(toText(x)), null, 2);
  const libFns = {
    serializeJson: (src, dest) => write(dest, toText(src)),
    serializeJsonPretty: (src, dest) => write(dest, pretty(src)),
    measureJson: (src) => toText(src).length,
    measureJsonPretty: (src) => pretty(src).length,
    deserializeJson: (doc, input, len) => {
      let text = input?.v && typeof input.v.readString === 'function' ? '' : S(input);
      if (input?.t === 'a') text = textOfBytes(input.v.value.slice(0, len ? N(len) : undefined));
      else if (len !== undefined && typeof input?.v === 'string') text = input.v.slice(0, N(len));
      const d = doc?.v;
      if (!(d instanceof JsonDocument)) return new DeserializationError('InvalidInput');
      if (!text.trim()) { d.root = null; return new DeserializationError('EmptyInput'); }
      try { d.root = JSON.parse(text); return new DeserializationError('Ok'); } catch { return new DeserializationError(/Unexpected end/.test(String(text)) ? 'IncompleteInput' : 'InvalidInput'); }
    },
  };

  return {
    classes: {
      WiFiClient: () => new WiFiClient(),
      WiFiClientSecure: () => Object.assign(new WiFiClient(), { setInsecure() {}, setCACert() {}, setCertificate() {}, setPrivateKey() {} }),
      WiFiServer: (p) => new WiFiServer(p),
      WiFiUDP: () => new WiFiUDP(),
      HTTPClient: () => new HTTPClient(),
      WebServer: (p) => new WebServer(p),
      ESP8266WebServer: (p) => new WebServer(p),
      PubSubClient: (c) => new PubSubClient(c),
      NTPClient: (...a) => new NTPClient(...a),
      IPAddress: (...a) => new IPAddress(...a),
      JsonDocument: () => new JsonDocument(),
      StaticJsonDocument: () => new JsonDocument(),
      DynamicJsonDocument: () => new JsonDocument(),
      JsonObject: () => new JsonDocument(),
      JsonArray: () => new JsonDocument(),
      JsonVariant: () => new JsonDocument(),
      DeserializationError: () => new DeserializationError('Ok'),
    },
    objects: { WiFi, MDNS },
    libFns,
    constants: {
      WL_IDLE_STATUS: 0, WL_NO_SSID_AVAIL: 1, WL_SCAN_COMPLETED: 2, WL_CONNECTED: 3, WL_CONNECT_FAILED: 4, WL_CONNECTION_LOST: 5, WL_DISCONNECTED: 6,
      WIFI_OFF: 0, WIFI_STA: 1, WIFI_AP: 2, WIFI_AP_STA: 3, WIFI_POWER_19_5dBm: 78,
      HTTP_ANY: 0, HTTP_GET: 1, HTTP_HEAD: 2, HTTP_POST: 3, HTTP_PUT: 4, HTTP_PATCH: 5, HTTP_DELETE: 6, HTTP_OPTIONS: 7,
      HTTP_CODE_OK: 200, HTTP_CODE_CREATED: 201, HTTP_CODE_NO_CONTENT: 204, HTTP_CODE_MOVED_PERMANENTLY: 301, HTTP_CODE_FOUND: 302, HTTP_CODE_BAD_REQUEST: 400, HTTP_CODE_UNAUTHORIZED: 401, HTTP_CODE_FORBIDDEN: 403, HTTP_CODE_NOT_FOUND: 404, HTTP_CODE_INTERNAL_SERVER_ERROR: 500,
      HTTPC_ERROR_CONNECTION_REFUSED: -1, HTTPC_ERROR_NOT_CONNECTED: -4, HTTPC_ERROR_READ_TIMEOUT: -11,
      MQTT_CONNECTION_TIMEOUT: -4, MQTT_CONNECTION_LOST: -3, MQTT_CONNECT_FAILED: -2, MQTT_DISCONNECTED: -1, MQTT_CONNECTED: 0,
    },
  };
}
