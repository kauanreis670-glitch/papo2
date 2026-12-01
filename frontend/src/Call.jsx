import { forwardRef, useImperativeHandle, useEffect, useRef, useState } from 'react';
const fmt = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const ERR = { busy: 'Usuário ocupado', unavailable: 'Usuário indisponível (offline)', 'busy-self': 'Você já está em uma chamada', rate: 'Muitas chamadas. Aguarde um minuto.' };
const NOTE = { rejected: 'Chamada recusada', missed: 'Sem resposta / chamada perdida', ended: 'Chamada encerrada', 'answered-elsewhere': '' };
const media = kind => navigator.mediaDevices.getUserMedia({ audio: true, video: kind === 'video' });
const camOn = async f => (await navigator.mediaDevices.getUserMedia({ video: { facingMode: f || 'user' } })).getVideoTracks()[0];

function Tile({ stream, label, sub, off, muted, big, badge }) { // bloco de vídeo com indicador de voz ativa
  const v = useRef(), [sp, setSp] = useState(false);
  useEffect(() => {
    v.current.srcObject = stream; let ctx, an, buf;
    try { if (stream.getAudioTracks().length) { ctx = new AudioContext(); an = ctx.createAnalyser(); an.fftSize = 256; ctx.createMediaStreamSource(stream).connect(an); buf = new Uint8Array(an.frequencyBinCount); } } catch {}
    const t = setInterval(() => { if (!an || !stream.getAudioTracks().some(x => x.enabled)) return setSp(false); an.getByteFrequencyData(buf); setSp(buf.reduce((a, b) => a + b, 0) / buf.length > 15); }, 250);
    return () => { clearInterval(t); ctx?.close(); };
  }, [stream]);
  return <div className={'tile' + (sp ? ' speak' : '') + (big ? ' big' : '')}>
    <video ref={v} autoPlay playsInline muted={muted} style={{ display: off ? 'none' : 'block' }} />
    {off && <div className="av big">{label[0]}</div>}
    <span>{badge} {label}{sub && <small> · {sub}</small>}</span></div>;
}

