import { Router } from 'express'; import bcrypt from 'bcryptjs'; import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { pool } from '../config/db.js'; import { requireAuth, sha } from '../middleware/auth.js';
const r = Router();
const limiter = rateLimit({ windowMs: 15 * 60e3, limit: 10, message: { error: 'Muitas tentativas. Tente mais tarde.' } });
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newKey = () => 'PAPO-' + Array.from({ length: 4 }, () =>
  Array.from(crypto.randomBytes(4), b => ALPHA[b % 32]).join('')).join('-');
async function session(req, res, userId) {
  const t = crypto.randomBytes(32).toString('hex');
  await pool.query('INSERT INTO sessions(token_hash,user_id,device) VALUES($1,$2,$3)',
    [sha(t), userId, (req.headers['user-agent'] || '').slice(0, 200)]);
  res.cookie('sid', t, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 90 * 864e5 });
}
const pub = u => ({ id: u.id, papo_number: u.papo_number, name: u.name, username: u.username, bio: u.bio, created_at: u.created_at });

r.post('/register', limiter, async (req, res) => {
  const { name, username, password, confirm } = req.body || {};
  if (!name?.trim() || name.length > 60) return res.status(400).json({ error: 'Nome inválido' });
  if (!/^[a-z0-9_]{3,20}$/i.test(username || '')) return res.status(400).json({ error: 'Usuário: 3-20 letras, números ou _' });
  if (!password || password.length < 8) return res.status(400).json({ error: 'Senha com no mínimo 8 caracteres' });
  if (password !== confirm) return res.status(400).json({ error: 'Senhas não conferem' });
  const key = newKey();
  try {
    const q = await pool.query(`INSERT INTO users(name,username,password_hash,recovery_hash)
      VALUES($1,$2,$3,$4) RETURNING *`, [name.trim(), username.toLowerCase(), await bcrypt.hash(password, 12), await bcrypt.hash(key, 12)]);
    await session(req, res, q.rows[0].id);
    res.json({ user: pub(q.rows[0]), recoveryKey: key }); // chave mostrada UMA vez; só o hash fica no banco
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Nome de usuário já existe' });
    throw e;
  }
});
r.post('/login', limiter, async (req, res) => {
  const { username, password } = req.body || {};
  const q = await pool.query('SELECT * FROM users WHERE username=$1', [String(username || '').toLowerCase()]);
  const u = q.rows[0];
  if (!u || !(await bcrypt.compare(String(password || ''), u.password_hash))) return res.status(401).json({ error: 'Usuário ou senha inválidos' });
  await session(req, res, u.id); res.json({ user: pub(u) });
});
r.post('/recover', limiter, async (req, res) => {
  const { papo, key, newPassword } = req.body || {};
  const q = await pool.query('SELECT * FROM users WHERE papo_number=$1', [/^\d{1,12}$/.test(papo) ? papo : 0]);
  const u = q.rows[0];
  if (!u || !(await bcrypt.compare(String(key || '').trim().toUpperCase(), u.recovery_hash))) return res.status(401).json({ error: 'Número ou chave inválidos' });
  if (newPassword) {
    if (newPassword.length < 8) return res.status(400).json({ error: 'Senha com no mínimo 8 caracteres' });
    await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(newPassword, 12), u.id]);
  }
  await session(req, res, u.id); res.json({ user: pub(u) }); // contatos e mensagens já estão no banco, ligados ao id
});
r.get('/me', requireAuth, (req, res) => res.json({ user: pub(req.user) }));
r.post('/logout', requireAuth, async (req, res) => {
  await pool.query('DELETE FROM sessions WHERE token_hash=$1', [sha(req.cookies.sid)]);
  res.clearCookie('sid'); res.json({ ok: true });
});
r.post('/rotate-key', requireAuth, limiter, async (req, res) => {
  const q = await pool.query('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!(await bcrypt.compare(String(req.body?.password || ''), q.rows[0].password_hash))) return res.status(401).json({ error: 'Senha incorreta' });
  const key = newKey();
  await pool.query('UPDATE users SET recovery_hash=$1 WHERE id=$2', [await bcrypt.hash(key, 12), req.user.id]);
  res.json({ recoveryKey: key });
});
export default r;
