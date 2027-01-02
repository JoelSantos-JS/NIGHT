// A casca da tela: barra do lado, endereços (#/...), o que muda sozinho (eventos) e a busca rápida.
import { graficosEmTexto } from './grafico-dados.js';
import { $, h, por, ler, fazer, subir, icone, avatar, quando, recado, janela, texto, campo, varias, acao, confirmar, menu, trocar, nomeDe, duracao, pintarTime } from './nucleo.js';
import { conversa, abrirFio, passoCurto, recomporRascunhos } from './conversa.js';
import { inicio } from './inicio.js';
import { comeco } from './comeco.js';
import { idioma, usarIdioma } from './idioma.js';
import { sessaoDaVoz } from './voz.js';
import { receberRecorte } from './recorte.js';
import { RECORTE } from './en.js';

export const app = { resumo: { canais: [], bots: [], vivos: [], avisosNovos: 0, aprovacoes: 0 }, bot: (n) => app.resumo.bots.find((b) => b.nome === n) || { nome: n }, ir: (r) => { location.hash = r; }, ouvintes: new Set() };

/** Convidado só tem as conversas dos grupos dele; o servidor recusa o resto de qualquer jeito. */
const soConversa = () => Boolean(app.resumo.pessoa);
window.aoRecorte?.(receberRecorte(() => ({
  bots: soConversa() ? [] : app.resumo.bots.filter(b => !b.pausado).map(b => [b.nome, nomeDe(b.nome)]),
  tema: document.documentElement.dataset.tema, frases: idioma() === 'en' ? RECORTE : {},
  sessao: sessaoDaVoz(),
}), subir, fazer));
// Só as rotas conhecidas escolhem módulos. Se a pessoa já saiu, nem inicie a tela.
const sobDemanda = (carregar, abrir) => async (v, a) => {
  const modulo = await carregar();
  if (v.isConnected) return abrir(modulo, v, a);
};
const TELAS = {
  inicio, comeco, conversa: (v, a) => conversa(v, a[0], a[1]), conversas: telaDeConversas, mais: telaMais,
  resultados: sobDemanda(() => import('./resultados.js'), (m, v) => m.resultados(v, app)),
  escritorio: sobDemanda(() => import('./escritorio.js'), (m, v) => m.escritorio(v, app, passoCurto, resumo)),
  equipe: sobDemanda(() => import('./equipe.js'), (m, v) => m.equipe(v)),
  bot: sobDemanda(() => import('./equipe.js'), (m, v, a) => m.paginaDoBot(v, a[0], a[1])),
  'novo-bot': sobDemanda(() => import('./equipe.js'), (m, v) => m.novoBot(v)),
  tarefas: sobDemanda(() => import('./tarefas.js'), (m, v, a) => m.tarefas(v, a)),
  fabrica: sobDemanda(() => import('./fabrica.js'), (m, v, a) => m.fabrica(v, app, a)),
  turno: sobDemanda(() => import('./turno.js'), (m, v) => m.turno(v, app)),
  arquivos: sobDemanda(() => import('./arquivos.js'), (m, v) => m.arquivos(v)),
  arquivo: sobDemanda(() => import('./arquivos.js'), (m, v, a) => m.arquivo(v, a[0], a.slice(1).join('/'))),
  garimpo: sobDemanda(() => import('./garimpo.js'), (m, v) => m.garimpo(v)),
  docs: sobDemanda(() => import('./docs.js'), (m, v) => m.docs(v)),
  doc: sobDemanda(() => import('./docs.js'), (m, v, a) => m.doc(v, a[0])),
  ferramentas: sobDemanda(() => import('./ferramentas.js'), (m, v) => m.ferramentas(v)),
  navegador: sobDemanda(() => import('./ferramentas.js'), (m, v, a) => a[0] ? m.navegador(v, a[0]) : m.ferramentas(v)),
  habilidades: sobDemanda(() => import('./habilidades.js'), (m, v) => m.habilidades(v)),
  principios: sobDemanda(() => import('./principios.js'), (m, v) => m.principios(v, app.resumo)),
  gasto: sobDemanda(() => import('./ajustes.js'), (m, v) => m.gasto(v)),
  ajustes: sobDemanda(() => import('./ajustes.js'), (m, v, a) => m.ajustes(v, a)),
  avisos: sobDemanda(() => import('./ajustes.js'), (m, v) => m.avisos(v)),
};
const MENU = [['inicio', 'Início'], ['escritorio', 'Escritório', 'Veja o time na base lunar'], ['tarefas', 'Tarefas'], ['arquivos', 'Arquivos'], ['docs', 'Documentos', 'Textos seus que os bots leem e escrevem']];
const MAIS = [['fabrica', 'Fábrica', 'As ideias de vídeo e em que etapa cada uma está'], ['turno', 'Turno da noite', 'Deixe a lista agora e veja o resultado de manhã'], ['resultados', 'Resultados', 'O que o time entregou e onde travou'], ['garimpo', 'Garimpo', 'O que parece vender bem nos anúncios'], ['equipe', 'Equipe', 'Quem está no time, e criar um bot'], ['principios', 'Princípios e metas', 'Como decidir e medir resultados'], ['habilidades', 'Habilidades', 'O que os bots sabem fazer passo a passo'], ['ferramentas', 'Ferramentas', 'Contas e programas que eles podem usar'], ['gasto', 'Gasto', 'Quanto cada um usou do seu plano'], ['ajustes', 'Ajustes', 'Seu nome, contas, avisos e celular']];

