// Primeiro uso: como te chamar, o que você quer fazer e poucas perguntas. O resto o DarkLune monta.
import { h, ler, fazer, acao, texto, campo, trocar, vazio, icone } from './nucleo.js';
import { app, resumo } from './app.js';
import { idioma } from './idioma.js';

const DESENHO = { produto: 'docs', canal: 'arquivos', anuncios: 'gasto', bot: 'equipe' };

export async function comeco(v, a) {
  const e = await ler('comeco'); let nome = e.nome;
  const topo = (t, s, volta) => h('header.comeco-t', volta ? acao('b.lk', 'Voltar', () => { volta(); }) : null, h('h1', t), s ? h('p.sub', s) : null);
  const telaNome = () => {
    const i = texto(nome, { maxLength: 40, autocomplete: 'given-name' });
    const ir = async () => { nome = (await fazer('comeco-nome', { nome: i.value })).nome; await resumo(); telaEscolha(); };
    trocar(v, h('div.comeco', topo('Como você quer ser chamado?', 'O DarkLune e os bots vão usar esse nome com você.'),
      h('form', { onsubmit: (x) => { x.preventDefault(); x.currentTarget.querySelector('.forte').click(); } }, campo('Seu nome', i), h('div.acoes', acao('b.forte', 'Continuar', ir), acao('b.lk', idioma() === 'en' ? 'Português' : 'English', async () => { const n = idioma() === 'en' ? 'pt' : 'en'; localStorage.setItem('night-idioma', n); await fazer('idioma', { idioma: n }); location.reload(); }))))); i.focus();
  };
  const telaEscolha = () => {
    trocar(v, h('div.comeco', topo(nome ? `${nome}, o que você quer fazer?` : 'O que você quer fazer?', 'Escolha um. Você responde poucas perguntas e os bots começam. Dá para fazer os outros depois.'),
      h('div.trilhas', e.trilhas.map((t) => h('button.trilha', { type: 'button', onclick: () => telaPerguntas(t) }, icone(DESENHO[t.id] || 'equipe'), h('strong', t.titulo), h('span.sub', t.explica)))),
      h('div.acoes', acao('b.lk', 'Já conheço, ir para o Início', async () => { await fazer('comeco-pular'); app.ir('#/inicio'); }))));
  };
  const telaPerguntas = (t) => {
    const cs = t.perguntas.map((p) => ({ p, i: texto('', { maxLength: 1000, placeholder: p.exemplo, required: !p.opcional }) }));
    trocar(v, h('div.comeco', topo(t.titulo, t.explica, telaEscolha),
      h('div.duas', h('form.quadro', { onsubmit: (x) => { x.preventDefault(); x.currentTarget.querySelector('.forte').click(); } }, cs.map(({ p, i }) => campo(p.opcional ? `${p.rotulo} (se quiser)` : p.rotulo, i)),
        h('div.acoes', acao('b.forte', 'Começar', async () => { const r = await fazer('comecar', { trilha: t.id, respostas: Object.fromEntries(cs.map(({ p, i }) => [p.id, i.value])) }); await resumo(); app.ir(`#/conversa/${encodeURIComponent(r.canal)}`); })),
        h('p.sub', 'Os bots pesquisam e escrevem. Nada é publicado, enviado ou pago sem o seu sim.')),
      h('div.coluna', h('section.quadro', h('h2', t.passos.length > 1 ? `Os ${t.passos.length} passos` : 'O que acontece'), h('ol.passos-l', t.passos.map((p) => h('li', h('strong', p.titulo), h('span.sub', p.explica))))),
        h('section.quadro', h('h2', 'Palavras que vão aparecer'), h('dl.palavras', t.palavras.map(([k, d]) => [h('dt', k), h('dd', d)]))))))); cs[0].i.focus();
  };
  if (!e.trilhas.length) { trocar(v, vazio('Nenhum caminho pronto.', 'A equipe está sem os bots que fazem isso. Veja em Equipe.', h('a.b', { href: '#/equipe' }, 'Abrir Equipe'))); return; }
  const t = e.trilhas.find((x) => x.id === a[0]);
  if (!nome) telaNome(); else if (t) telaPerguntas(t); else telaEscolha();
}

/** A barra do projeto dentro do grupo: em que passo está e o botão do próximo. */
export async function barraDoProjeto(em, canal, depois) {
  const p = await ler('projeto', { canal: canal.id });
  if (!p) { trocar(em); return; }
  const trabalhando = app.resumo.vivos.some((x) => !x.frente && canal.bots.includes(x.bot));
  trocar(em, h('div.projeto', h('div.projeto-t', h('span.olho', p.proximo ? `Passo ${p.feitos + 1} de ${p.total}` : `${p.total} de ${p.total} passos`), h('strong', p.proximo ? p.proximo.titulo : 'Você passou por todos os passos.'),
    h('span.sub', p.proximo ? (trabalhando ? 'Espere o bot terminar e leia a resposta. Se algo não ficou bom, peça a mudança antes de seguir.' : p.proximo.explica) : 'Continue conversando com os bots, ou comece outro projeto no Início.')),
  h('div.acoes', p.proximo ? [acao('b.lk', 'Pular', async () => { await fazer('projeto-proximo', { canal: canal.id, pular: true }); depois(); }), acao('b.forte', 'Fazer este passo', async () => { await fazer('projeto-proximo', { canal: canal.id }); depois(); }, { disabled: trabalhando })] : acao('b', 'Tirar esta barra', async () => { await fazer('projeto-fechar', { canal: canal.id }); depois(); }))));
}
