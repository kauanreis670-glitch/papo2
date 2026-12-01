import { useState, useEffect, useRef, useCallback } from 'react'; import { io } from 'socket.io-client'; import CallLayer, { CallHistory } from './Call.jsx';
const api = (p, m = 'GET', b) => fetch('/api' + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: b && JSON.stringify(b) })
  .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Erro'); return d; });
const tick = s => (s === 'read' ? '✓✓ ' : s === 'delivered' ? '✓✓ ' : '✓ ');

function Auth({ onAuth }) {
  const [mode, setMode] = useState('login'), [f, setF] = useState({}), [err, setErr] = useState(''), [key, setKey] = useState(null);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const go = async () => { setErr(''); try {
    if (mode === 'login') onAuth((await api('/auth/login', 'POST', f)).user);
    else if (mode === 'recover') onAuth((await api('/auth/recover', 'POST', f)).user);
    else { const d = await api('/auth/register', 'POST', f); setKey(d); }
  } catch (e) { setErr(e.message); } };
  if (key) return <div className="auth"><div className="logo">PAPO</div>
    <p className="sub">Conta criada! Seu número PAPO:</p><div className="key">{key.user.papo_number}</div>
    <p className="sub">Sua chave de recuperação (aparece só agora). Guarde-a em local seguro:</p><div className="key">{key.recoveryKey}</div>
    <button onClick={() => navigator.clipboard.writeText(key.recoveryKey)}>Copiar chave</button>
    <button onClick={() => onAuth(key.user)}>Já guardei, entrar</button></div>;
  const F = (k, ph, type = 'text') => <input placeholder={ph} type={type} onChange={set(k)} />;
  return <div className="auth"><div className="logo">PAPO</div><p className="sub">Conversas simples, contas permanentes.</p>
    {mode === 'register' && F('name', 'Nome completo')}
    {mode !== 'recover' && F('username', 'Nome de usuário')}
    {mode === 'recover' && <>{F('papo', 'Número PAPO')}{F('key', 'Chave de recuperação')}{F('newPassword', 'Nova senha (opcional)', 'password')}</>}
    {mode !== 'recover' && F('password', 'Senha', 'password')}
    {mode === 'register' && F('confirm', 'Confirmar senha', 'password')}
    {err && <div className="err">{err}</div>}
    <button onClick={go}>{{ login: 'Entrar', register: 'Criar conta', recover: 'Recuperar conta' }[mode]}</button>
    {mode !== 'login' && <button className="link" onClick={() => setMode('login')}>Já tenho conta</button>}
    {mode !== 'register' && <button className="link" onClick={() => setMode('register')}>Criar conta</button>}
    {mode !== 'recover' && <button className="link" onClick={() => setMode('recover')}>Recuperar minha conta</button>}</div>;
}

function Chat({ me, onLogout }) {
  const [chats, setChats] = useState([]), [act, setAct] = useState(null), [msgs, setMsgs] = useState([]), [text, setText] = useState(''), [papo, setPapo] = useState(''), [err, setErr] = useState(''), [typing, setTyping] = useState(false);
  const sock = useRef(), actRef = useRef(), end = useRef(), callRef = useRef(), [socket, setSocket] = useState(null), [tab, setTab] = useState('chats');
  actRef.current = act;
  const load = useCallback(() => api('/chats').then(d => setChats(d.chats)), []);
  useEffect(() => { load();
    const s = sock.current = io(); setSocket(s);
    s.on('message:new', m => { if (actRef.current?.id === m.sender_id) { setMsgs(x => [...x, m]); s.emit('message:read', { from: m.sender_id }); } load(); });
    s.on('message:status', ({ ids, status }) => setMsgs(x => x.map(m => ids.includes(m.id) ? { ...m, status } : m)));
    s.on('typing', ({ from }) => { if (actRef.current?.id === from) { setTyping(true); setTimeout(() => setTyping(false), 1500); } });
    return () => s.close(); }, [load]);
  useEffect(() => { end.current?.scrollIntoView(); }, [msgs]);
  const open = async c => { setAct(c); setMsgs((await api('/messages/' + c.id)).messages); sock.current.emit('message:read', { from: c.id }); load(); };
  const send = () => { if (!text.trim()) return;
    sock.current.emit('message:send', { to: act.id, body: text }, r => { if (r?.message) { setMsgs(x => [...x, r.message]); load(); } }); setText(''); };
  const add = async () => { setErr(''); try { await api('/contacts', 'POST', { papo: papo.trim() }); setPapo(''); load(); } catch (e) { setErr(e.message); } };
  return <div className={'app' + (act ? ' open' : '')}>
    <aside className="side"><header><b>PAPO</b><small>{me.papo_number}</small><button className="link" onClick={onLogout}>Sair</button></header>
      <div className="add"><button className="link" onClick={() => setTab(tab === 'chats' ? 'calls' : 'chats')}>{tab === 'chats' ? '📞 Histórico de chamadas' : '💬 Voltar às conversas'}</button></div><div className="add"><input placeholder="Adicionar pelo número PAPO" value={papo} onChange={e => setPapo(e.target.value)} /><button onClick={add}>+</button></div>
      {err && <div className="err" style={{ padding: '0 12px' }}>{err}</div>}
      {tab === 'calls' && <CallHistory onCall={(c, k) => callRef.current?.start(c, k)} />}<div className="list" style={{ display: tab === 'calls' ? 'none' : undefined }}>{chats.map(c => <div key={c.id} className={'chat' + (act?.id === c.id ? ' on' : '')} onClick={() => open(c)}>
        <div className="av">{c.name[0]}</div><div className="grow"><b>{c.name}</b><small>{c.last_body || 'PAPO ' + c.papo_number}</small></div>
        {c.unread > 0 && <span className="badge">{c.unread}</span>}</div>)}</div></aside>
    <section className="main">{!act ? <div className="empty">Selecione uma conversa</div> : <>
      <header><button className="link back" onClick={() => setAct(null)}>←</button><div className="av">{act.name[0]}</div>
        <div><b>{act.name}</b><small style={{ display: 'block', color: 'var(--t2)' }}>{typing ? 'digitando…' : 'PAPO ' + act.papo_number}</small></div><div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}><button title="Ligação de voz" onClick={() => callRef.current?.start(act, 'voice')}>📞</button><button title="Chamada de vídeo" onClick={() => callRef.current?.start(act, 'video')}>🎥</button></div></header>
      <div className="msgs">{msgs.map(m => <div key={m.id} className={'m' + (m.sender_id === me.id ? ' me' : '')}>{m.body}
        <i>{new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} {m.sender_id === me.id && tick(m.status)}</i></div>)}<div ref={end} /></div>
      <div className="send"><input placeholder="Mensagem" value={text} onChange={e => { setText(e.target.value); sock.current.emit('typing', { to: act.id }); }} onKeyDown={e => e.key === 'Enter' && send()} /><button onClick={send}>➤</button></div></>}</section><CallLayer ref={callRef} socket={socket} /></div>;
}

export default function App() {
  const [me, setMe] = useState(undefined);
  useEffect(() => { api('/auth/me').then(d => setMe(d.user)).catch(() => setMe(null)); }, []);
  if (me === undefined) return null;
  return me ? <Chat me={me} onLogout={async () => { await api('/auth/logout', 'POST'); setMe(null); }} /> : <Auth onAuth={setMe} />;
}
