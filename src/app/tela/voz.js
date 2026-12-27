// Voz ao vivo: direto do navegador com o serviço de voz (WebRTC); o DarkLune só apresenta os dois. Uma conversa por vez,
// que continua quando você troca de tela. Na ligação com o time, cada bot chamado ganha uma conexão, com a voz dele.
import { $, h, por, icone, postar, fazer, recado, menu, avatar, duracao, nomeDe, janela } from './nucleo.js';
import { cartaoDeAprovacao } from './inicio.js';
import { app } from './app.js';
import { escutarTom } from './tom.js';

const V = { pedidos: [], pc: null, mic: null, audio: null, sessao: null, com: null, ligada: false, ligando: false, mudo: false, timer: null, consultando: false, desde: 0, vez: 0, falantes: {}, legenda: [], estado: '', chamados: [], pequena: false, comecou: null, canais: {}, guardados: {}, desdeCanal: 0, conta: Promise.resolve() };

// Na voz direta (conta do ChatGPT ligada no DarkLune), os recados entre o DarkLune e a voz passam pelo canal da ligação,
// que só o navegador alcança: ele põe lá o que o servidor manda e conta ao servidor o que a voz pediu.
const cartoes = new Map();
V.vozes = [];
V.falando = null;
const CONTAR = ['delegation.created', 'turn.created', 'turn.done', 'session.closed', 'error'];
const letras = t => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
// O protocolo dá o mesmo turno a uma resposta curta e à espera antes da delegação.
const soEspera = (texto, aberta = false) => {
  const trecho = letras(texto);
  return aberta ? 'deixaeuver'.startsWith(trecho) : trecho === 'deixaeuver';
};
const pedeSilencio = (texto) => /^[\s,.!]*(?:para|sil[eê]ncio)[\s,.!]*$/i.test(texto)
  || (V.livre && /^[\s,.!]*(?:parar|pera a[ií]|aguenta)[\s,.!]*$/i.test(texto));

function comPalavra() {
  return !V.livre || !V.palavra || V.palavra === V.lead ? V : V.falantes[V.palavra];
}
function microfones() {
  const dono = comPalavra();
  const faixas = V.mic?.getAudioTracks() || [];
  // Desligue o anterior antes de liberar a cópia nova, inclusive na volta ao líder.
  for (const t of faixas) t.enabled = false;
  for (const f of Object.values(V.falantes)) if (f.silencio) f.silencio.enabled = false;
  if (V.mudo) return;
  if (dono === V) for (const t of faixas) t.enabled = true;
  else if (dono?.silencio) dono.silencio.enabled = true;
}
function passarPalavra(bot) {
  if (!V.livre) return;
  if (V.palavra !== bot) {
    comPalavra()?.esquecerFala?.();
    cortarSom();
    V.ouvindo = null;
    V.tempos = [];
    V.quieto = V.cartao = false;
    V.palavra = bot;
  }
  microfones();
}

