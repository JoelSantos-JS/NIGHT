import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Indice } from '../casa/busca.ts';
import { Guarda } from '../casa/guarda.ts';
import { lerLink } from '../transcricao/fonte.ts';
import { hash } from './registro.ts';
import type { AchadoDaBiblioteca, Canal, CanalEstudado, NotaDeEspecialista, Ponto, Turma } from './turma-tipos.ts';

export const semProva = 'só disse, sem mostrar prova';
export const grauDaProva = (grau: Ponto['grau']) => grau === 'folclore' ? semProva : grau;

export function semRelato(p: Ponto, canal: string, resultado?: string) {
  p.nota = [...new Set([p.nota, p.texto, resultado ?? p.fracasso?.resultado].filter(Boolean))].join(' · ').slice(0, 500);
  p.tipo = 'passo';
  p.texto = canal + ' — ' + p.citacao;
  delete p.fracasso;
}

export const chaveNota = (link: string, objetivo: string) => hash(JSON.stringify([link, objetivo.trim()]));
export const palavras = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const canal = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const tema = (s: string) => palavras(s).join(' ');

function endereco(url: string) {
  const u = URL.parse(url);
  if (!u || u.protocol !== 'https:' || u.username || u.password || u.port || u.search || u.hash ||
    !u.hostname.includes('.') || /^[\d.]+$/.test(u.hostname) || lerLink(url)) throw Error('Informe o endereço público https do canal.');
  if (u.hostname === 'youtube.com' || u.hostname === 'm.youtube.com') u.hostname = 'www.youtube.com';
  return u.href.replace(/\/$/, '').replace(/\/videos$/, '');
}

export function cadastroCanal(c: any): Canal {
  const forte = Array.isArray(c?.forte) ? c.forte : [c?.forte];
  if (!forte.length || ![c?.nome, ...forte].every(s => typeof s === 'string' && s.trim() && s.length <= 200)
    || typeof c.url !== 'string' || c.url.length > 2048 || !['dono', 'busca'].includes(c.origem)) throw Error('Canal inválido.');
  return { nome: c.nome.trim(), url: endereco(c.url), forte: forte.map((s: string) => s.trim()), origem: c.origem };
}

// Amostra estável de sequências de quatro palavras. Sobrevive a cortes, pontuação e troca de legenda.
function amostra(texto: string) {
  const p = palavras(texto), marcas = new Set<string>();
  if (!p.length) return [];
  for (let i = 0; i <= Math.max(0, p.length - 4); i++) marcas.add(hash(p.slice(i, i + 4).join(' ')).slice(0, 10));
  return [...marcas].sort().slice(0, 96);
}

type Registro = { nota: NotaDeEspecialista; marcas: string[]; canalId?: string; errosConferidos?: boolean };
function repetida(a: Registro, b: Registro) {
  if (a.canalId && b.canalId ? a.canalId === b.canalId : canal(a.nota.canal) === canal(b.nota.canal)) return 'mesmo canal';
  const n = Math.max(a.marcas.length, b.marcas.length);
  if (n && a.marcas.filter(m => b.marcas.includes(m)).length >= n * 0.8) return 'conteúdo quase igual';
}

export class Biblioteca {
  private pasta: string;
  private notas = new Map<string, Registro>();
  private links = new Set<string>();
  private indice = new Indice();
  private canaisSalvos;
  private porAssunto = new Map<string, NotaDeEspecialista>();

  constructor(raiz: string) {
    this.pasta = join(raiz, 'biblioteca');
    this.canaisSalvos = new Guarda<Canal[]>(join(this.pasta, 'canais.json'), () => []);
    if (existsSync(this.pasta)) for (const nome of readdirSync(this.pasta)) {
      if (!/^[a-f0-9]{64}\.json$/.test(nome)) continue;
      try {
        const r = new Guarda<Registro | null>(join(this.pasta, nome), () => null).ler();
        if (r && r.nota?.id + '.json' === nome && Array.isArray(r.nota.pontos)) this.incluir(r);
      } catch (e) {
        if (!(e instanceof SyntaxError)) throw e;
        console.warn('Nota ilegível na biblioteca', nome);
      }
    }
  }

  private incluir(r: Registro) {
    const { id, pontos, titulo, assunto, canal: autor, lidaEm } = r.nota;
    // As notas antigas só conferiam a presença da citação. Preserve o original no disco.
    if (!r.errosConferidos) for (const p of pontos) if (p.tipo === 'erro' || p.fracasso) semRelato(p, autor);
    this.notas.set(id, r);
    this.links.add(r.nota.link);
    const chave = JSON.stringify([tema(assunto), r.nota.link]);
    if ((this.porAssunto.get(chave)?.lidaEm ?? '') <= lidaEm) this.porAssunto.set(chave, r.nota);
    for (const [i, p] of pontos.entries()) this.indice.por({ id: String(i), fonte: id, onde: [assunto, titulo, autor].join(' '),
      texto: [p.texto, p.citacao, p.tema, p.fracasso?.resultado, p.fracasso?.causa].filter(Boolean).join(' '), quando: lidaEm });
  }

  estudado(link: string) { return this.links.has(link); }

  obter(link: string, objetivo: string, assunto?: string) {
    const n = this.notas.get(chaveNota(link, objetivo))?.nota ?? (assunto && this.porAssunto.get(JSON.stringify([tema(assunto), link])));
    return n ? structuredClone(n) : undefined;
  }

  linksDoObjetivo(objetivo: string) {
    return [...this.notas.values()].filter(r => r.nota.objetivo === objetivo)
      .sort((a, b) => a.nota.lidaEm.localeCompare(b.nota.lidaEm)).map(r => r.nota.link);
  }

