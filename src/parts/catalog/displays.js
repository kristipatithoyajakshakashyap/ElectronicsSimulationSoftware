// Displays: LCD 1602 (I2C), OLED 0.96" SSD1306 (I2C), TM1637 4-digit 7-segment, MAX7219 8x8 matrix.
// Each one shows what the sketch drew through its library — but only if it is powered and wired to the right pins.
import * as THREE from 'three';
import { canvasTexture, redraw } from '../../render/textures.ts';
import { KM } from '../kit/kit.js';
import { moduleDef, pinLabels, pads } from './module.ts';
import { glyph, wiredTo } from '../../sim/libs.js';
import { ledElement } from '../sim-helpers.js';

const P = 2.54;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const BLUE = '#4f7fc4';

/** Is this display's I2C bus on the active board's SDA/SCL pins and powered? */
function i2cReady(ctx, sda = 'SDA', scl = 'SCL') {
  const mcu = ctx.sim.mcu;
  if (!mcu?.i2c || !ctx.powered('VCC', 'GND', 3)) return false;
  return wiredTo(ctx.sim, ctx.id, sda, mcu.i2c.sda) && wiredTo(ctx.sim, ctx.id, scl, mcu.i2c.scl);
}

/** Library device whose control pin drives this part's pin (TM1637 CLK, MAX7219 DIN, NeoPixel DIN). */
export function deviceOn(ctx, kind, pin) {
  const net = ctx.n(pin);
  for (const [, dev] of ctx.sim.devices || []) {
    if (dev.kind !== kind) continue;
    if (ctx.sim.topo().gpioNet.get(dev.gpio) === net) return dev;
  }
  return null;
}

