// Contas do bot Tráfego (lista do DougBot, item 2). O cálculo é código, não modelo: CPA, CTR de ontem contra 7 dias,
// fadiga e o que vendeu de verdade. O bot só lê a tabela pronta e escreve o relatório; número que não veio fica
// "não lido", nunca zero nem estimado.

export interface Periodo { de: string; ate: string }

/** Uma linha por anúncio, como a Meta devolveu. Ausente = null. */
export interface LinhaDeAnuncio {
  id: string;
  nome: string;
  campanha: string | null;
  status: string | null;
  gastoBRL: number | null;
  impressoes: number | null;
  cliques: number | null;
  /** Porcentagem: 1.6 = 1,6%. */
  ctr: number | null;
  compras: number | null;
  frequencia: number | null;
}

export interface LeituraDaConta {
  periodo: Periodo;
  lidoEm: string;
  anuncios: LinhaDeAnuncio[];
}

/** Venda real (do caixa), lançada pelo Joel no arquivo de vendas: a Meta atribui, o caixa confirma. */
export interface Venda { data: string; ref: string; quantidade: number; valorBRL: number }

export interface LinhaCalculada {
  id: string;
  nome: string;
  campanha: string | null;
  status: string | null;
  gastoOntem: number | null;
  comprasOntem: number | null;
  cpaOntem: number | null;
  gasto7d: number | null;
  compras7d: number | null;
  cpa7d: number | null;
  ctrOntem: number | null;
  ctr7d: number | null;
  frequencia7d: number | null;
  /** Motivos de fadiga, se houver. */
  fadiga: string[];
}

export interface RelatorioDeTrafego {
  ontem: Periodo;
  semana: Periodo;
  lidoEm: string;
  linhas: LinhaCalculada[];
  totais: { gastoOntem: number | null; gasto7d: number | null; comprasMetaOntem: number | null; comprasMeta7d: number | null };
  vendasReais: { ontem: number; semana: number; valorOntemBRL: number; valorSemanaBRL: number } | null;
  /** CPA de empate em reais, se o Joel informou (ticket menos custos). */
  cpaEmpateBRL: number | null;
}

/** Soma só se todos vieram: um anúncio sem número deixa o total "não lido". */
const soma = (v: (number | null)[]): number | null => (v.some((x) => x === null) ? null : (v as number[]).reduce((a, b) => a + b, 0));
const div = (a: number | null, b: number | null): number | null => (a === null || b === null || b === 0 ? null : a / b);
const r2 = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);

/** Fadiga: frequência alta ou CTR de ontem bem abaixo da semana (com impressão suficiente para comparar). */
export function fadigaDe(ontem: LinhaDeAnuncio | undefined, semana: LinhaDeAnuncio): string[] {
  const motivos: string[] = [];
  if (semana.frequencia !== null && semana.frequencia >= 3) motivos.push(`frequência ${semana.frequencia.toFixed(1)} em 7 dias (3 ou mais)`);
  if (ontem?.ctr != null && semana.ctr !== null && semana.ctr > 0 && (ontem.impressoes ?? 0) >= 1000 && ontem.ctr < semana.ctr * 0.7) {
    motivos.push(`CTR de ontem ${ontem.ctr.toFixed(2)}% contra ${semana.ctr.toFixed(2)}% na semana (caiu mais de 30%)`);
  }
  return motivos;
}

export function calcular(ontem: LeituraDaConta, semana: LeituraDaConta, vendas: Venda[] | null, cpaEmpateBRL: number | null = null): RelatorioDeTrafego {
  const porId = new Map(ontem.anuncios.map((a) => [a.id, a]));
  const ids = [...new Set([...semana.anuncios.map((a) => a.id), ...ontem.anuncios.map((a) => a.id)])];
  const linhas = ids.map((id): LinhaCalculada => {
    const s = semana.anuncios.find((a) => a.id === id);
    const o = porId.get(id);
    const base = s ?? o!;
    return {
      id, nome: base.nome, campanha: base.campanha, status: o?.status ?? s?.status ?? null,
      gastoOntem: o?.gastoBRL ?? null, comprasOntem: o?.compras ?? null, cpaOntem: r2(div(o?.gastoBRL ?? null, o?.compras ?? null)),
      gasto7d: s?.gastoBRL ?? null, compras7d: s?.compras ?? null, cpa7d: r2(div(s?.gastoBRL ?? null, s?.compras ?? null)),
      ctrOntem: o?.ctr ?? null, ctr7d: s?.ctr ?? null, frequencia7d: s?.frequencia ?? null,
      fadiga: s ? fadigaDe(o, s) : [],
    };
  });
  const noPeriodo = (v: Venda, p: Periodo) => v.data >= p.de && v.data <= p.ate;
  const vendasReais = vendas === null ? null : {
    ontem: vendas.filter((v) => noPeriodo(v, ontem.periodo)).reduce((a, v) => a + v.quantidade, 0),
    semana: vendas.filter((v) => noPeriodo(v, semana.periodo)).reduce((a, v) => a + v.quantidade, 0),
    valorOntemBRL: r2(vendas.filter((v) => noPeriodo(v, ontem.periodo)).reduce((a, v) => a + v.valorBRL, 0))!,
    valorSemanaBRL: r2(vendas.filter((v) => noPeriodo(v, semana.periodo)).reduce((a, v) => a + v.valorBRL, 0))!,
  };
  return {
    ontem: ontem.periodo, semana: semana.periodo, lidoEm: ontem.lidoEm, linhas,
    totais: {
      gastoOntem: r2(soma(ontem.anuncios.map((a) => a.gastoBRL))), gasto7d: r2(soma(semana.anuncios.map((a) => a.gastoBRL))),
      comprasMetaOntem: soma(ontem.anuncios.map((a) => a.compras)), comprasMeta7d: soma(semana.anuncios.map((a) => a.compras)),
    },
    vendasReais, cpaEmpateBRL,
  };
}

