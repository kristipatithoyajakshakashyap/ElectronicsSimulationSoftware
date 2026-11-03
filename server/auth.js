// Sessions: a random 32-byte token in an httpOnly cookie; only its SHA-256 hash is stored in PostgreSQL,
// so a leaked database row cannot be replayed as a login.
import { randomBytes, createHash } from 'node:crypto';

export const COOKIE = 'ob_session';
const DAYS = Number(process.env.SESSION_DAYS) || 30;
const hash = (token) => createHash('sha256').update(token).digest('hex');

function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export async function startSession(db, res, userId) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + DAYS * 864e5);
  await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [hash(token), userId, expires]);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: false, expires, path: '/' });
  // Expired sessions are swept now and then.
  if (Math.random() < 0.05) db.query('DELETE FROM sessions WHERE expires_at < now()').catch(() => {});
}

export async function endSession(db, req, res) {
  const token = readCookie(req, COOKIE);
  if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [hash(token)]);
  res.clearCookie(COOKIE, { path: '/' });
}

/** Sets req.user ({ id, email, name, avatar, prefs }) when the request carries a valid session. */
export function loadUser(db) {
  return async (req, res, next) => {
    const token = readCookie(req, COOKIE);
    req.user = null;
    if (token) {
      try {
        const { rows } = await db.query(
          `SELECT u.id, u.email, u.name, u.avatar, u.prefs, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1 AND s.expires_at > now()`, [hash(token)]);
        if (rows[0]) { req.user = rows[0]; req.sessionHash = hash(token); }
      } catch (e) { return next(e); }
    }
    next();
  };
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in.' });
  next();
}

/**
 * Cross-site request protection for state-changing calls: JSON bodies only (a plain HTML form cannot send
 * them) and, when the browser sends an Origin, it must be this server.
 */
export function sameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && origin !== `${req.protocol}://${req.headers.host}`) return res.status(403).json({ error: 'Cross-site request blocked.' });
  if (req.headers['content-length'] !== '0' && req.body !== undefined && !req.is('application/json')) return res.status(415).json({ error: 'JSON expected.' });
  next();
}

/** Small in-memory limiter for login / sign-up: `max` attempts per key per window. */
export function limiter(max = 10, windowMs = 10 * 60e3) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || now - h.start > windowMs) { hits.set(key, { start: now, n: 1 }); return true; }
    h.n++;
    return h.n <= max;
  };
}
