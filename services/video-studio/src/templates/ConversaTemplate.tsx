import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { FrenteConversa, FundoConversa } from '../components/CenarioConversa';
import { Pessoa2D } from '../components/Pessoa2D';
import { planosDaCena } from '../components/camera';
import { FONT_STACKS, type StudioFala, type StudioPersonagem, type TemplateComponentProps } from '../types';

const limpa = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#FFC857');
/** Cor do nome e da palavra falada: a da roupa, clareada até ler bem no escuro. */
function clara(cor: string): string {
  const c = limpa(cor);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];
  const luz = (0.3 * r + 0.59 * g + 0.11 * b) / 255, k = Math.max(0, Math.min(0.6, 0.72 - luz));
  return `rgb(${[r, g, b].map((x) => Math.round(x + (255 - x) * k)).join(',')})`;
}

function Legenda({ fala, frame, fps, cor, tamanho }: { fala: StudioFala; frame: number; fps: number; cor: string; tamanho: number }) {
  const palavras = fala.texto.split(/\s+/).filter(Boolean);
  const peso = palavras.map((p) => Math.max(2, p.length) + (/[.,!?…]$/.test(p) ? 2 : 0));
  const total = peso.reduce((a, b) => a + b, 0);
  const grupos: number[][] = [];
  let letras = 0;
  palavras.forEach((p, i) => {
    const g = grupos[grupos.length - 1];
    if (!g || g.length >= 4 || letras + p.length > 20 || /[.!?]$/.test(palavras[i - 1] ?? '')) { grupos.push([i]); letras = p.length; } else { g.push(i); letras += p.length + 1; }
  });
  const f = Math.max(0, Math.min(0.9999, (frame / fps - fala.inicioSec) / Math.max(0.05, fala.fimSec - fala.inicioSec)));
  let soma = 0, atual = palavras.length - 1;
  for (let i = 0; i < palavras.length; i++) { soma += peso[i]!; if (f * total < soma) { atual = i; break; } }
  const grupo = grupos.find((g) => g.includes(atual)) ?? [];
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: `0 ${tamanho * 0.28}px`, fontFamily: FONT_STACKS['bold-sans'], fontWeight: 900, fontSize: tamanho, lineHeight: 1.12, letterSpacing: '-0.01em' }}>
      {grupo.map((i) => (
        <span key={i} style={{
          color: i === atual ? cor : '#FFFFFF', transform: i === atual ? 'scale(1.06)' : undefined, display: 'inline-block',
          WebkitTextStroke: `${tamanho * 0.16}px #17131F`, paintOrder: 'stroke fill',
        }}>{palavras[i]}</span>
      ))}
    </div>
  );
}

