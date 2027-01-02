// O elenco da fábrica: ver, criar e aposentar. O desenho é o mesmo que sai no vídeo.
const PARTES = {
  caixa: 'Quadrada', pera: 'Pera', gota: 'Gota', curto: 'Curto', topete: 'Topete', cacheado: 'Cacheado', longo: 'Longo', coque: 'Coque', careca: 'Careca',
  nenhum: 'Nenhum', oculos: 'Óculos', bigode: 'Bigode', barba: 'Barba', brinco: 'Brinco', bone: 'Boné',
};
const PELES = ['#F3CDB0', '#E3B28B', '#C98B5E', '#A86B45', '#8A5A3C', '#5A3827'];
const CABELOS = ['#1B1420', '#2A1E1A', '#6B3E26', '#B5651D', '#D9A441', '#B9B4AE'];
const ROUPAS = ['#E4572E', '#2A9D8F', '#5B5EA6', '#8E5BA6', '#3E8E6B', '#E8A24A', '#D6457A', '#3F6FB5'];
export const novo = (usadas = []) => ({ nome: '', jeito: '', tom: 0, canais: [], vozes: {}, visual: { cabeca: 'pera', cabelo: 'curto', acessorio: 'nenhum', pele: PELES[2], corCabelo: CABELOS[1], roupa: ROUPAS.find((c) => !usadas.includes(c)) || ROUPAS[0] } });
/** pm_alex vira Alex, com a letra que diz se a voz é de homem ou de mulher. */
export const nomeDaVoz = (v) => { const [a, b] = v.split('_'); return [b[0].toUpperCase() + b.slice(1), a[1] === 'f' ? 'feminina' : 'masculina']; };

