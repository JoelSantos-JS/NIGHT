import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { enderecoPublico } from '../casa/baixar.ts';
import { comFonte, conferirEspera } from './espera.ts';
import { buscarPagina, PaginaIndisponivel } from '../casa/vigias.ts';
import { lerLink } from '../transcricao/fonte.ts';
import { aprenderVideo, type Pedido } from '../transcricao/trecho.ts';
import type { TranscricaoOptions } from '../transcricao/servico.ts';
import { Rodada } from './leitores.ts';
import type { Estudo } from './ficha.ts';
import type { Captura } from './navegador.ts';
import { artigo, publicacoes, textoHtml } from './pagina.ts';
import { coleta, comMaterial, hash, registrar } from './registro.ts';

export interface PedidoLink extends Pedido {
  navegador?: boolean;
  perfil?: string;
  abrir?: (url: string, sinal: AbortSignal) => Promise<Captura>;
  arquivos?: string[];
  item?: string;
}

class PrecisaNavegador extends Error {}
type Bloco = { onde: string; texto: string };
type Buscar = (url: string) => ReturnType<typeof buscarPagina>;

async function repositorio(u: URL, arquivos: string[], buscar: Buscar) {
  const [, dono, nome, acao, ref, ...resto] = u.pathname.split('/');
  if (!dono || !nome || ![dono, nome].every(s => /^[\w.-]+$/.test(s))) throw new Error('Informe o link do repositório público.');
  const api = 'https://api.github.com/repos/' + dono + '/' + nome;
  const versao = (acao === 'blob' || acao === 'tree') && ref ? decodeURIComponent(ref) : 'HEAD';
  const caminhos = [...new Set([...(acao === 'blob' ? [decodeURIComponent(resto.join('/'))] : []), ...arquivos])];
  if (caminhos.length > 4) throw new Error('Escolha até quatro arquivos além do README.');
  const ler = async (arquivo: string): Promise<Bloco> => {
    if (arquivo && arquivo.split('/').some(p => !p || p === '.' || p === '..' || /[\\\x00-\x1f]/.test(p))) throw new Error('Caminho inválido no repositório.');
    const rota = arquivo ? 'contents/' + arquivo.split('/').map(encodeURIComponent).join('/') : 'readme';
    const r = JSON.parse((await buscar(api + '/' + rota + '?ref=' + encodeURIComponent(versao))).corpo);
    if (r.type !== 'file' || r.encoding !== 'base64' || !r.content) throw new Error('Arquivo público ausente ou grande demais. ' + (arquivo || 'README'));
    const texto = Buffer.from(r.content, 'base64').toString('utf8');
    if (texto.includes('\0')) throw new Error('Escolha arquivos de texto.');
    return { onde: r.path + ' @' + r.sha, texto };
  };
  const blocos = [await ler('')];
  for (const caminho of caminhos) blocos.push(await ler(caminho));
  return blocos;
}

export async function aprenderLink(config: TranscricaoOptions, link: string, objetivo: string, o: PedidoLink): Promise<Estudo> {
  if (!objetivo.trim()) throw new Error('Informe um objetivo público.');
  if (!config.leitores) throw new Error('Leitores indisponíveis.');
  const prazo = AbortSignal.timeout(15 * 60_000);
  const sinal = o.sinal ? AbortSignal.any([prazo, o.sinal]) : prazo;
  sinal.throwIfAborted();
  const pastaFontes = config.pastaFontes ?? config.pasta;
  conferirEspera(pastaFontes, link);
  const u = await enderecoPublico(link, config.rede?.achar);
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$)/i.test(k)) u.searchParams.delete(k);
  const video = lerLink(u.href);
  const x = /^(?:(?:www|mobile|m)\.)?(?:x|twitter)\.com$/.test(u.hostname);
  const instagram = /(^|\.)instagram\.com$/.test(u.hostname);
  const post = x && /^\/(\w+|i\/web)\/status\/(\d{1,25})(?:\/|$)/.exec(u.pathname);
  if (post) {
    u.hostname = 'x.com';
    u.pathname = '/' + post[1] + '/status/' + post[2];
    u.search = '';
  }
  if (!o.navegador && video && (o.modo || (!x && !(instagram && u.pathname.startsWith('/p/'))))) {
    return aprenderVideo(config, video.url, objetivo, { ...o, sinal });
  }
  const leitores = config.leitores;
  const navegador = o.navegador || instagram || (x && !post);
  const perfil = navegador ? o.perfil || crypto.randomUUID() : null;
  const chave = [u.href, objetivo, o.item, o.arquivos, perfil, !!o.abrir];
  return comMaterial(config.pasta, chave, sinal, async (pasta, sinal) => {
    const rodada = new Rodada(leitores, sinal);
    const buscar: Buscar = url => buscarPagina(url, { ...config.rede, sinal, pastaFontes });
    const pagina = await coleta(pasta, () => coletar(u, post ? post[2] : undefined, { ...o, navegador, sinal }, buscar, pasta, pastaFontes));
    if (pagina.indice) return { origem: pagina.origem, objetivo, avisos: pagina.indice, leituras: [], linhas: [], perguntas: [] };
    const { origem, id, avisos, blocos, versao } = pagina;
    const imagens = Array.from({ length: pagina.fotos }, (_, i) => join(pasta, 'tela-' + i + '.jpg'));
    const dados: Record<string, string> = {}, provas: Record<string, string> = {};
    for (const [i, b] of blocos.entries()) {
      const teto = Math.floor(42000 / blocos.length);
      if (b.texto.length > teto) avisos.push('Leitura parcial. Faltou o fim de ' + b.onde + ' após ' + teto + ' caracteres.');
      const partes = b.texto.slice(0, teto).match(/[\s\S]{1,1400}/g) ?? [];
      partes.forEach((t, j) => {
        const chave = 'T' + i + '-' + j;
        dados[chave] = t;
        provas[chave] = b.onde + ', caracteres ' + (1 + j * 1400) + '–' + (j * 1400 + t.length);
      });
    }
    const telas = Object.fromEntries(imagens.map((_, i) => ['I' + i, 'tela-' + i + '.jpg']));
    return registrar(config.pasta, perfil ? JSON.stringify([perfil, id]) : id, versao, objetivo,
      { origem, avisos, rodada, pasta, imagens, dados: { ...dados, ...telas }, provas: { ...provas, ...telas } }, sinal);
  }).catch(e => {
    if (e instanceof PrecisaNavegador) return aprenderLink(config, link, objetivo, { ...o, sinal, navegador: true });
    throw e;
  });
}

