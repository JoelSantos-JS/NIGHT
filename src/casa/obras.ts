import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { setTimeout as esperar } from 'node:timers/promises';
import path from 'node:path';
import type { Orquestra } from '../bots/orquestra.ts';
import { pessoalDoCodex } from '../agents/contas.ts';
import { noNucleo, type Conferida, type Melhorias } from './melhorias.ts';

// Ponto de partida sem amostras. Depois vale a mediana das últimas 11 entregas do porte.
const TEMPO = { pequena: 8, media: 20, grande: 50 };
type IA = 'claude' | 'codex';
type Motor = IA | 'juntos';
type Plano = { motor?: Motor; arquivos?: string[] };
type Medida = 'copia' | 'implementacao' | 'revisao' | 'testes' | 'instalacao';
type ContaObra = { ia: IA; limiteAte: string | null; id?: string; nome?: string; pasta?: string | null; usado?: number };
type Tamanho = keyof typeof TEMPO;
type Origem = { bot: string; canal: string; fio: string | null };
type Etapa = 'fila' | 'achando a causa' | 'escrevendo' | 'testando' | 'revisando' | 'esperando' | 'aguardando seu sim' | 'reabrindo';
interface Obra extends Origem, Plano {
  conta?: string; contaId?: string; temposMs?: Partial<Record<Medida, number>>; aprovada?: string;
  id: string; pedido: string; tamanho: Tamanho; criada: number; inicio?: number; etapa: Etapa; dele: boolean;
  copia?: string; ia?: IA; voltas: number; revisoes: number; resumo: string; problemas: string;
  ate?: number; refeita?: boolean; voltou?: boolean; antiga?: string; falha?: string;
}
type Parada = Pick<Obra, 'id' | 'pedido' | 'tamanho' | 'antiga' | 'arquivos' | 'motor'> & { motivo: string };

function caminhos(lista: string[] = []) {
  const arquivos = [...new Set(lista.map(a => path.posix.normalize(a.trim().replaceAll('\\', '/')).toLowerCase()))];
  return arquivos.every(a => /^(src|tests|docs)\/[^*?\n]+\.[^/]+$/.test(a)) ? arquivos : [];
}

function conflito(a: Obra, b: Obra) {
  return !a.arquivos?.length || !b.arquivos?.length || a.arquivos.some(f => b.arquivos!.includes(f));
}

function juntar(antiga: string | undefined, parcial: string) {
  if (!antiga || !parcial || antiga === parcial) return antiga || parcial;
  return antiga + '\n\nProgresso parcial da retomada:\n' + parcial;
}
interface Parecer { ok: boolean; problemas: string[]; perigo: string | null }

function parecer(texto: string): Parecer | null {
  try {
    const v = JSON.parse(texto.slice(texto.indexOf('{'), texto.lastIndexOf('}') + 1));
    if (typeof v.ok === 'boolean' && Array.isArray(v.problemas) && v.problemas.every((p: unknown) => typeof p === 'string')
      && (v.perigo === null || typeof v.perigo === 'string')) return v;
  } catch { /* Truncado ou malformado. Peça outro parecer. */ }
  return null;
}

interface Opcoes {
  melhorias: Melhorias;
  contas(motor: IA): Promise<ContaObra[]>;
  rodar: Orquestra['rodarObra'];
  aprovar(bot: string, resumo: string, detalhe: string, sinal: AbortSignal): Promise<boolean>;
  reabrir(resumo: string): boolean;
  contar(origem: Origem, texto: string, pedido: string): Promise<void>;
  agora?: () => number;
}

