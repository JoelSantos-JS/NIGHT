import type { ReactNode } from 'react';
import { AbsoluteFill, Img, OffthreadVideo, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { buildCaptionChunks } from '../components/OutlinedCaption';
import { useStudioScale } from '../components/scale';
import type { StudioTheme, TemplateComponentProps } from '../types';

const TINTA = '#120B20';
const GROSSA = '"Arial Black", "Archivo Black", "Segoe UI Black", Impact, sans-serif';
const MONO = '"Cascadia Mono", Consolas, "DejaVu Sans Mono", monospace';
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

/** Fita de manutenção: a assinatura do estilo. */
function Fita({ theme, topo }: { theme: StudioTheme; topo?: boolean }) {
  const frame = useCurrentFrame();
  const { s } = useStudioScale();
  const passo = 84 * s;
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        [topo ? 'top' : 'bottom']: 0,
        height: 26 * s,
        backgroundImage: `repeating-linear-gradient(115deg, ${theme.primary} 0 ${passo / 2}px, ${TINTA} ${passo / 2}px ${passo}px)`,
        backgroundPositionX: (topo ? 1 : -1) * frame * 1.2 * s,
      }}
    />
  );
}

/** Cone de obra: personagem próprio, desenhado em código. */
function Cone({ expressao = 'neutral', tamanho, theme }: { expressao?: string; tamanho: number; theme: StudioTheme }) {
  const frame = useCurrentFrame();
  const susto = expressao === 'surprised';
  const feliz = expressao === 'happy';
  const serio = expressao === 'serious';
  const piscando = frame % 78 > 73;
  const pulo = feliz ? Math.abs(Math.sin(frame * 0.22)) * 12 : susto ? Math.sin(frame * 1.7) * 2.5 : 0;
  const olho = piscando ? 1.5 : susto ? 13 : 9;
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 200 200" style={{ overflow: 'visible' }}>
      <g transform={`translate(0 ${-pulo})`} stroke={TINTA} strokeWidth={6} strokeLinejoin="round">
        <path d="M86 18 H114 L150 164 H50 Z" fill={theme.primary} />
        <path d="M76 60 H124 L131 88 H69 Z" fill={theme.text} />
        <path d="M57 136 H143 L150 164 H50 Z" fill={theme.text} />
        <rect x="26" y="164" width="148" height="20" rx="6" fill={theme.primary} />
        <ellipse cx="86" cy="104" rx={8} ry={olho} fill={TINTA} stroke="none" />
        <ellipse cx="114" cy="104" rx={8} ry={olho} fill={TINTA} stroke="none" />
        {serio ? <path d="M74 90 L95 96 M126 90 L105 96" fill="none" strokeLinecap="round" /> : null}
        {susto ? (
          <ellipse cx="100" cy="126" rx="7" ry="9" fill={TINTA} stroke="none" />
        ) : (
          <path d={feliz ? 'M86 119 Q100 135 114 119' : 'M88 124 H112'} fill="none" strokeLinecap="round" />
        )}
      </g>
    </svg>
  );
}

function Janela({ titulo, cor, children }: { titulo: string; cor: string; children: ReactNode }) {
  const { s, isVertical } = useStudioScale();
  return (
    <div
      style={{
        width: (isVertical ? 940 : 1480) * s,
        border: `${7 * s}px solid ${TINTA}`,
        backgroundColor: '#0C0814',
        boxShadow: `${16 * s}px ${16 * s}px 0 ${cor}`,
      }}
    >
      <div
        style={{
          backgroundColor: cor,
          color: TINTA,
          fontFamily: GROSSA,
              fontWeight: 900,
          fontSize: 38 * s,
          padding: `${12 * s}px ${22 * s}px`,
          borderBottom: `${7 * s}px solid ${TINTA}`,
        }}
      >
        {titulo}
      </div>
      {children}
    </div>
  );
}

