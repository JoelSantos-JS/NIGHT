import { readFile, rename, writeFile } from 'node:fs/promises';
import { medirUso } from '../agents/uso.ts';
import { regra } from '../aprendizado/ficha.ts';
import { coletar, hash, mesmosFatos, passosDaRodada, validarScript, type Coleta, type Passo, type Script } from './coleta-rotina.ts';
import type { Bot } from './registry.ts';
import type { RelatorioDoPedido } from './orquestra.ts';
import type { Agendada, Normal, Rotina } from './rotinas.ts';
import { escreverRelatorio } from './relatorio-rotina.ts';
import type { BotRunner } from './runner.ts';
import { provaExterna } from './operacoes.ts';

type Medida = { ms: number; tokens: number; chamadas: number };
type Estado = {
  versao: string; seguidas: number; passos?: Passo[]; tentou?: string; desligado?: boolean;
  script?: Script; programa?: boolean; forma?: string; tamanhos?: number[]; falhas: number; motivo?: string;
  aposentadorias?: number; pausaAte?: number;
  normal?: Medida; porScript?: Medida; criacao?: Medida;
};
type Opcoes = {
  ler(bot: Bot, passo: Passo, sinal: AbortSignal): Promise<string>;
  curta: BotRunner['curtaRotina'];
  pode(bot: Bot, desde: number): boolean;
  confere?(r: Rotina, resposta: string): boolean;
  metas?: Pick<import('./metas.ts').Metas, 'de' | 'atualizar'>;
  prazo?: number;
};
const versao = (r: Rotina, b: Bot) => hash([r.id, r.hash, b.hash]);
const novo = (r: Rotina, b: Bot): Estado => ({ versao: versao(r, b), seguidas: 0, falhas: 0 });

function aposentar(e: Estado) {
  delete e.script; delete e.programa; delete e.forma; delete e.tentou; delete e.tamanhos;
  e.seguidas = e.falhas = 0;
  e.aposentadorias = (e.aposentadorias ?? 0) + 1;
  if (e.aposentadorias >= 2) {
    e.pausaAte = Date.now() + 30 * 86_400_000;
    e.aposentadorias = 0;
  }
}

export class ScriptsDeRotina {
  private gravando = Promise.resolve();
  private constructor(private arquivo: string, private o: Opcoes, private estados: Record<string, Estado>) {}

  static async abrir(arquivo: string, o: Opcoes) {
    const dados = await readFile(arquivo, 'utf8').catch(e => {
      if (e.code !== 'ENOENT') console.error('[rotinas] Falha ao ler os scripts.');
      return '{}';
    });
    let estados = {};
    try { estados = JSON.parse(dados) ?? {}; } catch { console.error('[rotinas] Arquivo de scripts inválido.'); }
    return new ScriptsDeRotina(arquivo, o, estados);
  }

  private salvar() {
    // Serializa as gravações de bots diferentes, sem segurar o laço da voz.
    this.gravando = this.gravando.then(async () => {
      await writeFile(this.arquivo + '.novo', JSON.stringify(this.estados), { mode: 0o600 });
      await rename(this.arquivo + '.novo', this.arquivo);
    }).catch(() => console.error('[rotinas] Falha ao gravar os scripts.'));
    return this.gravando;
  }

  resumo(r: Rotina, b: Bot) {
    const e = this.estados[r.id];
    if (!e || e.versao !== versao(r, b)) return;
    const { normal, porScript, criacao, motivo } = e;
    return { ativo: !!e.forma, semIA: !!e.forma && typeof e.script?.formato === 'string', emProva: !!(e.script || e.programa) && !e.forma, normal, porScript, criacao, motivo };
  }

  async desligar(r: Rotina, b: Bot) {
    const medidas = this.resumo(r, b);
    this.estados[r.id] = { ...novo(r, b), normal: medidas?.normal, porScript: medidas?.porScript, criacao: medidas?.criacao, desligado: true };
    await this.salvar();
  }

