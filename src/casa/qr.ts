// QR code pequeno (texto curto, correção M, versões 1 a 10), sem dependência: serve para abrir o DarkLune no celular.
// Segue a ISO/IEC 18004. Devolve as linhas do desenho: true = quadrado escuro.

/** Por versão (1 a 10), na correção M: letras de correção por bloco e quantos blocos. */
const CORRECAO = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCOS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];

const EXP = new Uint8Array(512); const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; EXP[i + 255] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
const vezes = (a: number, b: number) => (a && b ? EXP[LOG[a]! + LOG[b]!]! : 0);

function correcao(dados: number[], n: number): number[] {
  let g = [1];
  for (let i = 0; i < n; i++) { const p = [...g, 0]; g.forEach((c, k) => { p[k + 1]! ^= vezes(c, EXP[i]!); }); g = p; }
  const r = [...dados, ...new Array<number>(n).fill(0)];
  for (let i = 0; i < dados.length; i++) { const f = r[i]!; if (f) g.forEach((c, k) => { r[i + k]! ^= vezes(c, f); }); }
  return r.slice(dados.length);
}

/** Módulos que sobram para dados numa versão, tirando os desenhos fixos. */
function modulosDeDados(v: number): number {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v >= 7) n -= 36; }
  return n;
}

export function qr(texto: string): boolean[][] {
  const bytes = [...Buffer.from(texto, 'utf8')];
  let v = 1; let cap = 0;
  for (; v <= 10; v++) { cap = Math.floor(modulosDeDados(v) / 8) - CORRECAO[v - 1]! * BLOCOS[v - 1]!; if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= cap * 8) break; }
  if (v > 10) throw new Error('texto longo demais para o código');
  const bits: number[] = [];
  const poe = (x: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1); };
  poe(4, 4); poe(bytes.length, v < 10 ? 8 : 16); for (const b of bytes) poe(b, 8);
  poe(0, Math.min(4, cap * 8 - bits.length)); poe(0, (8 - (bits.length % 8)) % 8);
  const dados: number[] = []; for (let i = 0; i < bits.length; i += 8) dados.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let i = 0; dados.length < cap; i++) dados.push(i % 2 ? 0x11 : 0xec);

  // Divide em blocos (os primeiros podem ter uma letra a menos) e intercala.
  const nb = BLOCOS[v - 1]!; const ec = CORRECAO[v - 1]!; const curto = Math.floor(cap / nb); const longos = cap % nb;
  const partes: number[][] = []; for (let i = 0, p = 0; i < nb; i++) { const t = curto + (i >= nb - longos ? 1 : 0); partes.push(dados.slice(p, p + t)); p += t; }
  const ecs = partes.map((p) => correcao(p, ec)); const fluxo: number[] = [];
  for (let i = 0; i <= curto; i++) for (const p of partes) if (i < p.length) fluxo.push(p[i]!);
  for (let i = 0; i < ec; i++) for (const e of ecs) fluxo.push(e[i]!);

  const n = 17 + 4 * v; const m = Array.from({ length: n }, () => new Array<boolean>(n).fill(false)); const fixo = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const pinta = (x: number, y: number, e: boolean) => { if (x >= 0 && y >= 0 && x < n && y < n) { m[y]![x] = e; fixo[y]![x] = true; } };
  for (let i = 0; i < n; i++) { pinta(6, i, i % 2 === 0); pinta(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]] as const) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); pinta(cx + dx, cy + dy, d !== 2 && d !== 4); }
  if (v >= 2) {
    const q = Math.floor(v / 7) + 2; const passo = Math.ceil((v * 4 + 4) / (q * 2 - 2)) * 2; const pos = [6]; for (let p = n - 7; pos.length < q; p -= passo) pos.splice(1, 0, p);
    pos.forEach((y, i) => pos.forEach((x, j) => { if ((i === 0 && j === 0) || (i === 0 && j === q - 1) || (i === q - 1 && j === 0)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) pinta(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  }
  const formato = (mascara: number) => {
    let r = mascara; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537); // correção M = 00
    const f = ((mascara << 10) | r) ^ 0x5412; const b = (i: number) => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) pinta(8, i, b(i));
    pinta(8, 7, b(6)); pinta(8, 8, b(7)); pinta(7, 8, b(8));
    for (let i = 9; i < 15; i++) pinta(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) pinta(n - 1 - i, 8, b(i));
    for (let i = 8; i < 15; i++) pinta(8, n - 15 + i, b(i));
    pinta(8, n - 8, true);
  };
  formato(0);
  if (v >= 7) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25); const f = (v << 12) | r; for (let i = 0; i < 18; i++) { const e = ((f >>> i) & 1) === 1; const a = n - 11 + (i % 3); const c = Math.floor(i / 3); pinta(a, c, e); pinta(c, a, e); } }

  let i = 0;
  for (let d = n - 1; d >= 1; d -= 2) {
    if (d === 6) d = 5;
    for (let k = 0; k < n; k++) for (let j = 0; j < 2; j++) {
      const x = d - j; const y = ((d + 1) & 2) === 0 ? n - 1 - k : k;
      if (!fixo[y]![x] && i < fluxo.length * 8) { m[y]![x] = ((fluxo[i >>> 3]! >>> (7 - (i & 7))) & 1) === 1; i++; }
    }
  }
  const MASCARAS: ((x: number, y: number) => boolean)[] = [(x, y) => (x + y) % 2 === 0, (_x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
  const aplica = (k: number) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixo[y]![x] && MASCARAS[k]!(x, y)) m[y]![x] = !m[y]![x]; };
  /** Quanto o desenho atrapalha a câmera: faixas longas, blocos cheios, desenho parecido com os cantos e desequilíbrio. */
  const peso = () => {
    let p = 0; let escuros = 0; const colunas = m[0]!.map((_, x) => m.map((l) => l[x]!));
    for (const l of [...m, ...colunas]) { const s = l.map((c) => (c ? '1' : '0')).join(''); for (const f of s.match(/0{5,}|1{5,}/g) ?? []) p += f.length - 2; p += 40 * [...s.matchAll(/(?=10111010000|00001011101)/g)].length; }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (m[y]![x]) escuros++; if (x && y && m[y]![x] === m[y - 1]![x] && m[y]![x] === m[y]![x - 1] && m[y]![x] === m[y - 1]![x - 1]) p += 3; }
    return p + 10 * Math.floor(Math.abs((escuros * 100) / (n * n) - 50) / 5);
  };
  let melhor = 0; let menor = Infinity;
  for (let k = 0; k < 8; k++) { aplica(k); formato(k); const p = peso(); if (p < menor) { menor = p; melhor = k; } aplica(k); }
  aplica(melhor); formato(melhor);
  return m;
}
