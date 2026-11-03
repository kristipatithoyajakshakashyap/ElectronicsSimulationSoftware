// Sensor modules: environment, light, distance, motion / IMU, force, current and voltage, liquid, gas,
// biometric, position and identification. Analog and switch-type sensors are simulated with a property you
// set (temperature, distance, light …); bus sensors without a library model are shown with their pinout.
import { brk } from './modkit.js';

const S = 'Sensors';
const lin = (min, max) => (v) => (v - min) / (max - min);
const I2C = 'VCC GND SCL SDA';
const sensor = (o) => brk({ category: S, ...o });

// ------------------------------------------------------------ environment (I2C / SPI breakouts)
const ENV = [
  sensor({ type: 'bme280', name: 'Temperature / humidity / pressure BME280', pins: 'VIN=VIN GND SCL SDA', vcc: 'VIN', w: 15, d: 13, color: 'purple', title: 'BME280',
    description: 'Bosch environmental sensor: temperature, humidity and barometric pressure over I2C (0x76 / 0x77) or SPI.', deco: [['qfn', 7.5, 7.5, 2.5, 'BME']], aliases: ['gy-bme280'] }),
  sensor({ type: 'bme680', name: 'Air quality / environment BME680', pins: 'VCC GND SCL SDA SDO CS', w: 18, d: 15, color: 'purple', title: 'BME680', description: 'Gas (VOC) resistance plus temperature, humidity and pressure on I2C / SPI.', deco: [['qfn', 9, 8.5, 3, 'BME680']] }),
  sensor({ type: 'sht31', name: 'Temperature / humidity SHT31', pins: I2C, w: 15, d: 13, color: 'purple', title: 'SHT31', description: 'High-accuracy (±0.3 °C, ±2 %RH) digital sensor on I2C (0x44).', deco: [['qfn', 7.5, 8, 2.5, 'SHT31']], aliases: ['sht30', 'sht35'] }),
  sensor({ type: 'aht20', name: 'Temperature / humidity AHT20', pins: 'VIN=VIN GND SCL SDA', vcc: 'VIN', w: 14, d: 12, color: 'black', title: 'AHT20', description: 'Low-cost calibrated humidity sensor on I2C (0x38). AHT10 / AHT21 compatible.', deco: [['qfn', 7, 7.5, 3, 'AHT']], aliases: ['aht10', 'aht21'] }),
  sensor({ type: 'htu21d', name: 'Temperature / humidity HTU21D / SI7021', pins: 'VIN=VIN GND SCL SDA', vcc: 'VIN', w: 15, d: 14, color: 'purple', title: 'HTU21D', description: 'Digital humidity / temperature sensor on I2C (0x40).', deco: [['qfn', 7.5, 8, 3, 'HTU21']], aliases: ['si7021', 'gy-21'] }),
  sensor({ type: 'bmp180', name: 'Barometer BMP180', pins: 'VIN=VIN GND SCL SDA 3V3=3.3V', vcc: 'VIN', w: 14, d: 13, color: 'purple', title: 'BMP180', description: 'Barometric pressure / altitude sensor on I2C (0x77), the predecessor of the BMP280.', deco: [['box', 7, 8, 3.6, 3.6, 0.9, 'steel']], aliases: ['gy-68'] }),
  sensor({ type: 'ms5611', name: 'High-resolution barometer MS5611', pins: 'VCC GND SCL SDA CSB SDO PS', w: 19, d: 13, color: 'purple', title: 'GY-63 MS5611', description: '10 cm altitude resolution pressure sensor (drones, variometers).', deco: [['box', 9, 8, 5, 3, 1, 'steel']] }),
  sensor({ type: 'lm75', name: 'Temperature sensor LM75', pins: 'VCC GND SDA SCL OS', w: 15, d: 12, color: 'blue', title: 'LM75', description: 'I2C digital thermometer with thermostat output (0x48–0x4F).', deco: [['soic', 7.5, 7.5, 8, 'LM75A']] }),
  sensor({ type: 'tmp102', name: 'Temperature sensor TMP102', pins: 'VCC GND SDA SCL ALT ADD0', w: 15, d: 12, color: 'red', title: 'TMP102', description: '0.0625 °C resolution digital thermometer on I2C.', deco: [['qfn', 7.5, 7.5, 1.6, '']] }),
  sensor({ type: 'mlx90614', name: 'Infrared thermometer MLX90614', pins: 'VIN=VIN GND SCL SDA', vcc: 'VIN', w: 17, d: 11, color: 'blue', title: 'GY-906', description: 'Contact-less IR thermometer (−70…380 °C object temperature) on I2C (0x5A).', deco: [['can', 8.5, 6.5, 4.6, 4.2]], aliases: ['gy-906'] }),
  sensor({ type: 'max31855', name: 'Thermocouple amplifier MAX31855', pins: 'VIN=VIN GND 3VO DO=DO CS CLK', vcc: 'VIN', w: 22, d: 20, color: 'blue', title: 'MAX31855', description: 'K-type thermocouple to SPI (−200…1350 °C), cold-junction compensated.', deco: [['soic', 10, 9, 8, 'MAX31855'], ['terminal', 16, 15, 2]] }),
  sensor({ type: 'ds18b20-probe', name: 'Waterproof temperature probe DS18B20', pins: 'VCC=VCC_(red) DQ=Data_(yellow) GND=GND_(black)', vcc: 'VCC', w: 14, d: 10, color: 'black', title: 'DS18B20 probe',
    description: 'DS18B20 sealed in a stainless tube on a 1 m cable (1-Wire, −55…125 °C). Add a 4.7 kΩ pull-up on DQ.', deco: [['cyl', 7, 6, 3, 25, 'steel']], aliases: ['waterproof ds18b20'] }),
  sensor({ type: 'ccs811', name: 'Air quality CCS811 (eCO₂ / TVOC)', pins: 'VCC GND SCL SDA WAK INT RST ADD', w: 21, d: 15, color: 'purple', title: 'CCS811', description: 'Metal-oxide VOC sensor reporting equivalent CO₂ and TVOC over I2C.', deco: [['qfn', 10.5, 8.5, 2.7, 'CCS']] }),
  sensor({ type: 'sgp30', name: 'Air quality SGP30', pins: 'VIN=VIN GND SCL SDA', vcc: 'VIN', w: 17, d: 13, color: 'black', title: 'SGP30', description: 'Multi-pixel gas sensor: TVOC and eCO₂ over I2C.', deco: [['qfn', 8.5, 7.5, 2.4, 'SGP']] }),
  sensor({ type: 'mh-z19', name: 'CO₂ sensor MH-Z19B (NDIR)', pins: 'VIN=Vin GND RX TX PWM HD', vcc: 'VIN', w: 40, d: 20, color: 'black', title: 'MH-Z19B', description: 'True NDIR CO₂ sensor (0–5000 ppm) with UART and PWM outputs.', deco: [['box', 20, 12, 33, 16, 8, 0xd4b45a]] }),
  sensor({ type: 'pms5003', name: 'Particulate sensor PMS5003 (PM2.5)', pins: 'VCC GND SET RX TX RST', w: 40, d: 30, color: 'black', title: 'PMS5003', description: 'Laser particle counter for PM1.0 / PM2.5 / PM10 over UART (5 V fan, 3.3 V logic).', deco: [['box', 20, 17, 38, 26, 12, 'steel']] }),
  sensor({ type: 'gp2y1010', name: 'Dust sensor Sharp GP2Y1010AU0F', pins: 'VLED=V-LED LEDGND=LED-GND LED VO=Vo GND VCC', vcc: 'VCC', w: 46, d: 30, color: 'black', title: 'GP2Y1010',
    description: 'Optical dust sensor: pulse the LED, then read Vo with analogRead() (≈ 0.5 V per 0.1 mg/m³).', deco: [['box', 23, 17, 44, 26, 18, 0x2a2b2e]],
    sim: { analog: { out: 'VO', prop: 'dust', label: 'Dust density (mg/m³)', min: 0, max: 0.5, step: 0.01, def: 0.05, unit: 'mg/m³', frac: (v) => (0.6 + v * 5) / 5 } } }),
];

