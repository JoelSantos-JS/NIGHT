import { existsSync } from 'node:fs';
import { MessageChannel, parentPort, Worker, workerData, type MessagePort } from 'node:worker_threads';
import { lerFoto } from './fotos.ts';
import { avisarNoPainel, avisosDaGuarda } from '../casa/guarda.ts';
import { Garimpo, NOVO, type Andamento, type OpcoesDoGarimpo } from './garimpo.ts';
import { Navegacao, type Visitas } from './navegacao.ts';

type Acao = 'abrir' | 'ver' | 'mural' | 'procurar' | 'cartoes' | 'resumo' | 'comecar' | 'continuar' | 'parar'
  | 'mudarPerfil' | 'mudarPalavra' | 'limparTudo' | 'proporPalavras';
type Args<K extends Acao> = Parameters<Garimpo[K]>;
type Resultado<K extends Acao> = Awaited<ReturnType<Garimpo[K]>>;
type Ida = { id: number; acao: Acao; args: unknown[]; disponivel: boolean };
type Volta = { id?: number; valor?: unknown; erro?: Error; andamento: Andamento; andando: boolean; mudou?: boolean; resumo?: string };
type Visita = { [K in keyof Visitas]: { visita: K; dado: Parameters<Visitas[K]>[0]; porta: MessagePort } }[keyof Visitas];

// Uma janela por garimpo. A visita volta por uma porta própria para que parar continue atendendo.
function visitar<K extends keyof Visitas>(visita: K, dado: Parameters<Visitas[K]>[0], sinal: AbortSignal) {
  return new Promise<Awaited<ReturnType<Visitas[K]>>>((ok, falha) => {
    const { port1, port2 } = new MessageChannel();
    const cancelar = () => port1.postMessage('parar');
    port1.once('message', ({ valor, erro }) => {
      sinal.removeEventListener('abort', cancelar);
      port1.close();
      if (erro) falha(erro); else ok(valor);
    });
    if (sinal.aborted) cancelar(); else sinal.addEventListener('abort', cancelar, { once: true });
    parentPort!.postMessage({ visita, dado, porta: port2 }, [port2]);
  });
}

if (parentPort && workerData?.tipo === 'garimpo') {
  const casa = parentPort;
  avisosDaGuarda(async aviso => casa.postMessage({ aviso }));
  let disponivel = false;
  const reservar = () => {
    try { g.reservar(); return true; }
    catch (e) { console.error('[garimpo] reserva:', (e as Error).message); return false; }
  };
  const enviar = (r: Partial<Volta>) => casa.postMessage({ ...r, andamento: g.andamento, andando: g.andando });
  const g: Garimpo = new Garimpo({
    arquivo: workerData.arquivo, ritmo: { queda: workerData.queda ?? 60_000 }, disponivel: () => disponivel,
    permitido: async () => 'sem navegador', usar: async () => { throw Error('sem navegador'); },
    aoMudar: () => enviar({ mudou: true }), aoTerminar: (_, resumo) => { reservar(); enviar({ resumo }); },
  }, {
    ler: (t, s) => visitar('ler', t, s), pagina: (o, s) => visitar('pagina', o, s),
    contagem: (u, s) => visitar('contagem', u, s), pausa: (_, s) => visitar('pausa', null, s),
  });
  // Todo worker recupera a fila antes do primeiro pedido, inclusive o substituto.
  let interrompido = g.abrir();
  setInterval(reservar, 3 * 60_000).unref();
  casa.on('message', async ({ id, acao, args, disponivel: pode }: Ida) => {
    disponivel = pode;
    try {
      const valor = acao === 'abrir' ? interrompido : await Reflect.apply(g[acao], g, args);
      if (acao === 'abrir') interrompido = false;
      if (acao === 'parar') reservar();
      // As marcas do bot já estão salvas: dizer que falhou faria ele marcar tudo de novo. A cópia tenta outra vez sozinha.
      if (acao === 'proporPalavras') reservar();
      if (['mudarPerfil', 'mudarPalavra', 'limparTudo'].includes(acao) && !reservar())
        throw Error('Alteração salva. Falhou a cópia para a versão anterior.');
      enviar({ id, valor });
    }
    catch (erro) { enviar({ id, erro: erro as Error }); }
  });
}

