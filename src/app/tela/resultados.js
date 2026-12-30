import { h, ler, trocar, nomeDe, avatar, semTraduzir, icone } from './nucleo.js';
import { idioma, traduzir } from './idioma.js';

const PERIODOS = [[1, 'Hoje'], [7, '7 dias'], [30, '30 dias']];
const ESTADOS = { pronto: 'Pronto', continua: 'Continua', parou: 'Não terminou', semProva: 'Entregue sem a prova' };
const MOTIVOS = {
  interrupcao: 'Parou ou chegou ao tempo máximo',
  limite: 'A conta da IA atingiu o limite',
  tentativas: 'O bot atingiu o limite de tentativas',
  repeticao: 'O bot repetiu o mesmo erro',
  programa: 'O programa não abriu',
  bloqueado: 'O bot disse que não dava para seguir',
  conferencia: 'A conferência não aceitou a entrega',
  fechou: 'A IA fechou no meio do trabalho',
  pergunta: 'O bot pediu uma resposta',
  outro: 'Outros motivos',
};
const ORIGENS = { ':dono': 'Você', ':rotina': 'Rotina', ':apagadas': 'Conversas apagadas', ':convidados': 'Convidados', ':darklune': 'DarkLune' };
const nome = id => Object.hasOwn(ORIGENS, id) ? traduzir(ORIGENS[id]) : nomeDe(id);
const literal = s => semTraduzir(() => h('span', s));
const numero = n => n.toLocaleString(idioma() === 'en' ? 'en-US' : 'pt-BR');
const valor = n => h('span.rs-num', numero(n));
const semMedida = 'Ainda não dá para medir';
function tempo(s) {
  if (s == null) return semMedida;
  const min = Math.round(s / 60);
  if (s < 60) return s < 1 ? '< 1 s' : Math.round(s) + ' s';
  return min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + min % 60 + ' min';
}

function caso(c, ativos) {
  const titulo = ['Obra no DarkLune', 'Revisão de uma obra'].includes(c.titulo) ? traduzir(c.titulo) : c.titulo || traduzir('Ver trabalho');
  const rota = c.canal ? ['conversa', c.canal, c.fio] : c.tarefa && !c.tarefa.startsWith('conversa-') ? ['tarefas', c.tarefa] : null;
  if (!ativos.has(c.bot) || !rota) return literal(titulo);
  return semTraduzir(() => h('a', { href: '#/' + rota.map(encodeURIComponent).join('/') }, titulo));
}

function secao(indice, titulo, desenho, colunas, linhas) {
  const tabela = h('table.rs-tabela', { hidden: true, 'aria-label': titulo },
    h('thead', h('tr', colunas.map(c => h('th', { scope: 'col' }, c)))),
    h('tbody', linhas.map(l => h('tr', l.map((v, i) => h(i ? 'td' : 'th', i ? {} : { scope: 'row' }, v))))));
  const ver = h('button.rs-link', { onclick() {
    tabela.hidden = !tabela.hidden;
    desenho.hidden = !tabela.hidden;
    trocar(ver, tabela.hidden ? 'Ver em tabela' : 'Ver gráfico');
  } }, 'Ver em tabela');
  return h('section.rs-secao', h('header', h('span.rs-indice', { 'aria-hidden': 'true' }, indice),
    h('h2', titulo), linhas.length ? ver : null), desenho, tabela);
}

function abertura(r) {
  const dado = (n, texto) => h('div', h('dt', texto), h('dd', { class: n === semMedida ? 'sub' : 'rs-num' }, n));
  return h('div.rs-abertura',
    h('div.rs-placar', h('strong.rs-num', numero(r.confirmadas)), h('p', r.confirmadas === 1 ? 'entrega confirmada' : 'entregas confirmadas')),
    h('dl.rs-dados', dado(numero(r.equipe.length), 'Bots que trabalharam'), dado(tempo(r.mediana), 'Tempo mediano por entrega'),
      dado(r.entregas ? numero(r.semAjuda) : semMedida, 'Entregas sem pedir sua ajuda')),
    h('div.rs-nota', h('p.rs-respostas', valor(r.respostas), ' ', r.respostas === 1 ? 'resposta na conversa' : 'respostas na conversa'),
      h('p', 'Cada tarefa conta uma vez, no último resultado. O tempo soma as voltas de cada entrega.'),
      r.semProva ? h('p', 'Entregue sem a prova', ' · ', valor(r.semProva), ' · ', 'Total de entregas', ' · ', valor(r.entregas)) : null,
      h('details', h('summary', 'Como contamos'),
        h('p', 'Na conversa, só conta como trabalho se o bot gravou um arquivo ou usou ferramentas pelo menos duas vezes, sem contar o controle da ligação.'))));
}

