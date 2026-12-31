// O motor pontua e separa as ofertas. A tela só filtra os grupos e mostra a conta.
import { h, naVista, ler, fazer, acao, trocar, cabeca, vazio, texto, escolha, varias, confirmar, icone, semTraduzir, recado } from './nucleo.js';
import { app } from './app.js';
import { filtrarOfertas, lotesDeCartoes, nichosDe, primeiras } from './garimpo-filtro.js';
import { abrirOferta, cartao, reais } from './garimpo-cartao.js';
import { idioma } from './idioma.js';

const ANDANDO = ['lendo', 'paginas'];

export async function garimpo(v) {
  let d = null; let vivo = true; let aberta = null; let url = ''; let so = false;
  const assunto = texto('', { placeholder: 'Assunto ou frase de venda', 'aria-label': 'Assunto', maxLength: 200 });
  const buscas = escolha('8', [['8', '8 buscas, uns 8 min'], ['20', '20 buscas, uns 20 min'], ['40', '40 buscas, uns 40 min']], { 'aria-label': 'Tamanho do garimpo' });
  const onde = escolha('BR', [['BR', 'No Brasil'], ['PT,ES,IT,FR,MX,US', 'Em 6 países']], { 'aria-label': 'Onde procurar' });
  const agora = h('div'); const gosto = h('details.quadro'); const achado = h('div.garimpo-achados'); const tela = h('img', { alt: 'A tela do garimpo, ao vivo', width: 300, height: 188, hidden: true });
  const pais = escolha('', [], { 'aria-label': 'País' });
  const lingua = escolha('', [], { 'aria-label': 'Língua' });
  const nicho = escolha('', [], { 'aria-label': 'Nicho' });
  const ordem = escolha('nota', [['nota', 'Ordenar por nota'], ['dias', 'Dias no ar'], ['ativos', 'Anúncios ativos'], ['preco', 'Menor preço'], ['gosto', 'Combina com você']], { 'aria-label': 'Ordenar por' });
  const procura = texto('', { type: 'search', placeholder: 'Filtrar por palavra', 'aria-label': 'Procurar nas ofertas lidas' });
  const atalhos = h('div.chips.garimpo-atalhos');
  const filtros = h('div.garimpo-filtros', { hidden: true }, h('div.filtros', nicho, ordem, h('div.garimpo-local', icone('busca'), procura), pais, lingua), atalhos);
  let limites = {}, restoAberto = false;
  const atualizarFiltro = () => { limites = {}; restoAberto = false; return pintaAchado().catch(e => recado(e.message, true)); };
  pais.onchange = lingua.onchange = nicho.onchange = ordem.onchange = procura.oninput = atualizarFiltro;

  const comecar = async () => { const r = await fazer('garimpo-comecar', { assunto: assunto.value, buscas: buscas.value, pais: onde.value }); await pega(); return r; };
  const conta = async () => {
    if (!(await confirmar('Entrar no Facebook?', 'Não precisa: o garimpo funciona sem conta. Entrando, a leitura passa a ser feita com a sua conta, e a Meta pode bloquear ela. Você mesmo digita a senha, e ninguém do time vê.', 'Entrar mesmo assim'))) return;
    await fazer('navegador-assumir', { bot: 'garimpo', sim: true }); await fazer('navegador-agir', { bot: 'garimpo', tipo: 'ir', url: 'https://www.facebook.com/' }).catch(() => {}); app.ir('#/navegador/garimpo');
  };
  const botao = acao('b.forte', 'Garimpar', comecar);
  const form = h('form.garimpar', assunto, onde, buscas, botao);
  form.onsubmit = (e) => { e.preventDefault(); botao.click(); };

  const pintaGosto = () => {
    const quadros = d.perguntas.map((q) => {
      if (q.varias) { const x = varias(d.perfil[q.id], q.opcoes); x.e.addEventListener('change', () => fazer('garimpo-perfil', { perfil: { [q.id]: x.valores() } }).then(pega)); return h('div.campo', h('span', q.titulo), x.e); }
      const s = escolha(d.perfil[q.id], q.opcoes.map(([k, n, dica]) => [k, dica ? `${n}: ${dica}` : n]), { 'aria-label': q.titulo }); s.onchange = () => fazer('garimpo-perfil', { perfil: { [q.id]: s.value } }).then(pega); return h('div.campo', h('span', q.titulo), s);
    });
    trocar(gosto, h('summary', 'O que você procura'), h('p.sub', 'Suas escolhas mudam a nota “Combina com você”.'), h('div.garimpo-gosto', quadros));
  };
  const pintaAgora = () => {
    const a = d.andamento; const anda = ANDANDO.includes(a.fase); botao.disabled = anda || !d.pronto; form.hidden = anda;
    if (a.fase === 'novo' || !d.pronto) return trocar(agora, d.pronto ? '' : h('p.aviso-linha', 'Este computador não tem Edge nem Chrome. Instale um dos dois para garimpar.'));
    const rodado = a.total ? h('span.sub', `${a.feitas} de ${a.total} buscas, ${a.achados} anúncios novos`) : null;
    const ver = h('a.b.lk', { href: '#/navegador/garimpo' }, 'Ver a tela dele');
    if (a.fase === 'fim' && !a.fila.length) return trocar(agora, h('div.garimpo-resumo', h('div', h('strong', a.texto), rodado), ver));
    trocar(agora, h('section.quadro.garimpo-vivo', { class: a.fase === 'bloqueado' ? 'pede' : '' },
      h('div.garimpo-diz', h('strong', { 'aria-live': 'polite' }, a.texto), rodado, anda ? h('progress', { value: a.feitas, max: a.total || 1, 'aria-label': 'Andamento do garimpo' }) : null,
        a.fase === 'bloqueado' ? h('p.sub', 'Espere um pouco antes de continuar. Se for uma verificação, abra a tela dele e resolva você: o garimpo não passa por cima.') : null,
        h('div.acoes', anda ? acao('b', 'Parar', async () => { const r = await fazer('garimpo-parar'); await pega(); return r; }) : null, !anda && (a.fila.length || a.feitas && ['bloqueado', 'erro', 'parado'].includes(a.fase)) ? acao('b', 'Continuar de onde parou', async () => { const r = await fazer('garimpo-continuar'); await pega(); return r; }) : null, ver)),
      anda ? h('a.garimpo-tela', { href: '#/navegador/garimpo', title: 'Ver a tela dele' }, tela) : null));
  };
  const nomeDoPais = (c) => d.paises.find(([id]) => id === c)?.[1] || c;
  const palavras = h('details.quadro.garimpo-palavras');
  const pintaPalavras = () => {
    palavras.hidden = !d.palavras.length;
    const nomes = new Map(d.ofertas.filter(o => o.titulo || o.nome).map(o => [o.chave, (o.titulo || o.nome).normalize('NFKC')]));
    trocar(palavras, h('summary', `Palavras de busca (${d.palavras.length})`),
      h('p.sub', 'Sem assunto, ele busca frases de venda e dá prioridade às palavras fixadas. A releitura espera 24 horas. Depois de duas buscas sem oferta boa, a palavra descansa 30 dias, salvo se estiver fixada.'),
      d.palavras.map(p => {
        const mudar = (nome, ac) => acao('b.p', nome, async () => { await fazer('garimpo-palavra', { busca: p.busca, acao: ac }); await pega(); });
        const origem = p.origem;
        return h('div.lin',
          h('div.lin-t',
            semTraduzir(() => h('strong', p.termo)), h('span.sub', nomeDoPais(p.pais), ' · ', p.boas === 1 ? '1 oferta boa' : `${p.boas} ofertas boas`),
            h('span.sub', origem ? `Veio de “${origem.de}” → ${nomes.get(origem.oferta) || origem.oferta}` : p.fonte === 'assunto' ? 'Assunto da busca' : p.fonte === 'lista' ? 'Lista inicial' : 'Origem desconhecida'),
            p.tirada ? h('span', 'Retirada') : p.fixada ? h('span', 'Fixada') : p.descanso ? h('span', `Descansa até ${new Date(p.descanso).toLocaleDateString()}`) : p.vezes === 0 ? h('span', 'Ainda não lida') : null),
          h('div.acoes', p.fixada || p.tirada ? mudar('Voltar', 'voltar') : mudar('Fixar', 'fixar'), p.tirada ? null : mudar('Tirar', 'tirar')));
      }));
  };
  const botoes = new Map(), maisPorGrupo = new Map();
  const guia = h('details.garimpo-guia');
  let visiveis = [], destaques = [];
  const listaDe = o => o.serve ? o.lista : 'resto';
  const abrir = o => {
    // A rodada pode reordenar o mural. A janela segue na ordem em que foi aberta.
    const lista = visiveis.filter(x => restoAberto || listaDe(x) !== 'resto' || x === o);
    aberta = abrirOferta(o, lista, nomeDoPais, chave => {
      aberta = null;
      if (!vivo) return;
      const focar = () => (botoes.get(chave) || botoes.get(o.chave) || procura).focus();
      if (!botoes.has(chave) || !restoAberto && visiveis.some(x => x.chave === chave && listaDe(x) === 'resto')) pintaAchado(chave, focar).catch(e => recado(e.message, true));
      else focar();
    });
  };
  const separar = (lista, ofertas, foco) => {
    const l = ofertas.filter(o => listaDe(o) === lista);
    const resto = lista === 'resto';
    const alvo = foco ? l.findIndex(o => o.chave === foco) : -1;
    if (alvo >= 0) {
      // Além do cartão em foco, primeiras() reserva uma vaga por outro país.
      limites[lista] = Math.max(limites[lista] || 60, alvo + new Set(l.map(o => o.paises[0])).size);
      if (resto) restoAberto = true;
    }
    const limite = limites[lista] || 60;
    return { lista, l, resto, limite, mostrar: primeiras(l, limite) };
  };
  const grupo = ({ lista, l, resto, limite, mostrar }, nome) => {
    const itens = mostrar.map(o => {
      visiveis.push(o);
      const b = cartao(o, abrir);
      botoes.set(o.chave, b);
      return b;
    });
    const mais = l.length > limite ? h('button.b.p', { type: 'button', onclick: () => {
      const proxima = l.find(o => !botoes.has(o.chave));
      limites[lista] = limite + 60;
      return pintaAchado(null, () => botoes.get(proxima.chave)?.focus()).catch(e => recado(e.message, true));
    } }, `Ver mais ${Math.min(60, l.length - limite)}`) : null;
    if (mais) maisPorGrupo.set(lista, mais);
    if (resto) return l.length ? h('details.quadro', { open: restoAberto, ontoggle: e => { restoAberto = e.currentTarget.open; } },
      h('summary', `Outras ofertas (${l.length})`), h('div', itens), mais) : null;
    return h('section.bloco', h('div.bloco-t', h('h2', nome), h('span.sub', String(l.length)), lista === 'principal' ? guia : null),
      l.length ? h('div.garimpo-mural', itens) : h('p.sub', 'Nenhuma oferta neste grupo.'), mais);
  };
  const usos = (l, n) => (l.length ? h('ul.usos', l.slice(0, 6).map((x) => h('li', h('span', x.nome), h('small', `${x.usam} de ${n} ofertas`)))) : h('p.sub', 'Nada se destacou.'));
  let pintura = 0, leitura = 0;
  const pintaAchado = async (foco, pronto) => {
    const vez = ++pintura;
    let ofertas = d.ofertas, busca = procura.value.trim();
    if (busca && d.parcial) {
      const achou = new Set(await ler('garimpo-busca', { busca }));
      if (!vivo || vez !== pintura) return;
      ofertas = ofertas.filter(o => achou.has(o.chave));
      busca = '';
    }
    const todas = filtrarOfertas(ofertas, pais.value, lingua.value, false, nicho.value, busca, ordem.value);
    const deles = todas.filter(o => o.brasileiro);
    const l = so ? deles : todas;
    const grupos = ['principal', 'nicho', 'resto'].map(nome => separar(nome, l, foco));
    const janela = aberta;
    const exibir = new Set([...grupos.flatMap(g => g.mostrar.map(o => o.chave)), ...janela?.chaves() ?? []]);
    const faltam = new Map(d.ofertas.filter(o => !o.conta && exibir.has(o.chave)).map(o => [o.chave, o]));
    for (const lote of lotesDeCartoes(faltam.keys())) {
      const itens = await ler('garimpo-cartoes', { chaves: JSON.stringify(lote) });
      if (!vivo || vez !== pintura) return;
      if (itens.length !== lote.length) return pega(); // saiu uma oferta no meio da leitura
      for (const o of itens) Object.assign(faltam.get(o.chave), o);
    }
    if (aberta && aberta !== janela) return pintaAchado(foco, pronto);
    botoes.clear(); maisPorGrupo.clear(); visiveis = [];
    for (const b of destaques) b.ariaPressed = String(b.value === nicho.value);
    filtros.hidden = !d.ofertas.length;
    if (!d.ofertas.length) {
      aberta?.fechar();
      return trocar(achado, d.andamento.fase === 'novo' ? vazio('Nada garimpado ainda', 'Escreva um assunto e aperte Garimpar. Sem assunto, ele busca frases de venda como “acesso vitalício” e “apenas R$ 47”.') : '');
    }
    const m = so || nicho.value || procura.value.trim() || (pais.value && pais.value !== 'BR') || (lingua.value && lingua.value !== 'pt') ? null : d.mercado;
    trocar(achado,
      deles.length || so ? h('div.chips', h('button.chip', { type: 'button', 'aria-pressed': String(so), onclick: () => { so = !so; atualizarFiltro(); } }, so ? 'Ver todas' : `Só as que parecem de brasileiro (${deles.length})`)) : null,
      grupo(grupos[0], 'Nota 6 ou mais'), grupo(grupos[1], 'Nicho pequeno, há mais de 30 dias no ar'),
      grupo(grupos[2], ''),
      h('div.acoes', d.radar && l.some(o => o.lista !== 'resto') ? acao('b', 'Pedir ao Radar para ler as melhores', async () => { await fazer('enviar', { canal: 'bot:radar', texto: 'Leia as melhores ofertas do garimpo e me diga qual vale modelar, qual evitar e o que falta nesse mercado.' }); app.ir('#/conversa/bot%3Aradar'); }) : null, ANDANDO.includes(d.andamento.fase) ? null : acao('b.lk', 'Esvaziar', async () => { if (!(await confirmar('Esvaziar o garimpo?', 'As ofertas e as palavras serão apagadas. Seu perfil continua.', 'Esvaziar', true))) return; const r = await fazer('garimpo-limpar'); await pega(); return r; })),
      m ? h('section.bloco', h('div.bloco-t', h('h2', 'O que sobra nesse mercado')), h('div.garimpo-mercado', h('div', h('h3', 'Quase ninguém usa'), usos(m.livre, m.n)), h('div', h('h3', 'Todo mundo repete'), usos(m.repetido, m.n)), h('div', h('h3', 'Preço do meio'), h('p.grande', m.precoDoMeio === null ? 'não achei' : reais(m.precoDoMeio)), h('p.sub', `${m.precosLidos} preços lidos, mensalidade em ${m.mensais}`)))) : null);
    aberta?.atualizar(d.ofertas);
    pronto?.();
  };
  const opcoes = (campo, todas, itens, oculto = itens.length < 2) => {
    const atual = campo.value;
    campo.hidden = oculto;
    const opcao = ([id, nome]) => h('option', { value: id, selected: !campo.hidden && id === atual }, nome);
    trocar(campo, h('option', { value: '' }, todas), campo === nicho ? semTraduzir(() => itens.map(opcao)) : itens.map(opcao));
  };
  const linguas = new Intl.DisplayNames(idioma(), { type: 'language' });
  const pintar = () => {
    const ativo = document.activeElement;
    const chave = [...botoes].find(([, b]) => b === ativo)?.[0];
    const lista = [...maisPorGrupo].find(([, b]) => b === ativo)?.[0];
    const atalho = destaques.includes(ativo) ? ativo.value : null;
    const paises = new Set(d.ofertas.flatMap(o => o.paises).filter(Boolean));
    const idiomas = new Set(d.ofertas.map(o => o.lingua || ''));
    opcoes(pais, 'Todos os países', d.paises.filter(([id]) => paises.has(id)));
    opcoes(lingua, 'Todas as línguas', [...idiomas].filter(Boolean).sort().map(id => [id, linguas.of(id)]), idiomas.size < 2);
    const nomes = nichosDe(d.ofertas);
    opcoes(nicho, 'Todos os nichos', nomes.map(([n, total]) => [n, `${n.normalize('NFKC')} (${total})`]), false);
    destaques = nomes.slice(0, 4).map(([n, total]) => semTraduzir(() => h('button.chip', { type: 'button', value: n, title: n,
      onclick: () => { nicho.value = nicho.value === n ? '' : n; atualizarFiltro(); } }, h('span.uma', n.normalize('NFKC')), h('small', total))));
    trocar(atalhos, destaques);
    trocar(guia, h('summary', h('span', `${d.anuncios} anúncios lidos`, ' · '), 'Como ler a nota'),
      h('p.sub', 'Os traços mostram os pontos por anúncios ativos, dias no ar, concorrentes no nicho, preço e se o produto cabe em PDF. O sinal + indica que pode haver mais anúncios.'));
    pintaAgora(); pintaPalavras();
    return pintaAchado(chave, () => {
      const foco = botoes.get(chave) || maisPorGrupo.get(lista) || destaques.find(b => b.value === atalho);
      foco?.focus({ preventScroll: true });
    });
  };
  const pega = async () => {
    const vez = ++leitura, dados = await ler('garimpo');
    if (!vivo || vez !== leitura) return;
    d = dados;
    return pintar();
  };
  trocar(v, cabeca('Garimpo', 'O que parece vender bem nos anúncios da Meta'), form, agora, h('div.garimpo-opcoes', gosto, palavras), filtros, achado,
    h('p.sub.garimpo-pe', 'Ele lê devagar, sem conta e sem chave. A Meta restringe leitura automática: se ela pedir pausa ou verificação, ele para e avisa. ', acao('b.lk', 'Entrar com o Facebook', conta)));
  d = await ler('garimpo');
  for (const [id, n] of d.paises) {
    if (id !== 'BR') onde.append(h('option', { value: id }, n));
  }
  pintaGosto(); await pintar();
  const foto = async () => { while (vivo) { if (ANDANDO.includes(d.andamento.fase) && document.visibilityState === 'visible' && naVista(tela.parentElement)) { const r = await fetch('/api/casa/navegador-tela?bot=garimpo', { cache: 'no-store' }).catch(() => null); if (r?.ok && vivo) { const n = URL.createObjectURL(await r.blob()); tela.src = n; tela.hidden = false; const velha = url; url = n; if (velha) setTimeout(() => URL.revokeObjectURL(velha), 500); } } await new Promise((ok) => setTimeout(ok, 1500)); } }; foto();
  return { ouvir: (e) => { if (e.tipo === 'mudou' && e.o === 'garimpo') return pega().catch(() => {}); }, sair: () => { vivo = false; aberta?.fechar(); } };
}
