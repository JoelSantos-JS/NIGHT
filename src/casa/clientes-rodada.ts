import path from 'node:path';
import type { Browser } from 'playwright-core';
import { agir, decidir, inspecionar, perfis, type Passo } from './clientes-pagina.ts';
import { parar, redeLocal } from './clientes-rede.ts';

export interface Trilha { perfil: string; semente: number; roteiro: Passo[] }
export interface Prova extends Trilha { foto: Buffer }
export interface Visita {
  arquivo: string; raiz?: string; origem: string; semente: number; perfil: typeof perfis[number];
  repetir?: Passo[]; pausa: () => Promise<void>;
  achou: (motivo: string, prova: Prova) => void;
  viu: (texto: string, prova: Prova) => void;
}

export async function visitar(browser: Browser, o: Visita) {
  const { nome, width, height, atraso } = o.perfil;
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'pt-BR', serviceWorkers: 'block', acceptDownloads: false,
    isMobile: width < 500, hasTouch: width < 500, offline: true });
  try {
    const erros = new Set<string>(), falha = (m: string) => erros.add(m.slice(0, 250));
    const raiz = o.raiz ?? path.dirname(o.arquivo);
    const rede = await redeLocal(ctx, o.arquivo, o.origem, atraso, falha, raiz);
    const p = await ctx.newPage();
    p.setDefaultTimeout(2000);
    p.setDefaultNavigationTimeout(6000);
    p.on('pageerror', e => falha('JavaScript — ' + e.message));
    p.on('requestfailed', r => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') falha('Pedido falhou ' + new URL(r.url()).pathname); });
    let dialogos = 0;
    p.on('dialog', d => { dialogos++; void d.dismiss().catch(() => {}); });
    const url = o.origem + '/' + path.relative(raiz, o.arquivo).split(path.sep).map(encodeURIComponent).join('/');
    const abertura: Passo = { acao: 'Abrir', texto: 'Abrir ' + path.basename(o.arquivo) + ' (' + width + ' × ' + height + ')' };
    let roteiro: Passo[] = [], s = o.semente, paradas = 0, acoes = 0;
    const sorte = () => s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const prova = (foto: Buffer) => ({ perfil: nome, semente: o.semente, roteiro: [...roteiro], foto });
    const print = () => p.screenshot({ type: 'jpeg', quality: 65, timeout: 2200, fullPage: true });
    let foto = await print();
    const feitos = new Set<string>(), pendentes = new Map<string, Passo[]>(), vistos = new Set<string>();
    const fila = o.repetir ? [...o.repetir] : [abertura];
    let voltou = false, obsoleto = false;
    while (fila.length) {
      await o.pausa();
      const passo = fila.shift()!;
      if (passo.acao === 'Abrir') roteiro = [];
      roteiro.push(passo);
      acoes++;
      const executar = async () => {
        if (passo.acao === 'Abrir') await p.goto(url, { waitUntil: 'load' });
        else if (passo.acao === 'Recarregar') await p.reload();
        else if (passo.acao === 'Voltar') await p.goBack();
        else {
          const { itens } = await p.evaluate(inspecionar);
          const indice = itens.findIndex(i => i.id === passo.id), item = itens[indice];
          if (!item && o.repetir) { obsoleto = true; return null; }
          if (!item || !decidir(item, nome, 0)) throw Error('Passo indisponível — ' + passo.texto);
          const pedidos = rede.pedidos + dialogos;
          const motivo = await agir(p, passo, item, indice);
          if (motivo && (!motivo.startsWith('Sem efeito') || rede.pedidos + dialogos === pedidos)) falha(motivo);
        }
        if (nome === 'teclado e letra grande' && !passo.id) await p.evaluate(() => document.documentElement.style.fontSize = '150%');
        await p.waitForTimeout(nome === 'com pressa' ? 25 : 70);
        return p.evaluate(inspecionar);
      };
      let timer: NodeJS.Timeout | undefined;
      const tela = await Promise.race([executar(), new Promise<never>((_, rejeitar) => {
        timer = setTimeout(() => rejeitar(Error('Tela travada')), 7000);
      })]).catch(e => {
        falha(e.name === 'TimeoutError' ? 'Tela travada ou controle inacessível — ' + passo.texto : e.message);
        return null;
      }).finally(() => clearTimeout(timer));
      if (tela && tela.excesso > 2) falha('Rolagem lateral de ' + tela.excesso + ' px');
      for (const c of tela?.cortes ?? []) falha('Texto cortado — ' + c);
      const ler = tela?.texto && !vistos.has(tela.texto) && (o.repetir ? !fila.length : vistos.size < 6);
      if (ler || erros.size) foto = await print().catch(() => foto);
      if (ler && tela) { vistos.add(tela.texto); o.viu(tela.texto, prova(foto)); }
      for (const m of erros) o.achou(m, prova(foto));
      erros.clear();
      if (!tela) break;
      if (o.repetir || fila.length) continue;
      if (nome === 'volta no meio' && !voltou && acoes >= 2) {
        voltou = true;
        fila.push({ acao: 'Voltar', texto: 'Voltar no histórico' }, { acao: 'Recarregar', texto: 'Recarregar a página' });
        continue;
      }
      const candidatos = [];
      for (const i of tela.itens) {
        if (feitos.has(i.id)) continue;
        const a = decidir(i, nome, sorte());
        if (!a) { if (parar(i.risco)) paradas++; feitos.add(i.id); continue; }
        if (!pendentes.has(i.id)) pendentes.set(i.id, [...roteiro, a]);
        const preco = /preço|r\$|valor|plano|custo/i.test(i.rotulo);
        if (nome === 'só lê o preço' && !preco) { pendentes.delete(i.id); continue; }
        const foco = nome === 'reembolso ou suporte' && /ajuda|suporte|reembolso|contato/i.test(i.rotulo)
          || nome === 'desconfiado' && /garantia|termos|depoimento|avalia/i.test(i.rotulo);
        const prioridade = a.valor !== undefined ? 0 : foco ? 1 : i.tipo === 'submit' || i.tipo === 'button' && !i.rotulo.includes('←') ? 2 : 3;
        candidatos.push({ a, i, ordem: prioridade + sorte() / 2 ** 32 });
      }
      const proximo = candidatos.sort((a, b) => a.ordem - b.ordem)[0];
      if (proximo) {
        const { a, i } = proximo;
        if (nome === 'digita errado' && a.acao === 'Preencher' && /^(texto?|email|number|tel|search)$/.test(i.tipo)) {
          const valor = i.tipo === 'number' ? '-1' : 'x@';
          fila.push({ ...a, valor, texto: 'Errar “' + i.rotulo + '” com ' + valor }, a);
        } else fila.push(a);
        feitos.add(i.id); pendentes.delete(i.id);
      } else if (pendentes.size) {
        // Um clique escondeu o irmão. Refaz o caminho que o revelou.
        const [id, caminho] = pendentes.entries().next().value!;
        pendentes.delete(id); feitos.add(id); fila.push(...caminho);
      }
    }
    return { acoes, paradas, bloqueados: rede.bloqueados, obsoleto };
  } finally { await ctx.close().catch(() => {}); }
}
