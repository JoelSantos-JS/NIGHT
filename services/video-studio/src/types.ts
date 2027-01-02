export type VisualTemplateId =
  | 'editorial-flow'
  | 'motion-graphics'
  | 'stickman-2d'
  | 'ad-creative'
  | 'dark-science-2d'
  | 'comic-explainer-16x9'
  | 'cozy-story-16x9'
  | 'dark-philosophy-16x9'
  | 'psych-explainer-16x9'
  | 'tech-em-obras'
  | 'conversa-2d'
  | string;

export type SceneTransition = 'cut' | 'fade' | 'slide' | 'zoom';
export type FontMood = 'bold-sans' | 'editorial' | 'handwritten';

export interface StudioTheme {
  background: string;
  primary: string;
  accent: string;
  text: string;
  fontMood: FontMood;
}

export interface StudioPersonagem {
  id: string;
  nome: string;
  visual: { cabeca: string; cabelo: string; acessorio: string; pele: string; corCabelo: string; roupa: string };
}

export interface StudioFala {
  de: string;
  texto: string;
  emocao: string;
  gesto: string;
  camera: string;
  inicioSec: number;
  fimSec: number;
  /** Um algarismo por quadro a 30 fps: 0 fechada, 1 pouco aberta, 2 aberta, 3 bem aberta, 4 redonda. */
  boca: string;
}

export interface StudioScene {
  n: number;
  durationSec: number;
  narracao: string;
  textoNaTela?: string;
  acao?: string;
  transicao?: SceneTransition;
  assets?: string[];
  pose?: string;
  expressao?: string;
  cenario?: string;
  imageUrl?: string | null;
  videoUrl?: string | null;
  videoStartSec?: number;
  audioUrl?: string | null;
  sons?: { url: string; emSec: number; volume: number }[];
  cta?: boolean;
  falas?: StudioFala[];
}

export interface StudioProps extends Record<string, unknown> {
  jobId: string;
  titulo: string;
  width: number;
  height: number;
  fps: number;
  preview: boolean;
  templateId: VisualTemplateId;
  theme: StudioTheme;
  musicUrl?: string | null;
  baseVideoUrl?: string | null;
  muteBaseVideo?: boolean;
  scenes: StudioScene[];
  personagens?: StudioPersonagem[];
}

export interface TemplateComponentProps {
  scene: StudioScene;
  sceneIndex: number;
  totalScenes: number;
  durationInFrames: number;
  theme: StudioTheme;
  titulo: string;
  muteBaseVideo?: boolean;
  personagens?: StudioPersonagem[];
}

export const FONT_STACKS: Record<FontMood, string> = {
  'bold-sans': '"Segoe UI", "Inter", "Arial Black", sans-serif',
  editorial: '"Georgia", "Times New Roman", serif',
  handwritten: '"Comic Sans MS", "Segoe Print", "Trebuchet MS", sans-serif',
};