function Manchete({ texto, theme }: { texto: string; theme: StudioTheme }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { s, isVertical } = useStudioScale();
  const palavras = texto.split(/\s+/).filter(Boolean);
  const largura = (isVertical ? 940 : 1560) * s;
  const maior = Math.max(...palavras.map((p) => p.length), 1);
  const tamanho = Math.min(largura / (maior * 0.86), (isVertical ? 210 : 230) * s, (largura * 2.6) / Math.max(6, texto.length));
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: `${6 * s}px ${34 * s}px`, width: largura }}>
      {palavras.map((palavra, i) => {
        const entra = spring({ frame: frame - i * 3, fps, config: { damping: 13, stiffness: 210 } });
        const destaque = i === palavras.length - 1;
        return (
          <span
            key={i}
            style={{
              fontFamily: GROSSA,
              fontWeight: 900,
              fontSize: tamanho,
              lineHeight: 1.12,
              textTransform: 'uppercase',
              padding: `0 ${18 * s}px`,
              color: destaque ? TINTA : theme.text,
              backgroundColor: destaque ? theme.primary : 'transparent',
              transform: `translateY(${interpolate(entra, [0, 1], [70 * s, 0])}px) rotate(${destaque ? -2.5 * entra : 0}deg)`,
              opacity: interpolate(entra, [0, 0.4], [0, 1], clamp),
            }}
          >
            {palavra}
          </span>
        );
      })}
    </div>
  );
}

function Erro({ comando, linhas, theme, duracao }: { comando: string; linhas: string[]; theme: StudioTheme; duracao: number }) {
  const frame = useCurrentFrame();
  const { s, isVertical } = useStudioScale();
  const digita = Math.max(8, Math.min(duracao * 0.35, comando.length * 1.2));
  const letras = Math.ceil(interpolate(frame, [2, digita], [1, comando.length], clamp));
  const intervalo = Math.max(2, (duracao * 0.35) / Math.max(1, linhas.length));
  const falhou = frame > digita + intervalo * (linhas.length - 1) + 4;
  const treme = falhou ? Math.sin(frame * 2.4) * 5 * s * Math.max(0, 1 - (frame - digita - intervalo * linhas.length) / 14) : 0;
  return (
    <div style={{ transform: `translateX(${treme}px)` }}>
      <Janela titulo={falhou ? 'PAROU TUDO' : 'TUDO SOB CONTROLE'} cor={falhou ? theme.primary : theme.accent}>
        <div
          style={{
            fontFamily: MONO,
            fontSize: (isVertical ? 38 : 50) * s,
            lineHeight: 1.5,
            padding: 34 * s,
            minHeight: 430 * s,
            color: theme.text,
            overflowWrap: 'anywhere',
          }}
        >
          <div style={{ color: theme.accent }}>
            {'> '}
            {comando.slice(0, letras)}
            {frame % 20 < 11 ? '▌' : ''}
          </div>
          {linhas.map((linha, i) => {
            if (frame < digita + intervalo * i + 4) return null;
            const ultima = i === linhas.length - 1;
            return (
              <div
                key={i}
                style={
                  ultima
                    ? { backgroundColor: theme.primary, color: TINTA, fontWeight: 700, padding: `0 ${12 * s}px`, marginTop: 10 * s }
                    : { opacity: 0.75 }
                }
              >
                {linha}
              </div>
            );
          })}
        </div>
      </Janela>
    </div>
  );
}