export default forwardRef(function CallLayer({ socket }, ref) {
  const [call, setCall] = useState(null), [remotes, setRemotes] = useState([]), [local, setLocal] = useState(null), [meta, setMeta] = useState({}),
    [mine, setMine] = useState({ mic: true, cam: false, screen: null }), [sec, setSec] = useState(0), [note, setNote] = useState(''), [bad, setBad] = useState(false), [deaf, setDeaf] = useState(false);
  const R = useRef({}), mineR = useRef(mine); mineR.current = mine;
  const toast = m => { setNote(m); if (m) setTimeout(() => setNote(''), 4000); };
  const sig = data => socket.emit('call:signal', { callId: R.current.id, data });
  const upd = p => { const m = { ...mineR.current, ...p }; setMine(m); sig({ meta: m }); };
  const cleanup = msg => { const r = R.current;
    r.stream?.getTracks().forEach(t => t.stop()); r.screen?.getTracks().forEach(t => t.stop()); r.pc?.close(); R.current = {};
    setCall(null); setRemotes([]); setLocal(null); setMeta({}); setMine({ mic: true, cam: false, screen: null }); setBad(false); setSec(0); setDeaf(false); if (msg) toast(msg); };

  const makePc = async () => {
    const { iceServers } = await fetch('/api/calls/ice').then(r => r.json());
    const pc = new RTCPeerConnection({ iceServers }), r = R.current; let making = false, ignore = false; r.pc = pc;
    pc.onicecandidate = e => e.candidate && sig({ candidate: e.candidate });
    pc.ontrack = e => { const st = e.streams[0]; if (!st) return;
      setRemotes(x => x.some(y => y.id === st.id) ? x : [...x, st]);
      st.onremovetrack = () => { if (!st.getTracks().length) setRemotes(x => x.filter(y => y !== st)); }; };
    pc.onnegotiationneeded = async () => { try { making = true; await pc.setLocalDescription(); sig({ description: pc.localDescription }); } catch {} finally { making = false; } };
    pc.oniceconnectionstatechange = () => { const s = pc.iceConnectionState; setBad(s === 'disconnected' || s === 'failed');
      if (s === 'connected' || s === 'completed') setCall(c => c && { ...c, phase: 'active' });
      if (s === 'failed' && !r.polite) pc.restartIce(); };
    r.onSignal = async ({ description, candidate }) => { // "perfect negotiation": o lado atendente é "polite"
      try {
        if (description) {
          ignore = !r.polite && description.type === 'offer' && (making || pc.signalingState !== 'stable'); if (ignore) return;
          await pc.setRemoteDescription(description);
          if (description.type === 'offer') { await pc.setLocalDescription(); sig({ description: pc.localDescription }); }
        } else if (candidate) { try { await pc.addIceCandidate(candidate); } catch (e) { if (!ignore) throw e; } }
      } catch (e) { console.error(e); }
    };
    r.stream.getTracks().forEach(t => pc.addTrack(t, r.stream));
  };

  useImperativeHandle(ref, () => ({ start: async (peer, kind) => {
    if (R.current.id || !socket) return; try { Notification?.requestPermission?.(); } catch {}
    let stream; try { stream = await media(kind); } catch { return toast('Não foi possível acessar microfone/câmera (precisa de HTTPS e permissão)'); }
    socket.emit('call:start', { to: peer.id, kind }, res => {
      if (res.error) { stream.getTracks().forEach(t => t.stop()); return toast(ERR[res.error] || 'Não foi possível ligar'); }
      R.current = { id: res.callId, polite: false, stream, kind }; setLocal(stream);
      setMine({ mic: true, cam: kind === 'video', screen: null }); setMeta({ cam: kind === 'video' }); setCall({ id: res.callId, peer, kind, phase: 'out' });
    });
  } }));

  useEffect(() => { if (!socket) return;
    const on = {
      'call:incoming': ({ callId, kind, from }) => { if (R.current.id) return; R.current = { id: callId, polite: true, kind };
        setCall({ id: callId, peer: from, kind, phase: 'in' }); navigator.vibrate?.([300, 200, 300]);
        try { if (document.hidden && Notification.permission === 'granted') new Notification('PAPO', { body: `${from.name} está ligando para você.` }); } catch {} },
      'call:accepted': async ({ callId }) => { if (callId !== R.current.id) return; setCall(c => ({ ...c, phase: 'connecting' })); await makePc(); },
      'call:signal': ({ callId, data }) => { if (callId !== R.current.id) return; if (data.meta) setMeta(data.meta); else R.current.onSignal?.(data); },
      'call:ended': ({ callId, reason }) => { if (callId === R.current.id) cleanup(NOTE[reason]); },
    };
    Object.entries(on).forEach(([e, f]) => socket.on(e, f)); return () => Object.entries(on).forEach(([e, f]) => socket.off(e, f));
  }, [socket]);
  useEffect(() => { if (call?.phase !== 'active') return; sig({ meta: mineR.current }); const t0 = Date.now(); const i = setInterval(() => setSec(Math.floor((Date.now() - t0) / 1000)), 1000); return () => clearInterval(i); }, [call?.phase]);

  const accept = async () => { const r = R.current;
    try { r.stream = await media(call.kind); } catch { socket.emit('call:reject', { callId: r.id }); return cleanup('Permissão de microfone/câmera negada'); }
    setLocal(r.stream); setMine({ mic: true, cam: call.kind === 'video', screen: null }); setMeta({ cam: call.kind === 'video' });
    await makePc(); setCall(c => ({ ...c, phase: 'connecting' })); socket.emit('call:answer', { callId: r.id }); };
  const reject = () => { socket.emit('call:reject', { callId: R.current.id }); cleanup(); };
  const end = () => { socket.emit('call:end', { callId: R.current.id }); cleanup('Chamada encerrada'); };
  const toggleMic = () => { const t = R.current.stream.getAudioTracks()[0]; if (t) { t.enabled = !t.enabled; upd({ mic: t.enabled }); } };
  const toggleCam = async () => { const r = R.current; // desligar = parar de verdade a câmera
    try { if (mineR.current.cam) { const t = r.stream.getVideoTracks()[0], s = r.pc.getSenders().find(x => x.track === t); if (s) r.pc.removeTrack(s); t.stop(); r.stream.removeTrack(t); upd({ cam: false }); }
      else { const t = await camOn(r.facing); r.stream.addTrack(t); r.pc.addTrack(t, r.stream); upd({ cam: true }); } } catch { toast('Não foi possível usar a câmera'); } };
  const flip = async () => { const r = R.current, old = r.stream.getVideoTracks()[0]; if (!old) return;
    const s = r.pc.getSenders().find(x => x.track === old); r.facing = r.facing === 'environment' ? 'user' : 'environment';
    try { old.stop(); const t = await camOn(r.facing); await s.replaceTrack(t); r.stream.removeTrack(old); r.stream.addTrack(t); } catch { toast('Troca de câmera indisponível'); } };
  const stopScreen = () => { const r = R.current; r.screen?.getTracks().forEach(t => { const s = r.pc?.getSenders().find(x => x.track === t); if (s) r.pc.removeTrack(s); t.stop(); }); r.screen = null; upd({ screen: null }); };
  const shareScreen = async () => { const r = R.current; if (mineR.current.screen) return stopScreen();
    try { const ds = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }); r.screen = ds;
      ds.getTracks().forEach(t => r.pc.addTrack(t, ds)); ds.getVideoTracks()[0].onended = stopScreen; upd({ screen: ds.id }); } catch {} };

  const screens = meta.screen ? remotes.slice(1) : [], ringing = call && (call.phase === 'in' || call.phase === 'out');
  return <>
    {note && <div className="toast">{note}</div>}
    {call && <div className="callov">
      {ringing ? <div className="ring"><div className="av big">{call.peer.name[0]}</div><h2>{call.peer.name}</h2><p>PAPO {call.peer.papo_number}</p>
        <p>{call.phase === 'in' ? `está ligando para você (${call.kind === 'video' ? 'vídeo' : 'voz'})` : 'Chamando…'}</p>
        <div className="bar">{call.phase === 'in' && <button className="ok" onClick={accept}>✔</button>}<button className="no" onClick={call.phase === 'in' ? reject : end}>✖</button></div></div>
      : <>
        <div className="top">{call.peer.name} · {call.phase === 'active' ? fmt(sec) : 'Conectando…'}{bad && <b className="warn"> · Conexão instável</b>}{mine.screen && <b> · 🖥 Você está compartilhando a tela</b>}</div>
        <div className={'tiles' + (screens.length ? ' withscreen' : '')}>
          {screens.map(s => <Tile key={s.id} stream={s} label={call.peer.name} sub="tela compartilhada" big muted={deaf} />)}
          {remotes[0] ? <Tile stream={remotes[0]} label={call.peer.name} sub={'PAPO ' + call.peer.papo_number} off={meta.cam === false} muted={deaf} badge={meta.mic === false ? '🔇' : ''} />
            : <div className="tile"><div className="av big">{call.peer.name[0]}</div></div>}
          {local && <Tile stream={local} label="Você" off={!mine.cam} muted badge={mine.mic ? '' : '🔇'} />}
        </div>
        <div className="bar">
          <button title="Microfone" className={mine.mic ? '' : 'off'} onClick={toggleMic}>{mine.mic ? '🎤' : '🔇'}</button>
          <button title="Câmera" className={mine.cam ? '' : 'off'} onClick={toggleCam}>{mine.cam ? '🎥' : '🚫'}</button>
          {navigator.mediaDevices?.getDisplayMedia && <button title="Compartilhar tela" className={mine.screen ? 'on' : ''} onClick={shareScreen}>🖥</button>}
          {mine.cam && <button title="Alternar câmera" onClick={flip}>🔄</button>}
          <button title="Alto-falante" className={deaf ? 'off' : ''} onClick={() => setDeaf(!deaf)}>{deaf ? '🔈' : '🔊'}</button>
          <button title="Encerrar" className="no" onClick={end}>📵</button></div></>}
    </div>}
  </>;
});

export function CallHistory({ onCall }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { fetch('/api/calls/history').then(r => r.json()).then(d => setRows(d.calls)); }, []);
  const L = { ended: 'Atendida', rejected: 'Recusada', missed: 'Perdida', busy: 'Ocupado', unavailable: 'Indisponível' };
  return <div className="list">{rows?.length === 0 && <div className="empty" style={{ padding: 20 }}>Sem chamadas ainda</div>}
    {rows?.map(c => <div key={c.id} className="chat"><div className="av">{c.peer.name[0]}</div>
      <div className="grow"><b>{c.peer.name}</b><small>{c.outgoing ? '↗' : '↙'} {c.kind === 'video' ? 'Vídeo' : 'Voz'} · {L[c.status]} · {new Date(c.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}{c.duration ? ' · ' + fmt(c.duration) : ''}</small></div>
      <button className="link" onClick={() => onCall(c.peer, 'voice')}>📞</button><button className="link" onClick={() => onCall(c.peer, 'video')}>🎥</button></div>)}</div>;
}