const TRABALHO = `Conserte ou amplie o DarkLune nesta cópia. Leia .pedido-da-obra.txt. Continue o que já estiver feito.
src/casa cuida das conversas e ferramentas, src/bots dos bots, src/app do servidor e src/app/tela da interface.
Reproduza, ache a causa, escreva em tests/ um novo .test.ts que falhe antes. Faça a menor mudança em src/, tests/ e docs/.
Não apague arquivos, não instale nada. Só ajuste teste antigo se o pedido mudou o comportamento. Traduza a tela em en.js.
O ambiente já define NIGHT_MELHORIAS=off e NIGHT_TEST_DATABASE_URL=pglite:./.tmp/obra_test. Rode sem prefixo, um por vez: node --import tsx --test tests/<arquivo>.test.ts.
Termine resumindo a causa, o que mudou, as provas ou o que falta em duas frases.`;
const REVISAO = `Revise só lendo. Leia .pedido-da-obra.txt e toda a diferença em .diferenca-da-obra.txt. Confira escopo, correção e testes.
Só aceite alteração em teste existente se o comportamento pedido exigir exatamente essa mudança. Recuse enfraquecimento da prova.
Responda só JSON {"ok":true,"problemas":[],"perigo":null}. Em problemas, com ok falso, só o que impede a entrega: o pedido não funciona no uso normal, algo que já funcionava quebrou, dado se perde no uso normal ou a prova é falsa.
Hipótese rara (queda entre duas gravações, clique em milissegundos), texto raro sem tradução, estilo e melhoria extra não impedem: deixe ok verdadeiro. Não amplie o pedido.
Se .pedido-da-obra.txt já traz problemas de uma revisão anterior, confira se foram resolvidos e se o conserto quebrou algo. Não procure exigências novas.
Independentemente de defeitos, descreva em perigo se muda as próprias travas, retira o sim do dono, gasta, publica, manda para fora, apaga de vez ou acessa senha ou login. Senão use null.`;

export class Obras {
  private readonly m: Melhorias;
  private readonly arquivo: string;
  private readonly agora: () => number;
  private readonly juizes = new WeakMap<Obra, Promise<void>>();
  private readonly historico: Parada[] = [];
  private readonly fila: Obra[] = [];
  private readonly tempos: Record<Tamanho, number[]> = { pequena: [], media: [], grande: [] };
  private readonly medicoes: Pick<Obra, 'id' | 'tamanho' | 'temposMs'>[] = [];
  private timer?: NodeJS.Timeout;
  private readonly ativas = new Map<Obra, { controle: AbortController; fim: Promise<void> }>();
  private fechada = false;
  private entregue = false;

  constructor(private o: Opcoes) {
    this.m = o.melhorias; this.agora = o.agora ?? Date.now;
    this.arquivo = path.join(this.m.pasta, 'obras.json');
    if (existsSync(this.arquivo)) {
      const { fila, tempos, historico = [], medicoes = [] } = JSON.parse(readFileSync(this.arquivo, 'utf8'));
      this.medicoes = medicoes;
      this.historico = historico; this.fila = fila; Object.assign(this.tempos, tempos);
    }
  }

  private salvar() {
    mkdirSync(this.m.pasta, { recursive: true });
    writeFileSync(this.arquivo + '.nova', JSON.stringify({ historico: this.historico, fila: this.fila, tempos: this.tempos, medicoes: this.medicoes }));
    renameSync(this.arquivo + '.nova', this.arquivo);
  }

  ver() {
    const previstas = new Map<Obra, { inicio: number; fim: number }>();
    return this.fila.map(x => {
      const { id, tamanho, inicio, criada, pedido, etapa, ate, bot, voltas } = x;
      const t = [...this.tempos[tamanho]].sort((a, b) => a - b); const meio = t.length >> 1;
      const arquivos = x.arquivos ?? [];
      const inicial = TEMPO[tamanho] + Math.min(2, Math.max(0, arquivos.length - 1));
      const mediana = t.length ? (t[meio]! + t[(t.length - 1) >> 1]!) / 2 : inicial;
      const passou = (this.agora() - (inicio ?? criada)) / 60000;
      let livre = ate ? Math.max(0, Math.ceil((ate - this.agora()) / 60000)) : 0;
      for (const [outra, janela] of previstas) if (conflito(x, outra)) livre = Math.max(livre, janela.fim);
      for (;;) {
        const ocupadas = [...previstas.values()].filter(j => j.inicio <= livre && livre < j.fim);
        if (ocupadas.length < 2) break;
        livre = Math.min(...ocupadas.map(j => j.fim));
      }
      const minutos = livre + Math.max(1, Math.ceil(mediana - (inicio == null ? 0 : passou)));
      previstas.set(x, { inicio: livre, fim: minutos });
      const atrasada = inicio != null && passou >= mediana;
      return { id, bot, pedido, etapa, ate, passou: Math.floor(passou), minutos, atrasada, volta: voltas + 1,
        motor: x.ia ?? null, plano: x.motor ?? 'codex', conta: x.conta ?? null, contaId: x.contaId ?? null,
        temposMs: { ...x.temposMs }, amostras: t.length, arquivos: x.arquivos };
    });
  }

