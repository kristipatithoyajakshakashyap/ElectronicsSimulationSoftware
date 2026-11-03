// Size families: parts that differ only in pin count / rows / style appear once in the parts panel. Their
// Properties panel picks the size, and the part switches to that member in place (wires and position stay).

/** [familyId, card name, description, regex over type ids -> params | null, field labels, default params]. */
const FAMILIES = [
  ['male-header', 'Male pin header (1–40 pins, 1 or 2 rows, straight / right-angle)', 'Standard 2.54 mm male header strip. Choose the rows, pins per row and style in Properties.',
    (t) => { let m = /^male-header-(\d+)$/.exec(t); if (m) return { rows: 1, pins: +m[1], style: 'straight' }; m = /^male-header-2x(\d+)$/.exec(t); if (m) return { rows: 2, pins: +m[1], style: 'straight' }; m = /^male-header-ra-(\d+)$/.exec(t); if (m) return { rows: 1, pins: +m[1], style: 'right-angle' }; return null; },
    { rows: 'Rows', pins: 'Pins per row', style: 'Style' }, { rows: 1, pins: 4, style: 'straight' }],
  ['female-header', 'Female pin header / socket (1–40 pins, 1 or 2 rows)', 'Standard 2.54 mm female header (pin socket). Plugs onto male pins, takes jumper wires. Choose rows and pins in Properties.',
    (t) => { let m = /^female-header-(\d+)$/.exec(t); if (m) return { rows: 1, pins: +m[1] }; m = /^female-header-2x(\d+)$/.exec(t); if (m) return { rows: 2, pins: +m[1] }; return null; },
    { rows: 'Rows', pins: 'Pins per row' }, { rows: 1, pins: 4 }],
  ['screw-terminal', 'Screw terminal block (2–12 positions, 5.08 mm)', 'PCB screw terminal: clamp bare wires. Choose the number of positions in Properties.', (t) => { const m = /^screw-terminal-(\d+)$/.exec(t); return m ? { pins: +m[1] } : null; }, { pins: 'Positions' }, { pins: 2 }],
  ['jst-xh', 'JST XH connector (2–8 pins, 2.50 mm)', 'JST XH wire-to-board header. Choose the pin count in Properties.', (t) => { const m = /^jst-xh-(\d+)$/.exec(t); return m ? { pins: +m[1] } : null; }, { pins: 'Pins' }, { pins: 2 }],
  ['jst-ph', 'JST PH connector (2–8 pins, 2.0 mm)', 'JST PH wire-to-board header. Choose the pin count in Properties.', (t) => { const m = /^jst-ph-(\d+)$/.exec(t); return m ? { pins: +m[1] } : null; }, { pins: 'Pins' }, { pins: 2 }],
  ['jst-gh', 'JST GH connector (2–8 pins, 1.25 mm)', 'JST GH wire-to-board header. Choose the pin count in Properties.', (t) => { const m = /^jst-gh-(\d+)$/.exec(t); return m ? { pins: +m[1] } : null; }, { pins: 'Pins' }, { pins: 4 }],
  ['jst-sh', 'JST SH connector (2–10 pins, 1.0 mm)', 'JST SH wire-to-board header (Qwiic / STEMMA QT use 4 pins). Choose the pin count in Properties.', (t) => { const m = /^jst-sh-(\d+)$/.exec(t); return m ? { pins: +m[1] } : null; }, { pins: 'Pins' }, { pins: 4 }],
  ['molex-kk', 'Molex KK 254 connector (2–12 pins)', 'Molex KK wire-to-board header. Choose the pin count in Properties.', (t) => { const m = /^molex-kk-(\d+)$/.exec(t); return m ? { pins: +m[1] } : null; }, { pins: 'Pins' }, { pins: 3 }],
  ['molex-microfit', 'Molex Micro-Fit 3.0 connector (2–12 pins)', 'Molex Micro-Fit power header. Choose the pin count in Properties.', (t) => { const m = /^molex-microfit-(\d+)$/.exec(t); return m ? { pins: +m[1] } : null; }, { pins: 'Pins' }, { pins: 4 }],
  ['ic-socket', 'IC socket / ZIF socket (6–40 pins)', 'DIP IC socket: chips plug into the top. Choose the pins, width and ZIF in Properties.',
    (t) => { let m = /^ic-socket-(\d+)(w?)$/.exec(t); if (m) return { pins: +m[1], width: m[2] ? 'wide (0.6")' : 'narrow (0.3")', kind: 'standard' }; m = /^zif-socket-(\d+)$/.exec(t); if (m) return { pins: +m[1], width: 'wide (0.6")', kind: 'ZIF lever' }; return null; },
    { pins: 'Pins', width: 'Row spacing', kind: 'Type' }, { pins: 8, width: 'narrow (0.3")', kind: 'standard' }],
  ['idc-header', 'IDC box header (2×5 – 2×20)', 'Shrouded IDC header for ribbon cables. Choose the size in Properties.', (t) => { const m = /^idc-header-2x(\d+)$/.exec(t); return m ? { pins: +m[1] * 2 } : null; }, { pins: 'Pins' }, { pins: 10 }],
  ['dip-switch', 'DIP switch (1–12 positions)', 'Slide DIP switch. Choose the number of positions in Properties; set each switch there too.', (t) => { const m = /^dip-switch-(\d+)$/.exec(t); return m ? { pins: +m[1] } : null; }, { pins: 'Positions' }, { pins: 4 }],
  ['jumper-link', 'Jumper link / shunt (all lengths)', 'Pre-formed breadboard jumper link. Choose the length in Properties.', (t) => { const m = /^jumper-link-(\d+)$/.exec(t); return m ? { pins: +m[1] } : null; }, { pins: 'Length (holes)' }, { pins: 4 }],
  ['ffc', 'FFC / FPC adapter (6–40 pins)', 'Flat-flex cable adapter. Choose the pin count in Properties.', (t) => { const m = /^ffc-(\d+)$/.exec(t); return m ? { pins: +m[1] } : null; }, { pins: 'Pins' }, { pins: 24 }],
  ['resistor-network', 'Resistor network SIP (5–10 pins)', 'Bussed resistor network. Choose the pin count in Properties.', (t) => { const m = /^resistor-network-(\d+)$/.exec(t); return m ? { pins: +m[1] } : null; }, { pins: 'Pins' }, { pins: 9 }],
  ['soic-adapter', 'SOIC / TSSOP to DIP adapter (8–28 pins)', 'Breakout board for surface-mount chips. Choose the pin count in Properties.', (t) => { const m = /^soic-adapter-(\d+)$/.exec(t); return m ? { pins: +m[1] } : null; }, { pins: 'Pins' }, { pins: 8 }],
  ['relay-module', 'Relay module 5 V (1, 2, 4 or 8 channels)', 'Optocoupled relay board. Choose the number of channels in Properties.', (t) => (t === 'relay-module' ? { channels: 1 } : (/^relay-module-(\d+)$/.exec(t) ? { channels: +/^relay-module-(\d+)$/.exec(t)[1] } : null)), { channels: 'Channels' }, { channels: 1 }],
  ['neopixel-ring', 'NeoPixel ring (8–60 LEDs)', 'WS2812B ring. Choose the LED count in Properties.', (t) => { const m = /^neopixel-ring-(\d+)$/.exec(t); return m ? { leds: +m[1] } : null; }, { leds: 'LEDs' }, { leds: 16 }],
  ['rotary-switch', 'Rotary switch (1P12T / 2P6T / 3P4T / 4P3T)', 'Multi-position rotary switch. Choose poles × positions in Properties.', (t) => { const m = /^rotary-switch-(\d)p(\d+)t$/.exec(t); return m ? { layout: `${m[1]} pole × ${m[2]} positions` } : null; }, { layout: 'Layout' }, { layout: '1 pole × 12 positions' }],
];

