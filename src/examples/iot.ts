// IoT examples: boards on the simulated WiFi network, MQTT to the IoT dashboard, a web server opened in the
// in-app browser, HTTP to a (simulated) internet service, and an ESP32 talking to a Raspberry Pi over MQTT.
import { Build, ledOnBoard, railNear } from './build.ts';
import type { Example } from './list.ts';

const led = (b: Build, bb: string, board: string, pin: string, c: number, color: string, gnd = 'bn') => {
  const l = ledOnBoard(b, bb, c, color);
  b.wire([board, pin], [bb, l.anode], 'orange');
  b.wire([bb, l.gnd], [bb, railNear(gnd as 'bn', c - 4)], 'black');
  return l;
};
/** ESP32 with its GND on the breadboard's − rails. */
function espOnBoard(b: Build, name: string) {
  const esp = b.part('esp32-devkit', -150, 0, {}, 0, name);
  b.p.activeBoard = esp;
  const bb = b.part('breadboard', 0, 0);
  b.wire([esp, 'GND'], [bb, 'tn1'], 'black'); b.wire([bb, 'tn50'], [bb, 'bn50'], 'black');
  return { esp, bb };
}

const MQTT_WEATHER = `// ESP32 weather station: DHT22 readings to MQTT every 2 s; the LED follows the dashboard switch.
#include <WiFi.h>
#include <PubSubClient.h>
#include <DHT.h>

const char* WIFI_SSID = "OpenBench-WiFi";
const char* WIFI_PASS = "openbench";
const char* BROKER = "broker.local";   // the bench's MQTT broker (test.mosquitto.org works too)

WiFiClient wifi;
PubSubClient mqtt(wifi);
DHT dht(4, DHT22);
const int LED = 13;
unsigned long lastSend = 0;

// A message on a subscribed topic.
void onMessage(char* topic, byte* payload, unsigned int length) {
  String msg;
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];
  Serial.printf("[%s] %s\\n", topic, msg.c_str());
  if (String(topic) == "home/led/set") digitalWrite(LED, msg == "ON" ? HIGH : LOW);
}

void connectMqtt() {
  while (!mqtt.connected()) {
    Serial.print("MQTT ... ");
    // Last will: the broker publishes "offline" if this board disappears.
    if (mqtt.connect("esp32-weather", "home/esp32/status", 1, true, "offline")) {
      Serial.println("connected");
      mqtt.publish("home/esp32/status", "online", true);
      mqtt.subscribe("home/led/set");
    } else {
      Serial.printf("failed, state %d, retry in 1 s\\n", mqtt.state());
      delay(1000);
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(LED, OUTPUT);
  dht.begin();
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("WiFi");
  while (WiFi.status() != WL_CONNECTED) { delay(250); Serial.print("."); }
  Serial.print(" connected, IP ");
  Serial.println(WiFi.localIP());
  mqtt.setServer(BROKER, 1883);
  mqtt.setCallback(onMessage);
}

void loop() {
  if (!mqtt.connected()) connectMqtt();
  mqtt.loop();
  if (millis() - lastSend > 2000) {
    lastSend = millis();
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    mqtt.publish("home/room/temp", String(t, 1).c_str());
    mqtt.publish("home/room/humidity", String(h, 0).c_str());
    Serial.printf("sent %.1f C, %.0f %%\\n", t, h);
  }
}
`;

const WEB_LED = `// ESP32 web server: open http://esp32.local/ in the Browser view and switch the LED from the page.
#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>

const char* WIFI_SSID = "OpenBench-WiFi";
const char* WIFI_PASS = "openbench";
const int LED = 13;
WebServer server(80);
bool ledOn = false;

const char* PAGE =
  "<!doctype html><html><head><meta name='viewport' content='width=device-width'><title>ESP32 LED</title>"
  "<style>body{font-family:system-ui,sans-serif;text-align:center;padding:28px;background:#f4f6f8;color:#16202a}"
  "button{font-size:20px;padding:12px 30px;margin:8px;border:0;border-radius:12px;color:#fff;cursor:pointer}"
  ".on{background:#16a34a}.off{background:#475569}b{font-size:22px}</style></head><body>"
  "<h1>ESP32 LED</h1><p>The LED is <b id=s>...</b></p>"
  "<button class=on onclick=led('on')>ON</button><button class=off onclick=led('off')>OFF</button>"
  "<script>function show(t){document.getElementById('s').textContent=t}"
  "function led(v){fetch('/led?state='+v).then(r=>r.text()).then(show)}"
  "fetch('/state').then(r=>r.text()).then(show)</script></body></html>";

void handleRoot() { server.send(200, "text/html", PAGE); }
void handleState() { server.send(200, "text/plain", ledOn ? "ON" : "OFF"); }
void handleLed() {
  ledOn = server.arg("state") == "on";
  digitalWrite(LED, ledOn ? HIGH : LOW);
  Serial.printf("LED %s (request from the browser)\\n", ledOn ? "on" : "off");
  handleState();
}

void setup() {
  Serial.begin(115200);
  pinMode(LED, OUTPUT);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) delay(250);
  MDNS.begin("esp32");   // reachable as http://esp32.local/
  Serial.print("Open http://esp32.local/ or http://");
  Serial.println(WiFi.localIP());
  server.on("/", handleRoot);
  server.on("/state", handleState);
  server.on("/led", handleLed);
  server.onNotFound([]() { server.send(404, "text/plain", "Not found"); });
  server.begin();
}

void loop() {
  server.handleClient();
  delay(2);
}
`;