export async function personagens(v, topo) {
  const n = await import('./nucleo.js'), { pessoa } = await import('./desenhos.js');
  const { h, ler, fazer, trocar, acao, icone, iconeBtn, campo, texto, area, escolha, janela, menu, semTraduzir, vazio } = n;
  const literal = (tag, valor, p) => semTraduzir(() => h(tag, p || null, valor));
  const desenho = (ficha, mais) => { const t = document.createElement('template'); t.innerHTML = pessoa(ficha, mais); return t.content.firstChild; };
  const corpo = h('div.fb');
  let d = null, vivo = true, vez = 0, aberta = null, som = null;
  trocar(v, topo(n, 'personagens', acao('b.forte', [icone('mais'), 'Novo personagem'], () => editar())), corpo);

  async function atualizar() {
    const minha = ++vez;
    try { const r = await ler('fabrica-elenco'); if (vivo && minha === vez) { d = r; pintar(); } }
    catch (e) { if (vivo && minha === vez) trocar(corpo, vazio('Não abriu.', e.message, acao('b', 'Tentar de novo', atualizar))); }
  }
  async function ouvir(id, idioma) {
    som?.pause();
    som = new Audio(`/api/casa/fabrica-voz?id=${encodeURIComponent(id)}&idioma=${idioma}&t=${Date.now()}`);
    try { await som.play(); } catch { throw new Error('A voz não saiu. Confira a voz do DarkLune neste computador.'); }
  }
  function editar(p) {
    const x = structuredClone(p || novo(d.personagens.map((q) => q.visual.roupa))), id = p?.id || 'novo';
    const palco = h('div.fb-palco'), erro = h('p.fb-erro', { role: 'alert' });
    const pinta = () => trocar(palco, desenho({ id, visual: x.visual }));
    const parte = (rotulo, k, l) => h('div.campo', h('span', rotulo), h('div.fb-quem', { role: 'group', 'aria-label': rotulo }, l.map((o) => h('button.b.p', { type: 'button', dados: { parte: k }, 'aria-pressed': String(x.visual[k] === o), onclick: (e) => {
      x.visual[k] = o; for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); pinta();
    } }, PARTES[o] || o))));
    const cores = (rotulo, k, l) => {
      const outra = h('input', { type: 'color', value: x.visual[k], 'aria-label': rotulo, oninput: () => { x.visual[k] = outra.value.toUpperCase(); pinta(); marca(); } });
      const bolas = l.map((c) => { const b = h('button.fb-cor', { type: 'button', 'aria-label': c, onclick: () => { x.visual[k] = c; outra.value = c; pinta(); marca(); } }); b.style.background = c; return b; });
      const marca = () => bolas.forEach((b, i) => b.setAttribute('aria-pressed', String(l[i] === x.visual[k])));
      marca();
      return h('div.campo', h('span', rotulo), h('div.fb-cores', bolas, outra));
    };
    const voz = (k) => escolha(x.vozes[k] || d.opcoes.vozes[k][0], d.opcoes.vozes[k].map((o) => [o, nomeDaVoz(o).join(', ')]));
    const nome = texto(x.nome, { maxlength: 30 }), jeito = area(x.jeito, { rows: 3, maxlength: 600, placeholder: 'Ex.: desconfia de tudo, fala baixo e sempre pede desconto' });
    const pt = semTraduzir(() => voz('pt')), en = semTraduzir(() => voz('en')), tom = escolha(x.tom, [[-3, 'Bem grave'], [-1.5, 'Grave'], [0, 'Normal'], [1.5, 'Agudo'], [3, 'Bem agudo']]), canais = texto(x.canais.join(', '), { maxlength: 300 });
    pinta();
    aberta = janela(p ? 'Mudar personagem' : 'Novo personagem', (fechar) => [h('div.fb-criar', palco, h('div.fb-lado',
      campo('Nome', nome), campo('Jeito', jeito, 'Como fala e o que o irrita. O roteiro segue isso.'),
      parte('Cabeça', 'cabeca', d.opcoes.cabecas), parte('Cabelo', 'cabelo', d.opcoes.cabelos), parte('Acessório', 'acessorio', d.opcoes.acessorios),
      cores('Pele', 'pele', PELES), cores('Cor do cabelo', 'corCabelo', CABELOS), cores('Roupa', 'roupa', ROUPAS),
      h('div.fb-par', campo('Voz em português', pt), campo('Voz em inglês', en)), campo('Tom da voz', tom), campo('Só nestes canais', canais, 'Separe por vírgula. Vazio vale para todos.'))),
    erro, h('div.acoes.fim', acao('b.forte', 'Salvar', async () => {
      try { await fazer('fabrica-personagem', { ...(p ? { id: p.id } : {}), nome: nome.value, jeito: jeito.value, vozes: { pt: pt.value, en: en.value }, tom: Number(tom.value), visual: x.visual, canais: canais.value.split(',') }); fechar(); await atualizar(); }
      catch (e) { trocar(erro, e.message); }
    }))], { larga: true });
    nome.focus();
  }
  const cartao = (p) => h('article.fb-pessoa', { class: p.aposentado ? 'aposentado' : '' }, h('div.fb-palco', desenho(p)), h('div.fb-nome', literal('strong', p.nome), iconeBtn('pontos', 'Mais opções', (b) => { menu(b, [
    !p.aposentado && { texto: 'Mudar', fn: () => editar(p) }, d.fala && !p.aposentado && { texto: 'Ouvir em inglês', fn: () => ouvir(p.id, 'en') },
    { texto: p.aposentado ? 'Trazer de volta' : 'Aposentar', fn: async () => { await fazer('fabrica-personagem-aposentar', { id: p.id, aposentar: !p.aposentado }); await atualizar(); } }]); })),
  literal('p', p.jeito, { class: 'sub' }), h('p.sub', p.total ? [String(p.total), ' ', p.total === 1 ? 'vídeo' : 'vídeos'] : 'Ainda não apareceu', p.canais.length ? [' · ', literal('span', p.canais.join(', '))] : null),
  d.fala && !p.aposentado ? h('div.acoes', acao('b.p', 'Ouvir a voz', () => ouvir(p.id, 'pt'))) : null);
  function pintar() {
    const vivos = d.personagens.filter((p) => !p.aposentado), fora = d.personagens.filter((p) => p.aposentado);
    trocar(corpo, h('p.sub', 'Os vídeos de conversa usam estas pessoas. Mudar alguém não mexe em vídeo pronto.'), h('div.fb-elenco', vivos.map(cartao)),
      fora.length ? h('details', h('summary', 'Aposentados', ' · ', String(fora.length)), h('div.fb-elenco', fora.map(cartao))) : null);
  }
  await atualizar();
  return { ouvir(e) { if (e.tipo === 'mudou' && e.o === 'fabrica') return atualizar(); }, reconectar: atualizar, sair() { vivo = false; som?.pause(); aberta?.fechar(); } };
}
