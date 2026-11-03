// The example projects (Examples tab): Wokwi-style starter circuits and robots. Every example is built from
// individual parts on the bench, step by step (its doc shows the 2D circuit after each step), so each component
// can be selected, changed in Properties, moved and rewired. Robots are frames with their components mounted.
import { IOT_EXAMPLES } from './iot.ts';
import { ROS_EXAMPLES } from './ros.ts';
import { Build, ledOnBoard, buttonOnBoard, railNear } from './build.ts';
import { robotComponents, armFrameParts } from '../robots/components.ts';
import type { Project } from '../types.ts';

export interface Example {
  id: string;
  title: string;
  category: 'Basics' | 'Sensors & displays' | 'Communication' | 'IoT' | 'Robot cars' | 'Drones' | 'Robot arms' | 'ROS 2';
  level: 'Beginner' | 'Intermediate' | 'Advanced';
  board: string;
  lang: 'C++' | 'Python' | 'C++ + Python' | 'MicroPython';
  summary: string;
  /** What to do after Run (shown in the card and the doc). */
  tryIt: string;
  /** Arena for robots (the Play area opens on it). */
  arena?: string;
  make: () => Build;
}

// ---------------------------------------------------------------- shared bits
/** Uno left of an 830-point breadboard, the board's GND on the top − rail, the two − rails joined. */
function unoAndBoard(b: Build, text = 'Place an Arduino Uno and an 830-point breadboard. Join the Uno GND to the top − rail and the two − rails to each other, so every part can reach GND.') {
  b.step('Board and breadboard', text);
  const uno = b.part('arduino-uno', -140, 0);
  const bb = b.part('breadboard', 0, 0);
  b.wire([uno, 'GND'], [bb, 'tn1'], 'black');
  b.wire([bb, 'tn50'], [bb, 'bn50'], 'black');
  b.p.activeBoard = uno;
  return { uno, bb };
}
function led(b: Build, bb: string, board: string, pin: string, c: number, color: string, wire = 'orange') {
  const l = ledOnBoard(b, bb, c, color);
  b.wire([board, pin], [bb, l.anode], wire);
  b.wire([bb, l.gnd], [bb, railNear('bn', c - 4)], 'black');
  return l;
}
const robot = (type: string, props: Record<string, any>, name: string) => () => {
  const r = robotComponents(type, props, 0, 0, name);
  if ('error' in r) throw new Error(r.error);
  return r.build;
};

