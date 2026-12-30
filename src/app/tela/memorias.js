import { $, h, trocar, ler, fazer, iconeBtn, area, texto, campo, janela, acao, nomeDe, semTraduzir, quando } from './nucleo.js';
import { idioma } from './idioma.js';

const data = iso => new Date(iso).toLocaleDateString(idioma() === 'en' ? 'en-US' : 'pt-BR');
const fonte = (id, nome, fio) => h('a', { href: '#/conversa/' + encodeURIComponent(id) + (fio ? '/' + encodeURIComponent(fio) : '') },
  nome ? nomeDe(nome) : 'Abrir a conversa');
const corpo = s => semTraduzir(() => h('p', s));

function editar(titulo, m, salvar, aviso) {
  const resumo = m.origem === 'resumo';
  const e = area(m.texto, { rows: resumo ? 10 : 3, maxLength: resumo ? 1600 : 500 });
  janela(titulo, fechar => [aviso && h('p.sub', aviso), e, h('div.acoes.fim', acao('b.forte', 'Salvar', async () => {
    await salvar(e.value, fechar); fechar();
  }))]);
}

function lembranca(m, refaz, inicio) {
  if (!m.texto) return h('li.sub', m.id.startsWith('resumo:') ? 'Resumo removido ou substituído' : 'Lembrança apagada');
  const resumo = m.origem === 'resumo';
  const origem = m.canalId ? fonte(m.canalId, m.canal, m.fio) : m.origem === 'joel' ? 'Você ensinou' : 'Sem conversa registrada';
  return h('li', h('div', h('small', resumo && 'Resumo', resumo && ' · ', origem, ' · ', data(m.criadoEm), !m.bot && !resumo && [' · ', 'vale para todos']),
    corpo(m.texto), inicio ? (resumo ? m.mudouEm : m.editadaEm) > inicio && h('small', 'Alterada depois da resposta')
      : h('small', m.usadaEm ? ['Último uso', ' · ', quando(m.usadaEm)] : 'Sem uso registrado')),
  iconeBtn('docs', 'Mudar', () => editar('Mudar memória', m, async texto => {
    await fazer('memoria-mudar', { id: m.id, texto }); await refaz();
  })),
  iconeBtn('x', 'Esquecer', async () => {
    const { desfazer } = await fazer('memoria-tirar', { id: m.id });
    const aviso = h('div.recado.voltar-memoria', { role: 'status' }, 'Esqueci.', acao('b.p', 'Desfazer', async () => {
      await fazer('memoria-desfazer', { id: desfazer }); aviso.remove(); await refaz();
    }));
    $('#recados').append(aviso);
    setTimeout(() => aviso.remove(), 15000);
    await refaz();
  }));
}

export function listaDeMemorias(ms, bot, refaz) {
  const t = texto('', { maxLength: 500, placeholder: bot ? 'Algo que ele deve saber sempre' : 'Algo que todos devem saber' });
  const busca = texto('', { type: 'search', placeholder: 'Buscar na memória', 'aria-label': 'Buscar na memória', oninput: pinta });
  const filtros = h('div.chips'), lista = h('div');
  let filtro = 'Todas';
  const porId = new Map(ms.map(m => [m.id, m]));
  const opcoes = { Todas: () => true, 'Sem uso': m => !m.usadaEm, 'Comparar': m => porId.has(m.comparar), Resumos: m => m.origem === 'resumo' };
  function pinta() {
    const q = busca.value.trim().toLowerCase();
    const itens = ms.filter(m => (m.texto + ' ' + (m.canal || '')).toLowerCase().includes(q));
    trocar(filtros, Object.entries(opcoes).map(([nome, vale]) => h('button.chip', { type: 'button', 'aria-pressed': String(filtro === nome),
      onclick: () => { filtro = nome; pinta(); } }, nome, ' · ', itens.filter(vale).length)));
    const l = itens.filter(opcoes[filtro]);
    const pares = new Set();
    const grupos = filtro === 'Comparar' ? l.flatMap(m => {
      const par = [m.id, m.comparar].sort().join('/');
      if (pares.has(par)) return [];
      pares.add(par);
      return [[m, porId.get(m.comparar)]];
    }) : [l];
    trocar(lista, filtro === 'Comparar' && h('p.sub', 'Frases parecidas com uma diferença. Confira se uma contradiz a outra.'),
      filtro === 'Resumos' && [h('h3', 'Resumos das conversas'), h('p.sub', 'Cada resumo só vale na conversa de origem.')],
      l.length ? grupos.map(g => h('ul.memorias', g.map(m => lembranca(m, refaz)))) : h('p.sub', 'Nenhuma lembrança encontrada.'));
  }
  pinta();
  return [h('form.em-linha', { onsubmit: async e => {
    e.preventDefault(); if (!t.value.trim()) return;
    try { await fazer('memoria-por', { texto: t.value, bot }); await refaz(); } catch (erro) { janela('Memória', erro.message); }
  } }, t, h('button.b', 'Guardar')), ms.length ? [busca, filtros, lista] : h('p.sub', 'Nada guardado ainda. Ele guarda sozinho o que serve para depois, e você pode ensinar aqui.')];
}

