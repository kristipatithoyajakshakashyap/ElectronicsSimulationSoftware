// Parts search (pure, no DOM). Every query word must be found somewhere on a part; where it is found sets
// how strongly it counts: the part's name or aliases (as a whole word > word start > inside a word), then
// its category, then its description. Spaces and dashes are ignored ("bread board" = "Breadboard"),
// plurals fold ("leds"), common shop names expand ("pot", "temp", "cap"), and one typo is forgiven when
// nothing is spelled the way the query is. Results are ranked, and weak hits (a word only seen in some
// description) are dropped as soon as better ones exist.

export const compact = (t) => t.toLowerCase().replace(/[^a-z0-9µω.+]/g, '');
export const tokens = (t) => t.toLowerCase().split(/[^a-z0-9µω.+]+/).filter(Boolean);

// Short names people type for parts, and words that mean the same thing in the catalog.
const SYNONYMS = {
  pot: ['potentiometer'], trimmer: ['trimpot', 'potentiometer'], temp: ['temperature'], humidity: ['dht', 'humidity'],
  cap: ['capacitor'], caps: ['capacitor'], res: ['resistor'], btn: ['button'], tact: ['tactile'],
  mcu: ['microcontrollers', 'board'], micro: ['micro', 'microcontrollers'], uc: ['microcontrollers'],
  lcd: ['lcd', 'display'], oled: ['oled', 'ssd1306'], screen: ['display'], ultrasonic: ['ultrasonic', 'hc-sr04'],
  distance: ['ultrasonic', 'distance', 'tof'], ir: ['ir', 'infrared'], infrared: ['ir', 'infrared'],
  ldr: ['ldr', 'photoresistor'], light: ['light', 'ldr', 'photoresistor'], buzzer: ['buzzer', 'piezo'],
  speaker: ['speaker', 'buzzer'], relay: ['relay'], servo: ['servo'], stepper: ['stepper'], fet: ['mosfet'],
  bjt: ['transistor'], npn: ['npn'], pnp: ['pnp'], diode: ['diode'], regulator: ['regulator', 'ldo', 'buck'],
  battery: ['battery', 'cell'], psu: ['power', 'supply'], wifi: ['wi-fi', 'wifi', 'esp'],
  bluetooth: ['bluetooth', 'ble', 'bt'], joystick: ['joystick'], keypad: ['keypad'], rgb: ['rgb'],
  protoboard: ['breadboard'], solderless: ['breadboard'],
};

/** Edit distance <= 1 (<= 2 for long words), for typos like "breadbord" or "potentiomter". */
export function near(a, b) {
  const max = a.length >= 8 ? 2 : a.length >= 4 ? 1 : 0;
  if (!max || Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length] <= max;
}

/** Spellings to try for one query word: itself, its singular, and its synonyms. */
function forms(w) {
  const out = new Set([w]);
  if (w.length > 3 && w.endsWith('es') && !w.endsWith('ses')) out.add(w.slice(0, -2));
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) out.add(w.slice(0, -1));
  for (const f of [...out]) for (const s of SYNONYMS[f] || []) out.add(s);
  return [...out];
}

/** Searchable fields of a part (cached on the definition). */
function fields(d) {
  if (d._fields) return d._fields;
  const name = `${d.name} ${d.type} ${(d.aliases || []).join(' ')}`.toLowerCase();
  d._fields = {
    name, nameTok: tokens(name), nameCompact: compact(d.name), allCompact: compact(name),
    cat: (d.category || '').toLowerCase(), catTok: tokens(d.category || ''),
    desc: `${d.description || ''}`.toLowerCase(), descTok: new Set(tokens(d.description || '')),
  };
  return d._fields;
}

/** How strongly one word is found on a part: 0 (missing) .. 3 (a whole word of its name). */
function wordStrength(f, w, fuzzy) {
  let best = 0;
  for (const x of forms(w)) {
    if (f.nameTok.includes(x)) return 3;
    // Short words ("pot", "ir") only count fully as whole words; as a prefix they could be anything.
    if (f.nameTok.some((t) => t.startsWith(x))) best = Math.max(best, x.length <= 3 ? 1.8 : 2.6);
    else if (x.length >= 3 && f.name.includes(x)) best = Math.max(best, 2.2);
    else if (f.catTok.some((t) => t === x || t === `${x}s`)) best = Math.max(best, 2.4);
    else if (f.catTok.some((t) => t.startsWith(x))) best = Math.max(best, 1.6);
    else if (x.length >= 3 && f.descTok.has(x)) best = Math.max(best, 1);
  }
  if (!best && fuzzy && w.length >= 4) {
    if (f.nameTok.some((t) => near(w, t) || (w.length >= 5 && near(w, t.slice(0, w.length))))) best = 1.8;
  }
  return best;
}

