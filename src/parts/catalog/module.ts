// Helper for breakout modules built with the PartKit: pins come from the spec headers, the model from build().
import { PartKit } from '../kit/kit.js';
import { specPins } from '../kit/geom.js';
import type { PartDef, PartDefBase, Pin } from '../../types.ts';

/** A header row on a module: pins [id, label] from (bx, by) mm on the PCB, along x or y. */
export interface Header { kind?: string; bx: number; by: number; dir?: string; pins: string[][]; [k: string]: any }
/** PCB description for the PartKit: size, colour, headers, holes, silkscreen drawing. */
export interface ModuleSpec { w: number; d: number; color?: string; headers?: Header[]; holes?: number[][]; draw?: (P: any) => void; key?: string; [k: string]: any }
/** What moduleDef() takes: the part fields, the PCB spec and a build(k, props) that adds components. */
export type ModuleInput = Omit<PartDefBase, 'pins' | 'build' | 'simulated' | 'groups' | 'leaded'> & {
  [extra: string]: any;
  /** Pins tied together on the board (e.g. both GND pins), as lists of pin ids. */
  groups?: string[][];
  spec: ModuleSpec;
  simulated?: boolean;
  /** Add the module's components with the kit; may return finish(group) to add moving parts. */
  // The PartKit (kit.js) is still plain JS: its option objects are typed loosely here until it is converted.
  build(k: any, props?: Record<string, any>): void | ((g: any) => void);
};

/**
 * def fields: type, name, category, description, spec, build(k, props) -> optional finish(group),
 * plus any part hooks (sim, visual, onPin, pulseIn, info, inspector, defaults, interact…).
 */
export function moduleDef({ type, spec, build, simulated = true, defaults = {}, summary, groups, ...rest }: ModuleInput): PartDef {
  spec.key ||= type;
  const pins = specPins(spec);
  const leaded = pins.some((p: Pin) => p.kind === 'lead');
  return ({
    type, simulated, defaults, leaded, insertDepth: leaded ? 2.5 : undefined,
    pins: () => pins,
    groups: groups ? () => groups : undefined,
    summary: summary || (() => rest.name),
    build(this: PartDef, props?: Record<string, any>) {
      const k = new PartKit(props?.headers ? { ...spec, headerMode: props.headers } : spec).pcb();
      const finish = build(k, props);
      const g = k.build({ name: type });
      if (typeof finish === 'function') finish(g);
      if (this.update) this.update(g, props ?? {});
      return g;
    },
    ...rest,
  }) as PartDef;
}

/** Draw pin names next to a header row on the silkscreen. */
export function pinLabels(P: any, h: Header, { side = 1, size = 0.9, pitch = 2.54, rotate = true } = {}) {
  h.pins.forEach(([, label], i) => {
    const bx = h.bx + (h.dir === 'y' ? 0 : i * pitch);
    const by = h.by + (h.dir === 'y' ? -i * pitch : 0);
    const short = String(label).split(' ')[0];
    if (rotate && h.dir !== 'y') P.text(short, bx, by + side * 2.0, size, { rotate: -Math.PI / 2, align: side > 0 ? 'left' : 'right' });
    else P.text(short, bx + side * 2.0, by, size, { align: side > 0 ? 'left' : 'right' });
  });
}

/** Mark a header strip with gold pads under each pin. */
export function pads(P: any, h: Header, pitch = 2.54) {
  h.pins.forEach((_, i) => {
    const bx = h.bx + (h.dir === 'y' ? 0 : i * pitch);
    const by = h.by + (h.dir === 'y' ? -i * pitch : 0);
    P.circle(bx, by, 0.95, { fill: '#e7c86e' });
    P.circle(bx, by, 0.5, { fill: '#2a2c2f' });
  });
}
