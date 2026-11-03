// Communication, storage, power, audio and motor-driver modules built with the breakout factory.
import { brk } from './modkit.js';

// =================================================================== communication / interface ("Communication")
const C = 'Communication';
const com = (o) => brk({ category: C, ...o });
const COMMS = [
  // AI vision camera (HuskyLens-class): does the image work itself and reports lines / colour blocks over I2C
  // (HUSKYLENS library). Mounted on a robot it sees the Play area from where it sits (a drone frame: looking down).
  brk({ type: 'ai-vision-camera', name: 'AI vision camera (I2C, line & colour recognition)', category: 'Sensors', pins: 'SDA SCL GND VCC', w: 52, d: 44, color: 'black', title: 'AI CAM',
    description: 'Camera module with its own AI processor: line tracking, colour and object recognition, results over I2C (address 0x32) with the HUSKYLENS library. 3.3–5 V. On a robot frame in the Play area it sees what is in front of (or, on a drone, under) the robot.',
    deco: [['lens', 26, 26, 7, 5], ['screen', 26, 10, 30, 8], ['button', 6, 8], ['button', 46, 8]], aliases: ['huskylens', 'ai camera', 'vision sensor', 'camera module'],
    specs: { Interface: 'I2C (0x32) or UART 9600', Algorithms: 'line tracking, colour, object, face, tag', Resolution: '320 × 240', Supply: '3.3–5 V, 320 mA' },
    leaded: false, // a cabled module: it stands on a robot frame (mounted), wired with its 4-pin cable
  }),
  com({ type: 'hc-05', name: 'Bluetooth module HC-05 (master / slave)', pins: 'EN=EN/KEY VCC GND TXD RXD STATE', w: 16, d: 37, color: 'blue', title: 'HC-05', description: 'Classic Bluetooth SPP serial module (default 9600 baud, AT mode with EN HIGH). RXD is 3.3 V logic: use a divider from 5 V boards.', deco: [['shield', 8, 23, 13, 26, 'HC-05'], ['button', 12, 8], ['led', 4, 8, 'LED', 0xff3030]], aliases: ['bluetooth'] }),
  com({ type: 'hc-06', name: 'Bluetooth module HC-06 (slave)', pins: 'VCC GND TXD RXD', w: 16, d: 37, color: 'blue', title: 'HC-06', description: 'Slave-only Bluetooth serial module (default 9600 baud, name HC-06, PIN 1234).', deco: [['shield', 8, 23, 13, 26, 'HC-06']] }),
  com({ type: 'hm-10', name: 'Bluetooth LE module HM-10', pins: 'STATE VCC GND TXD RXD BRK', w: 16, d: 37, color: 'black', title: 'HM-10', description: 'BLE 4.0 UART module (CC2541) for phone apps that support BLE.', deco: [['shield', 8, 23, 13, 26, 'CC2541']] }),
  com({ type: 'nrf24l01', name: '2.4 GHz radio nRF24L01+ (with adapter)', pins: 'GND VCC CE CSN SCK MOSI MISO IRQ', w: 30, d: 16, color: 'black', title: 'NRF24L01+', description: 'nRF24L01+ transceiver on a breadboard adapter (2 Mbit/s, RF24 library over SPI). The adapter regulates 5 V to 3.3 V.', deco: [['qfn', 14, 9, 4, 'nRF24'], ['xtal', 22, 9]] }),
  com({ type: 'nrf24l01-pa', name: '2.4 GHz radio nRF24L01+ PA/LNA (long range)', pins: 'GND VCC CE CSN SCK MOSI MISO IRQ', w: 41, d: 16, color: 'black', title: 'NRF24L01+PA+LNA', description: 'Power-amplified nRF24L01+ with an SMA antenna (≈ 1 km line of sight).', deco: [['shield', 18, 9, 16, 11, 'PA LNA'], ['sma', 36, 9]] }),
  com({ type: 'sim800l', name: 'GSM / GPRS module SIM800L', pins: 'NET VCC RST RXD TXD GND', w: 25, d: 23, color: 'red', title: 'SIM800L', description: 'Quad-band 2G modem: SMS, calls and GPRS with AT commands. Needs a 3.7–4.2 V supply that can deliver 2 A peaks.', deco: [['shield', 12, 14, 15, 15, 'SIM800L'], ['antenna', 22, 6, 12]] }),
  com({ type: 'sx1278', name: 'LoRa module SX1278 / RFM95 (Ra-02)', pins: 'GND 3V3 RST DIO0 NSS MOSI MISO SCK', vcc: '3V3', w: 22, d: 22, color: 'blue', title: 'LoRa Ra-02', description: 'Long-range low-power radio (433 / 868 / 915 MHz) over SPI: several km with simple antennas.', deco: [['shield', 11, 12, 16, 16, 'SX1278'], ['antenna', 19, 20, 14]], aliases: ['lora', 'rfm95'] }),
  com({ type: 'rf433-tx', name: '433 MHz RF transmitter FS1000A', pins: 'DATA VCC GND', w: 19, d: 19, color: 'green', title: 'FS1000A', description: 'Simple ASK transmitter: send codes with RadioHead / RCSwitch.', deco: [['xtal', 9, 11], ['coil', 14, 13, 1.5, 2]] }),
  com({ type: 'rf433-rx', name: '433 MHz RF receiver XY-MK-5V', pins: 'VCC DATA DATA2=DATA GND', w: 30, d: 14, color: 'green', title: 'XY-MK-5V', groups: [['DATA', 'DATA2']], description: 'Superregenerative ASK receiver matching the FS1000A.', deco: [['soic', 10, 8, 8, 'LM358'], ['coil', 22, 8, 1.8, 3]] }),
  com({ type: 'hc-12', name: 'Long-range serial radio HC-12', pins: 'VCC GND RXD TXD SET', w: 27, d: 13, color: 'blue', title: 'HC-12', description: '433 MHz transparent UART radio (up to 1 km).', deco: [['shield', 12, 7, 16, 11, 'HC-12'], ['antenna', 24, 7, 10]] }),
  com({ type: 'w5500', name: 'Ethernet module W5500', pins: 'GND 3V3 MISO MOSI SCK CS RST INT', vcc: '3V3', w: 23, d: 52, color: 'blue', title: 'W5500', description: 'Hardwired TCP/IP Ethernet over SPI (Ethernet library).', deco: [['qfp', 11.5, 20, 7, 'W5500'], ['box', 11.5, 40, 16, 20, 13.5, 'steel']] }),
  com({ type: 'enc28j60-module', name: 'Ethernet module ENC28J60', pins: 'CLK INT WOL SO SI SCK CS RST VCC GND', w: 36, d: 57, color: 'blue', title: 'ENC28J60', description: '10 Mbit/s Ethernet over SPI (EtherCard / UIPEthernet libraries).', deco: [['soic', 18, 22, 28, 'ENC28J60'], ['box', 18, 45, 16, 20, 13.5, 'steel']] }),
  com({ type: 'mcp2515-module', name: 'CAN bus module MCP2515 + TJA1050', pins: 'INT SCK SI SO CS GND VCC', w: 44, d: 28, color: 'blue', title: 'MCP2515 CAN', description: 'CAN 2.0B controller and transceiver (8 MHz crystal) over SPI; CANH / CANL on the screw terminal.', deco: [['soic', 16, 14, 18, 'MCP2515'], ['soic', 28, 14, 8, 'TJA1050'], ['xtal', 16, 22], ['terminal', 38, 14, 2, 'y']] }),
  com({ type: 'rs485-module', name: 'RS-485 module MAX485', pins: 'RO RE DE DI VCC B A GND', w: 44, d: 14, color: 'blue', title: 'MAX485', description: 'Half-duplex RS-485 transceiver for Modbus and long cable runs.', deco: [['soic', 18, 8, 8, 'MAX485'], ['terminal', 36, 8, 2]] }),
  com({ type: 'max3232-module', name: 'RS-232 converter MAX3232 (DB9)', pins: 'VCC GND TXD RXD', w: 30, d: 34, color: 'blue', title: 'MAX3232', description: 'TTL to RS-232 level shifter with a DB9 socket.', deco: [['soic', 15, 10, 16, 'MAX3232'], ['box', 15, 26, 30, 12, 12, 'steel']] }),
  com({ type: 'ch340-usb-ttl', name: 'USB-to-serial adapter CH340G', pins: 'GND CTS VCC TXD RXD DTR', w: 18, d: 33, color: 'red', title: 'CH340G', description: 'USB to TTL serial converter for programming Pro Minis and talking to modules (3.3 V / 5 V jumper).', deco: [['soic', 9, 16, 16, 'CH340G'], ['usb', 9, 30, 'micro'], ['xtal', 9, 9]] }),
  com({ type: 'ftdi-ft232rl', name: 'USB-to-serial adapter FT232RL (FTDI)', pins: 'DTR RXI TXO VCC CTS GND', w: 18, d: 36, color: 'red', title: 'FT232RL', description: 'FTDI-style programmer (6-pin header matches Pro Mini / ESP).', deco: [['soic', 9, 18, 28, 'FT232RL'], ['usb', 9, 33, 'mini']] }),
  com({ type: 'cp2102', name: 'USB-to-serial adapter CP2102', pins: 'DTR RXD TXD 5V GND 3V3', vcc: '5V', w: 16, d: 30, color: 'blue', title: 'CP2102', description: 'Silicon Labs USB-UART bridge with 3.3 V output.', deco: [['qfn', 8, 15, 5, 'CP2102'], ['usb', 8, 27, 'micro']] }),
  com({ type: 'level-shifter-4ch', name: 'Logic level shifter 4-channel (BSS138)', pins: 'HV1 HV2 HV HVGND=GND HV3 HV4 LV1 LV2 LV LVGND=GND LV3 LV4', w: 15, d: 13, color: 'red', title: 'LLC',
    description: 'Bidirectional 3.3 V ↔ 5 V shifter for I2C, SPI and UART: HV side to 5 V, LV side to 3.3 V, matching channel numbers connect.', groups: [['HVGND', 'LVGND']],
    sim(ctx) { for (let i = 1; i <= 4; i++) ctx.add({ type: 'R', a: ctx.n(`HV${i}`), b: ctx.n(`LV${i}`), r: 50000 }, `CH${i}`); ctx.add({ type: 'R', a: ctx.n('HV'), b: ctx.n('HVGND'), r: 1e6 }, 'q'); }, vcc: 'HV', gnd: 'HVGND' }),
  com({ type: 'level-shifter-txs0108', name: 'Logic level shifter 8-channel TXS0108E', pins: 'VA A1 A2 A3 A4 A5 A6 A7 A8 OE GND VB B1 B2 B3 B4 B5 B6 B7 B8', vcc: 'VB', w: 52, d: 16, color: 'blue', title: 'TXS0108E', description: '8-bit auto-direction level translator (VA 1.2–3.6 V, VB 1.65–5.5 V).', deco: [['soic', 26, 9, 20, 'TXS0108E']] }),
  com({ type: 'sd-card-module', name: 'Micro SD card module (SPI)', pins: 'GND VCC MISO MOSI SCK CS', w: 24, d: 42, color: 'blue', title: 'Micro SD', description: 'Micro SD socket with a 3.3 V regulator and level shifter (SD library over SPI).', deco: [['sd', 12, 28, 1], ['soic', 12, 12, 14, '74LVC125']], aliases: ['microsd', 'tf card'] }),
  com({ type: 'sd-card-module-full', name: 'SD card module (full size, SPI)', pins: 'GND 3V3 5V CS MOSI SCK MISO GND2=GND', vcc: '5V', w: 34, d: 52, color: 'blue', title: 'SD Card', groups: [['GND', 'GND2']], description: 'Full-size SD socket breakout for data logging over SPI.', deco: [['sd', 17, 30, 0]] }),
  com({ type: 'ds3231-mini', name: 'RTC module DS3231 mini (Pi)', pins: '3V3=+ SDA SCL NC GND=−', vcc: '3V3', w: 15, d: 13, color: 'black', title: 'DS3231', description: 'Tiny high-accuracy RTC with a coin cell, made to sit on the Pi header (I2C 0x68).', deco: [['soic', 7.5, 7, 16, 'DS3231']] }),
  com({ type: 'at24c256-module', name: 'EEPROM module AT24C256 (I2C)', pins: 'VCC GND SCL SDA', w: 35, d: 22, color: 'blue', title: 'AT24C256', description: '32 KB EEPROM on a board with address jumpers (0x50–0x57).', deco: [['dip', 15, 11, 8, ['AT24C256']]] }),
  com({ type: 'tca9548a', name: 'I2C multiplexer TCA9548A', pins: 'VIN=VIN GND SDA SCL RST A0 A1 A2 SD0 SC0 SD1 SC1 SD2 SC2 SD3 SC3', vcc: 'VIN', w: 42, d: 20, color: 'blue', title: 'TCA9548A', description: 'One I2C bus fans out to eight: use several sensors with the same address (0x70).', deco: [['soic', 21, 11, 24, 'TCA9548A']] }),
  com({ type: 'pcf8574-module', name: 'I/O expander PCF8574 module', pins: 'GND VCC SDA SCL INT', w: 25, d: 50, color: 'blue', title: 'PCF8574', description: 'PCF8574 breakout with address jumpers and P0–P7 headers (I2C 0x20–0x27).', deco: [['dip', 12.5, 25, 16, ['PCF8574']], ['header', 4, 44, 8, 'up']] }),
  com({ type: 'mcp23017-module', name: 'I/O expander MCP23017 module', pins: 'VCC GND SCL SDA RST INTA INTB', w: 32, d: 52, color: 'blue', title: 'MCP23017', description: 'MCP23017 breakout: 16 extra I/O over I2C (0x20–0x27).', deco: [['soic', 16, 26, 28, 'MCP23017']] }),
  com({ type: 'ads1015-module', name: '12-bit ADC ADS1015', pins: 'VDD GND SCL SDA ADDR ALRT A0 A1 A2 A3', vcc: 'VDD', w: 28, d: 18, color: 'blue', title: 'ADS1015', description: '4-channel 12-bit I2C ADC with PGA (0x48–0x4B).', deco: [['soic', 14, 10, 10, 'ADS1015']] }),
  com({ type: 'mcp4725', name: '12-bit DAC MCP4725', pins: 'VCC GND SCL SDA OUT A0', w: 18, d: 15, color: 'blue', title: 'MCP4725', description: 'Single-channel 12-bit I2C DAC (0x60 / 0x62): a real analog output for any board.', deco: [['soic', 9, 8, 6, 'MCP4725']] }),
  com({ type: 'pca9685', name: '16-channel PWM / servo driver PCA9685', pins: 'GND OE SCL SDA VCC VPLUS=V+', rows: [{ pins: Array.from({ length: 16 }, (_, i) => `PWM${i}=Channel_${i}_(servo_signal)`).join(' '), by: 22.5 }], w: 62, d: 25, color: 'blue', title: 'PCA9685 16-CH', description: 'Drives 16 servos or LEDs from two I2C pins (12-bit PWM, 0x40). Servo power goes to the green terminal.', deco: [['soic', 31, 12, 28, 'PCA9685'], ['terminal', 6, 15, 2, 'y', 0x3a9a5b]], aliases: ['servo driver'] }),
];