const resultado = leitura => leitura && !leitura.partes[0].turnoPapo;
// A leitura só entra no canal entre turnos. Depois de enviada não há como pausá-la.
function lerProxima() {
  const leitura = V.filaLivre?.[0];
  if (!leitura || leitura.partes.at(-1).continua || V.ouvindo || V.som || V.aguardaPapo || V.quieto) return;
  const voz = [V, ...Object.values(V.falantes)].find(v => v.sessao === leitura.s);
  const canal = V.canais[leitura.s];
  if (!voz || voz.sobra || canal?.readyState !== 'open') return;
  try {
    const turno = leitura.partes[0].turnoPapo;
    if (turno && (turno !== voz.ultimaEntrada || voz.espera === 'silencio')) {
      V.filaLivre.shift();
      voz.contar?.({ type: 'som.aguardando', descartar: turno });
      return lerProxima();
    }
    for (const { continua, turnoPapo, entregaId, ...parte } of leitura.partes) canal.send(JSON.stringify(parte));
  } catch { return; }
  voz.espera = null;
  V.leitura = V.filaLivre.shift();
  leitura.iniciou = false;
  if (leitura.esperou) voz.contar?.({ type: 'som.aguardando', terminou: true });
  liberarSom(leitura.s);
  // Sem turn.created o servidor também desiste desta tentativa após seis segundos.
  V.limiteLeitura = setTimeout(() => fimDaLeitura(!!V.quieto), 6000);
}
function fimDaLeitura(preservar = true) {
  clearTimeout(V.limiteLeitura);
  const leitura = V.leitura;
  V.leitura = null;
  // Gerar texto não é tocar som. Só um resultado ainda inaudível ganha uma segunda tentativa.
  if (preservar && resultado(leitura) && !leitura.medida && !leitura.retomada) {
    leitura.retomada = leitura.esperou = true;
    V.filaLivre.unshift(leitura);
    const voz = [V, ...Object.values(V.falantes)].find(v => v.sessao === leitura.s);
    voz?.contar?.({ type: 'som.aguardando', silencio: V.quieto });
  }
  liberarSom(null);
  lerProxima();
}
const haCartao = () => V.pedidos.some(p => !V.palavra || !p.bot || p.bot === V.palavra);
function ouvirDono(id) {
  V.ouvindo = id;
  if (V.livre) {
    V.cartao = haCartao();
    clearTimeout(V.aguardaPapo);
    V.aguardaPapo = null;
    // Uma interjeição pode atravessar o papo. Preserve o turno e sua transcrição.
    if (V.papo && V.som && comPalavra()?.turno) {
      if (comPalavra().audio) comPalavra().audio.muted = true;
      return;
    }
    if (V.som) {
      const voz = [V, ...Object.values(V.falantes)].find(v => v.sessao === V.som);
      const leitura = V.leitura;
      // Antes do primeiro turn.created a ordem ainda está no canal. Reenviar geraria duas leituras.
      if (resultado(leitura) && !leitura.iniciou) {
        if (voz?.audio) voz.audio.muted = true;
        return;
      }
      if (voz?.turno) sobrou(voz);
      fimDaLeitura();
    }
    return;
  }
  // Som já ouvido continua até confirmar que foi fala, não eco ou ruído.
  if (!V.soou) for (const v of [V, ...Object.values(V.falantes)]) if (v.audio) v.audio.muted = true;
}
function porNoCanal(s, e) {
  // Recado local na mesma ordem das falas. Nunca vai para a OpenAI.
  if (V.livre && V.palavra && s !== comPalavra()?.sessao &&
      (e.channel === 'speakable' || e.type === 'som.cortar' || e.type === 'escuta.fim')) return;
  if (e.type === 'escuta.inicio') return ouvirDono('codex');
  if (e.type === 'som.cortar' && e.roda) {
    // Joel pode já ter falado enquanto o corte vinha do servidor.
    const voz = comPalavra();
    if (voz?.ordemLivre !== 'enviada') return;
    voz.ordemLivre = 'cancelada';
  }
  if (e.type === 'som.cortar') return cortarSom();
  if (e.type === 'som.liberar') {
    liberarSom(null);
    return liberarSom(s);
  }
  if (e.type === 'escuta.fim') {
    if (V.livre && V.ouvindo !== e.id) return;
    if (e.descartar) {
      V.tempos = []; cortarSom();
    }
    if (V.ouvindo !== e.id) return;
    V.ouvindo = null;
    if (V.livre) {
      const dono = comPalavra();
      if (e.silencio) silenciar();
      else if (V.retomar && !e.calado) {
        V.quieto = false;
        if (V.leitura) dono?.contar?.({ type: 'som.aguardando', terminou: true });
      }
      V.retomar = false;
      if (V.cartao || e.cartao) {
        clearTimeout(V.aguardaPapo); V.aguardaPapo = null;
      }
      V.cartao ||= e.cartao || e.calado;
      if ((V.cartao || V.quieto) && V.papo) { if (dono?.turno) sobrou(dono); liberarSom(null); }
      if (V.som && !V.quieto && dono?.audio && V.som === dono.sessao && !dono.velho) dono.audio.muted = false;
      lerProxima();
      return;
    }
    if (V.som) for (const v of [V, ...Object.values(V.falantes)]) {
      if (v.sessao === V.som && v.audio) v.audio.muted = !!v.velho;
    }
    for (const [id, fala] of V.retidas || []) porNoCanal(id, fala);
    V.retidas = [];
    return;
  }
  if (V.livre && e.channel === 'speakable') {
    // O aviso de saída do convidado pode vir no mesmo lote do último texto dele.
    const voz = [V, ...Object.values(V.falantes)].find(v => v.sessao === s);
    if (!voz) return;
    if (e.livre) {
      if (V.quieto) return;
      voz.ordemLivre = 'enviada';
      voz.espera = null;
      const { livre, ...ordem } = e;
      V.cartao = false;
      const c = V.canais[s];
      if (voz.sobra) { (voz.presas ||= []).push(e); return; }
      if (c?.readyState === 'open') c.send(JSON.stringify(ordem));
      else (V.guardados[s] ||= []).push(e);
      return;
    }
    const fila = V.filaLivre ||= [];
    if (e.entregaId && V.leitura?.s === s && V.leitura.partes[0].entregaId === e.entregaId) return;
    // Se o primeiro aviso se perdeu, confirme a espera sem enfileirar a entrega de novo.
    if (e.entregaId && fila.some(l => l.s === s && l.partes[0].entregaId === e.entregaId && !l.partes.at(-1).continua)) {
      if (!e.continua) voz.contar?.({ type: 'som.aguardando', silencio: V.quieto });
      return;
    }
    const ultima = fila.at(-1);
    if (ultima?.s === s && ultima.partes.at(-1).continua) ultima.partes.push(e);
    else {
      const esperou = !!(V.quieto || V.ouvindo || V.som || V.aguardaPapo || voz.sobra || fila.length);
      fila.push({ s, partes: [e], esperou });
      if (esperou) voz.contar?.({ type: 'som.aguardando', silencio: V.quieto });
    }
    return lerProxima();
  }
  if (e.continua) { e = { ...e }; delete e.continua; }
  if (V.direta && V.ouvindo && e.channel === 'speakable') {
    (V.retidas ||= []).push([s, e]);
    return;
  }
  const voz = V.direta && e.channel === 'speakable' && [V, ...Object.values(V.falantes)].find((v) => v.sessao === s);
  if (voz?.sobra) { (voz.presas ||= []).push(e); return; }
  const c = V.canais[s];
  if (c?.readyState === 'open') {
    try { c.send(JSON.stringify(e)); } catch { return; }
    if (V.direta && e.channel === 'speakable') liberarSom(s);
    return;
  }
  (V.guardados[s] ||= []).push(e);
}

// Silêncio preserva os resultados que ainda não tocaram. Só o corte definitivo esvazia a fila.
function silenciar() {
  V.quieto = true;
  V.retomar = false;
  // Ainda pode chegar o turno original. Mantenha a identificação e o prazo dele.
  if (V.livre && resultado(V.leitura) && !V.leitura.iniciou) {
    const voz = comPalavra();
    if (voz?.audio) voz.audio.muted = true;
    V.leitura.esperou = true;
    voz?.contar?.({ type: 'som.aguardando', silencio: true });
    return;
  }
  if (V.filaLivre?.length) comPalavra()?.contar?.({ type: 'som.aguardando', silencio: true });
  cortarSom(V.livre);
}

