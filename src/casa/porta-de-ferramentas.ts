// A porta de ferramentas dos bots: um servidor MCP do próprio NIGHT, aberto por rodada, com um token que só vale para
// aquele bot e morre no fim. Por ela passam as ferramentas do NIGHT (memória, documentos, tarefas, avisos, navegador)
// e as conectadas que o BOT.md do bot libera. O que muda algo fora daqui espera o sim do Joel no painel.

import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Bot } from '../bots/registry.ts';
import type { Aprovacoes } from './aprovacoes.ts';
import { rodarComando } from './comando.ts';
import type { Conectores } from './conectores.ts';
import type { Eventos } from './eventos.ts';
import type { FerramentaMcp, RespostaMcp } from './mcp-cliente.ts';
import type { Navegadores } from './navegador.ts';
import type { CasaStore } from './store.ts';

interface Sessao { bot: Bot; tarefaId: string; avisos: number; fim: AbortController; mapa: Map<string, { conector: string; ferramenta: FerramentaMcp }>; lista: FerramentaMcp[] }
type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, any> };

export interface OpcoesDaPorta {
  store: CasaStore;
  conectores: Conectores;
  aprovacoes: Aprovacoes;
  navegadores: Navegadores | null;
  eventos: Eventos;
  /** http://127.0.0.1:<porta>, depois que o servidor subiu; null = sem servidor nesta janela, sem ferramentas. */
  base: () => string | null;
  pastaDoBot: (bot: Bot) => string;
  criarTarefa: (dono: string, titulo: string) => Promise<string>;
  avisar: (a: { tipo: string; titulo: string; texto: string; onde: string }) => Promise<void>;
}

const texto = (t: string, isError = false): RespostaMcp => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });
const obj = (props: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties: props, required });
const S = (description: string) => ({ type: 'string', description });
const N = (description: string) => ({ type: 'number', description });
const so = { readOnlyHint: true };

const DO_NIGHT: FerramentaMcp[] = [
  { name: 'lembrar', description: 'Guarda na sua memória um fato que vai servir de novo: preferência do Joel, decisão, dado estável, lição. Uma frase. Nunca senha, chave ou dado de cliente.', inputSchema: obj({ texto: S('Uma frase que se sustenta sozinha.') }, ['texto']) },
  { name: 'procurar', description: 'Procura nas conversas, documentos, memórias e tarefas do Night.', inputSchema: obj({ texto: S('Palavras exatas a procurar.') }, ['texto']), annotations: so },
  { name: 'documentos', description: 'Lista os documentos do Night (título e id).', inputSchema: obj({}), annotations: so },
  { name: 'documento_ler', description: 'Lê um documento do Night pelo id ou pelo título.', inputSchema: obj({ documento: S('id ou título') }, ['documento']), annotations: so },
  { name: 'documento_escrever', description: 'Cria um documento novo, ou troca o texto de um que existe (a versão anterior fica guardada). Texto em Markdown.', inputSchema: obj({ titulo: S('Título'), texto: S('O documento inteiro, em Markdown.'), documento: S('id, só para trocar um que existe') }, ['titulo', 'texto']) },
  { name: 'tarefa_criar', description: 'Põe uma tarefa no quadro, em "a fazer". Ninguém começa sem o Joel mandar.', inputSchema: obj({ titulo: S('O que deve existir no fim'), bot: S('Quem faz; vazio = você') }, ['titulo']) },
  { name: 'avisar', description: 'Manda um aviso para o Joel (aparece no sino e no celular). Só para o que ele precisa saber agora; no máximo 2 por pedido.', inputSchema: obj({ titulo: S('Uma linha'), texto: S('Detalhe curto') }, ['titulo']) },
];
const COMANDO: FerramentaMcp = { name: 'rodar_comando', description: 'Roda um comando no computador do Joel, na sua pasta, e devolve a saída. Cada comando espera o sim dele, que vê exatamente o texto. Use só quando o que você já pode fazer sozinho não basta. Até 10 minutos, sem perguntas no meio.', inputSchema: obj({ comando: S('O comando inteiro.'), para: S('Para quê, em uma frase simples que ele entenda.') }, ['comando', 'para']) };
const DO_NAVEGADOR: FerramentaMcp[] = [
  { name: 'navegador_abrir', description: 'Abre uma página no seu navegador e devolve o texto e a lista numerada do que dá para usar.', inputSchema: obj({ endereco: S('https://...') }, ['endereco']) },
  { name: 'navegador_ver', description: 'Mostra a página aberta agora, com a lista numerada nova.', inputSchema: obj({}), annotations: so },
  { name: 'navegador_clicar', description: 'Clica num item da lista. Botão que compra, publica, envia ou apaga espera o sim do Joel.', inputSchema: obj({ item: N('Número da lista') }, ['item']) },
  { name: 'navegador_escrever', description: 'Escreve num campo ou escolhe numa lista. Com enter, envia.', inputSchema: obj({ item: N('Número da lista'), texto: S('O texto'), enter: { type: 'boolean' } }, ['item', 'texto']) },
  { name: 'navegador_senha', description: 'Preenche um campo com algo guardado no cofre para você. Você passa o nome, nunca o valor.', inputSchema: obj({ item: N('Número da lista'), nome: S('Nome no cofre') }, ['item', 'nome']) },
  { name: 'navegador_rolar', description: 'Rola a página.', inputSchema: obj({ para: { type: 'string', enum: ['baixo', 'cima'] } }, ['para']) },
  { name: 'navegador_voltar', description: 'Volta para a página anterior.', inputSchema: obj({}) },
  { name: 'navegador_foto', description: 'Tira uma foto da página, guarda na sua pasta e mostra para você.', inputSchema: obj({ nome: S('nome do arquivo, sem extensão'), inteira: { type: 'boolean' } }, ['nome']) },
];

