# PAPO — mensageiro com número PAPO e chave de recuperação

## Status (entrega por fases)
**Pronto e funcional:** Fase 1 (identidade visual), 2 (backend + PostgreSQL + migração automática), 3 (cadastro/login/logout, número PAPO sequencial único e imutável por trigger), 4 (chave de recuperação em hash bcrypt, recuperação em outro dispositivo, renovação de chave, rate limit), 5 (contatos por número PAPO, busca exata sem expor dados), 6 (mensagens em tempo real via Socket.IO, persistentes, estados enviada/entregue/lida, digitando, não lidas, paginação), PWA básico (manifest + service worker), health check e render.yaml.

**Ainda NÃO implementado:** editar/apagar/encaminhar/reagir, arquivos e áudios (S3), grupos, Web Push/VAPID, perfil/foto/configurações/dispositivos, bloqueios, pesquisa de mensagens, online/último acesso, testes automatizados, backups (use o backup do plano pago do Render Postgres). Não foi executado em ambiente real nesta entrega: rode os testes abaixo antes de usar.

## Rodar local (banco Neon)
1. Crie um projeto em neon.tech, clique em Connect e copie a connection string.
2. Backend (PowerShell): `cd backend; npm install; $env:DATABASE_URL="<string do Neon>"; npm start` (as tabelas são criadas sozinhas).
3. Frontend (outro terminal): `cd frontend; npm install; npm run dev` → http://localhost:5173

## Deploy no Render
Envie para o GitHub → Render → New → Blueprint (usa `render.yaml`). Depois defina a variável `DATABASE_URL` (string do Neon) em Environment. O plano gratuito do Neon suspende o banco quando ocioso e tem restauração limitada: para dados importantes use plano pago ou faça `pg_dump` periódico.

## Testes manuais mínimos
Cadastre 2 contas (2 navegadores) → anote número e chave → adicione um ao outro → troque mensagens (veja ✓, ✓✓) → reinicie o servidor e confirme o histórico → saia e use "Recuperar minha conta" com número + chave.

## Segurança
bcrypt(12) para senha e chave; sessão por token aleatório (só o hash no banco) em cookie httpOnly; helmet; rate limit; SQL parametrizado; React escapa XSS; autorização no backend. Chaves ponta a ponta: futura.

## Chamadas de voz e vídeo (1 a 1)
**Pronto:** ligação de voz/vídeo via WebRTC (sinalização por Socket.IO), aceitar/recusar/cancelar, ocupado, indisponível (offline), perdida (45s), duração, histórico no PostgreSQL (tabela `calls`, migração aditiva), microfone, câmera (liga/desliga de verdade), alternar câmera frontal/traseira, compartilhar tela (com áudio quando o navegador permitir), indicador de voz ativa, conexão instável, reconexão (ICE restart + 8s de tolerância), limite de 10 chamadas/min, só liga para contatos.
**Requisitos:** HTTPS (ou localhost) para câmera, microfone e tela. Em duas máquinas diferentes, teste pelo deploy no Render (HTTPS).
**TURN:** sem TURN, chamadas falham em algumas redes (4G/corporativas). Configure `TURN_URL` e `TURN_SECRET` (coturn com `use-auth-secret`) ou um serviço TURN gerenciado. O Render não hospeda TURN/UDP: use uma VPS separada.
**Limitações:** o aviso de chamada recebida só chega com o PAPO aberto (aba aberta/segundo plano). Com o app fechado é preciso Web Push (não implementado). O estado das chamadas fica em memória: rode 1 instância do backend.
**Ainda NÃO implementado:** grupos e administração de grupos, chamadas em grupo (LiveKit), salas de voz, arquivos/áudios (S3), Web Push, bloqueios.