// ------------------------------------------------------------ gas (MQ series): one module per sensor head type
const MQ = [['MQ-3', 'Alcohol (breath)', 'ppm alcohol', 10000], ['MQ-4', 'Methane / natural gas', 'ppm CH₄', 10000], ['MQ-5', 'LPG / natural gas', 'ppm LPG', 10000],
  ['MQ-6', 'LPG / butane', 'ppm LPG', 10000], ['MQ-7', 'Carbon monoxide', 'ppm CO', 2000], ['MQ-8', 'Hydrogen', 'ppm H₂', 10000], ['MQ-9', 'CO and flammable gas', 'ppm CO', 2000],
  ['MQ-131', 'Ozone', 'ppb O₃', 1000], ['MQ-136', 'Hydrogen sulfide', 'ppm H₂S', 200], ['MQ-137', 'Ammonia', 'ppm NH₃', 500]];
const GAS = MQ.map(([mark, gas, unit, max]) => sensor({
  type: `${mark.toLowerCase()}-gas`, name: `Gas sensor ${mark} (${gas.toLowerCase()})`, pins: 'VCC GND DO AO', w: 32, d: 22, color: 'blue', title: mark,
  description: `${mark} metal-oxide ${gas.toLowerCase()} sensor module: AO rises with concentration (analogRead), DO goes LOW above the threshold set by the trimpot. The heater needs about 24 h burn-in and 1 min warm-up.`,
  deco: [['mq', 10, 12], ['pot', 26, 15], ['soic', 26, 7, 8, 'LM393'], ['led', 26, 19, 'DO', 0x30ff60]],
  sim: { analog: { out: 'AO', prop: 'ppm', label: `Concentration (${unit})`, min: 0, max, step: max / 200, def: max / 20, unit, frac: (v) => 0.1 + 0.85 * Math.sqrt(v / max), digital: { out: 'DO', activeLow: true, when: (v) => v > max * 0.3 } } },
  power: 150,
}));

