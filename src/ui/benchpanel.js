// Bench settings panel (View > Bench): work-mat preset, colours, grid, rulers, angle guides, background.
// Every change applies live and is remembered with the other appearance settings.
import { MAT_PRESETS, benchSettings } from '../render/benchmat.js';

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null) el.append(c);
  return el;
};

export function createBenchPanel(host, { get, set, theme }) {
  const el = h('div', { class: 'bench-panel', hidden: true });
  host.append(el);

  function render() {
    const prefs = get();
    const s = benchSettings(prefs, theme());
    const upd = (patch) => { set({ ...get(), ...patch }); render(); };
    const color = (key, label) => h('label', { class: 'bp-row' }, h('span', {}, label),
      h('input', { type: 'color', value: s[key], oninput: (e) => set({ ...get(), [key]: e.target.value }) }));
    const check = (key, label) => h('label', { class: 'bp-row bp-check' }, h('input', { type: 'checkbox', checked: !!s[key], onchange: (e) => upd({ [key]: e.target.checked }) }), h('span', {}, label));
    const select = (key, label, options) => h('label', { class: 'bp-row' }, h('span', {}, label),
      h('select', { onchange: (e) => upd({ [key]: e.target.value }) }, options.map(([v, l]) => h('option', { value: v, selected: String(s[key]) === String(v) }, l))));
    el.replaceChildren(
      h('div', { class: 'bp-head' }, h('b', {}, 'Bench settings'), h('button', { class: 'bp-x', title: 'Close', onclick: () => api.close() }, '×')),
      h('label', { class: 'bp-row' }, h('span', {}, 'Work mat'),
        h('select', { onchange: (e) => { set({ preset: e.target.value, grid: get().grid, majorEvery: get().majorEvery, units: get().units }); render(); } },
          Object.entries(MAT_PRESETS).map(([k, p]) => h('option', { value: k, selected: k === s.preset }, p.label)))),
      h('div', { class: 'bp-sec' }, 'Colours'),
      color('mat', 'Mat colour'), color('line', 'Grid lines'), color('major', 'Major lines'), color('text', 'Ruler & text'), color('edge', 'Mat edge'), color('bg', 'Background'),
      h('div', { class: 'bp-sec' }, 'Grid'),
      check('showGrid', 'Show grid'),
      select('grid', 'Grid spacing', [[1.27, '1.27 mm (0.05")'], [2.54, '2.54 mm (0.1", breadboard pitch)'], [5, '5 mm'], [10, '10 mm (1 cm)']]),
      select('majorEvery', 'Major line every', [[2, '2 cells'], [4, '4 cells'], [5, '5 cells'], [10, '10 cells']]),
      h('div', { class: 'bp-sec' }, 'Markings'),
      check('rulers', 'Rulers along the edges'),
      select('units', 'Ruler units', [['mm', 'Centimetres / millimetres'], ['in', 'Inches']]),
      check('angles', '45° / 60° angle guides'),
      h('div', { class: 'bp-btns' },
        h('button', { class: 'btn', onclick: () => { set({ preset: s.preset }); render(); }, title: 'Keep the mat type, drop colour and grid changes' }, 'Reset colours'),
        h('button', { class: 'btn', onclick: () => { set({}); render(); } }, 'Default mat')),
    );
  }

  const api = {
    get open() { return !el.hidden; },
    toggle() { el.hidden = !el.hidden; if (!el.hidden) render(); },
    close() { el.hidden = true; },
    refresh() { if (!el.hidden) render(); },
  };
  return api;
}