const PICO_WEATHER = `# Pico W (MicroPython): fetch the weather over WiFi every 10 s; the LED lights above 25 °C.
import network
import urequests
import time
from machine import Pin

led = Pin(15, Pin.OUT)
wlan = network.WLAN(network.STA_IF)
wlan.active(True)
wlan.connect("OpenBench-WiFi", "openbench")
while not wlan.isconnected():
    print("connecting...")
    time.sleep(0.5)
print("connected:", wlan.ifconfig()[0])

while True:
    try:
        r = urequests.get("http://api.weather.sim/current?city=Pune")
        data = r.json()
        r.close()
        t = data["temperature"]
        print("Pune", t, "C,", data["humidity"], "% humidity,", data["condition"])
        led.value(1 if t > 25 else 0)
    except OSError as e:
        print("request failed:", e)
    time.sleep(10)
`;

const ESP_PUB = `// ESP32: publish the knob position (0-4095) to MQTT twice a second.
#include <WiFi.h>
#include <PubSubClient.h>

WiFiClient wifi;
PubSubClient mqtt(wifi);
const int KNOB = 34;   // GPIO34: analog input

void setup() {
  Serial.begin(115200);
  WiFi.begin("OpenBench-WiFi", "openbench");
  while (WiFi.status() != WL_CONNECTED) delay(250);
  mqtt.setServer("broker.local", 1883);
  while (!mqtt.connect("esp32-knob")) delay(500);
  Serial.println("publishing lab/knob");
}

void loop() {
  mqtt.loop();
  int v = analogRead(KNOB);
  mqtt.publish("lab/knob", String(v).c_str());
  delay(500);
}
`;

const PI_SUB = `# Raspberry Pi (paho-mqtt): log the ESP32's knob and light the LED on GPIO17 above half way.
import paho.mqtt.client as mqtt
from gpiozero import LED

led = LED(17)

def on_connect(client, userdata, flags, rc):
    print("connected to the broker, rc =", rc)
    client.subscribe("lab/#")

def on_message(client, userdata, msg):
    value = int(msg.payload.decode())
    print(msg.topic, value)
    if value > 2048:
        led.on()
    else:
        led.off()

client = mqtt.Client(client_id="pi-logger")
client.on_connect = on_connect
client.on_message = on_message
client.connect("broker.local", 1883, 60)
client.loop_forever()
`;

