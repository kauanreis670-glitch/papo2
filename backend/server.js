import express from 'express'; import http from 'http'; import helmet from 'helmet'; import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit'; import { Server } from 'socket.io'; import path from 'path'; import fs from 'fs';
import { fileURLToPath } from 'url';
import { pool, migrate } from './config/db.js'; import auth from './routes/auth.js'; import chat from './routes/chat.js'; import calls from './routes/calls.js'; import { initSockets } from './sockets/index.js';
const app = express(); app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false })); app.use(express.json({ limit: '100kb' })); app.use(cookieParser());
app.get('/health', async (_q, s) => { await pool.query('SELECT 1'); s.json({ ok: true }); });
app.use('/api', rateLimit({ windowMs: 60e3, limit: 300 }));
app.use('/api/auth', auth); app.use('/api/calls', calls); app.use('/api', chat);
app.use('/api', (err, _q, s, _n) => { console.error(err); s.status(500).json({ error: 'Erro interno' }); });
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../frontend/dist');
if (fs.existsSync(dist)) { app.use(express.static(dist)); app.get('/{*any}', (_q, s) => s.sendFile(path.join(dist, 'index.html'))); }
const server = http.createServer(app); initSockets(new Server(server));
await migrate();
server.listen(process.env.PORT || 3000, '0.0.0.0', () => console.log('PAPO no ar'));