// ------------------------------------------------------------ light / colour / UV
const LIGHT = [
  sensor({ type: 'tsl2561', name: 'Light sensor TSL2561', pins: 'VCC GND SCL SDA INT ADDR', w: 19, d: 13, color: 'blue', title: 'TSL2561', description: 'Lux sensor with broadband + IR photodiodes on I2C (0.1–40 000 lux).', deco: [['box', 9.5, 7.5, 2.6, 3.8, 0.8, 'clear']] }),
  sensor({ type: 'tsl2591', name: 'High-range light sensor TSL2591', pins: 'VIN=VIN GND SCL SDA INT', vcc: 'VIN', w: 18, d: 15, color: 'black', title: 'TSL2591', description: '600 M:1 dynamic range lux sensor on I2C (0x29).', deco: [['box', 9, 8, 2, 2.4, 0.8, 'clear']] }),
  sensor({ type: 'veml7700', name: 'Ambient light sensor VEML7700', pins: 'VIN=VIN GND SCL SDA', vcc: 'VIN', w: 18, d: 15, color: 'black', title: 'VEML7700', description: '16-bit ambient light sensor on I2C (0x10).', deco: [['box', 9, 8, 4, 2, 1, 'clear']] }),
  sensor({ type: 'max44009', name: 'Ambient light sensor MAX44009', pins: 'VIN=VIN GND SCL SDA INT', vcc: 'VIN', w: 14, d: 12, color: 'purple', title: 'GY-49', description: 'Ultra-low-power lux sensor on I2C (0.045–188 000 lux).', deco: [['box', 7, 7, 2, 2, 0.6, 'clear']] }),
  sensor({ type: 'apds9960', name: 'Gesture / colour / proximity APDS-9960', pins: 'VIN=VIN GND SCL SDA INT', vcc: 'VIN', w: 20, d: 15, color: 'purple', title: 'APDS-9960', description: 'Detects swipe gestures, RGB colour, ambient light and proximity over I2C (0x39).', deco: [['box', 10, 8, 3.9, 2.4, 1.3, 'black']] }),
  sensor({ type: 'tcs34725', name: 'RGB colour sensor TCS34725', pins: 'LED INT SDA SCL 3V3 GND VIN=VIN', vcc: 'VIN', w: 20, d: 20, color: 'blue', title: 'TCS34725', description: 'RGB + clear colour sensor with IR filter and a white illumination LED (I2C 0x29).', deco: [['box', 10, 11, 2, 2.4, 0.8, 'clear'], ['led', 10, 16, 'LED', 0xffffff]] }),
  sensor({ type: 'tcs3200', name: 'Colour sensor TCS3200 / TCS230', pins: 'S0 S1 S2 S3 OUT VCC GND OE', w: 28, d: 28, color: 'blue', title: 'TCS3200', description: 'Colour-to-frequency converter: select a filter with S2/S3 and measure the OUT frequency with pulseIn(). Four white LEDs light the target.', deco: [['box', 14, 15, 5, 5, 1, 'clear'], ['led', 7, 22, 'L1', 0xffffff], ['led', 21, 22, 'L2', 0xffffff], ['led', 7, 8, 'L3', 0xffffff], ['led', 21, 8, 'L4', 0xffffff]] }),
  sensor({ type: 'guva-s12sd', name: 'UV sensor GUVA-S12SD', pins: 'GND VCC OUT=SIG', w: 22, d: 12, color: 'purple', title: 'GUVA-S12SD', description: 'Analog UV-B / UV-A sensor: OUT ≈ UV index / 10 V (analogRead).', deco: [['box', 15, 6, 2.5, 3, 1, 'clear']],
    sim: { analog: { out: 'OUT', prop: 'uvi', label: 'UV index', min: 0, max: 11, step: 0.1, def: 3, unit: 'UVI', frac: (v) => (v * 0.1) / 5 } } }),
  sensor({ type: 'ml8511', name: 'UV sensor ML8511', pins: '3V3 EN OUT GND VIN=VIN', vcc: 'VIN', w: 16, d: 14, color: 'purple', title: 'ML8511', description: 'Analog UV intensity sensor (1–2.8 V for 0–15 mW/cm²).', deco: [['qfn', 8, 8, 3, '']],
    sim: { analog: { out: 'OUT', prop: 'mw', label: 'UV intensity (mW/cm²)', min: 0, max: 15, step: 0.1, def: 3, unit: 'mW/cm²', frac: (v, p) => (1 + v * 0.12) / 5 } } }),
  sensor({ type: 'temt6000', name: 'Ambient light sensor TEMT6000', pins: 'VCC GND OUT=SIG', w: 11, d: 10, color: 'red', title: 'TEMT6000', description: 'Phototransistor light sensor with a 10 kΩ load: OUT voltage rises with light (0–1000 lux).', deco: [['box', 5.5, 6.5, 2, 4, 1.2, 'clear']],
    sim: { analog: { out: 'OUT', prop: 'lux', label: 'Light (lux)', min: 0, max: 1000, step: 5, def: 300, unit: 'lux', frac: (v) => v / 1000 } } }),
];

