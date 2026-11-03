// Vector illustrations for the web pages (no screenshots): a flat top-down workbench with an Arduino Uno,
// breadboard, ultrasonic sensor, LCD and a blinking LED, with current flowing along the wires, and an
// anatomy diagram of the Uno with callouts. Colours follow the theme variables where it matters.

let uid = 0;

/** Arduino Uno, top view, drawn in a 200 × 150 box at (x, y), scaled by s. */
function uno(x, y, s = 1, id = 'u') {
  const pins = (x0, y0, n, step = 7.6) => Array.from({ length: n }, (_, i) => `<rect x="${x0 + i * step}" y="${y0}" width="4.2" height="4.2" rx=".6" fill="#3a3f47"/>`).join('');
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <path d="M8 0H186l8 8V58l6 6V138l-8 12H8a8 8 0 01-8-8V8a8 8 0 018-8z" fill="#00878f" stroke="#0a3a3e" stroke-width="2.4"/>
    <path d="M8 0H186l8 8V58l6 6V138l-8 12H8a8 8 0 01-8-8V8a8 8 0 018-8z" fill="url(#${id}-pcb)" opacity=".35"/>
    ${[[14, 136], [190, 136], [178, 12], [60, 10]].map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="5.4" fill="#e9c46a" stroke="#0a3a3e" stroke-width="1.4"/><circle cx="${cx}" cy="${cy}" r="2.6" fill="#0d2224"/>`).join('')}
    <rect x="-14" y="18" width="52" height="40" rx="3" fill="#cfd6dd" stroke="#0a3a3e" stroke-width="2"/><rect x="-14" y="26" width="10" height="24" fill="#9aa4ad"/>
    <rect x="-10" y="98" width="44" height="36" rx="3" fill="#1d2126" stroke="#0a3a3e" stroke-width="2"/><circle cx="2" cy="116" r="7" fill="#0b0d10"/>
    <rect x="72" y="4" width="66" height="12" rx="2" fill="#1d2126" stroke="#0a3a3e" stroke-width="1.6"/>${pins(75, 8, 8, 8)}
    <rect x="142" y="4" width="54" height="12" rx="2" fill="#1d2126" stroke="#0a3a3e" stroke-width="1.6"/>${pins(145, 8, 7, 7.4)}
    <rect x="74" y="134" width="58" height="12" rx="2" fill="#1d2126" stroke="#0a3a3e" stroke-width="1.6"/>${pins(77, 138, 8, 6.8)}
    <rect x="140" y="134" width="50" height="12" rx="2" fill="#1d2126" stroke="#0a3a3e" stroke-width="1.6"/>${pins(143, 138, 6, 7.6)}
    <rect x="86" y="96" width="98" height="24" rx="3" fill="#22262c" stroke="#0a3a3e" stroke-width="1.8"/>
    ${Array.from({ length: 14 }, (_, i) => `<rect x="${89 + i * 6.8}" y="92" width="3" height="5" fill="#c9cfd6"/><rect x="${89 + i * 6.8}" y="119" width="3" height="5" fill="#c9cfd6"/>`).join('')}
    <text x="135" y="111" text-anchor="middle" font-size="7" font-weight="700" fill="#aeb6c0" font-family="Bahnschrift, Segoe UI, sans-serif">ATMEGA328P</text>
    <rect x="48" y="36" width="16" height="16" rx="2" transform="rotate(45 56 44)" fill="#22262c" stroke="#0a3a3e" stroke-width="1.4"/>
    <rect x="58" y="62" width="30" height="13" rx="6.5" fill="#dfe4ea" stroke="#0a3a3e" stroke-width="1.4"/>
    <circle cx="50" cy="96" r="8" fill="#c7ccd2" stroke="#0a3a3e" stroke-width="1.4"/><circle cx="68" cy="96" r="8" fill="#c7ccd2" stroke="#0a3a3e" stroke-width="1.4"/>
    <rect x="30" y="2" width="14" height="12" rx="2" fill="#e9eef2" stroke="#0a3a3e" stroke-width="1.2"/><circle cx="37" cy="8" r="3.6" fill="#e5484d"/>
    <text x="150" y="72" text-anchor="middle" font-size="26" font-weight="800" fill="#fff" font-family="Bahnschrift, Segoe UI, sans-serif" letter-spacing="1">UNO</text>
    <g fill="none" stroke="#fff" stroke-width="3"><circle cx="112" cy="40" r="7"/><circle cx="127" cy="40" r="7"/></g>
    <text x="150" y="88" text-anchor="middle" font-size="6.5" fill="#d6f3f1" font-family="Bahnschrift, Segoe UI, sans-serif" letter-spacing="1.2">ARDUINO</text>
    <rect x="106" y="22" width="5" height="3" fill="#f6c343" class="led-l"/>
  </g>`;
}

/** Breadboard (half size), w × h at (x, y). */
function breadboard(x, y, w, h, id) {
  return `<g transform="translate(${x} ${y})">
    <rect width="${w}" height="${h}" rx="8" fill="#f4efe3" stroke="#b9ab8c" stroke-width="2"/>
    <rect x="10" y="${h / 2 - 5}" width="${w - 20}" height="10" rx="3" fill="#e2d9c4"/>
    <rect x="12" y="24" width="${w - 24}" height="${h / 2 - 34}" fill="url(#${id}-holes)"/>
    <rect x="12" y="${h / 2 + 10}" width="${w - 24}" height="${h / 2 - 34}" fill="url(#${id}-holes)"/>
    <rect x="12" y="6" width="${w - 24}" height="10" fill="url(#${id}-holes)"/>
    <rect x="12" y="${h - 16}" width="${w - 24}" height="10" fill="url(#${id}-holes)"/>
    <line x1="12" y1="4" x2="${w - 12}" y2="4" stroke="#e5484d" stroke-width="1.4"/><line x1="12" y1="19" x2="${w - 12}" y2="19" stroke="#3b82f6" stroke-width="1.4"/>
    <line x1="12" y1="${h - 19}" x2="${w - 12}" y2="${h - 19}" stroke="#e5484d" stroke-width="1.4"/><line x1="12" y1="${h - 4}" x2="${w - 12}" y2="${h - 4}" stroke="#3b82f6" stroke-width="1.4"/>
  </g>`;
}

/** A wire with an animated current pulse on top. */
const wire = (d, color, flow = true, delay = 0) => `<path d="${d}" fill="none" stroke="#11161c" stroke-width="7" stroke-linecap="round" opacity=".35" transform="translate(2 3)"/>
  <path d="${d}" fill="none" stroke="${color}" stroke-width="5.5" stroke-linecap="round"/>
  ${flow ? `<path d="${d}" fill="none" stroke="#bdfcff" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="3 14" class="flow" style="animation-delay:${delay}s"/>` : ''}`;

const defs = (id) => `<defs>
  <pattern id="${id}-grid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" stroke="#2f7a5a" stroke-width="1"/></pattern>
  <pattern id="${id}-grid5" width="120" height="120" patternUnits="userSpaceOnUse"><path d="M120 0H0V120" fill="none" stroke="#5fae88" stroke-width="1.6"/></pattern>
  <pattern id="${id}-holes" width="8" height="8" patternUnits="userSpaceOnUse"><rect x="2.4" y="2.4" width="3.2" height="3.2" rx=".5" fill="#6b6253"/></pattern>
  <linearGradient id="${id}-pcb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></linearGradient>
  <radialGradient id="${id}-glow"><stop offset="0" stop-color="#ff6b5e" stop-opacity=".95"/><stop offset=".45" stop-color="#ff3b30" stop-opacity=".45"/><stop offset="1" stop-color="#ff3b30" stop-opacity="0"/></radialGradient>
  <filter id="${id}-shadow" x="-10%" y="-10%" width="130%" height="140%"><feDropShadow dx="3" dy="6" stdDeviation="5" flood-color="#06140e" flood-opacity=".45"/></filter>
</defs>`;

/** Hero: the workbench, viewBox 760 × 470. */
export function heroArt() {
  const id = `ob${++uid}`;
  return `<svg viewBox="0 0 760 470" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Illustration: an Arduino Uno wired to a breadboard with a blinking LED, an ultrasonic sensor and an LCD, with current flowing through the wires">
  ${defs(id)}
  <rect width="760" height="470" fill="#17533a"/><rect width="760" height="470" fill="url(#${id}-grid)"/><rect width="760" height="470" fill="url(#${id}-grid5)"/>
  <g filter="url(#${id}-shadow)">
    ${uno(46, 196, 1.12, id)}
    ${breadboard(330, 230, 390, 196, id)}
    <!-- HC-SR04 -->
    <g transform="translate(250 36)"><rect width="150" height="66" rx="5" fill="#1f4e9c" stroke="#0b1f45" stroke-width="2.2"/>
      <circle cx="38" cy="33" r="25" fill="#c6ccd3" stroke="#0b1f45" stroke-width="2"/><circle cx="38" cy="33" r="17" fill="url(#${id}-holes)" opacity=".6"/>
      <circle cx="112" cy="33" r="25" fill="#c6ccd3" stroke="#0b1f45" stroke-width="2"/><circle cx="112" cy="33" r="17" fill="url(#${id}-holes)" opacity=".6"/>
      ${[0, 1, 2, 3].map((i) => `<rect x="${60 + i * 8.5}" y="58" width="5" height="12" fill="#e8c35a"/>`).join('')}
      <text x="75" y="10" text-anchor="middle" font-size="7.5" font-weight="700" fill="#dfe8ff" font-family="Bahnschrift, Segoe UI, sans-serif">HC-SR04</text></g>
    <!-- LCD 16×2 -->
    <g transform="translate(450 44)"><rect width="250" height="96" rx="5" fill="#2e7d4f" stroke="#123b25" stroke-width="2.2"/>
      <rect x="16" y="14" width="218" height="66" rx="3" fill="#15171b"/><rect x="24" y="22" width="202" height="50" rx="2" fill="#4b6cf0"/>
      <text x="32" y="44" font-size="15" fill="#e8eeff" font-family="Consolas, monospace" letter-spacing="1.5">Hello, OpenBench</text>
      <text x="32" y="64" font-size="15" fill="#e8eeff" font-family="Consolas, monospace" letter-spacing="1.5">Dist: <tspan class="lcd-n">18</tspan> cm</text></g>
    <!-- Resistor and LED on the breadboard -->
    <g transform="translate(470 290)"><path d="M0 10H18M62 10H80" stroke="#b8bec6" stroke-width="3"/>
      <rect x="18" y="2" width="44" height="16" rx="8" fill="#e8d3a3" stroke="#6b5530" stroke-width="1.6"/>
      ${[['#c0392b', 25], ['#c0392b', 33], ['#5b3a1a', 41], ['#d4af37', 53]].map(([c, bx]) => `<rect x="${bx}" y="2.5" width="4" height="15" fill="${c}"/>`).join('')}</g>
    <g transform="translate(600 268)"><circle r="46" fill="url(#${id}-glow)" class="led-glow"/>
      <path d="M-11 6V-6a11 11 0 0122 0V6z" fill="#ff4d40" stroke="#7a1410" stroke-width="2" class="led-body"/><rect x="-14" y="5" width="28" height="5" rx="1.5" fill="#d93a2e" stroke="#7a1410" stroke-width="1.4"/>
      <path d="M-5 10V30M5 10V22" stroke="#b8bec6" stroke-width="2.6"/></g>
  </g>
  ${wire('M150 207 C 190 150, 420 170, 470 300', '#f08c2e', true, 0)}
  ${wire('M560 300 C 575 320, 590 312, 596 290', '#f08c2e', true, 0.4)}
  ${wire('M310 106 C 318 160, 344 196, 352 234', '#e5484d', true, 0.1)}
  ${wire('M335 106 C 345 160, 368 210, 376 249', '#2b2f36', false)}
  ${wire('M318 106 C 300 160, 210 160, 186 207', '#f6c343', true, 0.6)}
  ${wire('M326 106 C 312 175, 196 170, 176 207', '#2ec4b6', true, 0.2)}
  ${wire('M490 140 C 480 190, 270 180, 214 207', '#7c5cff', true, 0.3)}
  ${wire('M520 140 C 530 190, 560 200, 566 234', '#e5484d', true, 0.5)}
  ${wire('M605 292 C 640 380, 690 400, 704 404', '#2b2f36', true, 0.5)}
  </svg>`;
}

/** Anatomy: a large Uno with callouts, viewBox 760 × 470. */
export function anatomyArt() {
  const id = `ob${++uid}`;
  const calls = [
    // [label, part point (board at 150,96 ×2.1), label centre]
    ['USB port', 150, 170, 96, 52], ['Power jack', 150, 340, 92, 440], ['Reset button', 228, 113, 270, 36],
    ['Digital pins', 400, 117, 500, 36], ['Microcontroller', 522, 312, 655, 262], ['Power pins', 360, 390, 360, 448], ['Analog pins', 500, 390, 640, 440],
  ];
  return `<svg viewBox="0 0 760 470" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Illustration: an Arduino Uno with its main parts labelled">
  ${defs(id)}
  <rect width="760" height="470" fill="var(--panel-2, #f5ede0)"/>
  <g opacity=".5"><path d="${Array.from({ length: 33 }, (_, i) => `M${i * 24} 0V470`).join('')}${Array.from({ length: 20 }, (_, i) => `M0 ${i * 24}H760`).join('')}" stroke="var(--line, #e3d6c0)" stroke-width="1"/></g>
  <g filter="url(#${id}-shadow)">${uno(150, 96, 2.1, id)}</g>
  ${calls.map(([label, px, py, lx, ly], i) => {
    const w = label.length * 10.4 + 38;
    const bx = Math.max(8, Math.min(752 - w, lx - w / 2));
    return `<g class="callout" style="animation-delay:${i * 0.12}s">
      <path d="M${px} ${py}L${lx} ${ly}" stroke="var(--text, #1e2a44)" stroke-width="1.6" stroke-dasharray="4 4" opacity=".6"/>
      <circle cx="${px}" cy="${py}" r="7" fill="#fff" stroke="var(--accent, #13958f)" stroke-width="4"/>
      <rect x="${bx}" y="${ly - 17}" width="${w}" height="34" rx="9" fill="var(--panel, #fbf6ec)" stroke="var(--line-2, #d7c7ab)" stroke-width="1.4"/>
      <circle cx="${bx + 15}" cy="${ly}" r="4.5" fill="var(--accent, #13958f)"/>
      <text x="${bx + 28}" y="${ly + 5.5}" font-size="15.5" font-weight="700" fill="var(--text, #1e2a44)" font-family="Bahnschrift, Segoe UI, sans-serif" letter-spacing=".6">${label.toUpperCase()}</text></g>`;
  }).join('')}
  </svg>`;
}

/** Live LCD reading in the hero: the distance drifts like a real sensor. */
export function animateArt(root = document) {
  const n = root.querySelector('.lcd-n');
  const chip = document.getElementById('distChip');
  if (!n || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let v = 18;
  setInterval(() => {
    v = Math.max(9, Math.min(42, v + Math.round((Math.random() - 0.5) * 6)));
    n.textContent = String(v);
    if (chip) chip.textContent = `HC-SR04 · ${v} cm`;
  }, 1400);
}