/** O que o bot está fazendo agora: 'anda', 'pede' ou nada. */
export const faseDe = (n) => (app.resumo.pedindo?.includes(n) ? 'pede' : app.resumo.vivos.some((v) => v.bot === n && !v.frente) ? 'anda' : '');
/** O rosto de uma conversa: a lua do bot, ou as luas de quem está no grupo. */
export const rosto = (c) => (c.tipo === 'grupo' ? h('span.avs', { 'aria-hidden': 'true' }, c.bots.slice(0, 3).map((n) => avatar(app.bot(n)))) : avatar({ ...app.bot(c.nome), nome: c.nome }, '', faseDe(c.nome)));
export const nomeDaConversa = (c) => (c.tipo === 'grupo' ? c.nome : nomeDe(c.nome));
/** A última fala numa linha só, sem as marcas do texto. */
const previa = (c) => { const u = c.ultima; if (!u) return app.bot(c.nome).titulo || c.topico || (c.tipo === 'grupo' ? c.bots.map(nomeDe).join(', ') : c.id === 'night' ? 'O que está rodando, avisos e pesquisa rápida' : 'Nenhuma mensagem ainda'); const t = graficosEmTexto(u.texto).replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim(); return `${u.autor === 'voce' ? 'Você: ' : c.tipo === 'grupo' ? `${nomeDe(u.autor)}: ` : ''}${t || (u.estado === 'fila' ? 'na fila' : u.estado === 'parada' ? 'parada' : 'escrevendo')}`; };
const linhaDoBot = (c) => { const v = c.tipo === 'direto' && app.resumo.vivos.find((x) => x.bot === c.nome && !x.frente); const f = c.tipo === 'direto' ? faseDe(c.nome) : ''; const tempo = v ? duracao(v.desde).replace(/ \d+ s$/, '') : ''; return f === 'pede' ? 'Precisa do seu sim' : v ? `Trabalhando há ${tempo}` : previa(c); };

export function doAviso(onde) {
  if (!onde || onde === 'inicio') return '#/inicio';
  if (onde === 'rotinas' || onde === 'whatsapp') return '#/ajustes/' + onde;
  if (onde === 'garimpo' || onde === 'equipe' || onde === 'turno' || onde === 'fabrica') return '#/' + onde;
  return onde.startsWith('arquivo:') ? `#/arquivo/${onde.slice(8)}` : `#/conversa/${encodeURIComponent(onde)}`;
}