// ------------------------------------------------------------ LCD 1602 with I2C backpack
const LCD_COLORS = {
  blue: { bg: '#2f6fe0', off: '#20345c', ink: '#eaf2ff', dot: 'rgba(255,255,255,0.08)' },
  green: { bg: '#a8d04a', off: '#5b6b33', ink: '#1d2a10', dot: 'rgba(0,0,0,0.06)' },
};
function drawLcd(ctx, w, h, dev, color, lit, cols = 16, rows = 2) {
  const c = LCD_COLORS[color] || LCD_COLORS.blue;
  ctx.fillStyle = lit ? c.bg : c.off;
  ctx.fillRect(0, 0, w, h);
  const cw = w / (cols + 0.6), ch = h / (rows + 0.5);
  const dot = Math.min(cw / 6, ch / 9);
  for (let r = 0; r < rows; r++) for (let col = 0; col < cols; col++) {
    const x0 = cw * 0.3 + col * cw + (cw - dot * 5.4) / 2, y0 = ch * 0.25 + r * ch + (ch - dot * 8.4) / 2;
    const chr = dev?.on ? (dev.lines[r] || '')[col] || ' ' : ' ';
    const g = glyph(chr);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 5; x++) {
      const on = y < 7 && g[y][x];
      ctx.fillStyle = on ? c.ink : c.dot;
      ctx.fillRect(x0 + x * dot * 1.08, y0 + y * dot * 1.08, dot * 0.92, dot * 0.92);
    }
  }
}
function lcdModule({ type, name, cols, rows, w, d, screen: [sw, sh], bezel: [bw, bd], holes }) {
  const header = { kind: 'terminal', bx: 4.5, by: d / 2 + 1.5 * P, dir: 'y', pins: [['GND', 'GND'], ['VCC', 'VCC (5 V)'], ['SDA', 'SDA'], ['SCL', 'SCL']] };
  const draw = (ctx, cw, ch, dev, color, lit) => drawLcd(ctx, cw, ch, dev, color, lit, cols, rows);
  return moduleDef({
    type, name, category: 'Displays',
    description: `${cols}×${rows} character LCD with PCF8574 I2C backpack (address 0x27). Use LiquidCrystal_I2C lcd(0x27, ${cols}, ${rows}); lcd.init(); lcd.backlight(); lcd.print("Hi");`,
    spec: { w, d, color: '#3c8a5a', headers: [header], holes, draw(Pt) { pads(Pt, header); header.pins.forEach(([id], i) => Pt.text(id, 7.2, header.by - i * P, 0.9, { align: 'left' })); } },
    defaults: { address: 0x27, color: 'blue' },
    inspector: [
      { key: 'address', label: 'I2C address', type: 'select', options: [{ value: 0x27, label: '0x27' }, { value: 0x3f, label: '0x3F' }] },
      { key: 'color', label: 'Backlight', type: 'select', options: [{ value: 'blue', label: 'Blue / white text' }, { value: 'green', label: 'Yellow-green / dark text' }] },
    ],
    build(k, props) {
      k.header(4, header.bx, header.by, { dir: 'y', pins: 'up' });
      k.box(bw, 7, bd, KM.black, w / 2 + 3, d / 2, { round: 0.6 });
      for (let i = 0; i < 16; i++) k.box(1, 0.5, 1.6, KM.gold, 12 + i * P, d - 2, {});
      return (g) => {
        const tex = canvasTexture(cols * 60, rows * 112, (ctx, cw, ch) => draw(ctx, cw, ch, null, props.color, false));
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0 }));
        scr.position.set(3, 1.6 + 7 + 0.02, 0);
        g.add(scr);
        g.userData.screen = { tex, mat: scr.material, sig: '' };
      };
    },
    update(g, props) { const sc = g.userData.screen; if (sc) { sc.sig = ''; redraw(sc.tex, (ctx, cw, ch) => draw(ctx, cw, ch, null, props.color, false)); } },
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 200 }, 'supply'); },
    visual(ctx, g) {
      const sc = g.userData.screen;
      const ready = i2cReady(ctx);
      const dev = ready ? ctx.sim.i2c.get(ctx.props.address) : null;
      const lit = ready && (dev ? dev.backlight : true);
      const sig = `${ready}|${lit}|${dev?.on}|${dev?.lines.join('\n')}`;
      if (sig === sc.sig) return;
      sc.sig = sig;
      redraw(sc.tex, (c, cw, ch) => draw(c, cw, ch, dev, ctx.props.color, lit));
      sc.mat.emissiveIntensity = lit ? 0.85 : 0;
      if (ctx.running && ctx.powered('VCC', 'GND', 3) && !ready) ctx.warn('i2c', `${ctx.name}: connect SDA/SCL to the board's I2C pins (${ctx.sim.mcu?.i2c?.sda} / ${ctx.sim.mcu?.i2c?.scl}).`);
    },
    reset(g, props) { this.update(g, props); g.userData.screen.mat.emissiveIntensity = 0; },
    info: (ctx) => `I2C 0x${ctx.props.address.toString(16).toUpperCase()}`,
  });
}
// ------------------------------------------------------------ parallel HD44780 character LCDs (16-pin, LiquidCrystal)
const LCD_PINS = [['VSS', 'VSS (GND)'], ['VDD', 'VDD (5 V)'], ['VO', 'V0 (contrast)'], ['RS', 'RS'], ['RW', 'RW'], ['E', 'E (enable)'],
  ['D0', 'D0'], ['D1', 'D1'], ['D2', 'D2'], ['D3', 'D3'], ['D4', 'D4'], ['D5', 'D5'], ['D6', 'D6'], ['D7', 'D7'], ['A', 'A (backlight +)'], ['K', 'K (backlight −)']];
