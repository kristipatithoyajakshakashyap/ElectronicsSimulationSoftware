// Pure geometry helpers shared by board/module specs (no three.js): board coordinates -> part-local pins.
//
// Board coordinates: millimetres, origin at the board's lower-left corner, +bx right, +by toward the far edge.
// Flat parts lie on the bench (local X = bx, local Z = -by, centered); their PCB bottom sits `lift` mm up
// (header standoff for plug-in modules). Vertical parts stand on their bottom edge (by = 0) with the
// component side facing the viewer (+Z); the bottom edge is `lift` mm above the surface.

export const PITCH = 2.54;

/** Convert board coordinates to part-local (x, y, z). h = height above the PCB bottom face. */
export function boardToLocal(spec, bx, by, h = 0) {
  const ox = spec.origin?.[0] ?? spec.w / 2;
  const oy = spec.origin?.[1] ?? spec.d / 2;
  const lift = spec.lift ?? 0;
  if (spec.mount === 'vertical') return { x: bx - ox, y: by + lift, z: h };
  return { x: bx - ox, y: lift + h, z: -(by - oy) };
}

/**
 * Pins of one header strip.
 * h = { pins: [[id, label, net?], ...], bx, by, dir: 'x' | 'y', pitch?, kind: 'lead' | 'socket' | 'terminal', height? }
 * Leads end at the bench/breadboard surface (y = 0). Sockets and terminals are at the top of the header.
 */
export function headerPins(spec, h) {
  const pitch = h.pitch ?? PITCH;
  const t = spec.t ?? 1.6;
  return h.pins.map(([id, label, net], i) => {
    const bx = h.bx + (h.dir === 'y' ? 0 : i * pitch);
    const by = h.by + (h.dir === 'y' ? -i * pitch : 0);
    const p = boardToLocal(spec, bx, by, t);
    let y = 0;
    if (h.kind === 'lead') { y = 0; if (spec.mount === 'vertical') p.z = 0; }   // vertical boards are centred on z = 0
    else y = p.y + (h.height ?? (h.kind === 'socket' ? 8.5 : 8.6));
    // padY: top of the pad around a leg (flat boards), where a jumper wire clips on when the board is loose.
    const padY = h.kind === 'lead' && spec.mount !== 'vertical' ? p.y : undefined;
    return { id, label: label || id, net, x: p.x, y: h.pinY ?? y, z: h.pinZ ?? p.z, kind: h.kind, padY };
  });
}

/** All pins of a spec with headers. */
export function specPins(spec) {
  return (spec.headers || []).flatMap((h) => headerPins(spec, h));
}