let atual = null;
export async function desenhar(reconectou) {
  if (reconectou === true && atual?.reconectar) {
    try { await atual.reconectar(); return; } catch { /* a conversa pode ter deixado de existir */ }
  }
  const [nome, ...args] = (location.hash.replace(/^#\/?/, '') || 'inicio').split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  if (nome === 'rotinas') { location.replace('#/ajustes/rotinas'); return; }
  if (nome === 'ir') { location.replace(doAviso(args.join('/'))); return; }
  const fn = soConversa() ? (nome === 'conversa' ? TELAS.conversa : telaDeConversas) : TELAS[nome] || inicio;
  atual?.sair?.();
  $('#fio').hidden = true; $('#fio').replaceChildren(); $('#app').classList.remove('com-fio');
  document.querySelectorAll('.menu, .recado').forEach((e) => e.remove());
  const v = $('#vista');
  // Uma resposta pode terminar entre a leitura da primeira página e a montagem do painel.
  const pendentes = [];
  const minha = { ouvir: nome === 'conversa' ? e => {
    if (e.canal === (args[0] || 'night')) pendentes.push(e);
  } : null, sair: null };
  atual = minha;
  app.tela = nome; app.args = args;
  // Cada tela desenha num pedaço próprio: a que demorou e já não é a da vez não escreve por cima.
  const palco = h('div.palco', { class: `t-${nome}` });
  trocar(v, palco);
  lado();
  // Computador ocupado: melhor dizer que está abrindo do que deixar a tela preta.
  const demora = setTimeout(() => { if (atual === minha && !palco.childElementCount) palco.append(h('p.sub.abrindo', { role: 'status' }, 'Abrindo…')); }, 350);
  try {
    // Tela que desenha na hora não devolve promessa: o await cobre as duas.
    let r; try { r = await fn(palco, args); } finally { clearTimeout(demora); }
    if (atual === minha && r) {
      Object.assign(minha, r);
      if (nome === 'comeco' && r.ouvir) minha.ouvir = recomporRascunhos(r.ouvir).ouvir;
      pendentes.forEach(e => minha.ouvir(e));
    } else r?.sair?.();
  } catch (e) { minha.ouvir = null; if (atual === minha) trocar(palco, h('div.vazio', h('p.vazio-t', 'Não abriu.'), h('p.sub', e.message), h('div.acoes', acao('b', 'Tentar de novo', desenhar), h('a.b', { href: '#/inicio' }, 'Ir para o Início')))); }
}

function itemDeConversa(c, classe = '') {
  const ativo = app.tela === 'conversa' && app.args[0] === c.id; const fase = c.tipo === 'direto' ? faseDe(c.nome) : c.ultima?.estado === 'trabalhando' ? 'anda' : '';
  return h('a.conv', { href: `#/conversa/${encodeURIComponent(c.id)}`, class: `${classe} ${fase} ${ativo ? 'ativa' : ''} ${c.novas ? 'novas' : ''}`, 'aria-current': ativo ? 'page' : null }, rosto(c),
    h('span.conv-t', h('span.conv-n', nomeDaConversa(c)), h('span.conv-s', linhaDoBot(c))), h('span.conv-d', c.ultima ? h('time', quando(c.ultima.em)) : null, c.novas ? h('span.cont', String(c.novas)) : null));
}

export function lado() {
  const r = app.resumo;
  const abrindo = r.primeiroUso && (!app.tela || app.tela === 'inicio' || app.tela === 'comeco');
  $('#app').classList.toggle('primeiro-uso', !!abrindo);
  if (abrindo) { trocar($('#lado')); trocar($('#barra')); return; }
  const porData = (l) => l.sort((a, b) => (b.ultima?.em || '').localeCompare(a.ultima?.em || '') || a.nome.localeCompare(b.nome));
  const chefia = r.canais.find((c) => c.tipo === 'direto' && app.bot(c.nome).comanda);
  const grupos = porData(r.canais.filter((c) => c.tipo === 'grupo')); const diretos = porData(r.canais.filter((c) => c.tipo === 'direto' && c.id !== 'night' && c !== chefia));
  const night = r.canais.find((c) => c.id === 'night'); const sobram = grupos.length - 3;
  const emMais = [...MAIS.map(([id]) => id), 'mais', 'docs', 'doc', 'bot', 'novo-bot', 'navegador'];
  const nav = ([id, nome]) => h('a.nav', { href: `#/${id}`, class: app.tela === id || (id === 'mais' && emMais.includes(app.tela)) || (id === 'arquivos' && app.tela === 'arquivo') ? 'ativa' : '' }, icone(id === 'mais' ? 'pontos' : id), h('span', nome), id === 'inicio' && r.aprovacoes ? h('span.cont', String(r.aprovacoes)) : null);
  const l = $('#lado'); const rolagem = $('.lado-rola', l)?.scrollTop || 0;
  trocar(l,
    h('div.lado-topo', h('a.marca', { href: '#/inicio', 'aria-label': 'DarkLune, início' }, h('img', { src: '/icone.svg', alt: '', width: 28, height: 28 }), h('strong', 'DarkLune')),
      soConversa() ? null : [h('button.ib', { type: 'button', title: `Procurar (${navigator.platform.includes('Mac') ? '⌘' : 'Ctrl '}K)`, 'aria-label': 'Procurar', onclick: busca }, icone('busca')),
        h('a.ib', { href: '#/avisos', title: 'Avisos', 'aria-label': `Avisos${r.avisosNovos ? `, ${r.avisosNovos} novos` : ''}` }, icone('sino'), r.avisosNovos ? h('span.ponto') : null)]),
    h('div.lado-rola', chefia ? itemDeConversa(chefia, 'chefia') : null,
      grupos.length || soConversa() ? h('div.lado-t', h('span', 'Grupos')) : null, grupos.slice(0, soConversa() ? 99 : 3).map((c) => itemDeConversa(c)), !soConversa() && sobram > 0 ? h('a.ver-mais', { href: '#/conversas' }, `Ver mais ${sobram}`) : null,
      soConversa() ? null : [h('div.lado-t', h('span', 'Time'), h('button.ib', { type: 'button', title: 'Criar', 'aria-label': 'Criar bot ou grupo', onclick: (e) => menu(e.currentTarget, [{ texto: 'Criar um bot', fn: () => app.ir('#/novo-bot') }, { texto: 'Criar um grupo', fn: () => novoGrupo() }]) }, icone('mais'))),
        diretos.length ? diretos.map((c) => itemDeConversa(c)) : h('p.falta-lua', 'Ninguém ainda. Conte ao Dr. Lune o que você precisa e ele monta o time.'), night ? itemDeConversa(night) : null]),
    h('div.lado-pe', soConversa() ? h('form', { method: 'post', action: '/sair' }, h('p.sub', `${app.resumo.pessoa}, você entrou por convite.`), h('button.b.lk', 'Sair')) : [...MENU.slice(0, -1), ['mais', 'Mais']].map(nav)));
  $('.lado-rola', l).scrollTop = rolagem;
  const cel = soConversa() ? [['conversas', 'Conversas']] : [['inicio', 'Início'], ['conversas', 'Conversas'], ['tarefas', 'Tarefas'], ['avisos', 'Avisos'], ['mais', 'Mais']];
  const novas = r.canais.reduce((a, c) => a + c.novas, 0);
  trocar($('#barra'), ...cel.map(([id, n]) => h('a', { href: `#/${id}`, class: app.tela === id || (id === 'conversas' && app.tela === 'conversa') ? 'ativa' : '' }, icone({ conversas: 'fio', avisos: 'sino', mais: 'pontos' }[id] || id), h('span', n), (id === 'avisos' && r.avisosNovos) || (id === 'conversas' && novas) || (id === 'inicio' && r.aprovacoes) ? h('i.ponto') : null)));
  document.title = `${r.avisosNovos + r.aprovacoes ? `(${r.avisosNovos + r.aprovacoes}) ` : ''}DarkLune`;
}

function telaDeConversas(v) {
  const pinta = () => {
    const cs = [...app.resumo.canais].sort((a, b) => (b.ultima?.em || '').localeCompare(a.ultima?.em || ''));
    trocar(v, h('header.topo', h('div.topo-t', h('h1', 'Conversas')), soConversa() ? null : h('div.acoes', acao('b', 'Criar grupo', novoGrupo), h('a.b.forte', { href: '#/novo-bot' }, 'Criar bot'))),
      cs.length ? h('div.lista', cs.map((c) => itemDeConversa(c, 'lin-conv'))) : h('div.vazio', h('p.vazio-t', 'Nenhuma conversa ainda.')));
  };
  pinta();
  return { ouvir: (e) => { if (e.tipo === 'resumo') pinta(); } };
}
function telaMais(v) { trocar(v, h('header.topo', h('div.topo-t', h('h1', 'Mais'))), h('div.lista', [...(matchMedia('(max-width: 760px)').matches ? [MENU[1], ['arquivos', 'Arquivos', 'Tudo que eles já entregaram']] : []), MENU.at(-1), ...MAIS].map(([id, n, s]) => h('a.lin', { href: `#/${id}` }, icone(id === 'resultados' ? 'gasto' : id), h('span.lin-t', h('strong', n), h('span.sub', s)))))); }

export function novoGrupo() {
  const nome = texto('', { maxLength: 60, placeholder: 'Lançamento de janeiro' }); const topico = texto('', { maxLength: 300, placeholder: 'Do que este grupo trata (os bots leem)' });
  const q = varias([], app.resumo.bots.map((b) => [b.nome, nomeDe(b.nome), b.titulo]));
  janela('Novo grupo', (fechar) => [campo('Nome', nome), campo('Assunto', topico), h('div.campo', h('span', 'Quem participa'), q.e, h('small', 'Sem @, o DarkLune escolhe quem responde. Com @nome, responde quem você chamou.')),
    h('div.acoes.fim', acao('b.forte', 'Criar grupo', async () => { const c = await fazer('grupo-novo', { nome: nome.value, topico: topico.value, bots: q.valores() }); fechar(); await resumo(); app.ir(`#/conversa/${encodeURIComponent(c.id)}`); }))]);
  nome.focus();
}
export function mudarGrupo(c) {
  const nome = texto(c.nome, { maxLength: 60 }); const topico = texto(c.topico, { maxLength: 300 }); const q = varias(c.bots, app.resumo.bots.map((b) => [b.nome, nomeDe(b.nome), b.titulo]));
  janela('Grupo', (fechar) => [campo('Nome', nome), campo('Assunto', topico), h('div.campo', h('span', 'Quem participa'), q.e), h('div.acoes.fim',
    acao('b.perigo', 'Apagar grupo', async () => { if (!(await confirmar('Apagar este grupo?', 'Uma cópia do grupo e das mensagens será guardada. Os arquivos dos bots ficam guardados.', 'Apagar grupo'))) return; recado((await fazer('grupo-apagar', { ids: [c.id] })).texto); fechar(); await resumo(); app.ir('#/inicio'); }),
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
    ['Ir para', [...MENU, ...MAIS, ['ajustes/rotinas', 'Rotinas'], ['novo-bot', 'Criar um bot']].filter(([, n]) => n.toLowerCase().includes(q)).map(([id, n]) => ({ nome: n, para: `#/${id}` }))],
    ['Conversas', app.resumo.canais.filter((c) => nomeDaConversa(c).toLowerCase().includes(q) || c.nome.toLowerCase().includes(q)).slice(0, 8).map((c) => ({ nome: nomeDaConversa(c), sub: app.bot(c.nome).titulo || c.topico, para: `#/conversa/${encodeURIComponent(c.id)}` }))]]; };
  const roda = async () => {
    const t = i.value.trim(); const n = ++vez; pinta(filtra(t));
    if (t.length < 2) return;
    await new Promise((ok) => setTimeout(ok, 180)); if (n !== vez) return;
    const r = await ler('procurar', { q: t }).catch(() => null); if (n !== vez || !r) return;
    pinta([...filtra(t), ['Mensagens', r.mensagens.map((m) => ({ nome: graficosEmTexto(m.texto).slice(0, 110), sub: `${m.canalNome}, ${quando(m.criadoEm)}`, para: `#/conversa/${encodeURIComponent(m.canal)}${m.fio ? `/${m.fio}` : ''}` }))],
      ['Documentos', r.docs.map((d) => ({ nome: d.titulo, para: `#/doc/${d.id}` }))], ['Arquivos', r.arquivos.map((a) => ({ nome: a.caminho, sub: nomeDe(a.bot), para: `#/arquivo/${a.bot}/${a.caminho}` }))],
      ['Tarefas', r.tarefas.map((x) => ({ nome: x.titulo.slice(0, 110), sub: nomeDe(x.dono), para: '#/tarefas' }))], ['Memória', r.memorias.map((m) => ({ nome: m.texto.slice(0, 110), sub: nomeDe(m.bot) || 'todos', para: m.bot ? `#/bot/${m.bot}/memoria` : '#/equipe' }))]]);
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
  if (!soConversa() && e.altKey && /^[1-5]$/.test(e.key) && MENU[Number(e.key) - 1]) { e.preventDefault(); app.ir(`#/${MENU[Number(e.key) - 1][0]}`); }
});

// ---------- Eventos ----------
let ultimoAviso = '';
function faixaDaTela(estado, som) {
  const aviso = som?.aviso || estado?.aviso || '';
  if (aviso && aviso !== ultimoAviso) recado(aviso, true);
  ultimoAviso = aviso;
  const faixa = $('.tela-ao-vivo');
  if (!estado?.ativa && !som?.ativa) { faixa?.remove(); return; }
  const mensagem = !estado?.ativa ? 'Dr. Lune está ouvindo o som do computador'
    : som?.ativa ? 'Dr. Lune está vendo a sua tela e ouvindo o som do computador' : 'Dr. Lune está vendo a sua tela';
  if (faixa) { faixa.firstChild.replaceWith(h('span', mensagem)); return; }
  const parar = h('button.b.p.perigo', { type: 'button', onclick: async () => {
    parar.disabled = true;
    try { await fazer('tela-parar', {}); faixaDaTela(null); }
    catch (e) { parar.disabled = false; recado(e.message, true); }
  } }, 'Parar');
  document.body.prepend(h('div.tela-ao-vivo', { role: 'status' }, h('span', mensagem), parar));
}

let pedindo = null, lendo = null;
export function resumo() {
  // Uma leitura em andamento e, se algo mudou, uma única próxima leitura compartilhada.
  pedindo ??= (async () => {
    if (lendo) await lendo.catch(() => {});
    await new Promise(ok => setTimeout(ok, 60));
    pedindo = null;
    try {
      lendo = ler('resumo');
      const dados = await lendo;
      const anterior = app.resumo.idioma;
      app.resumo = dados;
      // Uma mudança pelo painel já vale na próxima pintura, sem interromper a ligação.
      if (anterior && anterior !== dados.idioma && !dados.pessoa) usarIdioma(dados.idioma);
      pintarTime(dados.bots); faixaDaTela(dados.telaAoVivo, dados.somAoVivo); lado(); atual?.ouvir?.({ tipo: 'resumo' });
    } finally { lendo = null; }
  })();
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
function ligarEventos(caiu = false) {
  const es = new EventSource('/api/casa/eventos');
  es.onopen = () => { document.body.classList.remove('sem-conexao'); if (caiu) { caiu = false; resumo().then(() => desenhar(true), () => desenhar(true)); } };
  es.onerror = () => { caiu = true; document.body.classList.add('sem-conexao'); if (es.readyState === 2) setTimeout(() => ligarEventos(true), 3000); };
  es.onmessage = (m) => {
    const e = JSON.parse(m.data);
    if (e.posicao > 0 && app.tela !== 'conversa' && app.tela !== 'comeco') return;
    if (e.tipo === 'ligar') return void import('./voz.js').then((x) => x.tocar(e));
    if (e.tipo === 'mensagem' || (e.tipo === 'mudou' && ['canais', 'avisos', 'aprovacoes', 'bots', 'tarefas', 'sugestoes', 'conectores'].includes(e.o))) resumo().catch(() => {});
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