  paradas() {
    return this.historico.map(({ id, pedido, tamanho, motivo }) => ({ id, pedido, tamanho, motivo }));
  }

  private guardar(x: Obra, motivo: string) {
    const { id, pedido, tamanho } = x;
    let antiga = x.antiga;
    if (x.copia) {
      try { if (existsSync(this.m.copia(x.copia))) antiga = juntar(antiga, this.m.diferencaDaObra(x.copia)); }
      catch (e) { console.error('[obra] diferença', e); }
    }
    this.historico.unshift({ id, pedido, tamanho, motivo, antiga, arquivos: x.arquivos, motor: x.motor });
    this.historico.splice(3);
  }

  comecar(origem: Origem, pedido: string, tamanho: string, juiz: Promise<boolean>, continuar?: string, plano: Plano = {}) {
    const anterior = this.historico.find(p => p.id === continuar);
    if (continuar && !anterior) throw new Error('Obra parada não encontrada.');
    if (anterior) { pedido = anterior.pedido; tamanho = anterior.tamanho; }
    if (!pedido || !Object.hasOwn(TEMPO, tamanho)) throw new Error('informe o pedido e o tamanho');
    const nao = this.m.impede(); if (nao) throw new Error(nao);
    const x: Obra = { ...origem, id: randomUUID(), tamanho: tamanho as Tamanho, pedido, criada: this.agora(), etapa: 'fila', dele: false, voltas: 0, revisoes: 0, resumo: '', problemas: '' };
    x.motor = plano.motor ?? anterior?.motor ?? 'codex';
    x.arquivos = caminhos(plano.arquivos ?? anterior?.arquivos);
    if (anterior) {
      x.problemas = 'Parada anterior: ' + anterior.motivo;
      x.antiga = anterior.antiga;
    }
    this.fila.push(x); this.salvar();
    // Se fechar antes da resposta do juiz, a entrega ainda pede o cartão.
    this.juizes.set(x, juiz.then((sim) => {
      if (!this.fechada && this.fila.includes(x)) { x.dele = sim; this.salvar(); }
    }).catch(() => {}).finally(() => this.juizes.delete(x)));
    this.iniciar();
    return this.ver().at(-1)!;
  }

  trocar(id: string, motor: Motor) {
    const x = this.fila.find(o => o.id === id);
    if (!x || x.etapa === 'reabrindo' || x.etapa === 'aguardando seu sim') throw new Error('Essa obra não está disponível para troca.');
    if (x.motor === motor) return;
    this.ativas.get(x)?.controle.abort();
    x.motor = motor; x.etapa = 'fila'; delete x.ate; delete x.ia; delete x.conta; delete x.contaId;
    // O próximo motor assume o que existe na mesma cópia, inclusive uma implementação parcial.
    if (x.resumo) { x.problemas += '\nÚltimo resumo: ' + x.resumo; x.resumo = ''; }
    this.salvar(); this.iniciar();
  }

  parar(id?: string) {
    const i = id ? this.fila.findIndex((x) => x.id === id) : 0;
    const x = this.fila[i]; if (!x || x.etapa === 'reabrindo') return false;
    const ativa = this.ativas.get(x);
    ativa?.controle.abort();
    this.guardar(x, 'Parada pelo dono.');
    this.fila.splice(i, 1); this.salvar();
    this.iniciar();
    if (x.copia) void Promise.resolve(ativa?.fim).then(() => this.m.largar(x.copia!)).catch(console.error);
    return true;
  }

  pararTudo() {
    let parou = false;
    for (const x of [...this.fila].reverse()) if (this.parar(x.id)) parou = true;
    return parou;
  }

  async fechar() {
    this.fechada = true; clearTimeout(this.timer);
    for (const a of this.ativas.values()) a.controle.abort();
    await Promise.all([...this.ativas.values()].map(a => a.fim));
    if (this.fila.length) this.salvar();
  }

