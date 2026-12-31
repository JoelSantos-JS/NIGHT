// O gravador só recebe uma faixa sua. Na ligação ela é uma cópia que nunca vai ao WebRTC.
import { $, h, recado, subir } from './nucleo.js';

export function erroDosAnexos(itens, novos = [], reserva = 0, convidado = false) {
  const bytes = [...itens, ...novos].map(a => a.size ?? a.bytes ?? a.anexo?.bytes ?? 0);
  if (convidado && bytes.some(n => n > 25 * 1024 * 1024)) return 'Cada arquivo pode ter até 25 MiB.';
  if (bytes.length + reserva > 10 || bytes.reduce((s, n) => s + n, 0) > 100 * 1024 * 1024)
    return 'Cada mensagem pode ter até 10 anexos, somando no máximo 100 MiB.';
}

export function prepararAnexo(arquivo, atualizar) {
  const a = { nome: arquivo.name || 'imagem.png', bytes: arquivo.size };
  a.subir = () => {
    a.erro = erroDosAnexos([], [arquivo]);
    if (a.erro) { a.espera = Promise.resolve(); return; }
    const controle = new AbortController();
    a.cancelar = () => controle.abort();
    a.espera = subir(arquivo, controle.signal).then(anexo => { a.anexo = anexo; }, e => { a.erro = e.message; }).then(atualizar);
  };
  a.subir();
  return a;
}

export function gravado(arquivo) {
  const a = prepararAnexo(arquivo);
  a.tocador = h('audio', { controls: true, src: URL.createObjectURL(arquivo), 'aria-label': 'Ouvir recado' });
  return a;
}

export function liberar(a) {
  if (!a.anexo) a.cancelar?.();
  if (a.tocador) { a.tocador.pause(); URL.revokeObjectURL(a.tocador.src); }
}

// O cartão sobrevive à troca de conversa e ao fim da ligação. Cada tentativa usa o mesmo pedido.
export function enviarGravado(texto, itens, enviar) {
  const idPedido = crypto.randomUUID();
  const descartar = () => { cartao.remove(); itens.forEach(liberar); };
  const tentar = async () => {
    deNovo.disabled = tirar.disabled = true;
    try {
      await Promise.all(itens.map(a => a.espera));
      const falta = itens.find(a => !a.anexo?.arquivo);
      if (falta) throw Error(falta.erro || 'O DarkLune não respondeu direito.');
      await enviar({ texto, anexos: itens.map(a => a.anexo), idPedido });
      descartar();
    } catch (e) {
      recado(e.message, true);
      deNovo.disabled = tirar.disabled = false;
    }
  };
  const deNovo = h('button.b', { type: 'button', onclick: () => {
    for (const a of itens) if (!a.anexo?.arquivo) a.subir();
    return tentar();
  } }, 'Tentar de novo');
  const tirar = h('button.b', { type: 'button', onclick: descartar }, 'Descartar');
  const cartao = h('div.recado', { style: { 'pointer-events': 'auto' } }, texto,
    itens.filter(a => a.tocador).map(a => h('div.ouvir-recado', a.tocador)), h('div.acoes', deNovo, tirar));
  $('#recados').append(cartao);
  return tentar();
}

let atual;
export const gravando = () => !!atual;
export function gravarRecado(aoFim, mic) {
  if (atual) return;
  let faixa, gravador, inicio, timer, limite, bytes = 0, encerrado = false;
  const partes = [];
  const tempo = h('strong', '0:00');
  const parar = () => {
    clearInterval(timer); clearTimeout(limite);
    if (gravador?.state === 'recording') gravador.stop();
    faixa?.stop();
    faixa = null;
  };
  const fim = (arquivo, erro) => {
    if (encerrado) return;
    encerrado = true;
    parar();
    atual = null;
    aoFim(arquivo);
    if (erro) recado(erro, true);
  };
  const cancelar = () => fim();
  const pronto = h('button.b.forte', { type: 'button', disabled: true, onclick: parar }, 'Terminar');
  const e = h('div.gravacao', h('span', mic ? 'Só gravando' : 'Gravando'), tempo,
    h('button.b', { type: 'button', onclick: cancelar }, 'Cancelar'), pronto);
  const cheio = () => fim(null, 'O recado pode ter até 10 MB.');
  const falhou = () => fim(null, 'Não consegui gravar. Tente de novo.');
  const iniciar = async () => {
    try {
      if (encerrado) return;
      faixa = mic ? mic.getAudioTracks()[0].clone() : (await navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
      if (encerrado) return faixa.stop();
      if (faixa.readyState === 'ended') return falhou();
      faixa.enabled = true;
      faixa.onended = falhou;
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
      if (!mimeType) return falhou();
      gravador = new MediaRecorder(new MediaStream([faixa]), { mimeType, audioBitsPerSecond: 64000 });
      gravador.onerror = falhou;
      gravador.ondataavailable = ({ data }) => {
        if (encerrado || !data.size) return;
        if ((bytes += data.size) > 10 * 1024 * 1024) return cheio();
        partes.push(data);
      };
      gravador.onstop = () => {
        if (encerrado) return;
        if (!bytes) return falhou();
        const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'weba';
        fim(new File(partes, 'recado.' + ext, { type: mimeType }));
      };
      gravador.start(1000);
      pronto.disabled = false;
      inicio = Date.now();
      timer = setInterval(() => {
        const s = Math.floor((Date.now() - inicio) / 1000);
        tempo.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
      }, 250);
      // Chegou no limite: para e guarda o que ele já falou.
      limite = setTimeout(() => { parar(); recado('O recado pode ter até 10 minutos.'); }, 595000);
    } catch { if (faixa) falhou(); else fim(null, 'O navegador não deixou usar o microfone.'); }
  };
  atual = { e, cancelar };
  queueMicrotask(iniciar);
  return atual;
}
addEventListener('pagehide', () => atual?.cancelar());
