// Voz ao vivo: direto do navegador com o serviço de voz (WebRTC); o DarkLune só apresenta os dois. Uma conversa por vez,
// que continua quando você troca de tela. Na ligação com o time, cada bot chamado ganha uma conexão, com a voz dele.
import { $, h, por, icone, postar, fazer, recado, menu, avatar, duracao, nomeDe, janela } from './nucleo.js';
import { cartaoDeAprovacao } from './inicio.js';
import { app } from './app.js';
import { enviarGravado, gravado, gravando, gravarRecado } from './recado.js';
import { escutarTom } from './tom.js';
import { temAsiatico, rapida, precisaDeLeitura, leitura } from './roma.js';

const V = { pedidos: [], pc: null, mic: null, audio: null, sessao: null, com: null, ligada: false, ligando: false, mudo: false, timer: null, consultando: false, desde: 0, vez: 0, falantes: {}, legenda: [], estado: '', chamados: [], pequena: false, comecou: null, canais: {}, guardados: {}, desdeCanal: 0, conta: Promise.resolve() };

// Na voz direta (conta do ChatGPT ligada no DarkLune), os recados entre o DarkLune e a voz passam pelo canal da ligação,
// que só o navegador alcança: ele põe lá o que o servidor manda e conta ao servidor o que a voz pediu.
const cartoes = new Map();
const sessoesFechadas = new Set();
const entregasOuvidas = new Set();
V.vozes = [];
V.falando = null;
const CONTAR = ['delegation.created', 'turn.created', 'turn.done', 'session.closed', 'error'];
/** Escreve na transcrição. A frase inteira do servidor assume o lugar do que foi aparecendo durante a fala. */
function porFala(quem, texto, parcial = false, turno, sessao) {
  const mesma = turno && V.legenda.find(x => x.quem === quem && x.turno === turno && x.sessao === sessao);
  if (parcial) {
    if (mesma) return mesma;
    for (const x of V.legenda) if (x.quem === quem) x.parcial = false;
    const nova = { quem, texto, turno, sessao, em: Date.now(), parcial: true, espera: true };
    V.legenda = [...V.legenda, nova].slice(-150);
    return nova;
  }
  const abertas = V.legenda.filter(x => x.quem === quem && x.espera && (!turno || !x.turno) && (!sessao || x.sessao === sessao));
  const comeco = letras(texto).slice(0, 12);
  const dela = mesma || abertas.find(x => comeco.startsWith(letras(x.texto).slice(0, 12))) || abertas.at(-1);
  if (dela) return Object.assign(dela, { texto, turno, sessao, parcial: false, espera: false });
  const nova = { quem, texto, turno, sessao, em: Date.now() };
  // O que você disse vem antes da resposta que já começou a aparecer.
  let fim = V.legenda.length;
  if (quem === 'voce') while (fim && V.legenda[fim - 1].parcial) fim--;
  V.legenda = [...V.legenda.slice(0, fim), nova, ...V.legenda.slice(fim)].slice(-150);
  return nova;
}
const letras = t => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const pedeSilencio = (texto) => /^[\s,.!]*(?:para|sil[eê]ncio)[\s,.!]*$/i.test(texto)
  || (V.livre && /^[\s,.!]*(?:parar|pera a[ií]|aguenta)[\s,.!]*$/i.test(texto));

function comPalavra() {
  return !V.livre || !V.palavra || V.palavra === V.lead ? V : V.falantes[V.palavra];
}
function podeFalar(v) {
  return v === comPalavra() && !V.quieto && !V.aguardaLista && (!V.falando || V.falando === V.palavra)
    && (!V.cartao || V.leitura?.s === v.sessao) && !v.espera && v.ordemLivre !== 'cancelada';
}
// O corte ou a tarefa podem ficar sem resposta. Só a espera atual pode liberar a saída.
function esperarVoz(v, motivo) {
  v.espera = motivo;
  clearTimeout(v.limiteEspera);
  v.limiteEspera = setTimeout(() => {
    if (v.espera !== motivo) return;
    v.espera = null;
    if (v.ordemLivre === 'cancelada') v.ordemLivre = null;
    ajustarSaida();
  }, 6000);
}
function atualizarPedidos(pedidos) {
  V.pedidos = pedidos;
  if (V.cartao && !haCartao()) {
    V.cartao = false;
    ajustarSaida();
  }
}
// No papo, o áudio chega antes da legenda. Só uma mudança de estado mexe na saída.
function ajustarSaida() {
  if (!V.livre) return;
  const v = comPalavra();
  const alvo = v && podeFalar(v) && !v.sobra && !v.velho ? v.audio : null;
  const audios = [V, ...Object.values(V.falantes)].map(x => x.audio).filter(Boolean);
  const anterior = audios.find(a => a !== alvo && a.srcObject && !a.muted);
  clearInterval(V.rampa);
  for (const a of audios) if (!a.srcObject) {
    const mudo = a !== alvo || !!anterior;
    if (a.muted !== mudo) a.muted = mudo;
  }
  if (!anterior && (!alvo?.srcObject || (!alvo.muted && alvo.volume === 1))) return;
  // Termine a descida antes de abrir a outra voz, inclusive se a palavra mudar no meio.
  V.rampa = setInterval(() => {
    if (anterior && !anterior.muted) {
      anterior.volume = Math.max(0, anterior.volume - 1 / 8);
      if (anterior.volume) return;
      anterior.muted = true;
      if (alvo) return;
    } else if (alvo) {
      alvo.volume = Math.min(1, (alvo.muted ? 0 : alvo.volume) + 1 / 4);
      if (alvo.muted) alvo.muted = false;
      if (alvo.volume < 1) return;
    }
    clearInterval(V.rampa);
  }, 10);
}
function microfones() {
  const dono = comPalavra();
  const faixas = V.mic?.getAudioTracks() || [];
  // Desligue o anterior antes de liberar a cópia nova, inclusive na volta ao líder.
  for (const t of faixas) t.enabled = false;
  for (const f of Object.values(V.falantes)) if (f.silencio) f.silencio.enabled = false;
  if (V.mudo || V.aguardaLista || V.recado) return;
  if (dono === V) for (const t of faixas) t.enabled = true;
  else if (dono?.silencio) dono.silencio.enabled = true;
}
function passarPalavra(bot) {
  if (!V.livre) return;
  if (V.palavra !== bot) {
    comPalavra()?.esquecerFala?.();
    const pendentes = V.filaLivre?.filter(l => !l.s);
    cortarSom();
    V.ouvindo = null;
    V.tempos = [];
    V.cartao = false;
    V.palavra = bot;
    ajustarSaida();
    medirSom();
    if (pendentes?.length) { V.filaLivre = pendentes; lerProxima(); }
  }
  microfones();
}

