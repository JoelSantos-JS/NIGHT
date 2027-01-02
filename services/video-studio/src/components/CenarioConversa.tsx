import type { ReactNode } from 'react';

// Cinco lugares em código, todos à noite e com a lua em algum canto: é a marca da casa.
// Fundo desenhado numa tela de 2400 x 2400, centrada no meio do quadro. O balcão fica na frente das pessoas.

const TRACO = '#17131F';
const t = { stroke: TRACO, strokeWidth: 8, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };

function Lua({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={r * 2.1} fill="#FFF3C9" opacity={0.1} />
      <circle cx={x} cy={y} r={r * 1.45} fill="#FFF3C9" opacity={0.14} />
      <circle cx={x} cy={y} r={r} fill="#FFF1C4" />
      <g fill="#E9D6A0"><circle cx={x - r * 0.35} cy={y - r * 0.2} r={r * 0.2} /><circle cx={x + r * 0.3} cy={y + r * 0.32} r={r * 0.26} /><circle cx={x + r * 0.24} cy={y - r * 0.46} r={r * 0.11} /></g>
    </g>
  );
}

function Janela({ x, y, l, a, lua }: { x: number; y: number; l: number; a: number; lua?: [number, number, number] }) {
  return (
    <g>
      <rect x={x} y={y} width={l} height={a} rx={10} fill="#1B2A55" {...t} />
      <g fill="#DCE6FF" opacity={0.8}>{[0.14, 0.33, 0.62, 0.85, 0.5].map((f, i) => <circle key={i} cx={x + l * f} cy={y + a * [0.2, 0.46, 0.14, 0.4, 0.62][i]!} r={4} />)}</g>
      {lua ? <Lua x={x + l * lua[0]} y={y + a * lua[1]} r={lua[2]} /> : null}
      <path d={`M ${x} ${y + a} L ${x} ${y + a * 0.8} L ${x + l * 0.2} ${y + a * 0.8} L ${x + l * 0.2} ${y + a * 0.7} L ${x + l * 0.42} ${y + a * 0.7} L ${x + l * 0.42} ${y + a * 0.84} L ${x + l * 0.7} ${y + a * 0.84} L ${x + l * 0.7} ${y + a * 0.74} L ${x + l} ${y + a * 0.74} L ${x + l} ${y + a} Z`} fill="#111A38" />
      <path d={`M ${x + l / 2} ${y} V ${y + a} M ${x} ${y + a * 0.5} H ${x + l}`} stroke="#F2E3C6" strokeWidth={16} />
      <rect x={x} y={y} width={l} height={a} rx={10} fill="none" stroke="#F2E3C6" strokeWidth={22} />
      <rect x={x - 14} y={y - 14} width={l + 28} height={a + 28} rx={14} fill="none" {...t} />
      <rect x={x - 40} y={y + a + 10} width={l + 80} height={34} rx={8} fill="#F2E3C6" {...t} />
    </g>
  );
}

