// Uma Biblioteca de Anúncios de mentira, no formato que a página da Meta usa (dados num script e, ao rolar, por /graphql).
// Todas as ofertas são inventadas.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

// nome, título, texto, dias no ar, anúncios, variações por anúncio, preço na página de venda
type O = [string, string, string, number, number, number, string];
export const OFERTAS: O[] = [
  ['Orça na Obra', 'Orçamento pronto antes de sair da obra', 'Você ainda monta orçamento no papel e perde a noite?\nAplicativo para eletricista: o preço soma sozinho. Garantia de 30 dias.', 164, 4, 8, 'Por apenas R$ 97,00. Pagamento único.'],
  ['Bolo com Lucro', 'Descubra quanto cobrar no seu bolo', 'Você cobra o bolo no chute?\nPlanilha pronta para confeiteira: veja o lucro de cada encomenda e pare de ter prejuízo. Garantia.', 121, 5, 6, 'De R$ 97,00 por R$ 47,00'],
  ['Contrato Claro', 'Modelos de contrato editáveis', 'O cliente mudou o projeto e não quer pagar?\nKit digital com contratos prontos e editáveis. Pare de ter prejuízo. Garantia de 7 dias.', 96, 3, 7, 'Hoje por R$ 127,00'],
  ['Agenda da Navalha', 'Barbearia cheia sem responder mensagem', 'Cansado de parar o corte para responder cliente?\nSistema de agenda para barbearia. Teste grátis, com garantia.', 143, 6, 9, 'Assinatura: R$ 39,90 por mês'],
  ['Aula no Ponto', 'O bimestre inteiro planejado', 'Domingo de novo montando plano de aula?\n400 planos de aula prontos em PDF para professora. Garantia.', 187, 7, 10, 'Por apenas R$ 27,00'],
  ['Sono de Anjo', '', 'Seu bebê acorda toda hora?\nGuia em PDF com rotina de sono passo a passo. Garantia de 7 dias.', 58, 3, 4, 'Por R$ 37,00'],
  ['Novato Kit', 'Kit que chegou agora', 'Kit digital de atividades prontas para imprimir.', 6, 1, 1, 'Por R$ 19,90'],
];
/** As de fora: a segunda é quase a primeira, e a primeira vende por uma plataforma do Brasil. */
export const LA_FORA: O[] = [
  ['Ricette Subito', 'Ricette pronte', 'Tuo figlio non mangia le verdure? Scopri 120 ricette facili e veloci per bambini, con lista della spesa pronta da stampare.', 74, 4, 8, 'Invece di 97,00 € solo 19,90 € <a href="https://pay.cakto.com.br/abc">Compra</a>'],
  ['Mamma Facile', 'Ricette per bimbi', 'Tuo figlio non mangia le verdure? Scopri 300 ricette facili per bambini, con lista della spesa pronta da stampare.', 41, 3, 6, 'Solo 14,90 € <a href="https://buy.stripe.com/x">Compra</a>'],
];
const no = (dias: number) => Math.floor(Date.now() / 1000) - dias * 86400;
const anuncios = (base: string, l: O[]) => l.flatMap(([nome, titulo, texto, dias, n, vari], i) => Array.from({ length: n }, (_, k) => ({
  node: { collated_results: [{ ad_archive_id: String(700000000 + [...OFERTAS, ...LA_FORA].findIndex((o) => o[0] === nome) * 100 + k), page_id: String(9000 + i), collation_count: vari, start_date: no(Math.max(3, dias - k * 9)), snapshot: { page_name: nome, page_like_count: 1200, title: titulo || '{{product.name}}', body: { text: texto }, link_url: `${base}/venda/${encodeURIComponent(nome)}`.replace('127.0.0.1', `${nome.toLowerCase().replace(/[^a-z]/g, '')}.localhost`), images: [], cards: [], videos: [] } }] },
})));
const pagina = (l: object[], mais: boolean) => JSON.stringify({ data: { ad_library_main: { search_results_connection: { edges: l, page_info: { has_next_page: mais } } } } });

/** Mesmos dados da Biblioteca, sem depender de um navegador instalado. */
export function respostaDaBiblioteca(tipo: 'oficina' | 'fraca' | 'varias') {
  const curso: O = ['Afiar', 'Curso de afiação', 'Aprenda com um especialista famoso.', 45, 2, 4, ''];
  return pagina(anuncios('http://127.0.0.1', tipo === 'oficina' ? [curso] : tipo === 'fraca' ? OFERTAS.slice(-1) : OFERTAS), false);
}

export async function biblioteca() {
  const pedidos: string[] = [];
  const s = createServer((q, r) => {
    const u = new URL(q.url!, 'http://x'); const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`; const termo = u.searchParams.get('q') ?? '';
    r.setHeader('content-type', 'text/html; charset=utf-8');
    if (u.pathname.startsWith('/venda/')) { const o = [...OFERTAS, ...LA_FORA].find((x) => x[0] === decodeURIComponent(u.pathname.slice(7)))!; pedidos.push(`venda:${o[0]}`); return r.end(`<title>${o[0]}</title><h1>${o[1]}</h1><p>${o[2]}</p><p>${o[6]}</p>`); }
    if (u.pathname === '/api/graphql/') { r.setHeader('content-type', 'application/json'); return r.end(pagina(anuncios(base, OFERTAS.slice(4)), false)); }
    if (u.pathname !== '/ads/library/') { r.statusCode = 404; return r.end(); }
    if (u.searchParams.has('view_all_page_id')) return r.end('<h1>~94 resultados</h1>');
    const pais = u.searchParams.get('country') ?? 'BR'; pedidos.push(pais === 'BR' ? termo : `${pais}:${termo}`);
    if (pais === 'IT') return r.end(`<h1>Biblioteca</h1><script type="application/json">${pagina(anuncios(base, LA_FORA), false)}</script>`);
    if (/barrado/.test(termo)) return r.end('<h1>Confirme que é você</h1><p>Você precisa fazer login para continuar.</p>');
    if (/vazio/.test(termo)) return r.end('<h1>Biblioteca de Anúncios</h1><p>Nenhum anúncio corresponde. Remova ou ajuste os filtros.</p>');
    if (/tela/.test(termo)) return r.end(`<pre>Identificação da biblioteca: 555\nVeiculação iniciada em 30 de jul de 2026\n3 anúncios usam esse criativo e esse texto\nVer detalhes do anúncio\nLoja da Tela\nPatrocinado\nPlanilha pronta por R$ 29\nLOJADATELA.COM.BR\nPlanilha da Tela\nSaiba mais</pre>`);
    const cards = [...OFERTAS, ...OFERTAS, ...OFERTAS, ...OFERTAS, ...OFERTAS, ...OFERTAS, ...OFERTAS].map((o, i) => `<article><h2>${o[0]}</h2><p>${o[2]}</p><small>Anúncio inventado ${i + 1}</small></article>`).join('');
    r.end(`<title>Biblioteca de teste</title><style>body{font:16px sans-serif;margin:24px}main{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;align-content:start}article{border:1px solid #ccc;border-radius:8px;padding:14px;min-height:300px}</style><h1>Biblioteca de teste: ${termo.replace(/[<&]/g, '')}</h1><main>${cards}</main>
<script type="application/json">${pagina(anuncios(base, OFERTAS.slice(0, 4)), true)}</script><script>let f=0;addEventListener('scroll',()=>{if(!f++)fetch('/api/graphql/',{method:'POST'})})</script>`);
  });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  return { base: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, pedidos, fechar: () => new Promise((ok) => { s.closeAllConnections(); s.close(ok); }) };
}
