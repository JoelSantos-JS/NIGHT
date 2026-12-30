// O garimpo: abre a Biblioteca de Anúncios da Meta no navegador do DarkLune (a tela aparece ao vivo), uma busca por vez e
// com pausa, junta as ofertas e abre a página de venda das melhores para achar o preço. Sem API, sem chave e sem conta.
//
// Trava: pediram login, verificação ou pausa, ele para e avisa. Não troca de conta, de perfil nem de rede, não resolve
// verificação e não volta sozinho. Quem decide continuar é a pessoa, e entrar no Facebook é escolha dela.
import { setTimeout as esperar } from 'node:timers/promises';
import { Acervo } from './acervo.ts';
import type { Page } from 'playwright-core';
import { Navegacao, type Visitas } from './navegacao.ts';
import { abreBusca, juntaBusca, PAISES } from './fora.ts';
import { bloqueou, totalDaPagina, type Anuncio } from './ler.ts';
import { chavePagina, limpar, mercado, ofertas, PADRAO, porPais, type Oferta, type PaginaLida, type Perfil } from './nota.ts';
import { listar, marcar, montarFila, propor, recontar, recuperar, registrar, type Memoria } from './palavras.ts';
import { urlDaPagina } from '../radar/browser-source.ts';
import { candidatas, lerFoto, limitarFotos, paraAbrir } from './fotos.ts';
import { comparar, descrever, paraMarcar } from './resumo.ts';
import { cartao, copia, mural, procurar } from './mural.ts';

export { paraAbrir };

/** A janela dele no navegador do DarkLune: perfil próprio, separado dos bots. */
export const JANELA = 'garimpo';
const MAX_ANUNCIOS = 6000; const MAX_BUSCAS = 60;

export type Fase = 'novo' | 'lendo' | 'paginas' | 'parado' | 'bloqueado' | 'erro' | 'fim';
export interface Andamento { fase: Fase; texto: string; termo: string; feitas: number; total: number; achados: number; em: string | null; fila: string[]; assunto: string; comAssunto?: string[]; para: string | null }
export interface Guardado extends Memoria { consultadas?: number; perfil: Perfil; anuncios: Anuncio[]; paginas: Record<string, PaginaLida & { em: string }>; andamento: Andamento }
export interface Ritmo { abrir: number; rolar: number; rolagens: number; entre: () => number; pagina: number; queda: number }
const SEM_REDE = /ERR_(NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|NETWORK_CHANGED|CONNECTION_RESET|ADDRESS_UNREACHABLE|TIMED_OUT|CONNECTION_TIMED_OUT)/;

export interface OpcoesDoGarimpo {
  arquivo: string;
  /** Usa a página da janela dele; espera enquanto a pessoa estiver no controle. */
  usar: <T>(f: (p: Page) => Promise<T>, sinal: AbortSignal) => Promise<T>;
  permitido: (url: string) => Promise<string | null>;
  disponivel: () => boolean;
  aoMudar?: () => void;
  /** Acabou, parou ou foi barrado. */
  aoTerminar?: (a: Andamento, resumo: string) => void;
  biblioteca?: string; ritmo?: Partial<Ritmo>; agora?: () => number;
}

export const NOVO: Andamento = { fase: 'novo', texto: '', termo: '', feitas: 0, total: 0, achados: 0, em: null, fila: [], assunto: '', para: null };
const saldo = (n: number) => n === 1 ? '1 oferta boa' : `${n} ofertas boas`;
const bloqueio = 'A Meta pediu login, verificação ou uma pausa. Parei aqui.';

