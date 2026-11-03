// Small shared electrical models used by part definitions (pure).
import { diodeIs } from '../circuit/mna.ts';

/** LED forward voltages at 20 mA by colour. */
export const VF = { red: 2.0, orange: 2.0, yellow: 2.1, green: 2.1, blue: 3.0, white: 3.1, warm: 3.0, pink: 3.1, uv: 3.3, ir: 1.3 };

/** MNA diode element for an LED of the given colour. */
export function ledElement(a, b, color = 'red') {
  return { type: 'D', a, b, is: diodeIs(VF[color] ?? 2.0, 0.02, 2), n: 2 };
}

/** Silicon rectifier (1N4007-like): ~0.75 V at 100 mA. */
export function siliconDiode(a, b) { return { type: 'D', a, b, is: diodeIs(0.75, 0.1, 1.8), n: 1.8 }; }

/** Perceived brightness (0..~1.6) from LED current. */
export function ledBrightness(i, rated = 0.02) {
  if (i < 5e-5) return 0;
  return Math.min(1.6, Math.pow(i / rated, 0.6));
}

/** GL5528-like photoresistor: ~10 kΩ at 10 lux, ~1 kΩ in bright light, ~1 MΩ dark. */
export const ldrOhms = (lux) => Math.min(1e6, 1e4 * Math.pow(Math.max(lux, 0.01) / 10, -0.75));

/** Helper for "module output": a voltage source with output resistance on OUT, only while powered. */
export function moduleOutput(ctx, out, gnd, volts, r = 100, role = 'OUT') {
  ctx.add({ type: 'V', a: ctx.n(out), b: ctx.n(gnd), v: volts, r }, role);
}

/** Supply current drawn by a module (models it as a resistor VCC–GND). */
export function moduleLoad(ctx, vcc, gnd, ohms, role = 'supply') {
  ctx.add({ type: 'R', a: ctx.n(vcc), b: ctx.n(gnd), r: ohms }, role);
}
