import { Abas } from './abas.js';
import { enviar } from './canal.js';

const { local, session } = chrome.storage;
const versao = chrome.runtime.getManifest().version;
let abas, ciclo, pareamento, recuperado;
const interrompido = id => ({ id, texto: 'Chrome interrompido. Confira a aba antes de repetir.' });
const pronto = session.get(['ids', 'grupo', 'dono', 'conferirClique', 'longo']).then(async s => {
  abas = new Abas(chrome, s.ids, s.grupo, s.dono, s.conferirClique);
  if (s.longo) {
    const { id, aba } = s.longo;
    // O mundo isolado da página sobrevive ao reinício do worker.
    await abas.injetar(aba, { acao: 'interromper', id }).catch(() => {});
    await session.remove('longo');
    recuperado = interrompido(id);
  }
});
const pausa = ms => new Promise(resolve => setTimeout(resolve, ms));

// Mantém o worker ligado e recebe a parada da casa, mesmo com a aba aguardando.
async function agir(par, d) {
  // A casa 0.3.0 descartava a sequência e mandava Enter inclusive para setas.
  if (d.acao === 'teclar' && d.tecla === 'Enter' && !d.teclas && !d.versaoCasa) {
    return { id: d.id, texto: 'Atualize o DarkLune para usar o teclado.' };
  }
  if (d.acao !== 'esperar' && d.acao !== 'reagir' && !(d.acao === 'teclar' && d.teclas)) return { ...await abas.agir(d), id: d.id };
  const aba = d.aba ?? [...abas.ids].at(-1);
  await session.set({ longo: { id: d.id, aba } });
  const vigia = new AbortController();
  const tarefa = new AbortController();
  let parada = {};
  async function vigiar() {
    while (!vigia.signal.aborted) {
      const r = await enviar(par, { tipo: 'vigiar', id: d.id }, vigia.signal);
      if (r.parar) return tarefa.abort();
    }
  }
  void vigiar().catch(() => {
    if (!vigia.signal.aborted) {
      parada = interrompido(d.id);
      tarefa.abort();
    }
  });
  try {
    const r = await abas.agir({ ...d, aba }, tarefa.signal);
    return tarefa.signal.aborted ? parada : { ...r, id: d.id };
  } catch (e) {
    if (tarefa.signal.aborted) return parada;
    throw e;
  } finally {
    vigia.abort();
    await session.remove('longo');
  }
}

async function conectar() {
  await pronto;
  if (ciclo) return;
  const atual = ciclo = new AbortController();
  const par = await local.get(['porta', 'segredo', 'ativa']);
  if (!par.ativa || !par.segredo || atual.signal.aborted) {
    if (ciclo === atual) ciclo = null;
    return;
  }
  if (abas.parada) abas = new Abas(chrome);
  let resposta = recuperado || {};
  recuperado = undefined;
  while (!atual.signal.aborted) {
    try {
      const pedido = enviar(par, { tipo: 'buscar', ...resposta, versao, abas: abas.ids.size }, atual.signal);
      resposta = {};
      const d = await pedido;
      if (atual.signal.aborted) return;
      await session.set({ ligada: true });
      if (atual.signal.aborted) return;
      if (d.acao === 'recarregar' && !abas.ids.size) {
        // ativa, porta e segredo já estão em local. O novo worker inicia com conectar().
        chrome.runtime.reload();
        return;
      }
      if (!d.id) continue;
      if (d.acao === 'desligar') {
        await parar(d.id);
        return;
      }
      try { resposta = await agir(par, d); }
      catch (e) { resposta = { id: d.id, texto: e.message || 'Não consegui concluir. Confira a aba antes de repetir.' }; }
    } catch {
      if (atual.signal.aborted) return;
      await session.set({ ligada: false });
      await pausa(3000);
    }
  }
}

async function parar(id) {
  pareamento?.abort();
  ciclo?.abort();
  ciclo = null;
  const [soltou] = await Promise.all([abas.parar(), local.set({ ativa: false }), session.set({ ligada: false })]);
  const par = await local.get(['porta', 'segredo']);
  if (par.segredo) await enviar(par, { tipo: 'parar', id, soltou }, AbortSignal.timeout(2000)).catch(() => {});
}

async function popup({ tipo, codigo }) {
  await pronto;
  if (tipo === 'parar') await parar();
  if (tipo === 'continuar') {
    abas.dono = null;
    await abas.salvar();
  }
  if (tipo === 'ligar') {
    if (codigo) {
      const m = /^(\d{1,5})-([A-HJ-NP-Z2-9]{12})$/.exec(codigo);
      if (!m || +m[1] > 65535) throw new Error('Copie o código completo de Ajustes.');
      const porta = Number(m[1]);
      pareamento?.abort();
      const tentativa = pareamento = new AbortController();
      const sinal = AbortSignal.any([tentativa.signal, AbortSignal.timeout(5000)]);
      const { segredo } = await enviar({ porta, segredo: m[2] }, { tipo: 'parear' }, sinal);
      sinal.throwIfAborted();
      if (!segredo) throw new Error('Código inválido.');
      ciclo?.abort();
      ciclo = null;
      await abas.parar();
      await local.remove('chave');
      await local.set({ porta, segredo });
      tentativa.signal.throwIfAborted();
      await session.set({ ligada: true });
    } else if (!(await local.get('segredo')).segredo) throw new Error('Informe o código de Ajustes.');
    await local.set({ ativa: true });
    void conectar();
  }
  return { ...(await local.get('ativa')), ...(await session.get(['ligada', 'dono'])) };
}

chrome.runtime.onMessage.addListener((msg, sender, responder) => {
  if (sender.url !== chrome.runtime.getURL('popup.html')) return;
  popup(msg).then(responder, e => responder({ erro: e.message }));
  return true;
});
chrome.tabs.onRemoved.addListener(async id => {
  await pronto;
  if (abas.ids.delete(id)) {
    abas.conferirClique.delete(id);
    if (abas.dono === id) abas.dono = null;
    await abas.salvar();
  }
});
chrome.tabs.onUpdated.addListener(async (id, mudanca, tab) => {
  await pronto;
  if (!abas.ids.has(id)) {
    // Arrastar a aba para o grupo DarkLune é dar o controle dela.
    if (abas.ids.size && !abas.parada && mudanca.groupId !== undefined && mudanca.groupId === abas.grupo) await abas.adotar(id).catch(() => {});
    return;
  }
  if (mudanca.groupId !== undefined && mudanca.groupId !== abas.grupo) abas.soltar(id);
  else if (tab.groupId === abas.grupo) {
    if (mudanca.status === 'loading') void abas.preparar(id).catch(() => {});
    if (mudanca.status === 'complete' && !tab.active) void abas.injetar(id, { acao: 'marcar' }).catch(() => {});
  }
});
chrome.alarms.onAlarm.addListener(() => void conectar());
chrome.runtime.onStartup.addListener(() => void conectar());
chrome.alarms.create('reconectar', { periodInMinutes: 1 });
void conectar();
