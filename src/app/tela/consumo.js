import { h, ler, trocar, semTraduzir, nomeDe, quando, escolha } from './nucleo.js';
import { traduzir } from './idioma.js';
import { marca } from './marcas.js';

const local = () => traduzir('Hoje') === 'Today' ? 'en-US' : 'pt-BR';
const numero = (n) => new Intl.NumberFormat(local()).format(n);
const percentual = (n) => new Intl.NumberFormat(local(), { maximumFractionDigits: 1 }).format(n);
const dinheiro = (n, moeda) => new Intl.NumberFormat(local(), { style: 'currency', currency: moeda }).format(n);
const original = (tag, texto) => semTraduzir(() => h(tag, texto));

function volta(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  const agora = new Date();
  if (!Number.isFinite(d.getTime()) || d <= agora) return null;

  const hora = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === agora.toDateString()) return `volta às ${hora}`;

  const semana = new Date(agora);
  semana.setDate(semana.getDate() + 7);
  const dia = d < semana
    ? d.toLocaleDateString(local(), { weekday: 'long' }).replace('-feira', '')
    : d.toLocaleDateString(local(), { day: 'numeric', month: 'short' });
  return `volta ${dia}, ${hora}`;
}

function rotulo(j) {
  if (j.nome === 'sessao') return '5 horas';
  if (j.nome === 'semana') return j.rotulo ? `Semana · ${j.rotulo}` : 'Semana';
  if (j.rotulo) return j.rotulo;
  if (j.minutos && j.minutos % 60 === 0) return `${j.minutos / 60} h`;
  return j.minutos ? `${j.minutos} min` : 'Limite do plano';
}

function barra(nome, usado, reset) {
  const n = Math.min(100, Math.max(0, usado));
  const cor = n >= 90 ? 'alto' : n >= 75 ? 'atencao' : 'normal';
  const quando = volta(reset);
  return h(`div.consumo-janela.${cor}`,
    h('div.consumo-linha', h('span', nome), h('b', `${percentual(n)}%`)),
    h('div.medida', {
      role: 'progressbar', 'aria-label': nome,
      'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(n),
    }, h('i', { style: { width: `${n}%` } })),
    h('small', 'Resta', ' ', percentual(100 - n), '%', quando && [' · ', quando]));
}

function tokens(t) {
  if (!t) return null;
  const onde = t.onde === 'computador' ? 'Tokens neste computador' : 'Tokens da conta';
  if (t.contando && t.semTotais) return h('div.consumo-tokens', h('small', onde), h('p.sub', { role: 'status' }, 'Contando os tokens…'));
  return h('div.consumo-tokens', h('small', onde),
    h('dl.consumo-dias', [['Hoje', t.hoje], ['7 dias', t.semana], ['30 dias', t.mes]].map(([nome, n]) =>
      h('div', h('dt', nome), h('dd', numero(n))))));
}

function cartao(c) {
  const e = c.extra;
  const s = c.saldo;
  const cr = c.creditos;
  const usados = cr?.usado;
  const conta = c.id === 'chatgpt-voz' ? h('small', 'Conta da voz') : c.conta === 'Padrão do computador'
    ? h('small', c.conta) : c.conta ? original('small', c.conta) : null;

  return h('article.quadro.consumo-conta',
    h('header.consumo-nome', marca({ id: c.servico, nome: c.nome }),
      h('div.lin-t', original('strong', c.nome), conta),
      c.plano ? h('span.selo', `Plano ${c.plano}`) : null),
    c.janelas.map((j) => barra(rotulo(j), j.usado, j.volta)),
    c.minutosDeVoz ? h('small', `Tempo estimado de ligação · ${c.minutosDeVoz} min`) : null,
    tokens(c.tokens),
    cr ? h('div.consumo-creditos',
      cr.limite > 0 ? barra('Caracteres', 100 * usados / cr.limite, cr.volta) : null,
      h('p.sub', `${numero(usados)} de ${numero(cr.limite)} caracteres`)) : null,
    s ? h('div.consumo-linha', h('span', 'Saldo'), h('b', dinheiro(s.valor, s.moeda))) : null,
    e ? h('div.consumo-extra',
      h('div.consumo-linha', h('strong', 'Uso extra'),
        h('b', e.limite === null ? dinheiro(e.usado, e.moeda) : `${dinheiro(e.usado, e.moeda)} de ${dinheiro(e.limite, e.moeda)}`)),
      h('small', 'Esse valor é cobrado além do plano.')) : null,
    c.erro ? h('p.consumo-aviso', c.erro) : null);
}

const periodo = nome => rotulo({ nome });
const parcela = p => h('small', original('span', p.conta), ' · ', periodo(p.janela), ' ≈ ', p.parte < 0.05 ? '<' + percentual(0.1) : percentual(p.parte), '%');