export function attachPinFamilies(PARTS) {
  for (const [id, name, description, parse, labels, defaults] of FAMILIES) {
    const members = [];
    for (const [type, def] of Object.entries(PARTS)) {
      if (def.hidden && !def.familyId) continue;
      const params = parse(type);
      if (params) members.push({ type, params });
    }
    if (members.length < 2) continue;
    const same = (a, b) => Object.keys(a).every((k) => String(a[k]) === String(b[k]));
    const leader = members.find((m) => same(m.params, defaults)) || members[0];
    const family = { id, labels, members, leader: leader.type, name };
    for (const m of members) {
      const def = PARTS[m.type];
      def.family = family;
      def.familyParams = m.params;
      if (m.type !== leader.type) def.hidden = true;   // one card in the parts panel; all sizes stay loadable
    }
    const lead = PARTS[leader.type];
    lead.familyName = name;
    lead.familyDescription = description;
  }
}

/** Member of a family for new params: exact match, else the closest on the other keys. */
export function familyMember(family, params) {
  const keys = Object.keys(family.labels);
  let best = null, bestScore = -Infinity;
  for (const m of family.members) {
    let score = 0;
    for (const k of keys) {
      const a = m.params[k], b = params[k];
      if (String(a) === String(b)) score += 1000;
      else if (typeof a === 'number' && typeof b === 'number') score -= Math.abs(a - b);
      else score -= 50;
    }
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best?.type;
}
