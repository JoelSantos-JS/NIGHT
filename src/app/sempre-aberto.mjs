// Supervisor dos dois modos. Só Node puro, mesmo quando a melhoria que acabou de entrar nem compila.
import childProcess from 'node:child_process';
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { cpus, freemem } from 'node:os';
import path from 'node:path';

export const REABRE = 75;
const raiz = path.resolve(import.meta.dirname, '..', '..');
const janela = 5 * 60_000;
const limite = 'O DarkLune parou após 4 tentativas de reinício. Confira o registro servidor.log na pasta de dados antes de abrir de novo.';

export function deNovo(codigo, vezes, agora) {
  return codigo !== 0 && vezes.filter(t => agora - t < janela).length < 4;
}

// Nenhuma mensagem, argumento, caminho ou saída do filho pode entrar aqui.
const eventos = new Set(['abrindo', 'pronto', 'fechar', 'atualizar', 'melhoria', 'erro', 'rejeição', 'atraso', 'filho', 'queda', 'congelou', 'limite', 'saída', 'religando']);
const atividades = ['abertura', 'ligação', 'conversa', 'bots', 'garimpo', 'reunião', 'código', 'livre',
  'voz.rpc', 'voz.envio', 'bot.saida', 'bot.fim', 'bot.conferencia', 'eventos.emitir', 'acervo.busca',
  'arquivos.listar', 'arquivos.versoes', 'obra.instalar', 'obra.salvar', 'zip.abrir', 'zip.criar', 'não-identificada'];
export function registrar(pasta, evento, numero, ativos = []) {
  if (!pasta || !eventos.has(evento)) return;
  try {
    const arquivo = path.join(pasta, 'servidor.log');
    const linha = [new Date().toISOString(), evento, ...(Number.isSafeInteger(numero) ? [numero] : []),
      ...atividades.filter(a => ativos.includes(a))].join(' ') + '\n';
    const tamanho = statSync(arquivo, { throwIfNoEntry: false })?.size;
    if (tamanho === undefined) mkdirSync(pasta, { recursive: true });
    else if (tamanho + Buffer.byteLength(linha) > 256 * 1024) renameSync(arquivo, arquivo + '.1');
    appendFileSync(arquivo, linha);
  } catch { /* disco cheio não derruba o servidor */ }
}

function uso() {
  let livre = 0, total = 0;
  for (const { times } of cpus()) {
    livre += times.idle;
    total += times.idle + times.irq + times.nice + times.sys + times.user;
  }
  return { livre, total };
}

// Só conta intervalos normais do próprio supervisor, com folga no PC.
export function vigia(cadaMs, tempoMs, agora = Date.now()) {
  let silencio = 0;
  return (vivo, pesado, hora = Date.now()) => {
    const passo = hora - agora;
    agora = hora;
    silencio = vivo || pesado || passo < 0 || passo > 2 * cadaMs ? 0 : silencio + passo;
    return silencio >= tempoMs;
  };
}

export class Servidor {
  #filho = null; #parando = false; #trabalhando = false; #timer; #vezes = []; #cancelar;
  constructor({ programa, ambiente, execPath, aoMudar = () => {}, aoTrabalhar = () => {}, terminal = false, tempoMs = 180_000, cadaMs = 5000, esperaMs = 1000 }) {
    Object.assign(this, { programa, ambiente, execPath, aoMudar, aoTrabalhar, terminal, tempoMs, cadaMs, esperaMs });
    this.painelUrl = null;
  }

  #trabalho(sim) {
    if (sim === this.#trabalhando) return;
    this.#trabalhando = sim;
    this.aoTrabalhar(sim);
  }

  iniciar() {
    this.#parando = false;
    this.#vezes = [];
    return new Promise((ok, erro) => {
      this.#cancelar = () => erro(new Error('O DarkLune foi fechado.'));
      this.#abrir(ok, erro);
    });
  }

