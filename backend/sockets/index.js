import { registerCalls, resetStale } from './calls.js'; import cookie from 'cookie'; import { pool } from '../config/db.js'; import { userFromToken } from '../middleware/auth.js';
export function initSockets(io) {
  resetStale().catch(() => {});
  io.use(async (s, next) => {
    const u = await userFromToken(cookie.parse(s.handshake.headers.cookie || '').sid);
    if (!u) return next(new Error('auth')); s.user = u; next();
  });
  io.on('connection', s => {
    registerCalls(io, s);
    const me = s.user.id; s.join('u:' + me);
    s.on('message:send', async ({ to, body } = {}, ack) => {
      body = String(body || '').trim().slice(0, 4000); to = Number(to);
      if (!body || !to || to === me) return ack?.({ error: 'inválido' });
      const ok = await pool.query('SELECT 1 FROM users WHERE id=$1', [to]); if (!ok.rowCount) return ack?.({ error: 'inválido' });
      let m = (await pool.query('INSERT INTO messages(sender_id,recipient_id,body) VALUES($1,$2,$3) RETURNING *', [me, to, body])).rows[0];
      await pool.query('INSERT INTO contacts VALUES($1,$2) ON CONFLICT DO NOTHING', [to, me]); // destinatário passa a ver a conversa
      if ((await io.in('u:' + to).fetchSockets()).length) {
        m = (await pool.query("UPDATE messages SET status='delivered' WHERE id=$1 RETURNING *", [m.id])).rows[0];
      }
      io.to('u:' + to).emit('message:new', { ...m, from: s.user });
      ack?.({ message: m });
    });
    s.on('message:read', async ({ from } = {}) => {
      const x = await pool.query("UPDATE messages SET status='read' WHERE sender_id=$1 AND recipient_id=$2 AND status<>'read' RETURNING id", [Number(from), me]);
      if (x.rowCount) io.to('u:' + from).emit('message:status', { ids: x.rows.map(r => r.id), status: 'read' });
    });
    s.on('typing', ({ to } = {}) => io.to('u:' + Number(to)).emit('typing', { from: me }));
  });
}
