// A casca da tela: barra do lado, endereços (#/...), o que muda sozinho (eventos) e a busca rápida.
import { $, h, por, ler, fazer, icone, avatar, quando, recado, janela, texto, campo, varias, acao, confirmar, menu, trocar } from './nucleo.js';
import { conversa, abrirFio } from './conversa.js';
import { inicio } from './inicio.js';
import { comeco } from './comeco.js';
import { idioma } from './idioma.js';
import { equipe, paginaDoBot, novoBot } from './equipe.js';
import { tarefas } from './tarefas.js';
import { rotinas } from './rotinas.js';
import { arquivos, arquivo } from './arquivos.js';
import { docs, doc } from './docs.js';
import { ferramentas, navegador } from './ferramentas.js';
import { habilidades } from './habilidades.js';
import { gasto, ajustes, avisos } from './ajustes.js';

export const app = { resumo: { canais: [], bots: [], vivos: [], avisosNovos: 0, aprovacoes: 0 }, bot: (n) => app.resumo.bots.find((b) => b.nome === n) || { nome: n }, ir: (r) => { location.hash = r; }, ouvintes: new Set() };

/** Convidado só tem as conversas dos grupos dele; o servidor recusa o resto de qualquer jeito. */
const soConversa = () => Boolean(app.resumo.pessoa);
const TELAS = { inicio, comeco, conversa: (v, a) => conversa(v, a[0], a[1]), conversas: telaDeConversas, equipe, bot: (v, a) => paginaDoBot(v, a[0], a[1]), 'novo-bot': novoBot, tarefas, rotinas, arquivos, arquivo: (v, a) => arquivo(v, a[0], a.slice(1).join('/')), docs, doc: (v, a) => doc(v, a[0]), ferramentas, navegador: (v, a) => navegador(v, a[0]), habilidades, gasto, ajustes, avisos, mais: telaMais };
const MENU = [['inicio', 'Início'], ['tarefas', 'Tarefas'], ['rotinas', 'Rotinas'], ['arquivos', 'Arquivos'], ['docs', 'Documentos']];
const MAIS = [['equipe', 'Equipe'], ['habilidades', 'Habilidades'], ['ferramentas', 'Ferramentas'], ['gasto', 'Gasto'], ['ajustes', 'Ajustes']];

/** Para onde um aviso leva: uma conversa, um arquivo ou o início. */
const doAviso = (onde) => (!onde || onde === 'inicio' ? '#/inicio' : onde.startsWith('arquivo:') ? `#/arquivo/${onde.slice(8)}` : `#/conversa/${encodeURIComponent(onde)}`);