const resultado = leitura => leitura && !leitura.partes[0].turnoPapo;
// A leitura só entra no canal entre turnos. Depois de enviada não há como pausá-la.
function lerProxima() {
  const leitura = V.filaLivre?.[0];
  if (!leitura || leitura.partes.at(-1).continua || V.aguardaLista || V.ouvindo || V.som || V.aguardaPapo || V.quieto) return;
  const voz = comPalavra();
  if (!voz?.sessao || voz.sobra || (leitura.s && leitura.s !== voz.sessao)) return;
  const canal = V.canais[voz.sessao];
  if (canal?.readyState !== 'open') return;
  try {
    const turno = leitura.partes[0].turnoPapo;
    if (leitura.superada) {
      V.filaLivre.shift();
      const id = leitura.partes[0].entregaId;
      if (id) {
        entregasOuvidas.add(id);
        voz.contar?.({ type: 'som.aguardando', descartar: id });
      }
      return lerProxima();
    }
    if (turno && (turno !== voz.ultimaEntrada || voz.espera === 'silencio')) {
      V.filaLivre.shift();
      voz.contar?.({ type: 'som.aguardando', descartar: turno });
      return lerProxima();
    }
    for (const { continua, turnoPapo, entregaId, ...parte } of leitura.partes) canal.send(JSON.stringify(parte));
  } catch { return; }
  voz.espera = null;
  voz.delegou = false;
  voz.ordemLivre = null;
  leitura.s = voz.sessao;
  V.leitura = V.filaLivre.shift();
  ajustarSaida();
  leitura.iniciou = false;
  if (leitura.esperou) voz.contar?.({ type: 'som.aguardando', terminou: true });
  liberarSom(voz.sessao);
  aguardarSom(voz, leitura);
}
// Uma legenda sem áudio também não pode segurar a próxima leitura por dois minutos.
function aguardarSom(voz, leitura) {
  clearTimeout(V.limiteLeitura);
  V.limiteLeitura = setTimeout(() => {
    if (leitura.iniciou && !leitura.medida && voz.turno) {
      // O fim atrasado deste turno não pode encerrar a próxima leitura.
      voz.contar?.({ type: 'som.acabou', id: voz.turno, semAudio: true });
      voz.informado = null;
      // O áudio atrasado dele fica mudo até o próximo turno começar.
      sobrou(voz);
      acabouSobra(voz);
    }
    fimDaLeitura(!!V.quieto, true);
  }, 6000);
}
function aguardarFimDoTurno() {
  clearTimeout(V.limiteLeitura);
  V.limiteLeitura = setTimeout(() => fimDaLeitura(true, true), 120000);
}
function fimDaLeitura(preservar = true, conferir = false) {
  clearTimeout(V.limiteLeitura);
  const leitura = V.leitura;
  V.leitura = null;
  // Gerar texto não é tocar som. Só um resultado ainda inaudível ganha uma segunda tentativa.
  if (preservar && resultado(leitura) && !leitura.medida && (!leitura.retomada || !V.canais[leitura.s])) {
    leitura.retomada = leitura.esperou = true;
    V.filaLivre.unshift(leitura);
    const voz = [V, ...Object.values(V.falantes)].find(v => v.sessao === leitura.s);
    voz?.contar?.({ type: 'som.aguardando', silencio: V.quieto });
  } else if (conferir && leitura && !leitura.medida && V.ligada && !V.quieto && !V.recado && !V.volta && !V.aguardaClique) {
    recado('Não detectei o som da resposta. Confira a conversa.', true);
  }
  liberarSom(null);
  if (leitura && V.cartao) ajustarSaida();
  lerProxima();
}
const haCartao = () => V.pedidos.some(p => !V.palavra || !p.bot || p.bot === V.palavra);
function ouvirDono(id) {
  V.ouvindo = id;
  if (V.livre) {
    V.cartao = haCartao();
    clearTimeout(V.aguardaPapo);
    V.aguardaPapo = null;
    ajustarSaida();
    return;
  }
  // Som já ouvido continua até confirmar que foi fala, não eco ou ruído.
  if (!V.soou) for (const v of [V, ...Object.values(V.falantes)]) if (v.audio) v.audio.muted = true;
}
function porNoCanal(s, e) {
  if (sessoesFechadas.has(s)) return;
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
  if (e.type === 'som.cortar') return cortarSom(false, true);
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
      // A medição pode perder o som. Joel já tomou a vez depois desta leitura.
      if (!e.calado && !e.silencio && !V.quieto) {
        for (const l of [V.leitura, ...(V.filaLivre || [])]) {
          if (l?.interrompidaPor === e.id && l.s === s && !l.silenciada) l.superada = true;
        }
      }
      if (e.silencio) silenciar();
      else if (V.retomar && !e.calado && !e.descartar) {
        V.quieto = false;
        if (dono?.espera === 'corte') dono.espera = null;
        if (V.leitura) dono?.contar?.({ type: 'som.aguardando', terminou: true });
      }
      V.retomar = false;
      if (V.cartao || e.cartao) {
        clearTimeout(V.aguardaPapo); V.aguardaPapo = null;
      }
      V.cartao ||= e.cartao;
      if (dono && !podeFalar(dono) && V.papo) {
        if (dono.turno) sobrou(dono);
        liberarSom(null);
      }
      ajustarSaida();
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
      voz.delegou = false;
      voz.espera = null;
      const { livre, ...ordem } = e;
      V.cartao = false;
      ajustarSaida();
      const c = V.canais[s];
      if (voz.sobra) { (voz.presas ||= []).push(e); return; }
      if (c?.readyState === 'open') c.send(JSON.stringify(ordem));
      else (V.guardados[s] ||= []).push(e);
      return;
    }
    const fila = V.filaLivre ||= [];
    // A confirmação pode ter se perdido na volta ao servidor.
    if (entregasOuvidas.has(e.entregaId)) {
      if (!e.continua) voz.contar?.({ type: 'som.iniciou', entregaId: e.entregaId });
      return;
    }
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
  if (V.leitura && !V.leitura.medida) V.leitura.silenciada = true;
  V.retomar = false;
  ajustarSaida();
  // Ainda pode chegar o turno original. Mantenha a identificação e o prazo dele.
  if (V.livre && resultado(V.leitura) && !V.leitura.iniciou) {
    const voz = comPalavra();
    V.leitura.esperou = true;
    voz?.contar?.({ type: 'som.aguardando', silencio: true });
    return;
  }
  if (V.filaLivre?.length) comPalavra()?.contar?.({ type: 'som.aguardando', silencio: true });
  cortarSom(V.livre);
}

// A OpenAI não tem comando para largar uma fala. O resto dela sai mudo, e a próxima resposta espera esse resto acabar.
function cortarSom(preservarFila = false, parar = false) {
  const voz = comPalavra();
  if (parar && V.livre && voz) esperarVoz(voz, 'corte');
  clearTimeout(V.aguardaPapo);
  V.aguardaPapo = null;
  if (!preservarFila) V.filaLivre = [];
  V.retidas = [];
  for (const id of Object.keys(V.guardados)) V.guardados[id] = V.guardados[id].filter((x) => x.channel !== 'speakable');
  for (const v of [V, ...Object.values(V.falantes)]) { v.presas = []; if (v.turno) sobrou(v); }
  fimDaLeitura(preservarFila);
  ajustarSaida();
}
function sobrou(v) {
  if (v.sobra === v.turno) return;
  v.velho = null;
  v.sobra = v.turno;
  v.ouvido = V.som === v.sessao && V.soou;
  (v.ignorados ||= new Set()).add(v.turno);
  clearTimeout(v.limite);
  v.limite = setTimeout(() => acabouSobra(v), 4000);
}
function acabouSobra(v) {
  clearTimeout(v.limite);
  // O prazo libera a fila. Só outro turno ou o fim confirmado libera o áudio.
  v.velho = v.turno === v.sobra ? v.sobra : null;
  v.sobra = null;
  for (const e of (v.presas || []).splice(0)) porNoCanal(v.sessao, e);
  if (V.livre) { ajustarSaida(); lerProxima(); }
}

function largarVelho(v) {
  if (!v.velho) return;
  v.velho = null;
  if (V.livre) return ajustarSaida();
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
  // Daqui em diante quem encerra a leitura é a cauda.
  clearTimeout(V.limiteLeitura);
  const cauda = V.cauda = {};
  const fim = cauda.fim = () => {
    if (V.cauda !== cauda || V.som !== voz.sessao) return;
    if (id !== undefined && (!V.leitura || V.leitura.medida)) voz.contar?.({ type: 'som.acabou', id });
    fimDaLeitura(true, true);
  };
  const silencio = () => {
    cauda.silencio = null;
    if (!cauda.minimo) fim();
  };
  cauda.minimo = setTimeout(() => {
    cauda.minimo = null;
    if (!cauda.silencio) fim();
  }, id === undefined ? 1500 : 350);
  cauda.ouviu = () => {
    clearTimeout(cauda.silencio);
    cauda.silencio = setTimeout(silencio, 300);
  };
  cauda.teto = setTimeout(fim, 2500);
}