function lcdParallel({ type, name, cols, rows, w, d, screen: [sw, sh], bezel: [bw, bd], hx = 8 }) {
  // Header along the top edge, pins down: the LCD plugs straight into a breadboard like most kits do.
  const header = { kind: 'lead', bx: hx, by: d - 2.5, dir: 'x', pins: LCD_PINS };
  const draw = (ctx, cw, ch, dev, color, lit, ink) => drawLcd(ctx, cw, ch, ink ? dev : null, color, lit, cols, rows);
  return moduleDef({
    type, name, category: 'Displays',
    description: `${cols}×${rows} HD44780 character LCD with the 16-pin parallel interface. 4-bit wiring: RS, E, D4–D7 to the board, RW to GND, a 10 kΩ pot on V0 for contrast, A/K for the backlight. Use LiquidCrystal lcd(rs, en, d4, d5, d6, d7); lcd.begin(${cols}, ${rows});`,
    spec: { w, d, color: '#3c8a5a', lift: 2.5, headers: [header], holes: [[2.5, 2.5, 1.5], [w - 2.5, 2.5, 1.5], [2.5, d - 2.5, 1.5], [w - 2.5, d - 2.5, 1.5]],
      draw(Pt) { pads(Pt, header); LCD_PINS.forEach(([id], i) => Pt.text(String(i + 1), header.bx + i * P, header.by - 2.2, 0.7)); } },
    defaults: { color: 'blue' },
    inspector: [{ key: 'color', label: 'Backlight', type: 'select', options: [{ value: 'blue', label: 'Blue / white text' }, { value: 'green', label: 'Yellow-green / dark text' }] }],
    build(k, props) {
      k.header(16, header.bx, header.by, { pins: 'down' });
      k.box(bw, 7, bd, KM.black, w / 2, d / 2 - 2, { round: 0.6 });
      return (g) => {
        const tex = canvasTexture(cols * 60, rows * 112, (ctx, cw, ch) => draw(ctx, cw, ch, null, props.color, false));
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0 }));
        scr.position.set(0, 2.5 + 1.6 + 7 + 0.02, 2);   // module lift + PCB + bezel
        g.add(scr);
        g.userData.screen = { tex, mat: scr.material, sig: '' };
      };
    },
    update(g, props) { const sc = g.userData.screen; if (sc) { sc.sig = ''; redraw(sc.tex, (ctx, cw, ch) => draw(ctx, cw, ch, null, props.color, false)); } },
    sim(ctx) {
      ctx.add({ type: 'R', a: ctx.n('VDD'), b: ctx.n('VSS'), r: 3300 }, 'supply');
      ctx.add({ type: 'R', a: ctx.n('VO'), b: ctx.n('VSS'), r: 1e6 }, 'vo');
      // Backlight LED with the module's own small series resistor.
      const x = ctx.internal('bl');
      ctx.add({ type: 'R', a: ctx.n('A'), b: x, r: 47 }, 'blR');
      ctx.add(ledElement(x, ctx.n('K'), 'white'), 'BL');
    },
    visual(ctx, g) {
      const sc = g.userData.screen;
      const powered = ctx.powered('VDD', 'VSS', 4);
      const dev = powered ? deviceOn(ctx, 'lcdp', 'RS') : null;
      const lit = ctx.current('BL') > 0.002;
      // Characters are only visible with the contrast pin well below VDD (a 10 kΩ pot, usually ~0.5 V).
      const contrast = powered && ctx.vd('VO', 'VSS') < 0.6 * ctx.vd('VDD', 'VSS');
      const sig = `${powered}|${lit}|${contrast}|${dev?.on}|${dev?.lines.join('\n')}`;
      if (sig === sc.sig) return;
      sc.sig = sig;
      redraw(sc.tex, (c, cw, ch) => draw(c, cw, ch, dev, ctx.props.color, lit, contrast));
      sc.mat.emissiveIntensity = lit ? 0.85 : 0;
      if (ctx.running && powered && !dev) ctx.warn('lcdp', `${ctx.name}: no LiquidCrystal object drives its RS pin. Wire RS, E, D4–D7 to the board and create LiquidCrystal lcd(rs, en, d4, d5, d6, d7).`);
    },
    reset(g, props) { this.update(g, props); g.userData.screen.mat.emissiveIntensity = 0; },
    info: (ctx) => `Backlight ${ctx.current('BL') > 0.002 ? 'on' : 'off'} · contrast ${ctx.vd('VO', 'VSS').toFixed(2)} V`,
    summary: () => name,
  });
}
const lcdP = [
  lcdParallel({ type: 'lcd1602-parallel', name: 'LCD 16x2 (parallel, HD44780)', cols: 16, rows: 2, w: 80, d: 36, screen: [64.5, 14.5], bezel: [71.2, 24.2] }),
  lcdParallel({ type: 'lcd2004-parallel', name: 'LCD 20x4 (parallel, HD44780)', cols: 20, rows: 4, w: 98, d: 60, screen: [76, 25.2], bezel: [87, 40] }),
  lcdParallel({ type: 'lcd1601-parallel', name: 'LCD 16x1 (parallel, HD44780)', cols: 16, rows: 1, w: 80, d: 36, screen: [64.5, 8], bezel: [71.2, 18] }),
  lcdParallel({ type: 'lcd0802-parallel', name: 'LCD 8x2 (parallel, HD44780)', cols: 8, rows: 2, w: 58, d: 32, screen: [35, 12], bezel: [44, 20], hx: 9.5 }),
  lcdParallel({ type: 'lcd2002-parallel', name: 'LCD 20x2 (parallel, HD44780)', cols: 20, rows: 2, w: 116, d: 37, screen: [83, 18.6], bezel: [94, 25] }),
  lcdParallel({ type: 'lcd1604-parallel', name: 'LCD 16x4 (parallel, HD44780)', cols: 16, rows: 4, w: 87, d: 60, screen: [61.8, 25.2], bezel: [76, 40] }),
  lcdParallel({ type: 'lcd4002-parallel', name: 'LCD 40x2 (parallel, HD44780)', cols: 40, rows: 2, w: 182, d: 33.5, screen: [154, 16.5], bezel: [164, 23] }),
];

