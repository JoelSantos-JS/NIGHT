# DarkLune em servidor (Linux). O workflow Plataformas monta e liga isto a cada mudança; servidor de verdade espera o sim do Joel.
FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates chromium fonts-noto-color-emoji && rm -rf /var/lib/apt/lists/* \
 && npm install -g pnpm@10.14.0 @anthropic-ai/claude-code @openai/codex
WORKDIR /night
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY src ./src
COPY bots ./bots
COPY skills ./skills
COPY openbot/skills ./openbot/skills
COPY assets ./assets
COPY tsconfig.json ./
RUN mkdir -p /dados && chown node:node /dados
USER node
ENV NIGHT_CONTEINER=1 NIGHT_DATA=/dados NIGHT_HOST=0.0.0.0 CLAUDE_CONFIG_DIR=/dados/claude CODEX_HOME=/dados/codex
EXPOSE 4517
CMD ["node", "--disable-warning=ExperimentalWarning", "--import", "tsx", "--import", "./src/app/melhoria-guarda.mjs", "src/app/server-main.ts"]