  iniciar() {
    clearTimeout(this.timer);
    if (this.ativas.size >= 2 || this.fechada || this.entregue) return;
    // A segunda cópia pode ter terminado primeiro. Confirme a instalação anterior
    // antes de permitir que outra crie um novo pendente.json.
    const reabrindo = this.fila.find(x => x.etapa === 'reabrindo');
    if (reabrindo && this.ativas.has(reabrindo)) return;
    const candidatas = reabrindo ? [reabrindo] : this.fila.filter((x, i) => !this.ativas.has(x)
      && !this.fila.slice(0, i).some(y => conflito(x, y))
      && ![...this.ativas.keys()].some(y => conflito(x, y)));
    if (!candidatas.length) return;
    const x = candidatas.find(o => !o.ate || o.ate <= this.agora()) ?? candidatas.sort((a,b) => a.ate! - b.ate!)[0]!;
    const espera = Math.max(0, (x.ate ?? 0) - this.agora());
    this.timer = setTimeout(() => {
      if (this.entregue || this.fechada || (x.ate && x.ate > this.agora())) return this.iniciar();
      const controle = new AbortController();
      const sinal = controle.signal;
      const fim = Promise.resolve().then(() => this.fazer(x, sinal)).catch(async (e: Error) => {
        if (sinal.aborted) return;
        if (x.etapa === 'reabrindo' && !x.falha && x.copia && this.m.achar(x.copia).estado === 'no-ar') throw e;
        x.falha = e.message; this.salvar();
        await this.contar(x, sinal);
      }).catch((e) => { console.error('[obra]', e); x.ate = this.agora() + 60000; })
        .finally(() => { this.ativas.delete(x); this.iniciar(); });
      this.ativas.set(x, { controle, fim });
      this.iniciar();
    }, Math.min(espera, 2_000_000_000));
    this.timer.unref();
  }

  private async contar(x: Obra, sinal: AbortSignal) {
    const duracao = Math.max(1, Math.round((this.agora() - x.inicio!) / 60000));
    sinal.throwIfAborted();
    if (!x.falha) {
      const t = this.tempos[x.tamanho]; t.unshift(duracao); t.length = Math.min(t.length, 11);
      this.medicoes.unshift({ id: x.id, tamanho: x.tamanho, temposMs: x.temposMs });
      this.medicoes.splice(33);
    }
    if (x.falha) this.guardar(x, x.falha);
    const i = this.fila.findIndex(o => o.id === x.id);
    if (i >= 0) this.fila.splice(i, 1);
    this.salvar();
    if (x.falha && x.copia) { try { this.m.largar(x.copia); } catch (e) { console.error('[obra]', e); } }
    try { await this.o.contar(x, x.falha ? `A obra parou. ${x.falha} ${x.resumo}` : `No ar em ${duracao} min. ${x.resumo}`, x.pedido); }
    catch (e) { console.error('[obra] aviso', e); }
  }

  private medir(x: Obra, fase: Medida) {
    const inicio = performance.now();
    return () => {
      const t = x.temposMs ??= {};
      t[fase] = (t[fase] ?? 0) + Math.round(performance.now() - inicio);
    };
  }