export function linhaDeRegra(r, refaz, bot, inicio) {
  if (!r.texto) return h('li.sub', 'Regra apagada');
  const versao = { id: r.id, original: r.texto, versao: r.editadaEm || r.em };
  return h('li', h('div', h('small', r.todos ? 'vale para todos' : 'Regra', ' · ', r.canal ? fonte(r.canal) : 'Sem conversa registrada', ' · ', data(r.em)),
    corpo(r.texto), inicio && (r.editadaEm || r.em) > inicio && h('small', 'Alterada depois da resposta'),
    !inicio && r.correcao && h('small', `Você disse: ${r.correcao}`),
    r.confere && h('small', h('span.selo.vivo-s', 'confere sozinho'), r.pegou ? (r.pegou === 1 ? ' segurou o erro 1 vez' : ` segurou o erro ${r.pegou} vezes`) : '')),
  iconeBtn('docs', 'Mudar regra', () => editar('Mudar regra', r, async (texto, fechar) => {
    try { await fazer('regra-corrigir', { ...versao, bot: r.todos ? 'todos' : bot, texto }); }
    catch (erro) { fechar(); throw erro; }
    finally { await refaz(); }
  }, r.confere && 'Ao salvar, a conferência automática da regra antiga sai.')),
  iconeBtn('x', 'Tirar regra', async () => { const aviso = await fazer('licao-desfazer', versao); await refaz(); return aviso; }));
}

function habilidade(s, bot, refaz) {
  const trocarNaFicha = async nova => { await fazer('habilidade-do-bot', { bot, nome: s.nome, nova }); await refaz(); };
  return h('li', h('div', h('strong', s.nome), h('small', s.aberta ? 'Aberta pelo bot' : 'Na lista enviada',
    ' · ', s.canal ? fonte(s.canal) : 'Sem conversa registrada', s.em && [' · ', data(s.em)], !s.ligada && [' · ', 'Fora da ficha'])),
  iconeBtn('docs', 'Mudar habilidade', async () => {
    const atual = await ler('habilidade', { nome: s.nome });
    if (!atual) throw new Error('Habilidade não encontrada.');
    const nome = texto(atual.minha ? s.nome : (s.nome + '-minha').slice(0, 31), { maxLength: 31, disabled: atual.minha });
    const e = area(atual.texto, { rows: 14 });
    janela(s.nome, fechar => [h('p.sub', atual.minha ? 'A mudança vale para todos os bots que usam esta habilidade.' : 'Salve uma cópia com outro nome para usar neste bot.'), campo('Nome', nome), campo('SKILL.md', e), acao('b.forte', 'Salvar', async () => {
      const nova = nome.value.trim();
      await fazer('habilidade-escrever', { nome: nova, texto: e.value, origem: atual.minha ? undefined : s.nome });
      if (s.ligada && nova !== s.nome) await trocarNaFicha(nova);
      fechar();
    })], { larga: true });
  }), s.ligada && iconeBtn('x', 'Tirar deste bot', () => trocarNaFicha()));
}

export function contextoDaResposta(id) {
  const el = h('div.fontes');
  const carregar = async () => {
    const x = await ler('contexto', { id });
    if (!x) return trocar(el);
    const { memorias, regras, habilidades } = x;
    trocar(el, (memorias.length || regras.length || habilidades.length) ? [
      h('strong', 'O que entrou na resposta'),
      h('ul.memorias', memorias.map(m => lembranca(m, carregar, x.inicio)), regras.map(r => linhaDeRegra(r, carregar, x.bot, x.inicio))),
      habilidades.length > 0 && h('details', h('summary', 'Habilidades', ' · ', habilidades.length),
        h('ul.memorias', habilidades.map(s => habilidade(s, x.bot, carregar))))] : null);
  };
  return { el, abrir: e => {
    if (e.target.open) carregar().catch(erro => trocar(el, h('p.erro', erro.message)));
  } };
}
