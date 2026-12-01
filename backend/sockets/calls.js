// Sinalização de chamadas 1 a 1 (a mídia vai por WebRTC, nunca por aqui). Estado em memória: 1 instância do servidor.
import { pool } from '../config/db.js';
const calls = new Map(), busy = new Map(), recent = new Map();
const room = id => 'u:' + id;
export const resetStale = () => pool.query("UPDATE calls SET status='ended', ended_at=now() WHERE status IN('ringing','active')");

async function finish(io, id, status, reason) {
  const c = calls.get(id); if (!c) return;
  clearTimeout(c.timer); calls.delete(id);
  for (const u of [c.caller, c.callee]) if (busy.get(u) === id) busy.delete(u);
  await pool.query('UPDATE calls SET status=$2, ended_at=now() WHERE id=$1', [id, status]);
  io.to(room(c.caller)).to(room(c.callee)).emit('call:ended', { callId: id, reason });
}
export function registerCalls(io, s) {
  const me = s.user.id;
  s.on('call:start', async ({ to, kind } = {}, ack = () => {}) => {
    to = Number(to);
    if (!to || to === me || !['voice', 'video'].includes(kind)) return ack({ error: 'invalid' });
    const now = Date.now(), r = (recent.get(me) || []).filter(t => now - t < 60e3);
    if (r.length >= 10) return ack({ error: 'rate' }); r.push(now); recent.set(me, r);
    if (busy.has(me)) return ack({ error: 'busy-self' });
    // só pode ligar para quem está na sua lista de contatos
    if (!(await pool.query('SELECT 1 FROM contacts WHERE owner_id=$1 AND contact_id=$2', [me, to])).rowCount) return ack({ error: 'invalid' });
    const status = busy.has(to) ? 'busy' : (await io.in(room(to)).fetchSockets()).length ? null : 'unavailable';
    if (status) {
      await pool.query('INSERT INTO calls(caller_id,callee_id,kind,status,ended_at) VALUES($1,$2,$3,$4,now())', [me, to, kind, status]);
      return ack({ error: status });
    }
    await pool.query('INSERT INTO contacts VALUES($1,$2) ON CONFLICT DO NOTHING', [to, me]);
    const id = (await pool.query('INSERT INTO calls(caller_id,callee_id,kind) VALUES($1,$2,$3) RETURNING id', [me, to, kind])).rows[0].id;
    const c = { caller: me, callee: to, answered: false };
    c.timer = setTimeout(() => finish(io, id, 'missed', 'missed'), 45e3);
    calls.set(id, c); busy.set(me, id); busy.set(to, id);
    io.to(room(to)).emit('call:incoming', { callId: id, kind, from: { id: me, name: s.user.name, papo_number: s.user.papo_number } });
    ack({ callId: id });
  });
  s.on('call:answer', async ({ callId } = {}) => {
    const c = calls.get(Number(callId)); if (!c || c.callee !== me || c.answered) return;
    c.answered = true; clearTimeout(c.timer);
    await pool.query("UPDATE calls SET status='active', answered_at=now() WHERE id=$1", [Number(callId)]);
    s.to(room(me)).emit('call:ended', { callId: Number(callId), reason: 'answered-elsewhere' }); // outras abas
    io.to(room(c.caller)).emit('call:accepted', { callId: Number(callId) });
  });
  s.on('call:reject', ({ callId } = {}) => {
    const c = calls.get(Number(callId)); if (c && c.callee === me && !c.answered) finish(io, Number(callId), 'rejected', 'rejected');
  });
  s.on('call:end', ({ callId } = {}) => {
    const c = calls.get(Number(callId)); if (!c || (c.caller !== me && c.callee !== me)) return;
    if (c.answered) finish(io, Number(callId), 'ended', 'ended');
    else finish(io, Number(callId), me === c.caller ? 'missed' : 'rejected', me === c.caller ? 'missed' : 'rejected');
  });
  s.on('call:signal', ({ callId, data } = {}) => { // só repassa entre os dois participantes
    const c = calls.get(Number(callId)); if (!c || !c.answered || !data || JSON.stringify(data).length > 20000) return;
    if (c.caller !== me && c.callee !== me) return;
    io.to(room(me === c.caller ? c.callee : c.caller)).emit('call:signal', { callId: Number(callId), data });
  });
  s.on('disconnect', () => setTimeout(async () => { // 8s de tolerância para quedas rápidas de internet
    if ((await io.in(room(me)).fetchSockets()).length) return;
    const id = busy.get(me), c = calls.get(id); if (!c) return;
    const st = c.answered ? 'ended' : me === c.caller ? 'missed' : 'rejected'; finish(io, id, st, st);
  }, 8000));
}
