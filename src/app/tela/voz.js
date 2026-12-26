// Voz ao vivo: direto do navegador com o serviço de voz (WebRTC); o DarkLune só apresenta os dois. Uma conversa por vez,
// que continua quando você troca de tela. Na ligação com o time, cada bot chamado ganha uma conexão só de ouvir, com a voz dele.
import { $, h, por, icone, postar, fazer, recado, menu, avatar, duracao, nomeDe, janela } from './nucleo.js';
import { app } from './app.js';
import { escutarTom } from './tom.js';

const V = { pc: null, mic: null, audio: null, sessao: null, com: null, ligada: false, ligando: false, mudo: false, timer: null, consultando: false, desde: 0, vez: 0, falantes: {}, legenda: [], estado: '', chamados: [], pequena: false, comecou: null, canais: {}, guardados: {}, desdeCanal: 0, conta: Promise.resolve() };

// Na voz direta (conta do ChatGPT ligada no DarkLune), os recados entre o DarkLune e a voz passam pelo canal da ligação,
// que só o navegador alcança: ele põe lá o que o servidor manda e conta ao servidor o que a voz pediu.
const CONTAR = ['delegation.created', 'turn.done', 'session.closed', 'error'];
function porNoCanal(s, e) { const c = V.canais[s]; if (c?.readyState === 'open') { try { c.send(JSON.stringify(e)); return; } catch { /* fechou agora */ } } (V.guardados[s] ||= []).push(e); }
function abrirCanal(pc, dono, quem) {
  const c = pc.createDataChannel('oai-events'); let espera = [];
  const contar = (e) => { const s = dono.sessao; if (!s) { espera.push(e); return; } const mandar = () => postar('/api/voz/canal', { sessionId: s, eventos: [e] }); V.conta = V.conta.then(() => mandar().catch(() => new Promise((ok) => setTimeout(ok, 500)).then(mandar))).catch(() => {}); };
  const pronto = () => { const s = dono.sessao; if (!s) return; V.canais[s] = c; if (c.readyState === 'open') { for (const e of V.guardados[s] || []) c.send(JSON.stringify(e)); delete V.guardados[s]; } for (const e of espera) contar(e); espera = []; };
  c.onopen = pronto; dono.pronto = pronto; let parcial = null;
  c.onmessage = ({ data }) => {
    let e; try { e = JSON.parse(data); } catch { return; }
    if (!e || typeof e.type !== 'string') return;
    // A legenda anda junto com a fala; a frase inteira chega depois pelo servidor.
    const papel = e.type === 'output_transcript.added' ? quem() : e.type === 'input_transcript.added' && dono === V ? 'voce' : null;
    if (papel && typeof e.item?.text === 'string') { if (parcial?.quem !== papel || Date.now() - parcial.em > 4000) { parcial = { quem: papel, texto: '', em: 0, parcial: true }; V.legenda = [...V.legenda, parcial].slice(-2); } parcial.texto = (parcial.texto + e.item.text).slice(-400); parcial.em = Date.now(); faixa(); }
    if (e.type === 'turn.done') parcial = null;
    if (CONTAR.includes(e.type)) contar(e.type === 'turn.done' ? { type: e.type, turn: { id: e.turn?.id, role: e.turn?.role, transcript: e.turn?.transcript } } : e.type === 'delegation.created' ? { type: e.type, item: { id: e.item?.id, content: e.item?.content } } : { type: e.type, error: { code: e.error?.code } });
  };
}

function aoSom(v, stream, bloqueou) {
  if (!v.audio) { v.audio = h('audio', { autoplay: true, playsinline: true, hidden: true }); document.body.append(v.audio); }
  v.audio.srcObject = stream; v.audio.play()?.catch(() => bloqueou?.());
  // O bot fala de si no gênero da voz dele, e quem diz qual é, é o som.
  v.surdo?.(); v.surdo = escutarTom(stream, (hz) => { const s = v === V ? V.sessao : v.sessao; if (s) postar('/api/voz/tom', { sessionId: s, hz }).catch(() => {}); });
}
const esperarIce = (pc, ms) => new Promise((ok) => {
  if (pc.iceGatheringState === 'complete') return ok();
  const ver = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); pc.removeEventListener('icegatheringstatechange', ver); ok(); } };
  const t = setTimeout(() => { pc.removeEventListener('icegatheringstatechange', ver); ok(); }, ms);
  pc.addEventListener('icegatheringstatechange', ver);
});

