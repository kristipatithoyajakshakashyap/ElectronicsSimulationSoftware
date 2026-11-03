// Build kit: everything needed to build the bench circuit for real, as one .zip download —
//   README.txt            what is in the kit and the order to use it
//   wiring-guide.txt      parts with prices, then numbered steps: place each part, run each wire, check every
//                         connection, power up and upload the code, plus the circuit checks
//   parts-list.csv        bill of materials with unit and total prices
//   schematic.svg         the schematic (opens in any browser; prints cleanly)
//   bench.png             a picture of the finished bench
//   <name>.net            KiCad netlist with footprints (for a PCB)
//   code/…                the sketch / program, ready for the Arduino IDE, Thonny or Python
//   <name>.openbench.json the project itself (open it again in OpenBench)
// And the Parts & cost window: the same parts list with prices and the total, in a few currencies.
import { partDef, partPins } from '../parts/registry.ts';
import { codeForRun, mainName } from '../core/code-files.ts';
import { expandRobots } from '../robots/expand.ts';
import { diagramFile } from './breadboard2d.tsx';
import { nodeKey } from '../circuit/netlist.ts';
import { displayName, World } from '../core/world.ts';
import { createSchematic } from './schematic.js';
import { runChecks } from '../circuit/checks.ts';
import { footprintOf } from '../circuit/pcbinfo.ts';
import { priceOf, WIRE_USD, CURRENCIES, money } from '../parts/prices.ts';

const BOARDLESS = /^(breadboard|perfboard|proto-board)/;

// ---------------------------------------------------------------- the final build
/**
 * What the kit describes: the circuit + code of the last run that worked (recorded on Stop), with every part
 * that is not connected to anything left out (parts tried and abandoned while testing). Without a successful
 * run yet, the current bench is used the same way. Returns a self-contained { store, world, schematic } for
 * that circuit, plus info for the header; call cleanup() when done.
 */
export function finalBuild(ctx) {
  const live = ctx.store.state;
  const fb = live.finalBuild;
  const base = fb
    ? { version: 1, name: fb.name || live.name, parts: structuredClone(fb.parts), wires: structuredClone(fb.wires), code: { text: fb.code.text, lang: fb.code.lang, auto: false }, activeBoard: fb.activeBoard, nextId: 1 }
    : { version: 1, name: live.name, parts: structuredClone(live.parts), wires: structuredClone(live.wires), code: { text: codeForRun(live).text, lang: codeForRun(live).lang, auto: live.code.auto }, activeBoard: live.activeBoard, nextId: 1 };
  // The other code files written for this circuit go into the kit too (code/more/).
  const runId = fb ? fb.code.file || 'main' : codeForRun(live).id;
  base.codeFiles = [...(runId !== 'main' ? [{ id: 'main', name: mainName(live.code.lang), lang: live.code.lang || 'cpp', text: live.code.text }] : []), ...(live.codeFiles || []).filter((f) => f.id !== runId)];
  // Prebuilt robots count as the parts they are made of (board, driver, motors, sensors, battery).
  Object.assign(base, expandRobots(base));
  for (const p of Object.values(base.parts)) delete p.props?.slots;
  // Leave out parts that connect to nothing: no wire and no shared net with another part.
  const dropped = [];
  for (let pass = 0; pass < 3; pass++) {
    const w = new World({ state: base });
    const net = (pid, pin) => w.netlist.netOf.get(nodeKey(pid, pin));
    const members = new Map();
    for (const p of Object.values(base.parts)) {
      if (BOARDLESS.test(p.type)) continue;
      for (const q of partPins(p.type).list) { const n = net(p.id, q.id); if (n === undefined) continue; if (!members.has(n)) members.set(n, new Set()); members.get(n).add(p.id); }
    }
    const used = (p) => partPins(p.type).list.some((q) => { const m = members.get(net(p.id, q.id)); return m && m.size > 1; });
    let changed = false;
    for (const p of Object.values(base.parts)) {
      const def = partDef(p.type);
      if (!def || BOARDLESS.test(p.type) || def.category === 'Instruments') continue;
      if (!used(p)) { dropped.push(displayName(p)); delete base.parts[p.id]; changed = true; }
    }
    // Breadboards that no longer hold or connect anything, and wires to removed parts.
    for (const [id, wr] of Object.entries(base.wires)) if (!base.parts[wr.a.part] || !base.parts[wr.b.part]) { delete base.wires[id]; changed = true; }
    for (const p of Object.values(base.parts)) {
      if (!BOARDLESS.test(p.type)) continue;
      const holds = [...w.baseOf.entries()].some(([pid, b]) => b === p.id && base.parts[pid]);
      const wired = Object.values(base.wires).some((wr) => wr.a.part === p.id || wr.b.part === p.id);
      if (!holds && !wired) { dropped.push(displayName(p)); delete base.parts[p.id]; changed = true; }
    }
    if (!changed) break;
  }
  const store = { state: base, subscribe() {} };
  const world = new World(store);
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:1400px;height:900px;';
  document.body.append(host);
  const schematic = createSchematic({ host, store, world });
  const same = JSON.stringify(live.parts) === JSON.stringify(fb ? fb.parts : live.parts) && JSON.stringify(live.wires) === JSON.stringify(fb ? fb.wires : live.wires);
  return {
    store, world, schematic,
    info: { fromRun: !!fb, at: fb?.at || null, dropped, matchesBench: same && !dropped.length },
    cleanup: () => host.remove(),
  };
}
export const sourceNote = (info) => (info.fromRun
  ? `Based on your last successful run (${new Date(info.at).toLocaleString()}).`
  : 'No successful run yet: this shows the current bench. Run the circuit without errors (then Stop) to lock in the final build.');

