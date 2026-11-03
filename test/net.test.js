// The simulated network: WiFi join, HTTP to a built-in service and to another board's WebServer, MQTT between
// boards (wildcards, retained, last will), ArduinoJson, all from real Arduino sketches on the interpreter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Interpreter, formatNumber } from '../src/lang/interpreter.js';
import { Net, topicMatch } from '../src/sim/net.ts';
import { makeNetLibs } from '../src/sim/netlibs.js';

/** A bench of boards on one network, run in 1 ms steps of shared time. */
function bench() {
  const clock = { t: 0 };
  const net = new Net(() => clock.t, () => ({}));
  const boards = [];
  const add = (id, src, type = 'esp32-devkit', mcu = 'esp32') => {
    const b = { id, out: '', t: 0, wake: 0 };
    const sim = { get t() { return clock.t; }, net, label: id, mcu: { id: mcu }, board: () => ({ id, type }), interp: null };
    const libs = makeNetLibs(sim);
    const print = (a, nl) => { const x = a[0]; b.out += (x === undefined ? '' : typeof x.v === 'string' ? x.v : x.v && typeof x.v === 'object' && x.v.__print ? x.v.__print() : formatNumber(x.v, x.t, x.t === 'f' ? undefined : a[1]?.v, x.t === 'f' ? a[1]?.v ?? 2 : undefined)) + (nl ? '\n' : ''); };
    const host = {
      intBits: 32, millis: () => clock.t, micros: () => clock.t * 1000, pinMode() {}, digitalWrite() {}, digitalRead: () => 0, analogRead: () => 0,
      classes: libs.classes, libFns: libs.libFns, constants: libs.constants,
      objects: { ...libs.objects, Serial: { begin() {}, print: (...a) => print(a, false), println: (...a) => print(a, true), available: () => 0 } },
    };
    const it = new Interpreter(src, host);
    sim.interp = it;
    b.gen = it.run();
    b.it = it;
    boards.push(b);
    return b;
  };
  const run = (ms) => {
    const end = clock.t + ms;
    while (clock.t < end) {
      clock.t += 1;
      net.pump();
      for (const b of boards) {
        for (let n = 0; n < 5000 && b.wake <= clock.t; n++) {
          const r = b.gen.next();
          if (r.done) { b.wake = Infinity; break; }
          if (r.value?.delay) { b.wake = clock.t + r.value.delay; break; }
        }
      }
    }
  };
  return { add, run, net, clock };
}

const JOIN = `  WiFi.mode(WIFI_STA);
  WiFi.begin("OpenBench-WiFi", "openbench");
  while (WiFi.status() != WL_CONNECTED) delay(100);
  Serial.print("IP ");
  Serial.println(WiFi.localIP());`;

test('MQTT topic filters', () => {
  assert.ok(topicMatch('home/+/temp', 'home/kitchen/temp'));
  assert.ok(!topicMatch('home/+/temp', 'home/kitchen/hum'));
  assert.ok(topicMatch('home/#', 'home/a/b/c'));
  assert.ok(topicMatch('#', 'x'));
  assert.ok(!topicMatch('#', '$SYS/x'));
  assert.ok(!topicMatch('home/+', 'home/a/b'));
});

test('WiFi join, wrong password, HTTP GET to a built-in service with ArduinoJson', () => {
  const B = bench();
  const a = B.add('esp', `#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
void setup() {
  Serial.begin(115200);
${JOIN}
  HTTPClient http;
  http.begin("http://api.weather.sim/current?city=Pune");
  int code = http.GET();
  Serial.println(code);
  String body = http.getString();
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, body);
  if (err) Serial.println(err.c_str());
  float t = doc["temperature"];
  const char* city = doc["city"];
  Serial.println(city);
  Serial.println(t > 10 && t < 40 ? "ok" : "bad");
  http.end();
}
void loop() { delay(1000); }`);
  const bad = B.add('esp2', `#include <WiFi.h>
void setup() { Serial.begin(115200); WiFi.begin("OpenBench-WiFi", "nope"); delay(4000); Serial.println(WiFi.status()); }
void loop() { delay(1000); }`);
  B.run(6000);
  assert.match(a.out, /^IP 192\.168\.1\.\d+\n200\nPune\nok\n$/);
  assert.equal(bad.out.trim(), '4');
});

