// General guides (robot-specific build guides live next to each robot: src/robots/*/docs.ts).
import { registerGuide } from './registry.ts';

registerGuide({
  id: 'start-robotics', title: 'Start here: robotics in OpenBench', icon: 'robot', group: 'Learn',
  summary: 'Prebuilt or from scratch, which language, and how testing works.',
  body: () => `# Start here: robotics in OpenBench

OpenBench lets you build three kinds of robots and test them with real physics:

| Robot | What it does | Typical first project |
|---|---|---|
| **Robot car** | Drives on wheels (2WD, 4WD, mecanum) | Line follower, obstacle avoider |
| **Robot arm** | Moves joints with servos and grips objects | Pick a cube and drop it in a bin |
| **Drone** | Flies with 4, 5 or 6 propellers | Take off, hover, land |

## Two ways to start
1. **Prebuilt** — drag *Robot car*, *Robot arm* or *Drone* from the Parts library (category **Robots**). Everything is already assembled and wired. Change any option (wheels, propellers, controller, sensors, style) in **Properties**. Its own doc appears at the top of this Docs list with the parts, the pin map and the starter code explained.
2. **From scratch** — place a **frame** (drone frame, car chassis or arm base), mount the components on it (motors, propellers, wheels, servos, battery, controller), wire them and write the code. Follow the *Build a … from scratch* guides below.

## Which language?
The board decides, exactly as in the real world:

| Board | Languages |
|---|---|
| Arduino Uno / Nano / Mega | **C++ only** (Arduino) |
| ESP32 / Raspberry Pi Pico | C++ (Arduino) **or** MicroPython |
| Raspberry Pi 4 / 5 (companion computer) | **Python** (and C++) |

## How testing works
1. Write or generate the code (Code panel → **Generate code from the circuit**).
2. Press **Run** (F5). The code runs on the board on the bench.
3. Open the **Play area** (view switch above the bench, or the *arena.play* file in the Code workspace). The robot there follows your code, and its sensors read the arena.
4. Use **Keyboard → board** next to the Serial Monitor to drive with your keyboard.

> **Tip** — Start with the *Line track* arena and the prebuilt robot car: its starter code already follows the line.
`,
});

registerGuide({
  id: 'play-area', title: 'Using the Play area', icon: 'arena', group: 'Learn',
  summary: 'Arenas, cameras, reset, full screen and what sensors see.',
  body: () => `# Using the Play area

The Play area is a separate 3D world with real physics (gravity, friction, collisions). Robots on the bench appear here; the code that runs on the bench drives them.

## Open it
- **Studio:** the view switch above the bench → **Play area**.
- **Code workspace:** Explorer → *circuit* → **arena.play**.
- **Full screen:** the **Full screen** button in the Play area (Esc leaves it).

## Arenas
| Arena | Use it for |
|---|---|
| Sandbox | First drives, flights and arm moves |
| Line track | Line following with IR sensors or a camera |
| Figure-8 & junctions | Harder line following, crossings, gaps |
| Obstacle maze | Ultrasonic / IR obstacle avoidance, path finding |
| Pick & place | The robot arm: cubes, balls and bins |
| Flight field | Drones: landing pad, gates, height poles |
| Vision room | Camera colour and object detection |

## Cameras
- **Free** — drag to orbit, right-drag to pan, wheel to zoom.
- **Chase** — follows behind the robot.
- **Top** — straight down, good for line following.
- **FPV** — what the robot's camera sees.

## What sensors read here
| Sensor | Reads |
|---|---|
| Ultrasonic / ToF / IR distance | Distance to the nearest wall or object in front (ray cast) |
| IR line sensor | Brightness of the floor under it (black tape = line) |
| IMU (MPU6050) | Tilt and rotation of the robot body |
| Barometer / altitude | Height above the floor |
| GPS | Position in the field |
| Camera | A rendered image of the arena from the robot |

> **Tip** — Press **Reset** to put the robot and the objects back at the start without stopping the code.
`,
});

