// Center "Tool bar": a big mode button plus a tabbed ribbon of grouped commands.
import { icon } from './icons.js';

/**
 * tabs: [{ id, label, groups: [{ label, items: [{ id, label, icon, title, run, enabled?(), active?() }] }] }]
 * A dropdown item: { type: 'select', label, title, options: [{ value, label }], value(), set(value) }.
 */
export function buildRibbon(el, { tabs, mode }) {
  el.innerHTML = `
    <div class="panel-head">${icon('layers', 15)}<span>Tool bar</span><span class="sp"></span></div>
    <div class="ribbon-wrap">
      <button class="mode-big" title="Switch between building (select/move) and wiring (W)"></button>
      <div class="ribbon-main"><div class="ribbon-tabs"></div><div class="ribbon"></div></div>
    </div>`;
  const big = el.querySelector('.mode-big');
  const tabsEl = el.querySelector('.ribbon-tabs');
  const ribbon = el.querySelector('.ribbon');
  let current = tabs[0].id;
  const buttons = [];

  big.addEventListener('click', () => mode.toggle());

  function render() {
    tabsEl.replaceChildren(...tabs.map((t) => {
      const b = document.createElement('button');
      b.className = `rtab${t.id === current ? ' on' : ''}`;
      b.textContent = t.label;
      b.addEventListener('click', () => { current = t.id; render(); });
      return b;
    }));
    buttons.length = 0;
    const tab = tabs.find((t) => t.id === current);
    ribbon.replaceChildren(...tab.groups.map((g) => {
      const group = document.createElement('div');
      group.className = 'rgroup';
      const items = document.createElement('div');
      items.className = 'rgroup-items';
      for (const it of g.items) {
        if (it.type === 'select') {
          const wrap = document.createElement('label');
          wrap.className = 'rsel';
          wrap.title = it.title || it.label;
          const sel = document.createElement('select');
          for (const o of it.options) { const op = document.createElement('option'); op.value = o.value; op.textContent = o.label; sel.append(op); }
          sel.addEventListener('change', () => { it.set(sel.value); update(); });
          const cap = document.createElement('span');
          cap.textContent = it.label;
          wrap.append(cap, sel);
          // Consecutive dropdowns share one column to keep the ribbon compact.
          let col = items.lastElementChild;
          if (!col?.classList.contains('rsel-col')) { col = document.createElement('div'); col.className = 'rsel-col'; items.append(col); }
          col.append(wrap);
          buttons.push({ sel, it });
          continue;
        }
        const b = document.createElement('button');
        b.className = 'rbtn';
        b.title = it.title || it.label;
        b.innerHTML = `${icon(it.icon, 20)}<span>${it.label}</span>`;
        b.addEventListener('click', () => { it.run(); update(); });
        items.append(b);
        buttons.push({ b, it });
      }
      const label = document.createElement('div');
      label.className = 'rgroup-label';
      label.textContent = g.label;
      group.append(items, label);
      return group;
    }));
    update();
  }

  function update() {
    const m = mode.get();
    big.innerHTML = m === 'wire' ? `${icon('wire', 26)}<span>WIRE</span>` : `${icon('cube', 26)}<span>BUILD</span>`;
    big.classList.toggle('wire', m === 'wire');
    for (const { b, sel, it } of buttons) {
      if (sel) { sel.value = it.value(); continue; }
      b.disabled = it.enabled ? !it.enabled() : false;
      b.classList.toggle('on', !!it.active?.());
    }
  }

  render();
  return { update };
}