// =================================================================== power modules
const PW = 'Power';
const powerMod = (o) => brk({ category: PW, ...o });
/** Regulator module: drives OUT from IN when IN is high enough (buck), or up to vout (boost). */
const regSim = (kind, vin = 'VIN', vout = 'VOUT', gnd = 'GND') => (ctx) => {
  const v = ctx.vd(vin, gnd);
  ctx.add({ type: 'R', a: ctx.n(vin), b: ctx.n(gnd), r: 20000 }, 'q');
  if (v < (kind === 'boost' ? 2.5 : 1)) return;
  const set = ctx.props.vout;
  const out = kind === 'buck' ? Math.min(set, Math.max(0, v - 1.2)) : kind === 'boost' ? Math.max(v - 0.4, set) : set;
  ctx.add({ type: 'V', a: ctx.n(vout), b: ctx.n(gnd), v: out, r: 0.05 }, 'OUT');
};
const vInspector = (min, max, def) => ({ defaults: { vout: def }, inspector: [{ key: 'vout', label: 'Output voltage (trimpot)', type: 'range', min, max, step: 0.05 }] });
const POWER = [
  powerMod({ type: 'xl4015-buck', name: 'Buck converter XL4015 (5 A)', pins: 'VINP=IN+ VINM=IN− VOUTP=OUT+ VOUTM=OUT−', vcc: 'VINP', gnd: 'VINM', w: 51, d: 26, color: 'blue', title: 'XL4015 5A',
    description: '5 A step-down converter (4–38 V in, 1.25–36 V out) with heatsinked switch. Set OUT with the trimpot.', groups: [['VINM', 'VOUTM']],
    deco: [['coil', 26, 13, 7, 7], ['ecap', 9, 13, 4, 9, ['220', '50V']], ['ecap', 43, 13, 4, 9, ['220', '50V']], ['pot', 36, 21], ['heatsink', 16, 20, 10, 8, 6]],
    sim: regSim('buck', 'VINP', 'VOUTP', 'VINM'), ...vInspector(1.25, 36, 5) }),
  powerMod({ type: 'mini360-buck', name: 'Mini-360 buck converter (MP2307)', pins: 'INP=IN+ INM=IN− OUTP=OUT+ OUTM=OUT−', vcc: 'INP', gnd: 'INM', w: 17, d: 11, color: 'green', title: 'MINI-360', groups: [['INM', 'OUTM']],
    description: 'Tiny 2 A step-down (4.75–23 V in, 1–17 V out).', deco: [['coil', 8, 6, 2.6, 3], ['pot', 13, 6]], sim: regSim('buck', 'INP', 'OUTP', 'INM'), ...vInspector(1, 17, 5), pwrLed: false }),
  powerMod({ type: 'xl6009-boost', name: 'Boost converter XL6009 (4 A)', pins: 'VINP=IN+ VINM=IN− VOUTP=OUT+ VOUTM=OUT−', vcc: 'VINP', gnd: 'VINM', w: 43, d: 21, color: 'blue', title: 'XL6009', groups: [['VINM', 'VOUTM']],
    description: 'Step-up converter: 3–32 V in, 5–35 V out (trimpot).', deco: [['coil', 20, 11, 6, 7], ['ecap', 7, 11, 3, 7], ['ecap', 36, 11, 3, 7], ['pot', 29, 18]], sim: regSim('boost', 'VINP', 'VOUTP', 'VINM'), ...vInspector(5, 35, 12) }),
  powerMod({ type: 'buck-boost-auto', name: 'Buck-boost converter (automatic, XL6009 / LM2577S)', pins: 'INP=IN+ INM=IN− OUTP=OUT+ OUTM=OUT−', vcc: 'INP', gnd: 'INM', w: 48, d: 25, color: 'blue', title: 'BUCK-BOOST', groups: [['INM', 'OUTM']],
    description: 'Holds a set output (1.25–26 V) whether the input is above or below it — ideal for batteries.', deco: [['coil', 18, 12, 6, 7], ['coil', 32, 12, 6, 7], ['pot', 42, 20]], sim: regSim('fixed', 'INP', 'OUTP', 'INM'), ...vInspector(1.25, 26, 12) }),
  powerMod({ type: 'tp4056', name: 'Li-ion charger TP4056 (USB-C, with protection)', pins: 'INP=IN+ INM=IN− BP=B+ BM=B− OUTP=OUT+ OUTM=OUT−', vcc: 'INP', gnd: 'INM', w: 26, d: 17, color: 'blue', title: 'TP4056',
    description: '1 A single-cell lithium charger with DW01 protection: USB or IN± charges the cell on B±, the load goes on OUT±. Red LED = charging, blue = full.', groups: [['INM', 'OUTM']],
    deco: [['usb', 3, 8.5, 'c', Math.PI / 2], ['soic', 12, 9, 8, 'TP4056'], ['soic', 19, 9, 6, 'DW01'], ['led', 12, 14, 'CHG', 0xff2020], ['led', 15, 14, 'FULL', 0x2060ff]], aliases: ['18650 charger'],
    defaults: { cell: 3.7 }, inspector: [{ key: 'cell', label: 'Battery voltage (V)', type: 'range', min: 2.5, max: 4.2, step: 0.05 }],
    sim(ctx) {
      // The protected output follows the cell (or the charger when USB powers the board and the cell is full).
      if (ctx.props.cell > 2.5) ctx.add({ type: 'V', a: ctx.n('OUTP'), b: ctx.n('OUTM'), v: ctx.props.cell, r: 0.08 }, 'OUT');
      ctx.add({ type: 'R', a: ctx.n('BP'), b: ctx.n('BM'), r: 1e6 }, 'sense');
    },
    info: (ctx) => `Cell ${ctx.props.cell} V${ctx.vd('INP', 'INM') > 4.4 ? (ctx.props.cell < 4.15 ? ' · charging' : ' · full') : ''}`, groundPin: 'OUTM' }),
  powerMod({ type: 'ip5306', name: 'Power-bank module IP5306 (5 V 2.1 A)', pins: 'BP=B+ BM=B− VOUT=5V_OUT GND KEY', vcc: 'VOUT', w: 25, d: 30, color: 'blue', title: 'IP5306',
    description: 'Charges a lithium cell and boosts it to 5 V (2.1 A) — a complete power bank on one board.', deco: [['soic', 12, 15, 8, 'IP5306'], ['coil', 12, 23, 3, 3], ['usb', 12, 4, 'a']],
    defaults: { cell: 3.7 }, inspector: [{ key: 'cell', label: 'Battery voltage (V)', type: 'range', min: 2.8, max: 4.2, step: 0.05 }],
    sim(ctx) { if (ctx.props.cell > 3.0) ctx.add({ type: 'V', a: ctx.n('VOUT'), b: ctx.n('GND'), v: 5.1, r: 0.05 }, 'OUT'); }, groundPin: 'GND' }),
  powerMod({ type: 'bms-1s', name: 'Battery protection board 1S (DW01 + 8205A)', pins: 'BP=B+ BM=B− PP=P+ PM=P−', vcc: 'PP', gnd: 'PM', w: 30, d: 5, color: 'blue', title: '1S BMS', pwrLed: false,
    description: 'Over-charge / over-discharge / short protection for one Li-ion cell.', deco: [['soic', 10, 2.5, 6, 'DW01'], ['soic', 20, 2.5, 8, '8205A']],
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('BP'), b: ctx.n('PP'), r: 0.02 }, 'P'); ctx.add({ type: 'R', a: ctx.n('BM'), b: ctx.n('PM'), r: 0.04 }, 'N'); } }),
  powerMod({ type: 'bms-3s', name: 'Battery protection board 3S / 4S (BMS)', pins: 'BM=B− B1 B2 BP=B+ PM=P−', vcc: 'BP', gnd: 'PM', w: 50, d: 22, color: 'blue', title: '3S 20A BMS', pwrLed: false,
    description: 'Balance-wired protection board for 3S (11.1 V) or 4S packs, 20–40 A.', deco: [['soic', 15, 11, 16, 'HY2213'], ['box', 35, 11, 12, 10, 1.2, 'black']],
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('BM'), b: ctx.n('PM'), r: 0.01 }, 'N'); } }),
  powerMod({ type: 'usb-pd-trigger', name: 'USB-C PD trigger (5–20 V)', pins: 'VOUT GND', vcc: 'VOUT', w: 28, d: 10, color: 'black', title: 'PD TRIGGER',
    description: 'Asks a USB-C PD charger for 5, 9, 12, 15 or 20 V and passes it to the output pads.', deco: [['usb', 5, 5, 'c', Math.PI / 2], ['qfn', 16, 5, 3, 'CH224K']],
    defaults: { vout: 12 }, inspector: [{ key: 'vout', label: 'Requested voltage', type: 'select', options: [5, 9, 12, 15, 20].map((v) => ({ value: v, label: `${v} V` })) }],
    sim(ctx) { ctx.add({ type: 'V', a: ctx.n('VOUT'), b: ctx.n('GND'), v: ctx.props.vout, r: 0.05 }, 'OUT'); }, groundPin: 'GND' }),
  powerMod({ type: 'ams1117-5v', name: 'AMS1117 5 V regulator module', pins: 'VIN GND VOUT', vcc: 'VIN', w: 20, d: 11, color: 'blue', title: 'AMS1117-5.0',
    description: '800 mA 5 V LDO module (6.5–12 V in).', deco: [['box', 10, 6.5, 6.5, 3.5, 1.6, 'black']], sim(ctx) { const v = ctx.vd('VIN', 'GND'); if (v > 1) ctx.add({ type: 'V', a: ctx.n('VOUT'), b: ctx.n('GND'), v: Math.min(5, Math.max(0, v - 1.2)), r: 0.1 }, 'OUT'); } }),
  powerMod({ type: 'lm317-module', name: 'Adjustable regulator module LM317', pins: 'INP=IN+ INM=IN− OUTP=OUT+ OUTM=OUT−', vcc: 'INP', gnd: 'INM', w: 43, d: 21, color: 'blue', title: 'LM317 ADJ', groups: [['INM', 'OUTM']],
    description: 'LM317 board with trimpot and capacitors: 1.25 V up to IN − 3 V, 1.5 A.', deco: [['box', 21, 11, 10, 4.5, 15, 'black'], ['pot', 34, 11], ['ecap', 8, 11, 3, 7]], sim: regSim('buck', 'INP', 'OUTP', 'INM'), ...vInspector(1.25, 37, 5) }),
  powerMod({ type: 'wall-adapter', name: 'Wall adapter (DC barrel plug)', pins: 'VP=+_(centre) VM=−_(sleeve)', vcc: 'VP', gnd: 'VM', w: 20, d: 14, color: 'black', title: 'ADAPTER', pwrLed: false,
    description: 'Plug-in AC/DC power adapter on a 5.5 × 2.1 mm barrel lead. Pick the voltage and current rating.',
    variants: [[5, 2], [6, 1], [9, 1], [9, 2], [12, 1], [12, 2], [12, 5], [15, 1], [19, 3.42], [24, 2], [24, 5]].map(([v, a]) => ({ id: `ADP-${v}V${a}A`, name: `${v} V ${a} A wall adapter`, props: { volts: v, amps: a } })),
    defaults: { volts: 9, amps: 1 }, deco: [['box', 10, 8, 18, 12, 10, 'black']],
    sim(ctx) { ctx.add({ type: 'V', a: ctx.n('VP'), b: ctx.n('VM'), v: ctx.props.volts, r: 0.1 }, 'OUT'); }, groundPin: 'VM', summary: (p) => `${p.volts} V ${p.amps} A adapter` }),
  powerMod({ type: 'bench-supply', name: 'Bench power supply (adjustable)', pins: 'VP=+_(red) VM=−_(black)', vcc: 'VP', gnd: 'VM', w: 40, d: 30, color: 'black', title: 'BENCH PSU', pwrLed: false,
    description: 'Lab supply on banana leads: set the voltage and current limit in Properties (constant-voltage / constant-current).',
    defaults: { volts: 5, limit: 1 }, inspector: [{ key: 'volts', label: 'Voltage (V)', type: 'range', min: 0, max: 30, step: 0.1 }, { key: 'limit', label: 'Current limit (A)', type: 'range', min: 0.01, max: 5, step: 0.01 }],
    deco: [['box', 20, 16, 38, 26, 14, 0x2a2c30]],
    sim(ctx) { ctx.add({ type: 'V', a: ctx.n('VP'), b: ctx.n('VM'), v: ctx.props.volts, r: Math.max(0.05, ctx.props.volts / Math.max(0.01, ctx.props.limit) / 400) }, 'OUT'); },
    visual(ctx) { const i = ctx.current('OUT'); if (i > ctx.props.limit) ctx.warn('cc', `Bench supply in current limit: the load wants ${i.toFixed(2)} A, above ${ctx.props.limit} A.`); },
    info: (ctx) => `${ctx.props.volts} V, limit ${ctx.props.limit} A`, groundPin: 'VM' }),
  powerMod({ type: 'battery-lipo', name: 'LiPo battery (JST)', pins: 'BP=+_(red) BM=−_(black)', vcc: 'BP', gnd: 'BM', w: 34, d: 20, color: 'darkblue', title: 'LiPo', pwrLed: false,
    description: 'Lithium-polymer pouch battery with a JST lead. Pick the cell count and capacity.',
    variants: [[1, 150], [1, 500], [1, 1000], [1, 2000], [1, 3000], [2, 1000], [2, 2200], [3, 1300], [3, 2200], [3, 5000], [4, 1500], [4, 5000]].map(([s, mah]) => ({ id: `LIPO-${s}S-${mah}`, name: `LiPo ${s}S ${(s * 3.7).toFixed(1)} V ${mah} mAh`, props: { cells: s, mah, charge: 80 } })),
    defaults: { cells: 1, mah: 1000, charge: 80 }, inspector: [{ key: 'charge', label: 'State of charge (%)', type: 'range', min: 0, max: 100, step: 1 }], deco: [['box', 17, 11, 32, 18, 6, 0x9aa3ad]],
    sim(ctx) { const v = ctx.props.cells * (3.3 + 0.9 * ctx.props.charge / 100); ctx.add({ type: 'V', a: ctx.n('BP'), b: ctx.n('BM'), v, r: 0.03 * ctx.props.cells }, 'BAT'); }, groundPin: 'BM',
    summary: (p) => `LiPo ${p.cells}S ${p.mah} mAh, ${p.charge} %` }),
  powerMod({ type: 'battery-cell', name: 'Battery cell (AA / AAA / 18650 / 21700 / coin)', pins: 'BP=+ BM=−', vcc: 'BP', gnd: 'BM', w: 20, d: 14, color: 'black', title: 'CELL', pwrLed: false,
    description: 'A single battery with soldered leads. Pick the chemistry and size.',
    variants: [['AA', 'AA alkaline 1.5 V', 1.5, 0.15], ['AAA', 'AAA alkaline 1.5 V', 1.5, 0.25], ['AA-NIMH', 'AA NiMH 1.2 V', 1.2, 0.05], ['C', 'C alkaline 1.5 V', 1.5, 0.1], ['D', 'D alkaline 1.5 V', 1.5, 0.1],
      ['14500', '14500 Li-ion 3.7 V', 3.7, 0.1], ['16340', '16340 / CR123A Li-ion 3.7 V', 3.7, 0.12], ['18650', '18650 Li-ion 3.7 V', 3.7, 0.04], ['21700', '21700 Li-ion 3.7 V', 3.7, 0.03],
      ['CR2032', 'CR2032 coin 3 V', 3.0, 15], ['CR2025', 'CR2025 coin 3 V', 3.0, 18], ['LR44', 'LR44 button 1.5 V', 1.5, 8], ['A23', '23A 12 V', 12, 5], ['9V-LI', '9 V lithium', 9, 1.5], ['LEADACID-12', '12 V 7 Ah lead-acid', 12.6, 0.02]]
      .map(([id, name, v, r]) => ({ id, name, props: { cellv: v, r } })),
    defaults: { cellv: 1.5, r: 0.15 }, deco: [['cyl', 10, 7, 6, 14, 'steel']],
    sim(ctx) { ctx.add({ type: 'V', a: ctx.n('BP'), b: ctx.n('BM'), v: ctx.props.cellv, r: ctx.props.r }, 'BAT'); }, groundPin: 'BM', summary: (p) => `${p.cellv} V cell` }),
  powerMod({ type: 'battery-holder-18650', name: '18650 battery holder (1–4 cells)', pins: 'BP=+ BM=−', vcc: 'BP', gnd: 'BM', w: 78, d: 22, color: 'black', title: '18650 HOLDER', pwrLed: false,
    description: 'Series holder for 18650 cells with leads: 1S 3.7 V, 2S 7.4 V, 3S 11.1 V, 4S 14.8 V.',
    variants: [1, 2, 3, 4].map((n) => ({ id: `18650-${n}S`, name: `18650 holder ${n} cell${n > 1 ? 's' : ''} (${(n * 3.7).toFixed(1)} V)`, props: { cells: n } })),
    defaults: { cells: 2 }, deco: [['battery18650', 39, 11]],
    sim(ctx) { ctx.add({ type: 'V', a: ctx.n('BP'), b: ctx.n('BM'), v: 3.8 * ctx.props.cells, r: 0.05 * ctx.props.cells }, 'BAT'); }, groundPin: 'BM' }),
  powerMod({ type: 'solar-panel', name: 'Solar panel (mini, sizes)', pins: 'VP=+ VM=−', vcc: 'VP', gnd: 'VM', w: 60, d: 45, color: '#13213d', title: 'SOLAR', pwrLed: false,
    description: 'Mono-crystalline mini solar panel: open-circuit voltage at full sun, current falls with shade. Set the light in Properties.',
    variants: [[5, 0.6, '80×55'], [5, 1, '110×69'], [6, 1, '110×60'], [6, 2, '136×110'], [9, 1.5, '115×85'], [12, 1.5, '125×110'], [12, 3, '145×145'], [18, 10, '350×250']].map(([v, w, size]) => ({ id: `SOL-${v}V${w}W`, name: `${v} V ${w} W solar panel (${size} mm)`, props: { volts: v, watts: w, sun: 100 } })),
    defaults: { volts: 6, watts: 1, sun: 100 }, inspector: [{ key: 'sun', label: 'Sunlight (%)', type: 'range', min: 0, max: 100, step: 1 }],
    deco: [['box', 30, 22.5, 58, 43, 0.4, 0x0c1a35]],
    sim(ctx) { const s = ctx.props.sun / 100; const voc = ctx.props.volts * 1.2 * Math.min(1, 0.6 + 0.4 * s); const isc = (ctx.props.watts / ctx.props.volts) * 1.1 * s; if (s > 0) ctx.add({ type: 'V', a: ctx.n('VP'), b: ctx.n('VM'), v: voc, r: voc / Math.max(1e-4, isc) * 0.6 }, 'PV'); },
    groundPin: 'VM', summary: (p) => `${p.volts} V ${p.watts} W panel at ${p.sun} %` }),
];