// ---------------------------------------------------------------- the list
export const EXAMPLES: Example[] = [
  {
    id: 'blink', title: 'Blink an LED', category: 'Basics', level: 'Beginner', board: 'Arduino Uno', lang: 'C++',
    summary: 'The "hello world" of electronics: an LED with its resistor, switched on and off every half second.',
    tryIt: 'Press Run: the green LED blinks. Change delay(500) to make it faster or slower.',
    make: () => {
      const b = new Build('Blink an LED');
      const { uno, bb } = unoAndBoard(b);
      b.step('LED and resistor', 'Plug the LED into row e (long leg = anode on the right) and a 220 Ω resistor from its short leg to column 12. Pin 13 drives the anode; the resistor goes to GND and limits the current to about 13 mA.');
      led(b, bb, uno, 'D13', 16, 'green');
      return b.code(`// Blink: an LED on pin 13 turns on and off every half second.
const int LED = 13;

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  digitalWrite(LED, HIGH);   // on
  delay(500);
  digitalWrite(LED, LOW);    // off
  delay(500);
}
`);
    },
  },
  {
    id: 'button-led', title: 'Push button switches an LED', category: 'Basics', level: 'Beginner', board: 'Arduino Uno', lang: 'C++',
    summary: 'Read a push button with the internal pull-up resistor and light an LED while it is pressed.',
    tryIt: 'Press Run, then press and hold the button on the breadboard: the LED lights.',
    make: () => {
      const b = new Build('Push button switches an LED');
      const { uno, bb } = unoAndBoard(b);
      b.step('Push button', 'Plug the button across the middle channel (columns 45 and 47). One side goes to pin 2, the other to GND. With INPUT_PULLUP pin 2 reads HIGH when released, LOW when pressed.');
      const k = buttonOnBoard(b, bb, 46, 'red');
      b.wire([uno, 'D2'], [bb, k.b], 'yellow');
      b.wire([bb, k.a], [bb, railNear('tn', 45)], 'black');
      b.step('LED', 'The LED and its 220 Ω resistor, driven by pin 13.');
      led(b, bb, uno, 'D13', 16, 'red');
      return b.code(`// The LED is on while the button is pressed.
const int BUTTON = 2;   // button between pin 2 and GND
const int LED = 13;

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);   // HIGH when released, LOW when pressed
  pinMode(LED, OUTPUT);
}

void loop() {
  bool pressed = digitalRead(BUTTON) == LOW;
  digitalWrite(LED, pressed ? HIGH : LOW);
}
`);
    },
  },
  {
    id: 'traffic-light', title: 'Traffic light', category: 'Basics', level: 'Beginner', board: 'Arduino Uno', lang: 'C++',
    summary: 'Three LEDs (red, yellow, green) run the light sequence of a road crossing.',
    tryIt: 'Press Run and watch the sequence: green, yellow, red, red + yellow, green …',
    make: () => {
      const b = new Build('Traffic light');
      const { uno, bb } = unoAndBoard(b);
      b.step('Red LED', 'Red LED on pin 12 with a 220 Ω resistor to GND.');
      led(b, bb, uno, 'D12', 16, 'red', 'red');
      b.step('Yellow LED', 'Yellow LED on pin 11.');
      led(b, bb, uno, 'D11', 26, 'yellow', 'yellow');
      b.step('Green LED', 'Green LED on pin 10.');
      led(b, bb, uno, 'D10', 36, 'green', 'green');
      return b.code(`// Traffic light: red, red + yellow, green, yellow, red …
const int RED = 12, YELLOW = 11, GREEN = 10;

void light(int r, int y, int g, int ms) {
  digitalWrite(RED, r);
  digitalWrite(YELLOW, y);
  digitalWrite(GREEN, g);
  delay(ms);
}

void setup() {
  pinMode(RED, OUTPUT);
  pinMode(YELLOW, OUTPUT);
  pinMode(GREEN, OUTPUT);
}

void loop() {
  light(1, 0, 0, 3000);   // red: stop
  light(1, 1, 0, 1000);   // red + yellow: get ready
  light(0, 0, 1, 3000);   // green: go
  light(0, 1, 0, 1000);   // yellow: stop if you can
}
`);
    },
  },
  {
    id: 'fade', title: 'Fade an LED (PWM)', category: 'Basics', level: 'Beginner', board: 'Arduino Uno', lang: 'C++',
    summary: 'analogWrite() on a PWM pin dims the LED smoothly up and down.',
    tryIt: 'Press Run: the LED breathes. Open the Oscilloscope part and probe pin 9 to see the PWM.',
    make: () => {
      const b = new Build('Fade an LED (PWM)');
      const { uno, bb } = unoAndBoard(b);
      b.step('LED on a PWM pin', 'Pin 9 can make PWM (marked ~ on the board): it switches very fast, and the on-time sets the brightness.');
      led(b, bb, uno, 'D9', 16, 'blue', 'blue');
      return b.code(`// Fade: PWM brightness 0..255 and back.
const int LED = 9;   // a PWM pin (~)

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  for (int b = 0; b <= 255; b += 5) { analogWrite(LED, b); delay(20); }
  for (int b = 255; b >= 0; b -= 5) { analogWrite(LED, b); delay(20); }
}
`);
    },
  },
  {
    id: 'pot-dimmer', title: 'Potentiometer dimmer', category: 'Basics', level: 'Beginner', board: 'Arduino Uno', lang: 'C++',
    summary: 'Read a knob with analogRead() (0–1023) and set the LED brightness from it.',
    tryIt: 'Press Run and turn the potentiometer knob (drag it, or use its slider in Properties). The Serial Monitor shows the reading.',
    make: () => {
      const b = new Build('Potentiometer dimmer');
      const { uno, bb } = unoAndBoard(b);
      b.step('Potentiometer', 'The outer legs go to 5 V and GND; the middle leg (wiper) gives 0–5 V to A0.');
      const pot = b.part('potentiometer', -140, 75);
      b.wire([pot, '1'], [uno, '5V'], 'red'); b.wire([pot, '3'], [uno, 'GND'], 'black'); b.wire([pot, 'W'], [uno, 'A0'], 'yellow');
      b.step('LED', 'An LED on PWM pin 9.');
      led(b, bb, uno, 'D9', 16, 'yellow');
      return b.code(`// The knob sets the LED brightness.
const int POT = A0, LED = 9;

void setup() {
  Serial.begin(9600);
  pinMode(LED, OUTPUT);
}

void loop() {
  int v = analogRead(POT);               // 0..1023
  analogWrite(LED, map(v, 0, 1023, 0, 255));
  Serial.println(v);
  delay(100);
}
`);
    },
  },
  {
    id: 'servo-sweep', title: 'Servo sweep', category: 'Basics', level: 'Beginner', board: 'Arduino Uno', lang: 'C++',
    summary: 'The Servo library turns an SG90 servo from 0° to 180° and back.',
    tryIt: 'Press Run: the horn sweeps back and forth.',
    make: () => {
      const b = new Build('Servo sweep');
      b.step('Board and servo', 'A servo has three wires: brown = GND, red = 5 V, orange = signal (here pin 9).');
      const uno = b.part('arduino-uno', -80, 0);
      b.p.activeBoard = uno;
      const sv = b.part('servo-sg90', 40, 0);
      b.wire([sv, 'GND'], [uno, 'GND'], 'black'); b.wire([sv, 'VCC'], [uno, '5V'], 'red'); b.wire([sv, 'SIG'], [uno, 'D9'], 'orange');
      return b.code(`#include <Servo.h>
// Sweep the servo 0..180 degrees and back.
Servo s;

void setup() {
  s.attach(9);
}

void loop() {
  for (int a = 0; a <= 180; a += 2) { s.write(a); delay(15); }
  for (int a = 180; a >= 0; a -= 2) { s.write(a); delay(15); }
}
`);
    },
  },
  {
    id: 'buzzer-melody', title: 'Play a melody', category: 'Basics', level: 'Beginner', board: 'Arduino Uno', lang: 'C++',
    summary: 'tone() plays notes on a passive buzzer.',
    tryIt: 'Press Run and listen (turn the sound up).',
    make: () => {
      const b = new Build('Play a melody');
      b.step('Board and buzzer', 'Passive buzzer: + to pin 8, − to GND. tone() makes the square wave that it turns into sound.');
      const uno = b.part('arduino-uno', -80, 0);
      b.p.activeBoard = uno;
      const bz = b.part('buzzer-passive', 40, 0);
      b.wire([bz, '+'], [uno, 'D8'], 'orange'); b.wire([bz, '-'], [uno, 'GND'], 'black');
      return b.code(`// Twinkle twinkle on a passive buzzer.
const int BUZZER = 8;
const int notes[] = { 262, 262, 392, 392, 440, 440, 392, 349, 349, 330, 330, 294, 294, 262 };
const int beats[] = { 1, 1, 1, 1, 1, 1, 2, 1, 1, 1, 1, 1, 1, 2 };

void setup() {
  for (int i = 0; i < 14; i++) {
    tone(BUZZER, notes[i], 250 * beats[i]);
    delay(300 * beats[i]);
  }
}

void loop() {
}
`);
    },
  },
  {
    id: 'ultrasonic', title: 'Measure distance (HC-SR04)', category: 'Sensors & displays', level: 'Beginner', board: 'Arduino Uno', lang: 'C++',
    summary: 'An ultrasonic sensor measures the distance to the nearest object; the Serial Monitor prints it in cm.',
    tryIt: 'Press Run, open the Serial Monitor and move the distance slider of the sensor (Properties).',
    make: () => {
      const b = new Build('Measure distance (HC-SR04)');
      b.step('Board and sensor', 'HC-SR04: VCC → 5 V, GND → GND, TRIG → pin 9 (starts a ping), ECHO → pin 10 (HIGH while the echo travels).');
      const uno = b.part('arduino-uno', -80, 0);
      b.p.activeBoard = uno;
      const u = b.part('hc-sr04', 50, 0);
      b.wire([u, 'VCC'], [uno, '5V'], 'red'); b.wire([u, 'GND'], [uno, 'GND'], 'black');
      b.wire([u, 'TRIG'], [uno, 'D9'], 'yellow'); b.wire([u, 'ECHO'], [uno, 'D10'], 'green');
      return b.code(`// Distance in cm: sound travels 0.0343 cm per microsecond, there and back.
const int TRIG = 9, ECHO = 10;

void setup() {
  Serial.begin(9600);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
}

void loop() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);      // a 10 us pulse starts the ping
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  long us = pulseIn(ECHO, HIGH);
  float cm = us * 0.0343 / 2;
  Serial.print("Distance: ");
  Serial.print(cm);
  Serial.println(" cm");
  delay(300);
}
`);
    },
  },
  {
    id: 'lcd-hello', title: 'Text on an LCD (I2C)', category: 'Sensors & displays', level: 'Beginner', board: 'Arduino Uno', lang: 'C++',
    summary: 'A 16×2 LCD with an I2C backpack needs only 4 wires; LiquidCrystal_I2C writes text and a counter.',
    tryIt: 'Press Run: the LCD shows "Hello, OpenBench!" and the seconds since start.',
    make: () => {
      const b = new Build('Text on an LCD (I2C)');
      b.step('Board and LCD', 'I2C LCD: GND → GND, VCC → 5 V, SDA → A4, SCL → A5 (the Uno\'s I2C pins).');
      const uno = b.part('arduino-uno', -90, 0);
      b.p.activeBoard = uno;
      const lcd = b.part('lcd1602-i2c', 60, 0);
      b.wire([lcd, 'GND'], [uno, 'GND'], 'black'); b.wire([lcd, 'VCC'], [uno, '5V'], 'red');
      b.wire([lcd, 'SDA'], [uno, 'A4'], 'blue'); b.wire([lcd, 'SCL'], [uno, 'A5'], 'yellow');
      return b.code(`#include <Wire.h>
#include <LiquidCrystal_I2C.h>
// 16 x 2 LCD at I2C address 0x27.
LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("Hello, OpenBench!");
}

void loop() {
  lcd.setCursor(0, 1);
  lcd.print("Time: ");
  lcd.print(millis() / 1000);
  lcd.print(" s   ");
  delay(200);
}
`);
    },
  },
  {
    id: 'dht-weather', title: 'Temperature & humidity (DHT22)', category: 'Sensors & displays', level: 'Beginner', board: 'Arduino Uno', lang: 'C++',
    summary: 'The DHT library reads a DHT22 sensor every 2 seconds.',
    tryIt: 'Press Run, open the Serial Monitor and change the temperature / humidity sliders of the sensor.',
    make: () => {
      const b = new Build('Temperature & humidity (DHT22)');
      b.step('Board and sensor', 'DHT22: VCC → 5 V, DATA → pin 2, GND → GND (the NC pin stays free).');
      const uno = b.part('arduino-uno', -80, 0);
      b.p.activeBoard = uno;
      const d = b.part('dht22', 40, 0);
      b.wire([d, 'VCC'], [uno, '5V'], 'red'); b.wire([d, 'DATA'], [uno, 'D2'], 'green'); b.wire([d, 'GND'], [uno, 'GND'], 'black');
      return b.code(`#include <DHT.h>
DHT dht(2, DHT22);

void setup() {
  Serial.begin(9600);
  dht.begin();
}

void loop() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  Serial.print("Temperature: ");
  Serial.print(t);
  Serial.print(" C   Humidity: ");
  Serial.print(h);
  Serial.println(" %");
  delay(2000);
}
`);
    },
  },
  {
    id: 'pi-led', title: 'Raspberry Pi: blink with gpiozero', category: 'Basics', level: 'Beginner', board: 'Raspberry Pi 4', lang: 'Python',
    summary: 'Python on a Raspberry Pi: gpiozero.LED blinks an LED on GPIO17.',
    tryIt: 'Press Run: the LED blinks; print() output shows in the Serial Monitor (the Pi terminal).',
    make: () => {
      const b = new Build('Raspberry Pi: blink with gpiozero');
      b.step('Pi and breadboard', 'Place a Raspberry Pi 4 and a breadboard. Join a Pi GND pin to the − rails.');
      const pi = b.part('rpi4', -150, 0);
      const bb = b.part('breadboard', 0, 0);
      b.p.activeBoard = pi;
      b.wire([pi, 'GND'], [bb, 'tn1'], 'black'); b.wire([bb, 'tn50'], [bb, 'bn50'], 'black');
      b.step('LED', 'LED anode to GPIO17 (header pin 11), cathode through 220 Ω to GND. The Pi\'s pins are 3.3 V.');
      led(b, bb, pi, 'GPIO17', 16, 'green', 'green');
      return b.code(`# Blink an LED on GPIO17 with gpiozero.
from gpiozero import LED
from time import sleep

led = LED(17)
while True:
    led.on()
    print('on')
    sleep(0.5)
    led.off()
    sleep(0.5)
`, 'python');
    },
  },
  {
    id: 'pico-blink', title: 'Pico: MicroPython blink', category: 'Basics', level: 'Beginner', board: 'Raspberry Pi Pico', lang: 'MicroPython',
    summary: 'MicroPython on a Raspberry Pi Pico blinks an external LED on GP15.',
    tryIt: 'Press Run: the LED on GP15 blinks.',
    make: () => {
      const b = new Build('Pico: MicroPython blink');
      b.step('Pico', 'Place a Raspberry Pi Pico.');
      const pico = b.part('rpi-pico', -140, 0);
      b.p.activeBoard = pico;
      const bb = b.part('breadboard', 0, 0);
      b.wire([pico, 'GND'], [bb, 'tn1'], 'black'); b.wire([bb, 'tn50'], [bb, 'bn50'], 'black');
      b.step('LED', 'LED anode to GP15, cathode through 220 Ω to GND.');
      led(b, bb, pico, 'GP15', 16, 'red');
      return b.code(`# MicroPython: blink an LED on GP15.
from machine import Pin
import time

led = Pin(15, Pin.OUT)
while True:
    led.toggle()
    time.sleep(0.5)
`, 'python');
    },
  },
  {
    id: 'serial', title: 'Arduino button → Raspberry Pi LED (serial)', category: 'Communication', level: 'Intermediate', board: 'Arduino Uno + Raspberry Pi 4', lang: 'C++ + Python',
    summary: 'Two boards at once: the Uno reads a button and sends BTN:1 / BTN:0 over the USB cable; the Pi (Python, pyserial) switches an LED.',
    tryIt: 'Press Run, wait 2 s (the Pi resets the Uno when it opens the port), then press the button: the LED on the Pi lights.',
    make: () => {
      const b = new Build('Arduino button → Raspberry Pi LED (serial)');
      b.step('Boards and breadboard', 'Arduino Uno on the left, Raspberry Pi 4 on the right, a breadboard between them. Both GNDs go to the − rails.');
      const uno = b.part('arduino-uno', -140, 0, {}, 0, 'Arduino Uno');
      const bb = b.part('breadboard', 0, 0);
      const pi = b.part('rpi4', 150, 0, {}, 0, 'Raspberry Pi');
      b.wire([uno, 'GND'], [bb, 'tn1'], 'black'); b.wire([bb, 'bn50'], [bb, 'tn50'], 'black'); b.wire([pi, 'GND'], [bb, 'tn45'], 'black');
      b.step('USB cable', 'Plug the Uno\'s USB cable into the Pi (select the Uno › Properties › USB cable › Raspberry Pi USB port). On the Pi it is /dev/ttyACM0.');
      b.p.parts[uno].props.usbTo = pi;
      b.step('Button on the Arduino', 'Push button across the channel: one side to D2, the other to GND (INPUT_PULLUP).');
      const k = buttonOnBoard(b, bb, 41, 'red');
      b.wire([uno, 'D2'], [bb, k.b], 'yellow'); b.wire([bb, k.a], [bb, 'tn30'], 'black');
      b.step('LED on the Pi', 'LED on GPIO17 with a 220 Ω resistor to GND.');
      led(b, bb, pi, 'GPIO17', 16, 'green', 'green');
      b.p.activeBoard = uno;
      b.code(SERIAL_UNO);
      b.file('pi-led.py', 'python', SERIAL_PI, pi);
      return b;
    },
  },
  // ---------------------------------------------------------------- robots
  {
    id: 'car-line', title: 'Line-following car', category: 'Robot cars', level: 'Intermediate', board: 'Arduino Uno', lang: 'C++', arena: 'line',
    summary: '2WD chassis, L298N driver, Uno and three line sensors, every part on the deck and wired by hand. It follows the black tape of the line track.',
    tryIt: 'Press Run, then open the Play area (Line track): the car follows the line. Click any part on the chassis to change it.',
    make: robot('robot-car', { style: 'edu2wd', drive: '2wd', line: 3, sonar: false, scan: false }, 'Line-following car'),
  },
  {
    id: 'car-path', title: 'Path-following car (5-sensor array)', category: 'Robot cars', level: 'Intermediate', board: 'Arduino Uno', lang: 'C++', arena: 'line',
    summary: '2WD car with a 5-channel line sensor array: it weighs all five sensors to steer smoothly through the curves and across the crossing of the track.',
    tryIt: 'Press Run, then open the Play area (Line track). Try the Figure-8 & junctions arena too.',
    make: robot('robot-car', { style: 'edu2wd', drive: '2wd', line: 5, sonar: false, scan: false }, 'Path-following car'),
  },
  {
    id: 'car-obstacle', title: 'Obstacle-avoiding car (ultrasonic)', category: 'Robot cars', level: 'Intermediate', board: 'Arduino Uno', lang: 'C++', arena: 'maze',
    summary: '4WD chassis with an HC-SR04 at the front: it drives until something is closer than 25 cm, then turns away and finds its way through the maze.',
    tryIt: 'Press Run, then open the Play area (Obstacle maze).',
    make: robot('robot-car', { style: 'smart4wd', drive: '4wd', line: 0, sonar: true, scan: false }, 'Obstacle-avoiding car'),
  },
  {
    id: 'drone-line', title: 'Line-following drone (camera)', category: 'Drones', level: 'Advanced', board: 'Arduino Nano', lang: 'C++', arena: 'line',
    summary: 'Quad frame with 4 motors, props, ESCs, a Nano flight controller, MPU-6050, BMP280 and an AI vision camera looking down: it takes off and follows the line.',
    tryIt: 'Press Run, then open the Play area (Line track): the drone climbs to 0.8 m and follows the tape.',
    make: robot('robot-drone', { style: 'kit450', mode: 'kit', rotors: 4, camera: 'down', program: 'line', gps: 'off' }, 'Line-following drone'),
  },
  {
    id: 'drone-square', title: 'Path-flying drone (square)', category: 'Drones', level: 'Advanced', board: 'Arduino Nano', lang: 'C++', arena: 'flight',
    summary: 'The same component-built quad flies a square path: forward, right, back, left, then lands.',
    tryIt: 'Press Run, then open the Play area (Flight field).',
    make: robot('robot-drone', { style: 'kit450', mode: 'kit', rotors: 4, camera: 'off', program: 'square', gps: 'off' }, 'Path-flying drone'),
  },
  {
    id: 'arm-pick', title: 'Pick & place arm', category: 'Robot arms', level: 'Intermediate', board: 'Arduino Uno', lang: 'C++', arena: 'warehouse',
    summary: '4-DOF arm kit wired to an Uno and a servo battery: it picks each cube from its known place and drops it into a bin.',
    tryIt: 'Press Run, then open the Play area (Pick & place).',
    make: robot('robot-arm', { style: 'desk4', dof: 4, driver: 'direct' }, 'Pick & place arm'),
  },
  {
    id: 'arm-design', title: 'Design your own robot arm', category: 'Robot arms', level: 'Intermediate', board: 'Arduino Uno', lang: 'C++', arena: 'warehouse',
    summary: 'The Robot arm designer: a 5-DOF arm with the base height, link lengths, servos and gripper you choose. Change them in Properties; the model, physics, IK and program follow.',
    tryIt: 'Select the arm and change the link lengths in Properties, then press "Wire it to an Uno + load the program" again and Run it in the Play area (Pick & place).',
    make: () => { const r = armFrameParts('frame-arm-d5', { H: 70, L1: 115, L2: 105, L3: 70, servo: 'mg996r', gripper: 'claw' }, 0, 0, 'Design your own robot arm'); if ('error' in r) throw new Error(r.error); return r.build; },
  },
  {
    id: 'arm-vision', title: 'Colour-sorting arm (camera)', category: 'Robot arms', level: 'Advanced', board: 'Arduino Uno', lang: 'C++', arena: 'warehouse',
    summary: '6-DOF arm kit with an AI vision camera on the wrist: it looks at the table, finds the cubes by colour and sorts them into the bins.',
    tryIt: 'Press Run, then open the Play area (Pick & place): the arm looks, then sorts by colour.',
    make: robot('robot-arm', { style: 'servo6', dof: 6, driver: 'direct', camera: true, program: 'vision' }, 'Colour-sorting arm'),
  },
  ...IOT_EXAMPLES,
  ...ROS_EXAMPLES,
];