// ---------------------------------------------------------------- bill of materials
/** Parts grouped by part + value, with designators and prices (USD). Tools (instruments) listed apart. */
export function billOfMaterials({ store, schematic }) {
  const { parts, wires } = store.state;
  const des = new Map((schematic.model().items || []).map((it) => [it.p.id, it.des]));
  const groups = new Map();
  const bb = Object.values(parts).filter((p) => BOARDLESS.test(p.type));
  bb.forEach((p, i) => des.set(p.id, `BB${i + 1}`));
  for (const p of Object.values(parts)) {
    const def = partDef(p.type);
    if (!def) continue;
    const value = def.mcu || BOARDLESS.test(p.type) ? '' : (def.value?.(p.props) ?? def.summary?.(p.props) ?? '');
    const key = `${p.type}|${value}`;
    if (!groups.has(key)) {
      const pr = priceOf(p.type);
      groups.set(key, { type: p.type, name: def.name, value, refs: [], qty: 0, unit: pr.usd, note: pr.note, tool: pr.tool, footprint: safe(() => footprintOf(p.type, p.props)) || '' });
    }
    const g = groups.get(key);
    g.qty++;
    if (des.get(p.id)) g.refs.push(des.get(p.id));
  }
  const rows = [...groups.values()].sort((a, b) => (a.tool - b.tool) || order(a) - order(b) || a.name.localeCompare(b.name));
  const nWires = Object.keys(wires).length;
  if (nWires) rows.push({ type: 'jumper-wire', name: 'Jumper wires (Dupont, 20 cm)', value: wireMix(wires, parts), refs: [], qty: nWires, unit: WIRE_USD, note: 'sold in packs of 40–120', tool: false, footprint: '' });
  for (const r of rows) r.total = r.qty * r.unit;
  const total = rows.filter((r) => !r.tool).reduce((s, r) => s + r.total, 0);
  return { rows, total, des };
}
const order = (r) => { const d = partDef(r.type); return d?.mcu ? 0 : BOARDLESS.test(r.type) ? 1 : r.type === 'jumper-wire' ? 9 : 2; };
function wireMix(wires, parts) {
  const ends = { MM: 0, MF: 0, FF: 0 };
  for (const w of Object.values(wires)) {
    const kind = (e) => { const p = parts[e.part]; const pin = p && partPins(p.type).list.find((q) => q.id === e.pin); return pin?.kind === 'terminal' ? 'F' : 'M'; };
    const k = w.ends || [kind(w.a), kind(w.b)].sort().reverse().join('');
    const key = k === 'FM' ? 'MF' : k;
    if (key in ends) ends[key]++;
  }
  return Object.entries(ends).filter(([, n]) => n).map(([k, n]) => `${n}× ${k[0]}-${k[1]}`).join(', ');
}
const safe = (f) => { try { return f(); } catch { return ''; } };

