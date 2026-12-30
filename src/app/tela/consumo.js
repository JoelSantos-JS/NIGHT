import { h, ler, trocar, semTraduzir } from './nucleo.js';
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
    quando ? h('small', quando) : null);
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

export function consumoDasContas() {
  const corpo = h('div.consumo-grade', { 'aria-busy': 'true' },
    h('div.quadro.consumo-espera', h('p.sub', { role: 'status' }, 'Consultando suas contas…'),
      h('i', { 'aria-hidden': 'true' }), h('i', { 'aria-hidden': 'true' })));
  const aviso = h('p.sub.consumo-estado', { role: 'status' });
  const botao = h('button.b', { type: 'button', onclick: () => carregar(true) }, 'Atualizar');
  const secao = h('section.consumo-contas', h('div.gasto-cab', h('h2', 'Suas contas'), botao), aviso, corpo);
  let ocupado = false;
  let timer;
  let mostrou = false;

  async function carregar(forcar = false) {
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
      ocupado = false;
      botao.disabled = false;
      corpo.setAttribute('aria-busy', 'false');
    }
  }

  requestAnimationFrame(() => requestAnimationFrame(() => carregar()));
  return secao;
}