/** A ligação ocupa a tela; dá para diminuir e continuar usando o DarkLune. */
function faixa() {
  let f = $('#voz');
  if (!V.ligada && !V.ligando) { f?.remove(); return; }
  if (f && f.classList.contains('call') === V.pequena) { f.remove(); f = null; }
  if (!f) { f = h(V.pequena ? 'div.voz' : 'div.call', { id: 'voz', role: 'region', 'aria-label': 'Ligação' }); document.body.append(f); }
  const lead = V.lead || 'night'; const ult = V.legenda.at(-1); const fala = ult && Date.now() - ult.em < 6000 ? ult.quem : null; const mudar = (v) => { V.pequena = v; faixa(); };
  const mudo = () => { V.mudo = !V.mudo; for (const t of V.mic?.getAudioTracks() || []) t.enabled = !V.mudo; faixa(); };
  const foco = f.contains(document.activeElement) ? document.activeElement.dataset.b : null;
  if (V.pequena) {
    f.replaceChildren(); por(f, [avatar(app.bot(fala && fala !== 'voce' ? fala : lead), '', fala && fala !== 'voce' ? 'fala' : ''), h('button.voz-t', { type: 'button', title: 'Abrir a ligação', onclick: () => mudar(false) }, h('strong', 'Na ligação'), h('span.sub.uma', ult ? ult.texto : V.estado)),
      h('button.b.p', { type: 'button', 'aria-pressed': String(V.mudo), dados: { b: 'mudo' }, onclick: mudo }, V.mudo ? 'Ligar microfone' : 'Mudo'), h('button.b.p', { type: 'button', dados: { b: 'para' }, onclick: pararTudo }, 'Parar tudo'), h('button.b.p.perigo', { type: 'button', dados: { b: 'sair' }, onclick: () => desligar() }, 'Desligar')]);
  } else {
    const astro = (n, k) => h('div.astro', { class: `${k < 0 ? 'meio' : 'volta'} ${fala === n ? 'fala' : ''}`, style: k < 0 ? {} : { '--g': `${-90 + (360 / V.chamados.length) * k}deg` } }, avatar(app.bot(n), k < 0 ? 'grande' : 'medio'), h('span', nomeDe(n)));
    f.replaceChildren(); por(f, [h('div.call-topo', h('div', h('strong', V.chamados.length ? 'Ligação com o time' : `Ligação com ${nomeDe(lead)}`), h('span.sub', V.ligando ? 'Conectando…' : V.mudo ? 'Seu microfone está desligado' : V.comecou ? duracao(V.comecou) : '')), h('button.b', { type: 'button', dados: { b: 'menor' }, onclick: () => mudar(true) }, 'Diminuir')),
      h('div.orbita', { class: V.chamados.length ? '' : 'so' }, astro(lead, -1), V.chamados.map(astro)),
      h('div.legenda', { 'aria-live': 'polite' }, ult ? [h('span.sub', ult.quem === 'voce' ? 'Você' : nomeDe(ult.quem)), h('p', ult.texto)] : h('p.sub', V.ligando ? 'Preparando a voz.' : V.dica)),
      h('div.call-b', h('button', { type: 'button', 'aria-pressed': String(V.mudo), dados: { b: 'mudo' }, onclick: mudo }, h('span', icone('mic')), h('span', V.mudo ? 'Ligar microfone' : 'Mudo')), h('button', { type: 'button', dados: { b: 'para' }, onclick: pararTudo }, h('span', icone('parar')), h('span', 'Parar o time')), h('button.sair', { type: 'button', dados: { b: 'sair' }, onclick: () => desligar() }, h('span', icone('x')), h('span', 'Desligar')))]);
  }
  if (foco) f.querySelector(`[data-b="${foco}"]`)?.focus();
}
const pararTudo = () => fazer('parar-tudo', {}).then((r) => recado(r.texto), (e) => recado(e.message, true));
function fecharFalantes(manter = []) { for (const [n, f] of Object.entries(V.falantes)) if (!manter.includes(n)) { f.surdo?.(); f.pc.close(); f.audio?.remove(); delete V.falantes[n]; } }
export async function desligar(erro) {
  const s = V.sessao; V.vez++;
  clearInterval(V.timer); for (const t of V.mic?.getTracks() || []) t.stop();
  V.surdo?.(); V.surdo = null; V.pc?.close(); V.audio?.remove(); fecharFalantes();
  Object.assign(V, { pc: null, mic: null, audio: null, sessao: null, ligada: false, ligando: false, mudo: false, timer: null, desde: 0, legenda: [], chamados: [], pequena: false, comecou: null, canais: {}, guardados: {}, desdeCanal: 0 });
  faixa(); if (erro) recado(`Voz: ${erro}`, true);
  if (s) await postar('/api/voz/parar', { sessionId: s }).catch(() => {});
}
async function ligar(com, quem = com ? { bot: com } : {}) {
  if (V.ligada || V.ligando) return desligar();
  const vez = ++V.vez; const minha = () => vez === V.vez;
  V.ligando = true; V.com = com; V.lead = quem.bot || ''; V.estado = 'Conectando…'; V.chamados = []; V.dica = V.lead === 'dr-night' || app.bot(V.lead).comanda ? 'Pode falar do seu jeito: ele chama quem você quiser para a ligação.' : 'Pode falar do seu jeito.'; faixa();
  try {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).catch(() => { throw new Error('o navegador não deu acesso ao microfone'); });
    if (!minha()) { for (const t of mic.getTracks()) t.stop(); return; }
    V.mic = mic; const pc = V.pc = new RTCPeerConnection();
    for (const t of mic.getTracks()) pc.addTrack(t, mic);
    abrirCanal(pc, V, () => V.lead || 'night');
    pc.ontrack = (e) => aoSom(V, e.streams[0], () => { V.estado = 'O navegador bloqueou o som: clique na página'; faixa(); });
    pc.onconnectionstatechange = () => { if (pc === V.pc && pc.connectionState === 'failed') desligar('a conexão de áudio caiu'); };
    await pc.setLocalDescription(await pc.createOffer()); await esperarIce(pc, 2000);
    if (!minha()) return;
    const r = await postar('/api/voz/iniciar', { sdp: pc.localDescription.sdp, ...quem });
    if (!minha()) { if (r?.sessionId) postar('/api/voz/parar', { sessionId: r.sessionId }).catch(() => {}); return; }
    // Guarda já: se algo falhar daqui em diante, o desligar avisa o servidor.
    V.sessao = r?.sessionId || null; V.pronto?.();
    if (!r?.sdp || !r.sessionId) throw new Error(r?.texto || 'o DarkLune não abriu a voz');
    await pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
    if (!minha()) return;
    V.ligada = true; V.ligando = false; V.estado = 'Ouvindo'; V.comecou = new Date().toISOString(); V.timer = setInterval(() => { consultar(); if (V.ligada) faixa(); }, 1000); faixa(); consultar();
  } catch (e) { if (minha()) await desligar(e.message || String(e)); }
}
async function falante(nome, deNovo = false) {
  const vez = V.vez; const f = V.falantes[nome] = { pc: new RTCPeerConnection(), audio: null }; const vale = () => vez === V.vez && V.falantes[nome] === f;
  try {
    f.pc.addTransceiver('audio', { direction: 'recvonly' }); abrirCanal(f.pc, f, () => nome); f.pc.ontrack = (e) => aoSom(f, e.streams[0]);
    await f.pc.setLocalDescription(await f.pc.createOffer()); await esperarIce(f.pc, 2000);
    if (!vale()) return f.pc.close();
    const r = await postar('/api/voz/falante', { sdp: f.pc.localDescription.sdp, bot: nome });
    if (!r?.sdp) throw new Error(r?.texto || 'sem resposta');
    f.sessao = r.sessionId; f.pronto?.();
    if (vale()) await f.pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
  } catch (e) {
    if (V.falantes[nome] !== f) return;
    f.pc.close(); delete V.falantes[nome];
    if (!deNovo) { setTimeout(() => { if (vez === V.vez && V.chamados.includes(nome) && !V.falantes[nome]) falante(nome, true); }, 1200); return; }
    recado(`A voz do ${nomeDe(nome)} não abriu (${e.message}). Quem atendeu lê a fala dele.`, true);
  }
}
async function consultar() {
  if (!V.ligada || V.consultando) return;
  V.consultando = true; const vez = V.vez;
  try {
    const r = await Promise.race([postar('/api/voz/eventos', { desde: V.desde, desdeCanal: V.desdeCanal, esperar: true }), new Promise((_, n) => setTimeout(() => n(new Error('demorou')), 8000))]);
    if (vez !== V.vez) return;
    for (const c of r?.canal || []) { V.desdeCanal = Math.max(V.desdeCanal, c.n); porNoCanal(c.s, c.e); }
    for (const e of r?.eventos || []) {
      if (typeof e.n === 'number') V.desde = Math.max(V.desde, e.n);
      if (e.tipo === 'transcricao' || e.tipo === 'aviso') V.legenda = [...V.legenda.filter((x) => !x.parcial), { quem: e.papel === 'voce' ? 'voce' : e.quem || V.lead || 'night', texto: String(e.texto || ''), em: Date.now() }].slice(-2);
      else if (e.tipo === 'chamar') { const b = V.chamados = (e.bots || []).map(String); fecharFalantes(b); for (const n of b) if (!V.falantes[n]) falante(n); V.estado = b.length ? `Na ligação: ${b.join(', ')}` : 'Ouvindo'; }
      else if (e.tipo === 'fim') { await desligar(e.erro); return; }
    }
    if (r?.ativa === false && !r.eventos?.length) await desligar(); else { faixa(); setTimeout(consultar, 60); }
  } catch { /* o servidor está reiniciando: tenta no próximo segundo */ } finally { V.consultando = false; }
}
addEventListener('pagehide', () => { if (V.sessao) fetch('/api/voz/parar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: V.sessao, token: $('meta[name=night-token]').content }), keepalive: true }).catch(() => {}); });

/** O bot chamou a pessoa: toca na tela e ela atende (o navegador só abre o microfone com um toque dela). */
export function tocar({ lead, com }) {
  if (V.ligada || V.ligando || $('#tocando') || !navigator.mediaDevices?.getUserMedia) return;
  const nomes = com.map(nomeDe);
  const j = janela(`${nomeDe(lead)} está ligando`, [
    h('div.tocando', avatar(app.bot(lead), 'grande'), h('p', nomes.length ? `Com ${nomes.join(', ')}.` : 'Só você e ele.')),
    h('div.acoes.fim', h('button.b', { type: 'button', onclick: () => j.fechar() }, 'Agora não'), h('button.b.forte', { type: 'button', autofocus: true, onclick: () => { j.fechar(); ligar(com.length ? '@time' : lead, { bot: lead, com }); } }, 'Atender')),
  ], { aoFechar: () => clearTimeout(t) });
  j.d.id = 'tocando'; const t = setTimeout(() => j.fechar(), 60_000);
}

/** Num bot, liga para ele (e dá para chamar os outros falando). Num grupo, liga para todos dele. No DarkLune, escolhe. */
const botao = (rotulo, fn) => h('button.b.ligar', { type: 'button', title: rotulo, 'aria-label': rotulo, onclick: (e) => fn(e.currentTarget) }, icone('ligar'), h('span', 'Ligar'));
export function botaoDeVoz(canal) {
  if (!navigator.mediaDevices?.getUserMedia) return null;
  const lead = app.resumo.bots.find((b) => b.comanda)?.nome;
  if (canal.tipo === 'grupo') return lead || canal.bots.length ? botao('Ligar para o grupo', () => { ligar('@time', { bot: canal.bots.includes(lead) || !canal.bots.length ? lead : canal.bots[0], com: canal.bots, canal: canal.id }); }) : null;
  if (canal.id !== 'night') return botao(`Ligar para ${nomeDe(canal.nome)}`, () => { ligar(canal.nome); });
  return botao('Falar por voz', (b) => { if (V.ligada || V.ligando) return void desligar(); menu(b, [{ texto: 'Falar com o DarkLune', fn: () => { ligar(''); } }, lead ? { texto: 'Ligar para o time', fn: () => { ligar('@time', { bot: lead }); } } : null]); });
}