export class Garimpo {
  private readonly g: Acervo;
  /** Uma tentativa de foto por rodada: com o limite de fotos cheio, a mais velha sai e não pode voltar para a fila. */
  private tentadas = new Set<string>();
  private fim: AbortController | null = null; private rodando: Promise<void> | null = null;
  constructor(private readonly o: OpcoesDoGarimpo, private visitas: Visitas = new Navegacao(o)) {
    this.g = new Acervo(o.arquivo, () => ({ perfil: { ...PADRAO }, anuncios: [], paginas: {}, lidos: {}, palavras: {}, vistas: [], andamento: { ...NOVO } }));
    const x = this.dados();
    if (!x.palavras || !x.andamento || !x.perfil || !x.paginas) {
      x.perfil ??= { ...PADRAO }; x.paginas ??= {}; x.andamento ??= { ...NOVO };
      if (!x.palavras) recuperar(x);
      this.g.gravar(x);
    }
  }
  private agora() { return this.o.agora?.() ?? Date.now(); }
  private hoje() { return new Date(this.agora()).toISOString(); }
  /** O programa fechou no meio: fica parado com o botão de continuar, e não volta sozinho. */
  abrir(): boolean {
    const x = this.dados();
    this.g.migrar(x);
    if (x.andamento.fase !== 'lendo' && x.andamento.fase !== 'paginas') return false;
    this.anda({ fase: 'parado', texto: 'O DarkLune fechou no meio do garimpo.' });
    return true;
  }
  private aviso?: NodeJS.Timeout;
  private proximoAviso = 0;
  private avisar(imediato = false) {
    if (!this.o.aoMudar) return;
    const falta = this.proximoAviso - Date.now();
    if (!imediato && falta > 0) {
      this.aviso ??= setTimeout(() => this.avisar(true), falta);
      return;
    }
    clearTimeout(this.aviso); this.aviso = undefined;
    this.proximoAviso = Date.now() + 3000;
    this.o.aoMudar();
  }
  private anda(m: Partial<Andamento>): Andamento {
    const x = this.dados();
    const andamento = { ...x.andamento, ...m, em: this.hoje() };
    this.g.andar(andamento);
    if (this.cache) Object.assign(this.cache, { x: { ...x, andamento }, versao: this.g.versao() });
    if (!m.fase || m.fase === 'paginas') this.avisar();
    else if (m.fase === 'lendo' || !this.fim) this.avisar(true); // o finally avisa o fim
    return structuredClone(andamento);
  }

