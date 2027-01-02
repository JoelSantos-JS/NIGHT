// Monta o DarkLune: memória, modelo local, roteador, pesquisadores, executor de tarefas e coordenador.
// Usado pelo modo texto, pelo modo voz e pelo teste de voz.
import { recuperacao } from './saude.ts';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DeepSeekAdvisor } from '../advisor/deepseek-client.ts';
import { PgAdvisorJournal } from '../advisor/journal.ts';
import { AdvisorService } from '../advisor/service.ts';
import {
  ClaudeCodingAgent, ClaudeReviewer, CodexCodingAgent, CodexReviewer, DeepSeekCodingAgent, type Reviewer,
} from '../agents/coding.ts';
import { CodexChat } from '../agents/chat.ts';
import { DeepSeekApi, DeepSeekResearch, DeepSeekReviewer } from '../agents/deepseek.ts';
import { CodexLocalResearch, CodexResearch } from '../agents/research.ts';
import { pesquisar } from '../agents/pesquisa.ts';
import { TaskScheduler } from '../agents/scheduler.ts';
import { ArtifactStore } from '../artifacts/store.ts';
import type { CodingAgent, Memory } from '../core/interfaces.ts';
import type { AgentName, Job } from '../core/types.ts';
import { CredentialStore } from '../jobs/credentials.ts';
import { JobRunner } from '../jobs/runner.ts';
import { Consumo } from '../agents/consumo.ts';
import { Contas, type Ia } from '../agents/contas.ts';
import { Modelos } from '../agents/modelos.ts';
import { avisoDasConexoes, conexoesComCache } from '../agents/conexoes.ts';
import { classificadorDaAssinatura } from '../router/classificador.ts';
import { PgMemory } from '../memory/pg-memory.ts';
import { PgRadarStore } from '../radar/store.ts';
import { PlanejadorComPesquisa } from '../radar/nichos.ts';
import { RadarWorker } from '../radar/worker.ts';
import { NightRouter } from '../router/router.ts';
import { VideoAgent, type ImageProvider } from '../video/agent.ts';
import { FlowFolderProvider } from '../video/flow-folder.ts';
import type { Scene, VideoManifest } from '../video/manifest.ts';
import { geradorDaAssinatura } from '../video/gerador-da-assinatura.ts';
import { vozSobDemanda } from '../video/voz-sob-demanda.ts';
import { amostraDaVoz, oficinaDaCasa } from '../fabrica/oficina.ts';
import { lerCanalDoYouTube, lerNumeros } from '../fabrica/ler-youtube.ts';
import { sondar } from '../transcricao/midia.ts';
import { SpeechService } from '../speech/speech-service.ts';
import { Narrator, type Synth } from '../video/narrate.ts';
import { GitWorktreeManager } from '../workspaces/worktree-manager.ts';
import { nightDataRoot, NightCoordinator, type CoordinatorOptions } from './coordinator.ts';
import { ClaudeMcpMetaWriter } from '../ads/meta-writer.ts';
import { GraphMetaWriter } from '../ads/meta-graph-writer.ts';
import { ClaudeMcpMetaReader } from '../ads/meta-reader.ts';
import { PgOfferLinks } from '../lowticket/links.ts';
import { LowticketWorker } from '../lowticket/worker.ts';
import { MetaMcpAdSource } from '../radar/meta-mcp-source.ts';
import { CodexMcpAdSource } from '../radar/codex-mcp-source.ts';
import { BrowserAdLibrarySource } from '../radar/browser-source.ts';
import type { AdSource } from '../radar/collect.ts';
import { findCodexLiveBin } from './voz-ao-vivo.ts';
import { OpenBotEspelho } from '../openbot/espelho.ts';
import { carregarBots } from '../bots/registry.ts';
import { BotRunner, executarDeVerdade, SemConta } from '../bots/runner.ts';
import { PgTranscricaoStore } from '../transcricao/store.ts';
import { aoUsar } from '../agents/uso.ts';
import { LimitesDeGasto } from '../agents/limites.ts';
import { motivoDoTeto, PgUsoStore } from '../agents/uso-store.ts';
import { TranscricaoServico } from '../transcricao/servico.ts';
import { WhisperDoNight } from '../transcricao/stt.ts';
import { claudeDoOlheiro } from '../aprendizado/discussao.ts';
import { Rodada as RodadaDeLeitura } from '../aprendizado/leitores.ts';
import { leitoresDaCasa, olhoDaCasa } from '../transcricao/visao.ts';
import { Orquestra } from '../bots/orquestra.ts';
import { RegrasDoDono } from '../bots/regras-do-dono.ts';
import { Agenda } from '../bots/agenda.ts';
import { AgendaDosBots, PgRotinaStore } from '../bots/rotinas.ts';
import { LeituraDoTrafego } from '../ads/leitura-trafego.ts';
import { baixarHttps, lerTeto, PgRevisaoStore, PortaoDeRevisao } from '../ads/revisao.ts';
import { DrNight, tiposDoAmbiente } from '../bots/dr/dr.ts';
import { PgDrStore } from '../bots/dr/store.ts';
import { PgBotStore } from '../bots/store.ts';
import type { CasaDoBot } from '../bots/runner.ts';
import { Casa } from '../casa/casa.ts';
import { textoDaConversa } from '../casa/conversas.ts';
import { CasaStore } from '../casa/store.ts';
import { testadorDeProposta } from '../bots/avaliar.ts';
import { JuizCodex, JuizClaude } from '../bots/checagem.ts';
import { livre } from '../agents/lotacao.ts';
import { ScriptsDeRotina } from '../bots/scripts-rotina.ts';

