// Ideias de canais: o que foi muito acima do normal do próprio canal vira assunto nosso na fila.
import { milhar, nota } from './fabrica.js';

export const filtrar = (l, canal, tipo) => l.filter((a) => (!canal || a.canalId === canal) && (!tipo || a.tipo === tipo));

export async function canais(v, topo) {
  const n = await import('./nucleo.js');
  const { h, ler, fazer, trocar, acao, icone, campo, texto, escolha, janela, semTraduzir, vazio, recado, dia } = n;
  const literal = (tag, valor, p) => semTraduzir(() => h(tag, p || null, valor));
  const corpo = h('div.fb');
  let d = null, vivo = true, vez = 0, aberta = null, canal = '', tipo = '', todos = false;
  trocar(v, topo(n, 'canais', acao('b.forte', [icone('mais'), 'Novo canal'], adicionar)), corpo);

  async function atualizar() {
    const minha = ++vez;
    try { const r = await ler('fabrica-canais'); if (vivo && minha === vez) { d = r; pintar(); } }
    catch (e) { if (vivo && minha === vez) trocar(corpo, vazio('Não abriu.', e.message, acao('b', 'Tentar de novo', atualizar))); }
  }
  const agir = async (nome, x) => { const r = await fazer(nome, x); await atualizar(); return r; };
  function adicionar() {
    const link = texto('', { placeholder: 'youtube.com/@canal', maxlength: 300 }), erro = h('p.fb-erro', { role: 'alert' });
    aberta = janela('Novo canal', (fechar) => [campo('Endereço do canal', link, 'Só YouTube por enquanto. Lê título e visualizações, sem entrar em conta.'), erro, h('div.acoes.fim', acao('b.forte', 'Acompanhar', async () => {
      try { await agir('fabrica-canal', { link: link.value }); fechar(); } catch (e) { trocar(erro, e.message); }
    }))]);
    link.focus();
  }
  function virar(a) {
    const titulo = texto(a.titulo, { maxlength: 120 }), erro = h('p.fb-erro', { role: 'alert' });
    aberta = janela('Virar ideia nossa', (fechar) => [campo('Nosso título', titulo, 'O assunto vem de lá. Situação, falas e final o roteiro inventa.'), a.usado ? h('p.fb-aviso', 'Esse vídeo já virou ideia antes.') : null, erro, h('div.acoes.fim', acao('b.forte', 'Pôr na fila', async () => {
      try { const r = await agir('fabrica-virar-ideia', { id: a.id, titulo: titulo.value, denovo: a.usado }); fechar(); recado(r.texto); } catch (e) { trocar(erro, e.message); }
    }))]);
    titulo.select();
  }
  const conta = (c) => h('details.fb-conta', h('summary', { class: 'fb-nota' }, nota(c.nota)), h('p.sub', milhar(c.mediana), ' ', 'é o normal do canal, medido em', ' ', String(c.quantos), ' ', 'vídeos'));
  const linha = (a) => h('li.fb-linha', h('div', literal('strong', a.titulo), h('span.sub', literal('span', a.canal), ' · ', a.tipo === 'short' ? 'Short' : 'Vídeo longo', ' · ', milhar(a.views), ' ', 'visualizações'), a.novo ? h('span.sub', 'Ainda novo, sem nota') : null),
    a.conta ? conta(a.conta) : null, h('a.b.p', { href: a.link, target: '_blank', rel: 'noreferrer' }, 'Ver'), acao('b.p', a.usado ? 'Usar de novo' : 'Virar ideia', () => virar(a)));
  function pintar() {
    if (!d.canais.length) return trocar(corpo, vazio('Nenhum canal ainda.', 'Ponha um canal parecido com o seu. O DarkLune mostra o que foi muito acima do normal dele.', acao('b.forte', 'Novo canal', adicionar)));
    const tudo = filtrar(d.achados, canal, tipo), l = todos ? tudo : tudo.filter((a) => a.novo || a.conta.nota >= 2), mais = h('div');
    const filtro = (valor, opcoes, rotulo, muda) => { const e = escolha(valor, opcoes, { 'aria-label': rotulo }); e.onchange = () => { muda(e.value); pintar(); }; return e; };
    trocar(mais, l.length ? h('ol.fb-fila', l.slice(0, 60).map(linha)) : tudo.length ? h('p.sub', 'Nenhum passou do dobro do normal.') : vazio('Nada para mostrar.', d.canais.some((c) => c.videos) ? 'A nota precisa de pelo menos 10 vídeos do mesmo tipo no canal.' : 'Toque em Ler agora.'), tudo.length > l.length ? acao('b.lk', 'Mostrar todos', () => { todos = true; pintar(); }) : null);
    trocar(corpo,
      h('section.fb-secao', h('div.bloco-t', h('h2', 'Canais', h('small', String(d.canais.length))), acao('b.p', d.lendo ? 'Lendo…' : 'Ler agora', () => agir('fabrica-canais-ler', {}), { disabled: d.lendo || !d.pode || !!d.pararAte })),
        d.pararAte ? h('p.fb-aviso', 'O site pediu uma pausa. O DarkLune espera algumas horas.') : null,
        h('ol.fb-fila', d.canais.map((c) => h('li.fb-linha', h('div', literal('strong', c.nome), h('span.sub', c.lidoEm ? ['Lido', ' · ', dia(c.lidoEm), ' · ', String(c.videos), ' ', 'vídeos'] : 'Ainda não foi lido'), c.erro ? h('span.fb-erro', c.erro) : null), acao('b.lk', 'Tirar', () => agir('fabrica-canal-tirar', { id: c.id })))))),
      h('section.fb-secao', h('div.bloco-t', h('h2', 'Acima do normal'), h('div.fb-filtros', d.canais.length > 1 ? filtro(canal, [['', 'Todos os canais'], ...d.canais.map((c) => [c.id, c.nome])], 'Canal', (x) => { canal = x; }) : null, filtro(tipo, [['', 'Tudo'], ['short', 'Short'], ['longo', 'Vídeo longo']], 'Tipo', (x) => { tipo = x; }))), mais));
  }
  await atualizar();
  return { ouvir(e) { if (e.tipo === 'mudou' && e.o === 'fabrica') return atualizar(); }, reconectar: atualizar, sair() { vivo = false; aberta?.fechar(); } };
}