  // Outra gravação (inclusive de fora) invalida a leitura.
  private cache?: { versao: string; x: Guardado; lista?: Oferta[]; em: number; ate: number };
  private dados() {
    if (this.cache && this.cache.versao !== this.g.versao()) this.cache = undefined;
    this.cache ??= { versao: this.g.versao(), x: this.g.ler(), em: 0, ate: 0 };
    return this.cache.x;
  }
  /** Só andamento e palavras mudaram. As demais escritas invalidam pela versão. */
  private gravar(x: Guardado) {
    this.g.gravar(x);
    if (this.cache) Object.assign(this.cache, { x, versao: this.g.versao() });
  }
  private memorizar(x: Guardado, lista: Oferta[], em: number) {
    // Dias no ar contam 24 h desde cada início. Uma tentativa sem foto também vence em 24 h.
    let ate = em + 864e5;
    for (const { inicio } of x.anuncios) if (inicio !== null) {
      const proximo = inicio + (Math.floor((em - inicio) / 864e5) + 1) * 864e5;
      ate = Math.min(ate, proximo);
    }
    for (const p of Object.values(x.paginas)) if (p.foto === '') {
      const volta = Date.parse(p.em) + 864e5;
      if (volta > em) ate = Math.min(ate, volta);
    }
    this.cache = { x, lista, em, ate, versao: this.g.versao() };
    return lista;
  }
  private ofertas(x: Guardado) {
    const em = this.agora(), c = this.cache;
    if (c?.lista && c.x === x && em >= c.em && em < c.ate) return c.lista;
    return this.memorizar(x, ofertas(x.anuncios, x.perfil, x.paginas, em, x), em);
  }
  foto(id: string) { return lerFoto(this.o.arquivo, id); }
  private leitura() {
    const x = this.dados(); const l = this.ofertas(x);
    const dados = structuredClone({ perfil: x.perfil, andamento: x.andamento, palavras: listar(x, l, this.agora()) });
    return { ...dados, ofertas: l, mercado: mercado(l), anuncios: x.anuncios.length, buscas: Object.keys(x.lidos).length, pronto: this.o.disponivel() };
  }
  ver(max?: number) {
    const v = this.leitura();
    return { ...v, ofertas: (max === undefined ? v.ofertas : v.ofertas.slice(0, max)).map(copia) };
  }
  mural() {
    const v = this.leitura();
    const origens = new Set(v.palavras.map(p => p.origem?.oferta));
    return { ...v, ofertas: mural(v.ofertas, origens), parcial: true };
  }
  procurar(busca: string) { return procurar(this.ofertas(this.dados()), busca); }
  cartoes(chaves: string[]) {
    const quais = new Set(chaves);
    return this.ofertas(this.dados()).filter(o => quais.has(o.chave)).map(cartao);
  }
  get andamento() { return structuredClone(this.dados().andamento); }
  proporPalavras(sugestoes: unknown, marcas?: unknown) {
    let l = this.ofertas(this.dados());
    const x = this.g.ler(); const em = this.agora();
    const marcadas = marcar(x, l, marcas);
    if (marcadas) { l = ofertas(x.anuncios, x.perfil, x.paginas, em, x); recontar(x, l); }
    const novas = propor(x, l, sugestoes);
    const principal = l.filter(o => o.rodada && o.lista === 'principal').length;
    const nicho = l.filter(o => o.rodada && o.lista === 'nicho').length;
    if (marcadas && x.andamento?.fase === 'fim') x.andamento.texto = saldo(principal + nicho);
    if (novas.length || marcadas) {
      this.gravar(x);
      if (marcadas) this.memorizar(x, l, em);
      this.avisar(!this.fim);
    }
    if (marcadas) this.completar();
    return { novas, marcadas, principal, nicho, ...(marcadas ? paraMarcar(l, x) : { faltam: 0, leva: '' }) };
  }
  mudarPalavra(busca: string, acao: string): void {
    const x = this.dados();
    if (!Object.hasOwn(x.palavras, busca)) throw new Error('Palavra não encontrada.');
    if (!['fixar', 'tirar', 'voltar'].includes(acao)) throw new Error('Escolha fixar, tirar ou voltar.');
    const p = { ...x.palavras[busca]!, fixada: acao === 'fixar', tirada: acao === 'tirar' };
    this.gravar({ ...x, palavras: { ...x.palavras, [busca]: p } });
    this.avisar(true);
  }
  mudarPerfil(p: Record<string, unknown>): void { this.g.mudar((x) => { x.perfil = limpar({ ...x.perfil, ...p }); }); this.avisar(true); }
  limparTudo(): void {
    if (this.fim) throw new Error('pare o garimpo antes');
    limitarFotos(this.o.arquivo, 0);
    this.g.gravar({ perfil: this.dados().perfil, anuncios: [], paginas: {}, lidos: {}, palavras: {}, vistas: [], andamento: { ...NOVO } });
    this.avisar(true);
  }

