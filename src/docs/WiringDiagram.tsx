// 2D wiring diagram for the docs: the board on the left with the pins used, every module on the right with its
// pins, and one coloured wire per connection (labelled at both ends), routed on its own lane so none overlap.
// Docs embed it as a ```wiring block holding the JSON spec below.
export interface WiringSpec {
  board: { title: string; subtitle?: string };
  parts: { id: string; title: string; subtitle?: string }[];
  /** a / b: "board:D5" or "<part id>:<pin>"; color: CSS colour; note: short label on the wire. */
  wires: { a: string; b: string; color?: string; note?: string }[];
}

const PIN_H = 18, HEAD = 34, BOX_W = 150, LANE = 9, GAP = 22;
const COLORS = ['#f07c1a', '#e6b800', '#22a447', '#2766d6', '#8a44c9', '#14a3a3', '#d6336c', '#7a4a24', '#5c7cfa', '#2f9e44'];
const POWER: Record<string, string> = { GND: '#1e1e20', '5V': '#d42a2a', VCC: '#d42a2a', '3V3': '#e8590c', VIN: '#d42a2a', '12V': '#d42a2a', VM: '#d42a2a', '+': '#d42a2a', '-': '#1e1e20', BP: '#d42a2a', BM: '#1e1e20' };

export function WiringDiagram({ spec }: { spec: WiringSpec }) {
  // Pins each box shows, in the order the wires use them.
  const pinsOf = new Map<string, string[]>();
  const add = (end: string) => {
    const [box, pin] = end.split(':');
    if (!pinsOf.has(box)) pinsOf.set(box, []);
    const l = pinsOf.get(box)!;
    if (!l.includes(pin)) l.push(pin);
  };
  for (const w of spec.wires) { add(w.a); add(w.b); }
  const boardPins = pinsOf.get('board') || [];
  const lanes = spec.wires.length;
  const boardH = HEAD + Math.max(1, boardPins.length) * PIN_H + 10;
  const laneX0 = 20 + BOX_W + 26;
  const partX = laneX0 + lanes * LANE + 30;
  // Parts stacked on the right; their pins listed down the left edge.
  let y = 10;
  const box = new Map<string, { x: number; y: number; h: number; pins: string[] }>();
  box.set('board', { x: 20, y: 10, h: boardH, pins: boardPins });
  for (const p of spec.parts) {
    const pins = pinsOf.get(p.id) || [];
    const h = HEAD + Math.max(1, pins.length) * PIN_H + 10;
    box.set(p.id, { x: partX, y, h, pins });
    y += h + GAP;
  }
  const H = Math.max(boardH + 20, y);
  const W = partX + BOX_W + 20;
  const pinY = (end: string) => { const [b, pin] = end.split(':'); const bx = box.get(b)!; return bx.y + HEAD + bx.pins.indexOf(pin) * PIN_H + PIN_H / 2; };
  const edgeX = (end: string, side: 'out' | 'in') => { const b = box.get(end.split(':')[0])!; return side === 'out' ? b.x + BOX_W : b.x; };
  const title = (id: string) => (id === 'board' ? spec.board : spec.parts.find((p) => p.id === id)!);
  return (
    <div className="wiring">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Wiring diagram">
        {[...box.entries()].map(([id, b]) => {
          const t = title(id);
          return (
            <g key={id}>
              <rect x={b.x} y={b.y} width={BOX_W} height={b.h} rx={8} className={id === 'board' ? 'wd-board' : 'wd-part'} />
              <text x={b.x + 10} y={b.y + 15} className="wd-title">{t.title}</text>
              {t.subtitle && <text x={b.x + 10} y={b.y + 27} className="wd-sub">{t.subtitle}</text>}
              {b.pins.map((p, i) => {
                const py = b.y + HEAD + i * PIN_H + PIN_H / 2;
                const right = id === 'board';
                return (
                  <g key={p}>
                    <circle cx={right ? b.x + BOX_W : b.x} cy={py} r={3.2} className="wd-pin" />
                    <text x={right ? b.x + BOX_W - 8 : b.x + 8} y={py + 3.5} textAnchor={right ? 'end' : 'start'} className="wd-pinname">{p}</text>
                  </g>
                );
              })}
            </g>
          );
        })}
        {spec.wires.map((w, i) => {
          const pin = w.a.split(':')[1];
          const color = w.color || POWER[pin] || POWER[w.b.split(':')[1]] || COLORS[i % COLORS.length];
          const fromBoard = w.a.startsWith('board:');
          const lane = laneX0 + i * LANE;
          const y1 = pinY(w.a), y2 = pinY(w.b);
          // Board → part: out of the board's right edge, along its lane, into the part's left edge.
          // Part → part: out of the first part's left edge into a lane, then into the second part.
          const x1 = fromBoard ? edgeX(w.a, 'out') : edgeX(w.a, 'in');
          const x2 = edgeX(w.b, 'in');
          const d = `M${x1} ${y1} H${lane} V${y2} H${x2}`;
          return (
            <g key={i}>
              <path d={d} className="wd-wire" stroke={color} />
              {w.note && <text x={lane + 4} y={(y1 + y2) / 2} className="wd-note">{w.note}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