  #abrir(ok, erro, queda = '0', seguidas = 0) {
    const { terminal, programa, ambiente, cadaMs } = this;
    const log = (evento, n) => registrar(ambiente.NIGHT_DATA, evento, n);
    const filho = this.#filho = childProcess.fork(path.join(programa, 'src/app/server-main.' + (terminal ? 'ts' : 'js')), [], {
      cwd: programa, execPath: this.execPath, windowsHide: true,
      env: { ...ambiente, NIGHT_QUEDA: queda },
      execArgv: ['--disable-warning=ExperimentalWarning', ...(terminal ? ['--import', 'tsx', '--import', './src/app/melhoria-guarda.mjs'] : [])],
      stdio: terminal ? 'inherit' : ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    let rabo = '', motivo, pronto = false, congelou = false, desde = 0;
    const juntar = d => { rabo = (rabo + d).slice(-20_000); };
    filho.stdout?.setEncoding('utf8').on('data', juntar);
    filho.stderr?.setEncoding('utf8').on('data', juntar);
    const venceu = vigia(cadaMs, this.tempoMs);
    let anterior = uso(), depurando = false, ligacao = false;
    const timer = setInterval(() => {
      const atual = uso();
      const pesado = atual.livre - anterior.livre < (atual.total - anterior.total) * 0.03 || freemem() < 256 * 1024 ** 2;
      anterior = atual;
      if (venceu(false, pesado || depurando) && !this.#parando && !congelou) {
        congelou = true;
        log('congelou');
        filho.kill('SIGKILL');
      }
    }, cadaMs);
    if ([...process.execArgv, ambiente.NODE_OPTIONS ?? ''].some(s => s.includes('--inspect'))) clearInterval(timer);
    filho.on('message', m => {
      // Durante a abertura, o pulso não substitui o pronto (ex.: banco que nunca abre).
      if (pronto || m?.tipo === 'pronto') venceu(true);
      if (m?.tipo === 'vivo') {
        depurando = m.depurando === true; ligacao = m.ligacao === true;
        this.#trabalho(m.trabalhando === true);
        if (pronto && Date.now() - desde >= janela) seguidas = 0;
      }
      if (m?.tipo === 'erro') motivo = m.motivo;
      if (m?.tipo !== 'pronto' || this.#parando || congelou) return;
      if (!pronto) desde = Date.now();
      pronto = true;
      this.painelUrl = m.painelUrl;
      ok(m.painelUrl);
      this.aoMudar({ ligado: true, painelUrl: m.painelUrl });
    });
    filho.on('error', e => { motivo ??= e.message; });
    // close também chega se nem foi possível criar o processo.
    filho.once('close', codigo => {
      clearInterval(timer);
      this.#trabalho(false);
      this.#filho = this.painelUrl = null;
      if (this.#parando || codigo === 0) {
        if (!pronto) erro(new Error(motivo || 'O DarkLune foi fechado.'));
        return;
      }
      const agora = Date.now();
      this.#vezes = this.#vezes.filter(t => agora - t < janela);
      if (codigo !== REABRE) log('queda', codigo ?? -1);
      if (seguidas >= 4 || !deNovo(codigo, this.#vezes, agora)) {
        log('limite');
        const aviso = [limite, motivo || rabo.trim().split('\n').slice(-3).join(' ')].join(' ');
        erro(new Error(aviso));
        this.aoMudar({ ligado: false, motivo: limite });
        return;
      }
      const espera = Math.min(60_000, this.esperaMs * 2 ** Math.max(seguidas, this.#vezes.length));
      this.#vezes.push(agora);
      log('religando', espera);
      const motivoDaVolta = codigo === REABRE ? '0' : ligacao ? 'ligacao' : '1';
      if (!pronto || codigo !== REABRE) seguidas++;
      this.#timer = setTimeout(() => this.#abrir(ok, erro, motivoDaVolta, seguidas), espera);
      if (pronto) this.aoMudar({ ligado: false });
    });
  }

  // O servidor confere de novo no instante de fechar. Só vale a saída limpa do mesmo filho.
  pararSeLivre() {
    const filho = this.#filho;
    if (!this.ligado) return Promise.resolve(false);
    return new Promise(resolve => {
      let aceitou = false;
      const fim = codigo => {
        filho.off('message', ouvir);
        filho.off('close', fim);
        resolve(aceitou && codigo === 0);
      };
      const ouvir = m => {
        if (m?.tipo === 'ocupado') fim();
        if (m?.tipo === 'atualizar') aceitou = true;
      };
      filho.on('message', ouvir).once('close', fim);
      filho.send('atualizar', e => { if (e) fim(); });
    });
  }

  async parar(tempoMs = 15_000) {
    this.#parando = true;
    clearTimeout(this.#timer);
    this.#cancelar?.();
    const filho = this.#filho;
    if (!filho) return;
    await new Promise(ok => {
      const t = setTimeout(() => filho.kill('SIGKILL'), tempoMs);
      filho.once('close', () => { clearTimeout(t); ok(); });
      if (filho.connected) filho.send('fechar', () => {});
    });
  }

  get ligado() { return !!this.#filho && !!this.painelUrl && !this.#parando; }
}

// A trava do banco continua decidindo quando os dois abrem no mesmo instante.
export async function jaAberto(porta, consultar = fetch) {
  try {
    const r = await consultar(`http://127.0.0.1:${porta}/api/ola`, { signal: AbortSignal.timeout(2000), redirect: 'error' });
    return (await r.json()).app === 'night';
  } catch { return false; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  if (process.argv[2] === '--inicializar') {
    process.env.NIGHT_PORT = process.argv[3];
    process.env.NIGHT_DATA = process.argv[4];
    if (await jaAberto(Number(process.env.NIGHT_PORT))) process.exit(0);
  }
  const servidor = new Servidor({
    programa: raiz, terminal: true, execPath: process.execPath,
    ambiente: { ...process.env, NIGHT_DATA: process.env.NIGHT_DATA ?? 'D:/NIGHT-data', NIGHT_REABRE: '1', NIGHT_SUPERVISOR: 'navegador' },
    aoMudar: m => {
      if (m.motivo) { console.error(m.motivo); process.exitCode = 1; }
      else if (!m.ligado) console.log('Abrindo o DarkLune de novo.');
    },
  });
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { void servidor.parar(); });
  servidor.iniciar().catch(e => { if (!process.exitCode) console.error(e.message); });
}
