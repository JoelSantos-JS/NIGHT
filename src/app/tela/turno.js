// Os horários vêm do turno. O relógio da tela só move os ponteiros.
export function relogio(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':');
}

export function posicao(t, instante) {
  const inicio = Date.parse(t.inicio), total = Date.parse(t.ate) - inicio;
  return total > 0 ? Math.max(0, Math.min(1, (instante - inicio) / total)) : 0;
}

export function grupos(itens, anteriores = []) {
  const g = { fazendo: [], decidir: [], prontos: [], fila: [], faltou: [] };
  for (const i of itens) {
    if (i.decisao || i.estado === 'esperando') g.decidir.push(i);
    else if (i.estado === 'pronto') g.prontos.push(i);
    else if (i.estado === 'travou' || i.estado === 'faltou tempo') g.faltou.push(i);
    else g[i.estado].push(i);
  }
  const vistos = new Set(itens.map(i => i.id));
  for (const t of anteriores) for (const i of t.itens) {
    if (!vistos.has(i.id) && i.estado === 'esperando') g.decidir.push(i);
    vistos.add(i.id);
  }
  return g;
}

export const destino = i => i.tarefaId ? '#/tarefas/' + encodeURIComponent(i.tarefaId)
  : '#/conversa/' + encodeURIComponent('bot:' + i.bot);

// Uma leitura antiga não pode desfazer uma ação. Se o evento e a resposta
// se cruzarem, leia depois de ambos para saber qual mudança ficou por último.
export function acompanhar(ler, fazer, pintar, erro) {
  let versao = 0, vivo = true;
  async function atualizar() {
    const vez = ++versao;
    try {
      const dados = await ler('turno');
      if (vivo && vez === versao) pintar(dados.turno, dados.anteriores);
    } catch (e) {
      if (vivo && vez === versao) erro(e);
    }
  }
  async function agir(nome, dados) {
    const vez = ++versao;
    const t = await fazer(nome, dados);
    if (!vivo) return true;
    if (vez !== versao) await atualizar();
    else pintar(t);
    return true;
  }
  return {
    agir, atualizar,
    ouvir(e) { if (e.tipo === 'mudou' && e.o === 'turno') return atualizar(); },
    sair() { vivo = false; },
  };
}

