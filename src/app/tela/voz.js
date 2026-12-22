// Voz ao vivo: direto do navegador com o serviço de voz (WebRTC); o Night só apresenta os dois. Uma conversa por vez,
// que continua quando você troca de tela. Na ligação com o time, cada bot chamado ganha uma conexão só de ouvir, com a voz dele.
import { $, h, por, icone, postar, recado, iconeBtn, menu } from './nucleo.js';
import { app } from './app.js';

const V = { pc: null, mic: null, audio: null, sessao: null, com: null, ligada: false, ligando: false, mudo: false, timer: null, consultando: false, desde: 0, vez: 0, falantes: {}, legenda: [], estado: '' };

function aoSom(v, stream, bloqueou) {
  if (!v.audio) { v.audio = h('audio', { autoplay: true, playsinline: true, hidden: true }); document.body.append(v.audio); }
  v.audio.srcObject = stream; v.audio.play()?.catch(() => bloqueou?.());
}
const esperarIce = (pc, ms) => new Promise((ok) => {
  if (pc.iceGatheringState === 'complete') return ok();
  const ver = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); pc.removeEventListener('icegatheringstatechange', ver); ok(); } };
  const t = setTimeout(() => { pc.removeEventListener('icegatheringstatechange', ver); ok(); }, ms);
  pc.addEventListener('icegatheringstatechange', ver);
});