export class PortaDeFerramentas {
  private readonly sessoes = new Map<string, Sessao>();
  constructor(private readonly o: OpcoesDaPorta) {}

  /** Abre a porta para uma rodada. */
  async abrir(bot: Bot, tarefaId: string): Promise<{ url: string; token: string; ferramentas: string[]; fechar(): void } | null> {
    const base = this.o.base();
    if (!base) return null;
    const s: Sessao = { bot, tarefaId, avisos: 0, fim: new AbortController(), mapa: new Map(), lista: [...DO_NIGHT.filter((f) => bot.autonomia !== 'investigar' || f.name !== 'documento_escrever'), ...(bot.autonomia !== 'investigar' ? [COMANDO] : []), ...(bot.navegador && this.o.navegadores?.disponivel() ? DO_NAVEGADOR : [])] };
    const linhas = [
      'memória (lembrar), documentos do Joel (documentos, documento_ler, documento_escrever), procurar, tarefa_criar e avisar',
      ...(bot.autonomia !== 'investigar' ? ['rodar_comando: qualquer comando no computador, um por vez, com o sim do Joel (instalar algo, converter um arquivo, rodar um programa)'] : []),
      ...(bot.navegador ? [this.o.navegadores?.disponivel() ? 'navegador próprio (navegador_abrir, navegador_clicar e outras): o Joel vê a tela e pode assumir. Precisa entrar numa conta? Peça a ele para assumir' : 'você teria um navegador, mas este computador não tem Edge nem Chrome'] : []),
    ];
    for (const id of bot.conectores) {
      try {
        const lista = await this.o.conectores.ferramentas(id);
        for (const f of lista.slice(0, 80)) {
          const nome = `${id}__${f.name}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60);
          if (s.mapa.has(nome)) continue;
          s.mapa.set(nome, { conector: id, ferramenta: f });
          s.lista.push({ ...f, name: nome, description: (f.description ?? '').slice(0, 1500) });
        }
        linhas.push(`${this.o.conectores.achar(id)?.nome ?? id}: ferramentas que começam com ${id}__`);
      } catch (err) {
        linhas.push(`${id}: não está respondendo (${(err as Error).message.slice(0, 120)}). Se o pedido depende dela, diga ao Joel`);
      }
    }
    const token = randomBytes(24).toString('base64url');
    this.sessoes.set(token, s);
    return { url: `${base}/mcp-bot`, token, ferramentas: linhas, fechar: () => { s.fim.abort(); this.sessoes.delete(token); } };
  }

  /** Um pedido MCP; null = token que não vale (401). undefined = aviso sem resposta. */
  async atender(token: string, m: Rpc): Promise<object | undefined | null> {
    const s = this.sessoes.get(token);
    if (!s) return null;
    const id = m.id ?? null;
    const ok = (result: object) => ({ jsonrpc: '2.0', id, result });
    if (m.id === undefined) return undefined;
    if (m.method === 'initialize') return ok({ protocolVersion: typeof m.params?.protocolVersion === 'string' ? m.params.protocolVersion : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'night', version: '1.0.0' } });
    if (m.method === 'ping') return ok({});
    if (m.method === 'tools/list') return ok({ tools: s.lista });
    if (m.method === 'tools/call') {
      const args = m.params?.arguments && typeof m.params.arguments === 'object' ? m.params.arguments as Record<string, unknown> : {};
      return ok(await this.chamar(s, String(m.params?.name ?? ''), args).catch((err: Error) => texto(err.message, true)));
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `método não suportado: ${m.method}` } };
  }

  private async chamar(s: Sessao, nome: string, a: Record<string, unknown>): Promise<RespostaMcp> {
    if (!s.lista.some((f) => f.name === nome)) return texto(`você não tem a ferramenta ${nome}`, true);
    const conectada = s.mapa.get(nome);
    if (conectada) return this.conectada(s, conectada.conector, conectada.ferramenta, a);
    const t = (k: string, max = 2000) => (typeof a[k] === 'string' ? (a[k] as string).trim().slice(0, max) : '');
    const bot = s.bot.nome;
    const { store, eventos } = this.o;
    if (nome.startsWith('navegador_')) return this.navegar(s, nome.slice(10), a);
    switch (nome) {
      case 'lembrar': {
        const x = t('texto', 500).replace(/\s+/g, ' ');
        if (x.length < 5) return texto('escreva a frase inteira', true);
        if (/\b(senha|password|token|api[ _-]?key|chave de api)\b\s*(é|=|:)/i.test(x) || /\b(sk|ghp|xox[bp])[-_][\w-]{10,}/.test(x)) return texto('senha e chave não vão para a memória; o Joel guarda no cofre', true);
        const r = await store.lembrar({ bot, texto: x, origem: 'bot' });
        eventos.emitir({ tipo: 'mudou', o: 'memorias', bot });
        return texto(r.nova ? 'Guardado.' : 'Isso você já sabia.');
      }
      case 'procurar': {
        const q = t('texto', 200);
        if (q.length < 2) return texto('diga o que procurar', true);
        const r = await store.procurar(q, 8);
        const linhas = [
          ...r.docs.map((d) => `documento "${d.titulo}" (id ${d.id})`),
          ...r.memorias.filter((m) => !m.bot || m.bot === bot).map((m) => `memória: ${m.texto}`),
          ...r.tarefas.map((x) => `tarefa de ${x.dono} (${x.estado}): ${x.titulo}`),
          ...r.mensagens.map((m) => `conversa ${m.canalNome}, ${m.autor === 'voce' ? 'Joel' : m.autor}: ${m.texto.slice(0, 300)}`),
        ];
        return texto(linhas.length ? linhas.join('\n') : 'Nada com essas palavras.');
      }
      case 'documentos': return texto((await store.docs()).map((d) => `${d.id} · ${d.titulo} · ${d.mudouEm.slice(0, 10)}`).join('\n') || 'Nenhum documento ainda.');
      case 'documento_ler': {
        const d = await store.doc(t('documento', 200)) ?? await store.docPorTitulo(t('documento', 200));
        return d ? texto(`# ${d.titulo}\n(id ${d.id}, versão ${d.versao})\n\n${d.corpo}`) : texto('não achei esse documento', true);
      }
      case 'documento_escrever': {
        const titulo = t('titulo', 200);
        const corpo = typeof a.texto === 'string' ? a.texto.slice(0, 200_000) : '';
        if (!titulo || !corpo.trim()) return texto('falta o título ou o texto', true);
        const antes = t('documento', 100) ? await store.doc(t('documento', 100)) : null;
        if (t('documento', 100) && !antes) return texto('não achei esse documento', true);
        const d = antes ? await store.salvarDoc(antes.id, { titulo, corpo, autor: bot, versao: antes.versao }) : await store.criarDoc({ titulo, corpo, autor: bot });
        if (!d) return texto('o documento mudou agora mesmo; leia de novo', true);
        eventos.emitir({ tipo: 'mudou', o: 'docs' });
        return texto(`Salvo: "${d.titulo}" (id ${d.id}, versão ${d.versao}).`);
      }
      case 'tarefa_criar': {
        const titulo = t('titulo', 300);
        if (!titulo) return texto('falta o título', true);
        const r = await this.o.criarTarefa(t('bot', 40) || bot, titulo);
        eventos.emitir({ tipo: 'mudou', o: 'tarefas' });
        return texto(r);
      }
      case 'rodar_comando': {
        const comando = typeof a.comando === 'string' ? a.comando.trim() : '';
        const para = t('para', 200).replace(/\s+/g, ' ');
        if (!comando || !para) return texto('diga o comando e para quê', true);
        if (comando.length > 4000 || /[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/.test(comando)) return texto('comando longo demais ou com letras escondidas; ponha num arquivo e rode o arquivo', true);
        const pasta = this.o.pastaDoBot(s.bot);
        const r = await this.o.aprovacoes.pedir({ bot, ferramenta: 'comando', resumo: `Rodar um comando no computador: ${para}`, detalhe: `${comando}\n\nNa pasta ${pasta}` }, s.fim.signal);
        if (r !== 'sim') return texto(r === 'nao' ? 'o Joel disse não. Não tente por outro caminho' : 'o Joel não respondeu a tempo. Pare e diga o que falta (Status: perguntar)', true);
        const x = await rodarComando(comando, pasta, s.fim.signal);
        eventos.emitir({ tipo: 'mudou', o: 'arquivos', bot });
        return texto(`${x.parado === 'tempo' ? 'Passou de 10 minutos e foi parado.' : x.parado ? 'Parado.' : `Terminou com código ${x.codigo}.`}\n${x.saida || '(sem saída)'}`, x.codigo !== 0);
      }
      case 'avisar': {
        if (++s.avisos > 2) return texto('você já mandou 2 avisos neste pedido', true);
        if (!t('titulo')) return texto('falta o título', true);
        await this.o.avisar({ tipo: 'bot', titulo: `${bot}: ${t('titulo', 200)}`, texto: t('texto', 1000), onde: `bot:${bot}` });
        return texto('Avisado.');
      }
    }
    return texto('ferramenta desconhecida', true);
  }

  private async navegar(s: Sessao, acao: string, a: Record<string, unknown>): Promise<RespostaMcp> {
    const nav = this.o.navegadores!;
    const bot = s.bot.nome;
    const n = Number(a.item);
    if (['clicar', 'escrever', 'senha'].includes(acao) && !(Number.isInteger(n) && n > 0)) return texto('diga o número do item', true);
    const sinal = s.fim.signal;
    switch (acao) {
      case 'abrir': return texto(await nav.irPara(bot, String(a.endereco ?? ''), sinal));
      case 'ver': return texto(await nav.ver(bot, sinal));
      case 'clicar': return texto(await nav.clicar(bot, n, sinal));
      case 'escrever': return texto(await nav.escrever(bot, n, String(a.texto ?? '').slice(0, 5000), a.enter === true, sinal));
      case 'senha': return texto(await nav.senha(bot, n, String(a.nome ?? ''), sinal));
      case 'rolar': return texto(await nav.rolar(bot, a.para === 'cima' ? 'cima' : 'baixo', sinal));
      case 'voltar': return texto(await nav.voltar(bot, sinal));
      case 'foto': {
        const nome = String(a.nome ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'foto';
        const png = await nav.foto(bot, a.inteira === true, sinal);
        const pasta = path.join(this.o.pastaDoBot(s.bot), 'fotos');
        mkdirSync(pasta, { recursive: true });
        writeFileSync(path.join(pasta, `${nome}.png`), png);
        return { content: [{ type: 'text', text: `Foto em fotos/${nome}.png` }, { type: 'image', data: png.toString('base64'), mimeType: 'image/png' }] };
      }
    }
    return texto('ação desconhecida', true);
  }

  private async conectada(s: Sessao, conector: string, f: FerramentaMcp, args: Record<string, unknown>): Promise<RespostaMcp> {
    const c = this.o.conectores.achar(conector);
    if (!c) return texto('essa ferramenta foi tirada pelo Joel', true);
    const leitura = f.annotations?.readOnlyHint === true;
    if (!leitura && !c.sempre.includes(`${s.bot.nome}/${f.name}`)) {
      const r = await this.o.aprovacoes.pedir({ bot: s.bot.nome, ferramenta: `${conector}/${f.name}`, resumo: `${c.nome}: ${f.annotations?.title ?? f.name.replace(/[_-]+/g, ' ')}`, detalhe: JSON.stringify(args, null, 2).slice(0, 8000) }, s.fim.signal);
      if (r !== 'sim') return texto(r === 'nao' ? 'o Joel disse não. Não tente por outro caminho; siga sem isso ou pergunte a ele' : 'o Joel não respondeu a tempo. Pare e diga o que falta (Status: perguntar)', true);
    }
    return this.o.conectores.chamar(conector, f.name, args);
  }
}