function Lista({ titulo, itens, theme, duracao }: { titulo: string; itens: string[]; theme: StudioTheme; duracao: number }) {
  const frame = useCurrentFrame();
  const { s } = useStudioScale();
  const alturaItem = 126 * s;
  const visiveis = 4;
  // Rola devagar no fim: o último item é o da piada.
  const avanco = interpolate(frame, [duracao * 0.12, duracao * 0.78], [0, 1], clamp);
  const suave = 1 - (1 - avanco) ** 2;
  const rola = suave * Math.max(0, itens.length - visiveis) * alturaItem;
  const foco = Math.min(itens.length - 1, Math.floor(suave * itens.length));
  return (
    <Janela titulo={titulo} cor={theme.accent}>
      <div style={{ height: Math.min(itens.length, visiveis) * alturaItem, overflow: 'hidden' }}>
        <div style={{ transform: `translateY(${-rola}px)` }}>
          {itens.map((item, i) => (
            <div
              key={i}
              style={{
                height: alturaItem,
                display: 'flex',
                alignItems: 'center',
                gap: 28 * s,
                padding: `0 ${34 * s}px`,
                boxSizing: 'border-box',
                fontFamily: GROSSA,
              fontWeight: 900,
                fontSize: 56 * s,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                color: i === foco ? TINTA : theme.text,
                backgroundColor: i === foco ? theme.primary : i % 2 ? '#1A1128' : 'transparent',
              }}
            >
              <span style={{ fontFamily: MONO, opacity: 0.7, fontSize: 34 * s }}>{String(i + 1).padStart(2, '0')}</span>
              {item}
            </div>
          ))}
        </div>
      </div>
    </Janela>
  );
}

function Status({ titulo, servicos, theme, duracao }: { titulo: string; servicos: string[]; theme: StudioTheme; duracao: number }) {
  const frame = useCurrentFrame();
  const { s } = useStudioScale();
  const queda = duracao * 0.3;
  return (
    <Janela titulo={titulo} cor={frame > queda ? theme.primary : theme.accent}>
      <div style={{ padding: 24 * s, display: 'flex', flexDirection: 'column', gap: 18 * s }}>
        {servicos.map((servico, i) => {
          const caiu = frame > queda + (i * duracao * 0.4) / Math.max(1, servicos.length);
          return (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 20 * s }}>
              <span style={{ fontFamily: GROSSA,
              fontWeight: 900, fontSize: 58 * s, color: theme.text }}>{servico}</span>
              <span
                style={{
                  fontFamily: MONO,
                  fontWeight: 700,
                  fontSize: 42 * s,
                  color: TINTA,
                  backgroundColor: caiu ? theme.primary : theme.accent,
                  padding: `${6 * s}px ${20 * s}px`,
                  transform: `rotate(${caiu ? -4 : 0}deg)`,
                }}
              >
                {caiu ? 'FORA DO AR' : 'NO AR'}
              </span>
            </div>
          );
        })}
      </div>
    </Janela>
  );
}