  importarCanais(dados: unknown) {
    const itens = typeof dados === 'string' ? JSON.parse(dados) : dados;
    if (!Array.isArray(itens)) throw Error('Informe uma lista de canais.');
    const porUrl = new Map(this.canaisSalvos.ler().map(c => [c.url, c]));
    for (const c of itens.map(cadastroCanal)) {
      const anterior = porUrl.get(c.url);
      if (anterior) {
        c.forte = [...new Set([...anterior.forte, ...c.forte])];
        if (anterior.origem === 'dono' && c.origem === 'busca') { c.nome = anterior.nome; c.origem = 'dono'; }
      }
      porUrl.set(c.url, c);
    }
    this.canaisSalvos.gravar([...porUrl.values()]);
  }

  canais(assunto = '') {
    const base = new Map<string, CanalEstudado>();
    const iniciar = (c: Canal): CanalEstudado => ({ ...c, estudados: 0, mostrado: 0, dito: 0, folclore: 0, citacoesInvalidas: 0, vende: [], videos: [] });
    for (const c of this.canaisSalvos.ler()) base.set(c.url, iniciar(c));
    const vistos = new Map<string, CanalEstudado>();
    for (const { nota: n, canalId } of [...this.notas.values()].sort((a, b) => b.nota.lidaEm.localeCompare(a.nota.lidaEm))) {
      const v = lerLink(n.link);
      if (!v || v.fonte === 'x') continue;
      const id = canalId?.startsWith('youtube:') ? 'https://www.youtube.com/channel/' + canalId.slice(8) : undefined;
      const url = n.canalUrl || id || '';
      // Um homônimo não herda uma indicação do dono. Sem endereço confirmado, mostre só o vídeo.
      const chave = id || url || v.fonte + ':' + canal(n.canal);
      const c = vistos.get(v.url) ?? base.get(chave) ?? base.get(url) ?? iniciar({ nome: n.canal, url, forte: [], origem: 'busca' });
      base.set(chave, c);
      if (!c.forte.includes(n.assunto)) c.forte.push(n.assunto);
      if (n.interesse && !c.vende.includes(n.interesse)) c.vende.push(n.interesse);
      if (!vistos.has(v.url)) {
        vistos.set(v.url, c);
        c.videos.push({ link: v.url, titulo: n.titulo, lidaEm: n.lidaEm });
        c.estudados++;
        c.ultimo ??= c.videos[0];
      }
      for (const p of n.pontos) c[p.grau]++;
      c.citacoesInvalidas += n.citacoesInvalidas ?? 0;
    }
    const busca = tema(assunto);
    return [...new Set(base.values())].filter(c => !busca || c.forte.some(f => tema(f).includes(busca)))
      .map(c => Object.defineProperty(c, 'toJSON', { value: () => {
        const { folclore, ...dados } = c;
        return { ...dados, [semProva]: folclore };
      } }));
  }

  guardar(nota: NotaDeEspecialista, texto = '', canalId?: string, errosConferidos = false) {
    const id = chaveNota(nota.link, nota.objetivo);
    const r = { nota: structuredClone({ ...nota, id }), marcas: amostra(texto), canalId, errosConferidos };
    new Guarda(join(this.pasta, id + '.json'), () => r).gravar(r);
    if (this.notas.delete(id)) {
      this.indice = new Indice();
      this.porAssunto.clear();
      for (const outra of this.notas.values()) this.incluir(outra);
    }
    this.incluir(r);
  }

  vozes(fontes: Turma['especialistas'], avisos: string[]) {
    const grupos = new Map(fontes.map(f => [f.id, f.id]));
    for (const [i, a] of fontes.entries()) for (const b of fontes.slice(0, i)) {
      const motivo = repetida(this.notas.get(a.nota.id)!, this.notas.get(b.nota.id)!);
      const de = grupos.get(a.id)!, para = grupos.get(b.id)!;
      if (!motivo || de === para) continue;
      avisos.push(a.id + ' e ' + b.id + ' contam como uma voz (' + motivo + ').');
      for (const [id, grupo] of grupos) if (grupo === de) grupos.set(id, para);
    }
    return grupos;
  }

  buscar(consulta: string, limite = 8): AchadoDaBiblioteca[] {
    if (!(limite > 0)) return [];
    const canais = new Set<string>(), primeiros: AchadoDaBiblioteca[] = [], outros: AchadoDaBiblioteca[] = [];
    for (const a of this.indice.procurar(consulta, this.indice.tamanho)) {
      const n = this.notas.get(a.fonte)!.nota, c = canal(n.canal);
      const ponto = structuredClone(n.pontos[Number(a.id)]!);
      Object.defineProperty(ponto, 'toJSON', { value: () => ({ ...ponto, grau: grauDaProva(ponto.grau) }) });
      (canais.has(c) ? outros : primeiros).push({ nota: n.id, canal: n.canal, link: n.link, titulo: n.titulo,
        data: n.data, interesse: n.interesse, ponto });
      canais.add(c);
      if (primeiros.length >= limite) break;
    }
    return primeiros.concat(outros).slice(0, limite);
  }

  resumo() {
    const temas = new Map<string, { canais: Set<string>; pontos: number }>();
    for (const { nota } of this.notas.values()) {
      const tema = temas.get(nota.assunto) ?? { canais: new Set<string>(), pontos: 0 };
      tema.canais.add(canal(nota.canal));
      tema.pontos += nota.pontos.length;
      temas.set(nota.assunto, tema);
    }
    return [...temas].map(([assunto, t]) => ({ assunto, especialistas: t.canais.size, pontos: t.pontos }));
  }
}
