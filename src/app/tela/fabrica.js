// A fábrica de vídeos: o que precisa de você, o que anda, a fila e os prontos.
export const ETAPAS = ['ideia', 'roteiro', 'cenas', 'voz', 'animacao', 'revisao', 'pronto'];
export const NOMES = { ideia: 'Ideia', roteiro: 'Roteiro', cenas: 'Cenas', voz: 'Voz', animacao: 'Animação', revisao: 'Revisão', pronto: 'Pronto' };

export function grupos(videos) {
  const g = { pede: [], anda: [], fila: [], prontos: [] };
  for (const v of videos) {
    if (v.estado === 'esperando' || v.estado === 'falhou') g.pede.push(v);
    else if (v.estado === 'fazendo') g.anda.push(v);
    else if (v.estado === 'pronto') g.prontos.push(v);
    else g.fila.push(v);
  }
  // O que já dá para assistir vem antes do que travou.
  g.pede.sort((a, b) => Number(!!b.arquivo) - Number(!!a.arquivo));
  return g;
}
/** A lua enche junto com o vídeo: nova na ideia, cheia quando fica pronto. */
export function lua(etapa) {
  const f = Math.max(0, ETAPAS.indexOf(etapa)) / (ETAPAS.length - 1), r = 9;
  if (f <= 0) return '';
  if (f >= 1) return `M 0 ${-r} A ${r} ${r} 0 1 1 0 ${r} A ${r} ${r} 0 1 1 0 ${-r} Z`;
  const x = Math.abs(1 - 2 * f) * r;
  return `M 0 ${-r} A ${r} ${r} 0 0 1 0 ${r} A ${x.toFixed(2)} ${r} 0 0 ${f < 0.5 ? 0 : 1} 0 ${-r} Z`;
}
export const nota = n => (typeof n === 'number' ? n.toFixed(1).replace('.', ',').replace(',0', '') + 'x' : '');
export const minutos = s => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`);
export const milhar = n => (n < 1000 ? String(n) : n < 1e6 ? `${(n / 1000).toFixed(n < 1e4 ? 1 : 0).replace('.', ',').replace(',0', '')} mil` : `${(n / 1e6).toFixed(1).replace('.', ',').replace(',0', '')} mi`);
export const gasto = t => Object.values(t || {}).reduce((a, b) => a + b, 0);

const ABAS = [['', 'Vídeos'], ['personagens', 'Personagens'], ['canais', 'Ideias'], ['agenda', 'Agenda']];
/** As quatro abas dividem o topo; cada uma carrega só quando abre. */
export async function fabrica(v, app, args = []) {
  const aba = ABAS.some(([id]) => id === args[0]) ? args[0] : '';
  if (aba === 'personagens') return (await import('./fabrica-personagens.js')).personagens(v, topo);
  if (aba === 'canais') return (await import('./fabrica-canais.js')).canais(v, topo);
  if (aba === 'agenda') return (await import('./fabrica-agenda.js')).agenda(v, topo);
  return videos(v, app);
}
export function topo(n, aba, acao) {
  return [n.cabeca('Fábrica', null, acao), n.h('nav.abas.fb-abas', { 'aria-label': 'Fábrica' }, ABAS.map(([id, nome]) => {
    const a = n.h('a', { href: '#/fabrica' + (id ? '/' + id : ''), class: id === aba ? 'ativa' : '' }, nome);
    if (id === aba) a.setAttribute('aria-current', 'page');
    return a;
  }))];
}

async function videos(v, app) {
  const n = await import('./nucleo.js');
  const { h, ler, fazer, trocar, acao, icone, iconeBtn, campo, texto, area, escolha, liga, janela, menu, semTraduzir, vazio, recado, duracao, hora } = n;
  const literal = (tag, valor, p) => semTraduzir(() => h(tag, p || null, valor));
  const SVG = 'http://www.w3.org/2000/svg';
  const desenhoLua = etapa => {
    const s = document.createElementNS(SVG, 'svg');
    s.setAttribute('viewBox', '-11 -11 22 22'); s.setAttribute('aria-hidden', 'true');
    const c = document.createElementNS(SVG, 'circle'), p = document.createElementNS(SVG, 'path');
    c.setAttribute('r', '9.4'); p.setAttribute('d', lua(etapa));
    s.append(c, p);
    return s;
  };
  let dados = null, vivo = true, vez = 0, timer, aberta = null;
  const aviso = h('div', { role: 'alert' }), chave = h('div'), pede = h('section.fb-secao'), anda = h('section.fb-secao'), fila = h('section.fb-secao'), prontos = h('section.fb-secao'), guardados = h('details.fb-secao');
  trocar(v, topo(n, '', acao('b.forte', [icone('mais'), 'Nova ideia'], () => editar())), h('div.fb', aviso, chave, pede, anda, fila, prontos, guardados));
  trocar(aviso, h('p.sub', { role: 'status' }, 'Abrindo…'));

  async function atualizar() {
    const minha = ++vez;
    try { const d = await ler('fabrica'); if (vivo && minha === vez) { dados = d; pintar(); } }
    catch (e) { if (vivo && minha === vez) trocar(aviso, vazio('Não abriu.', e.message, acao('b', 'Tentar de novo', atualizar))); }
  }
  async function agir(nome, d) { const r = await fazer(nome, d); await atualizar(); return r; }

  function editar(x) {
    const titulo = texto(x?.titulo, { maxlength: 120, placeholder: 'Ex.: o mercado cobrou a sacola' });
    const ideia = area(x?.ideia, { rows: 4, maxlength: 4000, placeholder: 'O que acontece, quem aparece, como termina. Pode deixar em branco.' });
    const modelo = escolha(x?.modelo || dados.modelos[0]?.id, dados.modelos.map(m => [m.id, m.nome]));
    const formato = escolha(x?.formato || 'em-pe', [['em-pe', 'Em pé'], ['deitado', 'Deitado']]);
    const idioma = escolha(x?.idioma || 'pt', [['pt', 'Português'], ['en', 'Inglês']]);
    const segundos = texto(x?.segundos ?? 45, { type: 'number', min: 15, max: 180, inputMode: 'numeric' });
    const canal = texto(x?.canal, { maxlength: 60 }), forca = texto(x?.nota ?? '', { type: 'number', min: 0, step: 0.1, inputMode: 'decimal' }), link = texto(x?.link, { type: 'url' });
    const erro = h('p.fb-erro', { role: 'alert' }), quem = new Set(x?.elenco || []);
    const pessoas = h('div.fb-quem', { role: 'group', 'aria-label': 'Quem aparece' }, dados.pessoas.map((p) => semTraduzir(() => h('button.b.p', { type: 'button', 'aria-pressed': String(quem.has(p.id)), onclick: (e) => {
      if (quem.has(p.id)) quem.delete(p.id); else if (quem.size < 4) quem.add(p.id);
      e.currentTarget.setAttribute('aria-pressed', String(quem.has(p.id)));
    } }, p.nome))));
    const blocoQuem = h('div.campo', h('span', 'Quem aparece'), pessoas, h('small', 'Sem escolha, a fábrica reveza.'));
    const soConversa = () => { blocoQuem.hidden = modelo.value !== 'conversa-2d'; };
    modelo.onchange = soConversa; soConversa();
    aberta = janela(x ? 'Mudar ideia' : 'Nova ideia', fechar => [
      campo('Título', titulo), campo('Ideia', ideia),
      h('div.fb-par', campo('Modelo', modelo), campo('Formato', formato)), h('div.fb-par', campo('Idioma', idioma), campo('Segundos', segundos)), blocoQuem,
      h('details.form', h('summary', 'Mais detalhes'), campo('Canal', canal), campo('Nota da ideia', forca, 'Quantas vezes ela foi acima do normal. A fila pode seguir esta ordem.'), campo('Link da referência', link, 'Só para você lembrar. Nada é baixado.')),
      erro, h('div.acoes.fim', acao('b.forte', x ? 'Salvar' : 'Pôr na fila', async () => {
        if (!titulo.value.trim()) return titulo.focus();
        try {
          const r = await agir(x ? 'fabrica-mudar' : 'fabrica-criar', { id: x?.id, titulo: titulo.value, ideia: ideia.value, modelo: modelo.value, formato: formato.value, idioma: idioma.value, segundos: Number(segundos.value), canal: canal.value, nota: forca.value, link: link.value, elenco: [...quem] });
          fechar();
          if (r?.aviso) recado(r.aviso);
        } catch (e) { trocar(erro, e.message); }
      })),
    ]);
    titulo.focus();
  }
  function mudanca(x) {
    const nota = area('', { rows: 4, maxlength: 2000, placeholder: 'Ex.: corta a segunda cena e deixa a Bia mais brava' });
    const erro = h('p.fb-erro', { role: 'alert' });
    aberta = janela('O que deve mudar?', fechar => [nota, h('p.sub', 'Sai uma versão nova. Esta fica guardada.'), erro, h('div.acoes.fim', acao('b.forte', 'Fazer outra versão', async () => {
      try { await agir('fabrica-pedir-mudanca', { id: x.id, nota: nota.value }); fechar(); } catch (e) { trocar(erro, e.message); }
    }))]);
    nota.focus();
  }

  const endereco = (x, mais = '') => `/api/casa/fabrica-video?id=${encodeURIComponent(x.id)}${mais}`;
  const assistir = x => {
    const f = h('video', { controls: true, playsInline: true, preload: 'metadata', src: endereco(x, `&t=${encodeURIComponent(x.trabalho || '')}#t=1.2`) });
    f.setAttribute('aria-label', x.titulo);
    return h('div.fb-tela', { class: x.formato === 'deitado' ? 'deitada' : '' }, f);
  };
  const etiquetas = x => h('span.sub', '#', String(x.numero), ' · ', dados.modelos.find(m => m.id === x.modelo)?.nome || x.modelo, ' · ', x.formato === 'deitado' ? 'Deitado' : 'Em pé', ' · ', `${Math.round(x.duracao || x.segundos)} s`, x.canal ? [' · ', literal('span', x.canal)] : null);
  const trilho = x => h('ol.fb-luas', ETAPAS.slice(1).map((e, i) => {
    const agora = ETAPAS.indexOf(x.etapa) - 1, el = h('li', { class: i < agora ? 'foi' : i === agora ? 'agora' : '' }, desenhoLua(e), h('span', NOMES[e]));
    if (i === agora) el.setAttribute('aria-current', 'step');
    return el;
  }));
  const custo = x => gasto(x.tempos) ? h('p.sub', 'Levou', ' ', minutos(gasto(x.tempos)), x.consumo ? [' · ', milhar(x.consumo.tokens), ' ', 'tokens no roteiro'] : null) : null;
  const historia = x => h('details.fb-historia', h('summary', 'Ver o que aconteceu'), h('ol', [...x.historico].reverse().slice(0, 12).map(p => h('li', h('time.sub', hora(p.em)), ' ', p.texto))));

  function cartaoPede(x) {
    const ver = !!x.arquivo;
    return h('article.fb-pede', { class: ver ? 'com-tela' : '' }, ver ? assistir(x) : null, h('div.fb-lado',
      literal('h3', x.titulo), etiquetas(x), h('p', { class: x.estado === 'falhou' ? 'fb-erro' : '' }, x.estado === 'falhou' ? x.erro : x.pergunta),
      ver ? custo(x) : null, x.aviso ? literal('p', x.aviso, { class: 'fb-aviso' }) : null, historia(x),
      h('div.acoes', ver ? [acao('b.forte', 'Aprovar', () => agir('fabrica-aprovar', { id: x.id })), acao('b', 'Pedir mudança', () => mudanca(x)), h('a.b', { href: endereco(x, '&baixar=1') }, 'Baixar')]
        : acao('b.forte', 'Tentar de novo', () => agir('fabrica-de-novo', { id: x.id })), acao('b.lk', 'Arquivar', () => agir('fabrica-arquivar', { id: x.id })))));
  }
  const cartaoAnda = x => h('article.quadro.fb-anda', h('div.fb-topo', h('div', literal('h3', x.titulo), etiquetas(x)), x.desde ? h('time.fb-tempo', { dados: { desde: x.desde } }, duracao(x.desde)) : null), trilho(x),
    h('div.acoes', x.motor === 'bot' ? [h('a.b.p', { href: '#/conversa/bot%3Avideo' }, 'Abrir a conversa'), acao('b.p', 'Marcar como pronto', () => agir('fabrica-aprovar', { id: x.id }))] : acao('b.p', 'Pausar', () => agir('fabrica-pausar', { id: x.id }))));
  function linhaFila(x, i) {
    const pausado = x.estado === 'pausado';
    const mais = iconeBtn('pontos', 'Mais opções', b => { menu(b, [
      !pausado && { texto: 'Subir', fn: () => agir('fabrica-mover', { id: x.id, para: 'cima' }) }, !pausado && { texto: 'Descer', fn: () => agir('fabrica-mover', { id: x.id, para: 'baixo' }) },
      !x.trabalho && { texto: 'Mudar', fn: () => editar(x) }, !pausado && !x.trabalho && { texto: 'Mandar para o bot Vídeo', fn: () => agir('fabrica-mandar', { id: x.id }) },
      pausado ? { texto: 'Voltar para a fila', fn: () => agir('fabrica-retomar', { id: x.id }) } : { texto: 'Pausar', fn: () => agir('fabrica-pausar', { id: x.id }) },
      { texto: 'Arquivar', fn: () => agir('fabrica-arquivar', { id: x.id }) }]); });
    return h('li.fb-linha', { class: pausado ? 'pausada' : '' }, h('span.fb-pos', pausado ? '–' : String(i + 1)), h('div', literal('strong', x.titulo), etiquetas(x),
      x.trabalho || pausado ? h('span.sub', pausado ? 'Pausado' : ['Parou em', ' ', NOMES[x.etapa]]) : null, x.aviso ? literal('span', x.aviso, { class: 'fb-aviso' }) : null), x.nota !== undefined ? literal('span', nota(x.nota), { class: 'fb-nota', title: x.notaDe || '' }) : null, mais);
  }

  function parte(onde, titulo, itens, extra) {
    onde.hidden = !itens.length && !extra;
    trocar(onde, onde.hidden ? null : [h('div.bloco-t', h('h2', titulo, itens.length ? h('small', String(itens.length)) : null), extra), itens]);
  }
  function pintar() {
    if (!v.isConnected) return;
    // Quem está assistindo não perde o ponto do vídeo porque outra coisa andou na fila.
    const tocando = [...v.querySelectorAll('.fb video')].find(x => !x.paused && !x.ended);
    if (tocando) { tocando.addEventListener('pause', () => vivo && pintar(), { once: true }); return; }
    trocar(aviso);
    const g = grupos(dados.videos), nada = !dados.videos.length;
    const l = liga('Ligar a fábrica', dados.ligada, { disabled: !dados.trabalha });
    l.i.onchange = async () => { try { await agir('fabrica-ligar', { ligada: l.i.checked }); } catch (e) { l.i.checked = dados.ligada; recado(e.message, true); } };
    trocar(chave, h('div.quadro.fb-chave', l.e, h('p.sub', !dados.trabalha ? 'Outra janela do DarkLune roda os trabalhos. Ligue por lá.' : dados.ligada ? 'Pega o primeiro da fila, faz um por vez e para na sua conferência. Nada é publicado.' : g.fila.length ? 'Ligue para a fila começar a andar.' : 'Guarde uma ideia e ligue. O vídeo sai com roteiro, voz e animação.')));
    parte(pede, 'Precisa de você', g.pede.map(cartaoPede));
    parte(anda, 'Andando agora', g.anda.map(cartaoAnda));
    const naFila = g.fila.filter(x => x.estado === 'fila');
    parte(fila, 'Fila', g.fila.length ? [h('ol.fb-fila', [...naFila.map(linhaFila), ...g.fila.filter(x => x.estado === 'pausado').map(linhaFila)])] : [],
      naFila.some(x => x.nota !== undefined) && naFila.length > 1 ? acao('b.p', 'Ordenar pela nota', () => agir('fabrica-ordenar', {})) : nada ? h('span') : null);
    if (g.fila.length) fila.querySelector('h2 small').textContent = String(g.fila.length);
    if (nada) trocar(fila, vazio('Nenhuma ideia ainda.', 'Escreva a primeira. Pode ser só um título.', acao('b.forte', 'Nova ideia', () => editar())));
    parte(prontos, 'Prontos', g.prontos.length ? [h('div.fb-prontos', g.prontos.map(x => h('article', x.arquivo ? assistir(x) : null, literal('strong', x.titulo), etiquetas(x), h('div.acoes', x.arquivo ? [h('a.b.p', { href: endereco(x, '&baixar=1') }, 'Baixar'), h('a.b.p', { href: '#/fabrica/agenda' }, 'Agendar')] : null, acao('b.lk', 'Arquivar', () => agir('fabrica-arquivar', { id: x.id }))))))] : []);
    guardados.hidden = !dados.arquivados.length;
    trocar(guardados, h('summary', 'Arquivados', ' · ', String(dados.arquivados.length)), h('ol.fb-fila', dados.arquivados.map(x => h('li.fb-linha', h('span.fb-pos', '#', String(x.numero)), h('div', literal('strong', x.titulo), etiquetas(x)), acao('b.p', 'Trazer de volta', () => agir('fabrica-desarquivar', { id: x.id }))))));
  }
  timer = setInterval(() => { for (const el of v.querySelectorAll('[data-desde]')) el.textContent = duracao(el.dataset.desde); }, 1000);
  await atualizar();
  return { ouvir(e) { if (e.tipo === 'mudou' && e.o === 'fabrica') return atualizar(); }, reconectar: atualizar, sair() { vivo = false; clearInterval(timer); aberta?.fechar(); } };
}