function Arquivo({ scene, theme, duracao, mudo }: { scene: TemplateComponentProps['scene']; theme: StudioTheme; duracao: number; mudo: boolean }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { s, isVertical } = useStudioScale();
  const antigo = {
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    filter: `grayscale(1) contrast(1.35) brightness(${1 + Math.sin(frame * 1.9) * 0.03})`,
  } as const;
  const rotulo = scene.textoNaTela?.trim();
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <AbsoluteFill style={{ transform: `scale(${interpolate(frame, [0, duracao], [1.03, 1.12])})` }}>
        {scene.videoUrl ? (
          <OffthreadVideo
            src={scene.videoUrl}
            trimBefore={Math.round((scene.videoStartSec ?? 0) * fps)}
            muted={mudo}
            volume={mudo ? 0 : 0.25}
            style={antigo}
          />
        ) : (
          <Img src={scene.imageUrl!} style={antigo} />
        )}
      </AbsoluteFill>
      {/* Retícula de jornal e tinta do tema, para fotos de origens diferentes parecerem do mesmo vídeo. */}
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(${TINTA}88 28%, transparent 30%)`,
          backgroundSize: `${7 * s}px ${7 * s}px`,
          mixBlendMode: 'multiply',
        }}
      />
      <AbsoluteFill style={{ backgroundColor: theme.primary, mixBlendMode: 'multiply', opacity: 0.28 }} />
      {rotulo ? (
        <div
          style={{
            position: 'absolute',
            left: (isVertical ? 60 : 110) * s,
            top: (isVertical ? 200 : 110) * s,
            maxWidth: '72%',
            fontFamily: GROSSA,
              fontWeight: 900,
            fontSize: 72 * s,
            lineHeight: 1.15,
            textTransform: 'uppercase',
            color: TINTA,
            backgroundColor: theme.accent,
            padding: `${8 * s}px ${26 * s}px`,
            transform: `rotate(-2deg) scale(${interpolate(frame, [0, 5], [1.25, 1], clamp)})`,
          }}
        >
          {rotulo}
        </div>
      ) : null}
    </AbsoluteFill>
  );
}

function Legenda({ texto, duracao, theme }: { texto: string; duracao: number; theme: StudioTheme }) {
  const frame = useCurrentFrame();
  const { s, isVertical } = useStudioScale();
  const trechos = buildCaptionChunks(texto.replace(/\*/g, ''), duracao, 5);
  const ativo = trechos.find((t) => frame >= t.startFrame && frame < t.endFrame) ?? trechos.at(-1);
  if (!ativo) return null;
  return (
    <div style={{ position: 'absolute', left: 60 * s, right: (isVertical ? 120 : 60) * s, top: isVertical ? '74%' : '85%', textAlign: 'center' }}>
      <span
        style={{
          display: 'inline-block',
          fontFamily: '"Segoe UI", Inter, Arial, sans-serif',
          fontWeight: 800,
          fontSize: (isVertical ? 54 : 50) * s,
          color: TINTA,
          backgroundColor: theme.text,
          padding: `${8 * s}px ${24 * s}px`,
          boxShadow: `${7 * s}px ${7 * s}px 0 ${TINTA}`,
        }}
      >
        {ativo.text}
      </span>
    </div>
  );
}

/** Sem cenario conhecido, escolhe pelo que a cena trouxe; nunca deixa a tela vazia. */
function tipoDaCena(scene: TemplateComponentProps['scene']): string {
  const temMidia = Boolean(scene.videoUrl || scene.imageUrl);
  const temItens = (scene.assets?.length ?? 0) > 0;
  const pedido = scene.cenario ?? '';
  if (pedido === 'arquivo' && temMidia) return 'arquivo';
  if (['erro', 'lista', 'status'].includes(pedido) && temItens) return pedido;
  if (pedido !== 'manchete' && temMidia) return 'arquivo';
  return 'manchete';
}

export function TechEmObrasTemplate({ scene, durationInFrames, theme, titulo, muteBaseVideo = true }: TemplateComponentProps) {
  const { s, isVertical } = useStudioScale();
  const tipo = tipoDaCena(scene);
  const texto = scene.textoNaTela?.trim() || titulo;
  const itens = scene.assets ?? [];
  const cone = (isVertical ? 230 : 210) * s;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: theme.background,
        backgroundImage: `linear-gradient(${theme.text}0D ${2 * s}px, transparent ${2 * s}px), linear-gradient(90deg, ${theme.text}0D ${2 * s}px, transparent ${2 * s}px)`,
        backgroundSize: `${72 * s}px ${72 * s}px`,
        overflow: 'hidden',
      }}
    >
      {tipo === 'arquivo' ? (
        <Arquivo scene={scene} theme={theme} duracao={durationInFrames} mudo={muteBaseVideo} />
      ) : (
        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', paddingBottom: (isVertical ? 320 : 150) * s, boxSizing: 'border-box' }}>
          {tipo === 'erro' ? (
            <Erro comando={texto} linhas={itens} theme={theme} duracao={durationInFrames} />
          ) : tipo === 'lista' ? (
            <Lista titulo={texto} itens={itens} theme={theme} duracao={durationInFrames} />
          ) : tipo === 'status' ? (
            <Status titulo={texto} servicos={itens} theme={theme} duracao={durationInFrames} />
          ) : (
            <Manchete texto={texto} theme={theme} />
          )}
        </AbsoluteFill>
      )}
      <div style={{ position: 'absolute', left: 48 * s, bottom: (isVertical ? 520 : 40) * s }}>
        <Cone expressao={scene.expressao} tamanho={cone} theme={theme} />
      </div>
      <Legenda texto={scene.narracao} duracao={durationInFrames} theme={theme} />
      <Fita theme={theme} topo />
      <Fita theme={theme} />
    </AbsoluteFill>
  );
}