let atual = null;
export async function desenhar() {
  const [nome, ...args] = (location.hash.replace(/^#\/?/, '') || 'inicio').split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  if (nome === 'ir') { location.replace(doAviso(args.join('/'))); return; }
  const fn = soConversa() ? (nome === 'conversa' ? TELAS.conversa : telaDeConversas) : TELAS[nome] || inicio;
  atual?.sair?.();
  $('#fio').hidden = true; $('#fio').replaceChildren(); $('#app').classList.remove('com-fio');
  document.querySelectorAll('.menu, .recado').forEach((e) => e.remove());
  const v = $('#vista');
  const minha = { ouvir: null, sair: null };
  atual = minha;
  app.tela = nome; app.args = args;
  // Cada tela desenha num pedaço próprio: a que demorou e já não é a da vez não escreve por cima.
  const palco = h('div.palco', { class: `t-${nome}` });
  trocar(v, palco);
  lado();
  try {
    const r = await fn(palco, args);
    if (atual === minha && r) Object.assign(minha, r); else r?.sair?.();
  } catch (e) { if (atual === minha) trocar(palco, h('div.vazio', h('p.vazio-t', 'Não abriu.'), h('p.sub', e.message), h('div.acoes', acao('b', 'Tentar de novo', desenhar)))); }
}

function itemDeConversa(c) {
  const vivo = app.resumo.vivos.some((x) => (c.tipo === 'direto' ? `bot:${x.bot}` === c.id : c.ultima?.estado === 'trabalhando'));
  const ativo = app.tela === 'conversa' && app.args[0] === c.id;
  return h('a.conv', { href: `#/conversa/${encodeURIComponent(c.id)}`, class: `${ativo ? 'ativa' : ''} ${c.novas ? 'novas' : ''}`, 'aria-current': ativo ? 'page' : null },
    c.tipo === 'grupo' ? h('span.av.grupo', { 'aria-hidden': 'true' }, '#') : avatar({ ...app.bot(c.nome), nome: c.nome }),
    h('span.conv-n', c.nome), vivo ? h('span.pulso', { title: 'trabalhando' }) : c.novas ? h('span.cont', String(c.novas)) : null);
}

export function lado() {
  const r = app.resumo;
  const grupos = r.canais.filter((c) => c.tipo === 'grupo');
  const diretos = r.canais.filter((c) => c.tipo === 'direto' && c.id !== 'night').sort((a, b) => (b.ultima?.em || '').localeCompare(a.ultima?.em || '') || a.nome.localeCompare(b.nome));
  const night = r.canais.find((c) => c.id === 'night');
  const nav = ([id, nome]) => h('a.nav', { href: `#/${id}`, class: app.tela === id || (id === 'equipe' && app.tela === 'bot') || (id === 'docs' && app.tela === 'doc') || (id === 'arquivos' && app.tela === 'arquivo') ? 'ativa' : '' }, icone(id), h('span', nome), id === 'inicio' && r.aprovacoes ? h('span.cont', String(r.aprovacoes)) : null);
  const l = $('#lado'); const rolagem = $('.lado-rola', l)?.scrollTop || 0;
  trocar(l, 
    h('div.lado-topo', h('a.marca', { href: '#/inicio', 'aria-label': 'Night, início' }, h('img', { src: '/icone.svg', alt: '', width: 26, height: 26 }), h('strong', 'Night')),
      soConversa() ? null : h('a.ib', { href: '#/avisos', title: 'Avisos', 'aria-label': `Avisos${r.avisosNovos ? `, ${r.avisosNovos} novos` : ''}` }, icone('sino'), r.avisosNovos ? h('span.ponto') : null)),
    soConversa() ? null : h('button.busca', { type: 'button', onclick: busca }, icone('busca'), h('span', 'Procurar ou ir para'), h('kbd', navigator.platform.includes('Mac') ? '⌘K' : 'Ctrl K')),
    h('div.lado-rola', soConversa() ? null : MENU.map(nav), h('div.lado-t', h('span', 'Conversas'), soConversa() ? null : h('button.ib', { type: 'button', title: 'Novo grupo', 'aria-label': 'Novo grupo', onclick: novoGrupo }, icone('mais'))),
      night ? itemDeConversa(night) : null, grupos.map(itemDeConversa), diretos.map(itemDeConversa)),
    h('div.lado-pe', soConversa() ? h('form', { method: 'post', action: '/sair' }, h('p.sub', `${app.resumo.pessoa}, você entrou por convite.`), h('button.b.lk', 'Sair')) : MAIS.map(nav)));
  $('.lado-rola', l).scrollTop = rolagem;
  const cel = soConversa() ? [['conversas', 'Conversas']] : [['inicio', 'Início'], ['conversas', 'Conversas'], ['tarefas', 'Tarefas'], ['avisos', 'Avisos'], ['mais', 'Mais']];
  const novas = r.canais.reduce((a, c) => a + c.novas, 0);
  trocar($('#barra'), ...cel.map(([id, n]) => h('a', { href: `#/${id}`, class: app.tela === id || (id === 'conversas' && app.tela === 'conversa') ? 'ativa' : '' }, icone({ conversas: 'fio', avisos: 'sino', mais: 'pontos' }[id] || id), h('span', n), (id === 'avisos' && r.avisosNovos) || (id === 'conversas' && novas) || (id === 'inicio' && r.aprovacoes) ? h('i.ponto') : null)));
  document.title = `${r.avisosNovos + r.aprovacoes ? `(${r.avisosNovos + r.aprovacoes}) ` : ''}Night`;
}

function telaDeConversas(v) {
  const pinta = () => {
    const cs = [...app.resumo.canais].sort((a, b) => (b.ultima?.em || '').localeCompare(a.ultima?.em || ''));
    trocar(v, h('header.topo', h('div.topo-t', h('h1', 'Conversas')), soConversa() ? null : h('div.acoes', acao('b', 'Novo grupo', novoGrupo))),
      h('div.lista', cs.map((c) => h('a.lin', { href: `#/conversa/${encodeURIComponent(c.id)}` }, c.tipo === 'grupo' ? h('span.av.grupo', '#') : avatar(app.bot(c.nome)), h('span.lin-t', h('strong', c.nome), h('span.sub.uma', c.ultima ? `${c.ultima.autor === 'voce' ? 'Você: ' : c.tipo === 'grupo' ? `${c.ultima.autor}: ` : ''}${c.ultima.texto || 'trabalhando…'}` : app.bot(c.nome).titulo || c.topico || '')), c.novas ? h('span.cont', String(c.novas)) : c.ultima ? h('span.sub', quando(c.ultima.em)) : null))));
  };
  pinta();
  return { ouvir: (e) => { if (e.tipo === 'resumo') pinta(); } };
}
function telaMais(v) { trocar(v, h('header.topo', h('div.topo-t', h('h1', 'Mais'))), h('div.lista', [...MENU.slice(2), ...MAIS].map(([id, n]) => h('a.lin', { href: `#/${id}` }, icone(id), h('span.lin-t', h('strong', n)))))); }

export function novoGrupo() {
  const nome = texto('', { maxLength: 60, placeholder: 'Lançamento de janeiro' }); const topico = texto('', { maxLength: 300, placeholder: 'Do que este grupo trata (os bots leem)' });
  const q = varias([], app.resumo.bots.map((b) => [b.nome, b.nome, b.titulo]));
  janela('Novo grupo', (fechar) => [campo('Nome', nome), campo('Assunto', topico), h('div.campo', h('span', 'Quem participa'), q.e, h('small', 'Sem @, o Night escolhe quem responde. Com @nome, responde quem você chamou.')),
    h('div.acoes.fim', acao('b.forte', 'Criar grupo', async () => { const c = await fazer('grupo-novo', { nome: nome.value, topico: topico.value, bots: q.valores() }); fechar(); await resumo(); app.ir(`#/conversa/${encodeURIComponent(c.id)}`); }))]);
  nome.focus();
}
export function mudarGrupo(c) {
  const nome = texto(c.nome, { maxLength: 60 }); const topico = texto(c.topico, { maxLength: 300 }); const q = varias(c.bots, app.resumo.bots.map((b) => [b.nome, b.nome, b.titulo]));
  janela('Grupo', (fechar) => [campo('Nome', nome), campo('Assunto', topico), h('div.campo', h('span', 'Quem participa'), q.e), h('div.acoes.fim',
    acao('b', 'Arquivar', async () => { if (!(await confirmar('Arquivar este grupo?', 'Ele sai da lista. As mensagens continuam guardadas e aparecem na busca.', 'Arquivar'))) return; await fazer('grupo-mudar', { id: c.id, arquivado: true }); fechar(); await resumo(); app.ir('#/inicio'); }),
    acao('b.forte', 'Salvar', async () => { await fazer('grupo-mudar', { id: c.id, nome: nome.value, topico: topico.value, bots: q.valores() }); fechar(); await resumo(); desenhar(); }))]);
}

// ---------- Procurar (Ctrl K) ----------
function busca() {
  if (soConversa() || document.querySelector('dialog.janela')) return;
  const i = h('input', { type: 'search', placeholder: 'Conversa, bot, arquivo, documento, tarefa…', 'aria-label': 'Procurar' });
  const lista = h('div.achados');
  let vez = 0; let itens = []; let sel = 0;
  const j = janela('Procurar', [i, lista]); j.d.classList.add('procurar');
  const pinta = (grupos) => {
    itens = []; sel = 0;
    trocar(lista, ...grupos.filter(([, l]) => l.length).map(([t, l]) => h('section', h('h3', t), l.map((x) => { const e = h('a', { href: x.para, onclick: () => j.fechar() }, h('span', x.nome), x.sub ? h('small', x.sub) : null); itens.push(e); return e; }))));
    itens[0]?.classList.add('sel');
    if (!itens.length) trocar(lista, h('p.sub', 'Nada com essas palavras.'));
  };
  const filtra = (t) => { const q = t.toLowerCase(); return [
    ['Ir para', [...MENU, ...MAIS, ['novo-bot', 'Criar um bot']].filter(([, n]) => n.toLowerCase().includes(q)).map(([id, n]) => ({ nome: n, para: `#/${id}` }))],
    ['Conversas', app.resumo.canais.filter((c) => c.nome.toLowerCase().includes(q)).slice(0, 8).map((c) => ({ nome: c.nome, sub: app.bot(c.nome).titulo || c.topico, para: `#/conversa/${encodeURIComponent(c.id)}` }))]]; };
  const roda = async () => {
    const t = i.value.trim(); const n = ++vez; pinta(filtra(t));
    if (t.length < 2) return;
    await new Promise((ok) => setTimeout(ok, 180)); if (n !== vez) return;
    const r = await ler('procurar', { q: t }).catch(() => null); if (n !== vez || !r) return;
    pinta([...filtra(t), ['Mensagens', r.mensagens.map((m) => ({ nome: m.texto.slice(0, 110), sub: `${m.canalNome}, ${quando(m.criadoEm)}`, para: `#/conversa/${encodeURIComponent(m.canal)}${m.fio ? `/${m.fio}` : ''}` }))],
      ['Documentos', r.docs.map((d) => ({ nome: d.titulo, para: `#/doc/${d.id}` }))], ['Arquivos', r.arquivos.map((a) => ({ nome: a.caminho, sub: a.bot, para: `#/arquivo/${a.bot}/${a.caminho}` }))],
      ['Tarefas', r.tarefas.map((x) => ({ nome: x.titulo.slice(0, 110), sub: x.dono, para: '#/tarefas' }))], ['Memória', r.memorias.map((m) => ({ nome: m.texto.slice(0, 110), sub: m.bot || 'todos', para: m.bot ? `#/bot/${m.bot}/memoria` : '#/equipe' }))]]);
  };
  i.oninput = roda;
  j.d.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); itens[sel]?.classList.remove('sel'); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + itens.length) % (itens.length || 1); itens[sel]?.classList.add('sel'); itens[sel]?.scrollIntoView({ block: 'nearest' }); }
    if (e.key === 'Enter' && document.activeElement === i) { e.preventDefault(); itens[sel]?.click(); }
  });
  roda(); i.focus();
}
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); busca(); }
  if (!soConversa() && e.altKey && /^[1-5]$/.test(e.key)) { e.preventDefault(); app.ir(`#/${MENU[Number(e.key) - 1][0]}`); }
});