test('one board serves a web page, another fetches it by mDNS name', () => {
  const B = bench();
  const server = B.add('srv', `#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>
WebServer server(80);
int hits = 0;
void handleRoot() { hits++; server.send(200, "text/html", "<h1>LED " + String(server.arg("led")) + "</h1>"); }
void setup() {
  Serial.begin(115200);
${JOIN}
  MDNS.begin("ledboard");
  server.on("/", handleRoot);
  server.begin();
}
void loop() { server.handleClient(); delay(2); }`);
  const client = B.add('cli', `#include <WiFi.h>
#include <HTTPClient.h>
void setup() {
  Serial.begin(115200);
${JOIN}
  delay(500);
  HTTPClient http;
  http.begin("http://ledboard.local/?led=on");
  Serial.println(http.GET());
  Serial.println(http.getString());
  http.begin("http://ledboard.local/missing");
  Serial.println(http.GET());
}
void loop() { delay(1000); }`);
  B.run(8000);
  assert.match(client.out, /\n200\n<h1>LED on<\/h1>\n404\n$/);
  assert.equal(server.it.globals.vars.get('hits').v, 1);
});

test('MQTT between boards: callback, wildcard, retained message, last will', () => {
  const B = bench();
  B.add('pub', `#include <WiFi.h>
#include <PubSubClient.h>
WiFiClient wc;
PubSubClient mqtt(wc);
int n = 0;
void setup() {
  Serial.begin(115200);
${JOIN}
  mqtt.setServer("broker.local", 1883);
  mqtt.setKeepAlive(2);
  while (!mqtt.connect("sensor-1", "home/sensor/status", 1, true, "offline")) delay(200);
  mqtt.publish("home/sensor/status", "online", true);
}
void loop() {
  if (millis() > 4500 && n < 3) { mqtt.publish("home/sensor/temp", String(20 + n).c_str()); n++; }
  mqtt.loop();
  delay(300);
  if (n >= 3 && millis() > 7000) { while (true) delay(1000); }   // stops calling loop(): keepalive runs out
}`);
  const sub = B.add('sub', `#include <WiFi.h>
#include <PubSubClient.h>
WiFiClient wc;
PubSubClient mqtt(wc);
void onMsg(char* topic, byte* payload, unsigned int len) {
  String s;
  for (unsigned int i = 0; i < len; i++) s += (char)payload[i];
  Serial.print(topic); Serial.print("="); Serial.println(s);
}
void setup() {
  Serial.begin(115200);
${JOIN}
  delay(2500);
  mqtt.setServer("broker.local", 1883);
  mqtt.setCallback(onMsg);
  mqtt.connect("display-1");
  mqtt.subscribe("home/+/status");
  mqtt.subscribe("home/sensor/#");
}
void loop() { mqtt.loop(); delay(20); }`);
  B.run(12000);
  const lines = sub.out.split('\n').filter((l) => l.includes('='));
  assert.ok(lines.includes('home/sensor/status=online'), 'retained status arrives on subscribe');
  assert.ok(lines.includes('home/sensor/temp=22'), 'published temperatures arrive');
  assert.equal(lines.filter((l) => l === 'home/sensor/temp=21').length, 1, 'a live message comes once even when two filters match');
  assert.equal(lines.at(-1), 'home/sensor/status=offline', 'last will after the keepalive ran out');
  assert.equal(B.net.retained.get('home/sensor/status'), 'offline');
});

test('ArduinoJson build and serialize; boards without WiFi are refused', () => {
  const B = bench();
  const a = B.add('esp', `#include <ArduinoJson.h>
void setup() {
  Serial.begin(115200);
  StaticJsonDocument<200> doc;
  doc["name"] = "bench";
  doc["temp"] = 21.5;
  doc["on"] = true;
  doc["pos"]["x"] = 3;
  JsonArray list = doc.createNestedArray("list");
  list.add(1); list.add(2);
  String out;
  serializeJson(doc, out);
  Serial.println(out);
  Serial.println(doc["pos"]["x"].as<int>() + 1);
  Serial.println(doc.containsKey("temp") ? "has" : "no");
}
void loop() { delay(1000); }`);
  B.run(5);
  assert.equal(a.out, '{"name":"bench","temp":21.5,"on":true,"pos":{"x":3},"list":[1,2]}\n4\nhas\n');
  const uno = B.add('uno', `#include <WiFi.h>
void setup() { WiFi.begin("x", "y"); }
void loop() { delay(1000); }`, 'arduino-uno', 'atmega328p');
  assert.throws(() => B.run(5), /no WiFi radio/);
  void uno;
});