const consultasSemanais = new Map();
function semana() {
  const lista = h('div.lista');
  const filtro = escolha('todos', [['todos', 'Todos'], ['pedidos', 'Pedidos'], ['rotinas', 'Rotinas']], { 'aria-label': 'Filtrar gastos',
    onchange: () => atualizar().catch(e => trocar(lista, h('p.erro', e.message))) });
  const secao = h('section.gasto-sec', { hidden: true },
    h('div.gasto-cab', h('h2', 'Mais gastos em 7 dias'), filtro),
    h('p.sub', 'O percentual é uma estimativa. Dividimos o uso informado pela conta entre os tokens novos medidos aqui em cada período. O uso fora daqui pode mudar a conta.'), lista);
  async function atualizar() {
    const tipo = filtro.value;
    if (!consultasSemanais.has(tipo)) consultasSemanais.set(tipo, ler('gasto-semana', { filtro: tipo }).finally(() => consultasSemanais.delete(tipo)));
    const { maiores: linhas } = await consultasSemanais.get(tipo);
    if (tipo !== filtro.value) return;
    secao.hidden = tipo === 'todos' && !linhas.length;
    const linha = g => h('div.lin.gasto-pedido',
      h('div.lin-t', h('strong', g.rotina ? 'Rotina' : 'Pedido', ' · ', nomeDe(g.bot)),
        original('span.sub', g.texto), h('small', quando(g.em))),
      h('div.dir-g', h('b', numero(g.tokens), ' tokens'), g.parcelas.length ? g.parcelas.map(parcela) : h('small', 'Sem estimativa do plano')));
    trocar(lista, linhas.length ? [linhas.slice(0, 5).map(linha), linhas.length > 5 &&
      h('details', h('summary', 'Ver todos'), linhas.slice(5).map(linha))] : h('p.sub', 'Nada medido nesse período.'));
  }
  return { secao, atualizar };
}

export function avisoDoPlano(ta, bot, fio) {
  const aviso = h('div.aviso-plano', { role: 'status' });
  let proxima = 0, timer;
  const ver = async () => {
    if (Date.now() < proxima) return;
    proxima = Date.now() + 60000;
    try {
      const { aviso: p } = await ler('gasto-semana', { bot, fio });
      if (!aviso.isConnected) return;
      clearTimeout(timer);
      trocar(aviso, p && [h('strong', 'Um pedido pesado pode passar do limite.'), ' ', periodo(p.janela), ' · ',
        'Resta', ' ', percentual(p.resta), '%. ', 'Pedidos maiores deste bot usaram cerca de', ' ', percentual(p.parte), '%. ', volta(p.volta)]);
      if (p) timer = setTimeout(() => { trocar(aviso); proxima = 0; }, Math.max(0, Math.min(60000, Date.parse(p.volta) - Date.now())));
    } catch { trocar(aviso); }
  };
  ta.addEventListener('focus', ver);
  ta.addEventListener('input', ver);
  return aviso;
}

export function consumoDasContas() {
  const corpo = h('div.consumo-grade', { 'aria-busy': 'true' },
    h('div.quadro.consumo-espera', h('p.sub', { role: 'status' }, 'Consultando suas contas…'),
      h('i', { 'aria-hidden': 'true' }), h('i', { 'aria-hidden': 'true' })));
  const aviso = h('p.sub.consumo-estado', { role: 'status' });
  const botao = h('button.b', { type: 'button', onclick: () => carregar(true) }, 'Atualizar');
  const ranking = semana();
  const secao = h('section.consumo-contas', h('div.gasto-cab', h('h2', 'Suas contas'), botao), aviso, corpo, ranking.secao);
  let ocupado = false;
  let timer;
  let mostrou = false;

  let proxima;
  async function atualizarSemana() {
    clearTimeout(proxima);
    if (!secao.isConnected) return;
    if (document.visibilityState === 'visible') {
      try { await ranking.atualizar(); } catch { ranking.secao.hidden = true; }
    }
    clearTimeout(proxima);
    if (secao.isConnected) proxima = setTimeout(atualizarSemana, 60000);
  }

  async function carregar(forcar = false, abriu = false) {
    if (ocupado || !secao.isConnected) return;
    clearTimeout(timer);
    ocupado = true;
    botao.disabled = true;
    corpo.setAttribute('aria-busy', 'true');
    if (forcar) trocar(aviso, 'Atualizando…');

    try {
      const lista = await ler('consumo', forcar ? { atualizar: 1 } : {});
      if (!secao.isConnected) return;
      if (!Array.isArray(lista)) throw new Error();
      const contando = lista.some((c) => c.tokens?.contando);
      if (lista.some((c) => c.tokens?.contando && !c.tokens.semTotais)) trocar(aviso, 'Atualizando…');
      else trocar(aviso);
      trocar(corpo, lista.length ? lista.map(cartao)
        : h('div.quadro.consumo-vazio', h('p.sub', 'Conecte uma conta para ver o consumo.'),
          h('a', { href: '#/ajustes' }, 'Abrir Ajustes')));
      mostrou = true;

      const resets = lista.flatMap((c) => [...c.janelas.map((j) => j.volta), c.creditos?.volta])
        .filter(Boolean).map((x) => Date.parse(x) - Date.now()).filter(Number.isFinite);
      const espera = Math.min(contando ? 3000 : 300000, ...resets.map((n) => Math.max(3000, n + 250)));
      // Cada leitura abre a CLI da conta: com a aba escondida, espera a pessoa voltar.
      const deNovo = () => { if (document.visibilityState === 'visible') carregar(); else if (secao.isConnected) timer = setTimeout(deNovo, 5000); };
      timer = setTimeout(deNovo, espera);
    } catch {
      if (!secao.isConnected) return;
      if (!mostrou) trocar(corpo);
      trocar(aviso, 'Não consegui consultar as contas. Tente atualizar.');
    } finally {
      if (forcar || abriu) void atualizarSemana();
      ocupado = false;
      botao.disabled = false;
      corpo.setAttribute('aria-busy', 'false');
    }
  }

  requestAnimationFrame(() => requestAnimationFrame(() => carregar(false, true)));
  return secao;
}