  comecar(p: { assunto?: string; buscas?: number; para?: string | null; paises?: string[]; /** O assunto na língua de cada país. */ assuntos?: Record<string, string> } = {}): Andamento {
    if (this.fim) throw new Error('já tem um garimpo andando');
    if (!this.o.disponivel()) throw new Error('não achei Edge nem Chrome neste computador: instale um dos dois');
    const x = this.dados(); const n = Math.min(MAX_BUSCAS, Math.max(1, Math.round(p.buscas ?? 8)));
    const onde = [...new Set((p.paises?.length ? p.paises : ['BR']).map((c) => c.trim().toUpperCase()))];
    for (const c of onde) if (!Object.hasOwn(PAISES, c)) throw new Error(`não conheço o país ${c}`);
    if (n < onde.length) throw new Error(`escolha pelo menos ${onde.length} buscas para consultar todos os países`);
    const assuntos = Object.fromEntries(onde.map(c => [c, p.assuntos?.[c] ?? p.assunto ?? '']));
    const comAssunto = onde.filter(c => assuntos[c]!.trim()); const agora = this.agora();
    const palavras = comAssunto.length === onde.length ? [] : listar(x, this.ofertas(x), agora);
    const fila = montarFila(assuntos, x.perfil, n, palavras, agora);
    if (!fila.length) throw new Error('não sobrou busca nova: escreva um assunto');
    this.g.mudar(x => {
      x.novas = []; x.consultadas = 0;
      for (const a of x.anuncios) delete a.rodada;
      for (const p of Object.values(x.palavras)) delete p.leitura;
    });
    this.tentadas.clear();
    return this.soltar({ ...NOVO, fila, total: fila.length, assunto: (p.assunto ?? '').trim().slice(0, 200), comAssunto, para: p.para ?? null });
  }
  /** Segue de onde parou, só quando a pessoa manda. */
  continuar(): Andamento {
    if (this.fim) throw new Error('já tem um garimpo andando');
    const a = this.dados().andamento;
    if (!a.fila.length && !(a.feitas && /bloqueado|erro|parado/.test(a.fase))) throw new Error('não ficou nada para continuar');
    return this.soltar(a);
  }
  private soltar(a: Andamento): Andamento {
    this.fim = new AbortController(); const r = this.anda({ ...a, fase: 'lendo', texto: 'Abrindo a Biblioteca de Anúncios', termo: '' });
    this.rodando = this.rodar(this.fim.signal).catch((e: Error) => { this.acaba({ fase: 'erro', texto: `Parei: ${e.message.split('\n')[0]!.slice(0, 200)}` }); }).finally(() => { this.fim = null; this.rodando = null; this.avisar(true); this.completar(); });
    return r;
  }
  get andando(): boolean { return this.fim !== null; }
  reservar() { this.g.reservar(); }
  async parar(): Promise<void> { this.fim?.abort(); await this.rodando; }
  private acaba(m: Partial<Andamento> & { texto: string }): void { const a = this.anda({ ...m, termo: '' }); this.o.aoTerminar?.(a, a.fase === 'fim' ? this.resumo(30, '', { rodada: true }) : ''); }
  /** Falta foto ou contagem do que a IA disse que serve. */
  private fotosPendentes() { return paraAbrir(this.ofertas(this.dados()), true, this.tentadas); }
  private pendente() { return this.fotosPendentes().length > 0 || this.porContar(true).length > 0; }
  /** Depois das marcas: a foto da página e a contagem de anúncios só do que serve. No fim, a IA completa o que viu na página.
   *  Bloqueio, erro ou parada: só volta quando a pessoa manda. */
  private completar(): boolean {
    if (this.fim || /bloqueado|erro|parado/.test(this.dados().andamento?.fase ?? '') || !this.pendente()) return false;
    const fim = this.fim = new AbortController(); const sinal = fim.signal;
    this.rodando = (async () => {
      let barrado = false;
      while (!sinal.aborted && !barrado && this.pendente()) {
        while (!sinal.aborted && this.fotosPendentes().length) await this.abrirPaginas(sinal, true);
        barrado = !sinal.aborted && await this.contar(sinal, true);
      }
      if (sinal.aborted) return void this.anda({ fase: 'parado', texto: 'Você parou o garimpo.', termo: '' });
      this.fechar(barrado);
    })().catch((e: Error) => { this.anda({ fase: 'erro', texto: `Parei: ${e.message.split('\n')[0]!.slice(0, 200)}` }); }).finally(() => {
      this.fim = null; this.rodando = null; this.avisar(true); this.completar();
    });
    return true;
  }
  private fechar(barrado = false): void {
    const x = this.dados(); const l = this.ofertas(x);
    const copia = this.g.ler(); recontar(copia, l); this.gravar(copia);
    this.acaba(barrado ? { fase: 'bloqueado', texto: bloqueio } : { fase: 'fim', texto: saldo(l.filter(o => o.rodada && o.passou).length) });
  }
  private async rodar(sinal: AbortSignal): Promise<void> {
    let vazias = 0; let quedas = 0;
    for (;;) {
      const x = this.dados(); const a = x.andamento; const termo = a.fila[0]; if (!termo || sinal.aborted) break;
      const comAssunto = a.comAssunto?.includes(abreBusca(termo).pais) ?? !!a.assunto;
      if (!comAssunto && x.palavras[termo]?.tirada) { this.anda({ fila: a.fila.slice(1), total: a.total - 1 }); continue; }
      const b = abreBusca(termo); const nome = `"${b.termo}"${b.pais === 'BR' ? '' : `, ${PAISES[b.pais]!.nome}`}`; this.anda({ termo, texto: `Lendo ${nome}` });
      let r: Awaited<ReturnType<Visitas['ler']>>;
      try { r = await this.visitas.ler(termo, sinal); } catch (e) {
        if (sinal.aborted) break;
        // Internet que cai volta: espera e tenta a mesma busca, até meia hora.
        if (!SEM_REDE.test(String(e)) || ++quedas > 30) throw e;
        this.anda({ texto: 'Sem internet. Tento de novo em um minuto.' }); await esperar(this.o.ritmo?.queda ?? 60_000, undefined, { signal: sinal }).catch(() => {}); continue;
      }
      quedas = 0; if (sinal.aborted) break;
      vazias = r.anuncios.length ? 0 : vazias + 1;
      // Três buscas seguidas sem nada também é a Meta fechando a porta: melhor parar do que insistir.
      if (r.barrado || vazias >= 3) { this.acaba({ fase: 'bloqueado', texto: r.barrado ? bloqueio : 'Três buscas seguidas voltaram vazias. Parei: pode ser a Meta pedindo pausa.' }); return; }
      const novos = this.guardar(r.anuncios, termo, comAssunto);
      this.anda({ fila: a.fila.slice(1), feitas: a.feitas + 1, achados: a.achados + novos, texto: `${r.anuncios.length} anúncios em ${nome}` });
      if (a.fila.length > 1) await this.visitas.pausa(null, sinal);
    }
    // Com um bot para separar, a foto e a contagem esperam ele dizer o que serve.
    if (!sinal.aborted && !this.dados().andamento.para && await this.contar(sinal)) { this.acaba({ fase: 'bloqueado', texto: bloqueio }); return; }
    if (!sinal.aborted && !this.dados().andamento.para) await this.abrirPaginas(sinal);
    if (sinal.aborted) { this.anda({ fase: 'parado', texto: 'Você parou o garimpo.', termo: '' }); return; }
    this.fechar();
  }