/** Pasta de dados do DarkLune; cada parte fica fora do repositório. */
export interface NightPaths {
  data: string;
  artifacts: string;
  videoWork: string;
  flowImages: string;
}

/** Caminhos puros (testáveis sem banco): artefatos, trabalho de vídeo e imagens do Flow. */
export function nightPaths(dataRoot: string = nightDataRoot()): NightPaths {
  return {
    data: dataRoot,
    artifacts: join(dataRoot, 'artefatos'),
    videoWork: join(dataRoot, 'video-work'),
    flowImages: join(dataRoot, 'flow-import'),
  };
}

/** playwright-core instalado? A fonte do navegador só liga quando dá para abrir a Biblioteca. */
export function playwrightDisponivel(): boolean {
  try {
    createRequire(import.meta.url).resolve('playwright-core');
    return true;
  } catch {
    return false;
  }
}

export interface FonteRadar {
  /** null = sem fonte: o Radar espera em vez de inventar anúncio. */
  source: AdSource | null;
  /** Texto curto para o painel de conexões. */
  descricao: string;
}

export interface FonteRadarOptions {
  /** NIGHT_RADAR_PROVIDER: browser | claude | codex | mcp | off. Vazio = automático. */
  provider?: string | null;
  /** Ferramentas de leitura do MCP da Meta; vazio desliga o MCP. */
  metaReadTools: string[];
  /** Pasta do conector MCP da Meta. */
  workDir: string;
  /** Injetável nos testes. */
  browserDisponivel?: boolean;
  /** Binário do Codex para a fonte MCP do Codex. */
  codexBin?: string;
}

/**
 * Escolhe a fonte real do Radar.
 *
 * - `browser` (ou automático, quando playwright-core existe): lê a página da Biblioteca de Anúncios.
 * - `claude` / `mcp`: conector MCP oficial da Meta numa sessão só de leitura (fallback que já existia).
 * - `codex`: Codex com a ferramenta ads_library_search (fallback que já existia).
 * - `off`: Radar espera uma fonte, sem inventar anúncio.
 *
 * Fonte explícita que não consegue subir cai para o navegador quando ele está disponível; sem isso, devolve
 * null com o motivo, e o Radar espera em vez de fingir coleta.
 */
export function escolherFonteRadar(opts: FonteRadarOptions): FonteRadar {
  const provider = (opts.provider ?? '').trim().toLowerCase();
  const browserOk = opts.browserDisponivel ?? playwrightDisponivel();
  if (provider === 'off' || provider === 'none') {
    return { source: null, descricao: 'desligada (NIGHT_RADAR_PROVIDER=off)' };
  }

  const criarBrowser = (): FonteRadar => browserOk
    ? { source: new BrowserAdLibrarySource(), descricao: 'navegador (Biblioteca de Anúncios)' }
    : { source: null, descricao: 'navegador indisponível (falta playwright-core)' };
  const criarMcp = (): FonteRadar => {
    if (opts.metaReadTools.length === 0) return { source: null, descricao: 'MCP da Meta desligado (NIGHT_META_READ_TOOLS=off)' };
    try {
      return {
        source: new MetaMcpAdSource({ readTools: opts.metaReadTools, workDir: opts.workDir }),
        descricao: `MCP da Meta (${opts.metaReadTools.join(', ')})`,
      };
    } catch (err) {
      return { source: null, descricao: `MCP da Meta não subiu: ${(err as Error).message.slice(0, 120)}` };
    }
  };
  const criarCodex = (): FonteRadar => {
    try {
      return {
        source: new CodexMcpAdSource({
          workDir: opts.workDir,
          // O Codex do OpenBot (>= 0.156): o da extensão do VS Code (0.155) não carrega o conector (21/11).
          bin: opts.codexBin ?? process.env.NIGHT_RADAR_CODEX_BIN ?? findCodexLiveBin() ?? undefined,
        }),
        descricao: 'Codex com ads_library_search',
      };
    } catch (err) {
      return { source: null, descricao: `Codex indisponível: ${(err as Error).message.slice(0, 120)}` };
    }
  };

  // Fonte explícita que não subiu não deixa o Radar sem leitura quando o navegador está disponível.
  const comFallback = (preferida: FonteRadar): FonteRadar =>
    preferida.source !== null || !browserOk ? preferida : criarBrowser();

  if (provider === 'browser') return criarBrowser();
  if (provider === 'claude') return comFallback(criarMcp());
  if (provider === 'codex') return comFallback(criarCodex());
  if (provider === 'mcp') return comFallback(criarMcp());
  if (provider !== '') return { source: null, descricao: `NIGHT_RADAR_PROVIDER desconhecido: ${provider}` };

  // Automático: navegador primeiro (a página mostra preço e texto); MCP da Meta/Codex como fallback.
  if (browserOk) return criarBrowser();
  if (opts.metaReadTools.length > 0) return criarCodex();
  return { source: null, descricao: 'sem fonte: instale playwright-core ou configure NIGHT_META_READ_TOOLS' };
}

/** Junta as mensagens do roteirista/proposta num prompt só da API de texto do DeepSeek. */
function deepSeekTextGenerator(api: DeepSeekApi) {
  return async (mensagens: { role: 'system' | 'user'; content: string }[]): Promise<string> =>
    api.ask(mensagens.map((m) => `${m.role === 'system' ? 'Instruções' : 'Pedido'}:\n${m.content}`).join('\n\n'));
}

/**
 * Imagens do Flow na pasta do NÚMERO falado ("vídeo 3" → flow-import/3). O agente só recebe
 * o jobId, então o provider descobre o número no banco; a pasta do jobId continua aceita.
 */