// ------------------------------------------------------------ distance / presence / motion
const DIST = [
  sensor({ type: 'vl53l0x', name: 'Laser distance sensor VL53L0X (ToF)', pins: 'VIN=VIN GND SCL SDA GPIO1 XSHUT', vcc: 'VIN', w: 18, d: 13, color: 'purple', title: 'VL53L0X', description: 'Time-of-flight laser ranging up to 2 m with mm resolution, on I2C (0x29).', deco: [['box', 9, 8, 4.4, 2.4, 1, 'black']], aliases: ['gy-530', 'tof'] }),
  sensor({ type: 'vl53l1x', name: 'Laser distance sensor VL53L1X (ToF)', pins: 'VIN=VIN GND SCL SDA GPIO1 XSHUT', vcc: 'VIN', w: 18, d: 15, color: 'black', title: 'VL53L1X', description: 'Time-of-flight laser ranging up to 4 m on I2C (0x29).', deco: [['box', 9, 8.5, 4.9, 2.5, 1.6, 'black']] }),
  sensor({ type: 'tf-luna', name: 'LiDAR TF-Luna', pins: '5V RX TX GND CFG MUX', vcc: '5V', w: 35, d: 21, color: 'black', title: 'TF-Luna', description: 'Single-point LiDAR (0.2–8 m) with UART / I2C output.', deco: [['box', 17.5, 11, 33, 19, 12, 0x1e1f22], ['lens', 12, 11, 3.5, 12.5], ['lens', 23, 11, 3.5, 12.5]] }),
  sensor({ type: 'gp2y0a21', name: 'IR distance sensor Sharp GP2Y0A21 (10–80 cm)', pins: 'VO=Vo GND VCC', w: 30, d: 13, color: 'black', title: 'GP2Y0A21',
    description: 'Analog infrared range finder: Vo falls from about 3 V at 10 cm to 0.4 V at 80 cm (non-linear).', deco: [['box', 15, 6.5, 29, 13, 13, 0x1e1f22], ['lens', 8, 6.5, 3.2, 13.5], ['lens', 22, 6.5, 3.2, 13.5]],
    sim: { analog: { out: 'VO', prop: 'cm', label: 'Distance (cm)', min: 8, max: 80, step: 0.5, def: 25, unit: 'cm', frac: (v) => Math.min(3.1, 27 / (v + 0.42)) / 5 } } }),
  sensor({ type: 'gp2y0a02', name: 'IR distance sensor Sharp GP2Y0A02 (20–150 cm)', pins: 'VO=Vo GND VCC', w: 37, d: 13, color: 'black', title: 'GP2Y0A02',
    description: 'Long-range analog IR range finder (20–150 cm): about 2.7 V at 20 cm to 0.4 V at 150 cm.', deco: [['box', 18.5, 6.5, 36, 13, 21, 0x1e1f22], ['lens', 10, 6.5, 4, 21.5], ['lens', 27, 6.5, 4, 21.5]],
    sim: { analog: { out: 'VO', prop: 'cm', label: 'Distance (cm)', min: 15, max: 150, step: 1, def: 60, unit: 'cm', frac: (v) => Math.min(2.8, 60 / (v + 2)) / 5 } } }),
  sensor({ type: 'jsn-sr04t', name: 'Waterproof ultrasonic JSN-SR04T', pins: '5V TRIG ECHO GND', vcc: '5V', w: 41, d: 28, color: 'black', title: 'JSN-SR04T', description: 'HC-SR04-compatible ultrasonic ranger with a sealed probe on a cable (25–450 cm) — tanks and parking sensors.', deco: [['soic', 20, 15, 16, 'STC'], ['coil', 32, 18, 3, 4]] }),
  sensor({ type: 'us-100', name: 'Ultrasonic sensor US-100', pins: 'VCC TRIG=Trig/TX ECHO=Echo/RX GND GND2=GND', w: 45, d: 20, color: 'blue', title: 'US-100', description: 'Ultrasonic ranger with temperature compensation; pulse mode (like HC-SR04) or UART mode.', groups: [['GND', 'GND2']], deco: [['cyl', 10.5, 10.5, 8, 11.8, 'steel'], ['cyl', 34.5, 10.5, 8, 11.8, 'steel']] }),
  sensor({ type: 'am312', name: 'Mini PIR motion sensor AM312', pins: 'VCC OUT GND', w: 10, d: 10, color: 'green', title: 'AM312', description: 'Tiny pyroelectric motion sensor (2.7–12 V): OUT goes HIGH for ~2 s on motion.', deco: [['dome', 5, 5, 4.5]],
    sim: { digital: { out: 'OUT', prop: 'motion', label: 'Motion', labels: ['Still (OUT LOW)', 'Motion (OUT HIGH)'] } } }),
  sensor({ type: 'hc-sr505', name: 'Mini PIR motion sensor HC-SR505', pins: 'VCC OUT GND', w: 10, d: 10, color: 'green', title: 'SR505', description: 'Small PIR sensor with 8 s hold time: OUT HIGH while motion is detected.', deco: [['dome', 5, 5, 4.5]],
    sim: { digital: { out: 'OUT', prop: 'motion', label: 'Motion', labels: ['Still (OUT LOW)', 'Motion (OUT HIGH)'] } } }),
  sensor({ type: 'rcwl-0516', name: 'Microwave radar motion sensor RCWL-0516', pins: '3V3 GND OUT VIN=VIN CDS', vcc: 'VIN', w: 36, d: 17, color: 'blue', title: 'RCWL-0516', description: 'Doppler radar presence sensor: sees motion through plastic and thin walls; OUT HIGH for 2 s per detection.', deco: [['soic', 26, 9, 16, 'RCWL-9196']],
    sim: { digital: { out: 'OUT', prop: 'motion', label: 'Motion', labels: ['Still (OUT LOW)', 'Motion (OUT HIGH)'] } } }),
  sensor({ type: 'ld2410', name: 'mmWave presence sensor HLK-LD2410', pins: 'UTX URX OUT GND VCC', w: 20, d: 16, color: 'black', title: 'LD2410', description: '24 GHz radar that detects people even when sitting still; OUT HIGH while someone is present.', deco: [['shield', 10, 9, 14, 11, 'LD2410']],
    sim: { digital: { out: 'OUT', prop: 'present', label: 'Person', labels: ['No one (OUT LOW)', 'Present (OUT HIGH)'] } } }),
  sensor({ type: 'line-5ch', name: '5-channel line tracker TCRT5000', pins: 'GND 5V OUT1 OUT2 OUT3 OUT4 OUT5', vcc: '5V', w: 50, d: 18, color: 'blue', title: '5-CH TRACKER', description: 'Five reflective IR sensors in a row for line-following robots: each OUT is HIGH over a black line (like the single TCRT5000 modules).',
    deco: [['box', 6, 10, 10, 5.8, 7, 'black'], ['box', 15.5, 10, 10, 5.8, 7, 'black'], ['box', 25, 10, 10, 5.8, 7, 'black'], ['box', 34.5, 10, 10, 5.8, 7, 'black'], ['box', 44, 10, 10, 5.8, 7, 'black']],
    defaults: { line: 2 }, inspector: [{ key: 'line', label: 'Line under sensor', type: 'select', options: [0, 1, 2, 3, 4, 5].map((v) => ({ value: v, label: v ? `${v}` : 'None' })) }],
    sim(ctx) { if (!ctx.powered('5V', 'GND', 3)) return; for (let i = 1; i <= 5; i++) ctx.add({ type: 'V', a: ctx.n(`OUT${i}`), b: ctx.n('GND'), v: ctx.props.line === i ? ctx.vd('5V', 'GND') : 0, r: 1000 }, `OUT${i}`); },
    info: (ctx) => (ctx.props.line ? `Line under sensor ${ctx.props.line} (OUT${ctx.props.line} HIGH)` : 'No line') }),
];