  private guardar(l: Anuncio[], termo: string, comAssunto: boolean): number {
    let novos = 0; const { pais } = abreBusca(termo);
    const x = this.g.ler();
    const m = new Map<string, Anuncio>();
    for (const a of x.anuncios.flatMap(porPais)) m.set(juntaBusca(a.paises![0]!, a.id), a);
    for (const a of l) {
      const k = juntaBusca(pais, a.id); const v = m.get(k);
      if (!v) novos++;
      m.delete(k);
      m.set(k, { ...a, rodada: true, variacoes: Math.max(a.variacoes, v?.variacoes ?? 1), termos: [...new Set([...(v?.termos ?? []), termo])], paises: [pais] });
    }
    x.anuncios = [...m.values()].slice(-MAX_ANUNCIOS);
    const em = this.agora();
    const lista = registrar(x, termo, l, em, comAssunto);
    this.g.gravar(x); this.memorizar(x, lista, em);
    return novos;
  }

  /** A mesma pausa antes de cada visita à Biblioteca, inclusive a primeira depois das buscas. */
  private porContar(soServe: boolean) {
    const x = this.dados(); if ((x.consultadas ?? 0) >= 10) return [];
    return candidatas(this.ofertas(x)).filter(o => {
      const anterior = x.totais?.[chavePagina(o.paises[0]!, o.paginaId)];
      return o.paginaId && (!soServe || o.serve) && !(anterior && this.agora() - anterior.em < 7 * 864e5);
    });
  }
  private async contar(sinal: AbortSignal, soServe = false) {
    const vistas = new Set<string>();
    for (let o; (o = this.porContar(soServe).find(o => !vistas.has(chavePagina(o.paises[0]!, o.paginaId))));) {
      const pais = o.paises[0]!; const chave = chavePagina(pais, o.paginaId);
      vistas.add(chave);
      await this.visitas.pausa(null, sinal);
      if (sinal.aborted) break;
      this.anda({ texto: `Lendo "${o.nome}"` });
      const tela = await this.visitas.contagem(urlDaPagina(o.paginaId, pais), sinal);
      if (sinal.aborted) break;
      if (tela === null) { this.g.mudar(y => { y.consultadas = (y.consultadas ?? 0) + 1; }); continue; }
      const total = totalDaPagina(tela.texto);
      // Com o total na tela, a página abriu: a palavra suspeita veio do texto de um anúncio.
      if (tela.porta || total === null && bloqueou(tela.texto)) return true;
      this.g.mudar(y => {
        y.consultadas = (y.consultadas ?? 0) + 1;
        (y.totais ??= {})[chave] = { em: this.agora(), total };
      });
    }
    return false;
  }

