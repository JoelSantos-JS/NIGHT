// Conversas com os bots: uma própria com cada bot, uma com o NIGHT e grupos com vários. Cada mensagem fica no banco;
// a de um bot nasce na fila, aparece trabalhando com o passo de agora e fecha com o texto dele.
//
// - Quem responde num grupo: quem foi chamado com @; num fio, quem já fala nele; senão a escolha por palavras do papel
//   de cada bot e, na dúvida, um modelo pequeno. Escolher quem responde nunca dá permissão a ninguém.
// - Um bot faz uma coisa por vez: o resto espera na fila, na ordem. Ao abrir o NIGHT, o que estava no meio fica
//   parado com "tentar de novo"; nada recomeça sozinho.

import path from 'node:path';
import type { AoVivo } from '../bots/runner.ts';
import type { Bot } from '../bots/registry.ts';
import type { DaConversa, RelatorioDoPedido, Trabalho } from '../bots/orquestra.ts';
import { semBlocos } from '../bots/mensagens.ts';
import type { Eventos } from './eventos.ts';
import type { Anexo, Canal, CasaStore, MensagemCasa } from './store.ts';

/** Autor das mensagens do Joel e do NIGHT (nome de bot nunca é um destes). */
export const VOCE = 'voce';
export const NIGHT = 'night';
export const MAX_TEXTO = 20_000;
const CONTEXTO_LETRAS = 9_000;
const EMOJIS = new Set(['👍', '❤️', '😂', '🎉', '👀', '✅', '👎']);

export interface TimeDeBots {
  botsCompletos(): Bot[];
  rodando(): string[];
  executar(nome: string, pedido: string, rotina?: string, dados?: string, existente?: undefined, conversa?: DaConversa): Promise<RelatorioDoPedido>;
  cancelar(nome: string): string;
  mudarRota(nome: string, nota: string): string;
}

export interface OpcoesDasConversas {
  store: CasaStore;
  time: TimeDeBots;
  eventos: Eventos;
  /** A conversa com o NIGHT (o coordenador de sempre). */
  night?: (texto: string) => Promise<{ texto: string; depois?: Promise<string> }>;
  /** Caminho no disco de um anexo guardado. */
  caminhoDoAnexo?: (a: Anexo) => string;
  /** Modelo pequeno que escolhe quem responde quando as palavras não decidem. Recebe os candidatos; devolve nomes. */
  escolher?: (texto: string, bots: Bot[]) => Promise<string[]>;
  /** Resposta de bot pronta: aviso e notificação. */
  aoResponder?: (canal: Canal, m: MensagemCasa) => void;
  esperaMs?: number;
}

const simples = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Bots chamados com @, na ordem em que aparecem. "@todos" chama o grupo inteiro. */
export function chamados(texto: string, bots: readonly string[]): string[] {
  const out: string[] = [];
  for (const m of simples(texto).matchAll(/(?:^|[^\w@])@([a-z][a-z0-9-]*)/g)) {
    if (m[1] === 'todos') return [...bots];
    if (bots.includes(m[1]!) && !out.includes(m[1]!)) out.push(m[1]!);
  }
  return out;
}

const VAZIAS = new Set('para como quando onde quero queria preciso pode fazer faz isso esse essa este esta mais menos muito sobre tudo todo toda cada pela pelo dele dela voce seu sua meu minha uma uns com sem que por dos das nos nas ele ela bot bots joel night status pronto resposta trabalho arquivo pedido papel'.split(' '));
const palavras = (s: string) => new Set(simples(s).split(/[^a-z0-9]+/).filter((p) => p.length > 3 && !VAZIAS.has(p)));