registerGuide({
  id: 'keyboard', title: 'Keyboard control (Keyboard → board)', icon: 'keyboard', group: 'Learn',
  summary: 'Drive or fly with your PC keyboard, the way real projects do it.',
  body: () => `# Keyboard control

Turn on **⌨ Keyboard → board** next to the Serial Monitor. While it is on, your keys go to the running program (the normal shortcuts pause). **Esc** turns it off. Typing in the editor is never captured.

What the program receives depends on the board — the same as on real hardware:

## Arduino (C++): keys arrive on Serial
On a real Arduino, the PC sends keys through the USB serial port. Read them with \`Serial.read()\`:

\`\`\`cpp
void setup() { Serial.begin(9600); }

void loop() {
  if (Serial.available()) {
    char c = Serial.read();
    if (c == 'w') forward();
    else if (c == 's') backward();
    else if (c == 'a') left();
    else if (c == 'd') right();
    else if (c == ' ') stop();
  }
}
\`\`\`
Arrow keys arrive as the terminal sequences \`ESC [ A/B/C/D\`, Enter as \`'\\n'\`.

## Raspberry Pi (Python): the keyboard module
Held keys are visible to \`keyboard.is_pressed()\` — hold W to keep driving:

\`\`\`python
import keyboard
from gpiozero import Robot
from time import sleep

robot = Robot(left=(17, 27), right=(22, 23))

while True:
    if keyboard.is_pressed('w'):
        robot.forward()
    elif keyboard.is_pressed('s'):
        robot.backward()
    elif keyboard.is_pressed('a'):
        robot.left()
    elif keyboard.is_pressed('d'):
        robot.right()
    else:
        robot.stop()
    sleep(0.02)
\`\`\`
Also available: \`keyboard.read_key()\`, \`keyboard.wait('space')\`, \`keyboard.on_press_key('w', handler)\`, \`input()\` and \`sys.stdin.read(1)\`.

## MicroPython (ESP32 / Pico): sys.stdin
\`\`\`python
import sys
while True:
    c = sys.stdin.read(1)
    if c == 'w':
        print('forward')
\`\`\`

> **Note** — Keys are sent only while the simulation runs. Key names: letters, digits, space, enter, esc, up, down, left, right, shift.
`,
});

registerGuide({
  id: 'vision', title: 'Camera & vision', icon: 'eye', group: 'Learn',
  summary: 'Line following and object / colour detection with a robot camera: OpenCV on the Pi, an AI vision camera in C++, MicroPython.',
  body: () => `# Camera & vision

Give a robot a camera (Properties › **Camera**) and open the **Play area**: the picture-in-picture shows what it sees, and your program gets the same picture.

## Raspberry Pi — Python with OpenCV
The standard Pi way: **picamera2** gives the picture as an array, **cv2** (OpenCV) finds things in it.
\`\`\`python
import cv2
from picamera2 import Picamera2

cam = Picamera2()
cam.configure(cam.create_preview_configuration(main={"size": (320, 240)}))
cam.start()
while True:
    frame = cam.capture_array()                          # 240 × 320 × 3 (RGB)
    gray = cv2.cvtColor(frame, cv2.COLOR_RGB2GRAY)
    _, mask = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)   # dark line → white
    roi = mask[180:240, :]                                # only the bottom of the picture
    m = cv2.moments(roi)
    if m["m00"] > 0:
        cx = int(m["m10"] / m["m00"])                     # line centre: 160 = straight ahead
        print("steer", cx - 160)
\`\`\`
**Colour objects:** \`hsv = cv2.cvtColor(frame, cv2.COLOR_RGB2HSV)\`, \`mask = cv2.inRange(hsv, (0, 120, 70), (8, 255, 255))\` (red), then \`contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)\` and \`cv2.boundingRect(c)\` / \`cv2.contourArea(c)\` for each one.

| Supported | |
|---|---|
| Capture | \`Picamera2().capture_array()\`, \`cv2.VideoCapture(0).read()\` |
| Convert | \`cvtColor\` (BGR/RGB ↔ HSV / GRAY), \`GaussianBlur\`, \`blur\`, \`medianBlur\` |
| Masks | \`threshold\` (BINARY, BINARY_INV, OTSU), \`inRange\`, \`bitwise_and\`, \`bitwise_not\`, \`countNonZero\` |
| Shapes | \`findContours\`, \`contourArea\`, \`boundingRect\`, \`minEnclosingCircle\`, \`moments\` |
| Arrays | \`img.shape\`, \`img[y, x]\`, \`img[y0:y1, x0:x1]\` |

## Arduino / ESP32 / Pico — C++ with an AI vision camera
An AI vision camera does the image work itself and sends results over I2C (HuskyLens-class API). Choose an algorithm, then read **arrows** (line tracking) or **blocks** (colours, objects).
\`\`\`cpp
#include <HUSKYLENS.h>
#include <Wire.h>
HUSKYLENS cam;

void setup() {
  Serial.begin(115200);
  Wire.begin();
  cam.begin(Wire);
  cam.writeAlgorithm(ALGORITHM_LINE_TRACKING);   // or ALGORITHM_COLOR_RECOGNITION
}

void loop() {
  if (cam.request() && cam.available()) {
    HUSKYLENSResult r = cam.read();
    int error = r.xTarget - 160;                 // where the line goes: − left, + right
    Serial.println(error);
  }
  delay(50);
}
\`\`\`
Colour recognition knows **ID 1 red, 2 green, 3 blue, 4 yellow**; each block has \`xCenter\`, \`yCenter\`, \`width\`, \`height\` (320 × 240 picture).

## MicroPython (ESP32-CAM style)
\`import camera\`, \`camera.init(0, format=camera.GRAYSCALE, framesize=camera.FRAME_QQVGA)\`, \`buf = camera.capture()\` gives 160 × 120 grey bytes (row by row): count dark pixels left and right of the middle to steer.

## Test it
**Play area → Line track** for line following, **Vision room** for colours and objects. Put your own objects in front of the robot with the **Shape designer** (side panel › Shapes).
`,
});