/**
 * Score of a part for a query (0 = no match). r.fuzzy: only found through a typo.
 * 100 exact name · ~60 every word in the name · ~32 words in name + category · ~20 description hits.
 */
export function scorePart(d, q) {
  const ws = tokens(q), qc = compact(q);
  if (!ws.length) return { s: 1 };
  const f = fields(d);
  if (f.nameCompact === qc || d.type === q.trim().toLowerCase()) return { s: 100 };
  if (ws.length === 1 && forms(ws[0]).includes(f.nameCompact)) return { s: 95 };   // "leds" -> LED
  // Several words that are one word in the name ("bread board", "hc sr04", "mb 102").
  if (ws.length > 1 && qc.length > 3 && f.allCompact.includes(qc)) return { s: 62 + (f.nameCompact.startsWith(qc) ? 18 : 0) };
  let sum = 0, fuzzy = false;
  for (const w of ws) {
    let st = wordStrength(f, w, false);
    if (!st) { st = wordStrength(f, w, true); fuzzy ||= st > 0; }
    if (!st) return { s: 0 };
    sum += st;
  }
  const mean = sum / ws.length;
  // Bonus when the name holds the exact part number typed ("mb102", "2n3904").
  const lead = (ws.length === 1 && /\d/.test(ws[0]) && tokens(d.name).includes(ws[0]) ? 8 : 0);
  return { s: mean * 20 + lead, fuzzy };
}

/** Variant (part number / value) score: whole words count most, so "220 resistor" ranks 220 Ω above 2.2 kΩ. */
function scoreVariant(v, ws, qc) {
  const text = (v._hay ||= `${v.name} ${v.id} ${(v.aliases || []).join(' ')}`.toLowerCase());
  const toks = (v._tok ||= tokens(text));
  if (qc.length > 2 && compact(text).includes(qc) && ws.length > 1) return 3;
  let sum = 0;
  for (const w of ws) {
    let st = 0;
    for (const x of forms(w)) {
      if (toks.includes(x)) { st = 3; break; }
      // A number must match a whole number: "220" is not "2200".
      const numeric = /^\d+(\.\d+)?$/.test(x);
      if (toks.some((t) => t.startsWith(x) && !(numeric && /\d/.test(t[x.length] || '')))) st = Math.max(st, 2);
      else if (!numeric && text.includes(x)) st = Math.max(st, 1);
    }
    if (!st) return 0;
    sum += st;
  }
  return sum / ws.length;
}

/**
 * Cards for a query, best first: [{ d }] for models and [{ d, v }] for matching part numbers of a family
 * whose model name does not already match (so "breadboard" lists boards, "red breadboard" the red ones).
 */
export function searchEntries(list, q) {
  if (!q || !tokens(q).length) return list.map((d) => ({ d }));
  const ws = tokens(q), qc = compact(q);
  const scored = [];
  list.forEach((d, i) => {
    const { s, fuzzy } = scorePart(d, q);
    let vs = [];
    if (d.variants?.length && s < 55) {
      const sv = d.variants.map((v) => ({ v, s: scoreVariant(v, ws, qc) })).filter((x) => x.s > 0);
      const top = Math.max(0, ...sv.map((x) => x.s));
      vs = sv.filter((x) => x.s >= top * 0.75).sort((a, b) => b.s - a.s).slice(0, 40);
    }
    const vr = vs.length ? 30 + vs[0].s * 10 : 0;
    const r = Math.max(s, vr);
    if (r > 0) scored.push({ d, i, s, vs, r, fuzzy: fuzzy && !vr });
  });
  if (!scored.length) return [];
  // An exact name hit ranks first but does not hide the rest of its family ("led" still lists every LED).
  const best = Math.min(70, Math.max(...scored.map((e) => e.r)));
  // Typo matches only stand in when nothing is spelled the way the query is ("breadboard" never lists RedBoard).
  const exact = scored.some((e) => !e.fuzzy && e.r >= 40);
  // Keep what is close to the best hit: with a name match (~60) that drops description-only hits.
  const floor = best >= 55 ? best * 0.7 : Math.min(best * 0.5, 30);
  const out = [];
  for (const e of scored.filter((x) => x.r >= floor && !(exact && x.fuzzy)).sort((a, b) => b.r - a.r || a.i - b.i)) {
    if (e.s >= floor) out.push({ d: e.d });
    for (const { v } of e.vs) out.push({ d: e.d, v });
  }
  return out;
}