// =================================================================== audio modules ("Audio & Voice")
const AV = 'Audio & Voice';
const audio = (o) => brk({ category: AV, ...o });
const AUDIO = [
  audio({ type: 'pam8403', name: 'Stereo amplifier PAM8403 (2 × 3 W)', pins: 'LIN=L_in GND RIN=R_in VCC LOUTP=L+ LOUTM=L− ROUTP=R+ ROUTM=R−', w: 22, d: 18, color: 'green', title: 'PAM8403', description: 'Filterless class-D 5 V stereo amplifier: two 4–8 Ω speakers.', deco: [['soic', 11, 10, 16, 'PAM8403']] }),
  audio({ type: 'pam8302', name: 'Mono amplifier PAM8302 (2.5 W)', pins: 'AIP=A+ AIM=A− SD VCC GND OUTP=OUT+ OUTM=OUT−', w: 20, d: 18, color: 'blue', title: 'PAM8302', description: 'Class-D mono amp for one speaker (2–5.5 V).', deco: [['soic', 10, 10, 8, 'PAM8302'], ['pot', 15, 13]] }),
  audio({ type: 'max98357a', name: 'I2S amplifier MAX98357A (3 W)', pins: 'LRC BCLK DIN GAIN SD GND VIN=Vin', vcc: 'VIN', w: 18, d: 18, color: 'purple', title: 'MAX98357A', description: 'Digital I2S input class-D amp: ESP32 / Pi audio straight to a speaker.', deco: [['qfn', 9, 10, 3, 'MAX']] }),
  audio({ type: 'tpa3116', name: 'Amplifier board TPA3116D2 (2 × 50 W)', pins: 'VINP=VIN+ VINM=VIN− LIN=L_in GNDIN=GND RIN=R_in', vcc: 'VINP', gnd: 'VINM', w: 68, d: 48, color: 'green', title: 'TPA3116D2', groups: [['VINM', 'GNDIN']], description: 'Class-D stereo power amplifier (12–24 V): 2 × 50 W into 4 Ω.', deco: [['heatsink', 34, 22, 26, 20, 12], ['coil', 14, 38, 5, 6], ['coil', 54, 38, 5, 6], ['terminal', 34, 43, 4]] }),
  audio({ type: 'tda2030-module', name: 'Amplifier module TDA2030A (18 W mono)', pins: 'VCC GND IN', w: 30, d: 26, color: 'blue', title: 'TDA2030A', description: 'TDA2030A mono power amp board (6–12 V) with volume trimmer.', deco: [['heatsink', 12, 15, 14, 12, 10], ['pot', 24, 18], ['terminal', 24, 7, 2]] }),
  audio({ type: 'lm386-module', name: 'Amplifier module LM386 (with volume)', pins: 'VCC GND IN GND2=GND', w: 30, d: 22, color: 'blue', title: 'LM386', groups: [['GND', 'GND2']], description: 'LM386 board with gain 200 and a volume pot: small speakers from 5–12 V.', deco: [['dip', 12, 11, 8, ['LM386']], ['cyl', 23, 12, 5, 8, 'black'], ['terminal', 24, 4, 2]] }),
  audio({ type: 'max9814', name: 'Microphone amplifier MAX9814 (AGC)', pins: 'AR OUT GAIN VDD GND', vcc: 'VDD', w: 19, d: 17, color: 'purple', title: 'MAX9814', description: 'Electret microphone with automatic gain control: OUT is an audio signal around 1.25 V (analogRead).', deco: [['mic', 9.5, 11, 4.8]],
    sim: { analog: { out: 'OUT', prop: 'level', label: 'Sound level (dB)', min: 30, max: 110, step: 1, def: 50, unit: 'dB', frac: (v) => (1.25 + (v - 30) * 0.012) / 3.3 } } }),
  audio({ type: 'inmp441', name: 'I2S microphone INMP441', pins: 'L/R=L/R WS SCK SD VDD GND', vcc: 'VDD', w: 14, d: 14, color: 'purple', title: 'INMP441', description: 'Omnidirectional MEMS microphone with 24-bit I2S output (ESP32 voice projects).', deco: [['box', 7, 8, 4, 3, 1, 'steel']] }),
  audio({ type: 'mic-electret-module', name: 'Sound sensor module (electret + LM393)', pins: 'OUT GND VCC', w: 32, d: 15, color: 'black', title: 'SOUND', description: 'Electret microphone with a comparator: OUT goes LOW on loud sounds (threshold trimpot).', deco: [['mic', 7, 8, 4.8], ['pot', 18, 9], ['soic', 26, 8, 8, 'LM393']],
    sim: { digital: { out: 'OUT', prop: 'loud', label: 'Sound', activeLow: true, labels: ['Quiet (OUT HIGH)', 'Loud (OUT LOW)'] } } }),
  audio({ type: 'yx5300', name: 'MP3 player YX5300 (serial)', pins: 'GND VCC TX RX', w: 43, d: 25, color: 'red', title: 'YX5300 MP3', description: 'UART-controlled MP3 / WAV player with a micro SD slot and a 3.5 mm headphone jack.', deco: [['soic', 18, 13, 16, 'YX5300'], ['sd', 33, 14, 1], ['audio', 8, 15]] }),
  audio({ type: 'tea5767', name: 'FM radio module TEA5767', pins: 'SDA SCL VCC GND ANT LOUT ROUT', w: 30, d: 30, color: 'green', title: 'TEA5767', description: 'I2C-tuned FM stereo receiver (76–108 MHz).', deco: [['shield', 15, 16, 11, 11, 'TEA5767'], ['audio', 26, 16]] }),
  audio({ type: 'rda5807', name: 'FM radio module RDA5807M', pins: 'SDA SCL VCC GND ANT LOUT ROUT', w: 15, d: 15, color: 'blue', title: 'RDA5807', description: 'Tiny FM receiver with RDS on I2C.', deco: [['shield', 7.5, 8, 11, 11, 'RDA5807']] }),
  audio({ type: 'bt-audio-receiver', name: 'Bluetooth audio receiver (BT 5.0)', pins: 'VCC GND LOUT=L ROUT=R AGND', w: 30, d: 20, color: 'blue', title: 'BT AUDIO', description: 'Stream phone audio over Bluetooth to line-level L/R outputs (feeds an amp).', deco: [['shield', 15, 12, 14, 12, 'BT5.0']] }),
  audio({ type: 'wtv020', name: 'Sound module WTV020-SD', pins: 'RST CLK DATA BUSY VDD GND SPKP=SPK+ SPKM=SPK−', vcc: 'VDD', w: 21, d: 21, color: 'black', title: 'WTV020-SD', description: 'Plays AD4 / WAV clips from a micro SD card, controlled by a 2-wire serial protocol.', deco: [['sd', 10.5, 12, 1]] }),
];