// ------------------------------------------------------------ IMU / orientation
const IMU = [
  sensor({ type: 'mpu9250', name: '9-axis IMU MPU-9250', pins: 'VCC GND SCL SDA EDA ECL AD0 INT NCS FSYNC', w: 25, d: 16, color: 'purple', title: 'MPU-9250', description: 'Accelerometer + gyroscope + magnetometer on I2C (0x68) or SPI.', deco: [['qfn', 12.5, 9, 3, 'MPU']] }),
  sensor({ type: 'bno055', name: 'Absolute orientation BNO055', pins: 'VIN=VIN 3VO GND SDA SCL RST INT ADR PS0 PS1', vcc: 'VIN', w: 27, d: 20, color: 'black', title: 'BNO055', description: '9-DOF sensor with on-chip fusion: outputs ready-made Euler angles / quaternions over I2C.', deco: [['qfn', 13.5, 11, 3.8, 'BNO055']] }),
  sensor({ type: 'adxl345', name: 'Accelerometer ADXL345', pins: 'GND VCC CS INT1 INT2 SDO SDA SCL', w: 21, d: 15, color: 'purple', title: 'GY-291', description: '3-axis ±16 g accelerometer with tap / free-fall detection on I2C or SPI.', deco: [['qfn', 10.5, 8, 3, 'ADXL']], aliases: ['gy-291'] }),
  sensor({ type: 'adxl335', name: 'Analog accelerometer ADXL335', pins: 'VCC X Y Z GND', w: 21, d: 17, color: 'purple', title: 'GY-61', description: '3-axis ±3 g accelerometer with analog outputs (1.65 V at 0 g, 330 mV/g at 3.3 V).',
    deco: [['qfn', 10.5, 9, 4, 'ADXL335']], defaults: { gx: 0, gy: 0, gz: 1 },
    inspector: ['x', 'y', 'z'].map((a) => ({ key: `g${a}`, label: `${a.toUpperCase()} acceleration (g)`, type: 'range', min: -3, max: 3, step: 0.05 })),
    sim(ctx) { if (!ctx.powered('VCC', 'GND', 1.8)) return; const v = ctx.vd('VCC', 'GND'); for (const a of ['X', 'Y', 'Z']) ctx.add({ type: 'V', a: ctx.n(a), b: ctx.n('GND'), v: Math.max(0, Math.min(v, v / 2 + 0.1 * v * ctx.props[`g${a.toLowerCase()}`])), r: 32000 }, a); },
    info: (ctx) => `X ${ctx.props.gx} g · Y ${ctx.props.gy} g · Z ${ctx.props.gz} g` }),
  sensor({ type: 'hmc5883l', name: 'Compass HMC5883L / QMC5883L', pins: 'VCC GND SCL SDA DRDY', w: 18, d: 14, color: 'purple', title: 'GY-273', description: '3-axis magnetometer for heading (I2C 0x1E, or 0x0D on the QMC5883L clone).', deco: [['qfn', 9, 8, 3, 'L883']], aliases: ['qmc5883l', 'gy-273'] }),
  sensor({ type: 'lsm6ds3', name: '6-axis IMU LSM6DS3', pins: 'VIN=VIN GND SCL SDA SDO CS INT1 INT2', vcc: 'VIN', w: 21, d: 15, color: 'purple', title: 'LSM6DS3', description: 'Accelerometer + gyroscope with pedometer, I2C / SPI.', deco: [['qfn', 10.5, 8, 2.5, 'LSM6']] }),
  sensor({ type: 'as5600', name: 'Magnetic angle encoder AS5600', pins: 'VCC OUT GND DIR SCL SDA GPO', w: 23, d: 23, color: 'purple', title: 'AS5600', description: '12-bit contact-less angle sensor: a diametric magnet above the chip; analog OUT (0–VCC for 0–360°) or I2C.',
    deco: [['soic', 11.5, 12, 8, 'AS5600']], sim: { analog: { out: 'OUT', prop: 'deg', label: 'Magnet angle (°)', min: 0, max: 360, step: 1, def: 90, unit: '°' } } }),
];

// ------------------------------------------------------------ force / bend / weight
const FORCE = [
  sensor({ type: 'fsr402', name: 'Force-sensitive resistor FSR402', pins: '1=Lead_1 2=Lead_2', w: 18, d: 10, color: 'black', title: 'FSR402', pwrLed: false,
    description: 'Round pressure pad whose resistance drops from >1 MΩ (no touch) to ~250 Ω (10 kg). Use it in a divider with 10 kΩ.', deco: [['cyl', 9, 6.5, 8.5, 0.4, 'black']],
    defaults: { grams: 200 }, inspector: [{ key: 'grams', label: 'Force (g)', type: 'range', min: 0, max: 10000, step: 10 }],
    sim(ctx) { const gr = ctx.props.grams; ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: gr < 20 ? 1e7 : Math.max(200, 2.5e5 / Math.pow(gr / 10, 0.9)) }, 'R'); },
    info: (ctx) => `${ctx.props.grams} g` }),
  sensor({ type: 'flex-sensor', name: 'Flex sensor 2.2" / 4.5"', pins: '1=Lead_1 2=Lead_2', w: 14, d: 12, color: 'black', title: 'FLEX', pwrLed: false,
    description: 'Bend sensor: about 25 kΩ flat, rising to ~100 kΩ at 180° bend. Glove and robot-finger projects.', deco: [['box', 7, 30, 6.4, 50, 0.4, 'black']],
    defaults: { deg: 0 }, inspector: [{ key: 'deg', label: 'Bend (°)', type: 'range', min: 0, max: 180, step: 1 }],
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: 25000 + ctx.props.deg * 420 }, 'R'); }, info: (ctx) => `${ctx.props.deg}° → ${(25 + ctx.props.deg * 0.42).toFixed(0)} kΩ` }),
  sensor({ type: 'piezo-vibration', name: 'Piezo vibration sensor (analog)', pins: 'GND VCC OUT=SIG', w: 30, d: 16, color: 'black', title: 'PIEZO', description: 'Piezo film on a board: OUT spikes with vibration and knocks (analogRead the peak).', deco: [['cyl', 20, 8, 7, 0.4, 'steel']],
    sim: { analog: { out: 'OUT', prop: 'level', label: 'Vibration level (%)', min: 0, max: 100, step: 1, def: 0, unit: '%' } } }),
];