function faixa() {
  let f = $('#voz');
  if (!V.ligada && !V.ligando) { f?.remove(); return; }
  if (!f) { f = h('div.voz', { id: 'voz', role: 'region', 'aria-label': 'Voz ao vivo' }); document.body.append(f); }
  f.replaceChildren(); por(f, [
    h('span.onda', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('div.voz-t', h('strong', V.com === '@time' ? 'Ligação com o time' : V.com || 'NIGHT'), h('span.sub.uma', V.legenda.length ? `${V.legenda.at(-1).quem}: ${V.legenda.at(-1).texto}` : V.estado)),
    V.ligada ? h('button.b.p', { type: 'button', 'aria-pressed': String(V.mudo), onclick: () => { V.mudo = !V.mudo; for (const t of V.mic?.getAudioTracks() || []) t.enabled = !V.mudo; faixa(); } }, V.mudo ? 'Ligar microfone' : 'Mudo') : null,
    h('button.b.p.perigo', { type: 'button', onclick: () => desligar() }, 'Desligar')]);
}
function fecharFalantes(manter = []) { for (const [n, f] of Object.entries(V.falantes)) if (!manter.includes(n)) { f.pc.close(); f.audio?.remove(); delete V.falantes[n]; } }
export async function desligar(erro) {
  const s = V.sessao; V.vez++;
  clearInterval(V.timer); for (const t of V.mic?.getTracks() || []) t.stop();
  V.pc?.close(); V.audio?.remove(); fecharFalantes();
  Object.assign(V, { pc: null, mic: null, audio: null, sessao: null, ligada: false, ligando: false, mudo: false, timer: null, desde: 0, legenda: [] });
  faixa(); if (erro) recado(`Voz: ${erro}`, true);
  if (s) await postar('/api/voz/parar', { sessionId: s }).catch(() => {});
}
async function ligar(com, quem = com ? { bot: com } : {}) {
  if (V.ligada || V.ligando) return desligar();
  const vez = ++V.vez; const minha = () => vez === V.vez;
  V.ligando = true; V.com = com; V.lead = quem.bot || ''; V.estado = 'Conectando…'; faixa();
  try {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).catch(() => { throw new Error('o navegador não deu acesso ao microfone'); });
    if (!minha()) { for (const t of mic.getTracks()) t.stop(); return; }
    V.mic = mic; const pc = V.pc = new RTCPeerConnection();
    for (const t of mic.getTracks()) pc.addTrack(t, mic);
    pc.createDataChannel('oai-events');
    pc.ontrack = (e) => aoSom(V, e.streams[0], () => { V.estado = 'O navegador bloqueou o som: clique na página'; faixa(); });
    pc.onconnectionstatechange = () => { if (pc === V.pc && pc.connectionState === 'failed') desligar('a conexão de áudio caiu'); };
    await pc.setLocalDescription(await pc.createOffer()); await esperarIce(pc, 2000);
    if (!minha()) return;
    const r = await postar('/api/voz/iniciar', { sdp: pc.localDescription.sdp, ...quem });
    if (!minha()) { if (r?.sessionId) postar('/api/voz/parar', { sessionId: r.sessionId }).catch(() => {}); return; }
    // Guarda já: se algo falhar daqui em diante, o desligar avisa o servidor.
    V.sessao = r?.sessionId || null;
    if (!r?.sdp || !r.sessionId) throw new Error(r?.texto || 'o Night não abriu a voz');
    await pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
    if (!minha()) return;
    V.ligada = true; V.ligando = false; V.estado = 'Ouvindo'; V.timer = setInterval(consultar, 1000); faixa();
  } catch (e) { if (minha()) await desligar(e.message || String(e)); }
}
async function falante(nome) {
  const vez = V.vez; const f = V.falantes[nome] = { pc: new RTCPeerConnection(), audio: null }; const vale = () => vez === V.vez && V.falantes[nome] === f;
  try {
    f.pc.addTransceiver('audio', { direction: 'recvonly' }); f.pc.createDataChannel('oai-events'); f.pc.ontrack = (e) => aoSom(f, e.streams[0]);
    await f.pc.setLocalDescription(await f.pc.createOffer()); await esperarIce(f.pc, 2000);
    if (!vale()) return f.pc.close();
    const r = await postar('/api/voz/falante', { sdp: f.pc.localDescription.sdp, bot: nome });
    if (!r?.sdp) throw new Error(r?.texto || 'sem resposta');
    if (vale()) await f.pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
  } catch { if (V.falantes[nome] === f) { f.pc.close(); delete V.falantes[nome]; } /* sem a voz do bot, o Dr. Night lê a fala dele */ }
}
async function consultar() {
  if (!V.ligada || V.consultando) return;
  V.consultando = true; const vez = V.vez;
  try {
    const r = await Promise.race([postar('/api/voz/eventos', { desde: V.desde }), new Promise((_, n) => setTimeout(() => n(new Error('demorou')), 8000))]);
    if (vez !== V.vez) return;
    for (const e of r?.eventos || []) {
      if (typeof e.n === 'number') V.desde = Math.max(V.desde, e.n);
      if (e.tipo === 'transcricao' || e.tipo === 'aviso') V.legenda = [...V.legenda, { quem: e.papel === 'voce' ? 'Você' : e.quem || (V.lead || 'NIGHT'), texto: String(e.texto || '') }].slice(-2);
      else if (e.tipo === 'chamar') { const b = (e.bots || []).map(String); fecharFalantes(b); for (const n of b) if (!V.falantes[n]) falante(n); V.estado = b.length ? `Na ligação: ${b.join(', ')}` : 'Ouvindo'; }
      else if (e.tipo === 'fim') { await desligar(e.erro); return; }
    }
    if (r?.ativa === false && !r.eventos?.length) await desligar(); else faixa();
  } catch { /* o servidor está reiniciando: tenta no próximo segundo */ } finally { V.consultando = false; }
}
addEventListener('pagehide', () => { if (V.sessao) fetch('/api/voz/parar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: V.sessao, token: $('meta[name=night-token]').content }), keepalive: true }).catch(() => {}); });

/** Num bot, liga para ele (e dá para chamar os outros falando). Num grupo, liga para todos dele. No NIGHT, escolhe. */
export function botaoDeVoz(canal) {
  if (!navigator.mediaDevices?.getUserMedia) return null;
  const lead = app.resumo.bots.find((b) => b.comanda)?.nome;
  if (canal.tipo === 'grupo') return lead || canal.bots.length ? iconeBtn('som', 'Ligar para o grupo', () => { ligar('@time', { bot: canal.bots.includes(lead) || !canal.bots.length ? lead : canal.bots[0], com: canal.bots, canal: canal.id }); }) : null;
  if (canal.id !== 'night') return iconeBtn('som', `Ligar para ${canal.nome}`, () => { ligar(canal.nome); });
  return iconeBtn('som', 'Falar por voz', (b) => { if (V.ligada || V.ligando) return void desligar(); menu(b, [{ texto: 'Falar com o NIGHT', fn: () => { ligar(''); } }, lead ? { texto: 'Ligar para o time', fn: () => { ligar('@time', { bot: lead }); } } : null]); });
}