// =================================================================== motor drivers and controllers ("Motors")
const MO = 'Motors';
const drv = (o) => brk({ category: MO, ...o });
/** H-bridge driver: OUTA/OUTB follow INA/INB from the motor supply. */
const hbridgeSim = (pairs, vm, gnd = 'GND') => (ctx) => {
  const v = Math.max(0, ctx.vd(vm, gnd));
  for (const [a, b, oa, ob, en] of pairs) {
    if (en && !ctx.logic(en)) continue;
    const ia = ctx.logic(a), ib = ctx.logic(b);
    if (!ia && !ib) continue;
    ctx.add({ type: 'V', a: ctx.n(oa), b: ctx.n(gnd), v: ia ? Math.max(0, v - 0.4) : 0.1, r: 0.5 }, oa);
    ctx.add({ type: 'V', a: ctx.n(ob), b: ctx.n(gnd), v: ib ? Math.max(0, v - 0.4) : 0.1, r: 0.5 }, ob);
  }
};
const DRIVERS = [
  drv({ type: 'drv8825-driver', name: 'Stepper driver DRV8825', pins: 'EN=EN̅ M0 M1 M2 RST=RST̅ SLP=SLP̅ STEP DIR VMOT GNDM=GND B2 B1 A1 A2 FLT=FLT̅ GND', vcc: 'VMOT', w: 20, d: 15, color: 'purple', title: 'DRV8825', groups: [['GNDM', 'GND']], description: 'Bipolar stepper driver up to 2.2 A, 1/32 microstepping (STEP / DIR). Pin-compatible with the A4988.', deco: [['heatsink', 10, 8, 9, 9, 5], ['pot', 4, 9]] }),
  drv({ type: 'tmc2209-driver', name: 'Stepper driver TMC2209 (silent)', pins: 'EN=EN̅ MS1 MS2 PDN UART CLK STEP DIR VM GNDM=GND M2B M2A M1A M1B VIO GND', vcc: 'VM', w: 20, d: 15, color: 'black', title: 'TMC2209', groups: [['GNDM', 'GND']], description: 'Silent StealthChop stepper driver (2 A RMS) with UART configuration — 3D printers.', deco: [['heatsink', 10, 8, 9, 9, 5]], aliases: ['tmc2208'] }),
  drv({ type: 'tb6600-driver', name: 'Stepper driver TB6600 (4 A, enclosed)', pins: 'ENAM=ENA− ENAP=ENA+ DIRM=DIR− DIRP=DIR+ PULM=PUL− PULP=PUL+ BM=B− BP=B+ AM=A− AP=A+ VCC GND', w: 96, d: 56, color: 'black', title: 'TB6600', description: 'Enclosed 4 A stepper driver for NEMA 17/23 (9–42 V), with DIP-switch current and microstep settings.', deco: [['box', 48, 28, 94, 52, 30, 0x2b2d31]] }),
  drv({ type: 'tb6612-driver', name: 'Dual motor driver TB6612FNG', pins: 'VM VCC GND AO1 AO2 BO2 BO1 GND2=GND PWMA AIN2 AIN1 STBY BIN1 BIN2 PWMB GND3=GND', vcc: 'VCC', w: 20, d: 21, color: 'red', title: 'TB6612FNG', groups: [['GND', 'GND2', 'GND3']],
    description: 'Efficient MOSFET dual H-bridge (1.2 A per channel, 15 V): IN1/IN2 set direction, PWM sets speed, STBY HIGH enables.',
    deco: [['soic', 10, 12, 24, 'TB6612']], sim: (ctx) => { if (!ctx.logic('STBY')) return; hbridgeSim([['AIN1', 'AIN2', 'AO1', 'AO2', 'PWMA'], ['BIN1', 'BIN2', 'BO1', 'BO2', 'PWMB']], 'VM')(ctx); } }),
  drv({ type: 'drv8833-driver', name: 'Dual motor driver DRV8833', pins: 'ANI1=AIN1 ANI2=AIN2 VCC GND BNI1=BIN1 BNI2=BIN2 BO1 BO2 AO2 AO1 STBY=EEP', vcc: 'VCC', w: 19, d: 20, color: 'blue', title: 'DRV8833',
    description: '2 × 1.5 A H-bridge for small motors (2.7–10.8 V).', deco: [['soic', 9.5, 11, 16, 'DRV8833']], sim: hbridgeSim([['ANI1', 'ANI2', 'AO1', 'AO2'], ['BNI1', 'BNI2', 'BO1', 'BO2']], 'VCC') }),
  drv({ type: 'mx1508-driver', name: 'Dual motor driver MX1508', pins: 'IN1 IN2 IN3 IN4 GND VCC MOTA1=MA1 MOTA2=MA2 MOTB1=MB1 MOTB2=MB2', vcc: 'VCC', w: 25, d: 21, color: 'blue', title: 'MX1508',
    description: 'Cheap 2 × 1.5 A brushed motor driver (2–10 V) for toy cars.', deco: [['soic', 12.5, 11, 16, 'MX1508']], sim: hbridgeSim([['IN1', 'IN2', 'MOTA1', 'MOTA2'], ['IN3', 'IN4', 'MOTB1', 'MOTB2']], 'VCC') }),
  drv({ type: 'l9110s-driver', name: 'Dual motor driver L9110S', pins: 'B1A=B-1A B1B=B-1B GND VCC A1A=A-1A A1B=A-1B MA1=MOTOR_A MA2=MOTOR_A2 MB1=MOTOR_B MB2=MOTOR_B2', vcc: 'VCC', w: 29, d: 23, color: 'red', title: 'L9110S',
    description: 'Two L9110 H-bridges (800 mA each, 2.5–12 V).', deco: [['soic', 10, 12, 8, 'L9110'], ['soic', 19, 12, 8, 'L9110'], ['terminal', 6, 19, 2], ['terminal', 22, 19, 2]],
    sim: hbridgeSim([['A1A', 'A1B', 'MA1', 'MA2'], ['B1A', 'B1B', 'MB1', 'MB2']], 'VCC') }),
  drv({ type: 'bts7960-driver', name: 'High-current motor driver BTS7960 (43 A)', pins: 'RPWM LPWM REN=R_EN LEN=L_EN RIS=R_IS LIS=L_IS VCC GND', w: 50, d: 50, color: 'red', title: 'IBT-2 BTS7960',
    description: 'Half-bridge pair for big DC motors (6–27 V, 43 A): RPWM / LPWM set direction and speed, R_EN / L_EN HIGH to enable. The motor and supply go on the screw terminals.', deco: [['heatsink', 25, 30, 40, 30, 14], ['terminal', 25, 8, 4]] }),
  drv({ type: 'vnh2sp30-driver', name: 'Motor driver VNH2SP30 (30 A)', pins: 'GND VCC INA INB PWM EN CS', w: 46, d: 33, color: 'blue', title: 'VNH2SP30', description: 'Monster-moto style 30 A H-bridge with current sense.', deco: [['soic', 23, 16, 30, 'VNH2SP30'], ['terminal', 38, 16, 3, 'y']] }),
  drv({ type: 'uln2003-board', name: 'Stepper driver board ULN2003 (28BYJ-48)', pins: 'IN1 IN2 IN3 IN4 GND=− VCC=+', w: 35, d: 32, color: 'green', title: 'ULN2003', gnd: 'GND',
    description: 'ULN2003 board with LEDs and a 5-pin socket for the 28BYJ-48 stepper: drive IN1–IN4 in sequence.', deco: [['dip', 17, 16, 16, ['ULN2003APG']], ['led', 26, 26, 'A', 0xff3030], ['led', 29, 26, 'B', 0xff3030], ['led', 26, 29, 'C', 0xff3030], ['led', 29, 29, 'D', 0xff3030], ['box', 6, 26, 12, 6, 7, 'white']] }),
  drv({ type: 'esc-30a', name: 'Brushless ESC 30 A', pins: 'SIG=Signal_(white) BEC=BEC_5V_(red) GND=GND_(black)', vcc: 'BEC', w: 25, d: 20, color: 'black', title: 'ESC 30A', pwrLed: false,
    description: 'Electronic speed controller for brushless motors: drive SIG like a servo (1–2 ms pulses); BEC supplies 5 V.', deco: [['box', 12.5, 11, 24, 18, 8, 0x1b4fb0]] }),
  drv({ type: 'relay-module-ssr', name: 'Solid-state relay module G3MB-202P', pins: 'DCP=DC+ DCM=DC− CH1', vcc: 'DCP', gnd: 'DCM', w: 25, d: 34, color: 'blue', category: 'Outputs', title: 'SSR 1CH',
    description: 'Omron G3MB-202P SSR (2 A AC loads, silent switching) with an input LED: CH1 HIGH switches the AC terminal.', deco: [['box', 12.5, 18, 10, 4.5, 16, 'black'], ['terminal', 12.5, 29, 2], ['smd', 6, 8]] }),
];

export const MODULES2 = { comms: COMMS, power: POWER, audio: AUDIO, drivers: DRIVERS };
