import type { StudioPersonagem } from '../types';

// Personagem do diálogo, da cintura para cima. Origem do desenho: o meio da cintura, com o y para baixo.
// Tudo é função do quadro: o mesmo vídeo sai igual duas vezes.

const TRACO = '#17131F';
const FIO = 9;

export interface PessoaProps {
  ficha: StudioPersonagem;
  /** 1 olha para a direita, -1 para a esquerda. */
  lado: 1 | -1;
  frame: number;
  /** Quadros desde o começo do gesto e até o fim dele. */
  entrou: number;
  sai: number;
  falando: boolean;
  boca: number;
  /** Volume recente da fala, de 0 a 1. Move cabeça e mão. */
  energia: number;
  emocao: string;
  gesto: string;
}

interface Ponto { x: number; y: number }
type Pose = { esq: Ponto; dir: Ponto; ombro: number; maoEsq?: Mao; maoDir?: Mao };
type Mao = 'punho' | 'aberta' | 'dedo';

const semente = (s: string) => [...s].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 7);
const entre = (a: number, b: number, t: number) => a + (b - a) * t;
/** Passa um pouco do ponto e assenta: gesto com peso, sem mola sem fim. */
const assenta = (t: number) => {
  const x = Math.max(0, Math.min(1, t));
  const c = 1.9;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
};

const PARADO: Pose = { esq: { x: -176, y: 30 }, dir: { x: 176, y: 30 }, ombro: 0 };
// "dir" é o braço do lado para onde a pessoa olha.
const POSES: Record<string, Pose> = {
  parado: PARADO,
  explica: { esq: { x: -168, y: 20 }, dir: { x: 262, y: -292 }, ombro: 0, maoDir: 'aberta' },
  aponta: { esq: { x: -150, y: 0 }, dir: { x: 336, y: -352 }, ombro: 6, maoDir: 'dedo' },
  'cruza-bracos': { esq: { x: 86, y: -176 }, dir: { x: -86, y: -150 }, ombro: 8 },
  'mao-na-cabeca': { esq: { x: -160, y: 20 }, dir: { x: 150, y: -566 }, ombro: 10, maoDir: 'aberta' },
  comemora: { esq: { x: -258, y: -560 }, dir: { x: 258, y: -560 }, ombro: 20 },
  'da-de-ombros': { esq: { x: -276, y: -300 }, dir: { x: 276, y: -300 }, ombro: 34, maoEsq: 'aberta', maoDir: 'aberta' },
};

interface Rosto { sobe: number; gira: number; palpebra: number; baixo: number; pupila: number; canto: number; cabeca: number }
// sobe e gira: sobrancelha. canto: cantos da boca, para cima ou para baixo. cabeca: inclinação.
const ROSTOS: Record<string, Rosto> = {
  neutro: { sobe: 0, gira: 0, palpebra: 0.1, baixo: 0, pupila: 1, canto: 3, cabeca: 0 },
  feliz: { sobe: 9, gira: -3, palpebra: 0.06, baixo: 0.26, pupila: 1.05, canto: 17, cabeca: -3 },
  bravo: { sobe: -11, gira: 19, palpebra: 0.27, baixo: 0.1, pupila: 0.86, canto: -11, cabeca: 4 },
  triste: { sobe: 5, gira: -17, palpebra: 0.3, baixo: 0, pupila: 1, canto: -14, cabeca: 6 },
  surpreso: { sobe: 23, gira: -4, palpebra: -0.16, baixo: -0.06, pupila: 0.7, canto: 0, cabeca: -5 },
  desconfiado: { sobe: -3, gira: 7, palpebra: 0.44, baixo: 0.2, pupila: 0.9, canto: -5, cabeca: 7 },
  'sem-graca': { sobe: 12, gira: -12, palpebra: 0.16, baixo: 0.1, pupila: 0.8, canto: -4, cabeca: -6 },
};