const lcd1602 = lcdModule({ type: 'lcd1602-i2c', name: 'LCD 16x2 (I2C)', cols: 16, rows: 2, w: 80, d: 36, screen: [64.5, 14.5], bezel: [71.2, 24.2], holes: [[2.5, 2.5, 1.5], [77.5, 2.5, 1.5], [2.5, 33.5, 1.5], [77.5, 33.5, 1.5]] });
const lcd2004 = lcdModule({ type: 'lcd2004-i2c', name: 'LCD 20x4 (I2C)', cols: 20, rows: 4, w: 98, d: 60, screen: [76, 25.2], bezel: [87, 40], holes: [[2.5, 2.5, 1.6], [95.5, 2.5, 1.6], [2.5, 57.5, 1.6], [95.5, 57.5, 1.6]] });

// ------------------------------------------------------------ OLED 0.96" SSD1306
const oledHeader = { kind: 'lead', bx: 13.5 - 1.5 * P, by: 25, dir: 'x', pins: [['GND', 'GND'], ['VCC', 'VCC'], ['SCL', 'SCL'], ['SDA', 'SDA']] };
const OLED_COLORS = { white: ['#eef4ff', '#eef4ff'], blue: ['#4fb2ff', '#4fb2ff'], 'yellow-blue': ['#ffd84a', '#4fb2ff'] };
function drawOled(ctx, w, h, dev, color) {
  ctx.fillStyle = '#05070a';
  ctx.fillRect(0, 0, w, h);
  if (!dev?.on) return;
  const [top, bottom] = OLED_COLORS[color] || OLED_COLORS.white;
  const sx = w / 128, sy = h / 64;
  for (let y = 0; y < 64; y++) {
    ctx.fillStyle = y < 16 ? top : bottom;
    for (let x = 0; x < 128; x++) {
      const on = dev.frame[y * 128 + x] ^ (dev.invert ? 1 : 0);
      if (on) ctx.fillRect(x * sx + 0.5, y * sy + 0.5, sx - 1, sy - 1);
    }
  }
}
const oled = moduleDef({
  type: 'oled-ssd1306', name: 'OLED 0.96" 128x64 (I2C)', category: 'Displays',
  description: 'SSD1306 OLED at I2C 0x3C. Use Adafruit_SSD1306: display.begin(SSD1306_SWITCHCAPVCC, 0x3C); display.print(); display.display();',
  spec: { w: 27, d: 27.5, color: '#2f5fb8', lift: 2.5, headers: [oledHeader], holes: [[2, 25.5, 1], [25, 25.5, 1], [2, 2, 1], [25, 2, 1]], draw(Pt) { pads(Pt, oledHeader); pinLabels(Pt, oledHeader, { side: -1, size: 0.8 }); } },
  defaults: { color: 'white' },
  inspector: [{ key: 'color', label: 'Panel colour', type: 'select', options: [{ value: 'white', label: 'White' }, { value: 'blue', label: 'Blue' }, { value: 'yellow-blue', label: 'Yellow / blue' }] }],
  build(k) {
    k.header(4, oledHeader.bx, oledHeader.by, { pins: 'down' });
    k.box(26.7, 1.4, 19.3, KM.black, 13.5, 11.5, {});
    k.box(12, 0.3, 4, std(0xd9b45a, 0.4, 0.6), 13.5, 1.6, {});
    return (g) => {
      const tex = canvasTexture(512, 256, (ctx, w, h) => drawOled(ctx, w, h, null, 'white'));
      tex.magFilter = THREE.NearestFilter;
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(21.74, 10.86).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.6, roughness: 0.15 }));
      screen.position.set(0, 2.5 + 1.6 + 1.42, -(12 - 13.75));
      g.add(screen);
      g.userData.screen = { tex, sig: '' };
    };
  },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 250 }, 'supply'); },
  visual(ctx, g) {
    const s = g.userData.screen;
    const ready = i2cReady(ctx);
    const dev = ready ? [...ctx.sim.i2c.values()].find((d) => d.kind === 'oled') : null;
    const sig = `${ready}|${dev?.version}|${dev?.on}|${dev?.invert}|${ctx.props.color}`;
    if (sig === s.sig) return;
    s.sig = sig;
    redraw(s.tex, (c, w, h) => drawOled(c, w, h, dev, ctx.props.color));
    if (ctx.running && ctx.powered('VCC', 'GND', 3) && !ready) ctx.warn('i2c', `${ctx.name}: connect SDA/SCL to the board's I2C pins (${ctx.sim.mcu?.i2c?.sda} / ${ctx.sim.mcu?.i2c?.scl}).`);
  },
  reset(g) { const s = g.userData.screen; s.sig = ''; redraw(s.tex, (c, w, h) => drawOled(c, w, h, null, 'white')); },
});

