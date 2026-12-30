import { existsSync, statSync } from 'node:fs';
import { pedirPublico } from '../casa/baixar.ts';
import path from 'node:path';
import { emFundo } from '../core/em-fundo.ts';
import { testesVencidos } from '../casa/clientes.ts';
import { acharArquivos } from './arquivos.ts';
import type { Conferencia } from './checagem.ts';
import { dizQueEntregou } from './intencao.ts';
import type { Bot } from './registry.ts';
import { comandosDePublicacao, lerSaida, validarEntrega } from './regras.ts';
import type { ModoDaRodada } from './runner.ts';
import { lerBlocoFinal, type Transcricao } from './transcricao.ts';

const fundo = emFundo(import.meta.url, { regrasDuras });
export const conferirArquivos = (...args: Parameters<typeof regrasDuras>) => fundo('regrasDuras', ...args);

/** Só os links que o bot apresentou no bloco final. HEAD sem cookies, conferindo cada destino. */
export async function conferirLinks(texto: string, c: Conferencia, sinal: AbortSignal, pedir = pedirPublico): Promise<Conferencia> {
  if (c.veredito !== 'pronto') return c;
  const { resultado, prova } = lerBlocoFinal(texto);
  const links = new Set<string>();
  for (const campo of [resultado, prova]) {
    for (let parte of campo.replaceAll('](', ' ').split(' ')) {
      if (!parte.startsWith('https://')) continue;
      while ('.),]>'.includes(parte.at(-1)!)) parte = parte.slice(0, -1);
      links.add(parte);
    }
  }
  if (!links.size) return c;
  const prazo = AbortSignal.any([sinal, AbortSignal.timeout(5000)]);
  const sumiu = (r: Response) => r.status === 404 || r.status === 410;
  const conferir = async (original: string) => {
    let link = original;
    try {
      for (let i = 0; i < 5; i++) {
        const r = await pedir(link, prazo, {}, 'HEAD');
        if (sumiu(r)) {
          const get = await pedir(link, prazo, {}, 'GET');
          await get.body?.cancel();
          return sumiu(get) ? original : null;
        }
        const destino = r.headers.get('location');
        if (!destino || r.status < 300 || r.status >= 400) break;
        link = new URL(destino, link).href;
      }
    } catch { /* sem confirmação */ }
    return null;
  };
  const fila = [...links];
  while (fila.length && !prazo.aborted) {
    const erros = await Promise.all(fila.splice(0, 6).map(conferir));
    const falta = erros.filter(Boolean).map(link => 'Este endereço não abre: ' + link);
    if (falta.length) return { ...c, veredito: 'continuar', falta, por: 'regras-duras', regras: falta };
  }
  return c;
}

export function regrasDuras(bot: Bot, pasta: string, t: Transcricao, c: Conferencia, desdeMs: number, modo: ModoDaRodada = 'entrega'): Conferencia {
  const publicou = comandosDePublicacao(t);
  if (publicou.length) {
    const falta = [`rodou comando que publica ou mexe fora da máquina: ${publicou.join('; ')}. Publicar e mexer em conta é do Joel`];
    return { ...c, veredito: 'bloqueado', falta, por: 'regras-duras', regras: falta };
  }
  if (modo === 'opiniao' || c.veredito !== 'pronto') return c;
  let saida;
  try {
    saida = lerSaida(path.dirname(bot.arquivo));
  } catch (err) {
    return { ...c, veredito: 'bloqueado', falta: [`o esquema de entrega do bot está quebrado: ${(err as Error).message}`], por: 'regras-duras' };
  }
  const problemas = [...testesVencidos(pasta, t.arquivosEscritos), ...arquivosQueFaltam(bot, pasta, t), ...(saida ? validarEntrega(pasta, saida, desdeMs) : [])];
  if (!problemas.length) return c;
  const falta = problemas.slice(0, 3);
  if (problemas.length > 3) falta[2] = `${falta[2]} (e mais ${problemas.length - 3} problema${problemas.length - 3 > 1 ? 's' : ''} do mesmo tipo: confira todos)`;
  return { ...c, veredito: 'continuar', falta, por: 'regras-duras', regras: problemas };
}

const CITADO = /(?<![\w@~.:\\/-])[\w@~.:\\/-]*[\w-]\.(?:html?|md|json|css|m?js|ts|csv|txt|pdf|png|jpe?g|webp|svg|gif|mp4|xlsx|docx)\b/gi;

/** Arquivo que o bot diz que entregou (linha Resultado) tem que existir na pasta dele (item 6). */
export function arquivosQueFaltam(bot: Bot, pasta: string, t: Transcricao): string[] {
  for (const arquivo of t.arquivosEscritos) {
    const s = statSync(path.resolve(pasta, arquivo), { throwIfNoEntry: false });
    if (s?.isFile() && s.size === 0) return [`O arquivo ${arquivo} está vazio ou não pode ser lido.`];
  }
  if (bot.autonomia === 'investigar') return [];
  const resultado = lerBlocoFinal(t.resultado).resultado;
  const citados = [...new Set(resultado.replace(/https?:\/\/\S+/gi, ' ').match(CITADO) ?? [])];
  // Uma sugestão ou referência no texto não afirma que o arquivo foi entregue.
  if (!t.arquivosEscritos.length && !dizQueEntregou(t.resultado) && !citados.some(c => resultado.startsWith(c))) return [];
  return citados.flatMap(c => {
    const direto = [path.resolve(pasta, c), path.resolve(pasta, '..', c)].find(a => existsSync(a));
    const achado = direto ?? acharArquivos(pasta, '**/' + path.basename(c))[0];
    if (achado) {
      const s = statSync(path.resolve(pasta, achado), { throwIfNoEntry: false });
      if (s?.isFile() && s.size) return [];
      return [`O arquivo ${c} está vazio ou não pode ser lido.`];
    }
    return [`você disse que entregou ${c}, mas esse arquivo não está na sua pasta: crie ou corrija o nome`];
  });
}
