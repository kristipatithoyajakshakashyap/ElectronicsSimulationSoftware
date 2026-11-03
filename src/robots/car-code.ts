// Starter programs for the prebuilt robot car, generated for the exact configuration and pin map, in the
// languages its board really runs: Arduino C++ (Uno / ESP32 / Pico), MicroPython (ESP32 / Pico) and Python 3
// with gpiozero on a Raspberry Pi. Behaviour: line follower (line sensors), else obstacle avoider (ultrasonic),
// else a drive demo; keyboard driving (W A S D, space, M for auto) through Serial / the keyboard module.
import { CONTROLLERS, PinAlloc } from './common.ts';
import { CAR_CLASSES, carPins, type CarCfg } from './car.ts';

const join = (l: (string | null | false | undefined)[]) => l.filter((x) => x !== null && x !== false && x !== undefined).join('\n');

export function carStarter(cfg: CarCfg, lang: string): string {
  const c = CONTROLLERS[cfg.controller];
  if (lang === 'python') return c.id === 'rpi' ? piPython(cfg) : microPython(cfg);
  return cpp(cfg);
}

// ---------------------------------------------------------------- Arduino C++
function cpp(cfg: CarCfg) {
  const { pins: p, alloc: al } = carPins(cfg);
  const T = (g: number | null) => al.code(g);
  const esp = cfg.controller === 'esp32';
  const mec = cfg.drive === 'mecanum', ack = cfg.drive === 'ackermann';
  const drv = cfg.driver === 'drv8833';
  const motorConst = p.motors.map((m) => `const int ${m.id}_A = ${T(m.a)}, ${m.id}_B = ${T(m.b)}${drv ? '' : `, ${m.id}_EN = ${T(m.en)}`};   // ${m.id === 'L' ? 'left' : m.id === 'R' ? 'right' : m.id === 'D' ? 'drive' : m.id} motor`);
  const sensors = [
    p.line.length ? `const int LINE[${p.line.length}] = { ${p.line.map(T).join(', ')} };   // HIGH = black line under the sensor` : null,
    p.trig !== null ? `const int TRIG = ${T(p.trig)}, ECHO = ${T(p.echo)};   // HC-SR04 ultrasonic` : null,
    p.scan !== null ? `const int SCAN_SERVO = ${T(p.scan)};` : null,
    p.steer !== null ? `const int STEER_SERVO = ${T(p.steer)};   // 90 = straight, < 90 left, > 90 right` : null,
    p.irL !== null ? `const int IR_LEFT = ${T(p.irL)}, IR_RIGHT = ${T(p.irR)};   // LOW = obstacle` : null,
    p.encL !== null ? `const int ENC_LEFT = ${T(p.encL)}, ENC_RIGHT = ${T(p.encR)};   // 20 slots per turn` : null,
  ];
  const servos = [p.scan !== null && 'Servo scanServo;', p.steer !== null && 'Servo steering;'];
  const motorFn = drv
    ? `// DRV8833: PWM on one input sets the speed, the other input low (swap for reverse).
void setMotor(int a, int b, int speed) {   // speed -255 .. 255
  speed = constrain(speed, -255, 255);
  if (speed >= 0) { analogWrite(a, speed); analogWrite(b, 0); }
  else { analogWrite(a, 0); analogWrite(b, -speed); }
}`
    : `// ${cfg.driver === 'l298n' ? 'L298N' : 'TB6612'}: IN1/IN2 set the direction, PWM on EN sets the speed.
void setMotor(int en, int a, int b, int speed) {   // speed -255 .. 255
  speed = constrain(speed, -255, 255);
  digitalWrite(a, speed > 0 ? HIGH : LOW);
  digitalWrite(b, speed < 0 ? HIGH : LOW);
  analogWrite(en, abs(speed));
}`;
  const call = (id: string, v: string) => (drv ? `setMotor(${id}_A, ${id}_B, ${v});` : `setMotor(${id}_EN, ${id}_A, ${id}_B, ${v});`);
  const driveFn = mec
    ? `// Mecanum: each wheel on its own channel. Forward = all forward; strafe right = FL and RR forward, FR and RL back.
void drive4(int fl, int fr, int rl, int rr) { ${call('FL', 'fl')} ${call('FR', 'fr')} ${call('RL', 'rl')} ${call('RR', 'rr')} }
void drive(int left, int right) { drive4(left, right, left, right); }
void strafe(int speed) { drive4(speed, -speed, -speed, speed); }   // + = right`
    : ack
      ? `// Car steering: one drive motor and a steering servo.
void drive(int speed) { ${call('D', 'speed')} }
void steer(int angle) { steering.write(constrain(angle, 55, 125)); }`
      : `// Skid steering: left and right side. drive(150, 150) forward, drive(-120, 120) spin left.
void drive(int left, int right) { ${call('L', 'left')} ${call('R', 'right')} }`;
  const stop = ack ? 'drive(0); steer(90);' : 'drive(0, 0);';
  const fwd = (s: string) => (ack ? `steer(90); drive(${s});` : `drive(${s}, ${s});`);
  const left = (s: string) => (ack ? `steer(60); drive(${s});` : `drive(-${s}, ${s});`);
  const right = (s: string) => (ack ? `steer(120); drive(${s});` : `drive(${s}, -${s});`);
  const keys = join([
    'void handleKey(char c) {',
    '  manual = true;',
    '  lastKey = millis();',
    '  switch (c) {',
    `    case 'w': ${fwd('200')} break;`,
    `    case 's': ${ack ? 'steer(90); drive(-160);' : 'drive(-180, -180);'} break;`,
    `    case 'a': ${left('170')} break;`,
    `    case 'd': ${right('170')} break;`,
    mec && "    case 'q': strafe(-200); break;",
    mec && "    case 'e': strafe(200); break;",
    `    case ' ': ${stop} break;`,
    "    case 'm': manual = false; Serial.println(\"AUTO mode\"); break;",
    '  }',
    '}',
  ]);
  let behaviour: string;
  let helpers = '';
  if (p.line.length) {
    const n = p.line.length;
    helpers = `int lastSide = 0;   // which side the line was seen last (-1 left, 1 right)`;
    behaviour = n === 5
      ? join([
        '  // 5-channel line following: weighted position of the line under the array, then steer towards it.',
        '  int weight[5] = { -2, -1, 0, 1, 2 };',
        '  int sum = 0, count = 0;',
        '  for (int i = 0; i < 5; i++) if (digitalRead(LINE[i]) == HIGH) { sum += weight[i]; count++; }',
        '  if (count == 0) {   // lost the line: turn towards where it was last seen',
        `    if (lastSide < 0) { ${left('130')} } else { ${right('130')} }`,
        '    return;',
        '  }',
        '  int error = sum * 10 / count;   // -20 .. 20',
        '  lastSide = error < 0 ? -1 : error > 0 ? 1 : lastSide;',
        ack ? '  steer(90 + error * 1.5);\n  drive(150);' : '  int turn = error * 6;\n  drive(140 + turn, 140 - turn);',
      ])
      : join([
        '  // 3-channel line following: keep the line under the centre sensor.',
        `  int l = digitalRead(LINE[0]), c = digitalRead(LINE[1]), r = digitalRead(LINE[2]);`,
        `  if (c && !l && !r) { ${fwd('160')} }`,
        `  else if (l) { ${ack ? 'steer(62); drive(140);' : 'drive(-60, 170);'} lastSide = -1; }`,
        `  else if (r) { ${ack ? 'steer(118); drive(140);' : 'drive(170, -60);'} lastSide = 1; }`,
        `  else if (c) { ${fwd('150')} }`,
        `  else if (lastSide < 0) { ${left('130')} }   // line lost: search towards the last side`,
        `  else { ${right('130')} }`,
      ]);
  } else if (p.trig !== null) {
    helpers = join([
      'long distanceCm() {',
      '  digitalWrite(TRIG, LOW);',
      '  delayMicroseconds(2);',
      '  digitalWrite(TRIG, HIGH);   // 10 µs pulse starts a measurement',
      '  delayMicroseconds(10);',
      '  digitalWrite(TRIG, LOW);',
      '  long us = pulseIn(ECHO, HIGH, 30000);   // echo time (0 = nothing within ~5 m)',
      '  return us == 0 ? 400 : us / 58;',
      '}',
      p.scan !== null && 'long look(int angle) { scanServo.write(angle); delay(300); return distanceCm(); }',
    ]);
    behaviour = join([
      '  // Obstacle avoidance: drive until something is closer than 25 cm, then turn away from it.',
      '  long d = distanceCm();',
      `  if (d > 25) { ${fwd('170')} return; }`,
      `  ${stop}`,
      p.scan !== null
        ? join(['  long leftCm = look(160), rightCm = look(20);', '  scanServo.write(90);', `  if (leftCm > rightCm) { ${left('170')} } else { ${right('170')} }`, '  delay(450);'])
        : join([`  ${ack ? 'steer(90); drive(-150);' : 'drive(-150, -150);'}`, '  delay(350);', `  ${right('170')}`, '  delay(450);']),
    ]);
  } else {
    behaviour = join([
      mec ? '  // Demo: forward, strafe right, back, strafe left.' : '  // Demo: drive a square (forward, turn right) — add sensors in Properties for line / obstacle modes.',
      `  ${fwd('180')}`,
      '  delay(1500);',
      mec ? '  strafe(200);\n  delay(1500);\n  drive(-180, -180);\n  delay(1500);\n  strafe(-200);\n  delay(1500);' : `  ${right('170')}\n  delay(600);`,
    ]);
  }
  const setupPins = join([
    ...p.motors.flatMap((m) => [drv ? null : `  pinMode(${m.id}_EN, OUTPUT);`, `  pinMode(${m.id}_A, OUTPUT);`, `  pinMode(${m.id}_B, OUTPUT);`]),
    p.line.length ? `  for (int i = 0; i < ${p.line.length}; i++) pinMode(LINE[i], INPUT);` : null,
    p.trig !== null ? '  pinMode(TRIG, OUTPUT);\n  pinMode(ECHO, INPUT);' : null,
    p.irL !== null ? '  pinMode(IR_LEFT, INPUT);\n  pinMode(IR_RIGHT, INPUT);' : null,
    p.encL !== null ? '  pinMode(ENC_LEFT, INPUT);\n  pinMode(ENC_RIGHT, INPUT);' : null,
    p.scan !== null ? '  scanServo.attach(SCAN_SERVO);\n  scanServo.write(90);' : null,
    p.steer !== null ? '  steering.attach(STEER_SERVO);\n  steer(90);' : null,
  ]);
  return join([
    `// ${CAR_CLASSES[cfg.style].label} — ${CONTROLLERS[cfg.controller].label.split(' (')[0]}`,
    '// Starter program generated for this configuration (Docs › On your bench explains every line).',
    '// Keyboard: turn on "Keyboard → board" next to the Serial Monitor, then W A S D drive, space stops,',
    `// ${mec ? 'Q / E strafe, ' : ''}M returns to the automatic mode.`,
    servos.some(Boolean) ? (esp ? '#include <ESP32Servo.h>' : '#include <Servo.h>') : null,
    '',
    ...motorConst,
    ...sensors,
    ...servos,
    '',
    'bool manual = false;          // true after a key: drive by keyboard',
    'unsigned long lastKey = 0;',
    helpers || null,
    '',
    motorFn,
    '',
    driveFn,
    '',
    keys,
    '',
    'void setup() {',
    '  Serial.begin(9600);',
    setupPins,
    `  ${stop}`,
    '  Serial.println("Robot car ready. Keys: W A S D, space, M = auto");',
    '}',
    '',
    'void loop() {',
    '  while (Serial.available()) handleKey(Serial.read());',
    `  if (manual) { if (millis() - lastKey > 350) { ${stop} } return; }   // a held key repeats; stop when released`,
    behaviour,
    '}',
    '',
  ]);
}