/** Cotovelo entre o ombro e a mão. Mão na altura do peito: cotovelo embaixo. Nos outros casos, para fora. */
function cotovelo(o: Ponto, m: Ponto, a: number, b: number, fora: number): Ponto {
  const dx = m.x - o.x, dy = m.y - o.y;
  const d = Math.min(a + b - 1, Math.max(Math.abs(a - b) + 1, Math.hypot(dx, dy)));
  const k = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - k * k));
  const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy);
  const um = { x: o.x + ux * k - uy * h, y: o.y + uy * k + ux * h };
  const dois = { x: o.x + ux * k + uy * h, y: o.y + uy * k - ux * h };
  if (m.y < o.y + 110 && m.y > o.y - 90) return um.y > dois.y ? um : dois;
  return (um.x - dois.x) * fora > 0 ? um : dois;
}

function Braco({ ombro, mao, fora, roupa, pele, forma, giro }: { ombro: Ponto; mao: Ponto; fora: number; roupa: string; pele: string; forma: Mao; giro: number }) {
  const c = cotovelo(ombro, mao, 168, 160, fora);
  const pulso = { x: entre(c.x, mao.x, 0.86), y: entre(c.y, mao.y, 0.86) };
  const curva = `M ${ombro.x} ${ombro.y} L ${c.x} ${c.y} L ${pulso.x} ${pulso.y}`;
  const angulo = (Math.atan2(mao.y - c.y, mao.x - c.x) * 180) / Math.PI;
  return (
    <g strokeLinecap="round" strokeLinejoin="round" fill="none">
      <g transform={`translate(${mao.x} ${mao.y}) rotate(${angulo + giro})`}>
        {forma === 'aberta' ? (
          <g fill={pele} stroke={TRACO} strokeWidth={FIO - 1}>
            <path d="M -14 -25 C 6 -37 24 -40 46 -37 C 58 -35 58 -22 46 -21 C 64 -23 70 -9 56 -5 C 69 -3 68 12 53 12 C 62 16 56 29 42 27 C 22 31 0 32 -14 25 Z" />
            <path d="M 2 -28 C 2 -44 15 -56 25 -52 C 34 -48 27 -36 19 -28" />
          </g>
        ) : forma === 'dedo' ? (
          <g fill={pele} stroke={TRACO} strokeWidth={FIO - 1}>
            <path d="M -14 -25 C 6 -34 20 -33 30 -25 L 74 -21 C 88 -19 88 -3 74 -2 L 36 0 C 44 12 34 31 14 31 C 0 31 -8 29 -14 25 Z" />
            <path d="M 10 4 C 22 2 30 4 36 0" fill="none" />
          </g>
        ) : (
          <g fill={pele} stroke={TRACO} strokeWidth={FIO - 1}>
            <path d="M -14 -25 C 4 -35 34 -32 38 -10 C 42 14 26 32 4 31 C -4 31 -10 28 -14 25 Z" />
            <path d="M 10 -12 C 20 -14 28 -10 28 0" fill="none" />
          </g>
        )}
      </g>
      <path d={curva} stroke={TRACO} strokeWidth={80} />
      <path d={curva} stroke={roupa} strokeWidth={80 - FIO * 2} />
    </g>
  );
}

const CABECAS: Record<string, { d: string; larg: number; olhos: number; boca: number; topo: number }> = {
  // Três silhuetas que se separam de longe: caixote, gota e pera.
  caixa: { d: 'M -104 -150 C -102 -186 -72 -200 0 -200 C 72 -200 102 -186 104 -150 L 108 18 C 106 70 62 98 0 98 C -62 98 -106 70 -108 18 Z', larg: 108, olhos: -62, boca: 30, topo: -200 },
  gota: { d: 'M -112 -84 C -116 -168 -66 -210 0 -210 C 66 -210 116 -168 112 -84 C 108 -12 62 52 24 88 C 8 102 -8 102 -24 88 C -62 52 -108 -12 -112 -84 Z', larg: 112, olhos: -72, boca: 16, topo: -210 },
  pera: { d: 'M -76 -134 C -74 -180 -44 -198 0 -198 C 44 -198 74 -180 76 -134 C 80 -84 128 -40 128 20 C 126 78 74 106 0 106 C -74 106 -126 78 -128 20 C -128 -40 -80 -84 -76 -134 Z', larg: 118, olhos: -70, boca: 32, topo: -198 },
};

