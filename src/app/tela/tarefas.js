const SECOES = [['working', 'Trabalhando agora'], ['blocked', 'Paradas'], ['review', 'Conferindo'], ['todo', 'A fazer'], ['done', 'Feitas']];
const ESTADOS = { working: 'Trabalhando', blocked: 'Parada', review: 'Conferindo', todo: 'A fazer', done: 'Feita' };
const EU = 'voce';

export function tituloCurto(titulo) {
  const texto = titulo.trim().replace(/^(?:(?:em segundo plano|sem pressa)\b[\s,:;.!–—-]*)+/i, '')
    .replace(/\s+(?:em segundo plano|sem pressa)\b,?/gi, '').trim() || titulo.trim();
  const frase = texto.split(/[\n;]|[.!?](?=\s|$)|\s+[–—]\s+/)[0].trim() || texto;
  if (frase.length <= 78) return frase;
  const inicio = Array.from(frase).slice(0, 77).join('');
  const corte = inicio.lastIndexOf(' ');
  return (corte > 48 ? inicio.slice(0, corte) : inicio).replace(/[\s,:(«"']+$/, '') + '…';
}

export function motivoSimples(motivo = '') {
  if (/^pergunta:/i.test(motivo)) return 'O bot precisa de uma resposta para continuar.';
  if (/^parad[oa] (por|pel[oa])/i.test(motivo)) return 'O trabalho foi interrompido a pedido.';
  if (/limite|quota|429/i.test(motivo)) return 'O bot atingiu um limite de uso. Tente mais tarde.';
  if (/timeout|tempo esgotado|demorou|conexão|ECONN/i.test(motivo)) return 'A conexão falhou ou demorou demais. Tente de novo.';
  if (/evidência|comprov|prova|confer|ferramenta registrada/i.test(motivo)) return 'Não foi possível confirmar a entrega. Confira o resultado antes de marcar como feita.';
  return 'O bot não conseguiu terminar. Veja os detalhes ou tente de novo.';
}

export function agruparTarefas(tarefas, filtro = '') {
  const porId = new Map(tarefas.map(t => [t.id, { ...t, partes: [] }]));
  const raizes = [];
  // Quebra só o elo que fecha um ciclo, sem alterar os dados recebidos.
  const vistas = new Map();
  for (const t of porId.values()) {
    if (vistas.has(t)) continue;
    let p = t;
    while (p && !vistas.has(p)) {
      vistas.set(p, t);
      p = porId.get(p.pai);
    }
    if (vistas.get(p) === t) p.pai = null;
  }
  for (const t of porId.values()) {
    const mae = porId.get(t.pai);
    if (mae) mae.partes.push(t);
    else raizes.push(t);
  }
  // O filtro mantém o caminho até a parte que pertence ao bot.
  const pendentes = [];
  const recentes = (a, b) => Date.parse(b.atualizadoEm) - Date.parse(a.atualizadoEm);
  function selecionar(lista) {
    return lista.filter(t => {
      t.partes = selecionar(t.partes);
      if (filtro && t.dono !== filtro && !t.partes.length) return false;
      const mae = porId.get(t.pai);
      if (mae && t.estado !== 'done' && t.estado !== mae.estado) {
        t.de = tituloCurto(mae.titulo || '');
        pendentes.push(t);
      }
      return true;
    }).sort(recentes);
  }
  const visiveis = selecionar(raizes).concat(pendentes).sort(recentes);
  return SECOES.map(([estado, nome]) => ({ estado, nome, itens: visiveis.filter(t => t.estado === estado) }))
    .filter(s => s.itens.length);
}

export function porDia(itens) {
  const dias = new Map();
  for (const t of itens) {
    const chave = new Date(t.atualizadoEm).toDateString();
    if (!dias.has(chave)) dias.set(chave, []);
    dias.get(chave).push(t);
  }
  return [...dias.values()];
}

export function respostaDaTarefa(t, mensagens) {
  return mensagens.findLast(m => m.meta?.tarefa === t.id && m.autor === t.dono)?.texto;
}

/** O título guardado é cortado em 300 letras; o pedido inteiro fica na mensagem que criou a tarefa. */
export function pedidoInteiro(titulo, mensagens) {
  const comeco = titulo.replace(/(\.{3}|…)$/, '');
  return mensagens.find(m => (m.corpo?.objetivo || '').startsWith(comeco))?.corpo.objetivo || titulo;
}

export async function tarefas(v, [destino] = []) {
  const { nomeDe, h, ler, fazer, acao, avatar, cabeca, campo, area, escolha, janela, quando, dia, confirmar, trocar, icone, semTraduzir, markdown } = await import('./nucleo.js');
  const { app } = await import('./app.js');
  const { idioma } = await import('./idioma.js');
  const data = (iso, grupo = false) => {
    const valor = grupo ? dia(iso) : quando(iso);
    if (idioma() !== 'en' || !/ de | de$|^\d+ [a-z]/i.test(valor)) return valor;
    return new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const nome = d => d === EU ? 'Você' : nomeDe(d);
  const literal = (tag, s) => semTraduzir(() => h(tag, s));
  const estreita = matchMedia('(max-width: 1099px)');
  const abertas = new Set();
  let filtro = '', aberta = '', origem = '', dados, versao = 0, timer;
  let arvore = new Map(), secoes = [];
  const lista = h('div.tf-lista');
  const fichas = h('div.tf-filtros', { role: 'group', 'aria-label': 'Filtrar por bot' });
  const painel = h('dialog.tf-detalhe', { 'aria-label': 'Tarefa', oncancel: e => { e.preventDefault(); fechar(); } });
  const nova = () => acao('b.forte', [icone('mais'), 'Nova tarefa'], () => editar());
  const topo = cabeca('Tarefas', null, h('a.b.p', { href: '#/turno' }, icone('turno'), 'Turno da noite'), nova());
  trocar(v, h('div.tf-corpo', h('div.tf-principal', topo, fichas, lista), painel));

  function editar(t, passar = false) {
    const ti = area(t?.titulo, { rows: 2, maxLength: 300, placeholder: 'O que deve existir no fim' });
    const de = area(t?.detalhe, { rows: 6, maxLength: 8000, placeholder: 'Contexto, arquivos, como saber que deu certo' });
    const bots = app.resumo.bots.map(b => [b.nome, nome(b.nome)]);
    const dono = escolha(t?.dono || filtro || bots[0]?.[0], [[EU, 'Você: só anotar, nenhum bot faz'], ...bots]);
    const estado = t && escolha(t.estado, Object.entries(ESTADOS).filter(([id]) => id === t.estado || ['todo', 'blocked', 'done'].includes(id)));
    const salvar = async iniciar => {
      if (!passar && !ti.value.trim()) { ti.focus(); return; }
      const campos = {
        ...(ti.value !== t?.titulo ? { titulo: ti.value } : {}),
        ...(de.value !== t?.detalhe ? { detalhe: de.value } : {}),
      };
      if (t) {
        await fazer('tarefa-mudar', { id: t.id, ...(passar ? { dono: dono.value } : {
          ...campos, ...(estado.value !== t.estado ? { estado: estado.value } : {}),
        }) });
        j.fechar();
        await atualizar();
      } else {
        const r = await fazer('tarefa-nova', { ...campos, dono: dono.value });
        j.fechar();
        try { if (iniciar) return await fazer('tarefa-comecar', { id: r.id }); }
        finally { await atualizar(); }
      }
    };
    const iniciar = acao('b.forte', 'Criar e começar', () => salvar(true));
    const checar = () => { iniciar.hidden = dono.value === EU; };
    dono.addEventListener('change', checar);
    checar();
    const j = janela(passar ? 'Passar para outro bot' : t ? 'Editar tarefa' : 'Nova tarefa', [
      passar ? null : [campo('Título', ti), campo('Detalhe', de)],
      passar || !t ? campo('Quem faz', dono) : t.estado !== 'working' ? campo('Estado', estado) : null,
      h('div.acoes.fim', acao(t ? 'b.forte' : 'b', t ? 'Salvar' : 'Criar', () => salvar(false)), t ? null : iniciar),
    ]);
    (passar ? dono : ti).focus();
  }

  const marcar = (t, estadoEsperado) => fazer('tarefa-mudar', { id: t.id, estado: 'done', estadoEsperado });
  async function todas(itens) {
    if (!await confirmar('Marcar todas como feitas?', 'Só as tarefas paradas desta lista vão para Feitas. Você pode reabrir cada uma.', 'Marcar todas como feitas')) return;
    try {
      for (const t of itens) if (arvore.get(t.id)?.estado === 'blocked') await marcar(t, 'blocked');
    } finally { await atualizar(); }
  }

  function principal(t, detalhe = false) {
    const { id, estado, dono } = t;
    const botao = (rotulo, fn) => acao(detalhe ? 'b.forte' : 'tf-acao', detalhe ? rotulo : h('span', rotulo), () => fn().finally(atualizar));
    if (estado === 'done') return detalhe ? botao('Reabrir', () => fazer('tarefa-mudar', { id, estado: 'todo' })) : icone('certo');
    if (estado === 'working') return botao('Parar', () => fazer('bot-parar', { bot: dono, tarefa: id }));
    if (dono === EU || estado === 'review') return botao(detalhe ? 'Marcar feita' : 'Feita', () => marcar(t));
    if (estado === 'todo') return botao('Começar', () => fazer('tarefa-comecar', { id }));
    if (/^pergunta: /i.test(t.motivo) && !t.pai) {
      return acao(detalhe ? 'b.forte' : 'tf-acao', h('span', 'Responder'), () => {
        const nota = area('', { maxLength: 2000 });
        const aviso = h('div', { role: 'alert' });
        const j = janela('Responder', [literal('p', t.motivo.slice(10)), campo('Resposta', nota), aviso, acao('b.forte', 'Começar de novo', async () => {
          if (!nota.value.trim()) { nota.focus(); return; }
          const r = await fazer('tarefa-de-novo', { id, nota: nota.value });
          if (!r.iniciou) { trocar(aviso, h('p', r.texto)); nota.focus(); return; }
          j.fechar(); await atualizar(); return r;
        })]);
        nota.focus();
      });
    }
    return botao('Começar de novo', async () => {
      if (!t.pai) {
        const r = await fazer('tarefa-de-novo', { id });
        if (!/não está mais parado|não achei o pedido original/i.test(r.texto)) return r;
      }
      return fazer('tarefa-comecar', { id });
    });
  }

  function pedidos(ms, inteiro) {
    return ms.map(m => h('div.tf-pedido',
      h('strong', m.de === m.para ? nome(m.de) : `${nome(m.de)} pediu a ${nome(m.para)}`),
      inteiro && m.corpo?.objetivo === inteiro ? null : literal('p', m.corpo?.objetivo || ''),
      m.resposta?.resultado ? [h('h3', 'Resposta'), h('div.tf-md', markdown(m.resposta.resultado))] : null));
  }

  function linha(t, parte = false) {
    const n = t.partes.length;
    const aberto = abertas.has(t.id);
    return h('div.tf-item', h('div.tf-linha', { class: aberta === t.id ? 'escolhida' : '' },
      h('button.tf-abrir', { dados: { id: t.id }, onclick: () => abrir(t.id, true) },
        avatar(app.bot(t.dono)), h('span.tf-texto', literal('span.tf-titulo', tituloCurto(t.titulo)),
          !parte && t.de ? h('span.sub', 'de: ', literal('span', t.de)) : null,
          h('span.sub', nome(t.dono), ' · ', data(t.atualizadoEm), parte ? [' · ', ESTADOS[t.estado]] : null))),
      n ? h('button.tf-partes', { 'aria-expanded': String(aberto), dados: { partes: t.id }, onclick: () => {
        if (aberto) abertas.delete(t.id); else abertas.add(t.id);
        pintarLista();
      } }, n === 1 ? '1 parte' : `${n} partes`, icone('baixo')) : null,
      !filtro || t.dono === filtro ? principal(t) : null),
    aberto && n ? h('div.tf-filhas', t.partes.map(p => linha(p, true))) : null);
  }

  function secao({ estado, nome, itens }) {
    const titulo = h('h2', h('span.tf-ponto'), nome, h('span.tf-total', String(itens.length)));
    if (estado === 'done') {
      const feitas = h('details.tf-secao.done', { open: lista.querySelector('.done')?.open },
        h('summary', titulo, icone('baixo')));
      const preencher = () => {
        if (!feitas.open || feitas.childElementCount > 1) return;
        for (const grupo of porDia(itens)) {
          feitas.append(h('h3.sub', data(grupo[0].atualizadoEm, true)), ...grupo.map(t => linha(t)));
        }
      };
      feitas.addEventListener('toggle', preencher);
      preencher();
      return feitas;
    }
    const paradas = estado === 'blocked' ? itens.filter(t => !filtro || t.dono === filtro) : [];
    return h('section.tf-secao', { class: estado }, h('div.tf-cab', titulo,
      paradas.length ? acao('b.lk', 'Marcar todas como feitas', () => todas(paradas)) : null), itens.map(t => linha(t)));
  }

  function mostrarDetalhe(t) {
    const canal = app.resumo.canais.find(c => c.tipo === 'direto' && c.nome === t.dono);
    const ms = dados.mensagens.filter(m => m.tarefaId === t.id);
    const inteiro = pedidoInteiro(t.titulo, ms);
    const mesmo = painel.dataset.id === t.id && painel.dataset.dono === t.dono;
    const tecnico = mesmo && painel.querySelector('details')?.open;
    const resposta = h('div.tf-resposta');
    const anterior = mesmo && painel.querySelector('.tf-resposta');
    // O fim de uma tarefa criada no painel chega na conversa com o id em meta.tarefa.
    if (canal && t.estado !== 'todo' && t.estado !== 'working') {
      if (anterior) resposta.append(...anterior.children);
      ler('mensagens', { canal: canal.id, tarefa: t.id }).then(({ mensagens }) => {
        if (!resposta.isConnected) return;
        const fim = respostaDaTarefa(t, mensagens);
        if (fim && !ms.some(m => m.resposta?.resultado === fim)) {
          trocar(resposta, h('h3', 'Resposta'), h('div.tf-md', markdown(fim)));
        }
      }).catch(() => {});
    }
    painel.dataset.id = t.id;
    painel.dataset.dono = t.dono;
    trocar(painel, h('header', h('button.tf-voltar', { onclick: fechar }, icone('volta'), 'Voltar'), h('h2', 'Tarefa'),
      h('button.ib', { 'aria-label': 'Fechar', onclick: fechar }, icone('x'))),
    h('div.tf-conteudo',
      h('div.tf-quem', avatar(app.bot(t.dono)), h('div', h('strong', nome(t.dono)), h('div.sub', ESTADOS[t.estado], ' · ', data(t.atualizadoEm)))),
      literal('p.tf-inteiro', inteiro), t.detalhe ? literal('p', t.detalhe) : null,
      t.estado === 'blocked' ? h('div.tf-motivo', h('p', motivoSimples(t.motivo)),
        t.motivo ? h('details', { open: tecnico }, h('summary', 'Detalhes'), literal('p', t.motivo)) : null) : null,
      h('div.acoes', principal(t, true),
        t.estado !== 'working' && t.estado !== 'done' && t.estado !== 'review' && t.dono !== EU ? acao('b', 'Marcar feita', () => marcar(t).finally(atualizar)) : null,
        acao('b', 'Editar', () => editar(t)),
        t.estado !== 'working' ? acao('b', 'Passar para outro bot', () => editar(t, true)) : null,
        canal ? h('a.b', { href: '#/conversa/' + encodeURIComponent(canal.id) }, 'Abrir a conversa') : null),
      resposta,
      arvore.has(t.pai) ? h('button.b.lk', { onclick: () => abrir(t.pai) }, 'Ver tarefa principal') : null,
      t.partes.length ? [h('h3', 'Partes'), t.partes.map(p => h('button.tf-abrir', { dados: { id: p.id }, onclick: () => abrir(p.id) },
        avatar(app.bot(p.dono), 'mini'), h('span.tf-texto', literal('span.tf-titulo', tituloCurto(p.titulo)), h('span.sub', nome(p.dono), ' · ', ESTADOS[p.estado]))))] : null,
      ms.length ? [h('h3', 'O que um bot pediu a outro'), pedidos(ms, inteiro)] : null));
  }

  const alvo = id => [...lista.querySelectorAll('[data-id]')].find(el => el.dataset.id === id);
  function abrir(id, daLista = false) {
    if (daLista) origem = id;
    aberta = id;
    lista.querySelector('.escolhida')?.classList.remove('escolhida');
    alvo(id)?.parentElement.classList.add('escolhida');
    mostrarDetalhe(arvore.get(id));
    if (!painel.open) {
      if (estreita.matches) painel.showModal(); else painel.show();
    }
    painel.scrollTop = 0;
    painel.querySelector(estreita.matches ? '.tf-voltar' : '.ib').focus({ preventScroll: true });
  }
  function fechar() {
    painel.close();
    aberta = '';
    lista.querySelector('.escolhida')?.classList.remove('escolhida');
    (alvo(origem) || topo.querySelector('.forte')).focus({ preventScroll: true });
  }
  function redimensionar() {
    if (aberta) { painel.close(); abrir(aberta); }
  }
  function pintarLista() {
    const y = v.scrollTop;
    const foco = document.activeElement;
    const id = foco.dataset.id, partes = foco.dataset.partes;
    const acaoDaLinha = foco.closest('.tf-linha')?.querySelector('.tf-abrir')?.dataset.id;
    const resumo = foco.closest('.done') ? '.done' : '.tf-entre';
    const visiveis = filtro ? agruparTarefas(dados.tarefas, filtro) : secoes;
    const soltas = dados.mensagens.filter(m => !arvore.has(m.tarefaId));
    const entre = lista.querySelector('.tf-entre')?.open;
    topo.querySelector('.forte').hidden = !visiveis.length;
    trocar(lista, visiveis.length ? visiveis.map(secao) : h('div.vazio', icone('certo'),
      h('h2', filtro ? 'Nenhuma tarefa para este filtro.' : 'Tudo em dia'), h('p.sub', 'Crie uma tarefa para você ou para um bot.'), nova()),
    soltas.length ? h('details.tf-entre', { open: entre }, h('summary', 'O que um bot pediu a outro'), pedidos(soltas)) : null);
    v.scrollTop = y;
    if (partes) [...lista.querySelectorAll('[data-partes]')].find(el => el.dataset.partes === partes)?.focus({ preventScroll: true });
    else if (id && !painel.contains(foco)) alvo(id)?.focus({ preventScroll: true });
    else if (acaoDaLinha) alvo(acaoDaLinha)?.focus({ preventScroll: true });
    else if (foco.tagName === 'SUMMARY' && !painel.contains(foco)) lista.querySelector(resumo)?.querySelector('summary')?.focus({ preventScroll: true });
  }

  function pintarFiltros() {
    const x = fichas.scrollLeft;
    const opcoes = ['', ...new Set([...app.resumo.bots.map(b => b.nome), EU, ...dados.tarefas.map(t => t.dono)])];
    trocar(fichas, opcoes.map(d => h('button', { 'aria-pressed': String(filtro === d), onclick: e => {
      if (aberta) fechar();
      filtro = d;
      for (const el of fichas.children) el.setAttribute('aria-pressed', String(el === e.currentTarget));
      pintarLista();
    } }, d ? avatar(app.bot(d), 'mini') : null, d ? nome(d) : 'Todos os bots')));
    fichas.scrollLeft = x;
  }

  async function atualizar() {
    const vez = ++versao;
    const novos = await ler('tarefas', { id: destino });
    if (vez !== versao || !v.isConnected) return;
    dados = novos;
    arvore = new Map();
    const registrar = t => { if (!arvore.has(t.id)) { arvore.set(t.id, t); t.partes.forEach(registrar); } };
    secoes = agruparTarefas(dados.tarefas);
    secoes.forEach(s => s.itens.forEach(registrar));
    if (!fichas.contains(document.activeElement)) pintarFiltros();
    pintarLista();
    if (aberta && arvore.has(aberta)) {
      const y = painel.scrollTop;
      const foco = document.activeElement;
      const controles = 'button, summary, a';
      const indice = [...painel.querySelectorAll(controles)].indexOf(foco);
      mostrarDetalhe(arvore.get(aberta));
      if (indice >= 0) {
        const novo = painel.querySelectorAll(controles)[indice];
        const destino = novo?.textContent === foco.textContent ? novo : painel.querySelector(estreita.matches ? '.tf-voltar' : '.ib');
        destino.focus({ preventScroll: true });
      }
      painel.scrollTop = y;
    } else if (aberta) fechar();
  }

  function teclado(e) {
    if (document.querySelector('dialog.janela[open]') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape' && aberta) { e.preventDefault(); fechar(); return; }
    const horizontal = fichas.contains(e.target);
    const passo = (horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']).indexOf(e.key);
    if (passo < 0 || !(v.contains(e.target) || e.target === document.body)) return;
    const area = horizontal ? fichas : painel.contains(e.target) && estreita.matches ? painel : lista;
    const itens = [...area.querySelectorAll(horizontal ? 'button' : '.tf-abrir')].filter(el => el.getClientRects().length);
    const i = painel.contains(e.target) && area === lista ? itens.indexOf(alvo(aberta)) : itens.indexOf(e.target);
    const prox = itens[i < 0 ? 0 : i + (passo ? 1 : -1)];
    if (!itens.length) return;
    e.preventDefault();
    if (prox && painel.contains(e.target) && area === lista) { prox.scrollIntoView({ block: 'nearest' }); prox.click(); }
    else prox?.focus();
  }
  await atualizar();
  if (destino && v.isConnected && arvore.has(destino)) abrir(destino);
  document.addEventListener('keydown', teclado);
  estreita.addEventListener('change', redimensionar);
  return {
    ouvir(e) {
      if (e.tipo === 'mudou' && ['tarefas', 'bots'].includes(e.o)) {
        clearTimeout(timer);
        timer = setTimeout(() => atualizar().catch(() => {}), 180);
      }
    },
    sair() {
      clearTimeout(timer);
      document.removeEventListener('keydown', teclado);
      estreita.removeEventListener('change', redimensionar);
    },
  };
}