class FlowImagesPorNumero implements ImageProvider {
  readonly origin = 'flow';
  private readonly numeros = new Map<string, number | null>();

  constructor(
    private readonly root: string,
    private readonly numeroDoJob: (jobId: string) => Promise<number | null>,
  ) {}

  private async provider(jobId: string): Promise<FlowFolderProvider> {
    if (!this.numeros.has(jobId)) this.numeros.set(jobId, await this.numeroDoJob(jobId));
    return new FlowFolderProvider({ root: this.root, numeroDoVideo: this.numeros.get(jobId) ?? null });
  }

  async find(jobId: string, scene: Scene): Promise<string | null> {
    return (await this.provider(jobId)).find(jobId, scene);
  }

  /** Devolve a pasta (não o arquivo): é nela que o Joel salva as imagens do Flow. */
  async writePromptSheet(jobId: string, manifest: VideoManifest): Promise<string> {
    const provider = await this.provider(jobId);
    await provider.writePromptSheet(jobId, manifest);
    return provider.pastaDoJob(jobId);
  }
}

/** Fire-and-forget com o erro no log do trabalho: a partida não pode cair por causa de um job. */
function runInBackground(memory: Memory, runner: JobRunner, job: Job): void {
  void runner.run(job.id).catch(async (error: unknown) => {
    try {
      await memory.addJobEvent(job.id, {
        eventType: 'error',
        source: 'runner',
        message: `falha ao executar em segundo plano: ${(error as Error).message}`,
      });
    } catch {
      // O log é melhor esforço; o trabalho já está registrado no banco.
    }
  });
}

/** Uma linha do quadro de conexões do painel. */
export interface Connection { nome: string; ok: boolean; detalhe: string }

export interface CreateNightOptions {
  /** Voz do Kokoro para narrar vídeos; sem ela (modo texto), a narração espera 'voz'. */
  synth?: Synth;
}

