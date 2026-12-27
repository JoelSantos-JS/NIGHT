import { Abas } from './abas.js';
import { enviar } from './canal.js';

const { local, session } = chrome.storage;
let abas, ciclo, pareamento;
const pronto = session.get(['ids', 'grupo', 'dono', 'conferirClique']).then(s => {
  abas = new Abas(chrome, s.ids, s.grupo, s.dono, s.conferirClique);
});
const pausa = ms => new Promise(resolve => setTimeout(resolve, ms));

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
  let resposta = {};
  while (!atual.signal.aborted) {
    try {
      const pedido = enviar(par, { tipo: 'buscar', ...resposta }, atual.signal);
      resposta = {};
      const d = await pedido;
      if (atual.signal.aborted) return;
      await session.set({ ligada: true });
      if (atual.signal.aborted || !d.id) continue;
      if (d.acao === 'desligar') {
        await parar(d.id);
        return;
      }
      try { resposta = { ...await abas.agir(d), id: d.id }; }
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
  if (!abas.ids.has(id)) return;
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