export async function turno(v, app) {
  const { h, ler, fazer, trocar, cabeca, acao, icone, iconeBtn, avatar, nomeDe, hora, campo, texto, area,
    escolha, liga, janela, semTraduzir, markdown, vazio, recado } = await import('./nucleo.js');
  const { compositor } = await import('./conversa.js');
  const { idioma, traduzir } = await import('./idioma.js');
  const { TURNO_LIDO } = await import('./inicio.js');
  const literal = (tag, valor) => semTraduzir(() => h(tag, valor));
  const data = iso => new Date(iso).toLocaleDateString(idioma() === 'en' ? 'en-US' : 'pt-BR', { day: 'numeric', month: 'short' });
  const periodo = t => [hora(t.inicio), ' → ', hora(t.ate)];
  const lider = app.resumo.bots.find(b => b.comanda)?.nome || 'dr-night';
  const canal = 'bot:' + lider;
  const conversa = '#/conversa/' + encodeURIComponent(canal);
  const desligar = 'Desligar o computador no fim';
  const ceu = () => h('span.tn-ceu', { 'aria-hidden': 'true' }, h('i'), h('b'));
  const botaoNovo = () => acao('b', [icone('mais'), 'Adicionar item'], () => editar());
  const aviso = h('div', { role: 'alert' }), convite = h('div'), topo = h('div'), agora = h('div');
  const decisoes = h('section.tn-decisoes'), resto = h('div'), historico = h('details.tn-anteriores');
  const corpo = h('div.tn-corpo', aviso, convite, topo, agora, decisoes, resto, historico);
  const novo = acao('b.p', [icone('mais'), 'Novo turno'], () => {
    preparar();
    convite.hidden = !convite.hidden;
    novo.setAttribute('aria-expanded', String(!convite.hidden));
    if (!convite.hidden) convite.scrollIntoView({ block: 'nearest' });
  }, { hidden: true, 'aria-expanded': 'false' });
  trocar(v, cabeca('Turno da noite', null, novo), corpo);
  trocar(aviso, h('p.sub', { role: 'status' }, 'Abrindo…'));
  historico.hidden = true;
  let atual, anteriores = [], timer, caixa, modal, trilho;

  function preparar() {
    if (caixa) return;
    caixa = compositor({ id: canal, nome: lider, tipo: 'direto', bots: [lider] }, 'turno', async d => {
      const pedido = traduzir('Monte o turno da noite com esta lista e defina o que precisa ficar pronto em cada item.');
      await fazer('enviar', { canal, ...d, texto: pedido + '\n\n' + d.texto });
      if (v.isConnected) app.ir(conversa);
    });
    caixa.dica(traduzir('Por exemplo, revise a página, prepare três capas e pesquise ideias para o próximo texto.'));
    const ta = caixa.e.querySelector('textarea');
    ta.setAttribute('aria-label', traduzir('Lista da noite'));
    // Nesta caixa Enter separa itens, inclusive no computador.
    ta.addEventListener('keydown', e => { if (e.key === 'Enter') e.stopImmediatePropagation(); }, true);
    const enviar = caixa.e.querySelector('.mandar');
    enviar.className = 'b forte tn-enviar';
    enviar.removeAttribute('aria-label');
    enviar.removeAttribute('title');
    trocar(enviar, 'Pedir ao Dr. Lune', icone('enviar'));
    caixa.e.append(enviar);
    trocar(convite, h('section.tn-pedido', h('div.tn-abertura', ceu(), h('h2', 'O que você quer ver pronto de manhã?'),
      h('p.sub', 'Dite ou escreva a lista inteira. O Dr. Lune organiza o turno.')), caixa.e,
    acao('b.lk', [icone('rotinas'), 'Montar à mão'], () => editar(null, true))));
  }

  function horarios(t) {
    const andando = t?.estado === 'andando';
    const inicio = texto(t ? hora(t.inicio) : '', { type: 'time', disabled: andando, required: !!t });
    const ate = texto(t ? hora(t.ate) : '', { type: 'time', required: true });
    const fim = liga(desligar, t?.desligar);
    return {
      campos: [h('div.tn-par', campo('Começo', inicio, t ? null : 'Em branco, começa agora.'), campo('Fim', ate)), fim.e],
      valores() {
        if (!ate.reportValidity() || !inicio.reportValidity()) return;
        return { ...(!andando && inicio.value ? { inicio: inicio.value } : {}), ate: ate.value, desligar: fim.i.checked };
      },
    };
  }

  function abrir(titulo, campos, salvar, executar) {
    const erro = h('p.tn-erro', { role: 'alert' });
    modal = janela(titulo, fechar => [...campos, erro, h('div.acoes.fim', acao('b.forte', salvar, async () => {
      try { if (await executar()) fechar(); } catch (e) { trocar(erro, e.message); }
    }))]);
  }

  function mudarHorario(t) {
    const horario = horarios(t);
    abrir('Mudar horário', horario.campos, 'Salvar', () => {
      const dados = horario.valores();
      if (dados) return agir('turno-horario', dados);
    });
  }

  function editar(item, marcar = false) {
    const horario = marcar && horarios();
    const lista = h('div.tn-edicao');
    const linhas = new Map();
    function adicionar(i) {
      const titulo = area(i?.titulo, { rows: 2, placeholder: 'O que fazer', required: true });
      const bots = new Set([lider, ...app.resumo.bots.map(b => b.nome)]);
      if (i) bots.add(i.bot);
      const bot = escolha(i?.bot || lider, [...bots].map(b => [b, nomeDe(b)]));
      const minutos = texto(i?.minutos ?? 30, { type: 'number', min: 1, required: true, inputMode: 'numeric' });
      const tres = liga('3 versões', i?.tentativas === 3);
      const pronto = area(i?.pronto, { rows: 2 }), limites = area(i?.limites, { rows: 2 }), prova = area(i?.prova, { rows: 2 });
      const resumo = () => [nomeDe(bot.value), ' · ', minutos.value, ' min', tres.i.checked ? [' · ', '3 versões'] : null];
      const opcoes = h('details.form', h('summary', resumo()),
        h('div.tn-par', campo('Quem faz', bot), campo('Minutos', minutos)), tres.e,
        campo('O que deve ficar pronto', pronto), campo('O que não pode mudar', limites), campo('Como conferir', prova));
      opcoes.addEventListener('input', () => trocar(opcoes.firstChild, resumo()));
      const linha = h('div.tn-editor', h('div.em-linha', campo('Título', titulo), linhas.size ?
        iconeBtn('x', 'Tirar', () => { linha.remove(); linhas.delete(linha); }) : null), opcoes);
      lista.append(linha);
      linhas.set(linha, () => {
        if (!titulo.value.trim()) { titulo.focus(); return; }
        if (!minutos.validity.valid) { opcoes.open = true; minutos.reportValidity(); return; }
        return { id: i?.id, titulo: titulo.value.trim(), bot: bot.value, minutos: minutos.valueAsNumber,
          tentativas: tres.i.checked ? 3 : 1, pronto: pronto.value.trim() || titulo.value.trim(), limites: limites.value.trim(), prova: prova.value.trim() };
      });
      titulo.focus();
    }
    adicionar(item);
    const nome = marcar ? 'Marcar turno' : item ? 'Mudar item' : 'Adicionar item';
    abrir(nome, [horario.campos, lista, marcar && acao('b.lk', [icone('mais'), 'Mais um item'], () => adicionar())], item ? 'Salvar' : nome, () => {
      const tempos = marcar && horario.valores();
      if (marcar && !tempos) return;
      const itens = [];
      for (const lerLinha of linhas.values()) {
        const dados = lerLinha();
        if (!dados) return;
        itens.push(dados);
      }
      return marcar ? agir('turno-marcar', { ...tempos, itens }) : agir('turno-item', itens[0]);
    });
  }

  const arquivo = a => h('a.tn-arquivo', { href: '#/arquivo/' + encodeURIComponent(a.bot) + '/' + a.caminho.split('/').map(encodeURIComponent).join('/') },
    icone('arquivos'), /\/resposta\.md$/.test(a.caminho) ? h('span', 'Texto completo') : literal('span', a.caminho.replace(/^turno-[^/]+\/(?:final\/)?/, '')));

  function linha(i, controles = false, subir = false) {
    const fazendo = i.estado === 'fazendo', fila = i.estado === 'fila';
    const travou = i.estado === 'travou' || i.estado === 'faltou tempo';
    const estado = { travou: 'Travou', 'faltou tempo': 'Faltou tempo', pronto: 'Pronto', esperando: 'Espera você', fazendo: 'Em andamento', fila: 'Na fila' };
    const tempo = controles && fazendo && i.desde ? h('time.tn-tempo', { dados: { desde: i.desde } }) : null;
    const nome = h('span.lin-t', literal('strong', i.titulo), h('span.sub', nomeDe(i.bot), ' · ', i.minutos, ' min',
      i.tentativas === 3 ? [' · ', h('span.tn-versoes', '3 versões')] : null,
      i.terminou && !fila && !fazendo ? [' · ', hora(i.terminou)] : null));
    const acoes = controles && fila ? h('div.tn-acoes',
      subir ? iconeBtn('enviar', 'Subir', () => agir('turno-subir', { id: i.id })) : null,
      acao('b.lk', 'Mudar', () => editar(i)), iconeBtn('x', 'Tirar', () => agir('turno-tirar', { id: i.id }))) : null;
    return h('article.tn-linha', { dados: { estado: i.estado } },
      h('div.tn-frente', h('a.lin', { href: destino(i) },
        avatar(app.bot(i.bot), '', fazendo ? 'anda' : i.estado === 'esperando' ? 'pede' : ''),
        nome, tempo || (travou || !controles ? h('span.tn-estado', estado[i.estado]) : null)), acoes),
      i.resumo && i.resumo !== i.decisao ? literal('p.pre', i.resumo) : null,
      i.arquivos?.slice(0, 3).map(arquivo),
      i.arquivos?.length > 3 ? h('details.tn-mais', h('summary', i.arquivos.length === 4 ? 'Mais 1 arquivo' : `Mais ${i.arquivos.length - 3} arquivos`), i.arquivos.slice(3).map(arquivo)) : null,
      controles && travou ? acao('b.p', 'Tentar de novo', () => agir('turno-de-novo', { id: i.id })) : null);
  }

  function secao(titulo, itens, extra) {
    if (!itens.length && !extra) return null;
    return h('section.tn-secao', h('div.bloco-t', h('h2', titulo, h('small', String(itens.length))), extra),
      itens.map((i, n) => linha(i, true, n > 0)), !itens.length ? h('p.sub', 'A fila está vazia.') : null);
  }

  // As respostas permanecem no lugar, inclusive durante a passagem para o relatório.
  const rascunhos = new Map();
  function perguntas(itens) {
    const existentes = new Map([...decisoes.querySelectorAll('article.pede')].map(el => [el.dataset.id, el]));
    for (const i of itens) {
      let cartao = existentes.get(i.id);
      existentes.delete(i.id);
      const tipo = i.cartao ? 'cartao' : 'pergunta';
      if (cartao && cartao.dataset.tipo !== tipo) {
        const valor = cartao.querySelector('textarea')?.value;
        if (valor) rascunhos.set(i.id, valor);
        cartao.remove();
        cartao = null;
      }
      if (!cartao && i.cartao) {
        cartao = h('article.pede', { dados: { id: i.id, tipo } }, h('div'),
          h('div.acoes.fim', h('a.b.forte', { href: '#/inicio' }, 'Ver o cartão')));
        decisoes.append(cartao);
      } else if (!cartao) {
        const resposta = area(rascunhos.get(i.id), { rows: 2, placeholder: 'Sua resposta', 'aria-label': 'Sua resposta' });
        rascunhos.delete(i.id);
        const enviar = acao('b.forte', 'Responder', async () => {
          if (!resposta.value.trim()) return resposta.focus();
          const valor = resposta.value;
          await agir('turno-responder', { id: i.id, resposta: valor });
          if (resposta.value === valor) {
            resposta.value = '';
            if (rascunhos.get(i.id) === valor) rascunhos.delete(i.id);
            perguntas(grupos(atual?.itens ?? [], anteriores).decidir);
          }
        });
        cartao = h('article.pede', { dados: { id: i.id, tipo } }, h('div'), resposta, h('div.acoes.fim', enviar));
        decisoes.append(cartao);
      }
      trocar(cartao.firstChild, linha(i, true), i.decisao ? literal('p.pede-t', i.decisao) : null);
    }
    for (const el of existentes.values()) if (!el.querySelector('textarea')?.value) el.remove();
    if (!decisoes.querySelector('article')) decisoes.replaceChildren();
    else if (!decisoes.querySelector('h2')) decisoes.prepend(h('h2', 'Para você decidir'));
  }

  function noite(t, g) {
    const marcado = t.estado === 'marcado';
    const alvo = marcado ? t.inicio : t.ate;
    const fim = liga(desligar, t.desligar);
    fim.i.onchange = async () => {
      fim.i.disabled = true;
      try { await agir('turno-horario', { desligar: fim.i.checked }); }
      catch (e) { fim.i.checked = t.desligar; recado(e.message, true); }
      finally { fim.i.disabled = false; }
    };
    trilho = h('div.tn-trilho', { 'aria-hidden': 'true' },
      t.itens.filter(i => i.terminou && i.estado !== 'fila').map(i => h('i', {
        dados: { estado: i.estado }, style: { left: posicao(t, Date.parse(i.terminou)) * 100 + '%' },
      })), h('b'));
    return h('section.quadro.tn-noite', h('div.tn-abertura', ceu(),
      h('h2', marcado ? 'Começa em' : 'Tempo restante'), h('time.tn-relogio', { dados: { alvo } }),
      h('div.tn-contas', marcado ? ['Na fila', ' ', g.fila.length] : [
        h('span', 'Em andamento', ' ', g.fazendo.length), h('span', 'Prontos', ' ', g.prontos.length),
        h('span', { class: g.decidir.length ? 'tn-pede' : '' }, 'Para você decidir', ' ', g.decidir.length)])),
    trilho, h('div.tn-horas', h('span', data(t.inicio), ' · ', hora(t.inicio)), h('span', data(t.ate), ' · ', hora(t.ate))),
    h('div.tn-ajustes', acao('b.p', [icone('rotinas'), 'Mudar horário'], () => mudarHorario(t)), fim.e,
      acao('b.lk', 'Parar turno', () => agir('turno-parar', {}))));
  }

  function tick() {
    if (!trilho || document.hidden) return;
    const agora = Date.now();
    const contador = topo.querySelector('[data-alvo]');
    contador.textContent = relogio(Date.parse(contador.dataset.alvo) - agora);
    trilho.style.setProperty('--passou', posicao(atual, agora) * 100 + '%');
    for (const el of corpo.querySelectorAll('[data-desde]')) el.textContent = relogio(agora - Date.parse(el.dataset.desde));
  }

  function passados(lista) {
    historico.hidden = !lista.length;
    trocar(historico, h('summary', 'Turnos anteriores', ' · ', lista.length), lista.map(t => {
      const d = h('details.quadro', h('summary', data(t.inicio), ' · ', periodo(t)));
      d.ontoggle = () => {
        if (!d.open || d.childElementCount > 1) return;
        if (t.relatorio) d.append(markdown(t.relatorio));
        for (const i of t.itens) {
          d.append(linha(i));
          if (i.decisao) d.append(literal('p', i.decisao));
        }
        if (!t.itens.length && !t.relatorio) d.append(h('p.sub', 'Nenhum item neste turno.'));
      };
      return d;
    }));
  }

  function registrarLeitura() {
    if (document.hidden || !atual?.relatorio || !['terminou', 'parado'].includes(atual.estado)) return;
    localStorage.setItem(TURNO_LIDO, atual.id);
  }

  function pintar(t, lista) {
    if (!v.isConnected) return;
    trocar(aviso);
    if (!lista && atual && atual.id !== t.id) lista = [atual, ...anteriores].slice(0, 14);
    const mudouLista = lista && JSON.stringify(anteriores) !== JSON.stringify(lista);
    if (mudouLista) { anteriores = lista; passados(lista); }
    if (!mudouLista && JSON.stringify(atual) === JSON.stringify(t)) return;
    const mudou = atual?.id !== t?.id;
    atual = t;
    clearInterval(timer);
    trilho = null;
    const ativo = t?.estado === 'marcado' || t?.estado === 'andando';
    novo.hidden = !t || ativo;
    if (mudou && !caixa?.e.querySelector('textarea').value) convite.hidden = true;
    novo.setAttribute('aria-expanded', String(!convite.hidden));
    if (!t) {
      preparar();
      convite.hidden = false;
      trocar(topo); trocar(agora); trocar(resto); perguntas([]);
      return;
    }
    const g = grupos(t.itens, anteriores);
    const aberto = resto.querySelector('details')?.open;
    trocar(topo, ativo ? noite(t, g) : h('div.tn-manha', ceu(), h('h2', t.estado === 'parado' ? 'Turno parado' : 'Relatório da manhã'),
      h('p.sub', data(t.inicio), ' · ', periodo(t))));
    trocar(agora, secao('Agora', g.fazendo));
    perguntas(g.decidir);
    trocar(resto, secao('O que ficou pronto', g.prontos), secao('O que faltou', g.faltou),
      secao('Na fila', g.fila, ativo ? botaoNovo() : null),
      t.relatorio ? h('details.quadro', { open: aberto ?? !t.itens.length }, h('summary', 'Relatório completo'), markdown(t.relatorio)) : null,
      !ativo && !t.itens.length && !t.relatorio ? vazio('Nenhum item neste turno.') : null);
    if (ativo) { tick(); timer = setInterval(tick, 1000); }
    else registrarLeitura();
  }

  const { atualizar, agir, ouvir, sair } = acompanhar(ler, fazer, pintar, e => {
    trocar(aviso, vazio('Não abriu.', e.message, acao('b', 'Tentar de novo', atualizar)));
  });
  document.addEventListener('visibilitychange', registrarLeitura);
  atualizar();
  return {
    ouvir, reconectar: atualizar,
    sair() {
      sair(); clearInterval(timer); caixa?.sair(); modal?.fechar();
      document.removeEventListener('visibilitychange', registrarLeitura);
    },
  };
}