// A OpenAI não tem comando para largar uma fala. O resto dela sai mudo, e a próxima resposta espera esse resto acabar.
function cortarSom(preservarFila = false) {
  clearTimeout(V.aguardaPapo);
  V.aguardaPapo = null;
  if (!preservarFila) V.filaLivre = [];
  V.retidas = [];
  for (const id of Object.keys(V.guardados)) V.guardados[id] = V.guardados[id].filter((x) => x.channel !== 'speakable');
  for (const v of [V, ...Object.values(V.falantes)]) { v.presas = []; if (v.turno) sobrou(v); }
  fimDaLeitura(preservarFila);
}
function sobrou(v) {
  v.sobra = v.turno;
  (v.ignorados ||= new Set()).add(v.turno);
  clearTimeout(v.limite);
  v.limite = setTimeout(() => acabouSobra(v), 4000);
}
function acabouSobra(v) {
  clearTimeout(v.limite);
  // O limite venceu com a fala antiga ainda saindo: a nova vai, mas só ganha som quando o turno mudar.
  v.velho = v.turno === v.sobra ? v.sobra : null;
  v.sobra = null;
  for (const e of (v.presas || []).splice(0)) porNoCanal(v.sessao, e);
  if (V.livre) lerProxima();
}

function largarVelho(v) {
  if (!v.velho) return;
  v.velho = null;
  if (V.som === v.sessao && v.audio && !(V.ouvindo && !V.soou)) v.audio.muted = false;
}

function cancelarCauda() {
  clearTimeout(V.cauda?.minimo);
  clearTimeout(V.cauda?.silencio);
  clearTimeout(V.cauda?.teto);
  V.cauda = null;
}
function medirCauda(voz, id) {
  cancelarCauda();
  const cauda = V.cauda = {};
  const fim = () => {
    if (V.cauda !== cauda || V.som !== voz.sessao) return;
    if (!V.leitura || V.leitura.medida) voz.contar?.({ type: 'som.acabou', id });
    fimDaLeitura();
  };
  const silencio = () => {
    cauda.silencio = null;
    if (!cauda.minimo) fim();
  };
  cauda.minimo = setTimeout(() => {
    cauda.minimo = null;
    if (!cauda.silencio) fim();
  }, 350);
  cauda.ouviu = () => {
    clearTimeout(cauda.silencio);
    cauda.silencio = setTimeout(silencio, 300);
  };
  cauda.teto = setTimeout(fim, 2500);
}