// ---------------------------------------------------------------- Raspberry Pi (Python 3, gpiozero)
function piPython(cfg: CarCfg) {
  const { pins: p } = carPins(cfg);
  const drv = cfg.driver === 'drv8833', mec = cfg.drive === 'mecanum', ack = cfg.drive === 'ackermann';
  const motor = (m: { id: string; en: number | null; a: number | null; b: number | null }) => `${m.id.toLowerCase()}_motor = Motor(forward=${m.a}, backward=${m.b}${drv ? '' : `, enable=${m.en}`})   # ${m.id} motor (BCM pins)`;
  const imports = ['Motor', p.line.length && 'DigitalInputDevice', p.trig !== null && 'DistanceSensor', (p.scan !== null || p.steer !== null) && 'AngularServo', p.irL !== null && 'DigitalInputDevice'].filter(Boolean);
  const set = (id: string, v: string) => `set_motor(${id.toLowerCase()}_motor, ${v})`;
  return join([
    `# ${CAR_CLASSES[cfg.style].label} — Raspberry Pi 4 (Python 3 + gpiozero)`,
    '# Starter program generated for this configuration (Docs › On your bench explains every line).',
    '# Keyboard: turn on "Keyboard → board" next to the Serial Monitor; hold W A S D to drive, space stops,',
    `# ${mec ? 'Q / E strafe, ' : ''}M returns to the automatic mode.`,
    `from gpiozero import ${[...new Set(imports)].join(', ')}`,
    'from time import sleep, monotonic',
    'import keyboard',
    '',
    ...p.motors.map(motor),
    p.line.length ? `line = [DigitalInputDevice(pin) for pin in (${p.line.join(', ')})]   # 1 = black line` : null,
    p.trig !== null ? `sonar = DistanceSensor(echo=${p.echo}, trigger=${p.trig}, max_distance=4)` : null,
    p.scan !== null ? `scan = AngularServo(${p.scan}, min_angle=0, max_angle=180)` : null,
    p.steer !== null ? `steering = AngularServo(${p.steer}, min_angle=0, max_angle=180)   # 90 = straight` : null,
    p.irL !== null ? `ir_left, ir_right = DigitalInputDevice(${p.irL}), DigitalInputDevice(${p.irR})   # 0 = obstacle` : null,
    '',
    'def set_motor(motor, speed):',
    '    """speed -1.0 .. 1.0"""',
    '    speed = max(-1.0, min(1.0, speed))',
    '    if speed > 0:',
    '        motor.forward(speed)',
    '    elif speed < 0:',
    '        motor.backward(-speed)',
    '    else:',
    '        motor.stop()',
    '',
    mec
      ? join(['def drive4(fl, fr, rl, rr):', `    ${set('FL', 'fl')}`, `    ${set('FR', 'fr')}`, `    ${set('RL', 'rl')}`, `    ${set('RR', 'rr')}`, '', 'def drive(left, right):', '    drive4(left, right, left, right)', '', 'def strafe(speed):  # + = right', '    drive4(speed, -speed, -speed, speed)'])
      : ack
        ? join(['def drive(speed):', `    ${set('D', 'speed')}`, '', 'def steer(angle):', '    steering.angle = max(55, min(125, angle))'])
        : join(['def drive(left, right):', `    ${set('L', 'left')}`, `    ${set('R', 'right')}`]),
    '',
    'def stop():',
    ack ? '    drive(0)\n    steer(90)' : '    drive(0, 0)',
    '',
    'def keyboard_drive():',
    '    """True while a driving key is held (manual mode)."""',
    "    if keyboard.is_pressed('w'):",
    ack ? '        steer(90); drive(0.8)' : '        drive(0.8, 0.8)',
    "    elif keyboard.is_pressed('s'):",
    ack ? '        steer(90); drive(-0.6)' : '        drive(-0.7, -0.7)',
    "    elif keyboard.is_pressed('a'):",
    ack ? '        steer(60); drive(0.6)' : '        drive(-0.6, 0.6)',
    "    elif keyboard.is_pressed('d'):",
    ack ? '        steer(120); drive(0.6)' : '        drive(0.6, -0.6)',
    mec ? "    elif keyboard.is_pressed('q'):\n        strafe(-0.8)\n    elif keyboard.is_pressed('e'):\n        strafe(0.8)" : null,
    "    elif keyboard.is_pressed('space'):",
    '        stop()',
    '    else:',
    '        return False',
    '    return True',
    '',
    'manual = False',
    p.line.length ? 'last_side = 0' : null,
    'while True:',
    "    if keyboard.is_pressed('m'):",
    '        manual = False',
    '    if keyboard_drive():',
    '        manual = True',
    '    elif manual:',
    '        stop()',
    '    else:',
    ...(p.line.length
      ? (p.line.length === 5
        ? ['        # 5-channel line following', '        seen = [s.value for s in line]', '        if any(seen):', '            error = sum(w for w, s in zip((-2, -1, 0, 1, 2), seen) if s) / sum(seen)',
          '            last_side = -1 if error < 0 else (1 if error > 0 else last_side)', ack ? '            steer(90 + error * 15); drive(0.6)' : '            drive(0.55 + error * 0.25, 0.55 - error * 0.25)',
          '        elif last_side < 0:', ack ? '            steer(60); drive(0.5)' : '            drive(-0.5, 0.5)', '        else:', ack ? '            steer(120); drive(0.5)' : '            drive(0.5, -0.5)']
        : ['        # 3-channel line following', '        l, c, r = (s.value for s in line)', '        if c and not l and not r:', ack ? '            steer(90); drive(0.65)' : '            drive(0.65, 0.65)',
          '        elif l:', ack ? '            steer(62); drive(0.55)' : '            drive(-0.25, 0.7)', '            last_side = -1', '        elif r:', ack ? '            steer(118); drive(0.55)' : '            drive(0.7, -0.25)', '            last_side = 1',
          '        elif last_side < 0:', ack ? '            steer(60); drive(0.5)' : '            drive(-0.5, 0.5)', '        else:', ack ? '            steer(120); drive(0.5)' : '            drive(0.5, -0.5)'])
      : p.trig !== null
        ? ['        # Obstacle avoidance: turn away when something is closer than 25 cm', '        if sonar.distance > 0.25:', ack ? '            steer(90); drive(0.7)' : '            drive(0.7, 0.7)', '        else:', '            stop()',
          ...(p.scan !== null ? ['            scan.angle = 160; sleep(0.3); left_m = sonar.distance', '            scan.angle = 20; sleep(0.3); right_m = sonar.distance', '            scan.angle = 90', ack ? '            steer(60 if left_m > right_m else 120); drive(0.6)' : '            drive(-0.7, 0.7) if left_m > right_m else drive(0.7, -0.7)']
            : [ack ? '            steer(90); drive(-0.6)' : '            drive(-0.6, -0.6)', '            sleep(0.35)', ack ? '            steer(120); drive(0.6)' : '            drive(0.7, -0.7)']),
          '            sleep(0.45)']
        : [mec ? '        drive(0.7, 0.7); sleep(1.5); strafe(0.8); sleep(1.5); drive(-0.7, -0.7); sleep(1.5); strafe(-0.8); sleep(1.5)' : ack ? '        steer(90); drive(0.7); sleep(1.5); steer(120); sleep(1)' : '        drive(0.7, 0.7); sleep(1.5); drive(0.6, -0.6); sleep(0.6)']),
    '    sleep(0.02)',
    '',
  ]);
}

