import { Router } from 'express'; import { pool } from '../config/db.js'; import { requireAuth } from '../middleware/auth.js';
const r = Router(); r.use(requireAuth);
const card = 'id,papo_number,name,bio';
r.get('/users/search', async (req, res) => { // só busca exata por número PAPO ou usuário: sem listar ninguém
  const q = String(req.query.q || '').trim().toLowerCase();
  const x = await pool.query(`SELECT ${card} FROM users WHERE (papo_number::text=$1 OR username=$1) AND id<>$2`, [q, req.user.id]);
  res.json({ users: x.rows });
});
r.post('/contacts', async (req, res) => {
  const x = await pool.query('SELECT id FROM users WHERE papo_number=$1 AND id<>$2', [/^\d+$/.test(req.body?.papo) ? req.body.papo : 0, req.user.id]);
  if (!x.rows[0]) return res.status(404).json({ error: 'Número PAPO não encontrado' });
  await pool.query('INSERT INTO contacts VALUES($1,$2) ON CONFLICT DO NOTHING', [req.user.id, x.rows[0].id]);
  res.json({ ok: true });
});
r.delete('/contacts/:id', async (req, res) => {
  await pool.query('DELETE FROM contacts WHERE owner_id=$1 AND contact_id=$2', [req.user.id, req.params.id]); res.json({ ok: true });
});
r.get('/chats', async (req, res) => {
  const x = await pool.query(`SELECT u.id,u.papo_number,u.name,
    (SELECT body FROM messages m WHERE (m.sender_id=$1 AND m.recipient_id=u.id) OR (m.sender_id=u.id AND m.recipient_id=$1) ORDER BY id DESC LIMIT 1) last_body,
    (SELECT created_at FROM messages m WHERE (m.sender_id=$1 AND m.recipient_id=u.id) OR (m.sender_id=u.id AND m.recipient_id=$1) ORDER BY id DESC LIMIT 1) last_at,
    (SELECT count(*) FROM messages m WHERE m.sender_id=u.id AND m.recipient_id=$1 AND m.status<>'read')::int unread
    FROM contacts c JOIN users u ON u.id=c.contact_id WHERE c.owner_id=$1 ORDER BY last_at DESC NULLS LAST, u.name`, [req.user.id]);
  res.json({ chats: x.rows });
});
r.get('/messages/:contactId', async (req, res) => { // paginação: ?before=<id>
  const me = req.user.id, o = Number(req.params.contactId), b = Number(req.query.before) || 9e15;
  const x = await pool.query(`SELECT * FROM messages WHERE id<$3 AND ((sender_id=$1 AND recipient_id=$2) OR (sender_id=$2 AND recipient_id=$1))
    ORDER BY id DESC LIMIT 50`, [me, o, b]);
  res.json({ messages: x.rows.reverse() });
});
export default r;