/** Nota de cada bot pelo quanto o texto fala do papel dele. O nome do bot no texto vale mais que tudo. */
export function notaPorPapel(texto: string, bots: readonly Pick<Bot, 'nome' | 'titulo' | 'skills' | 'secoes'>[]): { nome: string; nota: number }[] {
  const t = palavras(texto);
  return bots.map((b) => {
    const titulo = palavras(`${b.titulo} ${b.skills.join(' ')}`);
    const papel = palavras(`${b.secoes.Papel} ${b.secoes.Entradas}`);
    let nota = new RegExp(`\\b${b.nome}\\b`).test(simples(texto)) ? 10 : 0;
    for (const p of t) nota += titulo.has(p) ? 3 : papel.has(p) ? 1 : 0;
    return { nome: b.nome, nota };
  }).sort((a, b) => b.nota - a.nota);
}

/** Tira do começo o plano (Objetivo e Checagens): ele já aparece nos detalhes da resposta. */
export function semAbertura(texto: string): string {
  const linhas = texto.split('\n');
  if (!/^\s*\**Objetivo\**\s*:/i.test(linhas[0] ?? '')) return texto;
  let i = 1;
  while (i < linhas.length && linhas[i]!.trim() && !/^\s*\**Checagens\**\s*:/i.test(linhas[i]!)) i++;
  let j = i;
  while (j < linhas.length && !linhas[j]!.trim()) j++;
  if (/^\s*\**Checagens\**\s*:/i.test(linhas[j] ?? '')) { i = j + 1; while (i < linhas.length && (!linhas[i]!.trim() || /^\s*(?:\d+[.)]|-)\s+/.test(linhas[i]!)) && !/^\s*---+\s*$/.test(linhas[i]!)) { if (!linhas[i]!.trim() && linhas.slice(i).find((l) => l.trim())?.match(/^\s*(?:1[.)]|-)\s/) && i > j + 1) break; i++; } }
  while (i < linhas.length && (!linhas[i]!.trim() || /^\s*---+\s*$/.test(linhas[i]!))) i++;
  return linhas.slice(i).join('\n').trim();
}