export const exampleById = (id: string) => EXAMPLES.find((e) => e.id === id) || null;

/** The example's project, ready to load (arena chosen for robots). */
export function exampleProject(e: Example): Project {
  const b = e.make();
  if (e.arena) b.p.arena = { ...(b.p.arena || {}), id: e.arena } as Project['arena'];
  return b.p;
}

const SERIAL_UNO = `// Arduino Uno: reads a push button and tells the Raspberry Pi over serial.
// The Uno's USB cable goes to the Pi (on the Pi it is /dev/ttyACM0).
// Messages are text lines:  BTN:1 = pressed, BTN:0 = released.  The Pi sends '?' to ask for the state.

const int BUTTON = 2;      // button between D2 and GND
int last = HIGH;           // INPUT_PULLUP: HIGH = released, LOW = pressed

void sendState(int state) {
  if (state == LOW) Serial.println("BTN:1");
  else Serial.println("BTN:0");
}

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  int state = digitalRead(BUTTON);
  if (state != last) {
    delay(20);                          // debounce: read again after the contacts settle
    state = digitalRead(BUTTON);
    if (state != last) {
      last = state;
      sendState(state);
    }
  }
  if (Serial.available() > 0) {
    char c = Serial.read();
    if (c == '?') sendState(last);      // the Pi asks for the current state
  }
}
`;

const SERIAL_PI = `# Raspberry Pi: switches the LED on GPIO17 when the Arduino's button is pressed.
# The Arduino is plugged into this Pi's USB: /dev/ttyACM0 (pyserial).
import serial
import time
from gpiozero import LED

led = LED(17)
ser = serial.Serial('/dev/ttyACM0', 9600, timeout=1)
time.sleep(2)               # opening the port resets the Uno: wait until it has booted
ser.reset_input_buffer()
ser.write(b'?\\n')           # ask for the current button state
print('Waiting for the button on the Arduino...')

while True:
    line = ser.readline().decode('utf-8').strip()
    if line == 'BTN:1':
        led.on()
        print('Button pressed  -> LED on')
    elif line == 'BTN:0':
        led.off()
        print('Button released -> LED off')
`;
