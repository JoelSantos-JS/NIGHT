// Peças que toda tela usa: criar elementos (texto sempre como texto), falar com o servidor, Markdown seguro e datas.
import { grafico } from './grafico.js';
import { traduzir } from './idioma.js';
export let TOKEN = document.querySelector('meta[name=night-token]').content;
export const $ = (s, em = document) => em.querySelector(s);

/** Maior que zero = o texto é de gente ou de bot: não traduz. */
let cru = 0;
let nomesDoTime = new Map();
let nomesProprios = new Set();
const dizer = (t) => {
  if (cru || typeof t !== 'string' || nomesProprios.has(t)) return t;
  const frase = traduzir(t);
  const principal = nomesDoTime.get('dr-night');
  return principal ? frase.replaceAll('Dr. Lune', () => principal) : frase;
};
/** Monta uma parte com texto que não é da tela (mensagem, nome, arquivo). */
export const semTraduzir = (f) => { cru++; try { return f(); } finally { cru--; } };
const DITOS = new Set(['title', 'placeholder', 'alt', 'aria-label']);

export function naVista(el) {
  if (!el?.isConnected || document.visibilityState !== 'visible') return false;
  const r = el.getBoundingClientRect();
  return r.width && r.height && r.top < innerHeight && r.bottom > 0 && r.left < innerWidth && r.right > 0;
}

// Chrome adianta até imagens lazy. Só entregamos o endereço quando a caixa entra na vista.
const fontes = new WeakMap();
let observador;
function aoAparecer(img, fonte, miniatura) {
  fontes.set(img, async () => {
    const pixels = img.clientWidth * devicePixelRatio;
    const largura = [160, 480, 640, 960].find(n => n >= pixels) || 960;
    try {
      if (typeof fonte === 'function') {
        const url = await fonte();
        // A pessoa pode ter rolado enquanto o servidor assinava o endereço.
        if (img.isConnected) aoAparecer(img, url, miniatura);
        return;
      }
      img.src = miniatura ? fonte + (fonte.includes('?') ? '&' : '?') + 'largura=' + largura : fonte;
    } catch { img.remove(); }
  });
  observador ??= new IntersectionObserver(entradas => {
    for (const e of entradas) {
      if (!e.isIntersecting || !e.intersectionRatio || !e.target.isConnected) continue;
      observador.unobserve(e.target);
      fontes.get(e.target)?.();
      fontes.delete(e.target);
    }
  }, { threshold: 0.001 });
  observador.observe(img);
}