function svg(tag, dados) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(dados)) el.setAttribute(k, v);
  return el;
}

function caminhos({ fluxo, recentes }, ativos) {
  const coluna = campo => {
    const totais = new Map();
    for (const f of fluxo) totais.set(f[campo], (totais.get(f[campo]) || 0) + f.total);
    return [...totais].sort((a, b) => b[1] - a[1]);
  };
  const de = coluna('de'), para = coluna('bot');
  const altura = Math.max(150, Math.max(de.length, para.length) * 54);
  const y = (lista, id) => (lista.findIndex(([k]) => k === id) + .5) * altura / lista.length;
  const rede = svg('svg', { viewBox: '0 0 100 ' + altura, preserveAspectRatio: 'none', 'aria-hidden': true });
  const painel = h('div.rs-casos', { 'aria-live': 'polite' });
  const botoes = [];
  const legenda = f => nome(f.de) + ' → ' + nome(f.bot) + ' · ' + numero(f.total);
  const linhas = fluxo.map(f => {
    const a = y(de, f.de), b = y(para, f.bot);
    // A raiz mantém visível um único pedido mesmo ao lado de centenas.
    const linha = svg('path', { d: `M0 ${a} C46 ${a} 54 ${b} 100 ${b}`,
      'stroke-width': 1 + 6 * Math.sqrt(f.total / fluxo[0].total), 'vector-effect': 'non-scaling-stroke' });
    const dica = svg('title', {});
    dica.textContent = legenda(f);
    linha.append(dica);
    rede.append(linha);
    return linha;
  });
  let atual;
  function acender(id) {
    if (atual === id) return;
    atual = id;
    const ligacoes = [];
    fluxo.forEach((f, i) => {
      const ligada = !id || id === f.de || id === f.bot;
      linhas[i].classList.toggle('rs-apagada', !ligada);
      if (ligada) ligacoes.push(legenda(f));
    });
    for (const b of botoes) b.setAttribute('aria-pressed', String(id === b.dataset.id));
    trocar(painel, h('div.rs-casos-topo', h('h3', id ? literal(nome(id)) : 'Trabalhos recentes'),
      id ? h('button.rs-link', { onclick: () => acender(null) }, 'Ver todos') : null),
      id ? h('p.sub', literal(ligacoes.join('  ·  '))) : null,
      recentes[id || ''].map(c =>
        h('div.rs-caso', h('small', literal(nome(c.de) + ' → ' + nome(c.bot)), ' · ', ESTADOS[c.estado]),
          caso(c, ativos), c.vezes > 1 ? [' · ', valor(c.vezes)] : null)));
  }
  function nos(lista, lado) {
    return h('div.rs-nos', { class: lado }, lista.map(([id, n]) => {
      const selecionar = () => acender(id);
      const b = h('button.rs-no', { dados: { id }, onpointerenter: selecionar, onfocus: selecionar, onclick: selecionar,
        title: nome(id) + ' · ' + numero(n), 'aria-label': traduzir(lado === 'rs-de' ? 'Quem pediu' : 'Quem recebeu') + ' · ' + nome(id) + ' · ' + numero(n) },
      literal(nome(id)), valor(n));
      botoes.push(b);
      return b;
    }));
  }
  const mapa = h('div.rs-mapa', { style: { '--altura': altura + 'px' } },
    h('small', 'Quem pediu'), h('small', 'Quem recebeu'), nos(de, 'rs-de'), rede, nos(para, 'rs-para'));
  acender(null);
  return secao('01', 'Quem mandou o quê para quem',
    h('div', h('p.sub.rs-guia', 'Quanto mais grossa a linha, mais pedidos. Escolha um nome para ver os trabalhos.'),
      h('div.rs-fluxo', mapa, painel)), ['Quem pediu', 'Quem recebeu', 'Pedidos', 'Último trabalho'],
    fluxo.map(f => [literal(nome(f.de)), literal(nome(f.bot)), valor(f.total), caso(f.ultimo, ativos)]));
}

