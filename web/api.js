// Tiny client for the OpenBench JSON API (same origin, session cookie), plus page safeguards shared by every
// web page: images that cannot load become a neat placeholder (never a broken-image icon), and a page
// opened straight from disk explains that it needs the server.

const PLACEHOLDER = '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 22V12M21 7l-9 5-9-5"/></svg><span>OpenBench 3D bench</span>';
function fallbackImage(img) {
  if (img.dataset.failed) return;
  img.dataset.failed = '1';
  const ph = document.createElement('div');
  ph.className = 'img-fallback';
  ph.setAttribute('role', 'img');
  ph.setAttribute('aria-label', img.alt || 'OpenBench');
  ph.style.aspectRatio = `${img.getAttribute('width') || 16} / ${img.getAttribute('height') || 9}`;
  ph.innerHTML = PLACEHOLDER;
  img.replaceWith(ph);
}
for (const img of document.images) {
  if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) fallbackImage(img);
  else img.addEventListener('error', () => fallbackImage(img), { once: true });
}
if (location.protocol === 'file:') {
  const bar = document.createElement('div');
  bar.className = 'file-notice';
  bar.innerHTML = 'This page needs the OpenBench server for accounts and projects. In the project folder run <code>npm start</code>, then open <a href="http://localhost:3000">http://localhost:3000</a>.';
  document.body.prepend(bar);
}

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** @param {string} path @param {{ method?: string, body?: unknown }} [opts] */
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status}).`);
  return data;
}

/** The signed-in user, or null. */
export async function me() {
  try { return await api('/me'); } catch (e) { if (e.status === 401) return null; throw e; }
}

export async function logout() {
  await api('/auth/logout', { method: 'POST', body: {} });
  location.href = '/';
}

/** Follow `?next=` only to a page on this site. */
export function nextUrl(fallback = '/profile') {
  const n = new URLSearchParams(location.search).get('next');
  return n && n.startsWith('/') && !n.startsWith('//') ? n : fallback;
}

export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