  private async rodada(x: Obra, sinal: AbortSignal, revisao: boolean, leve = x.tamanho === 'pequena' && !x.arquivos?.some(noNucleo)) {
    const pasta = this.m.copia(x.copia!);
    const reaplicar = !revisao && x.antiga && 'Reaplique esta diferença preservando mudanças recentes:\n' + x.antiga;
    writeFileSync(path.join(pasta, '.pedido-da-obra.txt'), [x.pedido, x.resumo, x.problemas, reaplicar].filter(Boolean).join('\n\n'));
    const ia = x.motor === 'juntos' ? (revisao ? 'codex' : 'claude') : x.motor ?? 'codex';
    const listar = async () => (await this.o.contas(ia)).filter(c => c.ia === ia && (ia !== 'codex' || !pessoalDoCodex(c.pasta)));
    let contas = await listar();
    sinal.throwIfAborted();
    if (!contas.length) throw new Error(ia === 'codex' ? 'Nenhuma conta de trabalho do Codex disponível.' : 'Claude indisponível em Ajustes.');
    const livres = contas.filter(c => (!c.limiteAte || Date.parse(c.limiteAte) <= this.agora()) && (c.usado ?? 0) < 100)
      .sort((a, b) => (a.usado ?? 100) - (b.usado ?? 100));
    for (const conta of livres) {
      sinal.throwIfAborted();
      x.ia = ia; x.conta = conta.nome ?? conta.id ?? 'Padrão do computador'; x.contaId = conta.id; this.salvar();
      const foco = leve ? '\nMudança local. Confira só a diferença, os usos afetados e o teste novo. Os testes já rodam em paralelo.' : '';
      const implementar = TRABALHO + (x.arquivos?.length ? '\nArquivos previstos: ' + x.arquivos.join(', ') : '')
        + (leve ? '\nRode só o teste novo. O sistema confere os tipos e os demais testes afetados.' : '');
      const executar = () => this.o.rodar(x.bot, revisao ? REVISAO + foco : implementar, ia, revisao, { pasta, sinal, contaId: conta.id, leve, escrevendo: () => {
        if (!sinal.aborted && x.etapa === 'achando a causa') { x.etapa = 'escrevendo'; this.salvar(); }
      } });
      for (let tentativa = 0; ; tentativa++) {
        try {
          const r = await executar();
          sinal.throwIfAborted();
          if (r.rodada.estado !== 'falhou') return r.transcricao.resultado;
          if (r.limite) break;
          throw new Error(r.transcricao.resultado || 'A rodada falhou.');
        } catch (e) {
          sinal.throwIfAborted();
          if (tentativa >= 2) throw e;
          await esperar(500, undefined, { signal: sinal });
        }
      }
    }
    if (livres.length) contas = await listar();
    sinal.throwIfAborted();
    delete x.conta; delete x.contaId; delete x.ia;
    const horas = contas.map((c) => Date.parse(c.limiteAte ?? '') || this.agora() + 900000).filter((t) => t > this.agora());
    x.ate = horas.length ? Math.min(...horas) : this.agora() + 900000;
    x.etapa = 'esperando'; this.salvar();
    return null;
  }

  private async revisar(x: Obra, sinal: AbortSignal, r: Conferida): Promise<Parecer | null> {
    const antigos = r.arquivos.filter(a => !a.novo && a.caminho.startsWith('tests/')).map(a => a.caminho);
    const aviso = antigos.length ? 'Exija justificativa pelo comportamento pedido para cada teste existente alterado: ' + antigos.join(', ') + '\n' : '';
    writeFileSync(path.join(this.m.copia(x.copia!), '.diferenca-da-obra.txt'), aviso + r.diferenca);
    const leve = x.tamanho === 'pequena' && !antigos.length && !r.atencao.length && r.arquivos.length <= 4
      && r.diferenca.length <= 12000 && !r.arquivos.some(a => noNucleo(a.caminho));
    for (let i = 0; i < 3; i++) {
      const resposta = await this.rodada(x, sinal, true, leve);
      if (resposta === null) return null;
      const v = parecer(resposta);
      if (v) return v;
    }
    throw new Error('A revisão veio incompleta três vezes.');
  }

