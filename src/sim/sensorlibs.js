// Arduino libraries for the bus / serial / pulse sensors. Each finds its part on the bench (powered, and for
// I2C wired to the board's SDA / SCL) and answers with the part's live readings.
import { nodeKey } from '../circuit/netlist.ts';
import { partDef } from '../parts/registry.ts';
import { ecg } from '../parts/catalog/sensorsim.js';

const SUPPLY = ['VCC', 'VIN', '3V3', '5V', 'VDD'];
const GROUNDS = ['GND'];
const num = (x) => Number(x?.v ?? x ?? 0);
const rad = (d) => (d * Math.PI) / 180;
const floats = (o) => Object.defineProperty(o, '__floats', { value: true });

export function makeSensorLibs(sim, wiredTo) {
  const mcu = sim.mcu;
  const net = (p, pin) => sim.world.netlist.netOf.get(nodeKey(p.id, pin));
  const pinsOf = (p) => partDef(p.type).pins(p.props).map((q) => q.id);
  const powered = (p) => {
    const ids = pinsOf(p);
    const vcc = SUPPLY.find((x) => ids.includes(x)), gnd = GROUNDS.find((x) => ids.includes(x));
    return !!vcc && !!gnd && sim.netVoltage(net(p, vcc)) - sim.netVoltage(net(p, gnd)) > 2.4;
  };
  const parts = () => Object.values(sim.store.state.parts);
  /** An I2C part of one of these types, powered and wired to the board's I2C pins. */
  const i2c = (types) => parts().find((p) => types.includes(p.type) && powered(p) && mcu?.i2c && wiredTo(sim, p.id, 'SDA', mcu.i2c.sda) && wiredTo(sim, p.id, 'SCL', mcu.i2c.scl)) || null;
  /** Any powered part of these types (SPI / serial parts: wiring is not checked pin by pin). */
  const anyPart = (types) => parts().find((p) => types.includes(p.type) && powered(p)) || null;
  const val = (types, key, fb = NaN, finder = i2c) => { const p = finder(types); return p ? Number(p.props[key]) : fb; };
  const altitude = (hpa, sea = 1013.25) => 44330 * (1 - Math.pow(hpa / sea, 0.1903));
  const set = (a, x) => { if (a?.ref) a.ref.v = x; };

  // ------------------------------------------------ temperature / humidity / pressure
  const envSensor = (types, { addrOk = true } = {}) => class {
    begin() { return i2c(types) || !addrOk ? 1 : 0; }
    setSampling() {} takeForcedMeasurement() { return 1; } setHeater() {} heater() {} reset() {} init() { return this.begin(); }
    readTemperature() { return val(types, 'celsius'); } readHumidity() { return val(types, 'humidity'); }
    readPressure() { return val(types, 'hpa') * 100; } readAltitude(sea) { return altitude(val(types, 'hpa'), num(sea) || 1013.25); }
    readSealevelPressure(alt) { return val(types, 'hpa') * 100 / Math.pow(1 - num(alt) / 44330, 5.255); }
    getTemperature() { return this.readTemperature(); } getHumidity() { return this.readHumidity(); } getPressure() { return val(types, 'hpa'); }
    readTempC() { return this.readTemperature(); } readTempF() { return this.readTemperature() * 1.8 + 32; }
    readTemperatureC() { return this.readTemperature(); } readTemperatureF() { return this.readTempF(); }
    read() { return 0; } isConnected() { return i2c(types) ? 1 : 0; }
  };
  const BME280 = envSensor(['bme280']);
  class BME680 extends envSensor(['bme680']) {
    setTemperatureOversampling() {} setHumidityOversampling() {} setPressureOversampling() {} setIIRFilterSize() {} setGasHeater() {}
    performReading() {
      const p = i2c(['bme680']);
      if (!p) return 0;
      floats(this);
      Object.assign(this, { temperature: p.props.celsius, humidity: p.props.humidity, pressure: p.props.hpa * 100, gas_resistance: p.props.gas * 1000 });
      return 1;
    }
  }
  class AHTX0 extends envSensor(['aht20']) {
    getEvent(h, t) {
      const p = i2c(['aht20']);
      if (h?.v && typeof h.v === 'object') h.v.relative_humidity = p ? p.props.humidity : 0;
      if (t?.v && typeof t.v === 'object') t.v.temperature = p ? p.props.celsius : 0;
      return p ? 1 : 0;
    }
  }
  class MLX90614 {
    begin() { return i2c(['mlx90614']) ? 1 : 0; }
    readObjectTempC() { return val(['mlx90614'], 'object'); } readAmbientTempC() { return val(['mlx90614'], 'celsius'); }
    readObjectTempF() { return this.readObjectTempC() * 1.8 + 32; } readAmbientTempF() { return this.readAmbientTempC() * 1.8 + 32; }
  }
  class MAX31855 {
    begin() { return anyPart(['max31855']) ? 1 : 0; }
    readCelsius() { return val(['max31855'], 'celsius', NaN, anyPart); } readInternal() { return val(['max31855'], 'internal', NaN, anyPart); }
    readFahrenheit() { return this.readCelsius() * 1.8 + 32; } readError() { return anyPart(['max31855']) ? 0 : 1; }
  }
  // ------------------------------------------------ gas / air quality
  class CCS811 {
    begin() { return i2c(['ccs811']) ? 1 : 0; } available() { return 1; } readData() { return i2c(['ccs811']) ? 0 : 1; } setDriveMode() {} setEnvironmentalData() {} checkError() { return 0; }
    geteCO2() { return val(['ccs811'], 'eco2', 0); } getTVOC() { return val(['ccs811'], 'tvoc', 0); } calculateTemperature() { return 25; }
  }
  class SGP30 {
    begin() { return i2c(['sgp30']) ? 1 : 0; } setIAQBaseline() {} setHumidity() {}
    IAQmeasure() { const p = i2c(['sgp30']); if (!p) return 0; this.eCO2 = p.props.eco2; this.TVOC = p.props.tvoc; return 1; }
    IAQmeasureRaw() { this.rawH2 = 13000; this.rawEthanol = 18000; return 1; }
    getIAQBaseline(a, b) { set(a, 0x8a7f); set(b, 0x8b9c); return 1; }
  }
  class MHZ19 {
    begin() {} autoCalibration() {} setRange() {}
    getCO2() { return val(['mh-z19'], 'co2', 0, anyPart); } getTemperature() { return val(['mh-z19'], 'celsius', 0, anyPart); }
  }
  // ------------------------------------------------ light / colour / proximity
  class TSL2561 {
    begin() { return i2c(['tsl2561']) ? 1 : 0; } enableAutoRange() {} setIntegrationTime() {} setGain() {}
    getEvent(e) { if (e?.v && typeof e.v === 'object') e.v.light = val(['tsl2561'], 'lux', 0); return 1; }
    getLuminosity(b, ir) { const lux = val(['tsl2561'], 'lux', 0); set(b, Math.round(lux * 2)); set(ir, Math.round(lux * 0.3)); }
    calculateLux() { return Math.round(val(['tsl2561'], 'lux', 0)); }
  }
  class TSL2591 {
    begin() { return i2c(['tsl2591']) ? 1 : 0; } setGain() {} setTiming() {} enable() {}
    getLuminosity() { return Math.round(val(['tsl2591'], 'lux', 0) * 2); }
    getFullLuminosity() { const lux = val(['tsl2591'], 'lux', 0); return ((Math.round(lux * 0.3) & 0xffff) << 16 | (Math.round(lux * 2) & 0xffff)) >>> 0; }
    calculateLux() { return val(['tsl2591'], 'lux', 0); }
  }
  class VEML7700 {
    begin() { return i2c(['veml7700']) ? 1 : 0; } setGain() {} setIntegrationTime() {} interruptEnable() {}
    readLux() { return val(['veml7700'], 'lux', 0); } readALS() { return Math.round(val(['veml7700'], 'lux', 0) / 0.0576); } readWhite() { return this.readALS(); }
  }
  class MAX44009 {
    begin() { return i2c(['max44009']) ? 0 : 1; } get_lux() { return val(['max44009'], 'lux', 0); } getLux() { return this.get_lux(); }
  }
  class APDS9960 {
    begin() { return i2c(['apds9960']) ? 1 : 0; } enableProximity() {} enableGesture() {} enableColor() {} setProxGain() {}
    readProximity() { return val(['apds9960'], 'proximity', 0); }
    gestureValid() { return i2c(['apds9960'])?.props.gesture ? 1 : 0; } isGestureAvailable() { return this.gestureValid(); }
    readGesture() { const p = i2c(['apds9960']); if (!p || !p.props.gesture) return 0; const g = p.props.gesture; p.props.gesture = 0; return g; }
    colorDataReady() { return 1; }
    getColorData(r, g, b, c) { const p = i2c(['apds9960']); if (!p) return; set(r, p.props.r); set(g, p.props.g); set(b, p.props.b); set(c, p.props.r + p.props.g + p.props.b); }
  }
  class TCS34725 {
    begin() { return i2c(['tcs34725']) ? 1 : 0; } setIntegrationTime() {} setGain() {} setInterrupt() {}
    getRGB(r, g, b) { const p = i2c(['tcs34725']); if (!p) return; set(r, p.props.r); set(g, p.props.g); set(b, p.props.b); }
    getRawData(r, g, b, c) { const p = i2c(['tcs34725']); if (!p) return; const k = p.props.lux / 4; set(r, Math.round(p.props.r * k / 64)); set(g, Math.round(p.props.g * k / 64)); set(b, Math.round(p.props.b * k / 64)); set(c, Math.round(k * 3)); }
    calculateColorTemperature() { return 5000; } calculateColorTemperature_dn40() { return 5000; } calculateLux() { return val(['tcs34725'], 'lux', 0); }
  }
  // ------------------------------------------------ distance
  class VL53L0X {
    constructor(type = ['vl53l0x', 'vl53l1x']) { this.types = type; }
    init() { return i2c(this.types) ? 1 : 0; } begin() { return this.init(); } setTimeout() {} startContinuous() {} stopContinuous() {} setDistanceMode() { return 1; } setMeasurementTimingBudget() { return 1; } setAddress() {}
    readRangeSingleMillimeters() { const p = i2c(this.types); return p ? p.props.mm : 65535; }
    readRangeContinuousMillimeters() { return this.readRangeSingleMillimeters(); } read() { return this.readRangeSingleMillimeters(); }
    timeoutOccurred() { return i2c(this.types) ? 0 : 1; } dataReady() { return 1; }
  }
  // ------------------------------------------------ motion
  const tilt = (p) => {
    const G = 9.80665, r = rad(p?.props.roll || 0), pi = rad(p?.props.pitch || 0);
    return { x: -G * Math.sin(pi), y: G * Math.sin(r) * Math.cos(pi), z: G * Math.cos(r) * Math.cos(pi) };
  };
  const field = (p) => { const h = rad(p?.props.heading || 0); return { x: 30 * Math.cos(h), y: -30 * Math.sin(h), z: -20 }; };
  class ADXL345 {
    begin() { return i2c(['adxl345']) ? 1 : 0; } setRange() {} setDataRate() {}
    getEvent(e) { const p = i2c(['adxl345']); if (e?.v?.acceleration) Object.assign(e.v.acceleration, tilt(p)); return p ? 1 : 0; }
  }
  class HMC5883 {
    begin() { return i2c(['hmc5883l']) ? 1 : 0; } setMagGain() {}
    getEvent(e) { const p = i2c(['hmc5883l']); if (e?.v) { e.v.magnetic ||= floats({ x: 0, y: 0, z: 0 }); Object.assign(e.v.magnetic, field(p)); } return p ? 1 : 0; }
  }
  class BNO055 {
    begin() { return i2c(['bno055']) ? 1 : 0; } setExtCrystalUse() {} getCalibration(a, b, c, d) { set(a, 3); set(b, 3); set(c, 3); set(d, 3); }
    getEvent(e) { const p = i2c(['bno055']); if (e?.v) { e.v.orientation ||= floats({ x: 0, y: 0, z: 0 }); Object.assign(e.v.orientation, { x: p?.props.heading || 0, y: p?.props.roll || 0, z: p?.props.pitch || 0 }); } return p ? 1 : 0; }
    getTemp() { return 25; }
  }
  class MPU9250 {
    setup() { return i2c(['mpu9250']) ? 1 : 0; } begin() { return this.setup(); } update() { return i2c(['mpu9250']) ? 1 : 0; } calibrateAccelGyro() {} calibrateMag() {} setMagneticDeclination() {}
    p() { return i2c(['mpu9250']); }
    getRoll() { return this.p()?.props.roll ?? 0; } getPitch() { return this.p()?.props.pitch ?? 0; } getYaw() { return this.p()?.props.heading ?? 0; }
    getAccX() { return tilt(this.p()).x / 9.80665; } getAccY() { return tilt(this.p()).y / 9.80665; } getAccZ() { return tilt(this.p()).z / 9.80665; }
    getGyroX() { return 0; } getGyroY() { return 0; } getGyroZ() { return 0; } getMagX() { return field(this.p()).x; } getMagY() { return field(this.p()).y; } getMagZ() { return field(this.p()).z; }
    getTemperature() { return this.p()?.props.celsius ?? 25; }
  }
  class LSM6DS3 {
    begin() { return i2c(['lsm6ds3']) ? 0 : 1; } p() { return i2c(['lsm6ds3']); }
    readFloatAccelX() { return tilt(this.p()).x / 9.80665; } readFloatAccelY() { return tilt(this.p()).y / 9.80665; } readFloatAccelZ() { return tilt(this.p()).z / 9.80665; }
    readFloatGyroX() { return 0; } readFloatGyroY() { return 0; } readFloatGyroZ() { return this.p()?.props.gz ?? 0; } readTempC() { return 25; }
  }
  // ------------------------------------------------ power monitors (read the real circuit)
  const shunt = (type, a, b) => {
    const p = i2c([type]);
    if (!p) return null;
    const vin = sim.netVoltage(net(p, a)), vout = sim.netVoltage(net(p, b)), gnd = sim.netVoltage(net(p, 'GND'));
    return { bus: vout - gnd, shuntV: vin - vout, amps: (vin - vout) / 0.1 };
  };
  class INA219 {
    begin() { return i2c(['ina219']) ? 1 : 0; } setCalibration_32V_2A() {} setCalibration_32V_1A() {} setCalibration_16V_400mA() {}
    getBusVoltage_V() { return shunt('ina219', 'VINP', 'VINM')?.bus ?? 0; } getShuntVoltage_mV() { return (shunt('ina219', 'VINP', 'VINM')?.shuntV ?? 0) * 1000; }
    getCurrent_mA() { return (shunt('ina219', 'VINP', 'VINM')?.amps ?? 0) * 1000; } getPower_mW() { const s = shunt('ina219', 'VINP', 'VINM'); return s ? s.bus * s.amps * 1000 : 0; }
  }
  class INA226 {
    begin() { return i2c(['ina226']) ? 1 : 0; } setMaxCurrentShunt() { return 0; } calibrate() {} configure() {}
    getBusVoltage() { return shunt('ina226', 'INP', 'INM')?.bus ?? 0; } getShuntVoltage_mV() { return (shunt('ina226', 'INP', 'INM')?.shuntV ?? 0) * 1000; }
    getCurrent_mA() { return (shunt('ina226', 'INP', 'INM')?.amps ?? 0) * 1000; } getPower_mW() { const s = shunt('ina226', 'INP', 'INM'); return s ? s.bus * s.amps * 1000 : 0; }
    readBusVoltage() { return this.getBusVoltage(); } readShuntCurrent() { return this.getCurrent_mA() / 1000; } readBusPower() { return this.getPower_mW() / 1000; }
  }
  // ------------------------------------------------ pulse oximeter (MAX30102 with the SparkFun MAX3010x library)
  const ppg = () => {
    const p = i2c(['max30102']);
    if (!p || !p.props.finger) return { ir: 1200, red: 1000, p };
    const ph = ((sim.t / 1000) * p.props.bpm / 60) % 1;
    const pulse = Math.exp(-((ph - 0.15) ** 2) / 0.004) * 0.9 + Math.exp(-((ph - 0.35) ** 2) / 0.01) * 0.3;
    return { ir: Math.round(100000 + 2500 * pulse), red: Math.round(80000 + 2500 * pulse * (2 - p.props.spo2 / 100) * 4), p };
  };
  class MAX30105 {
    begin() { return i2c(['max30102']) ? 1 : 0; } setup() {} setPulseAmplitudeRed() {} setPulseAmplitudeGreen() {} shutDown() {} wakeUp() {}
    getIR() { return ppg().ir; } getRed() { return ppg().red; } getGreen() { return 0; } check() { return 1; } available() { return 1; } nextSample() {}
    getFIFOIR() { return ppg().ir; } getFIFORed() { return ppg().red; } readTemperature() { return 31.5; }
  }
  let beatPhase = 0;
  const checkForBeat = () => {
    const p = i2c(['max30102']);
    if (!p || !p.props.finger || !p.props.bpm) return 0;
    const ph = Math.floor((sim.t / 1000) * p.props.bpm / 60);
    if (ph !== beatPhase) { beatPhase = ph; return 1; }
    return 0;
  };
  // ------------------------------------------------ RFID / NFC / fingerprint
  const uidBytes = (s) => (s ? s.split(/\s+/).map((h) => parseInt(h, 16)) : []);
  class MFRC522 {
    constructor() { this.uid = floats({ size: 0, uidByte: new Array(10).fill(0), sak: 0x08 }); this.shown = ''; }
    PCD_Init() {} PCD_DumpVersionToSerial() {} PCD_SetAntennaGain() {} PCD_PerformSelfTest() { return 1; } PCD_ReadRegister() { return 0x92; }
    part() { return anyPart(['rfid-rc522']); }
    PICC_IsNewCardPresent() {
      const card = this.part()?.props.card || '';
      if (!card) { this.shown = ''; return 0; }
      if (card === this.shown) return 0;
      this.shown = card;
      return 1;
    }
    PICC_ReadCardSerial() {
      const b = uidBytes(this.part()?.props.card || '');
      if (!b.length) return 0;
      this.uid.size = b.length;
      b.forEach((x, i) => { this.uid.uidByte[i] = x; });
      return 1;
    }
    PICC_HaltA() { return 0; } PCD_StopCrypto1() {} PICC_GetType() { return 4; } PICC_GetTypeName() { return 'MIFARE 1KB'; }
    PICC_DumpToSerial() {}
  }
  class PN532 {
    begin() {} getFirmwareVersion() { return anyPart(['pn532']) ? 0x32010607 : 0; } SAMConfig() { return 1; } setPassiveActivationRetries() {}
    readPassiveTargetID(type, uid, len) {
      const b = uidBytes(anyPart(['pn532'])?.props.card || '');
      if (!b.length) return 0;
      if (uid?.v?.value) b.forEach((x, i) => { uid.v.value[i] = x; });
      set(len, b.length);
      return 1;
    }
  }
  class Rdm6300 {
    begin() {} update() { return 1; } is_tag_near() { return anyPart(['rdm6300'])?.props.card ? 1 : 0; }
    get_new_tag_id() { const p = anyPart(['rdm6300']); const id = p?.props.card ? Number(p.props.card) : 0; if (id && id !== this.last) { this.last = id; return id; } if (!id) this.last = 0; return 0; }
    get_tag_id() { const p = anyPart(['rdm6300']); return p?.props.card ? Number(p.props.card) : 0; }
  }
  class Fingerprint {
    constructor() { this.fingerID = 0; this.confidence = 0; this.templateCount = 2; }
    begin() {} verifyPassword() { return anyPart(['fingerprint-r307']) ? 1 : 0; } getParameters() { return 0; } getTemplateCount() { this.templateCount = 2; return 0; }
    finger() { return anyPart(['fingerprint-r307'])?.props.finger || 0; }
    getImage() { return this.finger() ? 0 : 2; } image2Tz() { return this.finger() ? 0 : 1; }
    fingerSearch() { const f = this.finger(); if (f > 0) { this.fingerID = f; this.confidence = 180; return 0; } return 9; }
    fingerFastSearch() { return this.fingerSearch(); } createModel() { return 0; } storeModel() { return 0; } deleteModel() { return 0; } emptyDatabase() { return 0; }
    LEDcontrol() { return 0; }
  }
  // ------------------------------------------------ GPS (TinyGPS++) fed by NMEA from the module on a serial port
  const nmeaSum = (s) => [...s].reduce((a, c) => a ^ c.charCodeAt(0), 0).toString(16).toUpperCase().padStart(2, '0');
  const dm = (deg, isLat) => { const a = Math.abs(deg), d = Math.floor(a), m = (a - d) * 60; return `${String(d).padStart(isLat ? 2 : 3, '0')}${m.toFixed(5).padStart(8, '0')},${deg >= 0 ? (isLat ? 'N' : 'E') : (isLat ? 'S' : 'W')}`; };
  /** NMEA sentences for a GPS part's current reading. */
  const nmea = (p) => {
    const d = new Date(Date.UTC(2026, 9, 26, 0, 0, 0) + sim.t);
    const hms = `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}${String(d.getUTCSeconds()).padStart(2, '0')}.00`;
    const dmy = `${String(d.getUTCDate()).padStart(2, '0')}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCFullYear() % 100).padStart(2, '0')}`;
    const { lat, lng, alt, kmph, sats } = p.props;
    const fix = sats >= 3;
    const rmc = `GPRMC,${hms},${fix ? 'A' : 'V'},${dm(lat, true)},${dm(lng, false)},${(kmph / 1.852).toFixed(2)},0.00,${dmy},,,A`;
    const gga = `GPGGA,${hms},${dm(lat, true)},${dm(lng, false)},${fix ? 1 : 0},${String(sats).padStart(2, '0')},0.9,${alt.toFixed(1)},M,-34.0,M,,`;
    return [`$${rmc}*${nmeaSum(rmc)}\r\n`, `$${gga}*${nmeaSum(gga)}\r\n`].join('');
  };
  /** Feed a serial port's receive buffer from GPS modules whose TX is wired to its RX pin (once per second). */
  const gpsFeed = (port, rxPin) => {
    if (rxPin == null) return;
    let prof;
    try { prof = sim.profile(rxPin); } catch { return; }
    const rxNet = sim.topo().gpioNet.get(prof.gpio);
    for (const p of parts()) {
      if (!/^gps-/.test(p.type) || !powered(p) || net(p, 'TX') !== rxNet) continue;
      const sec = Math.floor(sim.t / 1000);
      if (port.gpsSec === sec) return;
      port.gpsSec = sec;
      for (const ch of nmea(p)) port.rxBuf.push(ch.charCodeAt(0));
      if (port.rxBuf.length > 2000) port.rxBuf.splice(0, port.rxBuf.length - 2000);
    }
  };
  const lazyNum = (fn) => ({ value: fn, isValid: () => 1, isUpdated: () => 1, age: () => 100 });
  class TinyGPSPlus {
    constructor() {
      this.buf = ''; this.fix = { lat: 0, lng: 0, alt: 0, kmph: 0, sats: 0, valid: false, time: [0, 0, 0], date: [1, 1, 2000] }; this.passed = 0; this.updated = false;
      const f = this.fix;
      this.location = { lat: () => f.lat, lng: () => f.lng, isValid: () => (f.valid ? 1 : 0), isUpdated: () => { const u = this.updated; this.updated = false; return u ? 1 : 0; }, age: () => 100, rawLat: () => f.lat };
      this.altitude = { meters: () => f.alt, feet: () => f.alt * 3.2808, kilometers: () => f.alt / 1000, isValid: () => (f.valid ? 1 : 0), isUpdated: () => 1, value: () => Math.round(f.alt * 100) };
      this.speed = { kmph: () => f.kmph, mph: () => f.kmph / 1.609, mps: () => f.kmph / 3.6, knots: () => f.kmph / 1.852, isValid: () => (f.valid ? 1 : 0), isUpdated: () => 1 };
      this.course = { deg: () => 0, isValid: () => (f.valid ? 1 : 0) };
      this.satellites = lazyNum(() => f.sats);
      this.hdop = { hdop: () => 0.9, value: () => 90, isValid: () => 1 };
      this.date = { day: () => f.date[0], month: () => f.date[1], year: () => f.date[2], isValid: () => (f.valid ? 1 : 0), isUpdated: () => 1, value: () => f.date[0] * 10000 + f.date[1] * 100 + (f.date[2] % 100) };
      this.time = { hour: () => f.time[0], minute: () => f.time[1], second: () => f.time[2], centisecond: () => 0, isValid: () => (f.valid ? 1 : 0), isUpdated: () => 1, value: () => f.time[0] * 1000000 + f.time[1] * 10000 + f.time[2] * 100 };
    }
    encode(c) {
      const ch = String.fromCharCode(num(c));
      if (ch === '$') this.buf = '';
      this.buf += ch;
      if (ch !== '\n') return 0;
      const line = this.buf.trim();
      this.buf = '';
      const m = /^\$(GP|GN)(RMC|GGA),(.*)\*[0-9A-F]{2}$/.exec(line);
      if (!m) return 0;
      this.passed++;
      const f = this.fix, a = m[3].split(',');
      const deg = (v, h, n) => { const d = Number(v.slice(0, n)), mi = Number(v.slice(n)); const x = d + mi / 60; return h === 'S' || h === 'W' ? -x : x; };
      if (m[2] === 'RMC') {
        f.valid = a[1] === 'A';
        f.time = [Number(a[0].slice(0, 2)), Number(a[0].slice(2, 4)), Number(a[0].slice(4, 6))];
        if (a[2]) { f.lat = deg(a[2], a[3], 2); f.lng = deg(a[4], a[5], 3); }
        f.kmph = Number(a[6]) * 1.852;
        f.date = [Number(a[8].slice(0, 2)), Number(a[8].slice(2, 4)), 2000 + Number(a[8].slice(4, 6))];
      } else {
        f.sats = Number(a[6]); f.alt = Number(a[8]);
      }
      this.updated = true;
      return 1;
    }
    charsProcessed() { return this.passed * 70; } sentencesWithFix() { return this.passed; } failedChecksum() { return 0; } passedChecksum() { return this.passed; }
  }

  return {
    gpsFeed,
    classes: {
      Adafruit_BME280: () => new BME280(), Adafruit_BME680: () => new BME680(), Adafruit_SHT31: () => new (envSensor(['sht31']))(), Adafruit_SHT3x: () => new (envSensor(['sht31']))(),
      Adafruit_HTU21DF: () => new (envSensor(['htu21d']))(), Adafruit_AHTX0: () => new AHTX0(), AHT20: () => new AHTX0(), Adafruit_BMP085: () => new (envSensor(['bmp180']))(),
      MS5611: () => new (envSensor(['ms5611']))(), Generic_LM75: () => new (envSensor(['lm75']))(), LM75: () => new (envSensor(['lm75']))(), TMP102: () => new (envSensor(['tmp102']))(),
      Adafruit_MLX90614: () => new MLX90614(), Adafruit_MAX31855: () => new MAX31855(), Adafruit_CCS811: () => new CCS811(), Adafruit_SGP30: () => new SGP30(), MHZ19: () => new MHZ19(),
      Adafruit_TSL2561_Unified: () => new TSL2561(), Adafruit_TSL2591: () => new TSL2591(), Adafruit_VEML7700: () => new VEML7700(), MAX44009: () => new MAX44009(), Max44009: () => new MAX44009(),
      Adafruit_APDS9960: () => new APDS9960(), Adafruit_TCS34725: () => new TCS34725(),
      VL53L0X: () => new VL53L0X(['vl53l0x']), VL53L1X: () => new VL53L0X(['vl53l1x']),
      Adafruit_ADXL345_Unified: () => new ADXL345(), Adafruit_HMC5883_Unified: () => new HMC5883(), Adafruit_BNO055: () => new BNO055(), MPU9250: () => new MPU9250(), LSM6DS3: () => new LSM6DS3(),
      Adafruit_INA219: () => new INA219(), INA226: () => new INA226(), MAX30105: () => new MAX30105(),
      MFRC522: () => new MFRC522(), Adafruit_PN532: () => new PN532(), Rdm6300: () => new Rdm6300(), Adafruit_Fingerprint: () => new Fingerprint(), TinyGPSPlus: () => new TinyGPSPlus(),
    },
    extraFns: { checkForBeat },
    constants: {
      APDS9960_UP: 1, APDS9960_DOWN: 2, APDS9960_LEFT: 3, APDS9960_RIGHT: 4,
      FINGERPRINT_OK: 0, FINGERPRINT_NOFINGER: 2, FINGERPRINT_NOTFOUND: 9, FINGERPRINT_IMAGEFAIL: 3, FINGERPRINT_PACKETRECIEVEERR: 1,
      TSL2591_VISIBLE: 2, TSL2591_INFRARED: 1, TSL2591_FULLSPECTRUM: 0, TSL2591_GAIN_MED: 0x10, TSL2591_INTEGRATIONTIME_300MS: 2,
      TSL2561_INTEGRATIONTIME_13MS: 0, TSL2561_INTEGRATIONTIME_101MS: 1, TSL2561_INTEGRATIONTIME_402MS: 2, TSL2561_ADDR_FLOAT: 0x39,
      TCS34725_INTEGRATIONTIME_50MS: 0xeb, TCS34725_INTEGRATIONTIME_614MS: 0, TCS34725_GAIN_4X: 1, TCS34725_GAIN_1X: 0,
      ADXL345_RANGE_16_G: 3, ADXL345_RANGE_8_G: 2, ADXL345_RANGE_4_G: 1, ADXL345_RANGE_2_G: 0,
      I2C_SPEED_FAST: 400000, I2C_SPEED_STANDARD: 100000, PN532_MIFARE_ISO14443A: 0, BME680_OS_8X: 4, BME680_OS_4X: 3, BME680_OS_2X: 2, BME680_FILTER_SIZE_3: 2,
      VEML7700_GAIN_1: 0, VEML7700_IT_100MS: 0, SHT31_DEFAULT_ADDR: 0x44,
    },
    ecg,
  };
}