const Planta = ({ x, y, e = 1 }: { x: number; y: number; e?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${e})`}>
    <g fill="#3E8E6B" {...t}>
      <path d="M 0 0 C -90 -60 -120 -170 -70 -230 C -30 -170 0 -90 0 0 Z" />
      <path d="M 0 0 C 90 -50 140 -130 110 -210 C 50 -170 10 -90 0 0 Z" />
      <path d="M 0 0 C -30 -110 -10 -240 30 -290 C 60 -200 40 -90 0 0 Z" fill="#57AD84" />
    </g>
    <path d="M -62 0 H 62 L 46 110 H -46 Z" fill="#D9794A" {...t} />
  </g>
);

const Quadro = ({ x, y, l, a, cor, children }: { x: number; y: number; l: number; a: number; cor: string; children?: ReactNode }) => (
  <g><rect x={x} y={y} width={l} height={a} rx={6} fill={cor} {...t} /><rect x={x + 16} y={y + 16} width={l - 32} height={a - 32} fill="#FFF7E6" opacity={0.92} />{children}</g>
);

function Sala() {
  return (
    <g>
      <rect x={-1400} y={-1400} width={2800} height={2800} fill="#5B4B8A" />
      <g stroke="#53437F" strokeWidth={26}>{Array.from({ length: 22 }, (_, i) => <path key={i} d={`M ${-1350 + i * 130} -1400 V 420`} />)}</g>
      <Janela x={60} y={-640} l={430} a={470} lua={[0.28, 0.27, 52]} />
      <path d="M -10 -720 H 560 M 6 -716 C 30 -500 -6 -300 20 -60 L 74 -60 C 90 -300 70 -520 100 -716 Z M 544 -716 C 520 -500 556 -300 530 -60 L 476 -60 C 460 -300 480 -520 450 -716 Z" fill="#E4A94F" {...t} />
      <Quadro x={-470} y={-560} l={200} a={250} cor="#D9794A"><path d="M -446 -340 L -390 -430 L -350 -380 L -322 -420 L -294 -340 Z" fill="#3E8E6B" /><circle cx={-330} cy={-490} r={20} fill="#E4A94F" /></Quadro>
      <Quadro x={-236} y={-470} l={150} a={150} cor="#2A9D8F"><path d="M -200 -360 C -190 -420 -130 -420 -122 -360 Z" fill="#E4572E" /></Quadro>
      <g><path d="M -560 400 L -560 -190" stroke={TRACO} strokeWidth={22} /><path d="M -660 -180 L -610 -350 H -510 L -460 -180 Z" fill="#FFD98A" {...t} /><ellipse cx={-560} cy={-150} rx={230} ry={120} fill="#FFD98A" opacity={0.16} /></g>
      <rect x={-1400} y={330} width={2800} height={1100} fill="#40335F" /><path d="M -1400 330 H 1400" {...t} />
      <g><path d="M -430 420 C -450 60 -430 10 -350 10 H 350 C 430 10 450 60 430 420 Z" fill="#C4503C" {...t} /><path d="M 0 20 V 400" {...t} opacity={0.5} /></g>
    </g>
  );
}

function Cozinha() {
  return (
    <g>
      <rect x={-1400} y={-1400} width={2800} height={2800} fill="#2F7F86" />
      <g fill="#F4E8CF" opacity={0.94}>
        {Array.from({ length: 24 }, (_, i) => Array.from({ length: 4 }, (_, j) => <rect key={`${i}-${j}`} x={-1400 + i * 120 + 5} y={-130 + j * 110 + 5} width={110} height={100} rx={6} opacity={(i * 7 + j * 3) % 5 === 0 ? 0.72 : 1} />))}
      </g>
      <g fill="#E8A24A" {...t}><rect x={-760} y={-760} width={250} height={430} rx={10} /><rect x={-500} y={-760} width={250} height={430} rx={10} /><rect x={470} y={-760} width={250} height={430} rx={10} /><rect x={730} y={-760} width={250} height={430} rx={10} /></g>
      <g stroke={TRACO} strokeWidth={14} strokeLinecap="round"><path d="M -540 -420 V -370 M -470 -420 V -370 M 510 -420 V -370" /></g>
      <Janela x={-170} y={-700} l={420} a={400} lua={[0.73, 0.26, 46]} />
      <g><path d="M -560 -60 H -260" stroke={TRACO} strokeWidth={14} /><g {...t}><path d="M -530 -56 V 20" /><circle cx={-530} cy={70} r={46} fill="#4A4458" /><path d="M -430 -56 V 10" /><rect x={-462} y={14} width={64} height={104} rx={26} fill="#D95B43" /><path d="M -330 -56 V 20" /><circle cx={-330} cy={62} r={38} fill="#B9BECF" /></g></g>
      <rect x={-1400} y={300} width={2800} height={1100} fill="#D9794A" {...t} />
      <rect x={-1400} y={262} width={2800} height={50} fill="#F4E8CF" {...t} />
      <g {...t}><rect x={400} y={60} width={190} height={200} rx={20} fill="#E9EDF5" /><path d="M 425 110 H 565" /><path d="M 590 110 C 650 110 650 200 590 200" fill="none" /></g>
      <Planta x={-620} y={170} e={0.7} />
    </g>
  );
}

function Rua() {
  const predio = (x: number, l: number, y: number, cor: string, n: number) => (
    <g key={x}><rect x={x} y={y} width={l} height={900} fill={cor} {...t} />
      {Array.from({ length: 8 }, (_, r) => Array.from({ length: Math.floor((l - 40) / 74) }, (_, c) => <rect key={`${r}-${c}`} x={x + 32 + c * 74} y={y + 46 + r * 96} width={40} height={56} rx={4} fill={(r * 5 + c * 3 + n) % 4 === 0 ? '#FFD98A' : '#1D2448'} />))}
    </g>
  );
  return (
    <g>
      <rect x={-1400} y={-1400} width={2800} height={2800} fill="#233063" />
      <rect x={-1400} y={-500} width={2800} height={900} fill="#3D3F7D" opacity={0.6} />
      <g fill="#DCE6FF">{Array.from({ length: 40 }, (_, i) => <circle key={i} cx={-1100 + ((i * 373) % 2200)} cy={-1100 + ((i * 197) % 760)} r={2 + (i % 3)} />)}</g>
      <Lua x={250} y={-610} r={92} />
      {predio(-1000, 300, -360, '#343A72', 1)}{predio(-700, 260, -520, '#2B3164', 2)}{predio(-110, 250, -250, '#343A72', 0)}{predio(480, 330, -430, '#2B3164', 3)}{predio(810, 300, -300, '#343A72', 2)}
      <g><rect x={-480} y={-170} width={420} height={560} fill="#B5533C" {...t} /><path d="M -520 -170 H -20 L -50 -50 H -490 Z" fill="#F4E8CF" {...t} /><path d="M -424 -170 L -404 -50 M -328 -170 L -318 -50 M -232 -170 L -232 -50 M -136 -170 L -146 -50" {...t} /><rect x={-430} y={0} width={180} height={230} rx={8} fill="#FFD98A" {...t} /><rect x={-210} y={-10} width={120} height={400} rx={8} fill="#5A2B2B" {...t} /></g>
      <rect x={-1400} y={330} width={2800} height={1100} fill="#4B4A63" /><path d="M -1400 330 H 1400" {...t} />
      <g><path d="M 400 420 V -330 C 400 -400 330 -410 290 -400" fill="none" stroke={TRACO} strokeWidth={24} strokeLinecap="round" /><path d="M 240 -400 H 340 L 320 -350 H 260 Z" fill="#FFE7A8" {...t} /><path d="M 262 -346 L 120 340 H 470 L 318 -346 Z" fill="#FFE7A8" opacity={0.12} /></g>
    </g>
  );
}

function Escritorio() {
  return (
    <g>
      <rect x={-1400} y={-1400} width={2800} height={2800} fill="#3F6C8F" />
      <rect x={-1400} y={40} width={2800} height={300} fill="#365E7E" />
      <Janela x={-420} y={-690} l={560} a={440} lua={[0.77, 0.27, 50]} />
      <g stroke="#DDE6EE" strokeWidth={12} opacity={0.75}>{Array.from({ length: 5 }, (_, i) => <path key={i} d={`M -410 ${-676 + i * 26} H 130`} />)}</g>
      <g {...t}><rect x={270} y={-560} width={330} height={560} fill="#8C5A3C" />{[-380, -200].map((y) => <path key={y} d={`M 270 ${y} H 600`} />)}
        {[[290, -520, 40, 140, '#E4572E'], [334, -500, 34, 120, '#F4E8CF'], [372, -530, 44, 150, '#2A9D8F'], [470, -490, 110, 110, '#E8A24A'], [292, -340, 36, 140, '#5B5EA6'], [332, -320, 42, 120, '#E8A24A'], [460, -330, 40, 130, '#E4572E'], [504, -310, 38, 110, '#F4E8CF'], [300, -140, 120, 130, '#F4E8CF']].map(([x, y, l, a, c], i) => <rect key={i} x={x as number} y={y as number} width={l as number} height={a as number} fill={c as string} />)}
      </g>
      <g {...t}><circle cx={-580} cy={-500} r={82} fill="#FFF7E6" /><path d="M -580 -500 V -556 M -580 -500 L -540 -480" /></g>
      <rect x={-1400} y={330} width={2800} height={1100} fill="#2B3F57" /><path d="M -1400 330 H 1400" {...t} />
      <Planta x={-590} y={230} e={1.15} />
      <g {...t}><path d="M -230 400 C -240 130 -210 90 -130 90 H 130 C 210 90 240 130 230 400 Z" fill="#2B2B40" /></g>
    </g>
  );
}

function Loja() {
  const cores = ['#E4572E', '#F4E8CF', '#2A9D8F', '#E8A24A', '#5B5EA6', '#C94B6A'];
  return (
    <g>
      <rect x={-1400} y={-1400} width={2800} height={2800} fill="#C9793E" />
      <g fill="#8C4A2F" {...t}>{[-470, -230, 10, 250].map((y) => <rect key={y} x={-1400} y={y} width={2800} height={32} />)}</g>
      {[-470, -230, 10, 250].map((y, r) => Array.from({ length: 24 }, (_, i) => {
        const x = -1150 + i * 98, h = 96 + ((i * 31 + r * 17) % 60), c = cores[(i * 5 + r * 2) % 6]!;
        if ((i + r * 3) % 11 === 0) return null;
        return (i + r) % 3 === 0
          ? <g key={`${r}-${i}`} {...t}><path d={`M ${x + 26} ${y} V ${y - h + 30} C ${x + 26} ${y - h} ${x + 62} ${y - h} ${x + 62} ${y - h + 30} V ${y} Z`} fill={c} /><rect x={x + 32} y={y - h - 14} width={24} height={22} fill="#F4E8CF" /></g>
          : <g key={`${r}-${i}`} {...t}><rect x={x + 6} y={y - h} width={76} height={h} rx={6} fill={c} /><rect x={x + 6} y={y - h * 0.62} width={76} height={h * 0.3} fill="#FFF7E6" /></g>;
      }))}
      <Janela x={-90} y={-800} l={330} a={210} lua={[0.74, 0.36, 36]} />
      <g><path d="M -330 -1400 V -700" stroke={TRACO} strokeWidth={10} /><path d="M -420 -640 C -420 -720 -240 -720 -240 -640 Z" fill="#3E8E6B" {...t} /><path d="M -410 -636 L -560 300 H -100 L -250 -636 Z" fill="#FFE7A8" opacity={0.13} /></g>
    </g>
  );
}

const FUNDOS: Record<string, () => ReactNode> = { sala: Sala, cozinha: Cozinha, rua: Rua, escritorio: Escritorio, loja: Loja };

export function FundoConversa({ nome }: { nome: string }) {
  const F = FUNDOS[nome] ?? Sala;
  return <F />;
}

/** O que fica na frente das pessoas e esconde a cintura. y = 0 é o tampo. */
export function FrenteConversa({ nome }: { nome: string }) {
  const cor: Record<string, [string, string]> = { sala: ['#A8643C', '#7E4526'], cozinha: ['#F4E8CF', '#D9794A'], rua: ['#6C6A88', '#4B4A63'], escritorio: ['#C98B52', '#8C5A3C'], loja: ['#F0C277', '#A4512F'] };
  const [tampo, corpo] = cor[nome] ?? cor.sala!;
  return (
    <g>
      <rect x={-1400} y={40} width={2800} height={1500} fill={corpo} />
      <g stroke={TRACO} strokeOpacity={0.28} strokeWidth={7}>{[-900, -600, -300, 0, 300, 600, 900].map((x) => <path key={x} d={`M ${x} 62 V 1500`} />)}</g>
      <rect x={-1400} y={-14} width={2800} height={62} fill={tampo} {...t} />
      <rect x={-1400} y={48} width={2800} height={22} fill="#000" opacity={0.2} />
      {nome === 'cozinha' ? <g {...t}><path d="M -70 -14 C -70 -92 70 -92 70 -14 Z" fill="#5B5EA6" /><circle cx={-24} cy={-82} r={30} fill="#E4572E" /><circle cx={26} cy={-86} r={30} fill="#E8A24A" /></g> : null}
      {nome === 'escritorio' ? <g {...t}><path d="M -110 -14 L -92 -120 H 92 L 110 -14 Z" fill="#B9BECF" /><circle cx={0} cy={-68} r={12} fill="#FFF7E6" /></g> : null}
      {nome === 'loja' ? <g {...t}><path d="M -80 -14 V -80 H 80 V -14 Z" fill="#3E8E6B" /><path d="M -56 -80 L -44 -134 H 44 L 56 -80 Z" fill="#2B2B40" /><path d="M -40 -48 H 40" /></g> : null}
      {nome === 'sala' ? <g {...t}><path d="M -42 -14 V -74 H 34 V -14 Z" fill="#F4E8CF" /><path d="M 34 -62 C 72 -62 72 -26 34 -26" fill="none" /></g> : null}
    </g>
  );
}
