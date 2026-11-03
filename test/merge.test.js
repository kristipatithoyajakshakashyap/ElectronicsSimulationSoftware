import { test } from 'node:test';
import assert from 'node:assert/strict';
import { merge3 } from '../src/code/merge.js';

const base = ['const int LED_PIN = 13;', '', 'void setup() {', '  pinMode(LED_PIN, OUTPUT);', '}', '', 'void loop() {', '  digitalWrite(LED_PIN, HIGH);', '  delay(500);', '}'].join('\n');

test('user edit in loop() is kept while the generator adds a button', () => {
  const mine = base.replace('delay(500);', 'delay(100);   // faster');
  const theirs = ['const int LED_PIN = 13;', 'const int BUTTON_PIN = 2;', '', 'void setup() {', '  pinMode(LED_PIN, OUTPUT);', '  pinMode(BUTTON_PIN, INPUT_PULLUP);', '}', '', 'void loop() {', '  digitalWrite(LED_PIN, HIGH);', '  delay(500);', '}'].join('\n');
  const r = merge3(base, mine, theirs);
  assert.equal(r.conflicts, 0);
  assert.match(r.text, /const int BUTTON_PIN = 2;/);
  assert.match(r.text, /pinMode\(BUTTON_PIN, INPUT_PULLUP\);/);
  assert.match(r.text, /delay\(100\);   \/\/ faster/);
});

test('pin moved in the wiring updates the constant; user lines elsewhere stay', () => {
  const mine = base.replace('void loop() {', 'void loop() {\n  Serial.println("tick");');
  const theirs = base.replace('LED_PIN = 13', 'LED_PIN = 9');
  const r = merge3(base, mine, theirs);
  assert.equal(r.conflicts, 0);
  assert.match(r.text, /LED_PIN = 9/);
  assert.match(r.text, /Serial\.println\("tick"\);/);
});

test('both changed the same line: the user version wins and a conflict is reported', () => {
  const mine = base.replace('LED_PIN = 13', 'LED_PIN = 12');
  const theirs = base.replace('LED_PIN = 13', 'LED_PIN = 9');
  const r = merge3(base, mine, theirs);
  assert.equal(r.conflicts, 1);
  assert.match(r.text, /LED_PIN = 12/);
});
