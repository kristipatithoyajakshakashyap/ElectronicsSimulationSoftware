// Web server API against a real PostgreSQL test database (openbench_test, created on demand).
// Skipped when .env is missing or PostgreSQL does not answer.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

let base = null, server = null, pool = null, skip = null;

before(async () => {
  if (!process.env.PGPORT) {
    try { process.loadEnvFile('.env'); } catch { skip = 'no .env (copy .env.example and set PGPASSWORD)'; return; }
  }
  try {
    const { setupDatabase } = await import('../server/db/setup.js');
    const { makePool } = await import('../server/db/pool.js');
    const { createApp } = await import('../server/index.js');
    const log = console.log; console.log = () => {};
    try { await setupDatabase('openbench_test'); } finally { console.log = log; }
    pool = makePool('openbench_test');
    await pool.query('TRUNCATE users RESTART IDENTITY CASCADE');
    server = createApp(pool).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
  } catch (e) { skip = `PostgreSQL unavailable: ${e.message}`; }
});
after(async () => { server?.close(); await pool?.end(); });

/** A tiny client with its own cookie jar. */
function client() {
  let cookie = '';
  return async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: 'manual',
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = /ob_session=([^;]*)/.exec(set)[1] ? `ob_session=${/ob_session=([^;]*)/.exec(set)[1]}` : '';
    let data = null;
    try { data = await res.json(); } catch { /* not JSON */ }
    return { status: res.status, data, location: res.headers.get('location') };
  };
}
const project = (name = 'Test') => ({ version: 1, name, nextId: 1, parts: { p1: { id: 'p1', type: 'led', x: 0, z: 0, rot: 0, props: {} } }, wires: {}, code: { text: '', auto: true } });

test('accounts: sign up, log in, wrong password, session required', async (t) => {
  if (skip) return t.skip(skip);
  const a = client();
  assert.equal((await a('GET', '/api/me')).status, 401);
  assert.equal((await a('POST', '/api/auth/signup', { name: 'Ada', email: 'ADA@example.com', password: 'short' })).status, 400);
  assert.equal((await a('POST', '/api/auth/signup', { name: 'Ada', email: 'ada@example.com', password: 'correct horse' })).status, 201);
  const me = await a('GET', '/api/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.email, 'ada@example.com');
  assert.ok(me.data.avatar.seed, 'random avatar given at sign-up');
  assert.equal((await a('POST', '/api/auth/signup', { name: 'Ada 2', email: 'ada@example.com', password: 'another one' })).status, 409);
  await a('POST', '/api/auth/logout', {});
  assert.equal((await a('GET', '/api/me')).status, 401);
  assert.equal((await a('POST', '/api/auth/login', { email: 'ada@example.com', password: 'wrong password' })).status, 401);
  assert.equal((await a('POST', '/api/auth/login', { email: 'nobody@example.com', password: 'wrong password' })).status, 401);
  assert.equal((await a('POST', '/api/auth/login', { email: 'Ada@Example.com', password: 'correct horse' })).status, 200);
  assert.equal((await a('GET', '/api/me')).status, 200);
});

test('pages: builder and profile need a login', async (t) => {
  if (skip) return t.skip(skip);
  const a = client();
  const r = await a('GET', '/app?project=x');
  assert.equal(r.status, 302);
  assert.equal(r.location, '/login?next=%2Fapp%3Fproject%3Dx');
  assert.equal((await a('GET', '/profile')).status, 302);
  assert.equal((await a('GET', '/')).status, 200);
});

test('projects: create, list, rename, save, duplicate, delete; private to their owner', async (t) => {
  if (skip) return t.skip(skip);
  const a = client(), b = client();
  await a('POST', '/api/auth/signup', { name: 'Owner', email: 'owner@example.com', password: 'password one' });
  await b('POST', '/api/auth/signup', { name: 'Other', email: 'other@example.com', password: 'password two' });
  assert.equal((await a('POST', '/api/projects', { data: { nope: 1 } })).status, 400);
  const c = await a('POST', '/api/projects', { data: project('Blink') });
  assert.equal(c.status, 201);
  const id = c.data.id;
  assert.equal((await a('GET', '/api/projects')).data.length, 1);
  assert.equal((await a('PUT', `/api/projects/${id}`, { name: 'Renamed' })).data.name, 'Renamed');
  const saved = project('Renamed');
  saved.parts.p2 = { id: 'p2', type: 'resistor', x: 5, z: 0, rot: 0, props: {} };
  await a('PUT', `/api/projects/${id}`, { data: saved });
  const got = await a('GET', `/api/projects/${id}`);
  assert.ok(got.data.data.parts.p2, 'saved project data comes back');
  assert.equal(got.data.data.name, 'Renamed');
  // Another user cannot see, change or delete it.
  assert.equal((await b('GET', `/api/projects/${id}`)).status, 404);
  assert.equal((await b('PUT', `/api/projects/${id}`, { name: 'Hacked' })).status, 404);
  assert.equal((await b('DELETE', `/api/projects/${id}`, {})).status, 404);
  assert.equal((await b('GET', '/api/projects')).data.length, 0);
  const dup = await a('POST', `/api/projects/${id}/duplicate`, {});
  assert.equal(dup.data.name, 'Renamed (copy)');
  assert.equal((await a('DELETE', `/api/projects/${id}`, {})).status, 200);
  assert.equal((await a('GET', '/api/projects')).data.length, 1);
});

test('settings: profile, prefs, password change ends other sessions, delete cascades', async (t) => {
  if (skip) return t.skip(skip);
  const a = client(), a2 = client();
  await a('POST', '/api/auth/signup', { name: 'Sam', email: 'sam@example.com', password: 'first pass' });
  await a2('POST', '/api/auth/login', { email: 'sam@example.com', password: 'first pass' });
  const p = await a('PATCH', '/api/me', { name: 'Sam Smith', avatar: { seed: 'abc123', palette: 3 }, prefs: { theme: 'dark', style: 'illustrated' } });
  assert.equal(p.data.name, 'Sam Smith');
  assert.equal(p.data.prefs.style, 'illustrated');
  assert.equal((await a('PATCH', '/api/me', { prefs: { theme: 'purple' } })).status, 400);
  assert.equal((await a('POST', '/api/me/password', { current: 'wrong', next: 'second pass' })).status, 400);
  assert.equal((await a('POST', '/api/me/password', { current: 'first pass', next: 'second pass' })).status, 200);
  assert.equal((await a('GET', '/api/me')).status, 200, 'this device stays signed in');
  assert.equal((await a2('GET', '/api/me')).status, 401, 'other devices are signed out');
  await a('POST', '/api/projects', { data: project() });
  assert.equal((await a('DELETE', '/api/me', { password: 'second pass', confirm: 'nope' })).status, 400);
  assert.equal((await a('DELETE', '/api/me', { password: 'second pass', confirm: 'DELETE' })).status, 200);
  const { rows } = await pool.query("SELECT count(*)::int AS n FROM projects p JOIN users u ON u.id = p.user_id WHERE u.email = 'sam@example.com'");
  assert.equal(rows[0].n, 0);
  assert.equal((await a('POST', '/api/auth/login', { email: 'sam@example.com', password: 'second pass' })).status, 401);
});

test('cross-site form posts are refused', async (t) => {
  if (skip) return t.skip(skip);
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'http://evil.example' }, body: 'email=a&password=b' });
  assert.equal(res.status, 403);
  const res2 = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'email=a&password=b' });
  assert.equal(res2.status, 415);
});