// ------------------------------------------------------------ TM1637 4-digit display
const SEG_POLY = {   // 7-seg segment rectangles on a 10 x 16 digit cell
  0: [2, 0.5, 6, 1.4], 1: [8, 1.6, 1.4, 6], 2: [8, 8.4, 1.4, 6], 3: [2, 14.1, 6, 1.4], 4: [0.6, 8.4, 1.4, 6], 5: [0.6, 1.6, 1.4, 6], 6: [2, 7.3, 6, 1.4],
};
function drawDigits(ctx, w, h, segs, { color = '#ff2a12', off = '#3a2222', colon = true, n = 4 } = {}) {
  ctx.fillStyle = '#121214'; ctx.fillRect(0, 0, w, h);
  const cell = w / n;
  const s = Math.min(cell / 12, h / 18);
  for (let d = 0; d < n; d++) {
    const ox = d * cell + (cell - 10 * s) / 2, oy = (h - 16 * s) / 2;
    for (let b = 0; b < 7; b++) {
      const [x, y, sw, sh] = SEG_POLY[b];
      ctx.fillStyle = segs[d] & (1 << b) ? color : off;
      ctx.fillRect(ox + (x - (y - 8) * 0.06) * s, oy + y * s, sw * s, sh * s);
    }
  }
  if (colon) {
    ctx.fillStyle = segs[1] & 0x80 ? color : off;
    for (const y of [0.36, 0.64]) { ctx.beginPath(); ctx.arc(w / 2, h * y, s * 0.9, 0, Math.PI * 2); ctx.fill(); }
  }
}
const tmHeader = { kind: 'lead', bx: 39, by: 12 + 1.5 * P, dir: 'y', pins: [['CLK', 'CLK'], ['DIO', 'DIO'], ['VCC', 'VCC'], ['GND', 'GND']] };
const tm1637 = moduleDef({
  type: 'tm1637-display', name: '4-digit display TM1637', category: 'Displays',
  description: '0.36" 4-digit 7-segment with colon, driven by a TM1637 (2 wires). Use TM1637Display display(CLK, DIO); display.showNumberDec(1234);',
  spec: { w: 42, d: 24, color: BLUE, lift: 2.5, headers: [tmHeader], holes: [[2, 2, 1.1], [2, 22, 1.1], [35, 2, 1.1], [35, 22, 1.1]], draw(Pt) { pads(Pt, tmHeader); tmHeader.pins.forEach(([id], i) => Pt.text(id, 36.5, tmHeader.by - i * P, 0.8, { align: 'right' })); } },
  build(k) {
    k.header(4, tmHeader.bx, tmHeader.by, { dir: 'y', pins: 'down' });
    k.box(30, 7.2, 14, std(0x1a1b1d, 0.6), 18, 12, { round: 0.3 });
    return (g) => {
      const tex = canvasTexture(600, 280, (ctx, w, h) => drawDigits(ctx, w, h, [0, 0, 0, 0]));
      const face = new THREE.Mesh(new THREE.PlaneGeometry(29, 13).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.4, roughness: 0.3 }));
      face.position.set(18 - 21, 2.5 + 1.6 + 7.22, 0);
      g.add(face);
      g.userData.screen = { tex, sig: '' };
    };
  },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 400 }, 'supply'); },
  visual(ctx, g) {
    const s = g.userData.screen;
    const dev = ctx.powered('VCC', 'GND', 3) ? deviceOn(ctx, 'tm1637', 'CLK') : null;
    const segs = dev && dev.on ? dev.segs : [0, 0, 0, 0];
    const sig = segs.join(',');
    if (sig === s.sig) return;
    s.sig = sig;
    redraw(s.tex, (c, w, h) => drawDigits(c, w, h, segs));
  },
  reset(g) { const s = g.userData.screen; s.sig = ''; redraw(s.tex, (c, w, h) => drawDigits(c, w, h, [0, 0, 0, 0])); },
});