  private async fazer(x: Obra, sinal: AbortSignal) {
    x.inicio ??= this.agora(); delete x.ate;
    if (x.falha) return this.contar(x, sinal);
    const m = x.copia && this.m.achar(x.copia);
    if (m && m.estado === 'no-ar') {
      if (existsSync(path.join(this.m.pasta, 'pendente.json'))) { x.ate = this.agora() + 5000; return; }
      return this.contar(x, sinal);
    }
    if (m && m.estado === 'pronta' && existsSync(path.join(this.m.pasta, 'pendente.json'))) {
      x.ate = this.agora() + 5000;
      return;
    }
    if (m && m.estado === 'desfeita') {
      if (!m.motivo || x.voltou) throw new Error(m.motivo || 'Melhoria desfeita em Ajustes.');
      await this.o.contar(x, `${m.motivo}. Vou tentar mais uma vez.`, x.pedido);
      sinal.throwIfAborted();
      x.voltou = true; x.problemas = m.motivo; x.copia = undefined; x.resumo = ''; x.voltas = x.revisoes = 0;
    }
    for (;;) {
      sinal.throwIfAborted();
      if (!x.copia) {
        x.etapa = 'achando a causa'; this.salvar();
        const fim = this.medir(x, 'copia');
        try { x.copia = (await this.m.abrirObra(x.bot, x.pedido, sinal)).id; } finally { fim(); }
        sinal.throwIfAborted();
      }
      const id = x.copia;
      if (!x.resumo) {
        x.etapa = x.voltas ? 'escrevendo' : 'achando a causa'; this.salvar();
        const fim = this.medir(x, 'implementacao');
        const resposta = await this.rodada(x, sinal, false).finally(fim);
        sinal.throwIfAborted();
        if (resposta === null) return;
        x.resumo = resposta.slice(0, 1500);
      }
      x.etapa = 'testando'; this.salvar();
      let leitura: Promise<Parecer | null> | undefined;
      const r = await this.m.conferir(id, true, sinal, async dados => {
        x.arquivos = caminhos(dados.arquivos.map(a => a.caminho));
        x.etapa = 'revisando'; this.salvar();
        const fim = this.medir(x, 'revisao');
        leitura = this.revisar(x, sinal, dados).finally(fim);
        await leitura;
        if (!sinal.aborted && !x.ate) { x.etapa = 'testando'; this.salvar(); }
      }, ms => {
        const t = x.temposMs ??= {};
        t.testes = (t.testes ?? 0) + ms;
      });
      sinal.throwIfAborted();
      if (x.ate) return;
      let problemas = r.problemas;
      if (r.ok) {
        const v = await leitura;
        if (!v) throw new Error('Falta a revisão da obra.');
        x.revisoes++;
        problemas = v.problemas;
        if (v.ok !== true && !problemas.length) problemas = ['A revisão recusou a diferença sem explicar.'];
        if (!problemas.length) {
          sinal.throwIfAborted();
          if (this.entregue) return;
          const riscos = r.arquivos.filter(a => noNucleo(a.caminho)).map(a => a.caminho);
          if (v.perigo) riscos.push(v.perigo);
          const juiz = this.juizes.get(x);
          if (juiz && !riscos.length) {
            await Promise.race([juiz, esperar(60_000, undefined, { signal: sinal, ref: false })]);
            sinal.throwIfAborted();
          }
          if (this.entregue) return;
          if (!x.dele) riscos.push('Não consegui confirmar que você pediu esta mudança.');
          if (riscos.length && x.aprovada !== id + r.chave) {
            if (r.diferenca.length > 60000) throw new Error('A diferença não cabe no cartão. Preciso dividir o pedido.');
            x.etapa = 'aguardando seu sim'; this.salvar();
            const sim = await this.o.aprovar(x.bot, x.resumo.slice(0, 300), `${riscos.join('\n')}\n${r.testes}\nDá para desfazer em Ajustes.\n\n${r.diferenca}`, sinal);
            sinal.throwIfAborted();
            if (!sim) throw new Error('Sem aprovação, deixei o programa como estava.');
            x.aprovada = id + r.chave; this.salvar();
          }
          // A guarda suporta uma instalação por abertura. A outra cópia continua na fila.
          if (this.entregue) return;
          if (existsSync(path.join(this.m.pasta, 'pendente.json'))) { x.ate = this.agora() + 5000; this.salvar(); return; }
          const fim = this.medir(x, 'instalacao');
          if (!this.m.mudancas(id, true).conflito) {
            x.antiga = r.diferenca;
            try { this.m.porNoLugar(id, r.chave, x.resumo, true); } finally { fim(); }
            x.etapa = 'reabrindo'; this.entregue = true; this.salvar();
            if (!this.o.reabrir(x.resumo)) await this.o.contar(x, 'Mudança pronta. Feche e abra o DarkLune para valer.', x.pedido);
            return;
          }
          r.conflito = true;
        }
      }
      if (r.conflito && !x.refeita) {
        x.antiga = 'O programa mudou.\n' + juntar(x.antiga, r.diferenca);
        x.refeita = true; x.copia = undefined; x.resumo = ''; this.salvar(); this.m.largar(id);
        continue;
      }
      x.problemas = problemas.join('\n') || 'O programa mudou de novo durante a revisão.';
      if (r.conflito || x.revisoes >= 4 || ++x.voltas > 6) throw new Error(x.problemas);
      x.problemas += '\nÚltimo resumo: ' + x.resumo; x.resumo = ''; this.salvar();
    }
  }
}