export function ConversaTemplate({ scene, sceneIndex, durationInFrames, theme, titulo, personagens = [] }: TemplateComponentProps) {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const falas = scene.falas ?? [];
  const emPe = height > width;
  // Mundo de 1080 de largura em pé e de 1920 deitado; a prévia só encolhe.
  const W = emPe ? 1080 : 1920, H = emPe ? 1920 : 1080, k = width / W;
  const cenario = scene.cenario ?? 'sala';

  const presentes = [...new Set(falas.map((f) => f.de))].map((id) => personagens.find((p) => p.id === id)).filter((p): p is StudioPersonagem => !!p);
  // O lugar de cada um segue a ordem do elenco: ninguém troca de lado de uma cena para a outra.
  presentes.sort((a, b) => personagens.indexOf(a) - personagens.indexOf(b));
  const lugar = (i: number) => (presentes.length < 2 ? 0 : (i ? 1 : -1) * (emPe ? 256 : 330));
  const tampo = emPe ? 1400 : 900, escala = emPe ? 0.98 : 0.9;

  const segundo = frame / fps;
  const planos = planosDaCena(falas, sceneIndex, fps, durationInFrames);
  const plano = planos.find((p) => frame >= p.inicio && frame < p.fim) ?? planos[planos.length - 1]!;
  const anda = interpolate(frame, [plano.inicio, plano.inicio + Math.max(fps * 3, plano.fim - plano.inicio)], [0, 1], { extrapolateRight: 'clamp' });
  const alvo = Math.max(0, presentes.findIndex((p) => p.id === plano.de));
  const perto = plano.tipo === 'perto' || presentes.length === 1;
  const z = (perto ? (emPe ? 1.62 : 1.5) : emPe ? 1.07 : 1) * (1 + anda * (perto ? 0.05 : 0.035));
  const foco = perto
    ? { x: W / 2 + lugar(alvo) + (presentes.length < 2 ? 0 : (alvo ? -1 : 1) * 58), y: tampo - 400 * escala }
    : { x: W / 2, y: tampo - 330 * escala };
  const centro = { x: W / 2, y: perto ? (emPe ? 930 : 520) : (emPe ? foco.y : foco.y) };
  const camada = (zoom: number, parte: number) =>
    `translate(${centro.x} ${centro.y}) scale(${zoom}) translate(${-(W / 2 + (foco.x - W / 2) * parte)} ${-foco.y})`;

  const falaDe = (id: string) => {
    const minhas = falas.filter((f) => f.de === id);
    return { agora: minhas.find((f) => segundo >= f.inicioSec && segundo < f.fimSec), ultima: [...minhas].reverse().find((f) => segundo >= f.inicioSec - 0.1), primeira: minhas[0] };
  };
  const falando = falas.find((f) => segundo >= f.inicioSec && segundo < f.fimSec);
  const quem = falando && personagens.find((p) => p.id === falando.de);

  const placa = sceneIndex === 0 && frame < fps * 3;
  const placaT = interpolate(frame, [0, 7, fps * 3 - 7, fps * 3], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: theme.background, overflow: 'hidden' }}>
      <svg width={width} height={height} viewBox={`0 0 ${W} ${H}`}>
        <defs>
          <radialGradient id="luz" cx="50%" cy="42%" r="75%"><stop offset="0.45" stopColor="#0B0718" stopOpacity={0} /><stop offset="1" stopColor="#0B0718" stopOpacity={0.5} /></radialGradient>
          <linearGradient id="chao" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#0B0718" stopOpacity={0} /><stop offset="1" stopColor="#0B0718" stopOpacity={0.55} /></linearGradient>
        </defs>
        <g transform={camada(1 + (z - 1) * 0.55, 0.5)} style={perto ? { filter: 'blur(5px)' } : undefined}>
          <g transform={`translate(${W / 2} ${tampo - 330}) scale(${emPe ? 1.12 : 1.02})`}><FundoConversa nome={cenario} /></g>
        </g>
        <g transform={camada(z, 1)}>
          {presentes.map((ficha, i) => {
            const { agora, ultima } = falaDe(ficha.id);
            const outro = falando && falando.de !== ficha.id ? falando : undefined;
            // Quem escuta reage: o rosto da própria última fala volta ao neutro, e se espanta com o grito do outro.
            const reage = outro && segundo - outro.inicioSec > 0.25 && (outro.emocao === 'bravo' || outro.emocao === 'surpreso') ? 'surpreso' : outro && outro.emocao === 'sem-graca' ? 'desconfiado' : null;
            const depois = ultima ? segundo - ultima.fimSec : 9;
            const emocao = agora?.emocao ?? reage ?? (ultima && depois < 1.1 ? ultima.emocao : 'neutro');
            const gesto = ultima && depois < 0.8 ? ultima.gesto : 'parado';
            const q = agora ? Math.round((segundo - agora.inicioSec) * 30) : 0;
            const boca = agora ? Number(agora.boca[Math.min(q, agora.boca.length - 1)] ?? 0) : 0;
            let energia = 0;
            if (agora) for (let j = 0; j < 7; j++) energia += [0, 0.3, 0.7, 1, 0.75][Number(agora.boca[Math.max(0, q - j)] ?? 0)]! / 7;
            return (
              <g key={ficha.id} transform={`translate(${W / 2 + lugar(i)} ${tampo + 20}) scale(${escala})`}>
                <Pessoa2D
                  ficha={ficha} lado={i === 0 ? 1 : -1} frame={frame} falando={!!agora} boca={boca} energia={energia}
                  emocao={emocao} gesto={gesto}
                  entrou={ultima ? (segundo - ultima.inicioSec) * 30 : 99} sai={ultima ? (0.8 - depois) * 30 : 0}
                />
              </g>
            );
          })}
          <g transform={`translate(${W / 2} ${tampo})`}><FrenteConversa nome={cenario} /></g>
        </g>
        <rect width={W} height={H} fill="url(#luz)" />
        <rect y={H * 0.62} width={W} height={H * 0.38} fill="url(#chao)" />
      </svg>

      {falando && quem ? (
        <div style={{ position: 'absolute', left: width * 0.07, right: width * 0.07, top: (emPe ? 1440 : 905) * k, textAlign: 'center' }}>
          <div style={{ display: 'inline-block', marginBottom: 10 * k, padding: `${4 * k}px ${18 * k}px`, borderRadius: 99, background: clara(quem.visual.roupa), color: '#17131F', fontFamily: FONT_STACKS['bold-sans'], fontWeight: 800, fontSize: (emPe ? 30 : 24) * k }}>{quem.nome}</div>
          <Legenda fala={falando} frame={frame} fps={fps} cor={clara(quem.visual.roupa)} tamanho={(emPe ? 84 : 62) * k} />
        </div>
      ) : null}

      {placa ? (
        <div style={{ position: 'absolute', left: 0, right: 0, top: (emPe ? 250 : 60) * k, display: 'flex', justifyContent: 'center', opacity: placaT, transform: `translateY(${(1 - placaT) * -26 * k}px)` }}>
          <div style={{ maxWidth: '84%', background: '#F4F3EF', color: '#17131F', border: `${8 * k}px solid #17131F`, borderRadius: 26 * k, padding: `${18 * k}px ${34 * k}px`, fontFamily: FONT_STACKS['bold-sans'], fontWeight: 900, fontSize: (emPe ? 66 : 54) * k, lineHeight: 1.08, textAlign: 'center', textWrap: 'balance' }}>{titulo}</div>
        </div>
      ) : null}
    </AbsoluteFill>
  );
}
