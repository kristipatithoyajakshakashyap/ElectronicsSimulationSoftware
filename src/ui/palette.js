// Left "Parts" panel: search (every part number), category chips with counts, and a card grid with
// rendered thumbnails (drawn when the card scrolls into view). Click a card to place the part, or drag it onto the bench.
import { PARTS, CATEGORIES, partPins, VARIANT_COUNT } from '../parts/registry.ts';
import { createThumbnailer } from '../render/thumbnails.js';
import { icon } from './icons.js';
import { searchEntries } from './search.js';

const RECENT_KEY = 'openbench.recent';

function loadRecent() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; }
}
function saveRecent(list) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* storage unavailable */ }
}

export function buildPartsPanel(el, { onPick, onDragStart }) {
  el.innerHTML = `
    <div class="panel-head">${icon('apps', 15)}<span>Parts</span><span class="sp"></span></div>
    <div class="parts-search">${icon('search', 15)}<input type="search" placeholder="Search parts or part numbers (2N3904, 74HC…)" aria-label="Search parts"></div>
    <div class="chips"></div>
    <div class="parts-count"></div>
    <div class="cards"></div>`;
  const search = el.querySelector('input');
  const chips = el.querySelector('.chips');
  const cards = el.querySelector('.cards');
  const count = el.querySelector('.parts-count');
  const all = Object.values(PARTS).filter((d) => !d.hidden);
  let category = 'All';
  let recent = loadRecent();
  const thumbs = createThumbnailer();

  const entries = searchEntries;
  const matchCount = (list, q) => (q ? new Set(entries(list, q).map((e) => e.d)).size : list.length);

  function renderChips() {
    const q = search.value.trim().toLowerCase();
    const cats = [['All', all], ['Recent', recent.map((t) => PARTS[t]).filter(Boolean)], ...CATEGORIES.map((c) => [c, all.filter((d) => d.category === c)])];
    chips.replaceChildren(...cats.filter(([c, list]) => c === 'All' || list.length).map(([c, list]) => {
      const b = document.createElement('button');
      b.className = `chip-cat${c === category ? ' on' : ''}`;
      b.innerHTML = `${c}<span>${matchCount(list, q)}</span>`;
      b.addEventListener('click', () => { category = c; render(); cards.scrollTop = 0; });
      return b;
    }));
  }

  // Thumbnails render one at a time when the browser is idle, so the bench itself appears first.
  const queue = [];
  let pumping = false;
  const idle = (fn) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 400 }) : setTimeout(fn, 30));
  function pump() {
    if (pumping) return;
    pumping = true;
    idle(function step() {
      const card = queue.shift();
      if (card?.isConnected) loadThumb(card);
      if (queue.length) idle(step); else pumping = false;
    });
  }
  const observer = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((items) => {
    for (const it of items) {
      if (!it.isIntersecting) continue;
      observer.unobserve(it.target);
      queue.push(it.target);
    }
    pump();
  }, { root: cards, rootMargin: '200px' }) : null;

  function loadThumb(card) {
    const d = PARTS[card.dataset.type];
    const v = card.dataset.variant ? d.variants.find((x) => x.id === card.dataset.variant) : null;
    // Variants that only change electrical values share the model's picture; marked parts get their own.
    const key = v && d.modelProps ? `${d.type}:${v.id}` : d.type;
    const box = card.querySelector('.thumb');
    const cachedUrl = thumbs.cached(key);
    if (cachedUrl) { box.classList.remove('loading'); box.style.backgroundImage = `url(${cachedUrl})`; return; }
    thumbs.get(d, v ? { ...d.defaults, ...v.props } : null, key).then((url) => {
      box.classList.remove('loading');
      box.style.backgroundImage = `url(${url})`;
    }, () => { /* WebGL unavailable for thumbnails: keep the placeholder */ });
  }

  function render() {
    renderChips();
    const q = search.value.trim().toLowerCase();
    let list = category === 'All' ? all : category === 'Recent' ? recent.map((t) => PARTS[t]).filter(Boolean) : all.filter((d) => d.category === category);
    const items = entries(list, q);
    if (q) list = [...new Set(items.map((e) => e.d))];
    const pn = list.reduce((n, d) => n + Math.max(1, d.variants?.length || 0), 0);
    count.textContent = q ? `${items.length} results for “${search.value.trim()}”` : `${list.length} models · ${pn.toLocaleString()} part numbers`;
    cards.replaceChildren(...items.slice(0, 600).map(({ d, v }) => {
      const b = document.createElement('button');
      b.className = 'card';
      b.dataset.type = d.type;
      if (v) b.dataset.variant = v.id;
      const title = v ? v.name : d.name;
      b.title = `${title} (${partPins(d.type).list.length} pins)\n${d.description}\nClick to place, or drag onto the bench.`;
      const nv = !v && d.variants?.length > 1 ? `<span class="badge pn">${d.variants.length} part no.</span>` : '';
      b.innerHTML = `<div class="thumb loading"></div>
        <div class="name">${title}</div>
        <div class="meta"><span class="badge${d.simulated ? ' sim' : ''}">${d.simulated ? 'SIMULATED' : '3D ONLY'}</span>${nv}</div>`;
      b.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const start = { x: e.clientX, y: e.clientY };
        const props = v ? { ...structuredClone(d.defaults), ...v.props } : null;
        const move = (ev) => {
          if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 8) {
            cleanup();
            remember(d.type);
            onDragStart(d.type, ev, props);
          }
        };
        const up = () => { cleanup(); remember(d.type); onPick(d.type, props); };
        const cleanup = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
      if (observer) observer.observe(b); else loadThumb(b);
      return b;
    }));
  }

  function remember(type) {
    recent = [type, ...recent.filter((t) => t !== type)].slice(0, 8);
    saveRecent(recent);
  }

  search.addEventListener('input', render);
  render();
  void VARIANT_COUNT;
  return { focusSearch: () => { search.focus(); search.select(); }, search: (q) => { search.value = q; render(); } };
}
