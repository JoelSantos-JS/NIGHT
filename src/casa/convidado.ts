// O que uma pessoa convidada alcança: só os grupos que o dono escolheu. Lista fechada de propósito: rota nova do DarkLune
// nasce proibida para convidado, e só entra aqui quem for pensada para isso.

import { graficosEmTexto } from '../app/tela/grafico-dados.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import type { Pessoa } from '../app/porta.ts';
import { comONome } from '../core/dono.ts';
import { MAX_ANEXO, tipoDe } from './arquivos.ts';
import type { Casa } from './casa.ts';
import type { Evento } from './eventos.ts';
import { abrirEventos, json, lerAnexos, lerCorpoInteiro, mandarAnexo, Recusa } from './http.ts';
import type { Canal, MensagemCasa } from './store.ts';

const texto = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

export async function rotaDoConvidado(casa: Casa, quem: Pessoa, req: IncomingMessage, res: ServerResponse, url: URL, tokenVale: (t: string | null) => boolean): Promise<void> {
  const oque = url.pathname.slice('/api/casa/'.length);
  const { store, conversas } = casa;
  const pode = async (id: string): Promise<Canal> => {
    const c = quem.canais.includes(id) ? await store.canal(id) : null;
    if (!c || c.tipo !== 'grupo' || c.arquivado) throw new Recusa(404, 'essa conversa não existe');
    return c;
  };
  const meus = async () => (await store.canais()).filter((c) => c.tipo === 'grupo' && !c.arquivado && quem.canais.includes(c.id));
  const limpa = ({ meta, ...m }: MensagemCasa) => ({ ...m, meta: {
    ...Object.fromEntries(['pessoa', 'status', 'desbloqueia', 'pedido'].filter((k) => k in meta).map((k) => [k, meta[k]])),
    // Só o pedaço dentro da pasta do bot: o caminho inteiro mostraria as pastas do computador do dono.
    ...(Array.isArray(meta.arquivos) ? { arquivos: meta.arquivos.map((a) => String(a).replace(/\\/g, '/').split(`/bots/${m.autor}/`).at(-1)!).filter((a) => !/^(\/|[a-z]:)/i.test(a)) } : {}),
  } });
  try {
    if (req.method === 'GET') {
      const g = (k: string) => url.searchParams.get(k) ?? '';
      switch (oque) {
        case 'eventos': {
          const ativos = new Set((await meus()).map(c => c.id));
          if (!res.writableEnded) abrirEventos(casa, req, res, (e: Evento) => (e.tipo === 'ligar' || (e.tipo === 'vivo' && e.ajuda?.length) ? false : e.tipo === 'mudou' ? e.o === 'canais' : ativos.has(e.canal)));
          return;
        }
        case 'resumo': {
          const cs = await meus(); const nomes = new Set(cs.flatMap((c) => c.bots));
          return json(res, 200, {
            pessoa: quem.nome, dono: casa.comeco.nome(), avisosNovos: 0, aprovacoes: 0, vivos: [], quebrados: [],
            canais: cs.map((c) => ({ id: c.id, tipo: c.tipo, nome: c.nome, topico: c.topico, bots: c.bots, novas: 0, ultima: c.ultima ? { texto: graficosEmTexto(c.ultima.texto).slice(0, 120), autor: c.ultima.autor, em: c.ultima.criadoEm, estado: c.ultima.estado } : null })),
            bots: casa.o.orquestra.botsCompletos().filter((b) => nomes.has(b.nome)).map((b) => ({ nome: b.nome, titulo: b.titulo, cor: b.cor, icone: b.icone, voz: b.voz, motor: b.motor })),
          });
        }
        case 'mensagem': {
          const c = await pode(g('canal'));
          const m = await store.mensagem(g('id'), c.id);
          if (!m) throw new Recusa(404, 'não existe');
          return json(res, 200, limpa(m));
        }
        case 'mensagens': {
          const c = await pode(g('canal')); const antes = Number(g('antes'));
          const m = await store.mensagens(c.id, { ...(g('fio') ? { fio: g('fio') } : {}), ...(antes > 0 ? { antes } : {}), limite: 60 });
          const cursos = c.bots.flatMap(bot => {
            const x = conversas.emCurso(bot);
            return x?.canal === c.id && x.rascunho ? [{ id: x.id, bot, rascunho: x.rascunho }] : [];
          });
          return json(res, 200, { canal: c, mensagens: m.map(limpa), fios: await store.respostasPorFio(c.id), vivos: [], cursos });
        }
        case 'arquivo': {
          const bot = g('bot'); const caminho = g('caminho');
          if (!(await meus()).some((c) => c.bots.includes(bot))) throw new Recusa(404, 'esse arquivo não existe');
          const real = casa.arquivos.doBot(bot, caminho); const st = statSync(real); const tipo = tipoDe(caminho).split(';')[0]!;
          return json(res, 200, { bot, caminho, tipo, bytes: st.size, mudouEm: st.mtime.toISOString(), texto: /^text\/|json|javascript|xml$/.test(tipo) && st.size < 400_000 ? readFileSync(real, 'utf8') : null, url: casa.assinarPeca(bot) + caminho.split('/').map(encodeURIComponent).join('/'), versoes: [], notas: [] });
        }
        case 'anexo': {
          // Só anexo de mensagem dos grupos dele: o nome da pasta é aleatório, mas o caminho não vira chave.
          const a = g('arquivo');
          if (!(await store.anexoEstaEm(a, quem.canais))) throw new Recusa(404, 'esse arquivo não existe');
          return mandarAnexo(casa, req, res, a, url.searchParams.has('baixar'));
        }
        default: throw new Recusa(403, 'isso é só com quem convidou você');
      }
    }
    if (req.method !== 'POST') throw new Recusa(405, 'use GET ou POST');
    if (req.headers.origin === undefined || !tokenVale(String(req.headers['x-night'] ?? ''))) throw new Recusa(403, 'recarregue a página');
    if (oque === 'anexo') return json(res, 200, casa.arquivos.guardarAnexo(url.searchParams.get('nome') ?? 'arquivo', await lerCorpoInteiro(req, MAX_ANEXO + 1)));
    const d = JSON.parse((await lerCorpoInteiro(req, 256 * 1024)).toString('utf8') || '{}') as Record<string, unknown>;
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Recusa(400, 'pedido inválido');
    switch (oque) {
      case 'enviar': {
        const c = await pode(texto(d.canal, 200));
        const r = await conversas.enviar(c.id, { idPedido: texto(d.idPedido, 80), texto: String(d.texto ?? ''), fio: texto(d.fio, 80) || null, anexos: lerAnexos(casa, d.anexos), pessoa: quem });
        return json(res, 200, { id: r.mensagem.id, quem: r.quem });
      }
      case 'parar-mensagem': {
        // Só para a resposta ao que ele mesmo pediu.
        const m = await store.mensagem(texto(d.id, 80)); const p = m ? await store.mensagem(String(m.meta.pedido ?? '')) : null;
        if (!m || p?.meta.pessoaId !== quem.id) throw new Recusa(403, 'só dá para parar o que você pediu');
        await pode(m.canal);
        return json(res, 200, { texto: await conversas.pararMensagem(m.id) });
      }
      case 'reagir': { const m = await store.mensagem(texto(d.id, 80)); if (!m) throw new Recusa(404, 'não existe'); await pode(m.canal); return json(res, 200, await conversas.reagir(m.id, texto(d.emoji, 8))); }
      case 'li': return json(res, 200, { texto: '' });
      default: throw new Recusa(403, 'isso é só com quem convidou você');
    }
  } catch (err) {
    if (res.headersSent) { res.destroy(); return; }
    json(res, err instanceof Recusa ? err.status : 400, { texto: comONome((err as Error).message) });
  }
}