// O canal pode gerar som sem pedido. Só a sessão que recebeu o texto tem permissão para tocar.
function liberarSom(sessao, papo = false) {
  const proxima = V.cauda;
  cancelarCauda();
  if (sessao === V.som && !proxima && !(V.papo && !papo)) return;
  V.papo = papo;
  V.som = sessao;
  V.soou = false;
  clearInterval(V.medindo);
  for (const v of [V, ...Object.values(V.falantes)]) {
    if (v.audio) v.audio.muted = !sessao || v.sessao !== sessao || !!v.velho || !!(V.livre && V.ouvindo);
  }
  const voz = sessao && [V, ...Object.values(V.falantes)].find((v) => v.sessao === sessao);
  if (!voz) return;
  if (voz.audio?.paused) voz.audio.play()?.catch(() => {});
  const leitura = V.leitura;
  const tempo = papo || leitura?.medida ? null : V.tempos?.shift();
  const fim = V.fim;
  const inicio = performance.now();
  // turn.created marca geração. O nível no receptor mede a chegada do áudio de fato.
  let lendo = false;
  V.medindo = setInterval(async () => {
    if (performance.now() - inicio > 120000 || voz.pc?.connectionState === 'closed') return clearInterval(V.medindo);
    if (!voz.audio || voz.audio.muted || voz.audio.paused || (leitura && !voz.turno && !V.cauda)) return;
    if (V.soou && !V.cauda) return;
    let recebeu = voz.pc?.getReceivers?.().some((r) => r.track?.kind === 'audio' &&
      r.getSynchronizationSources?.().some((x) => x.audioLevel > 0.008));
    // O áudio da OpenAI não traz o nível em cada pacote: ali vale a medida da conexão.
    if (!recebeu && voz.pc?.getStats && !lendo) {
      lendo = true;
      const medida = V.medindo;
      try { for (const x of (await voz.pc.getStats()).values()) if (x.type === 'inbound-rtp' && x.kind === 'audio' && x.audioLevel > 0.008) recebeu = true; } catch { /* a ligação fechou */ }
      lendo = false;
      if (medida !== V.medindo || V.som !== sessao || voz.audio.muted) return;
    }
    if (!recebeu) return;
    V.cauda?.ouviu();
    if (V.soou) return;
    V.soou = true;
    // Papo da própria voz não é a resposta de um pedido entregue.
    if (papo || leitura?.medida) return;
    if (leitura) leitura.medida = true;
    (V.livre ? voz : V).contar?.({ type: 'som.iniciou' });
    if (!tempo || !fim) return;
    const total = Math.round(performance.now() - fim);
    console.info('[voz]', tempo.bot, { ateTextoMs: tempo.ms, doTextoAoSomMs: total - tempo.ms, ateSomMs: total });
  }, 60);
}
function abrirCanal(pc, dono, quem) {
  const c = pc.createDataChannel('oai-events'); let espera = [];
  const contar = (e) => { const s = dono.sessao; if (!s) { espera.push(e); return; } const mandar = () => postar('/api/voz/canal', { sessionId: s, eventos: [e] }); V.conta = V.conta.then(() => mandar().catch(() => new Promise((ok) => setTimeout(ok, 500)).then(mandar))).catch(() => {}); };
  dono.contar = contar;
  dono.espera = null;
  const pronto = () => {
    const s = dono.sessao;
    if (!s) return;
    V.canais[s] = c;
    if (c.readyState === 'open') {
      if (dono !== V && V.direta && !dono.avisou && dono.audio) {
        dono.avisou = true;
        contar({ type: 'canal.aberto' });
      }
      for (const e of V.guardados[s] || []) porNoCanal(s, e);
      delete V.guardados[s];
      if (V.livre) lerProxima();
    }
    for (const e of espera) contar(e);
    espera = [];
  };

  c.onopen = pronto; dono.pronto = pronto; let parcial = null;
  let entrada = '', saida = '', turnoDoJoel, fechado = '', ultimaFala, ultimoTurno, respondendo;
  const turnos = new Map();
  function dadosDoTurno(id) {
    if (!turnos.has(id)) turnos.set(id, { pedidos: new Set() });
    return turnos.get(id);
  }
  if (dono !== V) c.onclose = dono.caiu = () => {
    if (!V.livre || V.falantes[quem()] !== dono || dono.fechou) return;
    dono.fechou = true;
    if (dono === comPalavra()) fecharFala();
    contar({ type: 'session.closed' });
  };
  // Com a voz calada, a OpenAI mantém um turno só, aberto a ligação inteira. O fim de cada fala é o pedido que ela
  // entrega (delegation.created); se ela não entregar, vale o silêncio depois da última palavra.
  let fala = null, nFala = 0, reserva;
  const entregas = new Set();
  const aguardar = id => c.send(JSON.stringify({
    type: 'delegation.context.append', delegation_item_id: id, channel: 'commentary',
    content: [{ type: 'input_text', text: 'Aguarde em silêncio. Não repita o pedido.' }],
  }));
  dono.esquecerFala = () => {
    clearTimeout(reserva);
    fala = turnoDoJoel = ultimaFala = parcial = null;
    entrada = fechado = '';
  };
  const fecharFala = () => {
    clearTimeout(reserva);
    if (!fala) return;
    // Desligou antes de a fala fechar: ela não vai para a ligação seguinte.
    if (dono.pc !== pc || dono !== comPalavra()) return dono.esquecerFala();
    const turn = { id: fala, role: 'user', transcript: entrada };
    ultimaFala = entrada.trim() ? fala : null;
    if (V.livre && entrada.trim()) fechado = (fechado + ' ' + entrada.trim()).trim();
    fala = null; entrada = ''; parcial = null;
    V.fim = performance.now();
    if (pedeSilencio(turn.transcript)) silenciar();
    // A confirmação da escuta já existente distingue a fala de Joel de eco e ruído.
    else if (V.livre && V.quieto) V.retomar = !!letras(turn.transcript);
    if (V.livre && V.papo && V.som && turn.transcript.trim().split(/\s+/).length > 2) {
      if (dono.turno) sobrou(dono);
      fimDaLeitura();
    }
    if (V.livre && (!V.quieto || V.retomar)) {
      // A voz pode ficar em silêncio. Nesse caso a leitura não espera para sempre.
      clearTimeout(V.aguardaPapo);
      V.aguardaPapo = setTimeout(() => { V.aguardaPapo = null; lerProxima(); }, 1500);
    }
    contar({ type: 'turn.done', turn });
  };
  const abrirFala = () => {
    if (!fala) {
      dono.ordemLivre = null;
      V.retomar = false;
      fala = `fala-${++nFala}`;
      dono.ultimaEntrada = fala;
      dono.espera = null;
      const turn = { id: fala, role: 'user' };
      if (V.livre && V.soou && V.papo && parcial?.quem === quem()) turn.caixa = parcial.texto;
      ouvirDono(fala);
      contar({ type: 'turn.created', turn });
    }
    clearTimeout(reserva);
    reserva = setTimeout(fecharFala, 2500);
  };
  c.onmessage = ({ data }) => {
    if (dono.fechou || dono.pc !== pc || (dono !== V && V.falantes[quem()] !== dono)) return;
    let e; try { e = JSON.parse(data); } catch { return; }
    if (!e || typeof e.type !== 'string') return;
    const ouve = dono === comPalavra();
    if (V.livre && !ouve && (e.turn?.role === 'user' || e.type === 'input_transcript.added' || e.type === 'delegation.created')) return;
    const porFalas = V.livre || (V.direta && V.pelaTranscricao && dono === V);
    if (porFalas && e.turn?.role === 'user') {
      if (e.type === 'turn.created') {
        if (V.livre) {
          // A primeira palavra chega antes de a OpenAI abrir o turno: ela já é desta fala.
          if (turnoDoJoel) fecharFala();
          turnoDoJoel = e.turn.id;
          fechado = ''; ultimaFala = null;
        }
        if (typeof e.turn.transcript !== 'string' || e.turn.transcript.trim()) abrirFala();
      } else if (e.type === 'turn.done') {
        if (V.livre) {
          if ((turnoDoJoel && e.turn.id !== turnoDoJoel) || turnos.get(e.turn.id)?.fechado) return;
          // O fim real inclui também as falas que já entregamos neste turno.
          const total = e.turn.transcript?.trim() || '';
          if ((fala || turnoDoJoel) && !entrada.trim() && total.startsWith(fechado)) {
            entrada = total.slice(fechado.length).trim();
            if (entrada) abrirFala();
          }
          turnoDoJoel = null;
        } else if (fala && !entrada.trim()) entrada = e.turn.transcript || '';
        fecharFala();
        if (V.livre) {
          // Uma delegação ainda pode chegar depois de Joel começar o turno seguinte.
          ultimoTurno = dadosDoTurno(e.turn.id);
          ultimoTurno.pendente = ultimaFala;
          ultimoTurno.fechado = true;
          ultimaFala = null;
        }
      }
      return;
    }
    if (porFalas && e.type === 'input_transcript.added' && e.item?.text?.trim()) abrirFala();
    if ((V.direta || V.pelaTranscricao) && ouve && e.type === 'input_transcript.added' && typeof e.item?.text === 'string') {
      entrada = (entrada + e.item.text).slice(0, 4000);
      if (pedeSilencio(entrada)) silenciar();
    }
    if ((V.direta || V.pelaTranscricao) && ouve && e.turn?.role === 'user') {
      if (V.direta && e.type === 'turn.created') ouvirDono(e.turn.id);
      if (e.type === 'turn.done') {
        V.fim = performance.now();
        if (typeof e.turn.transcript !== 'string' || !e.turn.transcript.trim()) e.turn.transcript = entrada;
        if (pedeSilencio(e.turn.transcript)) silenciar();
        entrada = '';
      }
    }
    if (V.livre && e.type === 'session.closed' && dono !== V) return dono.caiu();
    if (V.direta && e.turn?.role === 'assistant') {
      if (e.type === 'turn.created') {
        // A abertura pode trazer o começo da mesma frase que continua nos deltas.
        saida = e.turn.transcript || '';
        respondendo = !V.leitura && !turnoDoJoel ? ultimoTurno : null;
        if (respondendo && saida) respondendo.resposta = saida;
        dono.turno = e.turn.id;
        largarVelho(dono);
        if (V.livre && V.leitura?.s === dono.sessao) {
          // A geração chegou enquanto Joel pediu silêncio. Descarte o áudio e guarde o texto.
          if (V.quieto) {
            sobrou(dono);
            fimDaLeitura();
            return;
          }
          V.leitura.iniciou = true;
          clearTimeout(V.limiteLeitura);
          V.limiteLeitura = setTimeout(fimDaLeitura, 120000);
        }
        if (V.livre && ouve) {
          clearTimeout(V.aguardaPapo); V.aguardaPapo = null;
          if (!V.leitura && (dono.espera || V.cartao || V.falando || dono.ordemLivre === 'cancelada' || soEspera(e.turn.transcript))) {
            sobrou(dono);
            return;
          }
        }
        // Só a voz com a palavra pode abrir o som por conta própria.
        if (V.som === dono.sessao) cancelarCauda();
        // Na retomada, liberarSom mantém o áudio mudo até escuta.fim desta fala.
        if (V.livre && ouve && !V.som && (!V.quieto || (V.retomar && V.ouvindo))) liberarSom(dono.sessao, true);
        if (V.som !== dono.sessao) { sobrou(dono); return; }
      } else if (e.type === 'turn.done') {
        if (V.livre && dono.turno === e.turn.id && (!e.turn.transcript?.trim() || saida.endsWith(e.turn.transcript))) e.turn.transcript = saida;
        if (respondendo && dono.turno === e.turn.id && V.papo && e.turn.transcript) respondendo.resposta = e.turn.transcript;
        if (dono.turno === e.turn.id) dono.turno = null;
        if (dono.velho === e.turn.id) largarVelho(dono);
        if (dono.sobra === e.turn.id) acabouSobra(dono);
        if (dono.ignorados?.delete(e.turn.id)) {
          if (V.livre && dono.informado === e.turn.id) contar({ type: 'turn.done', turn: { id: e.turn.id, role: 'assistant', papo: dono.eraPapo, transcript: dono.eraPapo ? (saida || e.turn.transcript) : undefined } });
          return;
        }
      }
      // O fim da geração pode chegar antes dos últimos pacotes de áudio.
      if (e.type === 'turn.done' && !dono.turno && V.som === dono.sessao) {
        medirCauda(dono, e.turn.id);
      }
    }
    if (V.direta && e.type === 'output_transcript.added' && V.som !== dono.sessao) return;
    if (V.livre && e.type === 'output_transcript.added' && typeof e.item?.text === 'string') {
      saida += e.item.text;
      if (respondendo && V.papo && dono.turno) respondendo.resposta = saida;
    }
    // A legenda anda junto com a fala; a frase inteira chega depois pelo servidor.
    const papel = e.type === 'output_transcript.added' ? quem() : e.type === 'input_transcript.added' && ouve ? 'voce' : null;
    if (papel && typeof e.item?.text === 'string') { if (parcial?.quem !== papel || Date.now() - parcial.em > 4000) { parcial = { quem: papel, texto: '', em: 0, parcial: true }; V.legenda = [...V.legenda, parcial].slice(-2); } parcial.texto = (parcial.texto + e.item.text).slice(-400); parcial.em = Date.now(); faixa(); }
    if (e.type === 'turn.done') parcial = null;
    if (!CONTAR.includes(e.type)) return;
    if (e.type === 'turn.created' || e.type === 'turn.done') {
      const turn = { id: e.turn?.id, role: e.turn?.role };
      if (V.livre && turn.role === 'assistant') {
        turn.papo = !!V.papo;
        dono.informado = turn.id;
        dono.eraPapo = turn.papo;
      }
      if (e.type === 'turn.done') turn.transcript = e.turn?.transcript;
      contar({ type: e.type, turn });
    } else if (e.type === 'delegation.created') {
      if (V.livre && e.item?.id) {
        // Uma retransmissão não pode criar outra fala antes de o servidor reconhecer o id.
        if (entregas.has(e.item.id)) return;
        entregas.add(e.item.id);
        // O cartão só recebe a transcrição do microfone. Não feche a fala com o resumo do modelo.
        if (haCartao()) return aguardar(e.item.id);
      }
      let turno = e.item?.user_bidi_turn_id ?? e.item?.turn_id ?? e.turn_id;
      let silencio = false, tarefa = false;
      const conteudo = e.item?.content?.[0];
      if (V.livre && typeof conteudo?.text === 'string' && conteudo.text.trimStart().startsWith('{')) {
        try {
          const pedido = JSON.parse(conteudo.text);
          if (typeof pedido?.silencio === 'boolean' && typeof pedido.fala === 'string' && typeof pedido.tarefa === 'boolean') {
            silencio = pedido.silencio;
            tarefa = pedido.tarefa;
            conteudo.text = pedido.fala;
          }
        } catch { /* Uma delegação comum pode conter texto livre. */ }
      }
      const dados = V.livre && turno ? dadosDoTurno(turno) : null;
      if (dados) {
        const texto = letras(e.item?.content?.[0]?.text);
        const aberta = dados === respondendo && V.papo && dono.turno;
        const respondeu = letras(dados.resposta) && !soEspera(dados.resposta, aberta);
        const atendido = dados.fechado && !dados.pendente && dados.pedidos.size;
        if (dados.pedidos.has(texto) || respondeu || atendido) return aguardar(e.item.id);
        if (aberta) { sobrou(dono); liberarSom(null); }
        dados.pedidos.add(texto);
      }
      if (dados?.fechado) {
        turno = dados.pendente;
        dados.pendente = null;
      } else if (porFalas) {
        // Sem legenda parcial, a entrega traz as palavras desse trecho. Uma voz que
        // só recebeu a palavra por contexto não ouviu uma nova fala do Joel.
        const texto = e.item?.content?.[0]?.text;
        const mesmoTurno = turnoDoJoel && (!turno || turno === turnoDoJoel);
        if (V.livre && mesmoTurno && (fala || !ultimaFala) && !entrada.trim() && texto?.trim()) {
          abrirFala();
          entrada = texto;
        }
        fecharFala();
        turno = ultimaFala;
        ultimaFala = null;
      }
      if (V.livre) {
        // A entrega já decidiu quem responde. Não abra o som para uma frase de espera.
        dono.espera = silencio ? 'silencio' : 'resultado';
        if (silencio) {
          silenciar();
          if (!tarefa && (!e.item?.user_bidi_turn_id || dados.pedidos.size < 2)) return aguardar(e.item.id);
        }
      }
      // O id local identifica o trecho transcrito. O original liga trechos da mesma fala.
      contar({ type: e.type, item: { id: e.item?.id, turn_id: turno, content: e.item?.content,
        ...(V.livre && e.item?.user_bidi_turn_id ? { user_bidi_turn_id: e.item.user_bidi_turn_id } : {}),
        ...(silencio && !tarefa ? { soSilencio: true } : {}), ...(tarefa ? { tarefa } : {}) } });
    } else contar({ type: e.type, error: { code: e.error?.code } });
  };
}

