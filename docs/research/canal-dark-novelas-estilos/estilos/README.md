# Estilos de animação e modelos de vídeo

Servem ao canal dark e às novelas. **Lido** é o que estava na página oficial ou no repositório; **relato** é o que alguém disse. Nenhum código de terceiros foi rodado.

- [receitas.md](receitas.md): 13 receitas de visual para colar no Flow

## O que o DarkLune já tem (`30767a2`)
- **9 moldes por código:** `editorial-flow`, `motion-graphics`, `stickman-2d`, `ad-creative`, `dark-science-2d`, `comic-explainer-16x9`, `cozy-story-16x9`, `dark-philosophy-16x9`, `psych-explainer-16x9`.
- **9 estilos de imagem para anúncio:** `openbot/skills/ad-creative/references/motion-video-ads.md`.
- **Imagem:** pasta do Flow ou GPT Image. Vídeo por IA só é citado em texto, sem ligação pronta.

**Falta:** 3D, boneco em mundo 3D, suspense com personagem fixo, pintura em movimento, novela em 3D e papel em stop motion como história.

## Os 8 estilos novos
| Estilo | Serve para | Como se faz | Onde ver | Licença |
|---|---|---|---|---|
| **Noir âmbar:** boneco de capuz, luz dourada, sombra roxa | canal dark | Flow | [stickman-video-director](https://github.com/doorlessai/stickman-video-director), estilo A6 | MIT |
| **Maquete 3D:** sala em 3D, câmera anda, figura sem rosto | canal dark, tema sério | código | [explainer-video](https://github.com/doorlessai/explainer-video), `fern-3d-crime-room` | MIT |
| **Suspense de cabeça branca** | canal dark | imagem pelo Codex, movimento por código | stickman-video-director, estilo B4 | MIT |
| **3D em corte:** máquina ou prédio aberto ao meio | canal dark | código ou Blender | explainer-video, `machine-cutaway-3d`; [viral-shorts-kit](https://github.com/flowith-ai/viral-shorts-kit), `3d-story` | MIT; mídia CC BY 4.0 |
| **Pintura em movimento:** 3D com pincelada grossa | novela | imagem e depois Kling | [passo a passo](https://x.com/XinWEN2001/status/2136802299020472450) | só a técnica |
| **Bicho ou fruta 3D** | novela | modelo pago | viral-shorts-kit, `fruit-drama` | código MIT; mídia CC BY 4.0 |
| **Papel em stop motion** | novela curta, conto sem fala | Flow | stickman-video-director, estilo A10 | MIT |
| **Boneco 2D em mundo 3D** | só vídeos do dono | kit à parte | veja abaixo | **não pode entrar no produto** |

**Comece pelo noir âmbar:** dá para testar hoje no Flow, sem instalar nada. Tema sério pede maquete 3D ou xilogravura, nunca boneco engraçado.

## O que pode ir dentro do DarkLune, que vai ser vendido
| Pacote | Licença | Pode entrar? |
|---|---|---|
| doorlessai/stickman-video-director | MIT | sim, com o aviso de licença |
| doorlessai/explainer-video | MIT | sim, com o aviso de licença |
| flowith-ai/viral-shorts-kit | código MIT; vídeos e prompts CC BY 4.0 | sim, com aviso e crédito |
| paullabs/historias-em-codigo | própria, proíbe vender ou embutir | **não**, nem como cópia |
| 2-5d-skill | proíbe vender (relato do autor) | **não**, nem como cópia |

- Leia o código antes de instalar qualquer um, com o sim do dono. Fixe o commit e registre em `openbot/skills/TERCEIROS.md`.
- Dois deles usam `edge-tts` por padrão, e a licença comercial dessa voz não é clara. Troque pela voz do DarkLune.
- Alguns citam canais reais como inspiração. Personagem, nome e história são nossos.

## Modelos comparados com o Flow
Preço oficial lido em 30/12/2026, por minuto pronto, sem contar refação. **Leia de novo antes de gastar.**

| Modelo | Clipe | Por minuto | Personagem igual |
|---|---|---|---|
| [Flow, Omni Flash 1.2](https://support.google.com/flow/answer/16526234?hl=en) | 10 s; 15 s em plano pago | 60 créditos em 360p, 180 em 720p | imagem de referência |
| [Muse Video 2](https://dev.meta.ai/docs/muse-video) | 4 a 30 s, só 720p | US$ 4,80 | até 20 imagens |
| [HappyWan](https://www.alibabacloud.com/help/en/model-studio/happywan) | até 45 s | US$ 3 (480p), 6 (720p), 12 (1080p) | sim |
| [Kling 4.5 Preview](https://kling.ai/document-api/pricing/base/video.md) | 3 a 45 s | US$ 3,96 em 480p; 14,76 em 1080p | só primeiro e último quadro |
| Seedance 2.5 | até 30 s | US$ 13,87 em 720p | até 30 imagens |
| Código | sem limite | zero de geração | sempre igual |

- **Flow:** 50 créditos por dia, que não acumulam. No plano pago, subir de 360p para 1080p um clipe de até 10 segundos não gasta crédito. Então gere em 360p e suba só o aprovado.
- **Qualidade em desenho:** num teste, o Kling foi melhor em tinta e o HappyWan em aquarela. [Quem publicou vende os três](https://www.atlascloud.ai/blog/tips/kling-4-5-vs-happywan-vs-seedance-2-5-2d-animation-review).
- Não achamos lista oficial de países para HappyWan, Kling e Seedance.

## O que construir
### 1. Habilidade `estilos-de-animacao` (video)
- Um catálogo em JSON: `id`, `nome`, `projeto`, `motor`, `licenca`, `exemplo`, `prompt_base`, `ja_testado` (começa falso).
- O bot indica **um** estilo e diz por quê. Não abre menu.
- Prova antes do vídeo: uma imagem do personagem, uma cena de 10 segundos, e só depois o resto.

### 2. Habilidade `modelo-de-video` (video)
- Recebe estilo e duração. Devolve o motor e o custo, já com refação.
- Ordem: código, depois Flow, depois pago. O pago espera o sim.

### 3. Moldes novos no estúdio
`maquete-3d` (Three.js), `noir-ambar` (cenas do Flow com legenda e som) e `suspense-cabeca-branca` (camadas e câmera lenta). Cada um entra em `src/video/templates.ts` **e** em `services/video-studio/src/templates/registry.ts`. O Three.js ainda não está no `package.json` do estúdio.

## Teste do noir âmbar no Flow
Imagem do personagem:

~~~text
2D animated character, round matte black head with two warm cream eyes, mustard yellow raincoat, thin black limbs, bold ink outline, amber street light from the right, plum shadows, plain background, full body, no text
~~~

Cena de 10 segundos, com essa imagem como referência:

~~~text
The same character walks along an empty street at night, stops at one lit window, leans closer, then slowly steps back. Amber window light, deep plum shadows, flat 2D animation with bold ink outline. Slow side tracking camera. Footsteps and distant rain, no speech, no text.
~~~

## Pronto quando
1. "Faz um vídeo de suspense de 30 segundos" devolve um estilo, o custo e a prova de 10 segundos, sem pergunta desnecessária.
2. O mesmo personagem é reconhecido na primeira e na última cena.
3. Nada pago é gerado antes do sim.
4. Nenhum arquivo dos dois pacotes proibidos está no repositório.