  private async abrirPaginas(sinal: AbortSignal, soServe = false): Promise<void> {
    const l = soServe ? this.fotosPendentes() : paraAbrir(this.ofertas(this.dados()));
    if (l.length) this.anda({ fase: 'paginas', texto: `Abrindo ${l.length} páginas de venda para ver o preço` });
    for (const o of l) {
      if (sinal.aborted) return;
      this.tentadas.add(o.link);
      const lida = await this.visitas.pagina(o, sinal);
      if (sinal.aborted) return;
      const chave = chavePagina(o.paises[0]!, o.link);
      if (!lida) { this.g.mudar(y => { y.paginas[chave] = { texto: '', final: '', preco: null, recorrente: false, ...y.paginas[chave], foto: '', em: this.hoje() }; }); continue; }
      const apagadas = limitarFotos(this.o.arquivo);
      this.g.mudar(y => {
        y.paginas[chave] = { ...lida, em: this.hoje() };
        if (apagadas.size) for (const p of Object.values(y.paginas)) if (p.foto && apagadas.has(p.foto)) delete p.foto;
      });
      this.avisar();
    }
  }

  /** Para os bots: o que foi achado, em texto. O que veio de anúncio é dado de terceiro. */
  resumo(quantas = 15, assunto = '', so: { pais?: string; lingua?: string; brasileiros?: boolean; rodada?: boolean } = {}): string {
    const x = this.dados();
    const q = assunto.toLowerCase().trim();
    const todas = this.ofertas(x);
    if (so.rodada) return paraMarcar(todas, x).leva;
    const filtradas = todas.filter((o) => (!so.pais || o.paises.includes(so.pais)) && (!so.lingua || o.lingua === so.lingua) && (!so.brasileiros || o.brasileiro)).filter((o) => !q || `${o.nome} ${o.nicho} ${o.titulo} ${o.texto} ${o.termos.join(' ')}`.toLowerCase().includes(q));
    const l = filtradas.slice(0, Math.min(30, Math.max(1, quantas)));
    if (!l.length && (so.pais || so.lingua || so.brasileiros)) return `Nada assim no que já foi garimpado${so.brasileiros ? '. A pista de brasileiro só aparece fora do Brasil, e quase sempre depois de abrir a página' : ''}.`;
    if (!l.length) return q ? `Nada sobre "${assunto}" no que já foi garimpado.` : 'Nenhuma oferta garimpada ainda.';
    return [`${x.anuncios.length} anúncios lidos em ${Object.keys(x.lidos).length} buscas. Tempo no ar é sinal de venda, não prova.`,
      ...l.map((o, i) => `${i + 1}. ${descrever(o, x)}`), comparar(filtradas)].join('\n');
  }
}
