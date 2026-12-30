// Fase 7 completa: ouvir o áudio quando o vídeo não tem legenda. Chama o serviço de voz em Python
// (services/speech, faster-whisper local; Groq só se ligado), que já está instalado no PC para a voz do DarkLune.

import path from 'node:path';
import type { Executar } from '../bots/runner.ts';
import type { Trecho } from './legendas.ts';

export interface ResultadoStt {
  motor: string;
  idioma: string | null;
  trechos: Trecho[];
}

/** Quem transcreve o áudio (o de verdade chama o Python; os testes passam um falso). */
export interface Ouvinte {
  transcrever(wav: string, sinal: AbortSignal, soLocal?: boolean): Promise<ResultadoStt>;
}

export const PASTA_SPEECH = path.join(import.meta.dirname, '..', '..', 'services', 'speech');
export const pythonPadrao = () => process.env.NIGHT_SPEECH_PYTHON
  || path.join(PASTA_SPEECH, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');

/** Lê a saída do transcrever.py. Trecho de baixa confiança fica com "(?)" no fim: o resumo sabe que pode estar errado. */
export function lerSaidaStt(stdout: string): ResultadoStt {
  const linha = stdout.trim().split(/\r?\n/).filter((l) => l.startsWith('{')).pop();
  if (!linha) throw new Error('a transcrição do áudio não devolveu nada');
  const j = JSON.parse(linha) as { motor?: string; idioma?: string | null; segmentos?: { inicio: number; fim: number; texto: string; baixa_confianca?: boolean }[] };
  const trechos = (j.segmentos ?? []).filter((s) => typeof s.texto === 'string' && s.texto.trim())
    .map((s) => ({ inicio: Number(s.inicio) || 0, fim: Number(s.fim) || 0, texto: `${s.texto.trim()}${s.baixa_confianca ? ' (?)' : ''}` }));
  return { motor: j.motor ?? 'whisper', idioma: j.idioma ?? null, trechos };
}

/**
 * Whisper pelo serviço de voz. Motor: NIGHT_TRANSCRICAO_STT = local (padrão, de graça, no CPU) ou groq (pago: cerca de
 * US$ 0,04 por hora de áudio; o áudio sai do PC).
 */
export class WhisperDoNight implements Ouvinte {
  constructor(private readonly executar: Executar, private readonly python = pythonPadrao(), private readonly motor = process.env.NIGHT_TRANSCRICAO_STT === 'groq' ? 'groq' : 'local') {}

  async transcrever(wav: string, sinal: AbortSignal, soLocal = false): Promise<ResultadoStt> {
    const s = await this.executar({
      bin: this.python, args: ['-m', 'night_speech.transcrever', wav, '--motor', soLocal ? 'local' : this.motor], cwd: PASTA_SPEECH, env: process.env,
    }, sinal);
    if (s.code === null && /ENOENT/.test(s.stderr)) throw new Error('o serviço de voz não está instalado (services/speech/README.md); sem ele o DarkLune não ouve o áudio');
    if (s.code === 3) throw new Error(`falta biblioteca no serviço de voz: ${s.stderr.trim().slice(-200)}`);
    if (s.code !== 0) throw new Error(`a transcrição do áudio falhou: ${s.stderr.trim().slice(-200) || `código ${s.code}`}`);
    return lerSaidaStt(s.stdout);
  }
}