function CabeloAtras({ tipo, cor, topo }: { tipo: string; cor: string; topo: number }) {
  const s = { fill: cor, stroke: TRACO, strokeWidth: FIO, strokeLinejoin: 'round' as const };
  if (tipo === 'cacheado') {
    const bolas: [number, number, number][] = [[-118, -40, 52], [-132, -112, 56], [-104, -182, 58], [-40, -222, 60], [36, -224, 60], [102, -184, 58], [132, -114, 56], [120, -42, 52], [-98, 22, 42], [100, 20, 42]];
    return (
      <g>
        {bolas.map(([x, y, r], i) => <circle key={`c${i}`} cx={x} cy={y} r={r + FIO / 2} fill={TRACO} />)}
        {bolas.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r - FIO / 2} fill={cor} />)}
        <ellipse cx={0} cy={-90} rx={126} ry={126} fill={cor} />
      </g>
    );
  }
  if (tipo === 'longo') return <path {...s} d={`M -124 ${topo + 70} C -130 ${topo - 40} 130 ${topo - 40} 124 ${topo + 70} C 150 20 150 110 128 168 C 70 190 -70 190 -128 168 C -150 110 -150 20 -124 ${topo + 70} Z`} />;
  if (tipo === 'coque') return <circle {...s} cx={-34} cy={topo - 44} r={54} />;
  return null;
}

function CabeloFrente({ tipo, cor, topo, larg }: { tipo: string; cor: string; topo: number; larg: number }) {
  const s = { fill: cor, stroke: TRACO, strokeWidth: FIO, strokeLinejoin: 'round' as const };
  const t = topo;
  switch (tipo) {
    case 'topete':
      return <path {...s} d={`M ${-larg + 1} ${t + 86} C ${-larg - 8} ${t + 28} -84 ${t - 8} -46 ${t - 6} C -34 ${t - 62} 52 ${t - 82} 118 ${t - 44} C 104 ${t - 30} 100 ${t - 22} 104 ${t - 8} C 112 ${t + 20} ${larg + 4} ${t + 52} ${larg} ${t + 84} C 86 ${t + 76} 82 ${t + 44} 60 ${t + 36} C 14 ${t + 48} -40 ${t + 48} -74 ${t + 36} C -84 ${t + 52} -86 ${t + 76} ${-larg + 1} ${t + 86} Z`} />;
    case 'cacheado':
      return <path {...s} d={`M -98 ${t + 92} C -112 ${t + 44} -84 ${t + 8} -48 ${t + 14} C -30 ${t - 10} 6 ${t - 10} 20 ${t + 12} C 56 ${t - 2} 106 ${t + 30} 98 ${t + 92} C 76 ${t + 96} 66 ${t + 72} 48 ${t + 66} C 26 ${t + 82} 4 ${t + 74} -8 ${t + 60} C -30 ${t + 82} -62 ${t + 66} -98 ${t + 92} Z`} />;
    case 'careca':
      return (
        <g>
          <path {...s} d={`M ${-larg + 24} ${t + 78} C ${-larg - 16} ${t + 80} ${-larg - 14} ${t + 156} ${-larg - 2} ${t + 176} C ${-larg + 12} ${t + 150} ${-larg + 30} ${t + 120} ${-larg + 24} ${t + 78} Z`} />
          <path {...s} d={`M ${larg - 24} ${t + 78} C ${larg + 16} ${t + 80} ${larg + 14} ${t + 156} ${larg + 2} ${t + 176} C ${larg - 12} ${t + 150} ${larg - 30} ${t + 120} ${larg - 24} ${t + 78} Z`} />
          <path d={`M 18 ${t + 20} C 34 ${t + 20} 48 ${t + 30} 54 ${t + 44}`} fill="none" stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={9} strokeLinecap="round" />
        </g>
      );
    case 'longo':
      return <path {...s} d={`M ${-larg - 2} ${t + 130} C ${-larg - 12} ${t + 10} -60 ${t - 18} 8 ${t - 14} C 84 ${t - 12} ${larg + 12} ${t + 30} ${larg + 2} ${t + 130} C 92 ${t + 96} 58 ${t + 60} 30 ${t + 30} C -10 ${t + 66} -70 ${t + 84} ${-larg - 2} ${t + 130} Z`} />;
    case 'coque':
      return <path {...s} d={`M ${-larg} ${t + 104} C ${-larg - 8} ${t + 14} -60 ${t - 12} 0 ${t - 12} C 60 ${t - 12} ${larg + 8} ${t + 14} ${larg} ${t + 104} C 84 ${t + 62} 44 ${t + 42} 0 ${t + 42} C -44 ${t + 42} -84 ${t + 62} ${-larg} ${t + 104} Z`} />;
    default:
      return <path {...s} d={`M ${-larg} ${t + 110} C ${-larg - 10} ${t + 20} -70 ${t - 16} 0 ${t - 16} C 70 ${t - 16} ${larg + 10} ${t + 20} ${larg} ${t + 110} C 88 ${t + 84} 88 ${t + 58} 78 ${t + 44} C 40 ${t + 58} 10 ${t + 40} -18 ${t + 54} C -44 ${t + 40} -64 ${t + 50} -80 ${t + 46} C -88 ${t + 62} -88 ${t + 86} ${-larg} ${t + 110} Z`} />;
  }
}

