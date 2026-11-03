// Autosave to browser storage, file save/load, and the starter project.
import { emptyProject, type Store } from './store.ts';
import type { Project } from '../types.ts';
import { columnX, PITCH } from '../parts/breadboard-layout.js';

const KEY = 'openbench.project.v1';

/** Fill in fields added after a project was saved (name, code). */
export function normalizeProject(p: Project): Project {
  p.name ||= 'Untitled circuit';
  p.code ||= { text: '', auto: true };
  p.codeFiles = Array.isArray(p.codeFiles) ? p.codeFiles.filter((f) => f && typeof f.id === 'string' && typeof f.text === 'string') : [];
  if (!p.runFile || (p.runFile !== 'main' && !p.codeFiles.some((f) => f.id === p.runFile))) p.runFile = 'main';
  return p;
}

export function loadAutosave(): Project | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p && p.version === 1 && p.parts && p.wires ? p : null;
  } catch {
    return null;
  }
}

export function autosave(store: Store) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  store.subscribe((reason) => {
    if (reason === 'drag') return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify(store.state)); } catch { /* storage unavailable */ }
    }, 400);
  });
}

export function downloadProject(state: Project, name = 'circuit') {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}.openbench.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function pickProjectFile(): Promise<Project> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      try {
        const file = input.files?.[0];
        if (!file) throw new Error('No file chosen');
        const p = JSON.parse(await file.text());
        if (p?.version !== 1 || !p.parts || !p.wires) throw new Error('Not an OpenBench project file');
        resolve(p);
      } catch (e) { reject(e); }
    };
    input.click();
  });
}

/** Blink circuit: D13 -> LED -> 220 Ω -> GND, laid out on the breadboard. */
export function starterProject(): Project {
  const p = emptyProject();
  p.name = 'Blink circuit';
  const part = (type: string, x: number, z: number, props: Record<string, unknown> = {}, rot = 0) => {
    const id = `p${p.nextId++}`;
    p.parts[id] = { id, type, x, z, rot, props, label: '' };
    return id;
  };
  const wire = (a: [string, string], b: [string, string], color: string, waypoints: [number, number, number][] = []) => {
    const id = `w${p.nextId++}`;
    p.wires[id] = { id, a: { part: a[0], pin: a[1] }, b: { part: b[0], pin: b[1] }, color, waypoints };
  };
  const uno = part('arduino-uno', -140, 0);
  const bb = part('breadboard', 0, 0);
  // LED: cathode in column 16, anode in column 17 (row e). Resistor: column 12 to 16 (row b).
  part('led', columnX(16) + PITCH / 2, 1.5 * PITCH, { color: 'red' });
  part('resistor', columnX(14), 4.5 * PITCH, { ohms: 220, tolerance: 5 });
  wire([uno, 'D13'], [bb, 'a17'], 'orange');
  wire([bb, 'a12'], [bb, 'bn7'], 'black');
  wire([bb, 'tn1'], [uno, 'GND'], 'black');
  wire([bb, 'tn50'], [bb, 'bn50'], 'black');
  return p;
}

/**
 * Example: two boards talking over serial. The Arduino Uno reads a push button and sends its state over the USB
 * cable plugged into the Raspberry Pi (/dev/ttyACM0); the Pi switches an LED on GPIO17 (Python, pyserial + gpiozero).
 */
export function serialDemoProject(): Project {
  const p = emptyProject();
  p.name = 'Arduino button → Raspberry Pi LED (serial)';
  const part = (type: string, x: number, z: number, props: Record<string, unknown> = {}, rot = 0, label = '') => {
    const id = `p${p.nextId++}`;
    p.parts[id] = { id, type, x, z, rot, props, label };
    return id;
  };
  const wire = (a: [string, string], b: [string, string], color: string) => {
    const id = `w${p.nextId++}`;
    p.wires[id] = { id, a: { part: a[0], pin: a[1] }, b: { part: b[0], pin: b[1] }, color, waypoints: [] };
  };
  const uno = part('arduino-uno', -140, 0, {}, 0, 'Arduino Uno');
  const bb = part('breadboard', 0, 0);
  const pi = part('rpi4', 150, 0, {}, 0, 'Raspberry Pi');
  p.parts[uno].props.usbTo = pi;                       // USB cable: Uno → Pi USB port (/dev/ttyACM0)
  // Push button across the channel: legs in columns 40 and 42, rows e and f.
  part('pushbutton', columnX(41), 0, { color: 'red' });
  wire([uno, 'D2'], [bb, 'a42'], 'yellow');           // pressing joins D2 to GND (INPUT_PULLUP: LOW = pressed)
  wire([bb, 'a40'], [bb, 'tn30'], 'black');
  wire([uno, 'GND'], [bb, 'tn1'], 'black');
  // LED on the Pi: GPIO17 → LED anode (column 17), cathode (16) → 220 Ω (16 to 12) → GND.
  part('led', columnX(16) + PITCH / 2, 1.5 * PITCH, { color: 'green' });
  part('resistor', columnX(14), 4.5 * PITCH, { ohms: 220, tolerance: 5 });
  wire([pi, 'GPIO17'], [bb, 'a17'], 'green');
  wire([bb, 'a12'], [bb, 'bn7'], 'black');
  wire([bb, 'bn50'], [bb, 'tn50'], 'black');
  wire([pi, 'GND'], [bb, 'tn45'], 'black');
  p.activeBoard = uno;
  p.code = { text: SERIAL_DEMO_UNO, lang: 'cpp', auto: false, base: '' } as Project['code'];
  p.codeFiles = [{ id: 'fpi', name: 'pi-led.py', lang: 'python', text: SERIAL_DEMO_PI, board: pi }];
  p.runFile = 'main';
  return p;
}

const SERIAL_DEMO_UNO = `// Arduino Uno: reads a push button and tells the Raspberry Pi over serial.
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

const SERIAL_DEMO_PI = `# Raspberry Pi: switches the LED on GPIO17 when the Arduino's button is pressed.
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
