import { congelar, pixels, recortar } from '../lib/recorte.mjs';

const $ = s => document.querySelector(s);
const foto = $('#foto'), parte = $('#parte'), area = $('#area'), dica = $('#dica');
const form = $('form'), pergunta = $('#pergunta'), bot = $('#bot'), mandar = $('#mandar');
const aviso = $('#aviso'), resposta = $('article');
let inicio, ponto, arrastando, enviando, frases;
const t = s => frases[s] || s;
const fechar = () => { foto.width = parte.width = 0; window.close(); };

// A tela inteira só existe aqui. Nenhum quadro passa pela ponte com o painel.
window.congelarMonitor = async (width, height) => {
  const video = document.createElement('video');
  video.muted = true;
  const fluxo = await navigator.mediaDevices.getDisplayMedia({
    audio: false, video: { width: { ideal: width }, height: { ideal: height }, resizeMode: 'none' },
  });
  await congelar(foto, video, fluxo);
};

function mostrar() {
  const a = inicio || ponto;
  area.className = inicio ? '' : 'ponto';
  Object.assign(area.style, {
    left: Math.min(a.x, ponto.x) + 'px', top: Math.min(a.y, ponto.y) + 'px',
    width: inicio ? Math.abs(a.x - ponto.x) + 'px' : '', height: inicio ? Math.abs(a.y - ponto.y) + 'px' : '',
  });
  dica.hidden = !!inicio;
}

function marcar() {
  const r = pixels(inicio, ponto, foto.getBoundingClientRect(), foto);
  if (!r) {
    inicio = null;
    dica.textContent = t('Marque apenas um pedaço da tela. Esc cancela.');
    return mostrar();
  }
  recortar(foto, parte, r);
  $('#marcar').hidden = true;
  $('#medida').textContent = r.width + ' × ' + r.height + ' px';
  window.recorte.marcou(ponto.x, ponto.y);
  form.hidden = false;
  pergunta.focus();
}

const local = e => ({ x: e.clientX, y: e.clientY });
foto.onpointerdown = e => {
  if (e.button || !e.isPrimary) return;
  foto.setPointerCapture(e.pointerId);
  arrastando = e.pointerId;
  inicio = ponto = local(e);
  mostrar();
};
foto.onpointermove = e => {
  if (arrastando === e.pointerId) { ponto = local(e); mostrar(); }
};
foto.onpointercancel = fechar;
foto.onpointerup = e => {
  if (arrastando !== e.pointerId) return;
  arrastando = null;
  ponto = local(e);
  marcar();
};
window.onkeydown = e => {
  if (e.key === 'Escape') return fechar();
  if (!form.hidden || !ponto || arrastando != null) return;
  if (e.key === 'Enter' && !e.repeat) {
    e.preventDefault();
    if (inicio) marcar();
    else { inicio = ponto; mostrar(); }
    return;
  }
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!d) return;
  e.preventDefault();
  const passo = e.shiftKey ? 20 : 1;
  ponto = { x: Math.max(0, Math.min(innerWidth, ponto.x + passo * d[0])),
    y: Math.max(0, Math.min(innerHeight, ponto.y + passo * d[1])) };
  mostrar();
};

window.recorte.aoAbrir(info => {
  frases = info.frases;
  document.documentElement.dataset.tema = info.tema || 'escuro';
  if (frases.Perguntar) document.documentElement.lang = 'en';
  dica.textContent = t('Arraste para marcar ou use as setas e Enter nos dois cantos. Esc cancela.');
  $('#titulo').textContent = t('Perguntar sobre o recorte');
  pergunta.placeholder = t('O que você quer saber?');
  pergunta.setAttribute('aria-label', pergunta.placeholder);
  $('#fechar').onclick = fechar;
  $('#fechar').setAttribute('aria-label', t('Fechar recorte'));
  bot.setAttribute('aria-label', t('A quem perguntar'));
  if (info.ligacao) {
    bot.add(new Option(t('Ligação em curso'), ''));
    bot.disabled = true;
  } else for (const [id, nome] of info.bots) bot.add(new Option(nome, id, false, id === 'dr-night'));
  if (info.remoto) {
    $('#servidor').hidden = false;
    $('#servidor').textContent = t('Enviar o recorte ao servidor') + ' ' + info.remoto;
  }
  mandar.textContent = t('Perguntar');
  ponto = { x: info.x, y: info.y };
  mostrar();
});

form.onsubmit = async e => {
  e.preventDefault();
  const texto = pergunta.value.trim();
  if (!texto || enviando || form.hidden || !resposta.hidden) return;
  enviando = pergunta.disabled = true;
  const eraLigacao = bot.disabled;
  bot.disabled = true;
  mandar.type = 'button';
  mandar.textContent = t('Cancelar');
  mandar.onclick = fechar;
  const inicio = Date.now();
  aviso.className = 'espera';
  const contar = () => { aviso.textContent = t('Perguntando…') + ' ' + Math.floor((Date.now() - inicio) / 1000) + ' s'; };
  contar();
  const relogio = setInterval(contar, 1000);
  try {
    const blob = await new Promise(ok => parte.toBlob(ok));
    const r = await window.recorte.perguntar({ bot: bot.value, texto, png: await blob.arrayBuffer() });
    if (!r?.texto) throw new Error(r?.erro);
    aviso.textContent = '';
    $('footer').hidden = pergunta.hidden = $('#servidor').hidden = true;
    $('#titulo').textContent = bot.selectedOptions[0].text;
    resposta.textContent = r.texto;
    resposta.hidden = false;
    resposta.focus();
  } catch (err) {
    aviso.textContent = t(err.message) || t('Confira a conversa antes de tentar de novo.');
    enviando = pergunta.disabled = false;
    mandar.type = 'submit';
    mandar.onclick = null;
    bot.disabled = eraLigacao;
    mandar.textContent = t('Perguntar');
    pergunta.focus();
  } finally { clearInterval(relogio); aviso.className = ''; }
};