function Boca({ forma, canto, x, y }: { forma: number; canto: number; x: number; y: number }) {
  if (forma === 0) {
    return <path d={`M ${x - 30} ${y - canto * 0.35} Q ${x} ${y + canto} ${x + 30} ${y - canto * 0.35}`} fill="none" stroke={TRACO} strokeWidth={FIO} strokeLinecap="round" />;
  }
  if (forma === 4) {
    return (
      <g>
        <ellipse cx={x} cy={y + 8} rx={19} ry={24} fill="#5A1622" stroke={TRACO} strokeWidth={FIO} />
        <ellipse cx={x} cy={y + 20} rx={11} ry={8} fill="#E0636B" />
      </g>
    );
  }
  const alt = [0, 14, 31, 47][forma]!, l = [0, 25, 32, 35][forma]!;
  const c = canto * 0.45;
  const d = `M ${x - l} ${y - c} Q ${x} ${y - 8 + c * 0.3} ${x + l} ${y - c} Q ${x + l * 0.86} ${y + alt} ${x} ${y + alt + 3} Q ${x - l * 0.86} ${y + alt} ${x - l} ${y - c} Z`;
  const id = `b${forma}${Math.round(x)}${Math.round(y)}${Math.round(canto)}`;
  return (
    <g>
      <clipPath id={id}><path d={d} /></clipPath>
      <path d={d} fill="#5A1622" />
      <g clipPath={`url(#${id})`}>
        <rect x={x - l} y={y - 24} width={l * 2} height={forma === 1 ? 24 : 31} fill="#FFFDF8" />
        {forma > 1 ? <ellipse cx={x} cy={y + alt + 4} rx={l * 0.66} ry={alt * 0.42} fill="#E0636B" /> : null}
      </g>
      <path d={d} fill="none" stroke={TRACO} strokeWidth={FIO} strokeLinejoin="round" />
    </g>
  );
}