registerGuide({
  id: 'serial-link', title: 'Two boards over serial: Arduino + Raspberry Pi', icon: 'link', group: 'Learn',
  summary: 'Run C++ on an Arduino and Python on a Raspberry Pi at the same time and let them talk over USB or TX/RX wires.',
  body: () => `# Two boards over serial: Arduino + Raspberry Pi

A common real setup: the **Arduino** does the fast, simple I/O (buttons, sensors, motors) in **C++**, the **Raspberry Pi** does the thinking in **Python** (camera, network, logic). They talk over a **serial** (UART) link with text lines.

[Open the example: Arduino button → Raspberry Pi LED](#cmd:example.serial)

## 1. Give each board its program
- The **main board** runs the run target, as before (Run / F5).
- Select the other board › Properties › **Program on this board** › pick a file, or **New program for this board** (it starts with a serial template).
- Press **Run**: both programs start together. The Serial Monitor shows every board's lines, tagged \`[Arduino Uno]\`, \`[Raspberry Pi]\`, and \`[Arduino Uno → Raspberry Pi]\` for what travels over the USB cable.

## 2. Connect them
| Way | How | On the Pi |
|---|---|---|
| **USB cable** (easiest) | Select the Arduino › Properties › **USB cable** › *Raspberry Pi USB port* | \`/dev/ttyACM0\` (Uno, Mega, Leonardo, Pico) or \`/dev/ttyUSB0\` (Nano clone, ESP32, NodeMCU) |
| **Wires (UART)** | Arduino **TX → Pi GPIO15 (RXD)**, Arduino **RX ← Pi GPIO14 (TXD)**, **GND ↔ GND** | \`/dev/serial0\` |

> **Warning** — The Pi's pins are **3.3 V only**. An Uno's TX is 5 V: put a level shifter or a **voltage divider** (1 kΩ from Arduino TX, 2 kΩ to GND, the middle to GPIO15) in between. The Pi's 3.3 V TX is high enough for the Uno's RX directly. OpenBench warns when 5 V reaches a Pi pin.

The link works only when the signal really gets there, as on a real bench: **TX goes to RX** (TX to TX does nothing), the boards need a **common GND** (a USB cable joins them), and both sides must use the **same baud rate** — otherwise the bytes arrive garbled.

## 3. Arduino side (C++)
\`\`\`cpp
void setup() {
  Serial.begin(9600);              // Serial = the USB cable and pins 0 (RX) / 1 (TX)
}
void loop() {
  Serial.println("TEMP:23.5");     // a line to the Pi
  if (Serial.available()) {
    String cmd = Serial.readStringUntil('\\n');   // waits up to 1 s (Serial.setTimeout) for the end of the line
    cmd.trim();
    if (cmd == "LED:1") digitalWrite(LED_BUILTIN, HIGH);
  }
  delay(500);
}
\`\`\`
Other ports: \`Serial1\`–\`Serial3\` on a Mega (pins 18/19, 16/17, 14/15), \`Serial1\` on a Leonardo / Pico (Arduino core), \`Serial2.begin(9600, SERIAL_8N1, 16, 17)\` on an ESP32, or \`SoftwareSerial link(10, 11);\` on any two pins of an Uno.

## 4. Raspberry Pi side (Python, pyserial)
\`\`\`python
import serial, time
ser = serial.Serial('/dev/ttyACM0', 9600, timeout=1)
time.sleep(2)                       # opening the port resets an Uno: let it boot
ser.reset_input_buffer()
while True:
    ser.write(b'LED:1\\n')
    line = ser.readline().decode('utf-8').strip()   # '' after the 1 s timeout
    if line:
        print(line)
\`\`\`
\`ser.in_waiting\`, \`ser.read(n)\`, \`ser.read_until(b'\\n')\`, \`ser.close()\` work as in pyserial. In C++ on the Pi use **wiringSerial**: \`int fd = serialOpen("/dev/ttyACM0", 9600); serialPuts(fd, "LED:1\\n"); while (serialDataAvail(fd) > 0) putchar(serialGetchar(fd));\`

## 5. MicroPython boards (Pico, ESP32)
\`\`\`python
from machine import UART, Pin
uart = UART(1, baudrate=9600, tx=Pin(4), rx=Pin(5))   # Pico UART1
uart.write('hello\\n')
if uart.any():
    print(uart.readline())
\`\`\`
A MicroPython board plugged into the Pi's USB shows up as \`/dev/ttyACM0\`; whatever it \`print()\`s, the Pi reads with pyserial.

## Things that behave like real hardware
- **Reset on open:** pyserial opening an Uno / Nano / Mega / ESP32 restarts it; bytes sent in the first second are lost. Wait ~2 s, then talk.
- **Speed:** a byte takes 10 bit times: about 1 ms at 9600 baud.
- **Buffers:** an Uno keeps only **64 bytes** that it has not read yet; anything more is dropped (\`Serial.available()\` stops growing). Read often, keep messages short.
- **Text lines** (\`\\n\` at the end) are the easiest protocol: \`readStringUntil('\\n')\` on the Arduino, \`readline()\` on the Pi.
`,
});