// ------------------------------------------------------------ current / voltage / power
const ELEC = [
  sensor({ type: 'acs712-20a', name: 'Current sensor ACS712 20 A / 30 A', pins: 'VCC OUT GND', w: 31, d: 13, color: 'red', title: 'ACS712',
    description: 'Hall-effect current sensor: OUT = VCC/2 + 100 mV/A (20 A version) or 66 mV/A (30 A). The load current runs through the screw terminal.',
    deco: [['soic', 13, 7, 8, 'ACS712'], ['terminal', 24, 7, 2, 'y']], variants: [['20A', 0.1], ['30A', 0.066]].map(([r, s]) => ({ id: `ACS712-${r}`, name: `ACS712 ${r} current sensor`, props: { sens: s, amps: 0 } })),
    sim: { analog: { out: 'OUT', prop: 'amps', label: 'Current (A)', min: -30, max: 30, step: 0.1, def: 0, unit: 'A', frac: (v, p) => 0.5 + ((p.sens || 0.1) * v) / 5 } } }),
  sensor({ type: 'ina219', name: 'Current / power monitor INA219', pins: 'VCC GND SCL SDA VINP=VIN+ VINM=VIN−', w: 25, d: 20, color: 'purple', title: 'INA219', description: 'High-side current, bus voltage and power over I2C (0.1 Ω shunt, ±3.2 A, 26 V).', deco: [['soic', 10, 10, 8, 'INA219'], ['box', 18, 10, 6.3, 3.2, 0.6, 'black'], ['terminal', 21, 16, 2]] }),
  sensor({ type: 'ina226', name: 'Current / power monitor INA226', pins: 'VCC GND SCL SDA ALE VBS INP=IN+ INM=IN−', w: 25, d: 20, color: 'purple', title: 'INA226', description: '16-bit high-precision current / voltage / power monitor on I2C (36 V).', deco: [['soic', 10, 10, 10, 'INA226'], ['box', 18, 10, 6.3, 3.2, 0.6, 'black']] }),
  sensor({ type: 'voltage-sensor-25v', name: 'Voltage sensor module (0–25 V)', pins: 'S + -', w: 27, d: 14, color: 'red', title: 'VOLTAGE', pwrLed: false,
    description: 'Resistor divider (30 kΩ / 7.5 kΩ, ratio 5:1) that brings 0–25 V down to 0–5 V for analogRead. Measure the source on the screw terminal (VCC / GND), read S.',
    pinsExtra: true, deco: [['terminal', 9, 9, 2], ['smd', 18, 9], ['smd', 21, 9]],
    defaults: { volts: 12 }, inspector: [{ key: 'volts', label: 'Measured voltage (V)', type: 'range', min: 0, max: 25, step: 0.1 }],
    sim(ctx) { ctx.add({ type: 'V', a: ctx.n('S'), b: ctx.n('-'), v: ctx.props.volts / 5, r: 6000 }, 'S'); }, info: (ctx) => `${ctx.props.volts} V → S ${(ctx.props.volts / 5).toFixed(2)} V` }),
  sensor({ type: 'zmct103c', name: 'AC current transformer ZMCT103C', pins: 'VCC GND OUT', w: 30, d: 22, color: 'blue', title: 'ZMCT103C', description: '5 A AC current transformer with an op-amp: OUT is an AC signal around VCC/2 proportional to the current.', deco: [['cyl', 10, 12, 8, 9, 'black'], ['pot', 23, 15], ['soic', 23, 7, 8, 'LM358']],
    sim: { analog: { out: 'OUT', prop: 'amps', label: 'AC current (A RMS)', min: 0, max: 5, step: 0.05, def: 0, unit: 'A', frac: (v) => 0.5 + v * 0.05 } } }),
  sensor({ type: 'zmpt101b', name: 'AC voltage sensor ZMPT101B', pins: 'VCC OUT GND GND2=GND', w: 49, d: 19, color: 'blue', title: 'ZMPT101B', description: 'Isolated AC mains voltage transformer with amplifier: OUT is an AC signal around VCC/2.', groups: [['GND', 'GND2']], deco: [['box', 14, 10, 18, 15, 13, 0x2b4fb0], ['pot', 38, 12], ['soic', 38, 5, 8, 'LM358'], ['terminal', 4, 10, 2, 'y']] }),
  sensor({ type: 'sct-013', name: 'Split-core current clamp SCT-013', pins: 'T=Tip R=Ring S=Sleeve', w: 16, d: 14, color: 'black', title: 'SCT-013', pwrLed: false, description: 'Clamp-on AC current transformer with a 3.5 mm plug (100 A : 50 mA, or voltage-output versions). Needs a burden resistor and a bias divider.', deco: [['audio', 8, 8]] }),
];

