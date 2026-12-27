// A equipe pelo painel: ver, criar, mudar, duplicar e guardar bots, e trazer bots de outros programas. O que a tela
// salva vira o mesmo BOT.md de sempre, conferido pelo mesmo leitor antes de gravar; a versão anterior fica guardada.

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Guarda } from './guarda.ts';
import { lerBot, SECOES, SECOES_OPCIONAIS, type Bot } from '../bots/registry.ts';

export interface FichaDoBot {
  nomeExibicao?: string;
  nome: string; titulo: string; motor: string; modelo: string; provedor: string; reserva: string; autonomia: string; voz: string;
  skills: string[]; podeFalarCom: string[]; conectores: string[]; web: boolean; navegador: boolean; criaBots: boolean; comanda?: boolean; limiteMes: number | null; cor: string; icone: string;
  secoes: Record<string, string>;
  hash?: string;
}

export function fichaDe(b: Bot): FichaDoBot {
  return {
    nome: b.nome, titulo: b.titulo, motor: b.auto ? 'auto' : b.motor, modelo: b.modelo ?? '', provedor: b.provedor ?? '', reserva: b.reserva ?? '', autonomia: b.autonomia, voz: b.voz ?? '',
    skills: b.skills, podeFalarCom: b.podeFalarCom, conectores: b.conectores, web: b.web, navegador: b.navegador, criaBots: b.criaBots, ...(b.comanda ? { comanda: true } : {}), limiteMes: b.limiteMes, cor: b.cor ?? '', icone: b.icone ?? '',
    secoes: Object.fromEntries([...SECOES, ...SECOES_OPCIONAIS].map((s) => [s, b.secoes[s] ?? ''])), hash: b.hash,
  };
}

const umaLinha = (s: unknown, max = 200) => String(s ?? '').replace(/\s+/g, ' ').replace(/\s#/g, ' ').trim().slice(0, max);
const lista = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map((x) => umaLinha(x, 60)).filter(Boolean))] : []);

