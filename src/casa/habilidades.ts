// Habilidades (SKILL.md) pelo painel: ver, escrever, instalar de um zip ou de um link do GitHub, e guardar as que não
// usa mais. Instalar só copia arquivos depois que o Joel viu o que vem; nada roda na instalação.

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { lerAte } from './baixar.ts';
import { lerZip, type ArquivoZip } from './zip.ts';
import { descricaoDaSkill } from '../bots/skills.ts';
import type { Procedencia } from '../aprendizado/habilidade.ts';

export interface Habilidade { nome: string; descricao: string; minha: boolean; arquivos: number }
export interface HabilidadeNoPacote { nome: string; descricao: string; arquivos: string[]; texto: string; jaExiste: boolean; programas: string[] }

const NOME = /^[a-z][a-z0-9-]{1,30}$/;
const paraNome = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 31).replace(/-$/, '');
const PROGRAMA = /\.(py|js|mjs|cjs|ts|sh|ps1|bat|cmd|exe|rb|pl)$/i;

/** O link do GitHub vira o zip do repositório e a pasta dentro dele. */
export function lerLinkDoGitHub(link: string): { zip: string; pasta: string } {
  const u = new URL(link.trim());
  if (u.protocol !== 'https:' || u.hostname !== 'github.com') throw new Error('use um link de github.com');
  const [dono, repo, tipo, ramo, ...resto] = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (!dono || !repo || !/^[\w.-]+$/.test(dono) || !/^[\w.-]+$/.test(repo)) throw new Error('esse link não é de um repositório');
  if (tipo && tipo !== 'tree' && tipo !== 'blob') throw new Error('use o link do repositório ou da pasta da habilidade');
  if (ramo && !/^[\w.-]+$/.test(ramo)) throw new Error('não entendi o ramo desse link');
  let pasta = resto.join('/');
  if (tipo === 'blob') pasta = pasta.split('/').slice(0, -1).join('/');
  return { zip: `https://codeload.github.com/${dono}/${repo.replace(/\.git$/, '')}/zip/${ramo ?? 'HEAD'}`, pasta };
}