export const IOT_EXAMPLES: Example[] = [
  {
    id: 'iot-mqtt-weather', title: 'ESP32 weather station → MQTT dashboard', category: 'IoT', level: 'Intermediate', board: 'ESP32 DevKit', lang: 'C++',
    summary: 'An ESP32 joins WiFi, publishes DHT22 temperature and humidity to MQTT every 2 s and switches an LED from the IoT dashboard. A last will marks it offline.',
    tryIt: 'Press Run, then open IoT (side panel): the gauges and chart update; flip the LED switch. Change the DHT22 sliders to see the values move.',
    make: () => {
      const b = new Build('ESP32 weather station → MQTT dashboard');
      b.step('ESP32 and breadboard', 'ESP32 DevKit on the left, its GND to the − rails of the breadboard.');
      const { esp, bb } = espOnBoard(b, 'ESP32');
      b.step('DHT22 sensor', 'DHT22: VCC → 3V3, DATA → GPIO4, GND → GND.');
      const d = b.part('dht22', -150, 85);
      b.wire([d, 'VCC'], [esp, '3V3'], 'red'); b.wire([d, 'DATA'], [esp, 'D4'], 'green'); b.wire([d, 'GND'], [esp, 'GND_b'], 'black');
      b.step('LED', 'LED on GPIO13 through 220 Ω to GND: switched from the dashboard.');
      led(b, bb, esp, 'D13', 20, 'red');
      (b.p as any).iot = { widgets: [
        { id: 'w1', type: 'gauge', title: 'Temperature', topic: 'home/room/temp', min: -10, max: 50, unit: '°C' },
        { id: 'w2', type: 'gauge', title: 'Humidity', topic: 'home/room/humidity', min: 0, max: 100, unit: '%' },
        { id: 'w3', type: 'chart', title: 'Temperature history', topic: 'home/room/temp' },
        { id: 'w4', type: 'switch', title: 'LED', topic: 'home/led/set', on: 'ON', off: 'OFF' },
        { id: 'w5', type: 'value', title: 'ESP32 status', topic: 'home/esp32/status' },
      ] };
      return b.code(MQTT_WEATHER);
    },
  },
  {
    id: 'iot-web-led', title: 'ESP32 web server: LED from the browser', category: 'IoT', level: 'Beginner', board: 'ESP32 DevKit', lang: 'C++',
    summary: 'The ESP32 serves a web page at http://esp32.local/ (WebServer + mDNS). Its ON / OFF buttons call the board with fetch() and switch the LED.',
    tryIt: 'Press Run, then open the Browser view and go to http://esp32.local/. Press ON and OFF.',
    make: () => {
      const b = new Build('ESP32 web server: LED from the browser');
      b.step('ESP32 and breadboard', 'ESP32 DevKit on the left, its GND to the − rails.');
      const { esp, bb } = espOnBoard(b, 'ESP32');
      b.step('LED', 'LED on GPIO13 through 220 Ω to GND.');
      led(b, bb, esp, 'D13', 20, 'green');
      return b.code(WEB_LED);
    },
  },
  {
    id: 'iot-pico-weather', title: 'Pico W: weather over WiFi (MicroPython)', category: 'IoT', level: 'Beginner', board: 'Raspberry Pi Pico W', lang: 'MicroPython',
    summary: 'MicroPython on a Pico W: network.WLAN joins WiFi, urequests fetches JSON from a (simulated) weather API, and an LED lights when it is warm.',
    tryIt: 'Press Run and open the Serial Monitor: the Pico prints the weather every 10 s.',
    make: () => {
      const b = new Build('Pico W: weather over WiFi');
      b.step('Pico W and breadboard', 'Raspberry Pi Pico W, its GND to the − rails.');
      const pico = b.part('rpi-pico-w', -140, 0, {}, 0, 'Pico W');
      b.p.activeBoard = pico;
      const bb = b.part('breadboard', 0, 0);
      b.wire([pico, 'GND'], [bb, 'tn1'], 'black'); b.wire([bb, 'tn50'], [bb, 'bn50'], 'black');
      b.step('LED', 'LED on GP15 through 220 Ω to GND.');
      led(b, bb, pico, 'GP15', 16, 'yellow');
      return b.code(PICO_WEATHER, 'python');
    },
  },
  {
    id: 'iot-esp-pi', title: 'ESP32 → Raspberry Pi over MQTT', category: 'IoT', level: 'Intermediate', board: 'ESP32 + Raspberry Pi 4', lang: 'C++ + Python',
    summary: 'Two boards on WiFi: the ESP32 (C++, PubSubClient) publishes a knob; the Raspberry Pi (Python, paho-mqtt) subscribes, prints it and lights an LED above half way.',
    tryIt: 'Press Run, open the Serial Monitor, and turn the knob (drag it or use its slider): the Pi prints each value and the LED follows.',
    make: () => {
      const b = new Build('ESP32 → Raspberry Pi over MQTT');
      b.step('Boards', 'ESP32 on the left, Raspberry Pi 4 on the right, a breadboard between them; both GNDs to the − rails.');
      const { esp, bb } = espOnBoard(b, 'ESP32');
      const pi = b.part('rpi4', 150, 0, {}, 0, 'Raspberry Pi');
      b.wire([pi, 'GND'], [bb, 'tn45'], 'black');
      b.step('Knob on the ESP32', 'Potentiometer: outer legs to 3V3 and GND, the wiper to GPIO34.');
      const pot = b.part('potentiometer', -150, 85);
      b.wire([pot, '1'], [esp, '3V3'], 'red'); b.wire([pot, '3'], [esp, 'GND_b'], 'black'); b.wire([pot, 'W'], [esp, 'D34'], 'yellow');
      b.step('LED on the Pi', 'LED on GPIO17 through 220 Ω to GND.');
      led(b, bb, pi, 'GPIO17', 20, 'green');
      b.code(ESP_PUB);
      b.file('pi-logger.py', 'python', PI_SUB, pi);
      return b;
    },
  },
];