// Fora do modo livre só a sessão que recebeu o texto tem permissão para tocar.
function liberarSom(sessao, papo = false) {
  const proxima = V.cauda;
  cancelarCauda();
  if (sessao === V.som && !proxima && !(V.papo && !papo)) return;
  V.papo = papo;
  V.som = sessao;
  V.soou = false;
  if (!V.livre) for (const v of [V, ...Object.values(V.falantes)]) {
    if (v.audio) v.audio.muted = !sessao || v.sessao !== sessao || !!v.velho;
  }
  medirSom();
}
function medirSom() {
  clearInterval(V.medindo);
  const { som: sessao, papo, leitura } = V;
  const voz = V.livre ? comPalavra() : sessao && [V, ...Object.values(V.falantes)].find(v => v.sessao === sessao);
  if (!voz) return;
  if (sessao && voz.audio?.paused) tocarSaida(voz);
  const tempo = !sessao || papo || leitura?.medida ? null : V.tempos?.shift();
  const fim = V.fim;
  const inicio = performance.now();
  // turn.created marca geração. O nível no receptor mede a chegada do áudio de fato.
  let lendo = false;
  V.medindo = setInterval(async () => {
    if ((!V.livre && performance.now() - inicio > 120000) || voz.pc?.connectionState === 'closed') return clearInterval(V.medindo);
    if (!voz.audio || voz.audio.muted || voz.audio.paused || (V.livre && (!podeFalar(voz) || voz.sobra || voz.velho))) return;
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
    if (!sessao) {
      // Reserve a vez desde o primeiro som. Se a legenda não vier, solte a fila.
      liberarSom(voz.sessao, true);
      medirCauda(voz);
    }
    V.cauda?.ouviu();
    if (V.soou) return;
    V.soou = true;
    // Papo da própria voz não é a resposta de um pedido entregue.
    if (!sessao || papo || leitura?.medida) return;
    if (leitura) {
      leitura.medida = true;
      if (leitura.iniciou) aguardarFimDoTurno();
    }
    const entregaId = leitura?.partes[0].entregaId;
    if (entregaId) entregasOuvidas.add(entregaId);
    (V.livre ? voz : V).contar?.({ type: 'som.iniciou', entregaId });
    if (!tempo || !fim) return;
    const total = Math.round(performance.now() - fim);
    console.info('[voz]', tempo.bot, { ateTextoMs: tempo.ms, doTextoAoSomMs: total - tempo.ms, ateSomMs: total });
  }, 60);
}
function abrirCanal(pc, dono, quem) {
  const c = pc.createDataChannel('oai-events'); let espera = [];
  const contar = (e) => {
    const s = dono.sessao;
    if (!s) { espera.push(e); return; }
    // A delegação pode ter acabado de fechar a própria fala. Mande as duas na ordem, sem esperar outra ida e volta.
    const fim = V.fimPendente;
    V.fimPendente = null;
    if (e.type === 'delegation.created' && fim?.canal === c && fim.turno === e.item.turn_id) {
      fim.eventos.push(e);
      return;
    }
    const eventos = [e];
    if (e.type === 'turn.done' && e.turn.role === 'user') V.fimPendente = { canal: c, turno: e.turn.id, eventos };
    const mandar = () => {
      if (V.fimPendente?.eventos === eventos) V.fimPendente = null;
      return postar('/api/voz/canal', { sessionId: s, eventos });
    };
    V.conta = V.conta.then(async () => {
      const resposta = await mandar().catch(() => new Promise(ok => setTimeout(ok, 500)).then(mandar).catch(() => null));
      if (resposta?.ok !== true && V.ligada && dono.pc === pc && dono.sessao === s &&
          eventos.some(x => x.type === 'delegation.created' || x.turn?.role === 'user' && x.type === 'turn.done')) {
        recado('Não consegui confirmar o envio da fala. Confira a conversa.', true);
      }
    });
  };
  dono.contar = contar;
  dono.delegou = false;
  dono.espera = null;
  dono.ordemLivre = null;
  const pronto = () => {
    if (dono.pc !== pc || dono.fechou || (dono !== V && V.falantes[quem()] !== dono)) return;
    const s = dono.sessao;
    if (!s) return;
    V.canais[s] = c;
    if (V.livre && dono.audio) {
      ajustarSaida();
      if (!V.som && dono === comPalavra()) medirSom();
    }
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
  if (dono === V) c.onclose = () => {
    if (!V.direta || V.pc !== pc || !V.ligada) return;
    V.iniciada = false;
    reconectar('canal');
  };
  let entrada = '', saida = '', turnoDoJoel, fechado = '', ultimaFala, ultimoTurno, respondendo;
  const turnos = new Map();
  const registrarFala = texto => {
    if (V.leitura?.s === dono.sessao && V.leitura.iniciou && texto?.trim() && !dono.audio?.muted) V.leitura.comTexto = true;
    if (respondendo && texto && dono.turno && !dono.ignorados?.has(dono.turno) &&
        V.som === dono.sessao && dono.audio?.muted === false) respondendo.disse = texto;
  };
  function dadosDoTurno(id) {
    if (!turnos.has(id)) turnos.set(id, { pedidos: new Set(), transcritas: new Set() });
    return turnos.get(id);
  }
  if (dono !== V) c.onclose = dono.caiu = () => {
    if (!V.livre || dono.pc !== pc || V.falantes[quem()] !== dono || dono.fechou) return;
    // Na queda geral o convidado continua na sala, inclusive se estava com a palavra.
    if (V.volta?.refazendo || ['failed', 'disconnected'].includes(V.pc?.connectionState)) return fecharFalante(quem());
    dono.fechou = true;
    if (dono === comPalavra()) fecharFala();
    contar({ type: 'session.closed' });
  };
  // Com a voz calada, a OpenAI mantém um turno só, aberto a ligação inteira. O fim de cada fala é o pedido que ela
  // entrega (delegation.created); se ela não entregar, vale o silêncio depois da última palavra.
  let fala = null, reserva, entregaPendente;
  dono.nFala ??= 0; // a sessão reconhece o id mesmo depois de trocar de canal
  const entregas = new Set();
  const aguardar = id => c.send(JSON.stringify({
    type: 'delegation.context.append', delegation_item_id: id, channel: 'commentary',
    content: [{ type: 'input_text', text: 'Aguarde em silêncio. Não repita o pedido.' }],
  }));
  dono.esquecerFala = () => {
    clearTimeout(reserva);
    fala = turnoDoJoel = ultimaFala = parcial = entregaPendente = null;
    entrada = fechado = '';
  };
  const fecharFala = () => {
    clearTimeout(reserva);
    if (!fala) return;
    // Desligou antes de a fala fechar: ela não vai para a ligação seguinte.
    if (dono.pc !== pc || dono !== comPalavra()) return dono.esquecerFala();
    const turn = { id: fala, role: 'user', transcript: entrada };
    ultimaFala = entrada.trim() ? fala : null;
    if (V.livre && entrada.trim()) {
      fechado = (fechado + ' ' + entrada.trim()).trim();
      // O silêncio pode fechar a fala antes de chegar o resumo.
      if (turnoDoJoel) dadosDoTurno(turnoDoJoel).transcritas.add(letras(entrada));
    }
    fala = null; entrada = ''; parcial = null;
    V.fim = performance.now();
    if (pedeSilencio(turn.transcript)) silenciar();
    // A confirmação da escuta já existente distingue a fala de Joel de eco e ruído.
    else if (V.livre && (V.quieto || dono.espera === 'corte')) V.retomar = !!letras(turn.transcript);
    if (V.livre && (!V.quieto || V.retomar)) {
      // A voz pode ficar em silêncio. Nesse caso a leitura não espera para sempre.
      clearTimeout(V.aguardaPapo);
      V.aguardaPapo = setTimeout(() => { V.aguardaPapo = null; lerProxima(); }, 1500);
    }
    contar({ type: 'turn.done', turn });
    // Só depois de fechar a fala. O silêncio pedido dura até a pessoa voltar a falar.
    if (V.livre) {
      clearTimeout(V.limiteEscuta);
      V.limiteEscuta = setTimeout(() => {
        if (dono.pc === pc && V.ouvindo === turn.id) porNoCanal(dono.sessao, { type: 'escuta.fim', id: turn.id });
      }, 6000);
    }
    const pendente = entregaPendente;
    entregaPendente = null;
    if (pendente && ultimaFala) c.onmessage({ data: pendente });
  };
  const abrirFala = () => {
    if (!fala) {
      dono.ordemLivre = null;
      dono.delegou = false;
      V.retomar = false;
      fala = `fala-${++dono.nFala}`;
      if (V.leitura?.comTexto) V.leitura.interrompidaPor = fala;
      for (const l of V.filaLivre || []) if (l.retomada && l.comTexto) l.interrompidaPor = fala;
      dono.ultimaEntrada = fala;
      if (dono.espera !== 'corte') dono.espera = null;
      const turn = { id: fala, role: 'user' };
      if (V.livre && V.soou && V.papo && dono.turno && saida) turn.caixa = saida;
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
    if (e.type === 'session.started') { dono.iniciada = true; dono.refeita = false; }
    if (e.type === 'session.closed' && dono === V && V.ligada) { V.iniciada = false; return reconectar('canal'); }
    if (e.type === 'error' && V.direta && !dono.iniciada && !dono.refeita) {
      const erro = e.error || {};
      if (erro.param === 'model' || /^(?:invalid_model|unsupported_model|model_(?:not_found|unsupported|not_supported|not_allowed|not_available|access_denied|permission_denied|unavailable))$/.test(erro.code)) {
        dono.refeita = true;
        contar({ type: 'error', antes: true, error: { code: 'unsupported_model' } });
        return void reabrirVoz(dono, quem);
      }
    }
    const ouve = dono === comPalavra();
    if (V.livre && !ouve && (e.turn?.role === 'user' || e.type === 'input_transcript.added' || e.type === 'delegation.created')) return;
    const porFalas = V.livre || (V.direta && V.pelaTranscricao && dono === V);
    if (V.livre && e.type === 'input_transcript.added' && turnos.get(e.item?.turn_id ?? e.turn_id)?.fechado) return;
    if (porFalas && e.turn?.role === 'user') {
      if (V.livre && turnos.get(e.turn.id)?.fechado) return;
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
          if (turnoDoJoel && e.turn.id !== turnoDoJoel) return;
          // O fim real inclui também as falas que já entregamos neste turno.
          const total = e.turn.transcript?.trim() || '';
          if ((fala || turnoDoJoel) && total) {
            // A pontuação entre trechos pode aparecer só no fim.
            const trecho = entrada.trim();
            const inicio = trecho ? total.indexOf(trecho, fechado.length) : -1;
            const corte = inicio >= 0 && letras(total.slice(0, inicio)) === letras(fechado) ? inicio
              : total.startsWith(fechado) ? fechado.length : -1;
            const resto = corte < 0 ? '' : total.slice(corte).trim();
            if (letras(resto) && !trecho.startsWith(resto)) {
              entrada = resto;
              abrirFala();
            }
          }
        } else if (fala && !entrada.trim()) entrada = e.turn.transcript || '';
        fecharFala();
        if (V.livre) {
          turnoDoJoel = null;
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
      if (!V.livre && pedeSilencio(entrada)) silenciar();
    }
    if ((V.direta || V.pelaTranscricao) && ouve && e.turn?.role === 'user') {
      if (V.direta && e.type === 'turn.created') { turnoDoJoel = e.turn.id; ouvirDono(e.turn.id); }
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
        if (dono.ignorados?.has(e.turn.id)) return;
        // Se a resposta veio colada na leitura anterior, feche a conta daquela leitura primeiro.
        if (V.livre && ouve && V.leitura && (V.ouvindo || V.aguardaPapo)) V.cauda?.fim();
        // A abertura pode trazer o começo da mesma frase que continua nos deltas.
        saida = e.turn.transcript || '';
        respondendo = null;
        dono.turno = e.turn.id;
        if (dono.sobra) acabouSobra(dono);
        largarVelho(dono);
        if (V.livre && V.leitura?.s === dono.sessao) {
          // A geração chegou enquanto Joel pediu silêncio. Descarte o áudio e guarde o texto.
          if (V.quieto) {
            sobrou(dono);
            fimDaLeitura();
            return;
          }
          V.leitura.iniciou = true;
        }
        if (V.livre && ouve) {
          clearTimeout(V.aguardaPapo); V.aguardaPapo = null;
          if (dono.delegou || (!podeFalar(dono) && !(V.retomar && V.ouvindo && !V.cartao))) {
            sobrou(dono);
            ajustarSaida();
            return;
          }
        }
        // Só a voz com a palavra pode abrir o som por conta própria.
        if (V.som === dono.sessao) cancelarCauda();
        if (V.livre && ouve && !V.som) liberarSom(dono.sessao, true);
        if (V.som !== dono.sessao) { sobrou(dono); return; }
        // Tanto o papo como a leitura podem perder o turn.done.
        if (V.livre && ouve) { if (V.leitura && !V.leitura.medida) aguardarSom(dono, V.leitura); else aguardarFimDoTurno(); }
        if (!V.leitura && !dono.ordemLivre) respondendo = turnoDoJoel ? dadosDoTurno(turnoDoJoel) : ultimoTurno;
        registrarFala(saida);
      } else if (e.type === 'turn.done') {
        if (V.livre && dono.turno === e.turn.id && (!e.turn.transcript?.trim() || saida.endsWith(e.turn.transcript))) e.turn.transcript = saida;
        if (dono.turno === e.turn.id) registrarFala(e.turn.transcript);
        if (dono.turno === e.turn.id) dono.turno = null;
        if (dono.velho === e.turn.id) largarVelho(dono);
        if (dono.sobra === e.turn.id) acabouSobra(dono);
        if (dono.ignorados?.delete(e.turn.id)) {
          if (V.livre && dono.informado === e.turn.id) contar({ type: 'turn.done', turn: { id: e.turn.id, role: 'assistant', papo: dono.eraPapo, transcript: dono.ouvido ? saida : undefined } });
          return;
        }
        // Texto pronto ainda não é resposta ouvida.
        if (!dono.turno && V.som === dono.sessao) medirCauda(dono, e.turn.id);
      }
    }
    if (V.direta && e.type === 'output_transcript.added' && V.som !== dono.sessao) return;
    if (V.livre && e.type === 'output_transcript.added' && typeof e.item?.text === 'string') {
      saida += e.item.text;
      registrarFala(saida);
    }
    // A legenda anda junto com a fala; a frase inteira chega depois pelo servidor.
    const papel = e.type === 'output_transcript.added' ? quem() : e.type === 'input_transcript.added' && ouve ? 'voce' : null;
    if (papel && typeof e.item?.text === 'string') {
      const turno = papel === 'voce' ? fala || turnoDoJoel : e.item.turn_id || e.turn_id || dono.turno;
      if (parcial?.quem !== papel || parcial.turno !== turno || (!turno && Date.now() - parcial.em > 4000))
        parcial = porFala(papel, '', true, turno, dono.sessao);
      if (parcial.espera) { parcial.texto += e.item.text; parcial.em = Date.now(); faixa(); }
    }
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
      const original = e.item?.user_bidi_turn_id ?? e.item?.turn_id ?? e.turn_id;
      // Depois da volta o resumo pode repetir o histórico. Espere as palavras do microfone.
      if (V.livre && V.retomada && fala && !entrada.trim() && (!original || original === turnoDoJoel)) {
        entregaPendente ??= data;
        return;
      }
      if (V.livre && e.item?.id) {
        // Uma retransmissão não pode criar outra fala antes de o servidor reconhecer o id.
        if (entregas.has(e.item.id)) return;
        entregas.add(e.item.id);
        // O cartão só recebe a transcrição do microfone. Não feche a fala com o resumo do modelo.
        if (haCartao()) return aguardar(e.item.id);
      }
      let turno = original ?? (V.livre ? turnoDoJoel : undefined);
      let silencio = false, tarefa, comando;
      const conteudo = e.item?.content?.[0];
      if (V.livre && typeof conteudo?.text === 'string' && conteudo.text.trimStart().startsWith('{')) {
        try {
          const pedido = JSON.parse(conteudo.text);
          if (typeof pedido?.silencio === 'boolean' && typeof pedido.fala === 'string' && typeof pedido.tarefa === 'boolean') {
            silencio = pedido.silencio;
            tarefa = pedido.tarefa;
            comando = pedido.comando;
            conteudo.text = pedido.fala;
          }
        } catch { /* Uma delegação comum pode conter texto livre. */ }
      }
      let dados = V.livre && turno ? dadosDoTurno(turno) : null;
      const chave = letras(conteudo?.text);
      // Entre turnos, o resumo sem id ainda pode atender a última fala pendente.
      if (V.livre && !turno && !fala && !ultimaFala && ultimoTurno) {
        if (ultimoTurno.pendente) dados = ultimoTurno;
        else if (ultimoTurno.pedidos.has(chave) || ultimoTurno.transcritas.has(chave)) return aguardar(e.item.id);
      }
      if (dados) {
        const atendido = dados.fechado && !dados.pendente;
        if (dados.pedidos.has(chave) || atendido) return aguardar(e.item.id);
        if (turno === turnoDoJoel && !fala && !ultimaFala && dados.transcritas.has(chave)) return aguardar(e.item.id);
        dados.pedidos.add(chave);
      }
      if (dados?.fechado) {
        turno = dados.pendente;
        dados.pendente = null;
      } else if (porFalas) {
        // Sem legenda parcial, a entrega traz as palavras desse trecho. Uma voz que
        // só recebeu a palavra por contexto não ouviu uma nova fala do Joel.
        const texto = e.item?.content?.[0]?.text;
        const mesmoTurno = turnoDoJoel && (!turno || turno === turnoDoJoel);
        if (V.livre && !V.retomada && mesmoTurno && (fala || !ultimaFala) && !entrada.trim() && texto?.trim()) {
          abrirFala();
          entrada = texto;
        }
        fecharFala();
        turno = ultimaFala;
        ultimaFala = null;
      }
      if (V.livre) {
        if (!silencio && tarefa === false && dados?.disse?.trim() && !comando) return aguardar(e.item.id);
        if (turno === dono.ultimaEntrada && (silencio || tarefa || comando)) {
          clearTimeout(V.aguardaPapo); V.aguardaPapo = null;
          if (silencio) dono.espera = 'silencio';
          else {
            dono.delegou = true;
            esperarVoz(dono, 'resultado');
            if (V.papo && V.som === dono.sessao) {
              if (dono.turno) sobrou(dono);
              liberarSom(null);
            }
          }
          ajustarSaida();
        }
        if (silencio) {
          if (turno === dono.ultimaEntrada) silenciar();
          if (!tarefa && (!original || dados.pedidos.size < 2)) return aguardar(e.item.id);
        }
      }
      // O serviço não diz se a frase que a voz soltou era a resposta ou só um "já vou". Quem recebe o pedido decide.
      if (dados && respondendo === dados) registrarFala(saida);
      const jaDisse = !silencio && dados?.disse?.trim();
      // O id local identifica o trecho transcrito. O original liga trechos da mesma fala.
      contar({ type: e.type, item: { id: e.item?.id, turn_id: turno, content: e.item?.content,
        ...(V.livre && (original || turno) ? { user_bidi_turn_id: original || turno } : {}), ...(comando ? { comando } : {}),
        ...(silencio && !tarefa ? { soSilencio: true } : {}), ...(jaDisse ? { jaDisse } : {}), ...(tarefa ? { tarefa } : {}) } });
    } else contar({ type: e.type, error: { code: e.error?.code } });
  };
}