  private async aprender(r: Rotina, b: Bot, e: Estado, dados: string[], exemplo: string, conferir: () => Promise<void>) {
    const inicio = Date.now();
    const sinal = AbortSignal.timeout(24 * 3600_000);
    const tentativa = e.tentou;
    const vigente = () => this.estados[r.id] === e && e.tentou === tentativa && hash(e.passos ?? []) === tentativa && this.o.pode(b, inicio);
    const pedido = [
      'Escreva o script JSON de coleta da sua rotina. ' + regra,
      'Um prefixo literal por leitura, em ordem. Retorne o resto da linha única com esse prefixo. Use "" para todo o texto.',
      'Somente se for coleta com saída fixa, formato reproduz o resultado, trocando os dados por {1}, {2} etc. Nunca fixe valores.',
      'Se precisar escrever ou decidir, use formato null. Se precisar agir, guardar, pedir aprovação ou faltar dado, devolva {}.',
      'Exemplo: {"prefixos":["Preço: "],"formato":"Preço: {1}"}. Responda só JSON.',
      JSON.stringify({ papel: b.secoes.Papel.slice(0, 400), pedido: r.pedido, leituras: dados.map(x => x.slice(0, 1200)), resultado: exemplo.slice(0, 800) }),
    ].join('\n');
    try {
      const { valor, medida } = await medirUso(() => this.o.curta(b, pedido, sinal, async () => {
        await conferir();
        if (!vigente()) throw Error();
      }, undefined, r.nome));
      e.criacao = medida;
      if (!vigente()) return;
      const script = JSON.parse(valor);
      if (!validarScript(script, e.passos!.length)) throw Error();
      e.script = script;
    } catch { if (vigente()) e.motivo = 'Não foi possível criar o script.'; }
    await this.salvar();
  }

