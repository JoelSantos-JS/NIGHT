// O que já existe na casa, para procurar por assunto: conversas, documentos, memórias, habilidades e os arquivos de texto
// dos bots. O índice é refeito quando fica velho; arquivo que não mudou não é lido de novo.
import { readFileSync } from 'node:fs';
import { cortar, Indice, type Achado } from './busca.ts';
import type { Arquivos } from './arquivos.ts';
import type { CasaStore } from './store.ts';

const TEXTO = /\.(md|txt|html?|csv|json|srt|vtt)$/i; const MAX_ARQUIVO = 400_000; const MAX_TRECHOS = 20_000; const VALE_MS = 60_000;
const semMarca = (nome: string, t: string) => (/\.html?$/i.test(nome) ? t.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ') : t);

export class Acervo {
  private indice: Indice | null = null; private feitoEm = 0; private fazendo: Promise<Indice> | null = null;
  private readonly lidos = new Map<string, { em: string; partes: { texto: string; linha: number }[] }>();
  constructor(private readonly o: { store: CasaStore; arquivos: Pick<Arquivos, 'listar' | 'doBot'>; bots: () => string[]; habilidades?: () => { nome: string; texto: string }[]; agora?: () => number }) {}

  private async montar(): Promise<Indice> {
    const i = new Indice(); const [docs, ms, falas] = await Promise.all([this.o.store.docs(), this.o.store.memorias(undefined, 1000), this.o.store.falasParaBusca(6000)]);
    for (const m of ms) i.por({ id: m.id, fonte: 'memória', onde: m.bot || 'todos', texto: m.texto, quando: m.mudouEm, bot: m.bot || null });
    for (const d of docs) for (const [n, p] of cortar(d.corpo).entries()) i.por({ id: `${d.id}#${n}`, fonte: 'documento', onde: d.titulo, texto: p.texto, quando: d.mudouEm });
    for (const f of falas) for (const [n, p] of cortar(f.texto).entries()) i.por({ id: `${f.id}#${n}`, fonte: 'conversa', onde: `${f.canalNome}, ${f.autor === 'voce' ? 'Joel' : f.autor}`, texto: p.texto, quando: f.criadoEm });
    for (const h of this.o.habilidades?.() ?? []) for (const [n, p] of cortar(h.texto).entries()) i.por({ id: `h:${h.nome}#${n}`, fonte: 'habilidade', onde: h.nome, texto: p.texto, quando: new Date(0).toISOString() });
    for (const a of this.o.arquivos.listar(this.o.bots(), 3000)) {
      if (!TEXTO.test(a.caminho) || a.bytes > MAX_ARQUIVO || i.tamanho > MAX_TRECHOS) continue;
      const k = `${a.bot}/${a.caminho}`; let l = this.lidos.get(k);
      if (!l || l.em !== a.mudouEm) { try { l = { em: a.mudouEm, partes: cortar(semMarca(a.caminho, readFileSync(this.o.arquivos.doBot(a.bot, a.caminho), 'utf8'))) }; this.lidos.set(k, l); } catch { continue; } }
      for (const p of l.partes) i.por({ id: `${k}#${p.linha}`, fonte: 'arquivo', onde: `${a.bot}/${a.caminho}, linha ${p.linha}`, texto: p.texto, quando: a.mudouEm, bot: a.bot });
    }
    return i;
  }
  private agora() { return this.o.agora?.() ?? Date.now(); }
  async procurar(pergunta: string, limite = 8): Promise<Achado[]> {
    if (!this.indice || this.agora() - this.feitoEm > VALE_MS) { this.fazendo ??= this.montar().finally(() => { this.fazendo = null; }); this.indice = await this.fazendo; this.feitoEm = this.agora(); }
    return this.indice.procurar(pergunta, limite, this.agora());
  }
  velho(): void { this.feitoEm = 0; }
  tamanho(): number { return this.indice?.tamanho ?? 0; }
}
