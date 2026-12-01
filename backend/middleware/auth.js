import crypto from 'crypto'; import { pool } from '../config/db.js';
export const sha = t => crypto.createHash('sha256').update(t).digest('hex');
export async function userFromToken(t) {
  if (!t) return null;
  const r = await pool.query(`SELECT u.id,u.papo_number,u.name,u.username,u.bio,u.created_at
    FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1`, [sha(t)]);
  return r.rows[0] || null;
}
export async function requireAuth(req, res, next) {
  const u = await userFromToken(req.cookies.sid);
  if (!u) return res.status(401).json({ error: 'Não autenticado' });
  req.user = u; next();
}