// ---------------------------------------------------------------- MicroPython (ESP32 / Pico)
function microPython(cfg: CarCfg) {
  const { pins: p } = carPins(cfg);
  const drv = cfg.driver === 'drv8833', mec = cfg.drive === 'mecanum', ack = cfg.drive === 'ackermann';
  const motor = (m: { id: string; en: number | null; a: number | null; b: number | null }) => {
    const n = m.id.toLowerCase();
    return drv
      ? `${n}_a = PWM(Pin(${m.a})); ${n}_a.freq(1000)\n${n}_b = PWM(Pin(${m.b})); ${n}_b.freq(1000)`
      : `${n}_en = PWM(Pin(${m.en})); ${n}_en.freq(1000)\n${n}_a = Pin(${m.a}, Pin.OUT)\n${n}_b = Pin(${m.b}, Pin.OUT)`;
  };
  const set = (id: string, v: string) => `set_motor('${id.toLowerCase()}', ${v})`;
  return join([
    `# ${CAR_CLASSES[cfg.style].label} — ${CONTROLLERS[cfg.controller].label.split(' (')[0]} (MicroPython)`,
    '# Starter program generated for this configuration (Docs › On your bench explains every line).',
    'from machine import Pin, PWM, time_pulse_us',
    'import time',
    '',
    ...p.motors.map(motor),
    p.line.length ? `line = [Pin(n, Pin.IN) for n in (${p.line.join(', ')})]   # 1 = black line` : null,
    p.trig !== null ? `trig = Pin(${p.trig}, Pin.OUT)\necho = Pin(${p.echo}, Pin.IN)` : null,
    p.scan !== null ? `scan = PWM(Pin(${p.scan})); scan.freq(50)` : null,
    p.steer !== null ? `steering = PWM(Pin(${p.steer})); steering.freq(50)` : null,
    '',
    'MOTORS = { ' + p.motors.map((m) => `'${m.id.toLowerCase()}': (${drv ? `${m.id.toLowerCase()}_a, ${m.id.toLowerCase()}_b` : `${m.id.toLowerCase()}_en, ${m.id.toLowerCase()}_a, ${m.id.toLowerCase()}_b`})`).join(', ') + ' }',
    '',
    'def set_motor(name, speed):',
    '    """speed -1.0 .. 1.0"""',
    '    speed = max(-1.0, min(1.0, speed))',
    drv
      ? join(['    a, b = MOTORS[name]', '    a.duty_u16(int(speed * 65535) if speed > 0 else 0)', '    b.duty_u16(int(-speed * 65535) if speed < 0 else 0)'])
      : join(['    en, a, b = MOTORS[name]', '    a.value(1 if speed > 0 else 0)', '    b.value(1 if speed < 0 else 0)', '    en.duty_u16(int(abs(speed) * 65535))']),
    '',
    (p.scan !== null || p.steer !== null) ? join(['def servo_write(pwm, angle):', '    us = 500 + angle * 2000 // 180   # 0..180° = 500..2500 µs pulses at 50 Hz', '    pwm.duty_u16(us * 65535 // 20000)', '']) : null,
    mec
      ? join(['def drive4(fl, fr, rl, rr):', `    ${set('FL', 'fl')}`, `    ${set('FR', 'fr')}`, `    ${set('RL', 'rl')}`, `    ${set('RR', 'rr')}`, '', 'def drive(left, right):', '    drive4(left, right, left, right)', '', 'def strafe(speed):', '    drive4(speed, -speed, -speed, speed)'])
      : ack
        ? join(['def drive(speed):', `    ${set('D', 'speed')}`, '', 'def steer(angle):', '    servo_write(steering, max(55, min(125, angle)))'])
        : join(['def drive(left, right):', `    ${set('L', 'left')}`, `    ${set('R', 'right')}`]),
    '',
    p.trig !== null ? join(['def distance_cm():', '    trig.value(0); time.sleep_us(2)', '    trig.value(1); time.sleep_us(10); trig.value(0)', '    t = time_pulse_us(echo, 1, 30000)', '    return 400 if t < 0 else t / 58', '']) : null,
    p.line.length ? 'last_side = 0' : null,
    ack ? 'steer(90)' : null,
    'while True:',
    ...(p.line.length
      ? ['    seen = [s.value() for s in line]', p.line.length === 5 ? '    l, c, r = seen[1] or seen[0], seen[2], seen[3] or seen[4]' : '    l, c, r = seen',
        '    if c and not l and not r:', ack ? '        steer(90); drive(0.65)' : '        drive(0.65, 0.65)', '    elif l:', ack ? '        steer(62); drive(0.55)' : '        drive(-0.25, 0.7)', '        last_side = -1',
        '    elif r:', ack ? '        steer(118); drive(0.55)' : '        drive(0.7, -0.25)', '        last_side = 1', '    elif last_side < 0:', ack ? '        steer(60); drive(0.5)' : '        drive(-0.5, 0.5)', '    else:', ack ? '        steer(120); drive(0.5)' : '        drive(0.5, -0.5)']
      : p.trig !== null
        ? ['    if distance_cm() > 25:', ack ? '        steer(90); drive(0.7)' : '        drive(0.7, 0.7)', '    else:', ack ? '        steer(120); drive(-0.6)' : '        drive(-0.6, -0.6)', '        time.sleep(0.35)', ack ? '        steer(120); drive(0.6)' : '        drive(0.7, -0.7)', '        time.sleep(0.45)']
        : [ack ? '    drive(0.7); time.sleep(1.5); steer(120); time.sleep(1); steer(90)' : mec ? '    drive(0.7, 0.7); time.sleep(1.5); strafe(0.8); time.sleep(1.5)' : '    drive(0.7, 0.7); time.sleep(1.5); drive(0.6, -0.6); time.sleep(0.6)']),
    '    time.sleep_ms(20)',
    '',
  ]);
}

export { PinAlloc };
