// O garimpo de ofertas: diz o assunto (ou nada), ele abre a Biblioteca de Anúncios no navegador do DarkLune, ao vivo, e mostra
// o que já está vendendo com a nota de quem usa, o motivo e o que quase ninguém usa.
import { h, ler, fazer, acao, trocar, cabeca, vazio, texto, escolha, varias, confirmar } from './nucleo.js';
import { app } from './app.js';
import { filtrarOfertas } from './garimpo-filtro.js';

const reais = (n, moeda = 'R$') => `${moeda} ${n.toFixed(2).replace('.', ',').replace(',00', '')}`;
const ANDANDO = ['lendo', 'paginas'];

export async function garimpo(v) {
  let d = null; let vivo = true; let aberta = null; let url = ''; let so = false;
  const assunto = texto('', { placeholder: 'alfabetização, confeiteira, plano de aula', 'aria-label': 'Assunto', maxLength: 200 });
  const buscas = escolha('8', [['8', '8 buscas, uns 8 min'], ['20', '20 buscas, uns 20 min'], ['40', '40 buscas, uns 40 min']], { 'aria-label': 'Tamanho do garimpo' });
  const onde = escolha('BR', [['BR', 'No Brasil'], ['PT,ES,IT,FR,MX,US', 'Em 6 países de uma vez']], { 'aria-label': 'Onde procurar' });
  const agora = h('div'); const gosto = h('details.quadro'); const achado = h('div'); const tela = h('img', { alt: 'A tela do garimpo, ao vivo', hidden: true });
  const pais = escolha('', [['', 'Todos os países']], { 'aria-label': 'País' });
  const lingua = escolha('', [['', 'Todas as línguas'], ...['pt', 'es', 'it', 'fr', 'de', 'en'].map((l) => [l, new Intl.DisplayNames('pt-BR', { type: 'language' }).of(l)])], { 'aria-label': 'Língua' });
  pais.onchange = lingua.onchange = () => { aberta = null; pintaAchado(); };

  const comecar = async () => { const r = await fazer('garimpo-comecar', { assunto: assunto.value, buscas: buscas.value, pais: onde.value }); await pega(); return r; };
  const conta = async () => {
    if (!(await confirmar('Entrar no Facebook?', 'Não precisa: o garimpo funciona sem conta. Entrando, a leitura passa a ser feita com a sua conta, e a Meta pode bloquear ela. Você mesmo digita a senha, e ninguém do time vê.', 'Entrar mesmo assim'))) return;
    await fazer('navegador-assumir', { bot: 'garimpo', sim: true }); await fazer('navegador-agir', { bot: 'garimpo', tipo: 'ir', url: 'https://www.facebook.com/' }).catch(() => {}); app.ir('#/navegador/garimpo');
  };
  const form = h('form.garimpar', assunto, onde, buscas, h('button.b.forte', 'Garimpar')); form.onsubmit = (e) => { e.preventDefault(); botao.click(); };
  const botao = acao('b.forte', 'Garimpar', comecar); form.lastChild.replaceWith(botao); botao.type = 'button';

  const pintaGosto = () => {
    const quadros = d.perguntas.map((q) => {
      if (q.varias) { const x = varias(d.perfil[q.id], q.opcoes); x.e.addEventListener('change', () => fazer('garimpo-perfil', { perfil: { [q.id]: x.valores() } }).then(pega)); return h('div.campo', h('span', q.titulo), x.e); }
      const s = escolha(d.perfil[q.id], q.opcoes.map(([k, n, dica]) => [k, dica ? `${n}: ${dica}` : n]), { 'aria-label': q.titulo }); s.onchange = () => fazer('garimpo-perfil', { perfil: { [q.id]: s.value } }).then(pega); return h('div.campo', h('span', q.titulo), s);
    });
    trocar(gosto, h('summary', 'O que você procura (muda a nota)'), h('div.garimpo-gosto', quadros));
  };
  const pintaAgora = () => {
    const a = d.andamento; const anda = ANDANDO.includes(a.fase); botao.disabled = anda || !d.pronto; form.hidden = anda;
    if (a.fase === 'novo' || !d.pronto) return trocar(agora, d.pronto ? '' : h('p.aviso-linha', 'Este computador não tem Edge nem Chrome. Instale um dos dois para garimpar.'));
    trocar(agora, h('section.quadro.garimpo-vivo', { class: a.fase === 'bloqueado' ? 'pede' : '' },
      h('div.garimpo-diz', h('strong', { 'aria-live': 'polite' }, anda ? a.texto : a.fase === 'fim' ? a.texto : a.texto), a.total ? h('p.sub', `${a.feitas} de ${a.total} buscas, ${a.achados} anúncios novos`) : null, anda ? h('progress', { value: a.feitas, max: a.total || 1, 'aria-label': 'Andamento do garimpo' }) : null,
        a.fase === 'bloqueado' ? h('p.sub', 'Espere um pouco antes de continuar. Se for uma verificação, abra a tela dele e resolva você: o garimpo não passa por cima.') : null,
        h('div.acoes', anda ? acao('b', 'Parar', async () => { const r = await fazer('garimpo-parar'); await pega(); return r; }) : null, !anda && a.fila.length ? acao('b', 'Continuar de onde parou', async () => { const r = await fazer('garimpo-continuar'); await pega(); return r; }) : null, h('a.b', { href: '#/navegador/garimpo' }, 'Ver a tela dele'))),
      anda ? h('a.garimpo-tela', { href: '#/navegador/garimpo', title: 'Ver a tela dele' }, tela) : null));
  };
  const detalhe = (o) => h('div.garimpo-mais', o.gancho ? h('blockquote', fora(o) ? {} : { lang: 'pt-BR' }, o.gancho) : null, h('ul.porque', o.motivos.map(([s, t]) => h('li', { class: s === '+' ? 'bom' : 'ruim' }, h('b', { 'aria-hidden': 'true' }, s === '+' ? '+' : '−'), h('span', t)))),
    o.tambemEm?.length ? h('p.sub', `Também em ${o.tambemEm.map(nomeDoPais).join(', ')}.`) : null,
    o.pistas.length ? h('div', h('p.sub', o.brasileiro ? 'Por que parece de brasileiro' : 'Pista fraca de brasileiro'), h('ul.porque', o.pistas.map((x) => h('li', h('span', x))))) : null, o.iguais.length ? h('p.sub', `Quase o mesmo texto: ${o.iguais.slice(0, 8).map((x) => `${x.nome} (${x.paises.map(nomeDoPais).join(', ')})`).join('; ')}.`) : null,
    h('div.acoes', h('a.b.p', { href: `https://www.facebook.com/ads/library/?id=${encodeURIComponent(o.anuncioId)}`, target: '_blank', rel: 'noreferrer' }, 'Ver o anúncio'), /^https?:/.test(o.link) ? h('a.b.p', { href: o.link, target: '_blank', rel: 'noreferrer' }, 'Ver a página') : null));
  const nomeDoPais = (c) => d.paises.find(([id]) => id === c)?.[1] || c; const fora = (o) => o.paises.join() !== 'BR';
  const linha = (o) => h('div.oferta', { class: o.passou ? '' : 'fraca' },
    h('button.lin', { type: 'button', 'aria-expanded': String(aberta === o.chave), onclick: () => { aberta = aberta === o.chave ? null : o.chave; pintaAchado(); } }, h('span.nota', { title: 'Nota para o que você procura, de 0 a 10' }, String(o.nota).replace('.', ',')),
      h('span.lin-t', h('strong', o.titulo || o.nome), h('span.sub', [o.titulo ? o.nome : '', o.dias === null ? '' : `${o.dias} dias no ar`, `${o.variacoes} variações`].filter(Boolean).join(', ')), fora(o) || o.iguais.length ? h('span.sub', [fora(o) ? o.paises.map(nomeDoPais).join(', ') : '', o.brasileiro ? 'parece de brasileiro' : '', o.iguais.length ? `${o.iguais.length + 1} rodando quase igual` : ''].filter(Boolean).join(' · ')) : null), h('span.preco', o.preco === null ? 'sem preço' : `${reais(o.preco, o.moeda)}${o.recorrente ? '/mês' : ''}`)),
    aberta === o.chave ? detalhe(o) : null);
  const usos = (l, n) => (l.length ? h('ul.usos', l.slice(0, 6).map((x) => h('li', h('span', x.nome), h('small', `${x.usam} de ${n} ofertas`)))) : h('p.sub', 'Nada se destacou.'));
  const pintaAchado = () => {
    if (!d.ofertas.length) return trocar(achado, d.andamento.fase === 'novo' ? vazio('Nada garimpado ainda', 'Escreva um assunto e aperte Garimpar. Sem assunto, ele procura um pouco em cada área.') : '');
    const deles = d.ofertas.filter((o) => o.brasileiro && (!pais.value || o.paises.includes(pais.value)) && (!lingua.value || o.lingua === lingua.value)).length;
    const l = filtrarOfertas(d.ofertas, pais.value, lingua.value, so);
    const boas = l.filter((o) => o.passou); const fracas = l.filter((o) => !o.passou);
    const m = so || (pais.value && pais.value !== 'BR') || (lingua.value && lingua.value !== 'pt') ? null : d.mercado;
    trocar(achado,
      h('div.chips', pais, lingua),
      m ? h('section.bloco', h('div.bloco-t', h('h2', 'O que sobra nesse mercado')), h('div.garimpo-mercado', h('div', h('h3', 'Quase ninguém usa'), usos(m.livre, m.n)), h('div', h('h3', 'Todo mundo repete'), usos(m.repetido, m.n)), h('div', h('h3', 'Preço do meio'), h('p.grande', m.precoDoMeio === null ? 'não achei' : reais(m.precoDoMeio)), h('p.sub', `${m.precosLidos} preços lidos, mensalidade em ${m.mensais}`)))) : null,
      deles || so ? h('div.chips', h('button.chip', { type: 'button', 'aria-pressed': String(so), onclick: () => { so = !so; pintaAchado(); } }, so ? 'Ver todas' : `Só as que parecem de brasileiro (${deles})`)) : null,
      h('section.bloco', h('div.bloco-t', h('h2', 'As que mais parecem vender'), h('span.sub', `${d.anuncios} anúncios lidos`)), boas.length ? h('div.lista.ofertas', boas.map(linha)) : h('p.sub', 'Nenhuma passou na prova que você pediu.'),
        h('p.sub', 'A nota é uma estimativa. Muito tempo no ar é sinal de que vende, não prova.'),
        h('div.acoes', d.radar && boas.length ? acao('b', 'Pedir ao Radar para ler as melhores', async () => { await fazer('enviar', { canal: 'bot:radar', texto: 'Leia as melhores ofertas do garimpo e me diga qual vale modelar, qual evitar e o que falta nesse mercado.' }); app.ir('#/conversa/bot%3Aradar'); }) : null, ANDANDO.includes(d.andamento.fase) ? null : acao('b.lk', 'Esvaziar', async () => { if (!(await confirmar('Esvaziar o garimpo?', 'As ofertas achadas saem da lista. O que você procura continua.', 'Esvaziar', true))) return; const r = await fazer('garimpo-limpar'); await pega(); return r; }))),
      fracas.length ? h('details.quadro.fracas', { open: !boas.length }, h('summary', `Ainda com pouca prova (${fracas.length})`), h('div.ofertas', fracas.map(linha))) : null);
  };
  const pega = async () => { d = await ler('garimpo'); if (!vivo) return; pintaAgora(); pintaAchado(); };
  trocar(v, cabeca('Garimpo', 'O que parece vender bem nos anúncios da Meta'), form, agora, gosto, achado,
    h('p.sub.garimpo-pe', 'Ele lê devagar, sem conta e sem chave. A Meta restringe leitura automática: se ela pedir pausa ou verificação, ele para e avisa. ', acao('b.lk', 'Entrar com o Facebook', conta)));
  d = await ler('garimpo');
  for (const [id, n] of d.paises) {
    pais.append(h('option', { value: id }, n));
    if (id !== 'BR') onde.append(h('option', { value: id }, n));
  }
  pintaGosto(); await pega();
  const foto = async () => { while (vivo) { if (ANDANDO.includes(d.andamento.fase) && document.visibilityState === 'visible') { const r = await fetch('/api/casa/navegador-tela?bot=garimpo', { cache: 'no-store' }).catch(() => null); if (r?.ok && vivo) { const n = URL.createObjectURL(await r.blob()); tela.src = n; tela.hidden = false; const velha = url; url = n; if (velha) setTimeout(() => URL.revokeObjectURL(velha), 500); } } await new Promise((ok) => setTimeout(ok, 1500)); } }; foto();
  return { ouvir: (e) => { if (e.tipo === 'mudou' && e.o === 'garimpo') pega().catch(() => {}); }, sair: () => { vivo = false; } };
}
