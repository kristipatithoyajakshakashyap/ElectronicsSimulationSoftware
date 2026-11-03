// Sign up, log in, log out.
import express from 'express';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { startSession, endSession, limiter } from '../auth.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Compared against when the email is unknown, so both cases take the same bcrypt time.
const DUMMY = bcrypt.hashSync('openbench-no-such-user', 12);
export const PALETTES = 8;
export const randomAvatar = () => ({ seed: randomBytes(6).toString('hex'), palette: randomBytes(1)[0] % PALETTES });
export const validPassword = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 200;

export default function authRoutes(db) {
  const r = express.Router();
  const allow = limiter(10);

  r.post('/signup', async (req, res, next) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const name = String(req.body?.name || '').trim().slice(0, 60);
      const { password } = req.body || {};
      if (!allow(`signup:${req.ip}`)) return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
      if (!EMAIL.test(email) || email.length > 200) return res.status(400).json({ error: 'Enter a valid email address.' });
      if (!name) return res.status(400).json({ error: 'Enter your name.' });
      if (!validPassword(password)) return res.status(400).json({ error: 'Use a password of at least 8 characters.' });
      const passwordHash = await bcrypt.hash(password, 12);
      const { rows } = await db.query(
        `INSERT INTO users (email, password_hash, name, avatar) VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO NOTHING RETURNING id`, [email, passwordHash, name, randomAvatar()]);
      if (!rows[0]) return res.status(409).json({ error: 'An account with this email already exists. Log in instead.' });
      await startSession(db, res, rows[0].id);
      res.status(201).json({ ok: true });
    } catch (e) { next(e); }
  });

  r.post('/login', async (req, res, next) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (!allow(`login:${req.ip}:${email}`)) return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
      const { rows } = await db.query('SELECT id, password_hash FROM users WHERE email = $1', [email]);
      // Same answer (and similar time) whether the email exists or not.
      const ok = await bcrypt.compare(password, rows[0]?.password_hash || DUMMY);
      if (!rows[0] || !ok) return res.status(401).json({ error: 'Email or password is wrong.' });
      await startSession(db, res, rows[0].id);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  r.post('/logout', async (req, res, next) => {
    try { await endSession(db, req, res); res.json({ ok: true }); } catch (e) { next(e); }
  });

  return r;
}