function retomarSaida() {
  V.aguardaClique = false;
  for (const v of [V, ...Object.values(V.falantes)]) {
    if (v.audio?.paused && v.audio.srcObject) tocarSaida(v);
  }
}
function tocarSaida(v) {
  const audio = v.audio, stream = audio.srcObject;
  audio.play()?.catch((erro) => {
    if (v.audio !== audio || audio.srcObject !== stream || !audio.paused || erro?.name === 'AbortError') return;
    if (V.aguardaClique) return;
    V.aguardaClique = true;
    addEventListener('click', retomarSaida, { once: true, capture: true });
    recado('O navegador bloqueou o som: clique na página', true);
  });
}
function aoSom(v, stream) {
  if (V.recado) pausarRecepcao(stream);
  if (!v.audio) { v.audio = h('audio', { autoplay: true, playsinline: true, hidden: true }); document.body.append(v.audio); }
  if (V.livre) ajustarSaida();
  else v.audio.muted = V.direta || V.pelaTranscricao ? V.som !== v.sessao || (!!V.ouvindo && !V.soou) : v === V && Boolean(V.falando);
  v.audio.srcObject = stream; tocarSaida(v);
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

// Silencia as faixas recebidas sem mudar o volume, as rampas ou a vez de cada bot.
function pausarRecepcao(stream) {
  for (const t of stream?.getAudioTracks() || []) if (t.enabled) {
    V.recado.pausadas.add(t);
    t.enabled = false;
  }
}
function gravarNaLigacao(pedido = '', caixa) {
  if (!V.ligada && !V.ligando) return false;
  if (!V.ligada || V.volta || V.recado || gravando()) return;
  const origem = V.conversa || V.quem?.canal || (V.lead ? 'bot:' + V.lead : 'night');
  const g = gravarRecado(arquivo => {
    V.recado = null;
    for (const t of g.pausadas) t.enabled = true;
    if (V.ligada) microfones();
    faixa();
    if (caixa) return caixa(arquivo);
    if (!arquivo) return;
    const canal = V.conversa || origem;
    void enviarGravado(pedido, [gravado(arquivo)], async d => {
      await fazer('enviar', { canal, ...d });
      recado('Recado adicionado à conversa.');
    });
  }, V.mic);
  V.recado = g;
  g.caixa = !!caixa;
  g.pausadas = new Set();
  microfones();
  for (const v of [V, ...Object.values(V.falantes)]) pausarRecepcao(v.audio?.srcObject);
  if (!caixa) V.pequena = false;
  faixa();
  return g;
}

/** A ligação ocupa a tela; dá para diminuir e continuar usando o DarkLune. */
function horaDaVoz(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toTimeString().slice(0, 5) : '';
}

function avisarUso(janelas) {
  if (!janelas?.length) return;
  const j = janelas.reduce((a, b) => a.usado >= b.usado ? a : b);
  const nivel = j.usado >= 95 ? 95 : j.usado >= 80 ? 80 : 0;
  if (nivel <= (V.nivelUso || 0)) return;
  V.nivelUso = nivel;
  const hora = horaDaVoz(j.volta);
  V.avisoUso = hora ? `Voz em ${j.usado}%. Renova às ${hora}.` : `Voz em ${j.usado}%.`;
  clearTimeout(V.fimAviso);
  V.fimAviso = setTimeout(() => { V.avisoUso = ''; faixa(); }, 15000);
}

function fimPorLimite(r) {
  const canal = V.conversa || V.quem?.canal || (V.lead ? 'bot:' + V.lead : 'night');
  const hora = horaDaVoz(r.volta);
  const texto = hora ? `A voz da sua conta acabou por agora. Volta às ${hora}.` : 'A voz da sua conta acabou por agora.';
  const fim = desligar();
  janela(texto, fechar => h('button.b.forte', { type: 'button', onclick: () => {
    fechar(); app.ir('#/conversa/' + encodeURIComponent(canal));
  } }, 'Continuar escrevendo'));
  return fim;
}

function faixa() {
  for (const id of cartoes.keys()) if (!V.pedidos.some((a) => a.id === id)) cartoes.delete(id);
  let f = $('#voz');
  if (!V.ligada && !V.ligando) { f?.remove(); return; }
  if (f && f.classList.contains('call') === V.pequena) { f.remove(); f = null; }
  if (!f) { f = h(V.pequena ? 'div.voz' : 'div.call', { id: 'voz', role: 'region', 'aria-label': 'Ligação' }); document.body.append(f); }
  const lead = V.lead || 'night'; const ult = V.legenda.at(-1);
  const presentes = [lead, ...V.chamados];
  const titulo = V.chamados.length ? [V.pequena ? 'Na ligação' : 'Ligação com o time', ` · ${presentes.length} bots`] : `Ligação com ${nomeDe(lead)}`;
  const fala = (V.livre && V.palavra) || V.falando || (ult && presentes.includes(ult.quem) && Date.now() - ult.em < 6000 ? ult.quem : null);
  const mudar = (v) => { V.pequena = v; faixa(); };
  const mudo = () => { V.mudo = !V.mudo; microfones(); faixa(); };
  const foco = f.contains(document.activeElement) ? document.activeElement.dataset.b : null;
  // Só o que mudou é refeito: clique, foco, rolagem e animação sobrevivem ao relógio e a cada palavra que chega.
  let n = 0;
  const parte = (sinal, criar) => {
    const velho = f.children[n++];
    if (velho && velho.dataset.sinal === sinal) return;
    const e = criar(); e.dataset.sinal = sinal;
    if (velho) velho.replaceWith(e); else f.append(e);
  };
  const m = V.mudo ? 'Ligar microfone' : 'Mudo';
  if (V.pequena) {
    const t = titulo.toString(); const diz = V.volta ? 'Reconectando…' : V.avisoUso || (V.trabalhando ? 'Trabalhando' : ult?.texto ? comoSeLe(ult) : V.estado);
    parte(`a ${fala || lead} ${!!fala}`, () => avatar(app.bot(fala || lead), '', fala ? 'fala' : ''));
    parte(`t ${t} ${diz}`, () => h('button.voz-t', { type: 'button', 'aria-label': 'Abrir a ligação', title: presentes.map(nomeDe).join(', '), onclick: () => mudar(false) }, h('strong', titulo), h('span.sub.uma', diz)));
    parte(m, () => h('button.b.p', { type: 'button', 'aria-pressed': String(V.mudo), dados: { b: 'mudo' }, onclick: mudo }, m));
    parte('para', () => h('button.b.p', { type: 'button', dados: { b: 'para' }, onclick: pararTudo }, 'Parar tudo'));
    parte('sair', () => h('button.b.p.perigo', { type: 'button', dados: { b: 'sair' }, onclick: () => desligar() }, 'Desligar'));
  } else {
    const astro = (b, k) => h('div.astro', { title: V.livre && V.palavra === b ? 'Com a palavra' : '', class: `${k < 0 ? 'meio' : 'volta'} ${fala === b ? 'fala' : ''} ${V.livre && V.palavra === b ? 'palavra' : ''}`, style: k < 0 ? {} : { '--g': `${-90 + (360 / V.chamados.length) * k}deg` } }, avatar(app.bot(b), k < 0 ? 'grande' : 'medio'), h('span', nomeDe(b)));
    const ids = V.pedidos.map((a) => a.id).join(',');
    f.classList.toggle('com-falas', V.legenda.some((x) => x.texto.trim()));
    const agora = V.recado ? 'O time não ouve nem fala enquanto você grava.' : V.volta ? 'Reconectando…' : V.ligando ? 'Conectando…' : V.avisoUso || (V.mudo ? 'Seu microfone está desligado' : V.trabalhando ? 'Trabalhando' : V.comecou ? duracao(V.comecou) : '');
    parte(`topo ${titulo} ${ids} ${agora}`, () => h('div.call-topo', h('div', h('strong', titulo), ids && V.chamados.length ? h('span.sub', presentes.map(nomeDe).join(', ')) : null, h('span.sub', agora)), h('button.b', { type: 'button', dados: { b: 'menor' }, disabled: !!V.recado, onclick: () => mudar(true) }, 'Diminuir')));
    parte(ids ? `pedidos ${ids}` : `orbita ${presentes} ${fala} ${V.livre && V.palavra}`, () => ids ? h('div.call-pedidos', { dados: { ids } }, V.pedidos.map((a) => {
      // O próprio cartão guarda assunto, texto e o estado de edição.
      if (!cartoes.has(a.id)) cartoes.set(a.id, cartaoDeAprovacao(a, () => {
        atualizarPedidos(V.pedidos.filter((x) => x.id !== a.id));
        faixa();
      }));
      return cartoes.get(a.id);
    })) : h('div.orbita', { class: V.chamados.length ? '' : 'so' }, astro(lead, -1), V.chamados.map(astro)));
    parte('falas', transcricao);
    const v = ritmo();
    if (V.recado?.caixa) parte('caixa', () => h('button.b', { type: 'button', onclick: () => mudar(true) }, 'Diminuir'));
    else if (V.recado) parte('gravando', () => h('div.recado-ligacao', V.recado.e));
    else parte(`botoes ${m} ${v} ${V.ligada && !V.volta}`, () => {
      const b = (id, ic, nome, onclick, extra = {}) => h(`button${id === 'sair' ? '.sair' : ''}`, { type: 'button', dados: { b: id }, onclick, ...extra }, h('span', icone(ic)), h('span', nome));
      return h('div.call-b', b('mudo', 'mic', m, mudo, { 'aria-pressed': String(V.mudo) }),
        b('recado', 'onda', 'Gravar recado', () => gravarNaLigacao(), { disabled: !V.ligada || !!V.volta }),
        b('ritmo', 'ritmo', RITMOS[v], () => { mudarRitmo(); faixa(); }, { title: 'Mudar a velocidade da fala' }),
        b('para', 'parar', 'Parar o time', pararTudo), b('sair', 'x', 'Desligar', () => desligar()));
    });
    pintarFalas(f.children[2], V.ligando ? 'Preparando a voz.' : V.dica);
  }
  if (foco && !f.contains(document.activeElement)) f.querySelector(`[data-b="${foco}"]`)?.focus();
}

// ---------- Velocidade da fala ----------
const RITMOS = { calma: 'Fala calma', normal: 'Fala normal', rapida: 'Fala rápida', muito: 'Fala bem rápida' };
const ritmo = () => {
  if (V.escolha || V.ritmo) return V.escolha || V.ritmo;
  try { const r = localStorage.getItem('night-ritmo'); if (Object.hasOwn(RITMOS, r)) return r; } catch {}
  return 'normal';
};
function confirmarRitmo(r) {
  if (!Object.hasOwn(RITMOS, r) || V.ritmo === r) return;
  V.ritmo = r;
  try { localStorage.setItem('night-ritmo', r); } catch { /* o servidor guarda a escolha */ }
}
function mudarRitmo() {
  const nomes = Object.keys(RITMOS); const r = nomes[(nomes.indexOf(ritmo()) + 1) % nomes.length];
  V.escolha = r;
  void enviarRitmo();
}
async function enviarRitmo() {
  if (!V.escolha || !V.sessao || V.enviando || V.volta) return;
  const r = V.enviando = V.escolha, sessao = V.sessao;
  try {
    const resposta = await postar('/api/voz/ritmo', { sessionId: sessao, ritmo: r }, AbortSignal.timeout(8000));
    if (V.sessao !== sessao) return;
    if (resposta.ok) confirmarRitmo(resposta.ritmo);
    else if (resposta.texto) recado(resposta.texto, true);
    if (V.escolha === r) V.escolha = null;
  } catch { /* na próxima consulta */ }
  finally { if (V.sessao === sessao) V.enviando = null; }
}

// ---------- Transcrição ao vivo ----------
/** Durante a fala, a risada ainda vem como [laugh]. O servidor manda a frase pronta depois. */
const semMarca = (x) => x.parcial && x.quem !== 'voce' ? x.texto.replace(/\s*\[(?:laugh\w*|chuckle\w*|giggle\w*)\]/gi, ' (risos)').replace(/\s*\[[a-z ]*\]?/gi, '') : x.texto;
/** Idioma asiático aparece como se lê. O original fica a um toque. */
function comoSeLe(x) {
  if (!temAsiatico(x.texto)) return semMarca(x);
  if (x.lida?.de === x.texto) return x.lida.texto;
  if (!x.parcial && precisaDeLeitura(x.texto) && x.pedida !== x.texto) {
    const de = x.pedida = x.texto;
    leitura(de, (t) => fazer('romanizar', { texto: t }).then((r) => r.texto)).then((texto) => { if (texto && x.texto === de) { x.lida = { de, texto }; faixa(); } });
  }
  return rapida(x.texto);
}
function transcricao() {
  if (V.falas) return V.falas;
  const lista = h('ol', { role: 'log', 'aria-live': 'polite', 'aria-label': 'Transcrição da ligação', tabindex: '0' });
  const descer = () => { lista.scrollTop = lista.scrollHeight; };
  const fim = h('button.b.p.ao-fim', { type: 'button', hidden: true, onclick: descer }, 'Ir para o fim');
  const noFim = () => lista.scrollHeight - lista.scrollTop - lista.clientHeight < 70;
  lista.addEventListener('scroll', () => { if (!V.falas) return; V.falas.preso = noFim(); fim.hidden = V.falas.preso; }, { passive: true });
  new ResizeObserver(() => { if (V.falas?.preso) descer(); }).observe(lista);
  V.falas = Object.assign(h('div.falas', h('p.sub.dica'), lista, fim), { preso: true, descer });
  return V.falas;
}
function linhaDaFala(x) {
  const eu = x.quem === 'voce';
  const p = h('p'), original = h('p.original', { hidden: true });
  const ver = h('button.lk', { type: 'button', hidden: true, onclick: () => { x.aberta = !x.aberta; faixa(); } });
  return Object.assign(h('li', { class: eu ? 'eu' : '' }, eu ? null : avatar(app.bot(x.quem)), h('div', h('span.quem', eu ? 'Você' : nomeDe(x.quem)), p, original, ver)), { p, original, ver });
}
function pintarFalas(caixa, dica) {
  const lista = caixa.querySelector('ol'), falas = V.legenda.filter((x) => x.texto.trim());
  const d = caixa.querySelector('.dica'); d.hidden = falas.length > 0; if (d.textContent !== dica) d.textContent = dica;
  falas.forEach((x, i) => {
    const li = x.li ||= linhaDaFala(x);
    li.classList.toggle('segue', falas[i - 1]?.quem === x.quem);
    li.classList.toggle('parcial', !!x.parcial);
    const t = comoSeLe(x), outro = t !== x.texto;
    if (li.p.textContent !== t) li.p.textContent = t;
    if (li.ver.hidden === outro) li.ver.hidden = !outro;
    li.original.hidden = !outro || !x.aberta;
    if (outro) {
      if (li.original.textContent !== x.texto) li.original.textContent = x.texto;
      const nome = x.aberta ? 'Esconder o original' : 'Ver o original';
      if (li.ver.dataset.nome !== nome) { li.ver.dataset.nome = nome; li.ver.replaceChildren(); por(li.ver, [nome]); }
    }
    if (lista.children[i] !== li) lista.insertBefore(li, lista.children[i] || null);
  });
  while (lista.children.length > falas.length) lista.lastChild.remove();
  if (caixa.preso) caixa.descer();
}
const pararTudo = () => {
  if (V.livre) cortarSom(false, true);
  return fazer('parar-tudo', {}).then((r) => recado(r.texto), (e) => recado(e.message, true));
};
function falando(bot) {
  V.falando = bot;
  ajustarSaida();
  if (!V.direta && !V.pelaTranscricao && V.audio) V.audio.muted = Boolean(bot);
}
function fecharFalante(nome) {
  const f = V.falantes[nome];
  if (!f) return;
  f.fechou = true;
  f.esquecerFala?.();
  f.silencio?.stop();
  if (f.sessao && V.filaLivre) V.filaLivre = V.filaLivre.filter(x => x.s !== f.sessao);
  if (V.som && V.som === f.sessao) fimDaLeitura(false);
  else if (V.livre) lerProxima();
  clearTimeout(f.limiteEspera);
  clearTimeout(f.limite); f.presas = []; f.sobra = f.turno = f.velho = null;
  delete V.falantes[nome];
  if (V.falando === nome) falando(null);
  if (f.sessao) {
    sessoesFechadas.add(f.sessao);
    delete V.canais[f.sessao];
    delete V.guardados[f.sessao];
  }
  f.surdo?.(); f.pc?.close();
  if (f.audio) { f.audio.pause(); f.audio.srcObject = null; f.audio.remove(); }
}
function ajustarVozes(bots) {
  V.vozes = bots;
  if (V.falando && !bots.includes(V.falando)) falando(null);
  for (const nome of Object.keys(V.falantes)) if (!bots.includes(nome)) fecharFalante(nome);
  for (const nome of bots) if (!V.falantes[nome]) falante(nome);
}
export async function desligar(erro) {
  const s = V.sessao, livre = V.livre, vez = ++V.vez;
  cancelarVolta();
  V.ligada = false;
  V.recado?.cancelar();
  clearTimeout(V.inicio);
  clearTimeout(V.fimAviso); V.nivelUso = 0; V.avisoUso = '';
  clearTimeout(V.limiteEscuta); clearTimeout(V.limiteEspera);
  clearInterval(V.timer); for (const t of V.mic?.getTracks() || []) t.stop();
  if (livre && [V, ...Object.values(V.falantes)].some(v => v.audio?.srcObject && !v.audio.muted)) {
    V.quieto = V.ligando = V.mudo = true;
    microfones();
    ajustarSaida();
    await new Promise(ok => setTimeout(ok, 80));
    if (vez !== V.vez) return;
  }
  clearInterval(V.rampa);
  clearInterval(V.medindo);
  V.trabalhando = V.aguardaLista = V.retomada = false;
  V.escolha = V.enviando = V.conversa = V.queda = null;
  V.nFala = 0;
  V.palavra = null;
  clearTimeout(V.aguardaPapo); clearTimeout(V.limiteLeitura);
  V.aguardaPapo = V.leitura = null; V.filaLivre = []; V.cartao = V.livre = false;
  liberarSom(null); V.tempos = []; V.fim = null; V.ouvindo = null; V.retidas = []; V.contar = null; clearTimeout(V.limite); V.turno = V.sobra = V.velho = null; V.ignorados = null; V.presas = [];
  falando(null); ajustarVozes([]);
  sessoesFechadas.clear();
  entregasOuvidas.clear();
  V.surdo?.(); V.surdo = null; V.pc?.close(); V.audio?.remove();
  V.consultando = false;
  const ultimasFalas = V.conta;
  V.conta = Promise.resolve();
  V.fimPendente = null;
  Object.assign(V, { pedidos: [], pc: null, mic: null, audio: null, sessao: null, ligada: false, ligando: false, mudo: false, timer: null, desde: 0, legenda: [], falas: null, chamados: [], pequena: false, comecou: null, canais: {}, guardados: {}, desdeCanal: 0 });
  faixa(); if (erro) recado(`Voz: ${erro}`, true);
  if (s) {
    // Dê tempo à última transcrição que já saiu da caixa, mesmo no clique de desligar.
    if (livre) await Promise.race([ultimasFalas, new Promise(ok => setTimeout(ok, 800))]);
    await postar('/api/voz/parar', { sessionId: s }).catch(() => {});
  }
}
async function oferecer(dono, quem) {
  const pc = dono.pc = new RTCPeerConnection();
  if (dono === V) for (const t of V.mic.getTracks()) pc.addTrack(t, V.mic);
  else pc.addTrack(dono.silencio, new MediaStream([dono.silencio]));
  abrirCanal(pc, dono, quem);
  pc.ontrack = e => { if (dono.pc === pc && !dono.fechou) aoSom(dono, e.streams[0] || new MediaStream([e.track])); };
  if (dono === V) vigiarConexao(pc);
  else pc.onconnectionstatechange = () => { if (dono.pc === pc && pc.connectionState === 'failed') dono.caiu(); };
  await pc.setLocalDescription(await pc.createOffer());
  await esperarIce(pc, 2000);
  return pc;
}
function vigiarConexao(pc) {
  pc.onconnectionstatechange = () => {
    if (pc !== V.pc || !V.ligada) return;
    clearTimeout(V.instavel);
    if (pc.connectionState === 'connected' && !V.volta?.refazendo) ajustarVozes(V.vozes);
    if (pc.connectionState === 'failed') reconectar('failed');
    if (pc.connectionState === 'disconnected') V.instavel = setTimeout(() => {
      if (V.pc === pc && pc.connectionState === 'disconnected') reconectar('disconnected');
    }, 6000);
  };
}
function cancelarVolta() {
  clearTimeout(V.instavel);
  clearTimeout(V.volta?.limite);
  clearTimeout(V.volta?.timer);
  V.volta?.fim.abort();
  V.volta = null;
}
function somPronto() {
  return V.pc?.connectionState === 'connected' && (!V.direta || (V.iniciada && V.canais[V.sessao]?.readyState === 'open'));
}
function voltou() {
  cancelarVolta();
  V.queda = 'voltou';
  for (const [nome, f] of Object.entries(V.falantes)) if (['failed', 'disconnected'].includes(f.pc?.connectionState)) fecharFalante(nome);
  ajustarVozes(V.vozes);
  microfones();
  faixa();
}
function reconectar(motivo) {
  if (!V.ligada) return;
  if (V.recado && motivo === 'eventos') return;
  if (V.recado && (motivo === 'failed' || motivo === 'disconnected' || V.pc?.connectionState !== 'connected')) {
    V.mudo = true;
    V.recado.cancelar();
    recado('A ligação caiu. Gravação cancelada e microfone desligado. Toque em Ligar microfone para voltar.', true);
  }
  if (!V.volta) {
    V.volta = { fim: new AbortController(), limite: setTimeout(() => {
      void desligar();
      recado('Voz: não consegui reconectar em 2 minutos', true);
    }, 120000) };
    V.queda = motivo;
    faixa();
  }
  // Uma consulta falhou, mas o áudio pode continuar bom. Espere o servidor antes de trocá-lo.
  if (motivo === 'eventos' || V.volta.refazendo) return;
  V.volta.refazendo = true;
  void refazer(V.volta);
}
async function refazer(volta) {
  if (V.volta !== volta) return;
  const antiga = V.pc;
  V.pc = null;
  antiga?.close();
  delete V.canais[V.sessao];
  V.esquecerFala?.();
  clearTimeout(V.limite);
  V.turno = V.sobra = V.velho = null;
  V.ignorados = null;
  if (comPalavra() === V) V.ouvindo = null;
  V.iniciada = false;
  if (V.som === V.sessao) fimDaLeitura();
  if (V.audio) { V.audio.muted = true; V.audio.srcObject = null; }
  const atual = () => V.volta === volta;
  try {
    microfones();
    const pc = await oferecer(V, () => V.lead || 'night');
    if (!atual()) return;
    const historico = V.legenda.filter(x => !x.parcial || x.quem === 'voce').map(x => x.quem + ': ' + x.texto).join('\n').slice(-3000);
    const r = await postar('/api/voz/iniciar', {
      ...V.quem, canal: V.conversa || V.quem?.canal, com: V.chamados, palavra: V.palavra, ritmo: ritmo(),
      sessionId: V.sessao, retomar: true, queda: V.queda, historico, sdp: pc.localDescription.sdp,
    }, AbortSignal.any([volta.fim.signal, AbortSignal.timeout(30000)]));
    if (!atual()) {
      if (r.sessionId && V.sessao !== r.sessionId) postar('/api/voz/parar', { sessionId: r.sessionId }).catch(() => {});
      return;
    }
    if (r.limite) return fimPorLimite(r);
    if (r.encerrada) return desligar();
    if (!r.sdp || !r.sessionId) throw Error();
    V.retomada = true;
    if (r.sessionId !== V.sessao) {
      // O servidor novo não conhece a fila antiga e volta a numerar as entregas a partir de 1.
      // Só escolha a voz depois de receber a lista e a palavra, inclusive se eram de um convidado.
      const pendentes = [V.leitura, ...(V.filaLivre || [])].filter(l =>
        resultado(l) && !l.medida && !l.superada && !l.partes.at(-1).continua);
      V.filaLivre = [];
      ajustarVozes([]);
      V.chamados = [];
      sessoesFechadas.clear();
      entregasOuvidas.clear();
      V.desde = V.desdeCanal = 0;
      V.ouvindo = null;
      V.canais = {}; V.guardados = {}; V.retidas = [];
      if (r.livre) V.filaLivre = pendentes.map(({ partes }) => ({
        partes: partes.map(p => typeof p.entregaId === 'number' ? { ...p, entregaId: V.sessao + ':' + p.entregaId } : p),
      }));
      V.sessao = r.sessionId; V.enviando = null; V.conta = Promise.resolve();
      // A consulta da sessão antiga pode estar presa. A nova precisa da lista para abrir o microfone.
      V.consultando = false;
      setTimeout(consultar, 0);
      V.direta = !!r.direta; V.livre = !!r.livre; V.pelaTranscricao = !!r.pelaTranscricao;
      V.aguardaLista = V.livre;
      V.trabalhando = false;
      V.palavra = V.livre ? V.lead : null;
      microfones();
    }
    confirmarRitmo(r.ritmo);
    V.pronto();
    await pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
    if (!atual()) return;
    // A resposta SDP sozinha não prova que o áudio voltou.
    volta.timer = setTimeout(() => {
      if (somPronto()) volta.refazendo = false;
      else void refazer(volta);
    }, 15000);
  } catch {
    if (atual()) volta.timer = setTimeout(() => refazer(volta), 3000);
  }
}
// Refaz só a conexão recusada. A sessão, o microfone e os convidados continuam os mesmos.
async function reabrirVoz(dono, quem) {
  const vez = V.vez, sessao = dono.sessao, antiga = dono.pc;
  const atual = () => vez === V.vez && (V.ligada || V.ligando) && dono.sessao === sessao &&
    (dono === V || V.falantes[quem()] === dono);
  delete V.canais[sessao];
  dono.pc = null;
  antiga.close();
  await V.conta;
  if (!atual() || dono.pc) return;
  try {
    const pc = await oferecer(dono, quem);
    if (!atual() || dono.pc !== pc) return;
    const r = await postar('/api/voz/iniciar', { sessionId: V.sessao, reabrir: sessao, sdp: pc.localDescription.sdp });
    if (!atual() || dono.pc !== pc) return;
    if (r.limite) return fimPorLimite(r);
    await pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
  } catch {
    if (!atual()) return;
    if (dono === V) reconectar('canal');
    else dono.caiu();
  }
}
async function ligar(com, quem = com ? { bot: com } : {}) {
  if (V.ligada || V.ligando) return desligar();
  if (gravando()) return recado('Termine a gravação primeiro.', true);
  const vez = ++V.vez; const minha = () => vez === V.vez;
  V.ligando = true; V.iniciada = V.refeita = false; V.com = com; V.quem = quem; V.lead = quem.bot || ''; V.estado = 'Conectando…'; V.chamados = []; V.dica = V.lead === 'dr-night' || app.bot(V.lead).comanda ? 'Pode falar do seu jeito: ele chama quem você quiser para a ligação.' : 'Pode falar do seu jeito.'; faixa();
  try {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).catch(() => { throw new Error('o navegador não deu acesso ao microfone'); });
    if (!minha()) { for (const t of mic.getTracks()) t.stop(); return; }
    V.mic = mic; microfones();
    const pc = await oferecer(V, () => V.lead || 'night');
    if (!minha()) return;
    const r = await postar('/api/voz/iniciar', { sdp: pc.localDescription.sdp, ritmo: ritmo(), ...quem });
    if (!minha()) { if (r?.sessionId) postar('/api/voz/parar', { sessionId: r.sessionId }).catch(() => {}); return; }
    if (r?.limite) return fimPorLimite(r);
    // Guarda já: se algo falhar daqui em diante, o desligar avisa o servidor.
    V.sessao = r?.sessionId || null; V.porVez = r?.porVez === true; V.direta = r?.direta === true; V.pelaTranscricao = !!r?.pelaTranscricao; V.livre = !!r?.livre && V.direta; if (V.livre && r.lead) V.lead = r.lead; V.palavra = V.livre ? V.lead : null; V.quieto = false; V.tempos = []; V.pronto?.();
    if (!r?.sdp || !r.sessionId) throw new Error(r?.texto || 'o DarkLune não abriu a voz');
    confirmarRitmo(r.ritmo);
    void enviarRitmo();
    await pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
    if (!minha()) return;
    V.ligada = true; V.ligando = false; V.estado = 'Ouvindo'; V.comecou = new Date().toISOString(); V.timer = setInterval(() => { consultar(); if (V.ligada) faixa(); }, 1000); faixa(); consultar();
    if (V.direta) V.inicio = setTimeout(() => { if (minha() && !V.iniciada) reconectar('canal'); }, 15000);
    pc.onconnectionstatechange?.();
  } catch (e) { if (minha()) await desligar(e.message || String(e)); }
}
// O relógio da conversa no ChatGPT só anda enquanto chega som. Quem só escutava ficava parado e caía sem falar nada:
// cada convidado manda silêncio pela sua cópia até receber a palavra.
function calar(f) { const t = V.mic.getAudioTracks()[0].clone(); t.enabled = false; f.silencio = t; f.pc.addTrack(t, new MediaStream([t])); }
async function falante(nome, deNovo = false) {
  const vez = V.vez; const f = V.falantes[nome] = { pc: new RTCPeerConnection(), audio: null }; const vale = () => vez === V.vez && V.falantes[nome] === f;
  try {
    calar(f); if (V.livre) microfones(); abrirCanal(f.pc, f, () => nome);
    f.pc.ontrack = (e) => { if (vale()) aoSom(f, e.streams[0] || new MediaStream([e.track])); };
    f.pc.onconnectionstatechange = () => {
      if (!vale() || !f.pc || f.pc.connectionState !== 'failed') return;
      if (V.livre && f.sessao) f.caiu();
      fecharFalante(nome);
      if (!V.livre && V.ligada && V.vozes.includes(nome)) falante(nome);
    };
    await f.pc.setLocalDescription(await f.pc.createOffer()); await esperarIce(f.pc, 2000);
    if (!vale()) return f.pc.close();
    const r = await postar('/api/voz/falante', { sessionId: V.sessao, sdp: f.pc.localDescription.sdp, bot: nome });
    if (!vale()) return;
    if (r?.limite) return fimPorLimite(r);
    if (!r?.sdp) throw new Error(r?.texto || 'sem resposta');
    f.sessao = r.sessionId; f.pronto?.();
    if (vale()) await f.pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
  } catch (e) {
    if (V.falantes[nome] !== f || f.refeita) return;
    fecharFalante(nome);
    if (!deNovo) setTimeout(() => {
      if (vez === V.vez && V.ligada && V.vozes.includes(nome) && !V.falantes[nome]) falante(nome, true);
    }, 1200);
  }
}
async function consultar() {
  if (!V.ligada || V.consultando) return;
  V.consultando = true; const vez = V.vez, sessao = V.sessao, queda = V.queda;
  try {
    const r = await postar('/api/voz/eventos', { sessionId: sessao, desde: V.desde, desdeCanal: V.desdeCanal, esperar: !V.volta, queda }, AbortSignal.timeout(8000));
    if (vez !== V.vez || sessao !== V.sessao) return;
    if (r?.limite) return fimPorLimite(r);
    if (r?.sumiu) return reconectar('servidor');
    if (typeof r?.ativa !== 'boolean') return reconectar('eventos');
    // Sem a lista, repita a consulta desde o início e mantenha o prazo da reconexão.
    if (V.aguardaLista && r.ativa && !r.eventos?.some(e => e.tipo === 'chamar')) return;
    if (queda === 'voltou' && V.queda === queda) V.queda = null;
    if (r.conversa) V.conversa = r.conversa;
    avisarUso(r.consumo);
    atualizarPedidos(r.aprovacoes || []);
    for (const e of r?.eventos || []) {
      if (typeof e.n === 'number') V.desde = Math.max(V.desde, e.n);
      if (e.tipo === 'transcricao' || e.tipo === 'aviso') porFala(e.papel === 'voce' ? 'voce' : e.quem || V.lead || 'night', String(e.texto || ''), false, e.turno, e.sessao);
      else if (e.tipo === 'chamar') {
        const b = V.chamados = (e.bots || []).map(String);
        if (V.falando && !b.includes(V.falando)) falando(null);
        if (V.vozes.some((n) => !b.includes(n))) ajustarVozes(V.vozes.filter((n) => b.includes(n)));
        if (!V.porVez) ajustarVozes(b); /* servidor velho */ V.estado = b.length ? `Na ligação: ${b.join(', ')}` : 'Ouvindo';
      }
      else if (e.tipo === 'gravarRecado' && r.ativa && Date.now() - e.em < 15000) gravarNaLigacao(e.pedido);
      else if (e.tipo === 'ritmo') confirmarRitmo(e.ritmo);
      else if (e.tipo === 'trabalho') V.trabalhando = e.ativo;
      else if (e.tipo === 'palavra') passarPalavra(e.bot);
      else if (e.tipo === 'vozes') ajustarVozes((e.bots || []).map(String));
      else if (e.tipo === 'textoPronto' && V.direta) V.tempos.push(e);
      else if (e.tipo === 'falando') falando(V.vozes.includes(e.bot) ? e.bot : null);
      else if (e.tipo === 'fim') { await desligar(e.erro); return; }
    }
    if (V.livre && V.palavra !== V.lead && !V.chamados.includes(V.palavra)) passarPalavra(V.lead);
    if (V.aguardaLista && r.ativa) { V.aguardaLista = false; microfones(); ajustarSaida(); lerProxima(); }
    for (const c of r?.canal || []) { V.desdeCanal = Math.max(V.desdeCanal, c.n); porNoCanal(c.s, c.e); }
    if (!r.ativa) return desligar();
    confirmarRitmo(r.ritmo);
    if (V.volta && queda && somPronto()) voltou();
    void enviarRitmo();
    // A consulta normal já espera no servidor até chegar um evento.
    faixa(); setTimeout(consultar, V.volta ? 750 : 0);
  } catch { if (vez === V.vez && sessao === V.sessao) reconectar('eventos'); }
  finally { if (vez === V.vez && sessao === V.sessao) V.consultando = false; }
}
addEventListener('pagehide', () => { if (V.sessao) fetch('/api/voz/parar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: V.sessao, token: $('meta[name=night-token]').content }), keepalive: true }).catch(() => {}); });

export { gravarNaLigacao };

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
export const sessaoDaVoz = () => V.ligada ? V.sessao : null;

export function botaoDeVoz(canal) {
  if (!navigator.mediaDevices?.getUserMedia) return null;
  const lead = app.resumo.bots.find((b) => b.comanda)?.nome;
  if (canal.tipo === 'grupo') return lead || canal.bots.length ? botao('Ligar para o grupo', () => { ligar('@time', { bot: canal.bots.includes(lead) || !canal.bots.length ? lead : canal.bots[0], com: canal.bots, canal: canal.id }); }) : null;
  if (canal.id !== 'night') return botao(`Ligar para ${nomeDe(canal.nome)}`, () => { ligar(canal.nome); });
  return botao('Falar por voz', (b) => { if (V.ligada || V.ligando) return void desligar(); menu(b, [{ texto: 'Falar com o DarkLune', fn: () => { ligar(''); } }, lead ? { texto: 'Ligar para o time', fn: () => { ligar('@time', { bot: lead }); } } : null]); });
}