/** As pastas do zip que têm SKILL.md. */
export function habilidadesDoZip(arquivos: ArquivoZip[], dentroDe = '', existe: (n: string) => boolean = () => false): (HabilidadeNoPacote & { conteudo: ArquivoZip[] })[] {
  // Zip do GitHub tem uma pasta de cima com o nome do repositório.
  const topo = new Set(arquivos.map((a) => a.nome.split('/')[0]));
  const semTopo = topo.size === 1 && arquivos.every((a) => a.nome.includes('/')) && !arquivos.some((a) => a.nome === `${[...topo][0]}/SKILL.md` && !dentroDe);
  const lista = arquivos.map((a) => ({ ...a, nome: semTopo ? a.nome.split('/').slice(1).join('/') : a.nome })).filter((a) => !dentroDe || a.nome.startsWith(`${dentroDe}/`));
  const raizes = lista.filter((a) => a.nome === 'SKILL.md' || a.nome.endsWith('/SKILL.md')).map((a) => a.nome.slice(0, -'SKILL.md'.length));
  return raizes.slice(0, 60).flatMap((raiz) => {
    const conteudo = lista.filter((a) => a.nome.startsWith(raiz) && !raizes.some((r) => r !== raiz && r.startsWith(raiz) && a.nome.startsWith(r)))
      .map((a) => ({ nome: a.nome.slice(raiz.length), dados: a.dados })).filter((a) => !a.nome.split('/').some((p) => p.startsWith('.')));
    const texto = conteudo.find((a) => a.nome === 'SKILL.md')!.dados.toString('utf8');
    const nome = paraNome(/^name:\s*["']?([^"'\n]+)/m.exec(texto)?.[1] ?? raiz.split('/').filter(Boolean).at(-1) ?? 'habilidade');
    if (!NOME.test(nome)) return [];
    return [{ nome, descricao: descricaoDaSkill(texto), arquivos: conteudo.map((a) => a.nome), texto, jaExiste: existe(nome), programas: conteudo.map((a) => a.nome).filter((n) => PROGRAMA.test(n)), conteudo }];
  });
}

export class Habilidades {
  /** `minhas`: onde as do Joel ficam (pasta de dados). `prontas`: as que vêm com o DarkLune, só leitura aqui. */
  constructor(readonly minhas: string, private readonly prontas: string[], private readonly baixar: (url: string) => Promise<Buffer> = baixarZip) {}

  private onde(nome: string): string | null {
    if (!NOME.test(nome)) return null;
    return [...this.prontas, this.minhas].map((r) => path.join(r, nome)).find((p) => existsSync(path.join(p, 'SKILL.md'))) ?? null;
  }
  listar(): Habilidade[] {
    const out = new Map<string, Habilidade>();
    for (const raiz of [...this.prontas, this.minhas]) {
      if (!existsSync(raiz)) continue;
      for (const e of readdirSync(raiz, { withFileTypes: true })) {
        const p = path.join(raiz, e.name);
        if (!e.isDirectory() || out.has(e.name) || !NOME.test(e.name) || !existsSync(path.join(p, 'SKILL.md'))) continue;
        out.set(e.name, { nome: e.name, descricao: descricaoDaSkill(readFileSync(path.join(p, 'SKILL.md'), 'utf8')), minha: raiz === this.minhas, arquivos: readdirSync(p, { recursive: true }).length });
      }
    }
    return [...out.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  }
  ler(nome: string): { texto: string; minha: boolean } | null {
    const p = this.onde(nome);
    return p ? { texto: readFileSync(path.join(p, 'SKILL.md'), 'utf8'), minha: path.dirname(p) === this.minhas } : null;
  }

  // A pasta "minhas" também recebe ZIPs. A assinatura fica fora do pacote e só nasce na escrita local.
  private assinatura(nome: string) { return path.join(this.minhas, '.locais', nome); }
  private marcarLocal(nome: string, texto: string) {
    mkdirSync(path.dirname(this.assinatura(nome)), { recursive: true });
    writeFileSync(this.assinatura(nome), createHash('sha256').update(texto).digest('hex'));
  }
  lerParaEstudo(nome: string): string | null {
    const h = this.ler(nome);
    if (!h) return null;
    // A primeira raiz é do DarkLune. As demais trazem habilidades de terceiros.
    if (!h.minha) return this.onde(nome) === path.join(this.prontas[0]!, nome) ? h.texto : null;
    const local = this.assinatura(nome);
    return existsSync(local) && readFileSync(local, 'utf8') === createHash('sha256').update(h.texto).digest('hex') ? h.texto : null;
  }
  // A procedência acompanha a versão ativa, inclusive em instalações anteriores ao recibo.
  versaoAprendida(nome: string): string | undefined {
    const pasta = this.onde(nome);
    if (!pasta || path.dirname(pasta) !== this.minhas) return;
    const arquivos = ['SKILL.md', 'ficha.md', 'leituras.json'].map(a => path.join(pasta, a));
    if (!arquivos.slice(1).some(a => existsSync(a))) return;
    return createHash('sha256').update(JSON.stringify(arquivos.map(a => existsSync(a) ? readFileSync(a, 'utf8') : null))).digest('hex');
  }

  /** Escreve uma habilidade. Mudar uma que vem com o DarkLune cria a versão do Joel com outro nome. */
  escrever(nome: string, texto: string, procedencia?: Procedencia, origem?: string): void {
    if (!NOME.test(nome)) throw new Error('nome inválido: minúsculas, números e hífen');
    if (!descricaoDaSkill(texto)) throw new Error('falta a linha "description:" no começo: é por ela que o bot sabe quando usar');
    if (texto.length > 100_000) throw new Error('texto grande demais');
    const p = this.onde(nome);
    if (origem && p) throw new Error('Escolha um nome novo.');
    if (p && path.dirname(p) !== this.minhas) throw new Error('essa veio com o DarkLune; salve com outro nome');
    const pasta = path.join(this.minhas, nome);
    const anterior = this.versaoAprendida(nome);
    if (anterior !== procedencia?.anterior) throw new Error('A versão aprendida exige novo ensaio e aprovação.');
    if (procedencia) {
      const copia = anterior && this.copiar(nome);
      if (!copia) { mkdirSync(this.minhas, { recursive: true }); mkdirSync(pasta); }
      const novo = path.join(pasta, 'SKILL.md.novo-' + Date.now());
      try {
        writeFileSync(path.join(pasta, 'ficha.md'), procedencia.ficha);
        writeFileSync(path.join(pasta, 'leituras.json'), procedencia.leituras);
        writeFileSync(novo, texto, { flag: 'wx' });
        renameSync(novo, path.join(pasta, 'SKILL.md'));
        this.marcarLocal(nome, texto);
      } catch (e) {
        if (copia) { cpSync(copia, pasta, { recursive: true }); rmSync(novo, { force: true }); }
        else rmSync(pasta, { recursive: true, force: true });
        throw e;
      }
      return;
    }
    if (origem) {
      const de = this.onde(origem);
      if (!de || path.dirname(de) === this.minhas) throw new Error('Habilidade não encontrada.');
      mkdirSync(this.minhas, { recursive: true });
      mkdirSync(pasta);
      const ajustar = (s: string) => s.replaceAll('/' + origem + '/', '/' + nome + '/')
        .replaceAll('\\' + origem + '\\', '\\' + nome + '\\');
      try {
        cpSync(de, pasta, { recursive: true, filter: arquivo => !lstatSync(arquivo).isSymbolicLink() });
        for (const item of readdirSync(pasta, { recursive: true, withFileTypes: true })) {
          if (!item.isFile() || item.name === 'SKILL.md') continue;
          const arquivo = path.join(item.parentPath, item.name);
          const dados = readFileSync(arquivo);
          const antes = dados.toString('utf8'), depois = ajustar(antes);
          if (antes !== depois && !dados.includes(0) && Buffer.from(antes).equals(dados)) writeFileSync(arquivo, depois);
        }
        texto = ajustar(texto).replace('name: ' + origem + '\n', 'name: ' + nome + '\n');
        writeFileSync(path.join(pasta, 'SKILL.md'), texto);
        this.marcarLocal(nome, texto);
        return;
      } catch (erro) {
        rmSync(pasta, { recursive: true, force: true });
        throw erro;
      }
    }
    mkdirSync(pasta, { recursive: true });
    if (p) this.copiar(nome);
    writeFileSync(path.join(this.minhas, nome, 'SKILL.md'), texto);
    this.marcarLocal(nome, texto);
  }
  private copiar(nome: string): string {
    const alvo = path.join(this.minhas, '.antes', `${nome}-${Date.now()}`);
    mkdirSync(path.dirname(alvo), { recursive: true });
    cpSync(this.onde(nome)!, alvo, { recursive: true });
    return alvo;
  }
  restaurarAprendida(nome: string, texto: string): void {
    const pasta = this.onde(nome);
    if (!pasta || !this.versaoAprendida(nome)) throw new Error('A habilidade mudou de origem.');
    const antes = path.join(this.minhas, '.antes');
    for (const dir of readdirSync(antes).sort().reverse()) {
      if (!dir.startsWith(nome + '-') || !/^\d+$/.test(dir.slice(nome.length + 1))) continue;
      const copia = path.join(antes, dir);
      if (!existsSync(path.join(copia, 'ficha.md')) || !existsSync(path.join(copia, 'leituras.json'))) continue;
      if (readFileSync(path.join(copia, 'SKILL.md'), 'utf8') !== texto) continue;
      this.escrever(nome, texto, { anterior: this.versaoAprendida(nome),
        ficha: readFileSync(path.join(copia, 'ficha.md'), 'utf8'), leituras: readFileSync(path.join(copia, 'leituras.json'), 'utf8') });
      return;
    }
    throw new Error('Não achei a versão com as provas originais.');
  }

  trocarTexto(nome: string, texto: string): void {
    if (this.versaoAprendida(nome)) throw new Error('Habilidade aprendida. Faça novo ensaio antes de mudar.');
    const p = this.onde(nome);
    if (!p) throw new Error('essa habilidade não existe');
    if (!descricaoDaSkill(texto)) throw new Error('a linha "description:" do começo não pode sair');
    const local = path.dirname(p) === this.minhas && this.lerParaEstudo(nome) !== null;
    this.copiar(nome);
    writeFileSync(path.join(p, 'SKILL.md'), texto);
    if (local) this.marcarLocal(nome, texto);
  }

  async abrirLink(link: string): Promise<{ zip: Buffer; achadas: HabilidadeNoPacote[] }> {
    const { zip, pasta } = lerLinkDoGitHub(link);
    const b = await this.baixar(zip);
    return { zip: b, achadas: this.abrirZip(b, pasta) };
  }
  abrirZip(b: Buffer, pasta = ''): HabilidadeNoPacote[] {
    return habilidadesDoZip(lerZip(b), pasta, (n) => this.onde(n) !== null).map(({ conteudo: _c, ...h }) => h);
  }
  /** Copia as escolhidas. A que já existe fica guardada antes de trocar; a que vem com o DarkLune não troca. */
  instalar(b: Buffer, pasta: string, nomes: string[]): string[] {
    const feitas: string[] = [];
    for (const h of habilidadesDoZip(lerZip(b), pasta)) {
      if (!nomes.includes(h.nome)) continue;
      if (this.versaoAprendida(h.nome)) throw new Error('Habilidade aprendida. Faça novo ensaio antes de mudar.');
      const p = this.onde(h.nome);
      if (p && path.dirname(p) !== this.minhas) throw new Error(`já existe uma habilidade ${h.nome} que vem com o DarkLune`);
      if (!h.descricao) throw new Error(`${h.nome} não tem a linha "description:"`);
      if (p) { this.copiar(h.nome); rmSync(p, { recursive: true, force: true }); }
      for (const a of h.conteudo) {
        const alvo = path.join(this.minhas, h.nome, a.nome);
        mkdirSync(path.dirname(alvo), { recursive: true });
        writeFileSync(alvo, a.dados);
      }
      feitas.push(h.nome);
    }
    return feitas;
  }
  guardar(nome: string) {
    const p = this.onde(nome);
    if (!p) throw new Error('essa habilidade não existe');
    if (path.dirname(p) !== this.minhas) throw new Error('essa veio com o DarkLune; tire só do bot');
    const alvo = path.join(this.minhas, '.guardadas', `${nome}-${Date.now()}`);
    mkdirSync(path.dirname(alvo), { recursive: true });
    renameSync(p, alvo);
    return path.basename(alvo);
  }
  restaurar(nome: string, versao: string) {
    if (!NOME.test(nome) || !versao.startsWith(nome + '-') || !/^\d+$/.test(versao.slice(nome.length + 1))) throw Error('Versão inválida.');
    if (this.onde(nome)) throw Error('A habilidade já existe.');
    renameSync(path.join(this.minhas, '.guardadas', versao), path.join(this.minhas, nome));
  }
}

async function baixarZip(url: string): Promise<Buffer> {
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(r.status === 404 ? 'não achei esse repositório (ele é público?)' : `o GitHub respondeu ${r.status}`);
  return lerAte(r, 40 * 1024 * 1024, 'o repositório é grande demais; mande um zip só com a pasta da habilidade');
}