// ------------------------------------------------------------ liquid, soil, weather
const LIQ = [
  sensor({ type: 'soil-capacitive', name: 'Capacitive soil moisture sensor v1.2', pins: 'GND VCC AOUT', w: 23, d: 98, color: 'black', title: 'SOIL v1.2',
    description: 'Corrosion-free capacitive soil probe: AOUT ≈ 2.9 V in dry air down to ≈ 1.3 V in wet soil (analogRead).', deco: [['soic', 11.5, 80, 14, 'TLC555'], ['box', 11.5, 40, 19, 50, 0.1, 'black']],
    sim: { analog: { out: 'AOUT', prop: 'moist', label: 'Moisture (%)', min: 0, max: 100, step: 1, def: 40, unit: '%', frac: (v) => (2.9 - v * 0.016) / 5 } } }),
  sensor({ type: 'yf-s201', name: 'Water flow sensor YF-S201', pins: 'VCC=Red_(5V) OUT=Yellow_(pulse) GND=Black', w: 18, d: 12, color: 'black', title: 'YF-S201', pwrLed: false,
    description: 'Hall-effect turbine flow meter (1–30 L/min): count the pulses on OUT, ≈ 7.5 Hz per L/min.', deco: [['cyl', 9, 6, 13, 26, 'black']] }),
  sensor({ type: 'tds-meter', name: 'TDS sensor (water quality)', pins: 'GND VCC A=Analog', w: 42, d: 32, color: 'blue', title: 'TDS Meter v1.0', description: 'Total dissolved solids probe board: A outputs 0–2.3 V for 0–1000 ppm.', deco: [['soic', 20, 15, 8, 'LM358'], ['female', 34, 26, 2]],
    sim: { analog: { out: 'A', prop: 'ppm', label: 'TDS (ppm)', min: 0, max: 1000, step: 5, def: 250, unit: 'ppm', frac: (v) => (v * 0.0023) / 5 } } }),
  sensor({ type: 'ph-sensor', name: 'pH sensor module PH-4502C', pins: 'TO DO PO GND GND2=GND VCC', w: 43, d: 32, color: 'blue', title: 'PH-4502C', groups: [['GND', 'GND2']], description: 'pH probe interface (BNC): PO ≈ 2.5 V at pH 7, falling ~0.18 V per pH unit.', deco: [['cyl', 34, 20, 5, 9, 'steel'], ['pot', 14, 18], ['pot', 22, 18], ['soic', 14, 9, 8, 'LM358']],
    sim: { analog: { out: 'PO', prop: 'ph', label: 'pH', min: 0, max: 14, step: 0.1, def: 7, unit: 'pH', frac: (v) => (2.5 + (7 - v) * 0.18) / 5 } } }),
  sensor({ type: 'float-switch', name: 'Liquid level float switch', pins: '1=Wire_1 2=Wire_2', w: 14, d: 12, color: 'black', title: 'FLOAT', pwrLed: false,
    description: 'Magnetic reed float switch: closes when the float rises with the liquid. Wire it like a button with a pull-up.', deco: [['cyl', 7, 6, 4.5, 22, 'white']],
    defaults: { up: 0 }, interact: 'toggle', toggleProp: 'up', inspector: [{ key: 'up', label: 'Float', type: 'select', options: [{ value: 0, label: 'Down (open)' }, { value: 1, label: 'Up (closed)' }] }],
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ctx.props.up ? 0.2 : 1e9 }, 'SW'); }, info: (ctx) => (ctx.props.up ? 'Float up — closed' : 'Float down — open') }),
  sensor({ type: 'anemometer', name: 'Anemometer (wind speed, analog 0.4–2 V)', pins: 'VCC=Brown GND=Black OUT=Blue', w: 16, d: 14, color: 'black', title: 'WIND', pwrLed: false,
    description: 'Cup anemometer with a 0.4–2.0 V analog output for 0–32.4 m/s.', deco: [['cyl', 8, 7, 5, 20, 'white']],
    sim: { analog: { out: 'OUT', prop: 'ms', label: 'Wind speed (m/s)', min: 0, max: 32.4, step: 0.1, def: 5, unit: 'm/s', frac: (v) => (0.4 + v * (1.6 / 32.4)) / 5 } }, vcc: 'VCC' }),
];

// ------------------------------------------------------------ biometric
const BIO = [
  sensor({ type: 'max30102', name: 'Pulse oximeter MAX30102', pins: 'VIN=VIN SCL SDA INT IRD RD GND', vcc: 'VIN', w: 14, d: 14, color: 'purple', title: 'MAX30102', description: 'Heart-rate and SpO₂ sensor (red + IR LEDs and photodetector) on I2C (0x57).', deco: [['box', 7, 8, 5.6, 3.3, 1.5, 'black']] }),
  sensor({ type: 'ad8232', name: 'ECG heart monitor AD8232', pins: 'GND 3V3 OUTPUT LOM=LO− LOP=LO+ SDN', vcc: '3V3', w: 36, d: 28, color: 'red', title: 'AD8232', description: 'Single-lead ECG front end: OUTPUT is the analog heart signal; LO± flag a loose electrode. Not a medical device.', deco: [['qfn', 14, 14, 4, 'AD8232'], ['audio', 28, 16]] }),
  sensor({ type: 'gsr-sensor', name: 'Galvanic skin response sensor', pins: 'SIG NC VCC GND', w: 24, d: 20, color: 'blue', title: 'GSR', description: 'Measures skin conductance through two finger electrodes (stress / emotion projects): SIG is analog.', deco: [['soic', 12, 10, 8, 'LM324']],
    sim: { analog: { out: 'SIG', prop: 'us', label: 'Skin conductance (µS)', min: 0, max: 20, step: 0.1, def: 5, unit: 'µS' } } }),
  sensor({ type: 'fingerprint-r307', name: 'Fingerprint sensor R307 / AS608', pins: '5V GND TX RX TOUCH 3V3', vcc: '5V', w: 30, d: 21, color: 'black', title: 'R307', description: 'Optical fingerprint module with on-board matching (UART, Adafruit Fingerprint library).', deco: [['box', 15, 12, 20, 16, 8, 0x1e1f22], ['screen', 15, 12, 14, 12]], aliases: ['as608'] }),
];

