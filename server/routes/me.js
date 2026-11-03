// The signed-in user: profile, avatar, default preferences, password, account deletion.
import express from 'express';
import bcrypt from 'bcryptjs';
import { requireUser, endSession } from '../auth.js';
import { PALETTES, validPassword } from './auth.js';

const PREFS = {
  theme: ['light', 'dark'],
  style: ['realistic', 'illustrated'],
  lang: ['cpp', 'python'],
  ui: ['studio', 'code'],
  bench: null,   // free-form object (mat colour, grid, rulers …), size-checked
};

const publicUser = (u, projects) => ({ id: u.id, email: u.email, name: u.name, avatar: u.avatar, prefs: u.prefs, createdAt: u.created_at, projects });

export default function meRoutes(db) {
  const r = express.Router();
  r.use(requireUser);

  r.get('/', async (req, res, next) => {
    try {
      const { rows } = await db.query('SELECT count(*)::int AS n FROM projects WHERE user_id = $1', [req.user.id]);
      res.json(publicUser(req.user, rows[0].n));
    } catch (e) { next(e); }
  });

  r.patch('/', async (req, res, next) => {
    try {
      const b = req.body || {};
      const u = { ...req.user };
      if (b.name !== undefined) {
        const name = String(b.name).trim().slice(0, 60);
        if (!name) return res.status(400).json({ error: 'Name cannot be empty.' });
        u.name = name;
      }
      if (b.avatar !== undefined) {
        const seed = String(b.avatar?.seed || '').replace(/[^a-z0-9]/gi, '').slice(0, 24);
        const palette = Number(b.avatar?.palette);
        if (!seed || !Number.isInteger(palette) || palette < 0 || palette >= PALETTES) return res.status(400).json({ error: 'Invalid avatar.' });
        u.avatar = { seed, palette };
      }
      if (b.prefs !== undefined) {
        const prefs = { ...u.prefs };
        for (const [k, v] of Object.entries(b.prefs || {})) {
          if (!(k in PREFS)) continue;
          if (PREFS[k] && !PREFS[k].includes(v)) return res.status(400).json({ error: `Invalid ${k}.` });
          if (!PREFS[k] && (typeof v !== 'object' || JSON.stringify(v).length > 4000)) return res.status(400).json({ error: `Invalid ${k}.` });
          prefs[k] = v;
        }
        u.prefs = prefs;
      }
      await db.query('UPDATE users SET name = $2, avatar = $3, prefs = $4 WHERE id = $1', [u.id, u.name, u.avatar, u.prefs]);
      res.json(publicUser(u));
    } catch (e) { next(e); }
  });

  r.post('/password', async (req, res, next) => {
    try {
      const { current, next: fresh } = req.body || {};
      const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
      if (!(await bcrypt.compare(String(current || ''), rows[0].password_hash))) return res.status(400).json({ error: 'Current password is wrong.' });
      if (!validPassword(fresh)) return res.status(400).json({ error: 'Use a new password of at least 8 characters.' });
      await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [req.user.id, await bcrypt.hash(fresh, 12)]);
      // Every other device is signed out; this one stays.
      await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [req.user.id, req.sessionHash]);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  r.delete('/', async (req, res, next) => {
    try {
      const { password, confirm } = req.body || {};
      if (confirm !== 'DELETE') return res.status(400).json({ error: 'Type DELETE to confirm.' });
      const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
      if (!(await bcrypt.compare(String(password || ''), rows[0].password_hash))) return res.status(400).json({ error: 'Password is wrong.' });
      await db.query('DELETE FROM users WHERE id = $1', [req.user.id]);   // sessions and projects cascade
      await endSession(db, req, res);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  return r;
}