export function bomCsv(bom, cur = 'USD') {
  const c = CURRENCIES[cur];
  const cell = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
  const out = [['Item', 'Qty', 'References', 'Part', 'Value', 'Footprint', `Unit price (${cur})`, `Total (${cur})`, 'Note'].map(cell).join(',')];
  bom.rows.forEach((r, i) => out.push([i + 1, r.qty, r.refs.join(' '), r.name, r.value, r.footprint, (r.unit * c.rate).toFixed(2), (r.total * c.rate).toFixed(2), r.tool ? 'tool, not in total' : r.note].map(cell).join(',')));
  out.push(['', '', '', 'TOTAL (parts, estimate)', '', '', '', (bom.total * c.rate).toFixed(2), ''].map(cell).join(','));
  return `﻿${out.join('\r\n')}`;   // byte-order mark: Excel then reads Ω, € and ₹ correctly
}

// ---------------------------------------------------------------- step-by-step wiring guide
export function wiringGuide({ store, world, schematic, bom, cur = 'USD', fileNames, info: ctx_info = null }) {
  const { parts, wires } = store.state;
  const desc = world.circuitDescription();
  const model = schematic.model();
  const item = new Map(model.items.map((it) => [it.p.id, it]));
  const des = bom.des;
  const board = desc.board;
  const bbs = Object.values(parts).filter((p) => BOARDLESS.test(p.type));
  const L = [];
  const line = (s = '') => L.push(s);
  const rule = (t) => { line(); line(t.toUpperCase()); line('='.repeat(t.length)); };

  const partRef = (p) => `${des.get(p.id) || ''}${des.get(p.id) ? ' ' : ''}${displayName(p)}`.trim();
  const holeName = (bbId, h) => {
    const multi = bbs.length > 1 ? `${des.get(bbId)} ` : '';
    let m = /^(?:U(\d+)\.)?([a-j])(\d+)$/.exec(h);
    if (m) return `breadboard ${multi}${m[1] ? `block ${m[1]} ` : ''}hole ${m[2]}${m[3]}`;
    m = /^(?:U(\d+)\.)?([tb])([pn])(\d+)$/.exec(h);
    if (m) return `breadboard ${multi}${m[1] ? `block ${m[1]} ` : ''}${m[2] === 't' ? 'top' : 'bottom'} ${m[3] === 'p' ? '+ (red)' : '− (blue)'} rail, hole ${m[4]}`;
    return `breadboard ${multi}hole ${h}`;
  };
  const pinName = (p, pinId) => {
    const pin = partPins(p.type).list.find((q) => q.id === pinId);
    const label = pin?.label && pin.label !== pinId ? ` (${pin.label})` : '';
    return `${pinId}${label}`;
  };
  const endName = (e) => {
    const p = parts[e.part];
    if (!p) return '?';
    if (BOARDLESS.test(p.type)) return holeName(p.id, e.pin);
    if (partDef(p.type).mcu) return `${displayName(p)} pin ${pinName(p, e.pin)}`;
    return `${partRef(p)} pin ${pinName(p, e.pin)}`;
  };
  const netOf = (part, pin) => world.netlist?.netOf.get(nodeKey(part, pin));
  const joins = (part, pin, skip) => {
    const n = model.nets.get(netOf(part, pin));
    if (!n) return '';
    const who = n.nodes.filter((x) => !skip.has(`${x.part}:${x.pin}`) && !/^ICSP/i.test(x.pin)).map((x) => `${item.get(x.part)?.des || ''} ${x.label.split(' (')[0]}`.trim());
    return who.length ? ` — this joins ${!/^N[0-9]+$/.test(n.name) ? `net ${n.name}: ` : ''}${[...new Set(who)].slice(0, 6).join(', ')}` : '';
  };

  // Header
  line(`${store.state.name || 'OpenBench circuit'} — build guide`);
  line(`Made with OpenBench on ${new Date().toLocaleDateString()}. Board: ${board?.name || 'none'}.`);
  if (ctx_info) {
    line(sourceNote(ctx_info));
    if (ctx_info.dropped.length) line(`Not connected in that circuit, so left out: ${ctx_info.dropped.join(', ')}.`);
  }
  line('Follow the steps in order. Unplug the power (USB) while you place parts and wires.');

  // 1. Parts
  rule('1. Parts you need');
  for (const r of bom.rows.filter((x) => !x.tool)) {
    line(`  [ ] ${String(r.qty).padStart(3)} × ${r.name}${r.value ? ` — ${r.value}` : ''}${r.refs.length ? `   (${r.refs.join(', ')})` : ''}   ${money(r.unit, cur)} each = ${money(r.total, cur)}`);
  }
  line(`  Estimated total: ${money(bom.total, cur)}  (typical single-unit retail prices, 2026; real prices vary by shop and country)`);
  const tools = bom.rows.filter((x) => x.tool);
  line();
  line('Tools and extras:');
  line(`  - USB cable for the ${board?.name || 'board'} and a computer with ${board && board.langs?.[0] === 'python' && !/^rpi4|bcm/.test(board.mcu) ? 'Thonny (MicroPython)' : /bcm2711/.test(board?.mcu || '') ? 'Raspberry Pi OS (Python 3)' : 'the Arduino IDE (free, arduino.cc)'}`);
  line('  - Wire cutter / stripper and a small screwdriver (screw terminals), optional multimeter');
  for (const t of tools) line(`  - ${t.name} (bench tool, about ${money(t.unit, cur)}, not counted in the total)`);

  // 2. Place parts
  rule('2. Place the parts');
  let step = 0;
  const placeLines = [];
  for (const p of Object.values(parts)) {
    const def = partDef(p.type);
    if (!def || BOARDLESS.test(p.type) || def.category === 'Instruments') continue;
    const legs = partPins(p.type).list.map((q) => [q, world.leadIn.get(nodeKey(p.id, q.id))]).filter(([, s]) => s);
    if (def.mcu) { placeLines.push(`Put the ${displayName(p)} next to the breadboard.`); continue; }
    if (legs.length) {
      const bbId = legs[0][1].split(':')[0];
      placeLines.push(`Insert ${partRef(p)}${def.value ? ` (${def.value(p.props)})` : ''}: ${legs.map(([q, s]) => `${q.label?.split(' (')[0] || q.id} → ${holeName(bbId, s.split(':')[1]).replace(/^breadboard /, '')}`).join('; ')}.${polarity(p)}`);
    } else {
      placeLines.push(`Place ${partRef(p)} on the bench; it connects with jumper wires (female ends onto its pins).`);
    }
  }
  for (const s of placeLines) line(`  ${++step}. ${s}`);
  if (bbs.length) { line(); line('  Breadboard reminder: holes a–e of one numbered column are connected, f–j of the same column are connected;'); line('  the long + and − rails run along the edges (on some boards they are split in the middle).'); }

  // 3. Wires
  rule('3. Connect the wires');
  const wl = Object.values(wires);
  if (!wl.length) line('  (no wires)');
  wl.forEach((w, i) => {
    const skip = new Set([`${w.a.part}:${w.a.pin}`, `${w.b.part}:${w.b.pin}`]);
    const target = [w.a, w.b].find((e) => parts[e.part] && !BOARDLESS.test(parts[e.part].type) && !partDef(parts[e.part].type).mcu) || w.b;
    line(`  W${i + 1}. ${cap(w.color || 'jumper')} wire: ${endName(w.a)}  →  ${endName(w.b)}${joins(target.part, target.pin, skip)}`);
  });

  // 4. Connection checklist (nets)
  rule('4. Check every connection');
  line('  Tick each line with a multimeter (continuity) or by following the wires. Each line is one electrical node.');
  let k = 0;
  for (const n of model.nets.values()) {
    // Only nodes that join different parts (a board's own internal links, e.g. D13 = ICSP SCK, are not wiring).
    const nodes = n.nodes.filter((x) => !/^ICSP/i.test(x.pin));
    if (new Set(nodes.map((x) => x.part)).size < 2) continue;
    const who = [...new Set(nodes.map((x) => `${item.get(x.part)?.des || ''} ${x.label.split(' (')[0].split(' / ')[0]}`.trim()))];
    const name = /^N[0-9]+$/.test(n.name) ? `node ${k + 1}` : n.name;
    line(`  [ ] ${String(++k).padStart(2)}. ${name.padEnd(7)} ${who.join('  ↔  ')}`);
  }
  if (!k) line('  (nothing connected yet)');

  // 5. Power and code
  rule('5. Power up and upload the code');
  const lang = store.state.code.lang || 'cpp';
  const pi = /bcm2711/.test(board?.mcu || '');
  if (!board) line('  Add a microcontroller board to run code.');
  else if (lang === 'python' && pi) {
    line(`  1. Copy ${fileNames.code} to the Raspberry Pi.`);
    line(`  2. Run it in a terminal:  python3 ${fileNames.code.split('/').pop()}`);
  } else if (lang === 'python') {
    line('  1. Install MicroPython on the board (Thonny: Tools → Options → Interpreter → Install MicroPython).');
    line(`  2. Open ${fileNames.code} in Thonny, then File → Save as… → "Raspberry Pi Pico / MicroPython device" as main.py.`);
    line('  3. Press Run (it also runs by itself at every power-up).');
  } else if (pi) {
    line(`  1. On the Raspberry Pi: sudo apt install wiringpi (or the WiringPi from github.com/WiringPi), then`);
    line(`  2. g++ -o app ${fileNames.code.split('/').pop()} -lwiringPi && ./app`);
  } else {
    line(`  1. Open ${fileNames.code} in the Arduino IDE (keep it inside its folder of the same name).`);
    line(`  2. Tools → Board → ${board.name.replace(/\s*\(.*\)$/, '')}; Tools → Port → the board's USB port.`);
    line('  3. Install any library named in the #include lines (Sketch → Include Library → Manage Libraries).');
    line('  4. Click Upload (→). Open Tools → Serial Monitor at 9600 baud to see the readings.');
  }
  line('  Then plug in the USB cable / power and watch the circuit work as it did in OpenBench.');

  // 6. Checks
  const checks = runChecks(desc);
  rule('6. Circuit checks');
  if (!checks.length) line('  No problems found by the OpenBench circuit checks.');
  for (const c of checks) {
    line(`  ${c.level === 'error' ? 'ERROR' : c.level === 'warning' ? 'WARNING' : 'TIP'}: ${c.title}`);
    if (c.detail) line(`     ${c.detail}`);
    (c.steps || []).forEach((s, i) => line(`     ${i + 1}) ${s}`));
  }
  line();
  line('Prices are planning estimates (typical single-unit retail, 2026), not quotes.');
  return L.join('\r\n');
}
function polarity(p) {
  if (p.type === 'led' || /^led-/.test(p.type)) return ' Long leg = anode (+), flat side = cathode (−).';
  if (p.type === 'cap-electrolytic') return ' The striped side is − (negative).';
  if (/^diode|^zener/.test(p.type)) return ' The band marks the cathode.';
  if (/^buzzer/.test(p.type)) return ' The + is printed on top (longer leg).';
  return '';
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- zip (store method, no compression)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zip(files) {
  const enc = new TextEncoder();
  const chunks = [], central = [];
  let offset = 0;
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x0800, true); head.setUint16(8, 0, true);
    head.setUint16(10, time, true); head.setUint16(12, date, true); head.setUint32(14, crc, true);
    head.setUint32(18, data.length, true); head.setUint32(22, data.length, true); head.setUint16(26, name.length, true); head.setUint16(28, 0, true);
    chunks.push(new Uint8Array(head.buffer), name, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true); cen.setUint16(10, 0, true);
    cen.setUint16(12, time, true); cen.setUint16(14, date, true); cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cenSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
const dataUrlBytes = (url) => { const b = atob(url.split(',')[1]); const out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; };

/** Build and download the kit. */
export async function downloadBuildKit(ctx) {
  const { sceneView, view, Box3, cur = 'USD' } = ctx;
  const fin = finalBuild(ctx);
  try {
    return await writeKit({ ...ctx, ...fin, sceneView, view, Box3, cur });
  } finally { fin.cleanup(); }
}
async function writeKit(ctx) {
  const { store, world, schematic, sceneView, view, Box3, cur, info } = ctx;
  const slug = (store.state.name || 'circuit').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'circuit';
  const root = `${slug}-build-kit`;
  const lang = store.state.code.lang || 'cpp';
  const pi = /bcm2711/.test(world.circuitDescription().board?.mcu || '');
  const codeName = lang === 'python' ? 'code/main.py' : pi ? 'code/main.cpp' : `code/${slug}/${slug}.ino`;
  const bom = billOfMaterials(ctx);
  const guide = wiringGuide({ store, world, schematic, bom, cur, info, fileNames: { code: codeName } });
  let png = null;
  // The bench picture only when the bench shows exactly the final build.
  if (info.matchesBench) try { png = dataUrlBytes(await sceneView.snapshot(1600, 1000, { box: new Box3().setFromObject(view.root), type: 'image/png' })); } catch { /* no image */ }
  const files = [
    { name: `${root}/README.txt`, data: readme(store, codeName, slug, png) },
    { name: `${root}/wiring-guide.txt`, data: guide },
    { name: `${root}/parts-list.csv`, data: bomCsv(bom, cur) },
    { name: `${root}/schematic.svg`, data: schematic.svgText() },
    { name: `${root}/breadboard.svg`, data: diagramFile(store.state, world) },
    { name: `${root}/${slug}.net`, data: schematic.netlist() },
    { name: `${root}/${codeName}`, data: store.state.code.text || '' },
    { name: `${root}/${slug}.openbench.json`, data: JSON.stringify(store.state, null, 2) },
    ...(store.state.codeFiles || []).map((f) => ({ name: `${root}/code/more/${f.name}`, data: f.text })),
  ];
  if (png) files.splice(4, 0, { name: `${root}/bench.png`, data: png });
  const blob = zip(files);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${root}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return files.map((f) => f.name);
}
function readme(store, codeName, slug, png) {
  return [
    `${store.state.name || 'OpenBench circuit'} — build kit`,
    '',
    'Start with wiring-guide.txt: it lists every part with its price, then tells you step by step where each',
    'part goes and where each wire runs, a checklist of every connection, and how to upload the code.',
    '',
    'Files:',
    '  wiring-guide.txt        Parts with prices + numbered build steps + connection checklist + circuit checks',
    '  parts-list.csv          Bill of materials with prices (opens in Excel / Google Sheets)',
    '  schematic.svg           Circuit diagram (open in a web browser, print it)',
    '  breadboard.svg          Breadboard view: where every part and jumper wire goes',
    png ? '  bench.png               Picture of the finished breadboard' : null,
    `  ${slug}.net`.padEnd(26) + 'KiCad netlist with footprints, for designing a PCB',
    `  ${codeName}`.padEnd(26) + 'The program for the board',
    `  ${slug}.openbench.json`.padEnd(26) + 'The OpenBench project (File → Open project file)',
    '',
    'Prices are planning estimates (typical single-unit retail, 2026), not quotes.',
  ].filter((x) => x !== null).join('\r\n');
}

// The Parts & cost window is the React component in PartsWindow.tsx.