// ------------------------------------------------------------ identification / positioning
const ID = [
  sensor({ type: 'pn532', name: 'NFC / RFID reader PN532', pins: 'GND VCC SDA SCL', w: 43, d: 41, color: 'red', title: 'PN532 NFC', description: '13.56 MHz NFC reader / writer (ISO14443, Mifare, NTAG) with I2C / SPI / UART.', deco: [['qfn', 20, 25, 6, 'PN532']], aliases: ['nfc'] }),
  sensor({ type: 'rdm6300', name: 'RFID reader RDM6300 (125 kHz)', pins: 'TX RX NC GND 5V', vcc: '5V', w: 38, d: 19, color: 'green', title: 'RDM6300', description: '125 kHz EM4100 tag reader: sends the tag ID over UART at 9600 baud.', deco: [['soic', 18, 10, 16, 'MCU']] }),
  sensor({ type: 'gps-neo6m', name: 'GPS module NEO-6M (GY-GPS6MV2)', pins: 'VCC RX TX GND', w: 25, d: 35, color: 'blue', title: 'GY-GPS6MV2', description: 'u-blox NEO-6M GPS: NMEA sentences at 9600 baud (TinyGPS++). Ceramic patch antenna on a u.FL lead.', deco: [['shield', 12.5, 20, 12, 16, 'NEO-6M'], ['cyl', 12.5, 8, 2, 2, 'gold']], aliases: ['ublox', 'gps'] }),
  sensor({ type: 'gps-neo-m8n', name: 'GPS module NEO-M8N', pins: 'VCC RX TX GND PPS', w: 26, d: 36, color: 'blue', title: 'NEO-M8N', description: 'Concurrent GPS / GLONASS / Galileo receiver (UART) with a compass on some boards.', deco: [['shield', 13, 22, 12, 16, 'NEO-M8N'], ['box', 13, 8, 18, 10, 4, 0xd6c27a]] }),
  sensor({ type: 'ov7670', name: 'Camera module OV7670', pins: '3V3 GND SCL SDA VS HS PLK XLK D7 D6 D5 D4 D3 D2 D1 D0 RET PWDN', vcc: '3V3', w: 50, d: 34, color: 'blue', title: 'OV7670', description: 'VGA camera with a parallel 8-bit output (needs a fast MCU or FIFO).', deco: [['box', 25, 20, 14, 14, 6, 'black'], ['cyl', 25, 20, 6, 8, 'black']] }),
];

// ------------------------------------------------------------ switches used as sensors
const SW = [
  sensor({ type: 'reed-module', name: 'Reed switch module KY-025 style', pins: 'DO VCC GND', w: 30, d: 14, color: 'blue', title: 'REED', description: 'Glass reed switch with a comparator: DO goes LOW when a magnet is close.', deco: [['box', 10, 8, 14, 2.4, 2.4, 'clear'], ['pot', 23, 9], ['led', 23, 3, 'DO', 0x30ff60]],
    sim: { digital: { out: 'DO', prop: 'magnet', label: 'Magnet', activeLow: true, labels: ['Far (DO HIGH)', 'Near (DO LOW)'] } } }),
  sensor({ type: 'tilt-module', name: 'Tilt switch module SW-520D', pins: 'DO GND VCC', w: 30, d: 14, color: 'blue', title: 'TILT', description: 'Ball tilt switch with a comparator: DO changes when the module tips over.', deco: [['cyl', 10, 8, 3, 8, 'steel'], ['pot', 23, 9]],
    sim: { digital: { out: 'DO', prop: 'tilted', label: 'Orientation', labels: ['Upright (DO LOW)', 'Tilted (DO HIGH)'] } } }),
  sensor({ type: 'touch-ttp224', name: '4-key capacitive touch TTP224', pins: 'VCC GND OUT1 OUT2 OUT3 OUT4', w: 50, d: 20, color: 'red', title: 'TTP224', description: 'Four capacitive touch pads, each with a HIGH-when-touched output.',
    deco: [['soic', 25, 12, 16, 'TTP224']], defaults: { key: 0 }, inspector: [{ key: 'key', label: 'Touched pad', type: 'select', options: [0, 1, 2, 3, 4].map((v) => ({ value: v, label: v ? `Pad ${v}` : 'None' })) }],
    sim(ctx) { if (!ctx.powered('VCC', 'GND', 2.2)) return; for (let i = 1; i <= 4; i++) ctx.add({ type: 'V', a: ctx.n(`OUT${i}`), b: ctx.n('GND'), v: ctx.props.key === i ? ctx.vd('VCC', 'GND') : 0, r: 1000 }, `OUT${i}`); },
    info: (ctx) => (ctx.props.key ? `Pad ${ctx.props.key} touched` : 'No touch') }),
  sensor({ type: 'limit-switch-module', name: 'Endstop / limit switch module', pins: 'S=Signal GND VCC', w: 40, d: 16, color: 'red', title: 'ENDSTOP', description: '3D-printer endstop: microswitch with a pull-up and LED; S goes HIGH (or LOW) when the lever is pressed.',
    deco: [['box', 25, 9, 20, 6.4, 10, 'black'], ['box', 25, 9, 22, 2, 0.5, 'steel']], interact: 'press',
    sim(ctx) { if (!ctx.powered('VCC', 'GND', 2.5)) return; ctx.add({ type: 'V', a: ctx.n('S'), b: ctx.n('GND'), v: ctx.input.pressed ? ctx.vd('VCC', 'GND') : 0, r: 10000 }, 'S'); },
    info: (ctx) => (ctx.input.pressed ? 'Pressed (S HIGH)' : 'Released (S LOW)') }),
];

export const SENSORS2 = [...ENV, ...GAS, ...LIGHT, ...DIST, ...IMU, ...FORCE, ...ELEC, ...LIQ, ...BIO, ...ID, ...SW];
void lin;