export function Pessoa2D(p: PessoaProps) {
  const { ficha, lado, frame } = p;
  const { visual: v } = ficha;
  const s = semente(ficha.id);
  const forma = CABECAS[v.cabeca] ?? CABECAS.caixa!;
  const rosto = ROSTOS[p.emocao] ?? ROSTOS.neutro!;
  const pose = POSES[p.gesto] ?? PARADO;

  // Entra em 9 quadros, sai em 10. Gesto parado não tem entrada.
  const t = Math.min(assenta(p.entrou / 9), Math.max(0, Math.min(1, p.sai / 10)));
  const mao = (a: Ponto, b: Ponto): Ponto => ({ x: entre(a.x, b.x, t), y: entre(a.y, b.y, t) });
  const pulsa = p.falando && p.gesto !== 'cruza-bracos' ? p.energia * 20 : 0;
  const esq = mao(PARADO.esq, pose.esq), dir = mao(PARADO.dir, pose.dir);
  const treme = p.gesto === 'comemora' ? Math.sin(frame * 0.75) * 14 * t : 0;
  const mEsq = { x: esq.x, y: esq.y + treme - (pose.maoEsq ? pulsa * t : 0) };
  const mDir = { x: dir.x, y: dir.y - treme - (pose.maoDir && p.gesto !== 'mao-na-cabeca' ? pulsa * t : 0) };

  const respira = Math.sin((frame + (s % 60)) * 0.055) * 2.5;
  const ombroY = -318 - pose.ombro * t + respira;
  // Pisca a cada 2,5 a 5 segundos, cada um no seu tempo. Às vezes pisca duas vezes.
  const ciclo = 76 + (s % 71), q = (frame + (s % 97)) % ciclo;
  const pisca = q < 2 || (q > 2 && q < 5) ? 1 : q === 2 ? 1 : q === 5 ? 0.5 : (s + Math.floor(frame / ciclo)) % 4 === 0 && q > 9 && q < 13 ? 1 : 0;
  const palpebra = Math.max(rosto.palpebra, pisca);

  const giro = (rosto.cabeca + (p.falando ? p.energia * 3.2 * Math.sin(frame * 0.21 + s) : 0)) * lado;
  const sobeCabeca = p.falando ? -p.energia * 9 : 0;
  const gx = 20 * 1;
  const olhoY = forma.olhos, sobr = olhoY - 62 - rosto.sobe - (p.falando ? p.energia * 7 : 0);
  const olhos: [number, number, number][] = [[-38 + gx, 33, 41], [44 + gx, 31, 40]];
  const roupaEsc = 'rgba(15, 8, 30, 0.22)';
  const id = `p-${ficha.id}`;

  // Desenhado olhando para a direita; quem olha para a esquerda é espelhado inteiro.
  return (
    <g transform={`scale(${lado} 1)`}>
      <defs>
        <clipPath id={`${id}-t`}><path d={`M -142 ${ombroY + 8} C -120 ${ombroY - 34} -62 ${ombroY - 40} -44 ${ombroY - 44} L 44 ${ombroY - 44} C 62 ${ombroY - 40} 120 ${ombroY - 34} 142 ${ombroY + 8} L 150 60 L -150 60 Z`} /></clipPath>
        <clipPath id={`${id}-c`}><path d={forma.d} /></clipPath>
      </defs>

      {p.gesto !== 'cruza-bracos' ? (
        <Braco ombro={{ x: -128, y: ombroY + 22 }} mao={mEsq} fora={-1} roupa={v.roupa} pele={v.pele} forma={t > 0.5 ? pose.maoEsq ?? 'punho' : 'punho'} giro={0} />
      ) : null}

      <g transform={`translate(0 ${ombroY - 104 + sobeCabeca}) rotate(${giro * lado})`}>
        <CabeloAtras tipo={v.cabelo} cor={v.corCabelo} topo={forma.topo} />
      </g>

      {/* Pescoço e tronco */}
      <path d={`M -38 ${ombroY - 96} L -42 ${ombroY - 20} Q 0 ${ombroY + 16} 42 ${ombroY - 20} L 38 ${ombroY - 96} Z`} fill={v.pele} stroke={TRACO} strokeWidth={FIO} />
      <path d={`M -38 ${ombroY - 70} Q 0 ${ombroY - 20} 38 ${ombroY - 70} L 38 ${ombroY - 96} L -38 ${ombroY - 96} Z`} fill="rgba(20, 8, 30, 0.25)" />
      <g clipPath={`url(#${id}-t)`}>
        <rect x={-170} y={ombroY - 60} width={340} height={480} fill={v.roupa} />
        <path d={`M -170 ${ombroY - 60} L -66 ${ombroY - 60} C -96 ${ombroY + 90} -92 ${ombroY + 260} -74 120 L -170 120 Z`} fill={roupaEsc} />
        <path d={`M -48 ${ombroY - 52} Q 0 ${ombroY + 44} 48 ${ombroY - 52}`} fill={v.pele} stroke={TRACO} strokeWidth={FIO} />
      </g>
      <path d={`M -142 ${ombroY + 8} C -120 ${ombroY - 34} -62 ${ombroY - 40} -44 ${ombroY - 44} M 44 ${ombroY - 44} C 62 ${ombroY - 40} 120 ${ombroY - 34} 142 ${ombroY + 8} M -142 ${ombroY + 8} L -150 60 M 142 ${ombroY + 8} L 150 60`} fill="none" stroke={TRACO} strokeWidth={FIO} strokeLinecap="round" />

      {/* Cabeça */}
      <g transform={`translate(0 ${ombroY - 104 + sobeCabeca}) rotate(${giro * lado})`}>
        <g fill={v.pele} stroke={TRACO} strokeWidth={FIO}>
          <ellipse cx={-forma.larg + 2} cy={-44} rx={22} ry={31} />
        </g>
        <path d={`M ${-forma.larg - 4} -56 Q ${-forma.larg + 10} -46 ${-forma.larg} -32`} fill="none" stroke={TRACO} strokeOpacity={0.6} strokeWidth={6} strokeLinecap="round" />
        <path d={forma.d} fill={v.pele} stroke={TRACO} strokeWidth={FIO} />
        <g clipPath={`url(#${id}-c)`}>
          <path d="M -150 -230 L -74 -230 C -104 -120 -98 20 -22 120 L -150 120 Z" fill="rgba(60, 10, 40, 0.16)" />
          <ellipse cx={-44 + gx} cy={4} rx={24} ry={14} fill="#F0574F" opacity={p.emocao === 'sem-graca' ? 0.5 : p.emocao === 'feliz' ? 0.3 : 0.14} />
          <ellipse cx={66 + gx} cy={4} rx={22} ry={14} fill="#F0574F" opacity={p.emocao === 'sem-graca' ? 0.5 : p.emocao === 'feliz' ? 0.3 : 0.14} />
          {v.acessorio === 'barba' ? (
            <path d="M -150 -30 C -110 -34 -100 -6 -72 2 C -40 -10 60 -12 88 2 C 110 -6 118 -30 150 -30 L 150 140 L -150 140 Z" fill={v.corCabelo} stroke={TRACO} strokeWidth={FIO} />
          ) : null}
        </g>
        {v.acessorio === 'barba' ? <path d={forma.d} fill="none" stroke={TRACO} strokeWidth={FIO} /> : null}

        {olhos.map(([x, rx, ry], i) => {
          const aberto = Math.max(0.05, 1 - palpebra);
          const topo = olhoY - ry + (1 - aberto) * ry * 1.5;
          const fundo = olhoY + ry - rosto.baixo * ry;
          const cid = `${id}-o${i}`;
          return (
            <g key={i}>
              {palpebra > 0.9 ? (
                <path d={`M ${x - rx} ${olhoY + 6} Q ${x} ${olhoY + 22} ${x + rx} ${olhoY + 6}`} fill="none" stroke={TRACO} strokeWidth={FIO} strokeLinecap="round" />
              ) : (
                <>
                  <clipPath id={cid}><ellipse cx={x} cy={olhoY} rx={rx} ry={ry} /></clipPath>
                  <ellipse cx={x} cy={olhoY} rx={rx} ry={ry} fill="#FFFDF8" />
                  <g clipPath={`url(#${cid})`}>
                    <circle cx={x + 11} cy={olhoY + 3} r={17 * rosto.pupila} fill={TRACO} />
                    <circle cx={x + 17} cy={olhoY - 5} r={5.5} fill="#FFFFFF" />
                    <rect x={x - rx - 6} y={olhoY - ry - 8} width={rx * 2 + 12} height={Math.max(0, topo - (olhoY - ry) + 8)} fill={v.pele} />
                    <rect x={x - rx - 6} y={fundo} width={rx * 2 + 12} height={ry} fill={v.pele} />
                    {palpebra > 0.02 ? <line x1={x - rx - 6} x2={x + rx + 6} y1={topo} y2={topo} stroke={TRACO} strokeWidth={FIO - 1} /> : null}
                    {rosto.baixo > 0.05 ? <line x1={x - rx - 6} x2={x + rx + 6} y1={fundo} y2={fundo} stroke={TRACO} strokeWidth={FIO - 3} /> : null}
                  </g>
                  <ellipse cx={x} cy={olhoY} rx={rx} ry={ry} fill="none" stroke={TRACO} strokeWidth={FIO - 1} />
                </>
              )}
              <line
                x1={x - 31} x2={x + 31}
                y1={sobr + (i === 0 ? -rosto.gira : rosto.gira) + (p.emocao === 'desconfiado' && i === 1 ? -24 : 0)}
                y2={sobr + (i === 0 ? rosto.gira : -rosto.gira) + (p.emocao === 'desconfiado' && i === 1 ? -28 : 0)}
                stroke={v.cabelo === 'careca' ? '#6E6862' : v.corCabelo} strokeWidth={15} strokeLinecap="round"
              />
            </g>
          );
        })}

        <path d={`M ${8 + gx} ${olhoY + 22} C ${34 + gx} ${olhoY + 30} ${40 + gx} ${olhoY + 52} ${20 + gx} ${olhoY + 57} C ${12 + gx} ${olhoY + 59} ${4 + gx} ${olhoY + 57} ${-2 + gx} ${olhoY + 52}`} fill={v.pele} stroke={TRACO} strokeWidth={FIO - 1} strokeLinecap="round" />
        <Boca forma={p.falando ? p.boca : 0} canto={rosto.canto} x={6 + gx} y={forma.boca} />
        {v.acessorio === 'bigode' ? (
          <path d={`M ${6 + gx} ${forma.boca - 24} C ${-14 + gx} ${forma.boca - 36} ${-48 + gx} ${forma.boca - 30} ${-58 + gx} ${forma.boca - 2} C ${-36 + gx} ${forma.boca - 12} ${-16 + gx} ${forma.boca - 6} ${6 + gx} ${forma.boca - 10} C ${28 + gx} ${forma.boca - 6} ${48 + gx} ${forma.boca - 12} ${70 + gx} ${forma.boca - 2} C ${60 + gx} ${forma.boca - 30} ${26 + gx} ${forma.boca - 36} ${6 + gx} ${forma.boca - 24} Z`} fill={v.corCabelo} stroke={TRACO} strokeWidth={FIO - 3} strokeLinejoin="round" />
        ) : null}

        <CabeloFrente tipo={v.cabelo} cor={v.corCabelo} topo={forma.topo} larg={forma.larg} />
        {v.acessorio === 'oculos' ? (
          <g fill="rgba(255,255,255,0.1)" stroke="#FFC857" strokeWidth={9}>
            {olhos.map(([x, rx, ry], i) => <rect key={i} x={x - rx - 7} y={olhoY - ry - 5} width={rx * 2 + 14} height={ry * 2 + 10} rx={24} />)}
            <path d={`M ${olhos[0]![0] - 40} ${olhoY - 10} L ${-forma.larg + 4} ${olhoY - 2}`} fill="none" strokeLinecap="round" />
          </g>
        ) : null}
        {v.acessorio === 'brinco' ? <circle cx={-forma.larg} cy={-2} r={11} fill="#FFC857" stroke={TRACO} strokeWidth={6} /> : null}
        {v.acessorio === 'bone' ? (
          <g fill={v.roupa} stroke={TRACO} strokeWidth={FIO} strokeLinejoin="round">
            <path d={`M ${-forma.larg - 4} ${forma.topo + 78} C ${-forma.larg} ${forma.topo - 30} ${forma.larg} ${forma.topo - 30} ${forma.larg + 4} ${forma.topo + 78} Z`} />
            <path d={`M 10 ${forma.topo + 78} C 70 ${forma.topo + 52} 160 ${forma.topo + 62} 182 ${forma.topo + 86} C 130 ${forma.topo + 96} 60 ${forma.topo + 96} 10 ${forma.topo + 78} Z`} />
          </g>
        ) : null}
      </g>

      {p.gesto === 'cruza-bracos' ? (
        <Braco ombro={{ x: -128, y: ombroY + 22 }} mao={mEsq} fora={-1} roupa={v.roupa} pele={v.pele} forma="punho" giro={0} />
      ) : null}
      <Braco ombro={{ x: 128, y: ombroY + 22 }} mao={mDir} fora={1} roupa={v.roupa} pele={v.pele} forma={t > 0.5 ? pose.maoDir ?? 'punho' : 'punho'} giro={p.gesto === 'mao-na-cabeca' ? -30 : 0} />
    </g>
  );
}
