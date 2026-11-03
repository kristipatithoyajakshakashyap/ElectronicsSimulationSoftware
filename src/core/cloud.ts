// Account mode (the builder served by the OpenBench server at /app): the signed-in user, their project
// loaded from and saved to PostgreSQL through the JSON API. Opened as a local file, none of this runs and the
// builder keeps its offline localStorage autosave.

import type { Store } from './store.ts';
import type { Project } from '../types.ts';

export const CLOUD = /^https?:$/.test(location.protocol);

/** API failure with the HTTP status (401 = signed out, 404 = not found …). */
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}
const statusOf = (e: unknown) => (e instanceof ApiError ? e.status : 0);
export type SaveState = 'pending' | 'saving' | 'saved' | 'error' | 'auth';

async function api(path: string, { method = 'GET', body }: { method?: string; body?: unknown } = {}): Promise<any> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  return data;
}

export const toLogin = () => { location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`; };

/** The signed-in user ({ name, email, avatar, prefs … }); sends the browser to the login page when there is none. */
export async function currentUser() {
  try { return await api('/me'); } catch (e) { if (statusOf(e) === 401) { toLogin(); return null; } throw e; }
}

export const getProject = (id: string) => api(`/projects/${encodeURIComponent(id)}`);
export const createProject = (data: Project, thumbnail?: string | null) => api('/projects', { method: 'POST', body: { data, name: data.name, thumbnail } });
export const logout = () => api('/auth/logout', { method: 'POST', body: {} });

let prefsTimer: ReturnType<typeof setTimeout> | undefined;
/** Remember the builder's appearance choices as the account's defaults (debounced). */
export function savePrefs(prefs: Record<string, unknown>) {
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => { api('/me', { method: 'PATCH', body: { prefs } }).catch(() => {}); }, 1200);
}

/**
 * Save every change of the project to the server: a debounced PUT of the whole project (1.5 s after the
 * last edit), a fresh thumbnail at most every 30 s, retries while the server is unreachable.
 * `status(state)` gets 'saving' | 'saved' | 'error' | 'auth'.
 */
export function cloudAutosave(store: Store, id: string, { status, thumbnail }: { status: (s: SaveState) => void; thumbnail?: () => Promise<string> }) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false, again = false, pending = false, lastThumb = 0;
  async function flush() {
    if (busy) { again = true; return; }
    busy = true;
    pending = false;
    status('saving');
    try {
      let thumb;
      if (thumbnail && Date.now() - lastThumb > 30e3) { thumb = await thumbnail(); lastThumb = Date.now(); }
      await api(`/projects/${id}`, { method: 'PUT', body: { data: store.state, thumbnail: thumb } });
      status('saved');
    } catch (e) {
      if (statusOf(e) === 401) { status('auth'); busy = false; return; }
      status('error');
      setTimeout(() => schedule(0), 5000);   // keep retrying until the server answers
    }
    busy = false;
    if (again) { again = false; schedule(0); }
  }
  function schedule(ms = 1500) { clearTimeout(timer); timer = setTimeout(flush, ms); }
  store.subscribe((reason) => { if (reason !== 'drag') { pending = true; status('pending'); schedule(); } });
  // Save before the tab closes (keepalive lets the request finish after unload).
  window.addEventListener('pagehide', () => {
    if (!pending) return;
    clearTimeout(timer);
    fetch(`/api/projects/${id}`, { method: 'PUT', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: store.state }) }).catch(() => {});
  });
  // A first thumbnail shortly after opening.
  setTimeout(() => { if (Date.now() - lastThumb > 30e3) flush(); }, 4000);
  return { flush };
}
