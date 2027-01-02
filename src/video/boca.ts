// A boca sai do som de verdade da fala: volume em cada quadro, e a vogal esperada ali decide se ela arredonda.
// Um algarismo por quadro: 0 fechada, 1 pouco aberta, 2 aberta, 3 bem aberta, 4 redonda.
import type { Audio } from './wav.ts';

/** Onde caem as vogais, com o texto espalhado pelo tempo da fala. */
function vogalEm(texto: string, fracao: number): string {
  const letras = [...texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()].filter((l) => /[a-z]/.test(l));
  if (!letras.length) return '';
  const meio = Math.min(letras.length - 1, Math.floor(fracao * letras.length));
  for (let d = 0; d < 3; d++) for (const i of [meio - d, meio + d]) if (letras[i] && /[aeiou]/.test(letras[i]!)) return letras[i]!;
  return '';
}

export function bocaDaFala({ taxa, amostras }: Audio, texto: string, fps = 30): string {
  const quadros = Math.max(1, Math.ceil((amostras.length / taxa) * fps));
  const janela = taxa / fps;
  const volume: number[] = [];
  for (let q = 0; q < quadros; q++) {
    const de = Math.floor(q * janela), ate = Math.min(amostras.length, Math.floor((q + 1) * janela));
    let soma = 0;
    for (let i = de; i < ate; i++) soma += amostras[i]! ** 2;
    volume.push(ate > de ? Math.sqrt(soma / (ate - de)) : 0);
  }
  // Cada voz tem um volume. O forte desta fala vira a régua dela.
  const forte = volume.slice().sort((a, b) => a - b)[Math.floor(quadros * 0.92)]!;
  if (forte < 120) return '0'.repeat(quadros);
  const formas = volume.map((v, q) => {
    const n = v / forte;
    if (n < 0.09) return 0;
    const abre = n < 0.34 ? 1 : n < 0.72 ? 2 : 3;
    return abre >= 2 && /[ou]/.test(vogalEm(texto, (q + 0.5) / quadros)) ? 4 : abre;
  });
  // Forma de um quadro só parece tremida: fica a anterior.
  for (let q = 1; q < quadros - 1; q++) if (formas[q] !== formas[q - 1] && formas[q] !== formas[q + 1]) formas[q] = formas[q - 1]!;
  formas[quadros - 1] = 0;
  return formas.join('');
}
