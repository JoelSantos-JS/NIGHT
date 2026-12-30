import { existsSync } from 'node:fs';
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
  if (bot.autonomia === 'investigar') return [];
  const resultado = lerBlocoFinal(t.resultado).resultado;
  const citados = [...new Set(resultado.replace(/https?:\/\/\S+/gi, ' ').match(CITADO) ?? [])];
  // Uma sugestão ou referência no texto não afirma que o arquivo foi entregue.
  if (!t.arquivosEscritos.length && !dizQueEntregou(t.resultado) && !citados.some(c => resultado.startsWith(c))) return [];
  return citados.filter((c) => {
    if (path.isAbsolute(c) ? existsSync(c) : (existsSync(path.join(pasta, c)) || existsSync(path.join(path.dirname(pasta), c)))) return false;
    return acharArquivos(pasta, `**/${path.basename(c.replace(/\\/g, '/'))}`).length === 0;
  }).map((c) => `você disse que entregou ${c}, mas esse arquivo não está na sua pasta: crie ou corrija o nome`);
}
