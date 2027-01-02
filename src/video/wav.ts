// WAV PCM 16 bits mono: ler, cortar o silêncio das pontas, juntar e gravar. Sem programa externo.
export interface Audio { taxa: number; amostras: Int16Array }

export function lerWav(b: Buffer): Audio {
  if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') throw new Error('arquivo de voz inválido: não é WAV');
  let taxa = 0, canais = 0, bits = 0, tipo = 0;
  for (let p = 12; p + 8 <= b.length;) {
    const id = b.toString('latin1', p, p + 4), tam = b.readUInt32LE(p + 4), corpo = p + 8;
    if (id === 'fmt ') {
      tipo = b.readUInt16LE(corpo); canais = b.readUInt16LE(corpo + 2); taxa = b.readUInt32LE(corpo + 4); bits = b.readUInt16LE(corpo + 14);
    } else if (id === 'data') {
      if ((tipo !== 1 && tipo !== 0xfffe) || bits !== 16 || canais < 1 || !taxa) throw new Error('arquivo de voz inválido: esperava PCM de 16 bits');
      const quadros = Math.floor(Math.min(tam, b.length - corpo) / (2 * canais));
      const amostras = new Int16Array(quadros);
      for (let i = 0; i < quadros; i++) {
        let soma = 0;
        for (let c = 0; c < canais; c++) soma += b.readInt16LE(corpo + (i * canais + c) * 2);
        amostras[i] = Math.round(soma / canais);
      }
      return { taxa, amostras };
    }
    p = corpo + tam + (tam % 2);
  }
  throw new Error('arquivo de voz inválido: sem áudio');
}

export function escreverWav({ taxa, amostras }: Audio): Buffer {
  const b = Buffer.alloc(44 + amostras.length * 2);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + amostras.length * 2, 4); b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(taxa, 24);
  b.writeUInt32LE(taxa * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36, 'latin1'); b.writeUInt32LE(amostras.length * 2, 40);
  for (let i = 0; i < amostras.length; i++) b.writeInt16LE(amostras[i]!, 44 + i * 2);
  return b;
}

/** A voz sintética deixa quase meio segundo mudo em cada ponta, o que mata o ritmo do diálogo. */
export function semPontas({ taxa, amostras }: Audio, folga = 0.03, limiar = 260): Audio {
  let de = 0, ate = amostras.length;
  while (de < ate && Math.abs(amostras[de]!) < limiar) de++;
  while (ate > de && Math.abs(amostras[ate - 1]!) < limiar) ate--;
  if (de === ate) throw new Error('a voz voltou muda');
  const f = Math.round(folga * taxa);
  return { taxa, amostras: amostras.slice(Math.max(0, de - f), Math.min(amostras.length, ate + f)) };
}

/** Deixa as vozes na mesma altura, no nível de vídeo de celular. Só o pico é amaciado, para não estourar. */
export function nivelar({ taxa, amostras }: Audio, alvo = 0.17): Audio {
  let soma = 0, n = 0;
  for (const a of amostras) if (Math.abs(a) > 500) { soma += (a / 32768) ** 2; n++; }
  const ganho = n ? Math.min(6, alvo / Math.sqrt(soma / n)) : 1;
  const joelho = 0.6, teto = 0.89;
  return { taxa, amostras: amostras.map((a) => {
    const x = Math.abs(a / 32768) * ganho;
    const y = x <= joelho ? x : joelho + (teto - joelho) * Math.tanh((x - joelho) / (teto - joelho));
    return Math.round(Math.sign(a) * y * 32767);
  }) };
}

/** Junta trechos com silêncio antes de cada um. Devolve onde cada trecho começa e termina, em segundos. */
export function juntar(trechos: { audio: Audio; antes: number }[], depois: number): { audio: Audio; tempos: { inicio: number; fim: number }[] } {
  const taxa = trechos[0]!.audio.taxa;
  if (trechos.some((t) => t.audio.taxa !== taxa)) throw new Error('as vozes vieram com taxas diferentes');
  const mudo = (s: number) => Math.round(s * taxa);
  const total = trechos.reduce((n, t) => n + mudo(t.antes) + t.audio.amostras.length, mudo(depois));
  const amostras = new Int16Array(total);
  const tempos: { inicio: number; fim: number }[] = [];
  let p = 0;
  for (const t of trechos) {
    p += mudo(t.antes);
    amostras.set(t.audio.amostras, p);
    tempos.push({ inicio: p / taxa, fim: (p + t.audio.amostras.length) / taxa });
    p += t.audio.amostras.length;
  }
  return { audio: { taxa, amostras }, tempos };
}