// ------------------------------------------------------------ MAX7219 8x8 LED matrix
function drawMatrix(ctx, w, h, rows) {
  ctx.fillStyle = '#141416'; ctx.fillRect(0, 0, w, h);
  const c = w / 8;
  for (let r = 0; r < 8; r++) for (let col = 0; col < 8; col++) {
    const on = (rows[r] >> (7 - col)) & 1;
    ctx.fillStyle = on ? '#ff3020' : '#3a1e1e';
    ctx.beginPath(); ctx.arc(col * c + c / 2, r * c + c / 2, c * 0.36, 0, Math.PI * 2); ctx.fill();
  }
}
const mxHeader = { kind: 'lead', bx: 32 / 2 - 2 * P, by: 2, dir: 'x', pins: [['VCC', 'VCC'], ['GND', 'GND'], ['DIN', 'DIN'], ['CS', 'CS'], ['CLK', 'CLK']] };
const max7219 = moduleDef({
  type: 'max7219-matrix', name: 'LED matrix 8x8 MAX7219', category: 'Displays',
  description: '64 red LEDs driven by a MAX7219 over SPI-like wires. Use LedControl lc(DIN, CLK, CS, 1); lc.shutdown(0,false); lc.setLed(0,row,col,true);',
  spec: { w: 32, d: 38, color: BLUE, lift: 2.5, headers: [mxHeader], draw(Pt) { pads(Pt, mxHeader); pinLabels(Pt, mxHeader, { side: 1, size: 0.8 }); } },
  build(k) {
    k.header(5, mxHeader.bx, mxHeader.by, { pins: 'down' });
    k.dip(24, 16, 12, ['MAX7219CNG'], { socket: false });
    k.box(32, 6.5, 32, std(0x1a1b1d, 0.6), 16, 21, { y0: k.T + 6, round: 0.4 });
    return (g) => {
      const tex = canvasTexture(256, 256, (ctx, w, h) => drawMatrix(ctx, w, h, Array(8).fill(0)));
      const face = new THREE.Mesh(new THREE.PlaneGeometry(31.5, 31.5).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.5, roughness: 0.35 }));
      face.position.set(0, 2.5 + 1.6 + 6 + 6.52, -(21 - 19));
      g.add(face);
      g.userData.screen = { tex, sig: '' };
    };
  },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 300 }, 'supply'); },
  visual(ctx, g) {
    const s = g.userData.screen;
    const dev = ctx.powered('VCC', 'GND', 3) ? deviceOn(ctx, 'max7219', 'DIN') : null;
    const rows = dev && !dev.shutdown ? dev.rows : Array(8).fill(0);
    const sig = rows.join(',');
    if (sig === s.sig) return;
    s.sig = sig;
    redraw(s.tex, (c, w, h) => drawMatrix(c, w, h, rows));
  },
  reset(g) { const s = g.userData.screen; s.sig = ''; redraw(s.tex, (c, w, h) => drawMatrix(c, w, h, Array(8).fill(0))); },
});

export const DISPLAYS = [lcd1602, lcd2004, ...lcdP, oled, tm1637, max7219];