export async function coletar(u: URL, post: string | undefined, o: PedidoLink & { sinal: AbortSignal }, buscar: Buscar, pasta: string, pastaFontes: string) {
  const { sinal } = o;
  let id = post ? 'x:' + post : u.href;
  let origem = u.href;
  let blocos: Bloco[] = [], fotos: Buffer[] = [];
  const avisos: string[] = [];
  const abrir = async () => {
    sinal.throwIfAborted();
    if (!o.abrir) throw new Error('Leitura simples insuficiente. Abra com o navegador de um bot autorizado.');
    if (!o.navegador) throw new PrecisaNavegador();
    const c = await comFonte(pastaFontes, u.href, () => o.abrir!(u.href, sinal));
    origem += ' · ' + c.titulo;
    blocos = c.partes.map((texto, i) => ({ onde: 'publicação ou bloco ' + (i + 1), texto }));
    fotos = c.fotos;
    if (c.faltou.length) avisos.push('Leitura parcial. Faltou verificar ' + c.faltou.join(', ') + '.');
  };
  if (o.navegador) {
    await abrir();
  } else if (post) {
    const url = new URL('https://publish.x.com/oembed');
    url.searchParams.set('url', u.href);
    url.searchParams.set('omit_script', 'true');
    const r = await buscar(url.href).then(p => JSON.parse(p.corpo)).catch(e => {
      if (e instanceof PaginaIndisponivel || e instanceof SyntaxError) return null;
      throw e;
    });
    const texto = typeof r?.html === 'string' && textoHtml(/<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(r.html)?.[1] ?? '');
    if (!texto) await abrir();
    else {
      origem += ' · ' + (r.author_name || 'autor não informado');
      blocos.push({ onde: 'post ' + post, texto });
      avisos.push('Só o texto do post individual. Para fio ou fotos use navegador. Para vídeo escolha modo.');
    }
  } else if (u.hostname === 'github.com' && /^\/[\w.-]+\/[\w.-]+(?:\/tree\/[^/]+|\/blob\/[^/]+\/[^/]+(?:\/[^/]+)*)?\/?$/.test(u.pathname)) {
    blocos = await repositorio(u, o.arquivos ?? [], buscar);
    origem += ' · ' + blocos.map(b => b.onde).join(', ');
  } else {
    const { corpo, tipo } = await buscar(u.href).catch(e => {
      if (o.abrir && e instanceof PaginaIndisponivel) return { corpo: '', tipo: '' };
      throw e;
    });
    if (/<(?:rss|feed|rdf:RDF)\b/i.test(corpo)) {
      const itens = publicacoes(corpo, u.href);
      if (!itens.length) throw new Error('Feed sem publicações legíveis.');
      const p = o.item ? itens.find(p => p.id === o.item || p.link === o.item) : itens.length === 1 ? itens[0] : null;
      if (!p) return { origem, indice: [
        'Escolha uma publicação pelo campo item ou abra o link próprio. Índice do feed, sem estudo.',
        ...itens.slice(0, 30).map(v => JSON.stringify([v.id, v.link, v.titulo, v.autor, v.data]).slice(0, 600)),
        ...(itens.length > 30 ? ['Índice parcial. Mostrei as primeiras 30 publicações.'] : []),
      ] };
      id += '#' + p.id;
      origem = [p.link || origem, p.id, p.titulo, p.autor, p.data].filter(Boolean).join(' · ');
      blocos.push({ onde: p.id, texto: p.texto });
      avisos.push('Leitura parcial. Só o conteúdo do feed, sem conferir a página original.');
    } else if (/html/i.test(tipo) || /^\s*</.test(corpo)) {
      const a = artigo(corpo);
      const incompleto = a.parcial || /(?:…|\.\.\.)$/.test(a.texto);
      if (!a.texto || (incompleto && o.abrir)) await abrir();
      else {
        origem = [origem, a.titulo, a.autor].filter(Boolean).join(' · ');
        blocos.push({ onde: 'artigo', texto: a.texto });
        if (incompleto) avisos.push('Leitura parcial. Não confirmei o fim do artigo. Repita com navegador.');
      }
    } else if (/^(text\/|application\/json)/i.test(tipo)) blocos.push({ onde: 'texto', texto: corpo });
    else await abrir();
  }
  sinal.throwIfAborted();
  if (!blocos.some(b => b.texto.trim()) && !fotos.length) throw new Error('Sem conteúdo. Abra o link original no navegador.');
  if (blocos.length > 100) {
    blocos = blocos.slice(0, 100);
    avisos.push('Leitura parcial. Faltam publicações após a centésima.');
  }
  const versao = hash(JSON.stringify([post ? origem.slice(u.href.length) : origem, blocos.map(b => b.texto), fotos.map(hash), avisos]));
  fotos.forEach((f, i) => writeFileSync(join(pasta, 'tela-' + i + '.jpg'), f));
  return { origem, id, avisos, blocos, versao, fotos: fotos.length };
}