/** h('button.sim', { onclick }, 'Texto', filho...). Nunca recebe HTML. */
export function h(tag, props, ...filhos) {
  const [nome, ...classes] = tag.split('.');
  const e = document.createElement(nome || 'div');
  if (nome === 'img') { e.loading = 'lazy'; e.decoding = 'async'; }
  if (classes.length) e.className = classes.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { filhos.unshift(props); props = null; }
  for (const [k, v0] of Object.entries(props || {})) {
    if (v0 === undefined || v0 === null || v0 === false) continue;
    const v = DITOS.has(k) ? dizer(v0) : v0;
    if (nome === 'img' && k === 'src' && props.width && props.height) aoAparecer(e, v, props.miniatura);
    else if (nome === 'img' && k === 'miniatura') continue;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className += ` ${v}`;
    else if (k === 'dados') Object.assign(e.dataset, v);
    else if (k === 'style') for (const [a, b] of Object.entries(v)) e.style.setProperty(a, b);
    else if (k in e && !k.startsWith('aria') && k !== 'list' && k !== 'form') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  por(e, filhos);
  return e;
}
/** Troca ou soma os filhos, pulando null e listas dentro de listas. */
export const trocar = (e, ...filhos) => { e.replaceChildren(); return por(e, filhos); };
export const juntar = (e, ...filhos) => por(e, filhos);
export function por(e, filhos) { for (const f of filhos.flat(9)) if (f !== null && f !== undefined && f !== false && f !== '') e.append(f instanceof Node ? f : dizer(String(f))); return e; }

const I = {
  fabrica: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10.5h18M7.5 6l-2 4.5M13 6l-2 4.5M18.5 6l-2 4.5"/><path d="m10.5 13 4 2-4 2z"/>',
  turno: '<path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z"/><path d="M17 3v6m-3-3h6"/>',
  principios: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  escritorio: '<path d="M3 14h18M5 14v6m14-6v6M7 4h10v7H7zM12 11v3M5 17h14"/>',
  inicio: '<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4v-5H9v5H5a1 1 0 0 1-1-1z"/>',
  tarefas: '<rect x="4" y="5" width="4.5" height="14" rx="1.2"/><rect x="10" y="5" width="4.5" height="9" rx="1.2"/><rect x="16" y="5" width="4" height="11.5" rx="1.2"/>',
  rotinas: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  arquivos: '<path d="M4 7a1 1 0 0 1 1-1h4l2 2h8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/>',
  docs: '<path d="M7 4h7l4 4v11a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M9 12h6M9 15.5h4"/>',
  ferramentas: '<path d="M9 4v4M15 4v4M7 8h10v3a5 5 0 0 1-10 0zM12 16v4"/>',
  habilidades: '<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H18v14H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H18v-3"/>',
  equipe: '<circle cx="9" cy="9" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M15.5 6.3a3 3 0 0 1 0 5.4M17 14.2a5 5 0 0 1 3.5 4.8"/>',
  gasto: '<path d="M5 19V11M10 19V5M15 19v-6M20 19V8"/>',
  ajustes: '<path d="M5 7h9M18 7h1M5 12h2M11 12h8M5 17h7M16 17h3"/><circle cx="16" cy="7" r="1.8"/><circle cx="9" cy="12" r="1.8"/><circle cx="14" cy="17" r="1.8"/>',
  sino: '<path d="M6.5 16V11a5.5 5.5 0 0 1 11 0v5l1.5 2H5zM10 20.5h4"/>',
  busca: '<circle cx="11" cy="11" r="6"/><path d="m15.5 15.5 4 4"/>',
  garimpo: '<path d="M6 4h12l3 5-9 11L3 9zM3 9h18M9.5 9 12 20l2.5-11"/>',
  mais: '<path d="M12 5v14M5 12h14"/>', ligar: '<path d="M6.2 4.5h2.6l1.5 4-1.9 1.4a11 11 0 0 0 5.7 5.7l1.4-1.9 4 1.5v2.6a1.8 1.8 0 0 1-2 1.8A14.6 14.6 0 0 1 4.4 6.5a1.8 1.8 0 0 1 1.8-2z"/>', baixo: '<path d="m6 9.5 6 6 6-6"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>', enviar: '<path d="M12 19V6M6.5 11 12 5.5 17.5 11"/>', parar: '<rect x="7" y="7" width="10" height="10" rx="1.5"/>',
  clipe: '<path d="m19 11-7.5 7.5a4.5 4.5 0 0 1-6.4-6.4l8-8a3 3 0 0 1 4.3 4.3l-7.9 7.9a1.5 1.5 0 0 1-2.1-2.1l7-7"/>',
  ritmo: '<path d="M5.6 18a8.5 8.5 0 1 1 12.8 0M12.9 12.9l3-3.6"/><circle cx="12" cy="14" r="1.4"/>',
  onda: '<path d="M3 10v4m4.5-8v12M12 3v18m4.5-14v10M21 10v4"/>',
  mic: '<rect x="9.2" y="4" width="5.6" height="10" rx="2.8"/><path d="M6 11.5a6 6 0 0 0 12 0M12 17.5V21"/>', som: '<path d="M4 10v4h3l4 3.5v-11L7 10zM15 9a4 4 0 0 1 0 6M17.5 6.5a8 8 0 0 1 0 11"/>',
  fio: '<path d="M5 5h14v10H11l-4 4v-4H5z"/>', copiar: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5v-3a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3"/>', baixar: '<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 19.5h14"/>',
  volta: '<path d="M14.5 5.5 8 12l6.5 6.5"/>', certo: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', tela: '<rect x="3.5" y="5" width="17" height="11.5" rx="1.5"/><path d="M9 20h6M12 16.5V20"/>', menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', pontos: '<circle cx="6" cy="12" r=".9"/><circle cx="12" cy="12" r=".9"/><circle cx="18" cy="12" r=".9"/>', rir: '<circle cx="12" cy="12" r="8"/><path d="M9 14.2a3.6 3.6 0 0 0 6 0M9.3 9.8h.01M14.7 9.8h.01"/>',
};
export function icone(n) { const t = document.createElement('template'); t.innerHTML = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n] || ''}</svg>`; return t.content.firstChild; }

/** O servidor não atendeu: diz isso em vez do erro do navegador. */
const pedir = (u, o) => fetch(u, o).catch(() => { throw new Error('O DarkLune não respondeu. Veja se ele está aberto no computador.'); });
export async function ler(oque, q = {}) {
  const u = new URL(`/api/casa/${oque}`, location.origin);
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
  return resposta(await pedir(u, { cache: 'no-store' }));
}
export const fazer = async (acao, dados = {}, signal) => {
  const r = await resposta(await pedir(`/api/casa/${acao}`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'X-Night': TOKEN }, body: JSON.stringify(dados) }));
  if (acao === 'enviar' && dados.idPedido && r?.id !== dados.idPedido) throw Error('O DarkLune não respondeu direito.');
  return r;
};
export const subir = async (arq, signal) => resposta(await pedir(`/api/casa/anexo?nome=${encodeURIComponent(arq.name || 'imagem.png')}`, { method: 'POST', signal, headers: { 'Content-Type': 'application/octet-stream', 'X-Night': TOKEN }, body: arq }));
/** Rotas antigas do painel (decisões e voz): o token vai no corpo. */
export async function postar(rota, dados, signal) {
  // Um envio preso não pode bloquear as transcrições do canal que voltou.
  if (rota === '/api/voz/canal') signal ??= AbortSignal.timeout(8000);
  const enviar = () => pedir(rota, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...dados, token: TOKEN }) });
  const usado = TOKEN;
  let r = await enviar();
  // O token é conferido antes da ação. Só repita uma recusa explícita do servidor.
  if (r.status === 403 && ['/api/voz/eventos', '/api/voz/iniciar', '/api/voz/parar'].includes(rota)) {
    const erro = await r.json().catch(() => ({}));
    if (!erro.tokenInvalido) return erro;
    if (usado === TOKEN) {
      const pagina = await pedir('/painel', { cache: 'no-store', signal });
      const novo = new DOMParser().parseFromString(await pagina.text(), 'text/html').querySelector('meta[name=night-token]')?.content;
      if (novo && usado === TOKEN) TOKEN = $('meta[name=night-token]').content = novo;
    }
    if (usado === TOKEN) return erro;
    r = await enviar();
  }
  return r.json().catch(() => ({ texto: 'O DarkLune não respondeu direito.' }));
}
export const estado = async () => resposta(await pedir('/api/estado', { cache: 'no-store' }));
async function resposta(r) {
  if (r.status === 401) { location.href = '/entrar'; throw new Error('Entre de novo.'); }
  const v = await r.json().catch(() => null);
  if (!r.ok) throw new Error(v?.texto || `O DarkLune respondeu ${r.status}.`);
  return v;
}

/** Recado curto que some sozinho. */
export function recado(texto, erro = false) {
  if (!texto) return;
  const e = h('div.recado', { class: erro ? 'erro' : '' }, texto);
  $('#recados').append(e);
  setTimeout(() => e.remove(), erro ? 9000 : 4500);
}
// Outros motivos vêm da resposta da IA ou da saída de um teste, que ficam como vieram.
const motivosDaObra = new Set([
  'Parada pelo dono.', 'Ligue uma IA em Ajustes.', 'A rodada falhou.', 'Melhoria desfeita em Ajustes.',
  'A revisão veio incompleta três vezes.', 'A diferença não cabe no cartão. Preciso dividir o pedido.',
  'A revisão recusou a diferença sem explicar.', 'O programa mudou de novo durante a revisão.',
  'Sem aprovação, deixei o programa como estava.', 'nada mudou na cópia',
  'a instalação foi interrompida', 'o DarkLune não abriu com ela, então voltou sozinho',
]);

/** A mesma fila na conversa com o líder e nos ajustes. */
export function linhaDaObra() {
  const linha = h('div');
  let consulta = 0, exibida = 0;
  const etapas = { fila: 'na fila', 'achando a causa': 'Achando a causa', escrevendo: 'Escrevendo', testando: 'Testando', revisando: 'Revisando', 'aguardando seu sim': 'Aguardando seu sim', reabrindo: 'Reabrindo' };
  const atualizar = async () => {
    const numero = ++consulta;
    const { obras, parada } = await ler('obras');
    if (numero < exibida) return;
    exibida = numero;
    trocar(linha, obras.map((x) => h('div.lin', h('span.lin-t', semTraduzir(() => h('strong.uma', x.pedido)),
      h('span.sub', x.etapa === 'esperando' ? `Esperando limite até ${hora(new Date(x.ate).toISOString())}` : etapas[x.etapa]),
      h('span.sub', x.atrasada ? `Há ${x.passou} min · Passou do previsto · volta ${x.volta}`
        : `Há ${x.passou} min · faltam cerca de ${x.minutos} min`)),
      x.etapa === 'reabrindo' ? null : acao('b.p', 'Parar', async () => { await fazer('obra-parar', { id: x.id }); await atualizar(); }))));
    if (!parada) return;
    const chave = parada.motivo.replace('revisao', 'revisão');
    const motivo = motivosDaObra.has(chave) ? traduzir(chave) : parada.motivo.replace(
      /^(?:\d+ de \d+ arquivos de teste falharam:|o verificador de tipos reclamou:)/, traduzir);
    juntar(linha, h('div.lin',
      h('span.lin-t.obra-parada', h('span.sub', 'Obra parada'), semTraduzir(() => [
        h('strong.uma', { title: parada.pedido }, parada.pedido), h('span.sub.uma', { title: motivo }, motivo)])),
      acao('b.p', 'Continuar', async () => { await fazer('obra-continuar', { id: parada.id }); await atualizar(); })));
  };
  const relogio = setInterval(() => { if (linha.isConnected) atualizar().catch(() => {}); else clearInterval(relogio); }, 4000);
  atualizar().catch(() => {});
  return linha;
}

/** Botão que trabalha: trava enquanto roda e mostra o erro com as palavras do servidor. */
export function acao(classe, texto, fn, props = {}) {
  const b = h(`button.${classe}`, { type: 'button', ...props }, texto);
  b.addEventListener('click', async (ev) => {
    ev.stopPropagation();
    if (b.disabled) return;
    b.disabled = true;
    try { const r = await fn(b); if (r?.texto) recado(r.texto); } catch (e) { recado(e.message, true); } finally { b.disabled = false; }
  });
  return b;
}
export const iconeBtn = (nome, rotulo, fn, classe = '') => { const b = acao(`ib${classe}`, icone(nome), fn, { title: rotulo, 'aria-label': rotulo }); return b; };

const cores = ['#6d83ff', '#23b08f', '#e0713a', '#d4558d', '#9a74ec', '#33a3d1', '#d3ab2a', '#6bb257', '#e5615c', '#b9a58a', '#4fc3c0', '#c86be0'];
const soma = (t) => { let n = 0; for (const c of t) n = (n * 31 + c.charCodeAt(0)) >>> 0; return n; };
/** Como o nome do bot aparece para quem lê: "dr-night" vira "Dr. Lune", "marketing" vira "Marketing". */
const ACENTO = { video: 'Vídeo', trafego: 'Tráfego' };
/** Cada bot do time com a sua cor: quem não escolheu ganha a primeira livre, para ninguém ficar igual ao vizinho. */
export function pintarTime(bots) {
  nomesDoTime = new Map(bots.filter(b => b.nomeExibicao).map(b => [b.nome, b.nomeExibicao]));
  nomesProprios = new Set(nomesDoTime.values());
  const usadas = new Set(bots.map((b) => b.cor).filter(Boolean)); for (const b of bots) { if (b.cor) continue; const i = soma(b.nome); for (let k = 0; k < cores.length; k++) { const c = cores[(i + k) % cores.length]; if (!usadas.has(c) || usadas.size >= cores.length) { b.cor = c; usadas.add(c); break; } } } }
export const nomeDe = (n) => nomesDoTime.get(n) || ACENTO[n] || ( (n === 'night' || n === 'NIGHT' || n === 'DarkLune' ? 'DarkLune' : n === 'dr-night' ? 'Dr. Lune' : String(n || '').split('-').map((x, i) => (i ? x : x.charAt(0).toUpperCase() + x.slice(1))).join(' ')));
/** A lua do bot. `fase`: 'anda' (trabalhando) ou 'pede' (esperando você); vazio = parado. */
export function avatar(b, tam = '', fase = '') {
  if (nomeDe(b.nome) === 'DarkLune') return h('span.av.night', { class: tam, 'aria-hidden': 'true' }, h('img', { src: '/icone.svg', alt: '', width: 42, height: 42 }));
  const n = soma(b.nome);
  return h('span.av', { class: `${tam} ${b.comanda ? 'eclipse' : `r${(n >>> 3) % 5}`} ${fase}`, style: { '--c': b.cor || cores[n % cores.length] }, 'aria-hidden': 'true' }, b.icone && !b.comanda ? h('span', b.icone) : null);
}

const doisD = (n) => String(n).padStart(2, '0');
export const hora = (iso) => { const d = new Date(iso); return `${doisD(d.getHours())}:${doisD(d.getMinutes())}`; };
export function quando(iso) {
  const d = new Date(iso); const s = (Date.now() - d) / 1000;
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  const hoje = new Date(); const ontem = new Date(); ontem.setDate(ontem.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return hora(iso);
  if (d.toDateString() === ontem.toDateString()) return `ontem, ${hora(iso)}`;
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', ...(d.getFullYear() === hoje.getFullYear() ? {} : { year: 'numeric' }) });
}
export const dia = (iso) => { const d = new Date(iso); const hoje = new Date(); const o = new Date(); o.setDate(o.getDate() - 1); return d.toDateString() === hoje.toDateString() ? 'Hoje' : d.toDateString() === o.toDateString() ? 'Ontem' : d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }); };
export const tamanho = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1).replace('.', ',')} MB`);
export const mil = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} mi` : n >= 1000 ? `${Math.round(n / 1000)} mil` : String(n));
export const duracao = (desde) => { const s = Math.max(0, Math.floor((Date.now() - new Date(desde)) / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
export async function copiar(t, b) {
  try {
    await navigator.clipboard.writeText(t);
  } catch {
    const a = h('textarea', { value: t });
    const onde = b?.closest('dialog') || document.body;
    onde.append(a);
    let copiou = false;
    try {
      a.select();
      copiou = document.execCommand('copy');
    } catch {
      copiou = false;
    } finally {
      a.remove();
    }
    if (!copiou) {
      recado('Não consegui copiar. Selecione o texto e copie manualmente.', true);
      return;
    }
  }
  if (b) {
    b.classList.add('feito');
    setTimeout(() => b.classList.remove('feito'), 1200);
  }
}

// ---------- Markdown: vira elementos, nunca HTML ----------
const RE = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*(?=\S)([\s\S]*?\S)\*\*|(?<![\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\w)|(?<!\w)_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)|~~(?=\S)([\s\S]*?\S)~~|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\[\[([^\]\n]{1,120})\]\]|(https?:\/\/[^\s<>"')\]]*[^\s<>"')\].,;:!?])|(?<![\w/.])@([a-z][a-z0-9-]{1,30})/g;
const link = (url, ...f) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, ...f);
export function linha(t) {
  const out = []; let i = 0;
  for (const m of t.matchAll(RE)) {
    if (m.index > i) out.push(t.slice(i, m.index));
    i = m.index + m[0].length;
    if (m[2] !== undefined) out.push(h('code', m[2]));
    else if (m[3] !== undefined) out.push(h('strong', linha(m[3])));
    else if (m[4] !== undefined || m[5] !== undefined) out.push(h('em', linha(m[4] ?? m[5])));
    else if (m[6] !== undefined) out.push(h('s', linha(m[6])));
    else if (m[8] !== undefined) out.push(link(m[8], linha(m[7])));
    else if (m[9] !== undefined) out.push(h('a.interno', { href: `#/doc/${encodeURIComponent(m[9])}` }, m[9]));
    else if (m[10] !== undefined) out.push(link(m[10], m[10].replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)));
    else out.push(h('span.mencao', `@${nomesDoTime.get(m[11]) || m[11]}`));
  }
  if (i < t.length) out.push(t.slice(i));
  return out;
}
export function markdown(texto, opcoes) { return semTraduzir(() => montarMarkdown(texto, opcoes)); }
function montarMarkdown(texto, { id, parcial = false } = {}) {
  let indice = 0;
  const raiz = h('div.md');
  const L = String(texto || '').replace(/\r\n?/g, '\n').split('\n');
  // A linha da tabela que ainda está chegando só aparece quando fecha: antes disso sairia crua embaixo da tabela.
  if (parcial && /^\s*\|/.test(L.at(-1)) && !/\|\s*$/.test(L.at(-1).slice(1))) L.pop();
  const blocos = (ls, onde) => {
    for (let i = 0; i < ls.length; i++) {
      const l = ls[i]; let m;
      if (!l.trim()) continue;
      if ((m = /^\s*(```+|~~~+)\s*([\w+-]*)/.exec(l))) {
        const cod = [];
        for (i++; i < ls.length && !ls[i].trim().startsWith(m[1]); i++) cod.push(ls[i]);
        const t = cod.join('\n');
        if (parcial && i === ls.length && !t && 'grafico'.startsWith(m[2].toLowerCase())) continue;
        if (m[2].toLowerCase() === 'grafico') {
          const desenho = grafico(t, { id, indice: indice++, parcial, aberto: i === ls.length });
          if (desenho) { onde.append(desenho); continue; }
          onde.append(h('small', traduzir('Não deu para desenhar o gráfico.')));
        }
        onde.append(h('div.codigo', h('div.codigo-topo', h('span', m[2] || 'texto'), h('button.lk', { type: 'button', onclick: (e) => copiar(t, e.currentTarget) }, traduzir('Copiar'))), h('pre', h('code', t))));
      } else if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) onde.append(h(`h${Math.min(6, m[1].length + 1)}`, linha(m[2].replace(/\s+#+$/, ''))));
      else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) onde.append(h('hr'));
      else if (/^\s*>/.test(l)) { const q = []; for (; i < ls.length && /^\s*>/.test(ls[i]); i++) q.push(ls[i].replace(/^\s*>\s?/, '')); i--; const b = h('blockquote'); blocos(q, b); onde.append(b); }
      else if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(ls[i + 1] || '')) {
        const cel = (x) => x.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
        const cab = cel(l); const linhas = [];
        for (i += 2; i < ls.length && /^\s*\|.*\|\s*$/.test(ls[i]); i++) linhas.push(cel(ls[i]));
        i--;
        onde.append(h('div.tabela', h('table', h('thead', h('tr', cab.map((c) => h('th', linha(c))))), h('tbody', linhas.map((r) => h('tr', cab.map((_, n) => h('td', linha(r[n] || '')))))))));
      } else if ((m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(l))) {
        const recuo = m[1].length; const num = /\d/.test(m[2]);
        const lista = h(num ? 'ol' : 'ul'); if (num) lista.start = parseInt(m[2], 10);
        for (; i < ls.length; i++) {
          const it = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(ls[i]);
          if (!it || it[1].length < recuo || it[1].length > recuo + 1 || /\d/.test(it[2]) !== num) { if (!ls[i].trim() && /^(\s*)([-*+]|\d+[.)])\s+/.test(ls[i + 1] || '')) continue; break; }
          const dentro = [];
          while (i + 1 < ls.length && (/^\s{2,}\S/.test(ls[i + 1]) && ls[i + 1].search(/\S/) > recuo + 1)) dentro.push(ls[++i].slice(recuo + 2));
          const caixa = /^\[([ xX])\]\s+(.*)$/.exec(it[3]);
          const li = h('li', caixa ? [h('input', { type: 'checkbox', checked: caixa[1] !== ' ', disabled: true }), ' ', linha(caixa[2])] : linha(it[3]));
          if (dentro.length) blocos(dentro, li);
          lista.append(li);
        }
        i--; onde.append(lista);
      } else {
        const p = [l];
        while (i + 1 < ls.length && ls[i + 1].trim() && !/^\s*(```|~~~|#{1,6}\s|>|\||[-*+]\s|\d+[.)]\s)/.test(ls[i + 1])) p.push(ls[++i]);
        onde.append(h('p', p.flatMap((x, n) => [n ? h('br') : null, ...linha(x)])));
      }
    }
  };
  blocos(L, raiz);
  return raiz;
}

// ---------- Janela, menu e confirmação ----------
export function janela(titulo, corpo, { larga = false, aoFechar } = {}) {
  const d = h('dialog.janela', { class: larga ? 'larga' : '', 'aria-label': titulo });
  const fechar = () => d.close();
  por(d, [h('header', h('h2', titulo), h('button.ib', { type: 'button', 'aria-label': 'Fechar', onclick: fechar }, icone('x'))), h('div.janela-corpo', typeof corpo === 'function' ? corpo(fechar) : corpo)]);
  d.addEventListener('close', () => { d.remove(); aoFechar?.(); });
  d.addEventListener('mousedown', (e) => { if (e.target === d) fechar(); });
  document.body.append(d); d.showModal();
  return { d, fechar };
}
export const confirmar = (titulo, texto, sim, perigo = false) => new Promise((ok) => {
  let r = false;
  janela(titulo, (fechar) => [h('p.sub', texto), h('div.acoes.fim', h('button.b', { type: 'button', onclick: fechar }, 'Cancelar'), h(`button.b.${perigo ? 'perigo' : 'forte'}`, { type: 'button', onclick: () => { r = true; fechar(); } }, sim))], { aoFechar: () => ok(r) });
});
export function menu(botao, itens) {
  document.querySelector('.menu')?.remove();
  const m = h('div.menu', { role: 'menu' }, itens.filter(Boolean).map((i) => h('button', { type: 'button', role: 'menuitem', class: i.perigo ? 'perigo' : '', onclick: async () => { m.remove(); try { const r = await i.fn(); if (r?.texto) recado(r.texto); } catch (e) { recado(e.message, true); } } }, i.texto)));
  document.body.append(m);
  const r = botao.getBoundingClientRect();
  m.style.left = `${Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8))}px`;
  m.style.top = `${r.bottom + m.offsetHeight + 8 > innerHeight ? r.top - m.offsetHeight - 4 : r.bottom + 4}px`;
  m.firstChild?.focus();
  const sair = (e) => { if (e.type === 'keydown' && e.key !== 'Escape') return; if (e.type === 'pointerdown' && m.contains(e.target)) return; m.remove(); removeEventListener('pointerdown', sair, true); removeEventListener('keydown', sair, true); };
  addEventListener('pointerdown', sair, true); addEventListener('keydown', sair, true);
}

export const campo = (rotulo, el, dica) => h('label.campo', h('span', rotulo), el, dica ? h('small', dica) : null);
export const texto = (v = '', p = {}) => h('input', { type: 'text', value: v ?? '', ...p });
export const area = (v = '', p = {}) => h('textarea', { value: v ?? '', rows: 4, ...p });
export const escolha = (v, opcoes, p = {}) => h('select', p, opcoes.map((o) => { const [a, b] = Array.isArray(o) ? o : [o, o]; return h('option', { value: a, selected: String(a) === String(v ?? '') }, b); }));
export const liga = (rotulo, v, p = {}) => { const i = h('input', { type: 'checkbox', role: 'switch', checked: !!v, ...p }); return { e: h('label.liga', i, h('span', rotulo)), i }; };
export function varias(valores, opcoes) {
  const s = new Set(valores);
  const e = h('div.varias', opcoes.map(([v, r, dica]) => h('label.ficha-op', { title: dica || '' }, h('input', { type: 'checkbox', checked: s.has(v), onchange: (ev) => { if (ev.target.checked) s.add(v); else s.delete(v); } }), h('span', r))));
  return { e: opcoes.length ? e : h('p.sub', 'Nada para escolher ainda.'), valores: () => [...s] };
}
export const cabeca = (titulo, sub, ...acoes) => h('header.topo', h('button.ib.so-cel', { type: 'button', 'aria-label': 'Abrir conversas', onclick: () => { location.hash = '#/conversas'; } }, icone('menu')), h('div.topo-t', h('h1', titulo), sub ? h('p.sub', sub) : null), acoes.length ? h('div.acoes', acoes) : null);
export const vazio = (titulo, texto, ...acoes) => h('div.vazio', h('p.vazio-t', titulo), texto ? h('p.sub', texto) : null, acoes.length ? h('div.acoes', acoes) : null);