function aoSom(v, stream, bloqueou) {
  if (!v.audio) { v.audio = h('audio', { autoplay: true, playsinline: true, hidden: true }); document.body.append(v.audio); }
  v.audio.muted = V.direta || V.pelaTranscricao ? V.som !== v.sessao || (!!V.ouvindo && !V.soou) : v === V && Boolean(V.falando);
  v.audio.srcObject = stream; v.audio.play()?.catch(() => bloqueou?.());
  v.pronto?.();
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
  for (const id of cartoes.keys()) if (!V.pedidos.some((a) => a.id === id)) cartoes.delete(id);
  let f = $('#voz');
  if (!V.ligada && !V.ligando) { f?.remove(); return; }
  if (f && f.classList.contains('call') === V.pequena) { f.remove(); f = null; }
  if (!f) { f = h(V.pequena ? 'div.voz' : 'div.call', { id: 'voz', role: 'region', 'aria-label': 'Ligação' }); document.body.append(f); }
  const lead = V.lead || 'night'; const ult = V.legenda.at(-1);
  const fala = (V.livre && V.palavra) || V.falando || (ult && !V.chamados.includes(ult.quem) && Date.now() - ult.em < 6000 ? ult.quem : null);
  const mudar = (v) => { V.pequena = v; faixa(); };
  const mudo = () => { V.mudo = !V.mudo; microfones(); faixa(); };
  const foco = f.contains(document.activeElement) ? document.activeElement.dataset.b : null;
  if (V.pequena) {
    f.replaceChildren(); por(f, [avatar(app.bot(fala && fala !== 'voce' ? fala : lead), '', fala && fala !== 'voce' ? 'fala' : ''), h('button.voz-t', { type: 'button', title: 'Abrir a ligação', onclick: () => mudar(false) }, h('strong', 'Na ligação'), h('span.sub.uma', ult ? ult.texto : V.estado)),
      h('button.b.p', { type: 'button', 'aria-pressed': String(V.mudo), dados: { b: 'mudo' }, onclick: mudo }, V.mudo ? 'Ligar microfone' : 'Mudo'), h('button.b.p', { type: 'button', dados: { b: 'para' }, onclick: pararTudo }, 'Parar tudo'), h('button.b.p.perigo', { type: 'button', dados: { b: 'sair' }, onclick: () => desligar() }, 'Desligar')]);
  } else {
    const astro = (n, k) => h('div.astro', { title: V.livre && V.palavra === n ? 'Com a palavra' : '', class: `${k < 0 ? 'meio' : 'volta'} ${fala === n ? 'fala' : ''} ${V.livre && V.palavra === n ? 'palavra' : ''}`, style: k < 0 ? {} : { '--g': `${-90 + (360 / V.chamados.length) * k}deg` } }, avatar(app.bot(n), k < 0 ? 'grande' : 'medio'), h('span', nomeDe(n)));
    const ids = V.pedidos.map((a) => a.id).join(',');
    const painel = f.querySelector('.call-pedidos');
    // O relógio atualiza a cada segundo. Preserve foco, rolagem e texto em edição.
    if (painel && painel.dataset.ids === ids) {
      painel.previousElementSibling.replaceWith(topo());
      painel.nextElementSibling.replaceWith(legenda());
      f.lastElementChild.replaceWith(botoes());
      return;
    }
    function topo() { return h('div.call-topo', h('div', h('strong', V.chamados.length ? 'Ligação com o time' : `Ligação com ${nomeDe(lead)}`), h('span.sub', V.ligando ? 'Conectando…' : V.mudo ? 'Seu microfone está desligado' : V.comecou ? duracao(V.comecou) : '')), h('button.b', { type: 'button', dados: { b: 'menor' }, onclick: () => mudar(true) }, 'Diminuir')); }
    const meio = ids ? h('div.call-pedidos', { dados: { ids } }, V.pedidos.map((a) => {
      // O próprio cartão guarda assunto, texto e o estado de edição.
      if (!cartoes.has(a.id)) cartoes.set(a.id, cartaoDeAprovacao(a, () => {
        V.pedidos = V.pedidos.filter((x) => x.id !== a.id);
        faixa();
      }));
      return cartoes.get(a.id);
    })) : h('div.orbita', { class: V.chamados.length ? '' : 'so' }, astro(lead, -1), V.chamados.map(astro));
    function legenda() { return h('div.legenda', { 'aria-live': 'polite' }, ult ? [h('span.sub', ult.quem === 'voce' ? 'Você' : nomeDe(ult.quem)), h('p', ult.texto)] : h('p.sub', V.ligando ? 'Preparando a voz.' : V.dica)); }
    function botoes() { return h('div.call-b', h('button', { type: 'button', 'aria-pressed': String(V.mudo), dados: { b: 'mudo' }, onclick: mudo }, h('span', icone('mic')), h('span', V.mudo ? 'Ligar microfone' : 'Mudo')), h('button', { type: 'button', dados: { b: 'para' }, onclick: pararTudo }, h('span', icone('parar')), h('span', 'Parar o time')), h('button.sair', { type: 'button', dados: { b: 'sair' }, onclick: () => desligar() }, h('span', icone('x')), h('span', 'Desligar'))); }
    f.replaceChildren(); por(f, [topo(), meio, legenda(), botoes()]);
  }
  if (foco) f.querySelector(`[data-b="${foco}"]`)?.focus();
}
const pararTudo = () => fazer('parar-tudo', {}).then((r) => recado(r.texto), (e) => recado(e.message, true));
function falando(bot) {
  V.falando = bot;
  if (!V.direta && !V.pelaTranscricao && V.audio) V.audio.muted = Boolean(bot);
}
function fecharFalante(nome) {
  const f = V.falantes[nome];
  if (!f) return;
  if (V.filaLivre) V.filaLivre = V.filaLivre.filter(x => x.s !== f.sessao);
  if (V.som && V.som === f.sessao) fimDaLeitura(false);
  else if (V.livre) lerProxima();
  clearTimeout(f.limite); f.presas = []; f.sobra = f.turno = f.velho = null;
  delete V.falantes[nome];
  if (V.falando === nome) falando(null);
  if (f.sessao) { delete V.canais[f.sessao]; delete V.guardados[f.sessao]; }
  f.surdo?.(); f.silencio?.stop(); f.pc.close();
  if (f.audio) { f.audio.pause(); f.audio.srcObject = null; f.audio.remove(); }
}
function ajustarVozes(bots) {
  V.vozes = bots;
  if (V.falando && !bots.includes(V.falando)) falando(null);
  for (const nome of Object.keys(V.falantes)) if (!bots.includes(nome)) fecharFalante(nome);
  for (const nome of bots) if (!V.falantes[nome]) falante(nome);
}
export async function desligar(erro) {
  const s = V.sessao, livre = V.livre; V.vez++;
  V.palavra = null;
  clearTimeout(V.aguardaPapo); clearTimeout(V.limiteLeitura);
  V.aguardaPapo = V.leitura = null; V.filaLivre = []; V.cartao = V.livre = false;
  liberarSom(null); V.tempos = []; V.fim = null; V.ouvindo = null; V.retidas = []; V.contar = null; clearTimeout(V.limite); V.turno = V.sobra = V.velho = null; V.ignorados = null; V.presas = [];
  clearInterval(V.timer); for (const t of V.mic?.getTracks() || []) t.stop();
  falando(null); ajustarVozes([]);
  V.surdo?.(); V.surdo = null; V.pc?.close(); V.audio?.remove();
  V.consultando = false;
  Object.assign(V, { pedidos: [], pc: null, mic: null, audio: null, sessao: null, ligada: false, ligando: false, mudo: false, timer: null, desde: 0, legenda: [], chamados: [], pequena: false, comecou: null, canais: {}, guardados: {}, desdeCanal: 0 });
  faixa(); if (erro) recado(`Voz: ${erro}`, true);
  if (s) {
    // Dê tempo à última transcrição que já saiu da caixa, mesmo no clique de desligar.
    if (livre) await Promise.race([V.conta, new Promise(ok => setTimeout(ok, 800))]);
    await postar('/api/voz/parar', { sessionId: s }).catch(() => {});
  }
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
    pc.ontrack = (e) => aoSom(V, e.streams[0] || new MediaStream([e.track]), () => { V.estado = 'O navegador bloqueou o som: clique na página'; faixa(); });
    pc.onconnectionstatechange = () => { if (pc === V.pc && pc.connectionState === 'failed') desligar('a conexão de áudio caiu'); };
    await pc.setLocalDescription(await pc.createOffer()); await esperarIce(pc, 2000);
    if (!minha()) return;
    const r = await postar('/api/voz/iniciar', { sdp: pc.localDescription.sdp, ...quem });
    if (!minha()) { if (r?.sessionId) postar('/api/voz/parar', { sessionId: r.sessionId }).catch(() => {}); return; }
    // Guarda já: se algo falhar daqui em diante, o desligar avisa o servidor.
    V.sessao = r?.sessionId || null; V.porVez = r?.porVez === true; V.direta = r?.direta === true; V.pelaTranscricao = !!r?.pelaTranscricao; V.livre = !!r?.livre && V.direta; if (V.livre && r.lead) V.lead = r.lead; V.palavra = V.livre ? V.lead : null; V.quieto = false; V.tempos = []; V.pronto?.();
    if (!r?.sdp || !r.sessionId) throw new Error(r?.texto || 'o DarkLune não abriu a voz');
    await pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
    if (!minha()) return;
    V.ligada = true; V.ligando = false; V.estado = 'Ouvindo'; V.comecou = new Date().toISOString(); V.timer = setInterval(() => { consultar(); if (V.ligada) faixa(); }, 1000); faixa(); consultar();
  } catch (e) { if (minha()) await desligar(e.message || String(e)); }
}
// O relógio da conversa no ChatGPT só anda enquanto chega som. Quem só escutava ficava parado e caía sem falar nada:
// cada convidado manda silêncio pela sua cópia até receber a palavra.
function calar(f) { const t = V.mic.getAudioTracks()[0].clone(); t.enabled = false; f.silencio = t; f.pc.addTrack(t, new MediaStream([t])); }
async function falante(nome, deNovo = false) {
  const vez = V.vez; const f = V.falantes[nome] = { pc: new RTCPeerConnection(), audio: null }; const vale = () => vez === V.vez && V.falantes[nome] === f;
  try {
    calar(f); if (V.livre) microfones(); abrirCanal(f.pc, f, () => nome);
    f.pc.ontrack = (e) => { if (vale()) aoSom(f, e.streams[0] || new MediaStream([e.track]), () => { V.estado = 'O navegador bloqueou o som: clique na página'; faixa(); }); };
    f.pc.onconnectionstatechange = () => {
      if (!vale() || f.pc.connectionState !== 'failed') return;
      if (V.livre && f.sessao) f.caiu();
      fecharFalante(nome);
      if (!V.livre && V.ligada && V.vozes.includes(nome)) falante(nome);
    };
    await f.pc.setLocalDescription(await f.pc.createOffer()); await esperarIce(f.pc, 2000);
    if (!vale()) return f.pc.close();
    const r = await postar('/api/voz/falante', { sessionId: V.sessao, sdp: f.pc.localDescription.sdp, bot: nome });
    if (!vale()) return;
    if (!r?.sdp) throw new Error(r?.texto || 'sem resposta');
    f.sessao = r.sessionId; f.pronto?.();
    if (vale()) await f.pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
  } catch (e) {
    if (V.falantes[nome] !== f) return;
    fecharFalante(nome);
    if (!deNovo) setTimeout(() => {
      if (vez === V.vez && V.ligada && V.vozes.includes(nome) && !V.falantes[nome]) falante(nome, true);
    }, 1200);
  }
}
async function consultar() {
  if (!V.ligada || V.consultando) return;
  V.consultando = true; const vez = V.vez;
  try {
    const r = await Promise.race([postar('/api/voz/eventos', { sessionId: V.sessao, desde: V.desde, desdeCanal: V.desdeCanal, esperar: true }), new Promise((_, n) => setTimeout(() => n(new Error('demorou')), 8000))]);
    if (vez !== V.vez) return;
    V.pedidos = r?.aprovacoes || [];
    for (const e of r?.eventos || []) {
      if (typeof e.n === 'number') V.desde = Math.max(V.desde, e.n);
      if (e.tipo === 'transcricao' || e.tipo === 'aviso') V.legenda = [...V.legenda.filter((x) => !x.parcial), { quem: e.papel === 'voce' ? 'voce' : e.quem || V.lead || 'night', texto: String(e.texto || ''), em: Date.now() }].slice(-2);
      else if (e.tipo === 'chamar') {
        const b = V.chamados = (e.bots || []).map(String);
        if (V.falando && !b.includes(V.falando)) falando(null);
        if (V.vozes.some((n) => !b.includes(n))) ajustarVozes(V.vozes.filter((n) => b.includes(n)));
        if (!V.porVez) ajustarVozes(b); /* servidor velho */ V.estado = b.length ? `Na ligação: ${b.join(', ')}` : 'Ouvindo';
      }
      else if (e.tipo === 'palavra') passarPalavra(e.bot);
      else if (e.tipo === 'vozes') ajustarVozes((e.bots || []).map(String));
      else if (e.tipo === 'textoPronto' && V.direta) V.tempos.push(e);
      else if (e.tipo === 'falando') falando(V.vozes.includes(e.bot) ? e.bot : null);
      else if (e.tipo === 'fim') { await desligar(e.erro); return; }
    }
    for (const c of r?.canal || []) { V.desdeCanal = Math.max(V.desdeCanal, c.n); porNoCanal(c.s, c.e); }
    if (r?.ativa === false) await desligar(); else { faixa(); setTimeout(consultar, 60); }
  } catch { /* o servidor está reiniciando: tenta no próximo segundo */ } finally { if (vez === V.vez) V.consultando = false; }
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