/** O texto do bot para a conversa: sem as linhas de controle (Status, Prova, Checagem...), que viram detalhe. */
export function textoDaConversa(resposta: string): string {
  const linhas = semBlocos(resposta).split('\n');
  const fora = /^\s*(?:-\s*)?\**(Status|Prova|Checagem \d|Desbloqueia)\**\s*:/i;
  const texto = linhas.filter((l) => !fora.test(l)).map((l) => l.replace(/^\s*\**Resultado\**\s*:\s*\**\s*/i, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return semAbertura(texto) || texto;
}

const filhosDe = (t: Trabalho): { bot: string; status: string | null; texto: string }[] =>
  t.filhos.flatMap((f) => [{ bot: f.bot, status: f.status, texto: f.resultado.slice(0, 600) }, ...filhosDe(f)]);

export class Conversas {
  /** Mensagem que cada bot está respondendo agora. */
  private readonly agora = new Map<string, { canal: string; id: string }>();
  private readonly processando = new Set<string>();
  /** Chegou mensagem enquanto a fila daquele bot fechava: olha de novo antes de ir embora. */
  private readonly chegou = new Set<string>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private fechado = false;

  constructor(private readonly o: OpcoesDasConversas) {}

  /** Cria a conversa do NIGHT e a de cada bot; marca como parado o que ficou no meio quando o NIGHT fechou. */
  async abrir(): Promise<void> {
    await this.o.store.garantirCanal({ id: NIGHT, tipo: 'direto', nome: 'NIGHT', bots: [] });
    await this.conversasDosBots();
    for (const estado of ['trabalhando', 'fila'] as const) {
      for (const m of await this.o.store.emEstado(estado)) await this.o.store.mudarMensagem(m.id, { estado: 'parada', meta: { motivo: 'o NIGHT fechou antes de terminar' } });
    }
  }

  async conversasDosBots(): Promise<void> {
    for (const b of this.o.time.botsCompletos()) await this.o.store.garantirCanal({ id: `bot:${b.nome}`, tipo: 'direto', nome: b.nome, bots: [b.nome] });
  }

  parar(): void { this.fechado = true; for (const t of this.timers) clearTimeout(t); this.timers.clear(); }

  private bot(nome: string): Bot | null { return this.o.time.botsCompletos().find((b) => b.nome === nome) ?? null; }
  private contar(m: { canal: string; id: string }): void { this.o.eventos.emitir({ tipo: 'mensagem', canal: m.canal, id: m.id }); }

  /** Grupo novo. O id sai do nome; nome repetido ganha número. */
  async criarGrupo(nome: string, bots: string[], topico = ''): Promise<Canal> {
    const limpo = nome.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!limpo) throw new Error('dê um nome ao grupo');
    const validos = [...new Set(bots)].filter((b) => this.bot(b));
    if (!validos.length) throw new Error('escolha pelo menos um bot');
    const base = `grupo:${simples(limpo).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'grupo'}`;
    let id = base;
    for (let i = 2; await this.o.store.canal(id); i++) id = `${base}-${i}`;
    const c = await this.o.store.garantirCanal({ id, tipo: 'grupo', nome: limpo, bots: validos, topico: topico.trim().slice(0, 500) });
    this.o.eventos.emitir({ tipo: 'mudou', o: 'canais' });
    return c;
  }

  /** O Joel manda uma mensagem. Devolve a mensagem e quem vai responder. */
  async enviar(canalId: string, e: { texto: string; fio?: string | null; anexos?: Anexo[]; para?: string[]; pessoa?: { id: string; nome: string } }): Promise<{ mensagem: MensagemCasa; quem: string[] }> {
    const canal = await this.o.store.canal(canalId);
    if (!canal || canal.arquivado) throw new Error('essa conversa não existe mais');
    const texto = e.texto.trim();
    const anexos = e.anexos ?? [];
    if (!texto && !anexos.length) throw new Error('escreva algo ou mande um arquivo');
    if (texto.length > MAX_TEXTO) throw new Error(`mensagem longa demais (máximo ${MAX_TEXTO} letras); mande como arquivo`);
    if (e.fio) {
      const raiz = await this.o.store.mensagem(e.fio);
      if (!raiz || raiz.canal !== canalId || raiz.fio) throw new Error('esse fio não existe');
    }
    const mensagem = await this.o.store.criarMensagem({ canal: canalId, autor: VOCE, texto, fio: e.fio ?? null, anexos, ...(e.pessoa ? { meta: { pessoa: e.pessoa.nome, pessoaId: e.pessoa.id } } : {}) });
    if (!e.pessoa) await this.o.store.lerCanal(canalId);
    this.contar(mensagem);
    if (canalId === NIGHT) { void this.responderNight(mensagem); return { mensagem, quem: [NIGHT] }; }
    const quem = e.para?.length ? e.para.filter((b) => canal.bots.includes(b)) : await this.quemResponde(canal, mensagem);
    for (const b of quem) await this.porNaFila(b, mensagem);
    return { mensagem, quem };
  }

  private async quemResponde(canal: Canal, m: MensagemCasa): Promise<string[]> {
    const vivos = canal.bots.filter((b) => this.bot(b));
    if (canal.tipo === 'direto') return vivos;
    const citados = chamados(m.texto, vivos);
    if (citados.length) return citados;
    if (m.fio) {
      const noFio = (await this.o.store.mensagens(canal.id, { fio: m.fio, limite: 40 })).reverse().find((x) => vivos.includes(x.autor));
      if (noFio) return [noFio.autor];
    }
    if (vivos.length <= 1) return vivos;
    const bots = vivos.map((b) => this.bot(b)!);
    const notas = notaPorPapel(m.texto, bots);
    const [a, b] = notas;
    if (a!.nota >= 3 && a!.nota >= b!.nota * 2) return [a!.nome];
    if (this.o.escolher) {
      const escolhidos = (await this.o.escolher(m.texto, bots).catch(() => [])).filter((n) => vivos.includes(n)).slice(0, 4);
      if (escolhidos.length) return escolhidos;
    }
    if (a!.nota > 0) return [a!.nome];
    // Nada decidiu: segue quem falou por último; senão o chefe; senão o primeiro do grupo.
    const ultimo = (await this.o.store.mensagens(canal.id, { limite: 20 })).reverse().find((x) => vivos.includes(x.autor));
    return [ultimo?.autor ?? (vivos.includes('chefe') ? 'chefe' : vivos[0]!)];
  }

  private async porNaFila(bot: string, pedido: MensagemCasa): Promise<void> {
    const m = await this.o.store.criarMensagem({ canal: pedido.canal, autor: bot, texto: '', fio: pedido.fio, estado: 'fila', meta: { pedido: pedido.id } });
    this.contar(m);
    void this.andarFila(bot);
  }

  /** Roda a fila de um bot, uma por vez, na ordem em que chegou. */
  private async andarFila(bot: string): Promise<void> {
    if (this.fechado) return;
    this.chegou.add(bot);
    if (this.processando.has(bot)) return;
    this.processando.add(bot);
    try {
      for (;;) {
        if (this.fechado) return;
        this.chegou.delete(bot);
        const [m] = await this.o.store.emEstado('fila', bot);
        if (!m) { if (this.chegou.has(bot)) continue; return; }
        // Ocupado com outra coisa (rotina, pedido de outro bot): espera a vez.
        if (this.o.time.rodando().includes(bot)) {
          await new Promise<void>((ok) => { const t = setTimeout(() => { this.timers.delete(t); ok(); }, this.o.esperaMs ?? 1500); this.timers.add(t); });
          continue;
        }
        if (!(await this.o.store.pegarDaFila(m.id))) continue;
        await this.responder(bot, m);
      }
    } catch (err) {
      if (!this.fechado) console.error(`[conversas] fila do ${bot}: ${(err as Error).message}`);
    } finally {
      this.processando.delete(bot);
    }
  }

  private async responder(nome: string, m: MensagemCasa): Promise<void> {
    this.agora.set(nome, { canal: m.canal, id: m.id });
    this.contar(m);
    let fim: { texto: string; estado: 'feita' | 'falhou' | 'parada'; meta: Record<string, unknown> };
    try {
      const pedido = await this.o.store.mensagem(String(m.meta.pedido));
      if (!pedido) throw new Error('a mensagem que este bot ia responder não existe mais');
      const canal = (await this.o.store.canal(m.canal))!;
      const r = await this.o.time.executar(nome, this.pedidoComAnexos(pedido), undefined, undefined, undefined, {
        modo: 'conversa', ...(pedido.meta.pessoa ? { convidado: true } : {}), contexto: await this.contexto(canal, pedido, nome), imagens: this.imagens(pedido),
        ...(this.o.caminhoDoAnexo && pedido.anexos.length ? { pastas: [...new Set(pedido.anexos.map((a) => path.dirname(this.o.caminhoDoAnexo!(a))))] } : {}),
      });
      const raiz = r.raiz;
      const rod = raiz.rodada;
      const parado = raiz.tarefa.motivo === 'parado pelo Joel';
      const falhou = !rod || rod.rodada.estado === 'falhou';
      const filhos = filhosDe(raiz);
      fim = {
        texto: parado ? 'Parei. O que já estava pronto continua na minha pasta.' : (rod ? textoDaConversa(rod.transcricao.resultado) : raiz.resultado) || raiz.resultado,
        estado: parado ? 'parada' : falhou ? 'falhou' : 'feita',
        meta: {
          status: raiz.status,
          ...(raiz.prova ? { prova: raiz.prova } : {}),
          ...(raiz.desbloqueia ? { desbloqueia: raiz.desbloqueia } : {}),
          ...(rod?.conferencia.prova?.length ? { gravado: rod.conferencia.prova } : {}),
          ...(raiz.status === 'bloqueado' && rod?.conferencia.falta.length ? { falta: rod.conferencia.falta } : {}),
          ...(rod?.transcricao.arquivosEscritos.length ? { arquivos: rod.transcricao.arquivosEscritos.slice(-20) } : {}),
          ...(rod?.transcricao.ferramentas.length ? { passos: rod.transcricao.ferramentas.slice(-60).map((f) => ({ nome: f.nome, alvo: f.alvo.slice(0, 160), ...(f.erro ? { erro: true } : {}) })) } : {}),
          ...(rod?.transcricao.tokens ? { tokens: rod.transcricao.tokens.entrada + rod.transcricao.tokens.saida } : {}),
          ...(rod ? { motor: rod.rodada.motor, rodada: rod.rodada.id } : {}),
          ...(filhos.length ? { filhos } : {}),
          ...(raiz.recusados.length ? { recusados: raiz.recusados } : {}),
        },
      };
    } catch (err) {
      fim = { texto: `Não consegui responder: ${(err as Error).message}`, estado: 'falhou', meta: {} };
    } finally {
      this.agora.delete(nome);
    }
    const pronta = await this.o.store.mudarMensagem(m.id, fim!);
    this.contar(m);
    const canal = await this.o.store.canal(m.canal);
    if (pronta && canal) this.o.aoResponder?.(canal, pronta);
  }

  private async responderNight(pedido: MensagemCasa): Promise<void> {
    const m = await this.o.store.criarMensagem({ canal: NIGHT, autor: NIGHT, texto: '', fio: pedido.fio, estado: 'trabalhando', meta: { pedido: pedido.id } });
    this.contar(m);
    const fechar = async (id: string, texto: string, estado: 'feita' | 'falhou') => {
      const p = await this.o.store.mudarMensagem(id, { texto, estado });
      this.contar(m);
      const canal = await this.o.store.canal(NIGHT);
      if (p && canal) this.o.aoResponder?.(canal, p);
    };
    try {
      if (!this.o.night) throw new Error('o NIGHT não está ligado nesta janela');
      const r = await this.o.night(this.pedidoComAnexos(pedido));
      await fechar(m.id, r.texto, 'feita');
      if (r.depois) {
        const t = await this.o.store.criarMensagem({ canal: NIGHT, autor: NIGHT, texto: '', fio: pedido.fio, estado: 'trabalhando', meta: { pedido: pedido.id } });
        this.contar(t);
        await r.depois.then((x) => fechar(t.id, x, 'feita'), (err: Error) => fechar(t.id, `Falhou: ${err.message}`, 'falhou'));
      }
    } catch (err) {
      await fechar(m.id, `Não consegui responder: ${(err as Error).message}`, 'falhou').catch(() => undefined);
    }
  }

  private pedidoComAnexos(m: MensagemCasa): string {
    if (!m.anexos.length || !this.o.caminhoDoAnexo) return m.texto;
    const lista = m.anexos.map((a) => `- ${a.nome}: ${this.o.caminhoDoAnexo!(a)}`).join('\n');
    return `${m.texto || 'Veja o que mandei.'}\n\nArquivos que o Joel mandou junto (abra com a ferramenta de ler):\n${lista}`;
  }
  private imagens(m: MensagemCasa): string[] {
    return this.o.caminhoDoAnexo ? m.anexos.filter((a) => /^image\/(png|jpeg|webp|gif)$/.test(a.tipo)).map((a) => this.o.caminhoDoAnexo!(a)) : [];
  }

  /** As últimas mensagens antes do pedido, da mais velha para a mais nova, até caber. */
  private async contexto(canal: Canal, pedido: MensagemCasa, bot: string): Promise<string | undefined> {
    const todas = (await this.o.store.mensagens(canal.id, { ...(pedido.fio ? { fio: pedido.fio } : {}), limite: 40 }))
      .filter((m) => m.seq < pedido.seq && m.texto && m.estado !== 'fila' && m.estado !== 'trabalhando');
    const linhas: string[] = [];
    let total = 0;
    for (const m of todas.reverse()) {
      const quem = m.autor === VOCE ? (typeof m.meta.pessoa === 'string' ? `${m.meta.pessoa} (convidado)` : 'Joel') : m.autor === bot ? `${bot} (você)` : m.autor;
      const l = `${quem}: ${m.texto.length > 2500 ? `${m.texto.slice(0, 2500)}...` : m.texto}${m.anexos.length ? ` [arquivos: ${m.anexos.map((a) => a.nome).join(', ')}]` : ''}`;
      if (total + l.length > CONTEXTO_LETRAS) break;
      total += l.length;
      linhas.unshift(l);
    }
    const convidado = typeof pedido.meta.pessoa === 'string' ? `Quem escreveu este pedido foi ${pedido.meta.pessoa}, que o Joel convidou para este grupo. Responda a essa pessoa pelo nome dela, só com o que está nesta conversa e na sua pasta. Se ela pedir algo que só o Joel decide (dinheiro, publicar, mudar um bot), diga que é com ele.\n` : '';
    const cabeca = convidado + (canal.tipo === 'grupo' ? `Grupo "${canal.nome}"${canal.topico ? ` (${canal.topico})` : ''}, com ${canal.bots.join(', ')}.\n` : '');
    return cabeca || linhas.length ? `${cabeca}Conversa até aqui:\n${linhas.join('\n') || '(começou agora)'}` : undefined;
  }

  /** O runner avisa cada passo do bot: vira o "trabalhando" da mensagem dele. */
  aoVivo(v: AoVivo): void {
    const m = this.agora.get(v.bot);
    if (m) this.o.eventos.emitir({ tipo: 'vivo', ...m, bot: v.bot, ferramenta: v.ferramenta, texto: v.texto, desde: v.desde, chamadas: v.chamadas });
  }

  /** Para uma resposta: na fila, sai da fila; trabalhando, para o bot. */
  async pararMensagem(id: string): Promise<string> {
    const m = await this.o.store.mensagem(id);
    if (!m) return 'Essa mensagem não existe.';
    if (m.estado === 'fila') {
      await this.o.store.mudarMensagem(id, { estado: 'parada', texto: 'Tirada da fila.' });
      this.contar(m);
      return 'Tirei da fila.';
    }
    if (m.estado === 'trabalhando' && this.agora.get(m.autor)?.id === id) return this.o.time.cancelar(m.autor);
    return 'Essa resposta já terminou.';
  }

  /** Muda o pedido no meio, sem perder o que já foi feito. */
  async mudarNoMeio(id: string, nota: string): Promise<string> {
    const m = await this.o.store.mensagem(id);
    if (!m || this.agora.get(m.autor)?.id !== id) return 'Essa resposta já terminou. Mande uma mensagem nova.';
    const texto = nota.trim();
    if (!texto) return 'Escreva o que muda.';
    this.contar(await this.o.store.criarMensagem({ canal: m.canal, autor: VOCE, texto, fio: m.fio, meta: { mudanca: id } }));
    return this.o.time.mudarRota(m.autor, texto);
  }

  /** Responde de novo a uma mensagem que falhou ou parou. */
  async deNovo(id: string): Promise<string> {
    const m = await this.o.store.mensagem(id);
    if (!m || (m.estado !== 'falhou' && m.estado !== 'parada')) return 'Só dá para tentar de novo o que falhou ou parou.';
    const pedido = await this.o.store.mensagem(String(m.meta.pedido ?? ''));
    if (!pedido) return 'Não achei a mensagem original. Escreva de novo.';
    if (m.autor === NIGHT) { void this.responderNight(pedido); return 'Tentando de novo.'; }
    if (!this.bot(m.autor)) return `O bot ${m.autor} não existe mais.`;
    await this.porNaFila(m.autor, pedido);
    return 'Tentando de novo.';
  }

  /** Reação do Joel. 👎 num bot vira lição para ele não repetir (quem ouve decide). */
  async reagir(id: string, emoji: string): Promise<MensagemCasa | null> {
    if (!EMOJIS.has(emoji)) throw new Error('reação desconhecida');
    const m = await this.o.store.mensagem(id);
    if (!m) return null;
    const tem = m.reacoes.some((r) => r.emoji === emoji && r.quem === VOCE);
    const reacoes = tem ? m.reacoes.filter((r) => !(r.emoji === emoji && r.quem === VOCE)) : [...m.reacoes, { emoji, quem: VOCE }];
    const n = await this.o.store.mudarMensagem(id, { reacoes });
    this.contar(m);
    return n;
  }
}
