// Starting programs for boards that talk to each other over serial (a board beside the main one).
import { partDef } from '../parts/registry.ts';
import { usbDevices } from '../sim/uart.ts';
import type { Project } from '../types.ts';

/** Language a new program for this board is written in (its first language). */
export function boardLang(type: string): 'cpp' | 'python' {
  const mcu = partDef(type).mcu!;
  return (mcu.langs?.[0] as 'cpp' | 'python') || 'cpp';
}

/** A program that sends lines to and reads lines from the other board. */
export function serialTemplate(state: Project, boardId: string): { lang: 'cpp' | 'python'; text: string; ext: string } {
  const part = state.parts[boardId];
  const mcu = partDef(part.type).mcu!;
  const lang = boardLang(part.type);
  if (mcu.id === 'bcm2711') {
    const dev = usbDevices(state, boardId)[0]?.path || '/dev/serial0';
    return { lang: 'python', ext: 'py', text: `# Raspberry Pi: talk to the other board over serial (pyserial).
# ${dev === '/dev/serial0' ? 'Wired UART: GPIO14 (TXD) → RX of the other board, GPIO15 (RXD) ← its TX, plus a common GND.\n# A 5 V Arduino TX needs a level shifter or a 1 kΩ / 2 kΩ divider before GPIO15.' : `USB: the board plugged into this Pi's USB is ${dev}.`}
import serial
import time

ser = serial.Serial('${dev}', 9600, timeout=1)
time.sleep(2)                 # opening the port resets an Uno / Nano: wait for it to boot
ser.reset_input_buffer()

while True:
    ser.write(b'PING\\n')
    line = ser.readline().decode('utf-8').strip()
    if line:
        print('got:', line)
    time.sleep(1)
` };
  }
  if (lang === 'python') {
    return { lang, ext: 'py', text: `# MicroPython: talk to the other board over a UART.
from machine import UART, Pin
import time

uart = UART(1, baudrate=9600${mcu.id.startsWith('rp2') ? ', tx=Pin(4), rx=Pin(5)' : ', tx=17, rx=16'})

while True:
    if uart.any():
        line = uart.readline()
        print('got:', line)
        uart.write('OK\\n')
    time.sleep_ms(10)
` };
  }
  return { lang: 'cpp', ext: 'ino', text: `// Talk to the other board over serial.
// USB cable to a Raspberry Pi: Serial is /dev/ttyACM0 (or /dev/ttyUSB0) on the Pi.
// Wired: TX → RX of the other board, RX ← its TX, plus a common GND.

void setup() {
  Serial.begin(9600);
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  if (Serial.available()) {
    String line = Serial.readStringUntil('\\n');
    line.trim();
    if (line == "PING") {
      digitalWrite(LED_BUILTIN, !digitalRead(LED_BUILTIN));
      Serial.println("PONG");
    }
  }
}
` };
}