export async function createNight(opts: CreateNightOptions = {}) {
  const memory = await PgMemory.open();
  // Claude e Codex: instalados e logados? Roda junto com o resto da abertura (as CLIs levam até alguns segundos).
  const verClis = conexoesComCache();
  const clisAoAbrir = verClis();
  // Bots do DarkLune (fase 1): bots/<nome>/BOT.md, skills de openbot/skills, cada bot trabalhando em NIGHT_DATA/bots.
  const raizNight = join(import.meta.dirname, '..', '..');
  // No app instalado, bots e skills moram na pasta de dados (NIGHT_EQUIPE): o Dr. Lune muda BOT.md, e uma atualização
  // do programa não pode apagar isso. No repositório é tudo a mesma pasta.
  const equipe = process.env.NIGHT_EQUIPE ?? raizNight;
  const botStore = await PgBotStore.open();
  // Skills do DarkLune (skills/) antes das de terceiros (openbot/skills, cada uma com a licença dela).
  const habilidadesProntas = [join(equipe, 'skills'), join(equipe, 'openbot', 'skills')];
  // Por último as que o Joel instala no painel: nunca tomam o lugar das que vêm com o DarkLune.
  const pastasSkills = [...habilidadesProntas, join(nightPaths().data, 'habilidades')];
  const casaDosBots: CasaDoBot = {};
  const regrasDosBots = new RegrasDoDono(join(nightPaths().data, 'bots-regras.json'));
  const modelos = new Modelos(join(nightPaths().data, 'modelos.json'));
  // As contas do Claude e do Codex que atendem os bots: login de verdade, pelo programa de cada um.
  const contasDeIA = new Contas({ arquivo: join(nightPaths().data, 'contas.json'), raiz: join(nightPaths().data, 'contas'),
    aoDesconectar: c => {
      void casa?.avisar({ id: 'login:' + c.id, tipo: 'conta', local: true, onde: 'inicio', titulo: c.nome,
        texto: 'A conta de IA desconectou. Entre de novo em Ajustes.' }).catch(() => undefined);
    },
  });
  // Sem isto, o primeiro pedido depois de abrir não sabe quais contas estão prontas.
  void contasDeIA.listar().catch(() => null);
  const consumo = new Consumo({ contas: contasDeIA, dados: nightPaths().data, outras: () => casa?.contasComChave() ?? [] });
  // Leitura, conferência e segunda opinião usam as mesmas contas dos bots, e não só o login padrão do computador.
  const contaDo = (ia: Ia) => () => {
    const c = contasDeIA.escolher(ia, null, id => consumo.usado(id));
    if (!c) throw new SemConta('Conta indisponível.');
    return contasDeIA.ambiente(c.id);
  };
  const juiz = () => new JuizCodex(undefined, undefined, undefined, 'juiz', contaDo('codex'));
  const bots = new BotRunner({
    registro: carregarBots(join(equipe, 'bots'), pastasSkills),
    pastaBots: join(equipe, 'bots'),
    store: botStore,
    pastaSkills: pastasSkills,
    raizNight,
    pastaTrabalho: join(nightPaths().data, 'bots'),
    regrasDoDono: (bot, ids) => regrasDosBots.doBot(bot, ids), conferirLicoes: (b, p, e) => regrasDosBots.conferir(b, p, e),
    casa: casaDosBots,
    juiz,
    claudeModelo: process.env.NIGHT_BOTS_CLAUDE_MODEL ?? '',
    codexModelo: process.env.NIGHT_BOTS_CODEX_MODEL ?? '',
    modelos,
  });
  await bots.registrarTodos();
  // Fase 3: o pedido passa pela orquestra, que acorda os bots que o primeiro chamar e junta tudo no fim.
  // Lista do DougBot, item 2: antes do bot Tráfego trabalhar, o DarkLune lê a conta (só leitura) e entrega a tabela pronta.
  let leituraTrafego: LeituraDoTrafego | null = null;
  const orquestra = new Orquestra(bots, botStore, {
    regras: regrasDosBots,
    textoDaRotina: textoDaConversa,
    dados: async (bot, pedido, rotina) => {
      if (bot === 'trafego' && leituraTrafego) return leituraTrafego.dados(pedido, rotina);
      if (rotina && casa?.bot(bot)?.comanda && (await casa.o.agenda.listar()).some(r => r.bot === bot && r.nome === rotina && r.resumoManha))
        return casa.dadosDaManha();
      return null;
    },
  });
  let casa: Casa | null = null;
  // Fase 4: o Dr. Lune lê as rodadas e conserta o que é só texto, com histórico e desfazer. O resto espera no painel.
  const drStore = await PgDrStore.open();
  const drNight = new DrNight({
    bots: botStore, dr: drStore, raiz: equipe, runner: bots, autoaprovar: tiposDoAmbiente(), livre: !process.env.NIGHT_DR_AUTO,
    // Teste da fase 5 antes do painel: gasta cota (2 versões x casos), por isso só com NIGHT_DR_TESTAR=on.
    testar: process.env.NIGHT_DR_TESTAR === 'on'
      ? testadorDeProposta({ raiz: equipe, casa: () => casa?.contasDaComparacao, pastaResultados: join(nightPaths().data, 'dr', 'testes'), juiz, ocupada: () => casa?.ocupada() ?? true })
      : null,
    // Regra dura aprovada vira tarefa de código no próprio DarkLune, revisada pelo outro agente (o merge espera o Joel).
    tarefaDeCodigo: async (objetivo) => {
      const projetos = await memory.listProjects();
      const night = projetos.find((p) => p.repoPath && resolve(p.repoPath) === resolve(raizNight)) ?? projetos.find((p) => /^(night|darklune)$/i.test(p.name));
      if (!night?.repoPath) return 'Para virar tarefa de código, cadastre o projeto DarkLune com a pasta dele ("a pasta do DarkLune é ...").';
      const task = await memory.createTask({
        id: randomUUID().slice(0, 8), projectId: night.id, objective: objetivo, scope: 'bots/, src/bots/, tests/',
        status: unlock ? 'queued' : 'captured', primaryAgent: 'claude', reviewAgent: 'codex',
        worktreePath: null, branch: null, baseRef: null, resultSummary: null, approvalState: 'none',
      });
      if (unlock) await tasks.enqueue(task.id);
      return `Virou a tarefa de código ${task.id} no ${night.name}: o Claude faz numa pasta separada, o Codex revisa e o merge espera você.`;
    },
    avisar: (texto) => { console.log(`[dr-night] ${texto}`); void casa?.avisar({ tipo: 'mudou', titulo: 'Dr. Lune', texto, onde: 'inicio' }).catch(() => undefined); },
  });
  // Fase 8: toda chamada às CLIs conta os tokens; o banco guarda (uso_tokens). Medir nunca derruba a chamada.
  const usoStore = await PgUsoStore.open();
  const limites = new LimitesDeGasto(join(nightPaths().data, 'gasto.json'));
  const pararDeMedir = aoUsar((u) => { usoStore.gravar(u).catch(() => {}); });
  const transcricaoStore = await PgTranscricaoStore.open();
  const lerVideo = executarDeVerdade(10 * 60_000);
  const leitores = leitoresDaCasa(lerVideo, contasDeIA, consumo);
  const resumoVideo = {
    codex: new JuizCodex(undefined, undefined, 240_000, 'transcricao', contaDo('codex')),
    claude: new JuizClaude(undefined, undefined, 240_000, 'transcricao', contaDo('claude')),
  };
  const transcricoes = new TranscricaoServico({
    store: transcricaoStore,
    pastaFontes: nightPaths().data,
    pasta: join(nightPaths().data, 'transcricoes'),
    executar: lerVideo,
    resumidor: process.env.NIGHT_TRANSCRICAO_RESUMO === 'off' ? null : {
      id: 'codex/claude',
      perguntar: p => new RodadaDeLeitura(leitores, AbortSignal.timeout(480_000))
        .tentar('codex', (_, ia) => resumoVideo[ia].perguntar(p)),
    },
    // Ouvir o áudio sem legenda: Whisper local do serviço de voz (de graça). NIGHT_TRANSCRICAO_STT=groq usa o Groq (pago).
    ouvinte: new WhisperDoNight(executarDeVerdade(90 * 60_000)),
    olho: olhoDaCasa(leitores), leitores: leitoresDaCasa(lerVideo, contasDeIA, consumo, true),
    // Para a turma sugerir quem recebe a habilidade.
    bots: () => bots.bots().map(({ nome, titulo }) => ({ nome, titulo })),
    ver: (['on', 'off'] as const).find((v) => v === process.env.NIGHT_TRANSCRICAO_VER) ?? 'auto',
  });
  const agenda = new Agenda(drNight, drStore, join(equipe, 'bots', 'agenda.json'));
  // Rotinas por bot (lista do DougBot, item 1): nascem pausadas; o painel liga. O fim de cada uma vai para as novidades.
  const rotinaStore = await PgRotinaStore.open();
  const revisaoStore = await PgRevisaoStore.open();
  const ouvintesDasRotinas = new Set<(texto: string) => void>();
  const agendaDosBots = new AgendaDosBots(
    { bots: () => orquestra.botsCompletos(), rodando: () => orquestra.rodando(), rodarRotina: orquestra.rodarRotina.bind(orquestra) },
    rotinaStore,
    {
      contas: () => contasDeIA.listar(),
      unica: () => contasDeIA.unica('codex'),
      scripts: await ScriptsDeRotina.abrir(join(nightPaths().data, 'scripts-rotinas.json'), {
        ler: (bot, p, sinal) => casa!.porta.lerRotina(bot, p, sinal),
        curta: bots.curtaRotina.bind(bots),
        metas: { de: (b) => casa?.metas.de(b) ?? [], atualizar: (d) => casa!.metas.atualizar(d) },
        confere: (r, resposta) => !regrasDosBots.conferir(r.bot, r.pedido, { resposta, arquivos: [] }).length,
        pode: (b, desde) => !!casa && bots.bot(b.nome)?.hash === b.hash && orquestra.podeSeguir(b.nome, desde),
      }),
      aoTerminar: (r, texto, silenciosa) => {
        if (!silenciosa) for (const fn of ouvintesDasRotinas) fn(texto);
        void casa?.contarFim(r.bot, texto, { rotina: r.id }, { silenciosa, whatsapp: r.whatsapp }).catch(() => undefined);
      },
      // Lista do DougBot, item 9: o teto só para o que roda sem o Joel (as rotinas).
      get teto() { return limites.tetoDia > 0 ? () => motivoDoTeto(usoStore, limites.tetoDia) : undefined; },
    },
  );
  const rotinas = {
    listar: () => agendaDosBots.listar(),
    decidir: (id: string, acao: 'ligar' | 'pausar') => agendaDosBots.decidir(id, acao),
    pausadaTudo: () => agendaDosBots.pausadaTudo(),
    pausarTudo: (p: boolean) => agendaDosBots.pausarTudo(p),
    ouvir: (fn: (texto: string) => void) => { ouvintesDasRotinas.add(fn); },
  };
  const router = new NightRouter(classificadorDaAssinatura(), async () => (await memory.listProjects()).map((p) => p.name), () => bots.bots().map((b) => b.nome));
  // Pesquisa automática pode carregar o contexto da conversa. Só o Codex recebe esse contexto.
  const researchers = [new CodexResearch()];
  const pcResearchers = [new CodexLocalResearch()];
  // Dados fora do repositório: artefatos dos trabalhos, arquivos temporários de vídeo e imagens do Flow.
  const paths = nightPaths();
  const artifacts = new ArtifactStore(paths.artifacts);
  // Radar no mesmo banco da memória; as ofertas continuam disponíveis nas duas janelas.
  const radarStore = await PgRadarStore.open();
  // Links de cada oferta (página, checkout, imagens): o Joel informa por voz/texto.
  const offerLinks = await PgOfferLinks.open();
  // Meta (seção M): a fonte do Radar só liga com as ferramentas de leitura conhecidas (M01), e a
  // montagem de campanha só com a conta de anúncios. Sem isso, cada fluxo explica o que falta.
  // Busca da Biblioteca de Anúncios pelo MCP oficial da Meta (nome conferido em 20/11, R01: anúncios comerciais do
  // Brasil vêm). NIGHT_META_READ_TOOLS troca a lista; 'off' desliga e o Radar volta a esperar uma fonte.
  const metaReadTools = process.env.NIGHT_META_READ_TOOLS === 'off' ? []
    : (process.env.NIGHT_META_READ_TOOLS ?? 'mcp__meta-ads__ads_library_search').split(',').map((t) => t.trim()).filter(Boolean);
  const metaAdAccount = process.env.NIGHT_META_AD_ACCOUNT?.trim() || null;
  // Fonte real do Radar: navegador (Biblioteca de Anúncios) quando disponível; MCP da Meta/Codex como fallback
  // configurável. Sem nenhuma, o Radar espera em vez de inventar anúncio.
  const fonteRadar = escolherFonteRadar({
    provider: process.env.NIGHT_RADAR_PROVIDER,
    metaReadTools,
    workDir: join(paths.data, 'meta-mcp'),
  });
  // Relatório da campanha (M07): mesma pasta do writer, e o nome da ferramenta pode mudar no beta.
  const metaInsightsTool = process.env.NIGHT_META_INSIGHTS_TOOL?.trim() || undefined;
  const cpaEmpate = Number((process.env.NIGHT_CPA_EMPATE ?? '').replace(',', '.'));
  leituraTrafego = new LeituraDoTrafego({
    // A conta inteira, por anúncio, com UMA ferramenta de leitura (NIGHT_META_CONTA_TOOL troca o nome).
    leitor: metaAdAccount ? new ClaudeMcpMetaReader({ workDir: join(paths.data, 'meta-mcp'), tool: process.env.NIGHT_META_CONTA_TOOL?.trim() || metaInsightsTool }) : null,
    conta: metaAdAccount,
    arquivoVendas: join(paths.data, 'trafego', 'vendas.csv'),
    cpaEmpateBRL: Number.isFinite(cpaEmpate) && cpaEmpate > 0 ? cpaEmpate : null,
    biblioteca: fonteRadar.source,
    arquivoTermos: join(paths.data, 'trafego', 'vigia.txt'),
  });
  // D11: DeepSeek é a reserva (conversa, pesquisa e revisão), mas só liga quando a chave existe.
  const credentials = new CredentialStore();
  const hasDeepSeek = credentials.status('deepseek').available;
  // Parecer independente e geração de texto (roteiro e proposta) só existem com a chave.
  const journal = hasDeepSeek ? await PgAdvisorJournal.open() : null;
  const advisor = journal === null ? undefined : new AdvisorService(
    new DeepSeekAdvisor({ apiKey: () => credentials.get('deepseek', 'parecer') }),
    journal,
  );
  const textGenerator = hasDeepSeek ? deepSeekTextGenerator(new DeepSeekApi()) : undefined;
  // Código: modelos maiores, cada tarefa numa worktree própria, revisada pelo outro agente (D-009, D-011).
  // D12/H01: o DeepSeek entra como executor (CLI do Claude em --bare na API dele) e como revisor;
  // sem a chave ele simplesmente não é oferecido, e pedir por ele falha com o motivo.
  const agents: Partial<Record<AgentName, CodingAgent>> = { claude: new ClaudeCodingAgent(), codex: new CodexCodingAgent() };
  const reviewers: Partial<Record<AgentName, Reviewer>> = { claude: new ClaudeReviewer(), codex: new CodexReviewer() };
  if (hasDeepSeek) {
    agents.deepseek = new DeepSeekCodingAgent();
    reviewers.deepseek = new DeepSeekReviewer();
  }
  const tasks = new TaskScheduler(
    memory,
    new GitWorktreeManager(process.env.NIGHT_WORKTREES ?? join(nightPaths().data, 'worktrees')),
    agents,
    reviewers,
    'pt-BR',
    hasDeepSeek ? new DeepSeekReviewer() : undefined,
    advisor,
  );
  // Só a instância que pega a trava executa tarefas e faz a checagem de reinício. Uma segunda janela
  // conversa, pesquisa e salva ideias, mas não mexe nas tarefas da primeira.
  const unlock = await memory.acquireTaskLock();
  // O que estava rodando quando o DarkLune fechou não recomeça sozinho.
  const stuck = unlock ? await tasks.reconcile() : [];
  // Trabalhadores de Radar e vídeo: só a janela com a trava executa; a outra só registra pedidos.
  let retomados = 0;
  const jobRunners: Partial<Record<'radar' | 'video' | 'lowticket', JobRunner>> = {};
  const vozDosVideos = vozSobDemanda(() => new SpeechService({ NIGHT_SPEECH_SO_FALA: '1' }));
  const iaDoRoteiro = (ia: Ia, quem: { perguntar(p: string): Promise<string> }) => ({
    nome: ia, perguntar: (p: string) => quem.perguntar(p),
    livre: () => { const c = contasDeIA.escolher(ia, null, id => consumo.usado(id)); return !!c && !consumo.volta(c.id); },
    volta: () => contasDeIA.volta(ia, id => consumo.volta(id)),
  });
  // As rotinas do Dr. Lune só rodam na janela que tem a trava de execução.
  if (unlock && process.env.NIGHT_DR !== 'off') agenda.iniciar();
  if (unlock) {
    const narrator = new Narrator(opts.synth ?? vozDosVideos.synth, artifacts, { workDir: paths.videoWork });
    const images = new FlowImagesPorNumero(
      paths.flowImages,
      async (jobId) => (await memory.getJob(jobId))?.number ?? null,
    );
    const video = new VideoAgent({
      store: artifacts,
      narrator,
      images,
      workDir: paths.videoWork,
      advisor,
      // Com a chave do DeepSeek, ele escreve. Sem ela, escreve a assinatura do dono.
      generator: textGenerator ?? geradorDaAssinatura([
        iaDoRoteiro('codex', new JuizCodex(process.env.NIGHT_VIDEO_CODEX_MODEL ?? 'gpt-6.2-sol', undefined, 8 * 60_000, 'video', contaDo('codex'))),
        iaDoRoteiro('claude', new JuizClaude(process.env.NIGHT_VIDEO_CLAUDE_MODEL ?? 'sonnet', undefined, 8 * 60_000, 'video', contaDo('claude'))),
      ]),
      aoAndar: (id, mensagem) => casa?.trabalhador?.andou(id, mensagem),
      aoGastar: (id, medida) => casa?.fabrica.gastou(id, medida),
    });
    // Sem fonte, o Radar espera 'fonte' em vez de inventar anúncio.
    const radar = new RadarWorker({
      store: radarStore,
      artifacts,
      planejador: new PlanejadorComPesquisa(researchers),
      source: fonteRadar.source,
      generator: textGenerator ?? null,
      advisor,
    });
    // Vídeo pode demorar (geração, Flow, render e revisão): 2 s × 900 = 30 min por tentativa.
    const runnerOptions = { pollMs: 2000, maxPolls: 900 };
    jobRunners.radar = new JobRunner(memory, radar, artifacts, runnerOptions);
    jobRunners.video = new JobRunner(memory, video, artifacts, runnerOptions);
    // Produto low-ticket (seção L): só de oferta aprovada; PDFs pelo Edge/Chrome instalado no PC.
    const produto = new LowticketWorker({
      offers: radarStore,
      links: offerLinks,
      artifacts,
      generator: textGenerator ?? null,
      advisor,
      workDir: join(paths.data, 'lowticket-work'),
    });
    jobRunners.lowticket = new JobRunner(memory, produto, artifacts, runnerOptions);
    // Retoma só o que estava rodando quando outra sessão caiu. 'waiting' espera o dono mandar
    // "continua o vídeo N"; o contrato do runner garante que a retomada não duplica efeito.
    for (const job of await memory.listJobs({ status: ['running'] })) {
      if (job.kind === 'radar' || job.kind === 'video' || job.kind === 'lowticket') {
        const runner = jobRunners[job.kind];
        if (runner) { runInBackground(memory, runner, job); retomados++; }
      }
    }
  }
  // A reserva genérica também entra em erros comuns. Conversa fica só no Codex.
  const chatters = [new CodexChat()];
  const researchReserves = hasDeepSeek ? [new DeepSeekResearch()] : [];
  // Ligação com o OpenBot pela API local de automação: tarefas para os agentes dele, pendências e diário das telas.
  const openbot = new OpenBotEspelho();
  openbot.iniciar();
  const coordinatorOptions: CoordinatorOptions = {
    openbot,
    bots: orquestra,
    dr: drNight,
    transcricoes,
    uso: usoStore,
    // Resumo da conversa pelo Codex da assinatura (fase 8). NIGHT_RESUMO_CONVERSA=off desliga.
    resumidorConversa: process.env.NIGHT_RESUMO_CONVERSA === 'off' ? undefined : new JuizCodex(undefined, undefined, 120_000, 'resumo-conversa', contaDo('codex')),
    researchers,
    tasks: unlock ? tasks : undefined,
    chatters,
    researchReserves,
    pcResearchers,
    radar: radarStore,
    artifacts,
    jobRunners,
    links: offerLinks,
    // A montagem cria tudo PAUSADO; ativar fica com o Joel no Gerenciador (chave de status desligada na Meta).
    // Com o token do usuário de sistema, a montagem fala direto com a Graph API (sem modelo no meio);
    // NIGHT_META_WRITER=mcp volta ao conector MCP da Meta.
    campaign: {
      // Lista do DougBot, item 3: teto do dia e do mês em centavos (arquivo que só o Joel edita) e o portão do revisor.
      teto: () => lerTeto(join(paths.data, 'trafego', 'teto.json')),
      revisao: new PortaoDeRevisao({
        store: revisaoStore,
        baixar: (url) => baixarHttps(url),
        pastaDoRevisor: join(nightPaths().data, 'bots', 'revisor'),
        rodarRevisor: (pedido, dados) => orquestra.rodarComDados('revisor', pedido, dados),
        paradoEm: () => orquestra.paradoEm,
        executar: executarDeVerdade(10 * 60_000),
      }),
      writer: process.env.NIGHT_META_TOKEN?.trim() && process.env.NIGHT_META_WRITER !== 'mcp'
        ? new GraphMetaWriter({ token: process.env.NIGHT_META_TOKEN })
        : new ClaudeMcpMetaWriter({ workDir: join(paths.data, 'meta-mcp') }),
      adAccountId: metaAdAccount,
    },
    // Relatório é só leitura: uma sessão por pergunta, com a ferramenta de insights liberada.
    campaignReader: new ClaudeMcpMetaReader({ workDir: join(paths.data, 'meta-mcp'), tool: metaInsightsTool }),
  };
  const night = new NightCoordinator(memory, router, coordinatorOptions);
  // Uma conversa por coordenador: cada tela do OpenBot (e o painel) ganha o seu, com os mesmos executores
  // e lojas, começando vazio em vez de herdar a conversa da voz ou de outra tela.
  const makeCoordinator = () => new NightCoordinator(memory, router, { ...coordinatorOptions, restoreRecent: false });
  // A casa: conversas com cada bot e em grupo, equipe, arquivos, documentos, ferramentas, navegador e avisos.
  const coordenadorDaCasa = new NightCoordinator(memory, router, coordinatorOptions);
  const textoInteiro = (r: { text: string; detail?: string }) => (r.detail ? `${r.text}\n\n${r.detail}` : r.text);
  // Servidor cheio pode segurar um modelo por minutos; o outro costuma atender na hora.
  const revisor = async (p: string) => {
    const com = (modelo?: string) => new JuizCodex(modelo, undefined, 120_000, 'revisao', contaDo('codex')).perguntar(p);
    return com(livre('gpt-6.2-sol')).catch(() => com('gpt-6.3-astra'));
  };
  const quemEscolhe = new JuizCodex(undefined, undefined, 40_000, 'escolha', contaDo('codex'));
  casa = new Casa({
    store: await CasaStore.open(), botStore, orquestra, agenda: agendaDosBots, uso: usoStore, limites, regras: regrasDosBots,
    ...(jobRunners.video ? { oficina: oficinaDaCasa(memory, jobRunners.video, artifacts, {
      duracao: async (arquivo) => (await sondar(lerVideo, arquivo, AbortSignal.timeout(30_000))).durationSec,
      amostra: amostraDaVoz(opts.synth ?? vozDosVideos.synth, paths.videoWork),
    }), lerCanal: lerCanalDoYouTube(lerVideo, nightPaths().data), lerNumeros: lerNumeros(lerVideo, nightPaths().data) } : {}),
    data: nightPaths().data, pastaBots: join(equipe, 'bots'), habilidadesProntas, raizDoPrograma: raizNight, videos: transcricoes,
    leitores: leitoresDaCasa(lerVideo, contasDeIA, consumo, claudeDoOlheiro),
    recarregar: () => bots.recarregar(), erros: () => bots.erros(), pastaDoBot: (b) => bots.pastaDoBot(b),
    night: async (texto) => {
      const r = await coordenadorDaCasa.handle(texto, undefined, { origem: 'dono' });
      return { texto: textoInteiro(r), ...(r.followUp ? { depois: r.followUp.then(textoInteiro) } : {}) };
    },
    criarBot: (d) => drNight.criarBot(d),
    propostaDr: (bloco, rodada) => drNight.propostaDaConversa(bloco, rodada),
    // A consulta recebe só a pergunta. O runner normal inclui a ficha, as memórias e a pasta do bot.
    parte: async (b, tipo, pedido, conta, sinal, tarefaId) => {
      if (tipo !== 'pesquisa' && tipo !== 'oferta') return bots.parte(b, tipo, pedido, sinal, tarefaId);
      const { texto, ia } = tipo === 'pesquisa'
        ? await pesquisar(pedido, { contas: contasDeIA, sinal, usado: id => consumo.usado(id),
          reserva: (c, modelo) => consumo.reserva(c, modelo) }, conta)
        : { ia: 'claude' as const, texto: await new JuizClaude(undefined, undefined, 120_000, 'oferta', contaDo('claude')).perguntar(pedido, sinal) };
      sinal?.throwIfAborted();
      casaDosBots.aoParte?.(b, { motor: ia, tipo, ok: true });
      return { ok: true, texto };
    },
    juntas: async (_b, pergunta) => ({
      ok: true, texto: await new JuizClaude(undefined, undefined, 120_000, 'segunda-opiniao', contaDo('claude')).perguntar(pergunta),
    }),
    conferirAcao: (p) => new JuizCodex(undefined, undefined, 40_000, 'comprovantes', contaDo('codex')).perguntar(p),
    modelos, contasDeIA, consumo,
    resumidor: unlock && process.env.NIGHT_RESUMO_CONVERSA !== 'off'
      ? new JuizCodex('gpt-6.2-sol', undefined, 120_000, 'resumo-conversa', contaDo('codex')) : undefined,
    ...(unlock && process.env.NIGHT_REVISAO !== 'off' ? { revisor } : {}),
    leitor: (p: string) => new JuizCodex(undefined, undefined, 120_000, 'leitor', contaDo('codex')).perguntar(p),
    ...(process.env.NIGHT_ESCOLHA === 'off' ? {} : { perguntar: (p: string) => quemEscolhe.perguntar(p) }),
    teto: () => motivoDoTeto(usoStore, limites.tetoDia),
    ...(process.env.NIGHT_ENDERECO?.startsWith('https:') ? { contato: process.env.NIGHT_ENDERECO } : {}),
  });
  casa.ligar(casaDosBots);
  // Só a janela com a trava mexe na fila; a outra só lê.
  if (unlock) {
    const garimpo = await casa.abrir();
    casa.trabalhador?.iniciar();
    casa.agenda.iniciar();
    if (process.env.NIGHT_ROTINAS !== 'off') agendaDosBots.iniciar();
    casa.iniciarSozinhos(async n => {
      const texto = recuperacao(casa.conversas.interrompidas, n + casa.conversas.turmasNaFila, stuck.length, retomados, garimpo);
      if (texto) await casa.avisar({ id: 'reinicio', tipo: 'bot', titulo: 'Depois da interrupção', texto, onde: 'inicio', local: true });
    });
  }
  // Fecha os pools abertos aqui; o da memória continua sendo fechado por quem chamou.
  // O close da memória também fecha estes: night, night:voz, night:teste e o e2e já fecham
  // a memória no fim, e sem isso o processo ficaria preso num pool esquecido.
  let fechado = false;
  const close = async (): Promise<void> => {
    if (fechado) return;
    fechado = true;
    openbot.parar();
    agenda.parar();
    agendaDosBots.parar();
    bots.chat.fechar();
    await casa?.fechar();
    await vozDosVideos.fechar();
    await Promise.allSettled([
      rotinaStore.close(),
      revisaoStore.close(),
      radarStore.close(),
      offerLinks.close(),
      botStore.close(),
      drStore.close(),
      transcricaoStore.close(),
      Promise.resolve(pararDeMedir()).then(() => usoStore.close()),
      ...(journal === null ? [] : [journal.close()]),
    ]);
  };
  const fecharMemoria = memory.close.bind(memory);
  memory.close = async () => {
    await close();
    await fecharMemoria();
  };
  // Situação de cada conexão para o painel: só "ligado / falta o quê", nunca o segredo.
  const connections = async (): Promise<Connection[]> => [
    { nome: 'Banco (PostgreSQL)', ok: true, detalhe: 'conectado' },
    ...(await verClis()).map((c) => ({ nome: c.agente === 'claude' ? 'Claude Code' : 'Codex', ok: c.estado === 'pronto', detalhe: c.detalhe })),
    { nome: 'DeepSeek (parecer e reserva)', ok: hasDeepSeek, detalhe: hasDeepSeek ? 'chave encontrada' : 'sem chave: defina DEEPSEEK_API_KEY ou ~/.deepseek/api_key' },
    { nome: 'Meta: leitura da Biblioteca (Radar)', ok: fonteRadar.source !== null, detalhe: fonteRadar.descricao },
    { nome: 'Meta: conta de anúncios (campanha)', ok: metaAdAccount !== null, detalhe: metaAdAccount ?? 'falta NIGHT_META_AD_ACCOUNT' },
    { nome: 'OpenBot (automação)', ok: openbot.estado().ligado, detalhe: openbot.estado().motivo ?? `agentes: ${openbot.estado().agentes.map((a) => a.nome).join(', ')}` },
    { nome: 'OpenBot (telas)', ok: existsSync(join(process.env.LOCALAPPDATA ?? '', 'Programs', 'OpenBot', 'OpenBot.exe')), detalhe: 'telas pelo servidor MCP; pacote com pnpm night:telas' },
    { nome: 'Bots do DarkLune (bots/)', ok: bots.erros().length === 0 && bots.bots().length > 0, detalhe: bots.erros().length ? `recusados: ${bots.erros().join(' | ')}` : bots.bots().map((b) => b.nome).join(', ') },
    { nome: 'Executa trabalhos nesta janela', ok: Boolean(unlock), detalhe: unlock ? 'sim' : 'outra janela do DarkLune tem a trava' },
  ];
  const aviso = avisoDasConexoes(await clisAoAbrir);
  return { memory, aviso, tasks, stuck, runsTasks: Boolean(unlock), night, makeCoordinator, radar: radarStore, connections, openbot, bots: orquestra, dr: drNight, transcricoes, rotinas, casa, close };
}
