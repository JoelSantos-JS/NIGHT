import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { setTimeout as esperar } from 'node:timers/promises';
import path from 'node:path';
import { CHEGOU_NO_LIMITE } from '../bots/runner.ts';
import type { Orquestra } from '../bots/orquestra.ts';
import type { Melhorias } from './melhorias.ts';

const TEMPO = { pequena: 15, media: 35, grande: 80 };
const NUCLEO = new Set(['src/casa/aprovacoes.ts', 'src/casa/melhorias.ts', 'src/casa/obras.ts', 'src/casa/cofre.ts',
  'src/agents/env.ts', 'src/app/melhoria-guarda.mjs', 'src/app/sempre-aberto.mjs', 'src/app/reabrir.ts']);
type IA = 'claude' | 'codex';
type Tamanho = keyof typeof TEMPO;
type Origem = { bot: string; canal: string; fio: string | null };
type Etapa = 'fila' | 'achando a causa' | 'escrevendo' | 'testando' | 'revisando' | 'esperando' | 'aguardando seu sim' | 'reabrindo';
interface Obra extends Origem {
  id: string; pedido: string; tamanho: Tamanho; criada: number; inicio?: number; etapa: Etapa; dele: boolean;
  copia?: string; ia?: IA; voltas: number; revisoes: number; resumo: string; problemas: string;
  ate?: number; refeita?: boolean; voltou?: boolean; antiga?: string; falha?: string;
}
type Parada = Pick<Obra, 'id' | 'pedido' | 'tamanho' | 'antiga'> & { motivo: string };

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
  contas(): Promise<{ ia: IA; limiteAte: string | null }[]>;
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
Independentemente de defeitos, descreva em perigo se retira o sim do dono para gastar, publicar, mandar para fora, apagar ou acessar senha, ou envia dados para fora. Senão use null.`;

export class Obras {
  private readonly m: Melhorias;
  private readonly arquivo: string;
  private readonly agora: () => number;
  private readonly juizes = new WeakMap<Obra, Promise<void>>();
  private readonly historico: Parada[] = [];
  private readonly fila: Obra[] = [];
  private readonly tempos: Record<Tamanho, number[]> = { pequena: [], media: [], grande: [] };
  private timer?: NodeJS.Timeout;
  private controle?: AbortController;
  private ativa?: Promise<void>;
  private fechada = false;
  private entregue = false;

  constructor(private o: Opcoes) {
    this.m = o.melhorias; this.agora = o.agora ?? Date.now;
    this.arquivo = path.join(this.m.pasta, 'obras.json');
    if (existsSync(this.arquivo)) {
      const { fila, tempos, historico = [] } = JSON.parse(readFileSync(this.arquivo, 'utf8'));
      this.historico = historico; this.fila = fila; this.tempos = tempos;
    }
  }

  private salvar() {
    mkdirSync(this.m.pasta, { recursive: true });
    writeFileSync(this.arquivo + '.nova', JSON.stringify({ historico: this.historico, fila: this.fila, tempos: this.tempos }));
    renameSync(this.arquivo + '.nova', this.arquivo);
  }

  ver() {
    let minutos = 0;
    return this.fila.map(({ id, tamanho, inicio, criada, pedido, etapa, ate, bot, voltas }) => {
      const t = [...this.tempos[tamanho]].sort((a, b) => a - b); const meio = t.length >> 1;
      const mediana = t.length ? (t[meio]! + t[(t.length - 1) >> 1]!) / 2 : TEMPO[tamanho];
      const passou = (this.agora() - (inicio ?? criada)) / 60000;
      minutos += Math.max(1, Math.ceil(mediana - (inicio == null ? 0 : passou))) + (ate ? Math.max(0, Math.ceil((ate - this.agora()) / 60000)) : 0);
      const atrasada = inicio != null && passou >= mediana;
      return { id, bot, pedido, etapa, ate, passou: Math.floor(passou), minutos, atrasada, volta: voltas + 1 };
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
    this.historico.unshift({ id, pedido, tamanho, motivo, antiga });
    this.historico.splice(3);
  }

  comecar(origem: Origem, pedido: string, tamanho: string, juiz: Promise<boolean>, continuar?: string) {
    const anterior = this.historico.find(p => p.id === continuar);
    if (continuar && !anterior) throw new Error('Obra parada não encontrada.');
    if (anterior) { pedido = anterior.pedido; tamanho = anterior.tamanho; }
    if (!pedido || !Object.hasOwn(TEMPO, tamanho)) throw new Error('informe o pedido e o tamanho');
    const nao = this.m.impede(); if (nao) throw new Error(nao);
    const x: Obra = { ...origem, id: randomUUID(), tamanho: tamanho as Tamanho, pedido, criada: this.agora(), etapa: 'fila', dele: false, voltas: 0, revisoes: 0, resumo: '', problemas: '' };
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

  parar(id?: string) {
    const i = id ? this.fila.findIndex((x) => x.id === id) : 0;
    const x = this.fila[i]; if (!x || x.etapa === 'reabrindo') return false;
    if (!i) this.controle?.abort();
    this.guardar(x, 'Parada pelo dono.');
    this.fila.splice(i, 1); this.salvar();
    if (!i) this.iniciar();
    if (x.copia) void Promise.resolve(this.ativa).then(() => this.m.largar(x.copia!)).catch(console.error);
    return true;
  }

  pararTudo() {
    let parou = false;
    for (const x of [...this.fila].reverse()) if (this.parar(x.id)) parou = true;
    return parou;
  }

  async fechar() {
    this.fechada = true; clearTimeout(this.timer); this.controle?.abort(); await this.ativa;
  }

  iniciar() {
    clearTimeout(this.timer);
    const x = this.fila[0];
    if (!x || this.ativa || this.fechada || this.entregue) return;
    const espera = Math.max(0, (x.ate ?? 0) - this.agora());
    this.timer = setTimeout(() => {
      if (x.ate && x.ate > this.agora()) return this.iniciar();
      this.controle = new AbortController();
      const sinal = this.controle.signal;
      this.ativa = this.fazer(x, sinal).catch(async (e: Error) => {
        if (sinal.aborted) return;
        if (x.etapa === 'reabrindo' && !x.falha && x.copia && this.m.achar(x.copia).estado === 'no-ar') throw e;
        x.falha = e.message; this.salvar();
        await this.contar(x, sinal);
      }).catch((e) => { console.error('[obra]', e); x.ate = this.agora() + 60000; })
        .finally(() => { this.ativa = undefined; this.controle = undefined; this.iniciar(); });
    }, Math.min(espera, 2_000_000_000));
    this.timer.unref();
  }

  private async contar(x: Obra, sinal: AbortSignal) {
    const duracao = Math.max(1, Math.round((this.agora() - x.inicio!) / 60000));
    sinal.throwIfAborted();
    if (!x.falha) { const t = this.tempos[x.tamanho]; t.unshift(duracao); t.length = Math.min(t.length, 11); }
    if (x.falha) this.guardar(x, x.falha);
    const i = this.fila.findIndex(o => o.id === x.id);
    if (i >= 0) this.fila.splice(i, 1);
    this.salvar();
    if (x.falha && x.copia) { try { this.m.largar(x.copia); } catch (e) { console.error('[obra]', e); } }
    try { await this.o.contar(x, x.falha ? `A obra parou. ${x.falha} ${x.resumo}` : `No ar em ${duracao} min. ${x.resumo}`, x.pedido); }
    catch (e) { console.error('[obra] aviso', e); }
  }

  private async rodada(x: Obra, sinal: AbortSignal, revisao: boolean) {
    const pasta = this.m.copia(x.copia!);
    const reaplicar = !revisao && x.antiga && 'Reaplique esta diferença preservando mudanças recentes:\n' + x.antiga;
    writeFileSync(path.join(pasta, '.pedido-da-obra.txt'), [x.pedido, x.resumo, x.problemas, reaplicar].filter(Boolean).join('\n\n'));
    let contas = await this.o.contas();
    if (!contas.length) throw new Error('Ligue uma IA em Ajustes.');
    // A revisão abre uma rodada independente, só de leitura. O Claude é reserva por limite.
    const ordem: IA[] = ['codex', 'claude'];
    for (const ia of ordem) {
      sinal.throwIfAborted();
      if (ia === 'claude') {
        const volta = Math.min(...contas.filter(c => c.ia === 'codex').map(c => Date.parse(c.limiteAte ?? '')).filter(t => t > this.agora()));
        if (volta - this.agora() < 3600000) {
          x.ate = volta; x.etapa = 'esperando'; this.salvar();
          return null;
        }
      }
      if (!contas.some((c) => c.ia === ia && (!c.limiteAte || Date.parse(c.limiteAte) <= this.agora()))) continue;
      const executar = () => this.o.rodar(x.bot, revisao ? REVISAO : TRABALHO, ia, revisao, { pasta, sinal, escrevendo: () => {
        if (!sinal.aborted && x.etapa === 'achando a causa') { x.etapa = 'escrevendo'; this.salvar(); }
      } });
      for (let tentativa = 0; ; tentativa++) {
        try {
          const r = await executar();
          sinal.throwIfAborted();
          if (r.rodada.estado !== 'falhou') { if (!revisao) x.ia = ia; return r.transcricao.resultado; }
          if (CHEGOU_NO_LIMITE.test([r.transcricao.resultado, ...r.transcricao.outros].join('\n'))) break;
          throw new Error(r.transcricao.resultado || 'A rodada falhou.');
        } catch (e) {
          sinal.throwIfAborted();
          if (tentativa >= 2) throw e;
          await esperar(500, undefined, { signal: sinal });
        }
      }
      contas = await this.o.contas();
      sinal.throwIfAborted();
    }
    const horas = contas.map((c) => Date.parse(c.limiteAte ?? '') || this.agora() + 900000).filter((t) => t > this.agora());
    sinal.throwIfAborted();
    x.ate = horas.length ? Math.min(...horas) : this.agora() + 900000;
    x.etapa = 'esperando'; this.salvar();
    return null;
  }

  private async fazer(x: Obra, sinal: AbortSignal) {
    x.inicio ??= this.agora(); delete x.ate;
    if (x.falha) return this.contar(x, sinal);
    const m = x.copia && this.m.achar(x.copia);
    if (m && m.estado === 'no-ar') {
      if (existsSync(path.join(this.m.pasta, 'pendente.json'))) { x.ate = this.agora() + 5000; return; }
      return this.contar(x, sinal);
    }
    if (m && m.estado === 'desfeita') {
      if (!m.motivo || x.voltou) throw new Error(m.motivo || 'Melhoria desfeita em Ajustes.');
      await this.o.contar(x, `${m.motivo}. Vou tentar mais uma vez.`, x.pedido);
      sinal.throwIfAborted();
      x.voltou = true; x.problemas = m.motivo; x.copia = undefined; x.resumo = ''; x.voltas = x.revisoes = 0;
    }
    for (;;) {
      sinal.throwIfAborted();
      if (!x.copia) { x.etapa = 'achando a causa'; this.salvar(); }
      x.copia ??= (await this.m.abrirObra(x.bot, x.pedido, sinal)).id;
      const id = x.copia;
      if (!x.resumo) {
        x.etapa = x.voltas ? 'escrevendo' : 'achando a causa'; this.salvar();
        const resposta = await this.rodada(x, sinal, false); if (resposta === null) return;
        x.resumo = resposta.slice(0, 1500);
      }
      x.etapa = 'testando'; this.salvar();
      const r = await this.m.conferir(id, true, sinal);
      sinal.throwIfAborted();
      let problemas = r.problemas;
      if (r.ok) {
        x.etapa = 'revisando'; this.salvar();
        const antigos = r.arquivos.filter((a) => !a.novo && a.caminho.startsWith('tests/')).map((a) => a.caminho);
        const aviso = antigos.length ? 'Exija justificativa pelo comportamento pedido para cada teste existente alterado: ' + antigos.join(', ') + '\n' : '';
        writeFileSync(path.join(this.m.copia(id), '.diferenca-da-obra.txt'), aviso + r.diferenca);
        let v: Parecer | null = null;
        for (let i = 0; i < 3 && !v; i++) {
          const resposta = await this.rodada(x, sinal, true); if (resposta === null) return;
          v = parecer(resposta);
        }
        if (!v) throw new Error('A revisão veio incompleta três vezes.');
        x.revisoes++;
        problemas = v.problemas;
        if (v.ok !== true && !problemas.length) problemas = ['A revisão recusou a diferença sem explicar.'];
        if (!problemas.length) {
          sinal.throwIfAborted();
          const riscos = r.arquivos.filter((a) => NUCLEO.has(a.caminho)).map((a) => a.caminho);
          if (v.perigo) riscos.push(v.perigo);
          const juiz = this.juizes.get(x);
          if (juiz && !riscos.length) {
            await Promise.race([juiz, esperar(60_000, undefined, { signal: sinal, ref: false })]);
            sinal.throwIfAborted();
          }
          if (!x.dele) riscos.push('Não consegui confirmar que você pediu esta mudança.');
          if (riscos.length) {
            if (r.diferenca.length > 60000) throw new Error('A diferença não cabe no cartão. Preciso dividir o pedido.');
            x.etapa = 'aguardando seu sim'; this.salvar();
            const sim = await this.o.aprovar(x.bot, x.resumo.slice(0, 300), `${riscos.join('\n')}\n${r.testes}\nDá para desfazer em Ajustes.\n\n${r.diferenca}`, sinal);
            sinal.throwIfAborted();
            if (!sim) throw new Error('Sem aprovação, deixei o programa como estava.');
          }
          if (!this.m.mudancas(id, true).conflito) {
            x.antiga = r.diferenca;
            this.m.porNoLugar(id, r.chave, x.resumo, true);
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