const brl = (n: number | null) => (n === null ? 'não lido' : `R$ ${n.toFixed(2).replace('.', ',')}`);
const num = (n: number | null) => (n === null ? 'não lido' : String(n));
const pct = (n: number | null) => (n === null ? 'não lido' : `${n.toFixed(2).replace('.', ',')}%`);

/** A tabela que vai ao bot como dado: só números lidos ou calculados aqui, com a hora da leitura. */
export function textoDoRelatorio(r: RelatorioDeTrafego): string {
  const linhas = [
    `Leitura da conta de anúncios (Meta), lida em ${r.lidoEm}. Ontem = ${r.ontem.de}; 7 dias = ${r.semana.de} a ${r.semana.ate}.`,
    `Totais: gasto ontem ${brl(r.totais.gastoOntem)}, gasto 7 dias ${brl(r.totais.gasto7d)}, compras atribuídas pela Meta ontem ${num(r.totais.comprasMetaOntem)}, em 7 dias ${num(r.totais.comprasMeta7d)}.`,
    r.vendasReais
      ? `Vendas reais (arquivo de vendas do Joel): ontem ${r.vendasReais.ontem} (${brl(r.vendasReais.valorOntemBRL)}), 7 dias ${r.vendasReais.semana} (${brl(r.vendasReais.valorSemanaBRL)}).`
      : 'Vendas reais: não lidas (o arquivo de vendas não existe). Diga isso no relatório; a compra da Meta é atribuição, não venda confirmada.',
    r.cpaEmpateBRL !== null ? `CPA de empate informado pelo Joel: ${brl(r.cpaEmpateBRL)}.` : 'CPA de empate: não informado (sem ele, não diga se um anúncio dá lucro).',
    '',
    'Por anúncio (id | nome | status | gasto ontem | compras ontem | CPA ontem | gasto 7d | compras 7d | CPA 7d | CTR ontem | CTR 7d | frequência 7d | fadiga):',
    ...r.linhas.map((l) => [l.id, l.nome, l.status ?? 'não lido', brl(l.gastoOntem), num(l.comprasOntem), brl(l.cpaOntem), brl(l.gasto7d), num(l.compras7d), brl(l.cpa7d), pct(l.ctrOntem), pct(l.ctr7d), l.frequencia7d === null ? 'não lido' : l.frequencia7d.toFixed(1), l.fadiga.length ? l.fadiga.join('; ') : 'não'].join(' | ')),
  ];
  if (!r.linhas.length) linhas.push('(a Meta não devolveu nenhum anúncio no período)');
  return linhas.join('\n');
}

/** Arquivo de vendas: uma venda por linha "AAAA-MM-DD;referência;quantidade;valor", # é comentário. */
export function lerVendas(texto: string): Venda[] {
  const out: Venda[] = [];
  texto.split(/\r?\n/).forEach((bruta, i) => {
    const linha = bruta.trim();
    if (!linha || linha.startsWith('#') || /^data;/i.test(linha)) return;
    const [data, ref, qtd, valor] = linha.split(';').map((p) => p.trim());
    const quantidade = Number(qtd);
    const valorBRL = Number((valor ?? '').replace(/\./g, '').replace(',', '.'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data ?? '') || !ref || !Number.isInteger(quantidade) || quantidade < 0 || !Number.isFinite(valorBRL) || valorBRL < 0) {
      throw new Error(`linha ${i + 1} do arquivo de vendas fora do formato "AAAA-MM-DD;referência;quantidade;valor": ${linha.slice(0, 80)}`);
    }
    out.push({ data: data!, ref, quantidade, valorBRL });
  });
  return out;
}

/** Ontem e os 7 dias até ontem, na data local. */
export function periodosDe(agora: Date): { ontem: Periodo; semana: Periodo } {
  const dia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const o = new Date(agora); o.setDate(o.getDate() - 1);
  const s = new Date(agora); s.setDate(s.getDate() - 7);
  return { ontem: { de: dia(o), ate: dia(o) }, semana: { de: dia(s), ate: dia(o) } };
}