  async rodar(r: Rotina, b: Bot, normal: Normal, a: Agendada | undefined, conferir: () => Promise<void>, avisar: () => void, dados: string | null = null, referencia = '') {
    const inicio = Date.now();
    const anterior = this.estados[r.id];
    const e = this.estados[r.id] = anterior?.versao === versao(r, b) ? anterior : novo(r, b);
    const vigente = () => this.estados[r.id] === e && this.o.pode(b, inicio);
    const lido = !!dados?.trim() && !dados.includes('NÃO LIDO');
    const validar = (valor: string) => {
      if (!vigente() || !valor.trim()) throw Error('Leitura vazia ou inválida.');
      if (provaExterna(valor, []) === false || this.o.confere?.(r, valor) === false) throw Error('A resposta não passou na conferência.');
    };
    const ler = () => coletar(e.passos!, e.script!, (p, s) => {
      if (!vigente()) throw Error();
      return this.o.ler(b, p, s);
    }, this.o.prazo, e.tamanhos);
    const ativo = !!e.forma;
    const metas = this.o.metas?.de(b.nome) ?? [];
    let medidas: { id: string; valor: number }[] = [];
    const compativel = e.programa ? lido : dados === null;
    if (ativo && compativel && vigente()) {
      let erroDaAgenda: unknown;
      const marcar = async () => {
        if (!vigente()) throw Error('Falha no coletor.');
        try { await a?.iniciar(); } catch (err) { erroDaAgenda = err; throw err; }
      };
      try {
        const { valor, medida } = await medirUso(async () => {
          if (e.programa) {
            const x = await escreverRelatorio(this.o.curta, b, r.pedido, dados!, marcar, a, metas, r.nome, referencia);
            medidas = x.medidas;
            return x.texto;
          }
          const c = await ler();
          if (c.forma !== e.forma) throw Error('A forma dos dados mudou.');
          if (c.resultado !== null) return c.resultado;
          return (await escreverRelatorio(this.o.curta, b, r.pedido, c.dados, marcar, a, [], r.nome, referencia)).texto;
        });
        validar(valor);
        for (const m of medidas) this.o.metas!.atualizar({ ...m, fonte: 'dados do pedido' });
        if (typeof e.script?.formato === 'string') await marcar();
        e.porScript = medida;
        e.falhas = 0;
        delete e.motivo;
        await this.salvar();
        const fontes = e.programa ? 'leitura do DarkLune' : e.passos!.map(p => p.args.endereco ?? p.nome).join(', ');
        return valor === 'SEM_NOVIDADE' ? valor : 'O bot ' + b.nome + ' terminou. ' + valor + ' Prova: ' + fontes;
      } catch (erro) {
        if (erroDaAgenda) throw erroDaAgenda;
        e.motivo = (erro as Error).message;
        if (++e.falhas >= 2) aposentar(e);
        await this.salvar();
      }
    }

    // A prova começa só quando a rodada normal ganha a vaga, inclusive depois de uma espera de saldo.
    const candidato = !ativo && (e.script || e.programa);
    const provar = async () => {
      if (!e.programa) return ler();
      const { valor, medida } = await medirUso(() => escreverRelatorio(this.o.curta, b, r.pedido, dados!, async () => {
        await conferir();
        if (!vigente()) throw Error();
      }, a, metas, r.nome));
      e.criacao = medida;
      validar(valor.texto);
      return { forma: 'programa', fatos: [], dados: [], resultado: null };
    };
    let prova: Promise<Coleta | undefined> | undefined;
    const iniciar = () => { if (candidato && compativel && !prova && vigente()) prova = provar().catch(() => undefined); };
    if (!a) iniciar();
    let relatorio: RelatorioDoPedido | undefined;
    const rodada = await medirUso(() => normal(a && { ...a, iniciar: async () => { await a.iniciar(); iniciar(); } }, x => { relatorio = x; }))
      .catch(async erro => { e.seguidas = 0; await this.salvar(); throw erro; });
    e.normal = rodada.medida;
    const raiz = relatorio?.raiz, fim = raiz?.rodada;
    const boa = fim && fim.rodada.botHash === b.hash && fim.rodada.estado === 'terminou' && fim.status === 'pronto' &&
      fim.rodadas === 1 && !fim.transcricao.erro && !fim.transcricao.arquivosEscritos.length &&
      relatorio?.rodadas === 1 && !relatorio.freio && !raiz!.filhos.length && !raiz!.recusados.length;
    // Registrar a própria meta não é um passo a repetir: a chamada curta também registra.
    const ferramentas = (fim?.transcricao.ferramentas ?? []).filter(f => dados === null || !/^(mcp:night\/|mcp__night__)meta_medir$/.test(f.nome));
    if (ativo && e.programa && ferramentas.length) aposentar(e);
    // Nenhum passo para repetir se a própria leitura do programa bastou.
    const coleta = !boa ? undefined : dados === null ? passosDaRodada(ferramentas)
      : lido && !ferramentas.length ? { passos: [], dados: [], fatos: [] } : undefined;
    const iguais = coleta && hash(coleta.passos) === hash(e.passos ?? []);
    if (candidato) {
      const c = await prova;
      if (c && iguais && vigente() && (e.programa || mesmosFatos(c, coleta, e.script!)) &&
          (c.resultado === null || c.resultado === raiz!.resultado)) {
        e.forma = c.forma;
        e.tamanhos = c.tamanhos;
        delete e.motivo;
        avisar();
      } else {
        if (e.programa && !iguais) delete e.tentou;
        delete e.script; delete e.programa;
        e.seguidas = 0;
        e.motivo = 'A coleta não passou na prova.';
      }
    } else if (!ativo && !e.desligado && inicio >= (e.pausaAte ?? 0)) {
      e.seguidas = coleta ? iguais ? e.seguidas + 1 : 1 : 0;
      e.passos = coleta?.passos;
      if (coleta && e.seguidas >= 3 && e.tentou !== hash(coleta.passos) && vigente()) {
        e.tentou = hash(coleta.passos);
        if (dados !== null) e.programa = true;
        else {
          await this.salvar();
          void this.aprender(r, b, e, coleta.dados, raiz!.resultado, conferir);
        }
      }
    }
    await this.salvar();
    return rodada.valor;
  }
}