function porDia(serie, horas) {
  const campos = ['pronto', 'continua', 'parou'];
  const total = x => x.pronto + x.continua + x.parou;
  const max = Math.max(...serie.map(total));
  const pico = serie.findIndex(x => total(x) === max);
  const fim = serie.length - 1;
  const rotulo = x => horas ? x.hora + 'h' : x.dia.slice(5).split('-').reverse().join('/');
  const marca = i => [i === pico && 'Pico', i === fim && (horas ? 'Agora' : 'Hoje')].filter(Boolean).map(traduzir).join(' · ');
  const chave = (k, n) => h('span.rs-chave', h('i', { class: 'rs-' + k }), valor(n), ESTADOS[k]);
  const detalhe = h('div.rs-leitura', { 'aria-live': 'polite' });
  function destacar(i) {
    const x = serie[i];
    trocar(detalhe, h('strong', rotulo(x), ' ', marca(i)), campos.map(k => chave(k, x[k])));
  }
  destacar(pico);
  const passo = serie.length === 7 ? 1 : Math.ceil(serie.length / 6);
  const barras = serie.map((x, i) => {
    const mostrar = i === fim || (i % passo === 0 && fim - i >= passo);
    const dica = [rotulo(x), marca(i), ...campos.map(k => numero(x[k]) + ' ' + traduzir(ESTADOS[k]))].filter(Boolean).join(' · ');
    const olha = () => destacar(i);
    return h('button.rs-coluna', { class: i === fim ? 'rs-hoje' : '', 'aria-label': dica,
      onpointerenter: olha, onfocus: olha, onclick: olha },
    h('span.rs-pilha', { 'aria-hidden': 'true' },
      campos.filter(k => x[k]).map(k => h('i', { class: 'rs-' + k, style: { height: 100 * x[k] / max + '%' } })),
      i === pico ? h('strong', { class: i === 0 ? 'rs-inicio' : i === fim ? 'rs-fim' : '' }, numero(max)) : null),
    h('span.rs-data', { 'aria-hidden': 'true' }, mostrar ? rotulo(x) : ''));
  });
  const escala = max > 1 ? [0, Math.floor(max / 2), max] : [0, max];
  return secao('02', horas ? 'Trabalhos por hora' : 'Trabalhos por dia',
    h('div', h('div.rs-resumo-dia', h('p', 'Pico', ' · ', rotulo(serie[pico]), ' · ', valor(max)), h('p', horas ? 'Agora' : 'Hoje', ' · ', rotulo(serie[fim]))),
      h('div.rs-plot', { style: { '--escala': numero(max).length + 'ch' } },
        escala.map(n => h('span.rs-grade', { 'aria-hidden': 'true', style: { bottom: 100 * n / max + '%' } }, valor(n))), barras),
      detalhe),
    [horas ? 'Hora' : 'Dia', ...campos.map(k => ESTADOS[k]), 'Total'],
    serie.map((x, i) => [h('span', rotulo(x), marca(i) ? [' · ', marca(i)] : null), ...campos.map(k => valor(x[k])), valor(total(x))]));
}

function travas(causas, ativos) {
  const parados = causas.reduce((n, x) => n + x.total, 0);
  const lista = causas.map(({ causa, total, caso: c }) => {
    const dica = MOTIVOS[causa];
    return h('div.rs-motivo', { tabIndex: 0 },
      h('div', h('span', dica), h('div.rs-trilho', h('i', { style: { width: 100 * total / causas[0].total + '%' } }))),
      valor(total), h('div.rs-ultimo', h('small', 'Caso mais recente', ' · ', literal(nome(c.bot))), caso(c, ativos)),
      h('span.rs-dica', { 'aria-hidden': 'true' }, valor(total), ' / ', valor(parados), ' · ', dica));
  });
  return secao('03', 'O que travou', h('div', lista.length ? lista : h('p.sub', 'Nenhum trabalho parado neste período.')),
    ['Motivo', 'Total', 'Caso mais recente'], causas.map(x => [MOTIVOS[x.causa], valor(x.total), caso(x.caso, ativos)]));
}

function time(equipe, ativos) {
  const cab = ['Bot', 'Entregas', 'Tempo mediano', 'Último trabalho'];
  const linhas = equipe.map(x => {
    const b = ativos.get(x.bot);
    const ultimo = x.ultimo;
    const bot = b ? h('a', { href: '#/bot/' + encodeURIComponent(x.bot) }, literal(nome(x.bot))) : literal(nome(x.bot));
    return h('tr', h('th', { scope: 'row' }, h('div.rs-bot', avatar(b || { nome: x.bot }), bot)),
      h('td.rs-num', valor(x.entregas)), h('td', { class: x.mediana == null ? 'sub' : 'rs-num' }, tempo(x.mediana)),
      h('td', h('small', ESTADOS[ultimo.estado]), caso(ultimo, ativos)));
  });
  return h('section.rs-secao', h('header', h('span.rs-indice', { 'aria-hidden': 'true' }, '04'), h('h2', 'O time')),
    h('table.rs-equipe', h('thead', h('tr', cab.map(c => h('th', { scope: 'col' }, c)))), h('tbody', linhas)));
}

