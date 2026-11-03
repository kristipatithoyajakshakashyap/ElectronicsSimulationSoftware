// The signed-in user's projects. Every query is scoped to req.user.id: another user's project id behaves
// exactly like one that does not exist (404).
import express from 'express';
import { requireUser } from '../auth.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIST = 'id, name, thumbnail, created_at AS "createdAt", updated_at AS "updatedAt"';

/** A project body as saved by the builder (store.state): version 1 with parts and wires. */
function validProject(data) {
  return data && typeof data === 'object' && data.version === 1 && data.parts && typeof data.parts === 'object' && data.wires && typeof data.wires === 'object';
}
const cleanName = (n, fallback = 'Untitled circuit') => String(n ?? '').trim().slice(0, 120) || fallback;
const cleanThumb = (t) => (typeof t === 'string' && /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(t) && t.length < 400e3 ? t : null);

export default function projectRoutes(db) {
  const r = express.Router();
  r.use(requireUser);
  r.param('id', (req, res, next, id) => (UUID.test(id) ? next() : res.status(404).json({ error: 'Project not found.' })));

  r.get('/', async (req, res, next) => {
    try {
      const { rows } = await db.query(`SELECT ${LIST} FROM projects WHERE user_id = $1 ORDER BY updated_at DESC`, [req.user.id]);
      res.json(rows);
    } catch (e) { next(e); }
  });

  r.post('/', async (req, res, next) => {
    try {
      const { data, name, thumbnail } = req.body || {};
      if (!validProject(data)) return res.status(400).json({ error: 'Not an OpenBench project.' });
      const nm = cleanName(name ?? data.name);
      const { rows } = await db.query(
        `INSERT INTO projects (user_id, name, data, thumbnail) VALUES ($1, $2, $3, $4) RETURNING ${LIST}`,
        [req.user.id, nm, { ...data, name: nm }, cleanThumb(thumbnail)]);
      res.status(201).json(rows[0]);
    } catch (e) { next(e); }
  });

  r.get('/:id', async (req, res, next) => {
    try {
      const { rows } = await db.query(`SELECT ${LIST}, data FROM projects WHERE id = $1 AND user_id = $2`, [req.params.id, req.user.id]);
      if (!rows[0]) return res.status(404).json({ error: 'Project not found.' });
      res.json(rows[0]);
    } catch (e) { next(e); }
  });

  // Save (whole project) or rename (name only). A thumbnail is kept unless a new one is sent.
  r.put('/:id', async (req, res, next) => {
    try {
      const { data, name, thumbnail } = req.body || {};
      if (data !== undefined && !validProject(data)) return res.status(400).json({ error: 'Not an OpenBench project.' });
      const nm = name !== undefined ? cleanName(name) : data ? cleanName(data.name) : null;
      const { rows } = await db.query(
        `UPDATE projects SET
           name = COALESCE($3, name),
           data = CASE WHEN $4::jsonb IS NULL THEN jsonb_set(data, '{name}', to_jsonb(COALESCE($3, name))) ELSE $4::jsonb END,
           thumbnail = COALESCE($5, thumbnail),
           updated_at = now()
         WHERE id = $1 AND user_id = $2 RETURNING ${LIST}`,
        [req.params.id, req.user.id, nm, data ? { ...data, name: nm } : null, cleanThumb(thumbnail)]);
      if (!rows[0]) return res.status(404).json({ error: 'Project not found.' });
      res.json(rows[0]);
    } catch (e) { next(e); }
  });

  r.post('/:id/duplicate', async (req, res, next) => {
    try {
      const { rows } = await db.query(
        `INSERT INTO projects (user_id, name, data, thumbnail)
           SELECT user_id, name || ' (copy)', jsonb_set(data, '{name}', to_jsonb(name || ' (copy)')), thumbnail
           FROM projects WHERE id = $1 AND user_id = $2
         RETURNING ${LIST}`, [req.params.id, req.user.id]);
      if (!rows[0]) return res.status(404).json({ error: 'Project not found.' });
      res.status(201).json(rows[0]);
    } catch (e) { next(e); }
  });

  r.delete('/:id', async (req, res, next) => {
    try {
      const { rowCount } = await db.query('DELETE FROM projects WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
      if (!rowCount) return res.status(404).json({ error: 'Project not found.' });
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  return r;
}