// Uma só instância guarda a lista e calcula as notas. Nenhum worker em casas que nunca abriram o garimpo.
export class GarimpoDaCasa {
  private worker?: Worker;
  private visitas: Navegacao;
  private seq = 0;
  private pedidos = new Map<number, (r: Volta) => void>();
  andamento: Andamento = { ...NOVO };
  andando = false;
  constructor(private o: OpcoesDoGarimpo) { this.visitas = new Navegacao(o); }

  private iniciar() {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { tipo: 'garimpo', arquivo: this.o.arquivo, queda: this.o.ritmo?.queda },
      execArgv: import.meta.url.endsWith('.ts') ? ['--experimental-transform-types', '--no-warnings'] : [],
    });
    worker.on('message', async (r: Volta | Visita | { aviso: string }) => {
      if ('aviso' in r) return avisarNoPainel(r.aviso);
      if ('visita' in r) {
        const fim = new AbortController();
        r.porta.once('message', () => fim.abort());
        r.porta.once('close', () => fim.abort());
        try {
          const valor = r.visita === 'pagina' ? await this.visitas.pagina(r.dado, fim.signal)
            : r.visita === 'pausa' ? await this.visitas.pausa(null, fim.signal) : await this.visitas[r.visita](r.dado, fim.signal);
          r.porta.postMessage({ valor });
        }
        catch (erro) { r.porta.postMessage({ erro }); }
        finally { r.porta.close(); }
        return;
      }
      this.andamento = r.andamento;
      this.andando = r.andando;
      if (r.id) { this.pedidos.get(r.id)?.(r); this.pedidos.delete(r.id); }
      if (r.mudou) this.o.aoMudar?.();
      if (r.resumo !== undefined) this.o.aoTerminar?.(r.andamento, r.resumo);
    });
    const falhou = (erro: Error) => {
      if (this.worker !== worker) return;
      this.worker = undefined;
      const avisar = this.andando;
      this.andando = false;
      this.andamento = { ...this.andamento, fase: 'erro', texto: erro.message };
      for (const fim of this.pedidos.values()) fim({ erro, andando: false, andamento: this.andamento });
      this.pedidos.clear();
      if (avisar) { this.o.aoMudar?.(); this.o.aoTerminar?.(this.andamento, ''); }
    };
    worker.once('error', falhou);
    worker.once('exit', () => falhou(Error('O garimpo fechou.')));
    return worker;
  }
  private chamar<K extends Acao>(acao: K, args: Args<K>) {
    return new Promise<Resultado<K>>((ok, falha) => {
      const id = ++this.seq;
      this.worker ??= this.iniciar();
      this.worker.postMessage({ id, acao, args, disponivel: this.o.disponivel() });
      this.pedidos.set(id, r => r.erro ? falha(r.erro) : ok(r.valor as Resultado<K>));
    });
  }
  async abrir() {
    if (!existsSync(this.o.arquivo) && !existsSync(this.o.arquivo + '.sqlite')) return false;
    try { return await this.chamar('abrir', []); }
    catch (e) { this.andamento = { ...this.andamento, fase: 'erro', texto: (e as Error).message }; return false; }
  }
  async parar() { if (this.worker) await this.chamar('parar', []); }
  async fechar() {
    try { await this.parar(); }
    finally {
      const worker = this.worker;
      this.worker = undefined;
      await worker?.terminate();
    }
  }
  foto(id: string) { return lerFoto(this.o.arquivo, id); }
  ver(...a: Args<'ver'>) { return this.chamar('ver', a); }
  mural(...a: Args<'mural'>) { return this.chamar('mural', a); }
  procurar(...a: Args<'procurar'>) { return this.chamar('procurar', a); }
  cartoes(...a: Args<'cartoes'>) { return this.chamar('cartoes', a); }
  resumo(...a: Args<'resumo'>) { return this.chamar('resumo', a); }
  comecar(...a: Args<'comecar'>) { return this.chamar('comecar', a); }
  continuar(...a: Args<'continuar'>) { return this.chamar('continuar', a); }
  mudarPerfil(...a: Args<'mudarPerfil'>) { return this.chamar('mudarPerfil', a); }
  mudarPalavra(...a: Args<'mudarPalavra'>) { return this.chamar('mudarPalavra', a); }
  limparTudo(...a: Args<'limparTudo'>) { return this.chamar('limparTudo', a); }
  proporPalavras(...a: Args<'proporPalavras'>) { return this.chamar('proporPalavras', a); }
}
