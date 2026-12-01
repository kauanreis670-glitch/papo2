import pg from 'pg'; import fs from 'fs';
const url = process.env.DATABASE_URL || '';
let Pool = pg.Pool, extra = {};
if (/neon\.tech/.test(url)) {
  // Neon: driver via WebSocket (porta 443), funciona em qualquer versão do Node e atrás de firewalls
  const neon = await import('@neondatabase/serverless'); const ws = (await import('ws')).default;
  neon.neonConfig.webSocketConstructor = ws; Pool = neon.Pool;
} else {
  extra = { ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false, keepAlive: true };
}
export const pool = new Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10000, connectionTimeoutMillis: 20000, ...extra });
pool.on('error', e => console.error('Conexão ociosa do banco encerrada:', e.code || e.message));
// Repete a consulta uma vez se a conexão tiver sido derrubada
const query = pool.query.bind(pool);
pool.query = async (...a) => {
  try { return await query(...a); }
  catch (e) { if (['ECONNRESET', 'EPIPE', '57P01'].includes(e.code)) return query(...a); throw e; }
};
export async function migrate() {
  const sql = fs.readFileSync(new URL('../../database/schema.sql', import.meta.url), 'utf8');
  await pool.query(sql);
}
