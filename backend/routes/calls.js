import { Router } from 'express'; import crypto from 'crypto';
import { pool } from '../config/db.js'; import { requireAuth } from '../middleware/auth.js';
const r = Router(); r.use(requireAuth);
// Servidores ICE: STUN sempre; TURN se configurado (TURN_SECRET gera credencial temporária compatível com coturn)
r.get('/ice', (req, res) => {
  const ice = [{ urls: 'stun:stun.l.google.com:19302' }];
  const { TURN_URL, TURN_USERNAME, TURN_CREDENTIAL, TURN_SECRET } = process.env;
  if (TURN_URL) {
    const urls = TURN_URL.split(',').map(s => s.trim());
    if (TURN_SECRET) {
      const user = `${Math.floor(Date.now() / 1000) + 3600}:${req.user.id}`;
      ice.push({ urls, username: user, credential: crypto.createHmac('sha1', TURN_SECRET).update(user).digest('base64') });
    } else if (TURN_USERNAME) ice.push({ urls, username: TURN_USERNAME, credential: TURN_CREDENTIAL });
  }
  res.json({ iceServers: ice, turn: Boolean(TURN_URL) });
});
r.get('/history', async (req, res) => {
  const x = await pool.query(`SELECT c.id,c.kind,c.status,c.created_at,(c.caller_id=$1) AS outgoing,
    u.id uid,u.name,u.papo_number, EXTRACT(EPOCH FROM (c.ended_at-c.answered_at))::int AS duration
    FROM calls c JOIN users u ON u.id=CASE WHEN c.caller_id=$1 THEN c.callee_id ELSE c.caller_id END
    WHERE (c.caller_id=$1 OR c.callee_id=$1) AND c.status<>'ringing' ORDER BY c.id DESC LIMIT 50`, [req.user.id]);
  res.json({ calls: x.rows.map(({ uid, name, papo_number, ...c }) => ({ ...c, peer: { id: uid, name, papo_number } })) });
});
export default r;