/** O texto do BOT.md de uma ficha. Título "# X" dentro de uma seção viraria outra seção: desce um nível. */
export function escreverBot(f: FichaDoBot, pastaSaida?: string): string {
  const cab: [string, string][] = [
    ['nome', f.nome], ['titulo', umaLinha(f.titulo)], ['motor', f.motor],
    ...(umaLinha(f.modelo) ? [['modelo', umaLinha(f.modelo, 80)] as [string, string]] : []),
    ...(f.provedor ? [['provedor', umaLinha(f.provedor, 40)] as [string, string]] : []),
    ...(f.reserva ? [['reserva', umaLinha(f.reserva, 20)] as [string, string]] : []),
    ['skills', `[${lista(f.skills).join(', ')}]`], ['autonomia', f.autonomia], ['pode_falar_com', `[${f.comanda ? '' : lista(f.podeFalarCom).join(', ')}]`],
    ...(lista(f.conectores).length ? [['conectores', `[${lista(f.conectores).join(', ')}]`] as [string, string]] : []),
    ...(f.web ? [['web', 'sim'] as [string, string]] : []), ...(f.navegador ? [['navegador', 'sim'] as [string, string]] : []), ...(f.comanda ? [['comanda', 'sim'] as [string, string]] : f.criaBots ? [['cria_bots', 'sim'] as [string, string]] : []),
    ...(f.limiteMes ? [['limite_mes', String(Math.round(Number(f.limiteMes)))] as [string, string]] : []),
    ['pasta_saida', pastaSaida ?? f.nome],
    ...(f.voz ? [['voz', umaLinha(f.voz, 40)] as [string, string]] : []),
    ...(f.cor ? [['cor', umaLinha(f.cor, 7).replace('#', '')] as [string, string]] : []), ...(umaLinha(f.icone) ? [['icone', umaLinha(f.icone, 12)] as [string, string]] : []),
  ];
  const ordem = ['Papel', 'Personalidade', 'Entradas', 'Saída', 'Pronto quando', 'Pode', 'Pergunta antes', 'Nunca', 'Rotinas'];
  const secoes = ordem.flatMap((s) => {
    const t = String(f.secoes[s] ?? '').replace(/\r\n?/g, '\n').trim().replace(/^# /gm, '## ');
    return t ? [`# ${s}\n${t}`] : [];
  });
  return `---\n${cab.map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\n${secoes.join('\n\n')}\n`;
}

/** O que falta para um agente de outro programa virar bot daqui. O texto dele vira o Papel, sem reescrever. */
export function traduzirAgente(texto: string, nomeDoArquivo: string): FichaDoBot {
  const limpo = texto.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(limpo);
  const cab: Record<string, string> = {};
  for (const l of m?.[1]?.split('\n') ?? []) { const c = /^([\w-]+):\s*(.*)$/.exec(l); if (c) cab[c[1]!.toLowerCase()] = c[2]!.trim().replace(/^(['"])(.*)\1$/, '$2'); }
  const corpo = (m ? m[2]! : limpo).trim();
  if (!corpo) throw new Error('esse arquivo não tem instruções');
  const titulo1 = /^#\s+(.+)$/m.exec(corpo)?.[1];
  const base = (cab.name ?? cab.nome ?? titulo1 ?? path.basename(nomeDoArquivo).replace(/\.\w+$/, '')).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 30);
  const ferramentas = (cab.tools ?? '').toLowerCase();
  return {
    nome: base.length > 1 ? base : 'bot-novo', titulo: umaLinha(cab.description ?? cab.titulo ?? titulo1 ?? base, 160) || base, motor: 'codex', modelo: '', provedor: '', reserva: '',
    autonomia: cab.tools && !/write|edit|bash/.test(ferramentas) ? 'investigar' : 'rascunho', voz: '', skills: [], podeFalarCom: [], conectores: [], web: /web/.test(ferramentas), navegador: false, criaBots: false, limiteMes: null, cor: '', icone: '',
    secoes: {
      Papel: corpo, Entradas: '- O pedido do Joel, como ele escreveu.', 'Saída': '- O que o pedido descreve, em português, com o caminho de cada arquivo.',
      'Pronto quando': '- O pedido foi atendido inteiro e conferido.', Nunca: '- Sem o sim do Joel, não gaste, publique, faça push, apague de vez, envie mensagem, e-mail ou formulário, use senha ou login ou instale programa de terceiros.\n- Inventar número ou resultado.',
    },
  };
}

export interface OpcoesDaEquipe {
  /** Pasta bots/ (BOT.md) e a de dados (histórico e guardados). */
  pastaBots: string;
  pastaDados: string;
  bots(): Bot[];
  erros(): string[];
  recarregar(): void;
}

export class Equipe {
  private readonly arquivoNomes: Guarda<Record<string, string>>;
  private nomes: Record<string, string>;
  constructor(private readonly o: OpcoesDaEquipe) {
    this.arquivoNomes = new Guarda(path.join(o.pastaDados, 'nomes-dos-bots.json'), () => ({}));
    this.nomes = this.arquivoNomes.ler();
  }

  exibicao(id: string): string | undefined {
    return Object.hasOwn(this.nomes, id) ? this.nomes[id] : undefined;
  }

  private conferirNome(id: string, valor: string): string {
    const nome = valor.normalize('NFC').trim().replace(/\s+/gu, ' ');
    const chave = (x: string) => x.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (nome.length > 60 || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’'\-]*$/u.test(nome)) throw new Error('Use um nome de até 60 letras ou números.');
    const outros = this.o.bots().filter(b => b.nome !== id).flatMap(b => [b.nome, this.exibicao(b.nome) ?? '']);
    if (id !== 'dr-night') outros.push('Dr. Lune');
    if ([...outros, 'todos', 'voce', 'joel', 'night', 'DarkLune'].some(x => chave(x) === chave(nome))) throw new Error('Esse nome já está em uso.');
    return nome;
  }

  renomear(id: string, valor: string): string {
    if (!this.o.bots().some(b => b.nome === id)) throw new Error('Esse bot não está na equipe.');
    const nome = this.conferirNome(id, valor);
    this.nomes = this.arquivoNomes.mudar(x => { x[id] = nome; });
    return nome;
  }

  /** A menção é um endereço. Só resolve nomes inteiros cadastrados, começando pelo mais longo. */
  mencoes(texto: string): string {
    if (!texto.includes('@')) return texto;
    const pares = this.o.bots().flatMap(b => {
      const nome = this.exibicao(b.nome);
      return nome ? [{ nome, id: b.nome }] : [];
    }).sort((a, b) => b.nome.length - a.nome.length);
    if (!pares.length) return texto;
    return texto.normalize('NFC').replace(/(?<![\p{L}\p{N}_@])@([^@\n]*)/gu, (original, trecho: string) => {
      const bot = pares.find(b => !/^[\p{L}\p{N}_-]/u.test(trecho.slice(b.nome.length))
        && trecho.slice(0, b.nome.length).localeCompare(b.nome, 'pt', { sensitivity: 'base' }) === 0);
      return bot ? '@' + bot.id + trecho.slice(bot.nome.length) : original;
    });
  }

  /** O sufixo é só a data do arquivo. Um bot chamado ana-2 não pertence a ana. */
  private copias(): { nome: string; pasta: string }[] {
    const raiz = path.join(this.o.pastaDados, 'bots-guardados');
    if (!existsSync(raiz)) return [];
    return readdirSync(raiz, { withFileTypes: true }).flatMap(d => {
      const m = /^([a-z][a-z0-9-]{1,30})-\d+$/.exec(d.name);
      return d.isDirectory() && m ? [{ nome: m[1]!, pasta: path.join(raiz, d.name) }] : [];
    });
  }

  guardados(): string[] {
    return [...new Set(this.copias().map(c => c.nome))].filter(n => !this.o.bots().some(b => b.nome === n));
  }

  /** Conferir o id e as pastas antes de parar o bot. Nunca usar um caminho vindo do painel. */
  prepararExclusao(nome: string, soHistorico = false): () => void {
    this.arquivo(nome);
    for (const dir of ['bots-guardados', 'bots-historico', 'versoes', 'lixeira', 'bots', 'grupos-apagados']) {
      const raiz = path.join(this.o.pastaDados, dir);
      if (existsSync(raiz) && lstatSync(raiz).isSymbolicLink()) throw new Error('A pasta de dados aponta para outro lugar.');
    }
    const ativo = this.o.bots().find(b => b.nome === nome);
    const copias = this.copias();
    const dele = copias.filter(c => c.nome === nome);
    if (!ativo && !dele.length) throw new Error('Esse bot não existe.');
    if (soHistorico) return () => {};
    const saidas = new Set<string>();
    const compartilhadas = new Set(this.o.bots().filter(b => b.nome !== nome).map(b => b.pastaSaida));
    if (ativo) saidas.add(ativo.pastaSaida);
    for (const c of copias) {
      const arquivo = path.join(c.pasta, 'BOT.md');
      const conteudo = existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : '';
      const saida = /^pasta_saida:\s*([a-z0-9][a-z0-9-]*)\s*$/m.exec(conteudo)?.[1] ?? c.nome;
      (c.nome === nome ? saidas : compartilhadas).add(saida);
    }
    for (const pasta of saidas) if (compartilhadas.has(pasta)) throw new Error('Outro bot usa a mesma pasta de trabalho.');
    return () => {
      const ronda = path.join(this.o.pastaDados, 'ronda.json');
      const estudo = path.join(this.o.pastaDados, 'estudo.json');
      type Alvo = { bot: string };
      type Ronda = { sugestoes: Alvo[]; guardadas: { memoria: Alvo }[] };
      type Estudo = { fila: string[]; linhas: Alvo[]; abertos: Record<string, string>; semNovidade: Record<string, string>; pratica?: Record<string, unknown> };
      if (existsSync(ronda)) new Guarda<Ronda>(ronda, () => ({ sugestoes: [], guardadas: [] })).mudar(r => {
        r.sugestoes = r.sugestoes.filter(x => x.bot !== nome);
        r.guardadas = r.guardadas.filter(x => x.memoria.bot !== nome);
      });
      if (existsSync(estudo)) new Guarda<Estudo>(estudo, () => ({ fila: [], linhas: [], abertos: {}, semNovidade: {} })).mudar(e => {
        e.fila = e.fila.filter(x => x !== nome);
        e.linhas = e.linhas.filter(x => x.bot !== nome);
        delete e.abertos[nome];
        delete e.semNovidade[nome];
        delete e.pratica?.[nome];
      });
      for (const dir of ['bots-historico', 'versoes', 'lixeira']) {
        rmSync(path.join(this.o.pastaDados, dir, nome), { recursive: true, force: true });
      }
      for (const pasta of saidas) rmSync(path.join(this.o.pastaDados, 'bots', pasta), { recursive: true, force: true });
      this.nomes = this.arquivoNomes.mudar(x => { delete x[nome]; });
      for (const c of this.copias().filter(c => c.nome === nome)) rmSync(c.pasta, { recursive: true, force: true });
    };
  }

  private arquivo(nome: string): string {
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(nome)) throw new Error('nome inválido: minúsculas, números e hífen, de 2 a 31 letras');
    return path.join(this.o.pastaBots, nome, 'BOT.md');
  }
  ficha(nome: string): FichaDoBot | null { const b = this.o.bots().find((x) => x.nome === nome); return b ? { ...fichaDe(b), nomeExibicao: this.exibicao(nome) } : null; }

  /** Cria (sem hash) ou muda (com o hash que a tela leu). Só grava se o conjunto inteiro continuar carregando. */
  salvar(f: FichaDoBot): Bot {
    if (['night', 'voce', 'todos', 'joel'].includes(f.nome)) throw new Error('esse nome é do próprio DarkLune');
    const arquivo = this.arquivo(f.nome);
    const atual = this.o.bots().find((b) => b.nome === f.nome);
    if (!f.hash && existsSync(arquivo)) throw new Error(`já existe um bot chamado ${f.nome}`);
    if (f.hash && !atual) throw new Error('esse bot não existe mais');
    if (f.hash && atual && atual.hash !== f.hash) throw new Error('esse bot mudou depois que você abriu a página; abra de novo');
    if (f.nomeExibicao !== undefined) this.conferirNome(f.nome, f.nomeExibicao);
    if (!atual) this.conferirNome(f.nome, f.nome);
    if (!atual && this.guardados().includes(f.nome)) throw new Error('Esse identificador ainda tem um bot arquivado.');
    const md = escreverBot({ ...f, comanda: atual?.comanda ?? false }, atual?.pastaSaida);
    lerBot(arquivo, md);
    const antes = existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : null;
    mkdirSync(path.dirname(arquivo), { recursive: true });
    writeFileSync(arquivo, md);
    this.o.recarregar();
    const novo = this.o.bots().find((b) => b.nome === f.nome);
    if (!novo) {
      const erro = this.o.erros().find((e) => e.includes(path.join(f.nome, 'BOT.md')))?.split('BOT.md: ')[1] ?? 'o bot não carregou';
      if (antes === null) rmSync(path.dirname(arquivo), { recursive: true, force: true }); else writeFileSync(arquivo, antes);
      this.o.recarregar();
      throw new Error(erro);
    }
    if (antes !== null && antes !== md) this.guardarVersao(f.nome, antes);
    if (f.nomeExibicao !== undefined && f.nomeExibicao !== this.exibicao(f.nome)) this.renomear(f.nome, f.nomeExibicao);
    return novo;
  }
  /** BOT.md daqui entra como é (sem o que depende desta máquina); outro formato é traduzido. */
  lerDeFora(nome: string, texto: string): FichaDoBot {
    const id = /^nome:\s*([a-z][a-z0-9-]{1,30})\s*$/m.exec(texto)?.[1];
    if (!id || !/^# Papel/m.test(texto)) return traduzirAgente(texto, nome);
    const f = fichaDe(lerBot(this.arquivo(id), texto));
    const temos = new Set(this.o.bots().map((b) => b.nome));
    return { ...f, hash: undefined, conectores: [], provedor: '', criaBots: false, comanda: false, podeFalarCom: f.podeFalarCom.filter((b) => temos.has(b)) };
  }
  private guardarVersao(nome: string, texto: string): void {
    const pasta = path.join(this.o.pastaDados, 'bots-historico', nome);
    mkdirSync(pasta, { recursive: true });
    writeFileSync(path.join(pasta, `${new Date().toISOString().replace(/[:.]/g, '-')}.md`), texto);
  }
  versoes(nome: string): { id: string; texto: string }[] {
    this.arquivo(nome);
    const pasta = path.join(this.o.pastaDados, 'bots-historico', nome);
    return existsSync(pasta) ? readdirSync(pasta).filter((n) => n.endsWith('.md')).sort().reverse().slice(0, 30).map((id) => ({ id: id.slice(0, -3), texto: readFileSync(path.join(pasta, id), 'utf8') })) : [];
  }
  voltar(nome: string, id: string): Bot {
    const v = this.versoes(nome).find((x) => x.id === id);
    const atual = this.o.bots().find((b) => b.nome === nome);
    if (!v || !atual) throw new Error('essa versão não existe mais');
    return this.salvar({ ...fichaDe(lerBot(this.arquivo(nome), v.texto)), hash: atual.hash });
  }
  /** Tira da equipe sem apagar: a pasta vai para bots-guardados. Quem falava com ele deixa de falar. */
  guardar(nome: string): string[] {
    const arquivo = this.arquivo(nome);
    if (!existsSync(arquivo)) throw new Error('esse bot não existe');
    const ligados = this.o.bots().filter((b) => !b.comanda && b.podeFalarCom.includes(nome));
    for (const b of ligados) this.salvar({ ...fichaDe(b), podeFalarCom: b.podeFalarCom.filter((x) => x !== nome) });
    const destino = path.join(this.o.pastaDados, 'bots-guardados');
    mkdirSync(destino, { recursive: true });
    const alvo = path.join(destino, `${nome}-${Date.now()}`);
    renameSync(path.dirname(arquivo), alvo);
    this.o.recarregar();
    return ligados.map((b) => b.nome);
  }
}