export function resultados(v, app) {
  const conteudo = h('div.rs-conteudo');
  const aviso = h('div.rs-aviso', { role: 'status' });
  let periodo = 7, versao = 0, timer, anterior = '';
  const filtros = PERIODOS.map(([dias, texto]) => h('button', { onclick: () => carregar(dias) }, texto));
  const cheia = h('button.rs-cheia', { onclick: async () => {
    if (document.fullscreenElement === v) return document.exitFullscreen();
    if (v.classList.contains('rs-ampla')) return apresentar(false);
    try { await v.requestFullscreen(); } catch { apresentar(true); }
  } });
  function apresentar(sim) {
    v.classList.toggle('rs-ampla', sim);
    const frase = sim ? 'Sair da tela cheia' : 'Ver em tela cheia';
    cheia.setAttribute('aria-label', traduzir(frase));
    cheia.title = traduzir(frase);
    trocar(cheia, icone('tela'), h('span', frase));
  }
  const acompanhar = () => apresentar(document.fullscreenElement === v);
  const escapar = e => { if (e.key === 'Escape' && !document.fullscreenElement) apresentar(false); };
  apresentar(false);
  v.addEventListener('fullscreenchange', acompanhar);
  document.addEventListener('keydown', escapar);
  trocar(v, h('div.rs-barra', h('div.rs-filtro', { role: 'group', 'aria-label': 'Período' }, filtros), cheia),
    h('h1', 'Resultados'), aviso, conteudo);

  function marcar(dias) {
    filtros.forEach((b, i) => b.setAttribute('aria-pressed', String(PERIODOS[i][0] === dias)));
  }
  async function carregar(dias, fundo = false) {
    const vez = ++versao;
    clearTimeout(timer);
    if (!fundo) {
      marcar(dias);
      trocar(aviso, anterior ? null : 'Abrindo…');
      conteudo.setAttribute('aria-busy', 'true');
    }
    try {
      const r = await ler('resultados', { dias });
      if (vez !== versao || !v.isConnected) return;
      const ativos = new Map(app.resumo.bots.map(b => [b.nome, b]));
      const assinatura = JSON.stringify([r, idioma(), app.resumo.bots.map(b => [b.nome, b.nomeExibicao, b.cor, b.icone])]);
      trocar(aviso);
      if (anterior === assinatura) return;
      if (fundo && (conteudo.contains(document.activeElement) || conteudo.querySelector('details[open], table.rs-tabela:not([hidden])'))) {
        trocar(aviso, h('button.rs-link', { onclick: () => carregar(periodo) }, 'Atualizar resultados'));
        return;
      }
      const vazio = () => {
        const bot = app.resumo.bots.find(b => b.comanda) || app.resumo.bots[0];
        const canal = app.resumo.canais.find(c => c.tipo === 'direto' && c.nome === bot?.nome);
        return h('div.rs-vazio', h('h2', 'Nenhum trabalho neste período.'), h('p.sub', semMedida),
          h('a.b', { href: canal ? '#/conversa/' + encodeURIComponent(canal.id) : '#/conversas' }, 'Pedir o primeiro trabalho', ' ↗'));
      };
      trocar(conteudo, r.total || r.respostas ? abertura(r) : null, r.total ? [caminhos(r, ativos), porDia(r.serie, dias === 1),
        travas(r.causas, ativos), time(r.equipe, ativos)] : vazio());
      anterior = assinatura;
      periodo = dias;
    } catch {
      if (vez !== versao) return;
      marcar(periodo);
      trocar(aviso, 'Não consegui atualizar os resultados.', ' ', h('button.rs-link', { onclick: () => carregar(dias) }, 'Tentar de novo'));
    } finally {
      if (vez === versao) conteudo.removeAttribute('aria-busy');
    }
  }
  carregar(periodo);
  return {
    ouvir(e) {
      if (e.tipo !== 'mensagem' && !(e.tipo === 'mudou' && ['tarefas', 'bots'].includes(e.o))) return;
      clearTimeout(timer);
      timer = setTimeout(() => { if (!conteudo.hasAttribute('aria-busy')) carregar(periodo, true); }, 2000);
    },
    sair() {
      versao++;
      clearTimeout(timer);
      document.removeEventListener('keydown', escapar);
      v.removeEventListener('fullscreenchange', acompanhar);
    },
  };
}
