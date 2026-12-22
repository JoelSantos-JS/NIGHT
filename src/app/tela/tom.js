// O tom de uma voz, medido do som: é o que diz se ela é feminina ou masculina. Conta pura, sem página, para dar para testar.

/** Frequência da voz neste pedaço de som, em Hz; null no silêncio, no ruído e nas consoantes. */
export function tomDe(x, taxa) {
  let forca = 0; for (const v of x) forca += v * v;
  if (Math.sqrt(forca / x.length) < 0.008) return null;
  const de = Math.floor(taxa / 380); const ate = Math.min(Math.ceil(taxa / 65), Math.floor(x.length / 2)); const n = x.length - ate;
  const nota = (d) => { let xy = 0; let xx = 0; let yy = 0; for (let i = 0; i < n; i++) { const a = x[i]; const b = x[i + d]; xy += a * b; xx += a * a; yy += b * b; } return xy / (Math.sqrt(xx * yy) || 1); };
  const notas = []; let maior = 0; for (let d = de; d <= ate; d++) { const v = nota(d); notas.push(v); if (v > maior) maior = v; }
  if (maior < 0.7) return null;
  // O primeiro pico quase tão bom quanto o maior: o maior de todos às vezes é o dobro do período.
  for (let i = 1; i < notas.length - 1; i++) if (notas[i] > maior * 0.9 && notas[i] >= notas[i - 1] && notas[i] >= notas[i + 1]) return taxa / (de + i);
  return null;
}
export const meio = (l) => (l.length ? [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)] : null);

/** De um som inteiro (a amostra da voz). null se houver fala de menos. */
export function tomDoSom(dados, taxa) {
  const passo = Math.floor(taxa * 0.05); const janela = Math.floor(taxa * 0.045); const tons = [];
  for (let i = 0; i + janela <= dados.length && tons.length < 400; i += passo) { const t = tomDe(dados.subarray(i, i + janela), taxa); if (t) tons.push(t); }
  return tons.length >= 12 ? meio(tons) : null;
}

/** Escuta uma voz ao vivo até ter fala bastante e avisa o tom. Devolve como parar. */
export function escutarTom(stream, pronto) {
  let ctx; try { ctx = new AudioContext(); } catch { return () => {}; }
  const olho = ctx.createAnalyser(); olho.fftSize = 2048; ctx.createMediaStreamSource(stream).connect(olho);
  const x = new Float32Array(2048); const tons = []; let t = null;
  const parar = () => { clearInterval(t); if (ctx.state !== 'closed') ctx.close().catch(() => {}); };
  t = setInterval(() => { olho.getFloatTimeDomainData(x); const hz = tomDe(x, ctx.sampleRate); if (hz) tons.push(hz); if (tons.length >= 50) { parar(); pronto(meio(tons)); } }, 60);
  return parar;
}
