// OpenBench web server: the home page, login / sign-up, profile and the builder (static files from dist/),
// plus the JSON API that keeps accounts and projects in PostgreSQL.
//   npm run db:setup   (once: creates the database and tables)
//   npm start          (http://localhost:3000)
import express from 'express';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { makePool, dbHelp } from './db/pool.js';
import { loadUser, sameOrigin } from './auth.js';
import authRoutes from './routes/auth.js';
import meRoutes from './routes/me.js';
import projectRoutes from './routes/projects.js';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '6mb' }));
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    next();
  });
  // One address per page: /login/ -> /login (relative asset paths then always resolve to /assets/...).
  app.use((req, res, next) => {
    if (req.method === 'GET' && req.path.length > 1 && req.path.endsWith('/') && !req.path.startsWith('/api/')) {
      const q = req.originalUrl.slice(req.path.length);
      return res.redirect(301, req.path.replace(/\/+$/, '') + q);
    }
    next();
  });
  app.use(loadUser(db));
  app.use('/api', sameOrigin);
  app.use('/api/auth', authRoutes(db));
  app.use('/api/me', meRoutes(db));
  app.use('/api/projects', projectRoutes(db));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // Pages. The builder and profile need a session; the others redirect a signed-in user onwards.
  const page = (file) => (req, res) => res.sendFile(file, { root: DIST, headers: { 'Cache-Control': 'no-cache' } });
  const toLogin = (req, res) => res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  app.get('/', page('home.html'));
  app.get('/login', (req, res, next) => (req.user ? res.redirect('/profile') : next()), page('login.html'));
  app.get('/signup', (req, res, next) => (req.user ? res.redirect('/profile') : next()), page('signup.html'));
  app.get('/profile', (req, res, next) => (req.user ? next() : toLogin(req, res)), page('profile.html'));
  app.get('/app', (req, res, next) => (req.user ? next() : toLogin(req, res)), page('app.html'));
  app.use('/assets', express.static(join(DIST, 'assets'), { maxAge: '1h' }));

  app.use((err, req, res, next) => {   // eslint-disable-line no-unused-vars
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Project is too large (over 5 MB).' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON.' });
    console.error('[server]', err);
    const dbDown = /ECONNREFUSED|password|SASL|authentication|does not exist/i.test(err.message);
    res.status(dbDown ? 503 : 500).json({ error: dbDown ? 'The database is not ready yet. Check the server window for how to fix it.' : 'Server error.' });
  });
  return app;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const db = makePool();
  db.query('SELECT 1 FROM users LIMIT 1')
    .then(() => console.log('[server] database ready'))
    .catch((e) => console.error(`[server] database not ready: ${dbHelp(e)}
         Pages still load; log in and projects work once the database is ready.`));
  const port = Number(process.env.PORT) || 3000;
  const server = createApp(db).listen(port, '127.0.0.1', () => console.log(`[server] OpenBench on http://localhost:${port}`));
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.error(`[server] Port ${port} is already in use. OpenBench may already be running: open http://localhost:${port}.\n`
        + '         Otherwise close the program using that port, or set another PORT in .env (for example PORT=3001).');
    } else console.error(`[server] could not start: ${e.message}`);
    process.exit(1);
  });
}