// ---------- Eventos ----------
let pedindo = null;
export async function resumo() {
  pedindo ??= (async () => { await new Promise((ok) => setTimeout(ok, 60)); pedindo = null; app.resumo = await ler('resumo'); lado(); atual?.ouvir?.({ tipo: 'resumo' }); })();
  return pedindo;
}
let avisou = 0;
/** App de computador ou aba em segundo plano, sem push: o próprio navegador avisa. */
async function avisoDaAba() {
  if (!('Notification' in window) || Notification.permission !== 'granted' || document.visibilityState === 'visible' || localStorage.getItem('night-push') === '1') return;
  const a = (await ler('avisos')).find((x) => !x.lidoEm && new Date(x.criadoEm) > avisou); avisou = Date.now();
  if (!a) return;
  const n = new Notification(a.titulo, { body: a.texto, tag: a.id, icon: '/tela/icone-192.png' });
  n.onclick = () => { focus(); app.ir(doAviso(a.onde)); n.close(); };
}
function ligarEventos() {
  const es = new EventSource('/api/casa/eventos');
  let caiu = false;
  es.onopen = () => { document.body.classList.remove('sem-conexao'); if (caiu) { caiu = false; resumo().then(desenhar, () => {}); } };
  es.onerror = () => { caiu = true; document.body.classList.add('sem-conexao'); if (es.readyState === 2) setTimeout(ligarEventos, 3000); };
  es.onmessage = (m) => {
    const e = JSON.parse(m.data);
    if (e.tipo === 'mensagem' || (e.tipo === 'mudou' && ['canais', 'avisos', 'aprovacoes', 'bots', 'tarefas'].includes(e.o))) resumo().catch(() => {});
    if (e.tipo === 'mudou' && e.o === 'avisos') avisoDaAba().catch(() => {});
    atual?.ouvir?.(e);
  };
}
addEventListener('hashchange', desenhar);
addEventListener('night:fio', (e) => abrirFio(e.detail));
app.menu = menu;
resumo().then(() => { if (!app.resumo.pessoa && app.resumo.idioma !== idioma()) return fazer('idioma', { idioma: idioma() }); }).catch((e) => recado(e.message, true)).finally(() => { avisou = Date.now(); desenhar(); ligarEventos(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
export { por };
