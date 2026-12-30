// DarkLune para computador. Três jeitos de usar: neste PC (servidor, banco e bots aqui dentro), entrando num servidor
// pelo endereço, ou uma conta na nuvem (ainda não existe). Janela, bandeja, início com o Windows e atualização.
import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { atualizarQuandoLivre, conferirSaude } from './lib/atualizar.mjs';
import { destino } from './lib/dono-do-link.mjs';
import { abrirEntrar, INSTALAR } from './lib/entrar-cli.mjs';
import { atualizarEquipe } from './lib/equipe.mjs';
import { caminhos, copiarBanco, gravarAjustes, lerAjustes, pastaPronta, prepararPasta } from './lib/pasta.mjs';
import { ambienteDoServidor, criarAtalhoDoNode, Servidor } from './lib/servidor.mjs';
import { conferirServidor, lerEndereco } from './lib/servidores.mjs';
import { apontar } from './lib/apontar.mjs';

const AQUI = import.meta.dirname;
const NOME = 'DarkLune';
const PROGRAMA = app.isPackaged ? path.join(process.resourcesPath, 'night') : path.join(AQUI, 'build', 'night');
// O nome da pasta não acompanha o nome do app: trocar o nome não pode esconder os dados de ninguém.
const PASTA = process.env.NIGHT_PASTA ?? path.join(homedir(), 'Night');
const ICONE = path.join(AQUI, 'recursos', 'icone.png');

let janela = null; let bandeja = null; let servidor = null; let origem = null; let saindo = false; let recorte = null;

app.setName(NOME);
app.setPath('userData', path.join(app.getPath('appData'), 'Night'));
if (process.platform === 'win32') app.setAppUserModelId('com.joelsantos.night');
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => mostrar());
  app.whenReady().then(comecar).catch((e) => { dialog.showErrorBox(NOME, e.message); sair(); });
  app.on('window-all-closed', () => { /* fica na bandeja: as rotinas continuam */ });
  app.on('before-quit', (e) => { if (!saindo) { e.preventDefault(); void sair(); } });
}

async function comecar() {
  // Microfone só para o DarkLune aberto (a conversa por voz); nada mais pede permissão.
  const pode = (permissao, url) => (permissao === 'media' || permissao === 'display-capture') && origem !== null && destino(url, origem) === 'app';
  session.defaultSession.setPermissionRequestHandler((wc, permissao, responder, d) => responder(pode(permissao, d.requestingUrl ?? wc.getURL())));
  session.defaultSession.setPermissionCheckHandler((_wc, permissao, de) => pode(permissao, de));
  // "Mostrar a minha tela": o Windows não tem janela própria para escolher, então o DarkLune mostra a lista. Fechar a
  // lista sem escolher não captura nada.
  session.defaultSession.setDisplayMediaRequestHandler(async (req, responder) => {
    if (origem === null || destino(req.frame?.url ?? '', origem) !== 'app') return responder({});
    const fontes = (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })).filter((f) => f.name && f.name !== NOME);
    let escolhida = null;
    Menu.buildFromTemplate(fontes.map((f) => ({ label: f.name.slice(0, 70), click: () => { escolhida = f; } })))
      .popup({ window: janela, callback: () => setTimeout(() => responder(escolhida ? { video: escolhida } : {}), 50) });
  }, { useSystemPicker: true });
  criarJanela();
  if (process.platform === 'win32') recorte = apontar(janela, PASTA, menuDaBandeja, () => {
    if (!origem || destino(janela.webContents.getURL(), origem) !== 'app') return null;
    return servidor ? '' : origem;
  });
  criarBandeja();
  const a = lerAjustes(PASTA);
  if (a.modo === 'servidor' && a.servidor) { origem = a.servidor; return abrirNight(`${origem}/painel`); }
  await janela.loadFile(path.join(AQUI, 'telas', 'montar.html'), { query: { modo: a.modo === 'aqui' ? 'aqui' : 'novo' } });
}

function criarJanela() {
  janela = new BrowserWindow({
    width: 1180, height: 780, minWidth: 420, minHeight: 520, backgroundColor: '#0c0d10', title: NOME, icon: ICONE, autoHideMenuBar: true,
    show: !process.argv.includes('--escondido'),
    webPreferences: { preload: path.join(AQUI, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  Menu.setApplicationMenu(null);
  janela.on('close', (e) => { if (!saindo) { e.preventDefault(); janela.hide(); } });
  const wc = janela.webContents;
  wc.setWindowOpenHandler(({ url }) => { if (destino(url, origem) === 'navegador') void shell.openExternal(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => {
    const d = destino(url, origem);
    if (d === 'app') return;
    e.preventDefault();
    if (d === 'navegador') void shell.openExternal(url);
  });
}

function mostrar() { if (!janela) return; if (janela.isMinimized()) janela.restore(); janela.show(); janela.focus(); }

function criarBandeja() {
  bandeja = new Tray(nativeImage.createFromPath(ICONE).resize({ width: 16, height: 16 }));
  bandeja.setToolTip(NOME);
  bandeja.on('click', mostrar);
  menuDaBandeja();
}
function menuDaBandeja() {
  const liga = app.isPackaged ? app.getLoginItemSettings({ args: ['--escondido'] }).openAtLogin : false;
  bandeja?.setContextMenu(Menu.buildFromTemplate([
    { label: `Abrir o ${NOME}`, click: mostrar },
    ...(recorte?.menu() ?? []),
    { label: 'Abrir junto com o computador', type: 'checkbox', checked: liga, enabled: app.isPackaged,
      click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked, args: ['--escondido'] }) },
    { label: 'Abrir a pasta dos arquivos', enabled: existsSync(PASTA), click: () => void shell.openPath(PASTA) },
    { label: 'Trocar de lugar (este PC ou servidor)', click: () => void trocar() },
    { type: 'separator' },
    { label: 'Sair', click: () => void sair() },
  ]));
}

async function abrirNight(url) {
  origem = new URL(url).origin;
  await janela.loadURL(url).catch(async () => {
    await janela.loadFile(path.join(AQUI, 'telas', 'montar.html'), { query: { modo: 'caiu', endereco: origem } });
  });
}

async function trocar() {
  await servidor?.parar();
  servidor = null; origem = null;
  gravarAjustes(PASTA, { modo: null });
  await janela.loadFile(path.join(AQUI, 'telas', 'montar.html'), { query: { modo: 'novo' } });
  mostrar();
}

/** Os passos da tela, com o que cada um faz de verdade. */
async function prepararAqui(avisar) {
  avisar('pasta', 'fazendo');
  if (!existsSync(path.join(PROGRAMA, 'src', 'app', 'server-main.js'))) throw new Error('Faltam arquivos do programa. Instale de novo.');
  await servidor?.parar();
  copiarBanco(PASTA);
  const c = prepararPasta(PASTA);
  criarAtalhoDoNode(c.bin, process.execPath);
  atualizarEquipe(PROGRAMA, c.equipe);
  avisar('pasta', 'feito');
  avisar('ligar', 'fazendo');
  servidor = new Servidor({
    programa: PROGRAMA, ambiente: ambienteDoServidor(c), execPath: process.execPath,
    // A ligação renova o token sem perder o microfone quando o servidor volta.
    aoMudar: async (m) => {
      if (m.motivo) dialog.showErrorBox(NOME, m.motivo);
      if (m.ligado && janela?.webContents.getURL().startsWith(origem ?? '\0') && !await vozNaJanela()) void janela.loadURL(m.painelUrl);
    },
  });
  const painelUrl = await servidor.iniciar();
  if (!await conferirSaude(painelUrl)) dialog.showErrorBox(NOME, 'O DarkLune abriu, mas não consegui confirmar a saúde do servidor e do banco. Confira o diagnóstico em Ajustes.');
  pastaPronta(PASTA);
  gravarAjustes(PASTA, { modo: 'aqui' });
  avisar('ligar', 'feito');
  return painelUrl;
}

const importar = (rel) => import(pathToFileURL(path.join(PROGRAMA, rel)).href);

// ---------- O que a tela de montagem pode pedir ----------
// Só ela: a página do DarkLune (ainda mais a de um servidor de fora) não fala com o computador por aqui.
function daMontagem(nome, fn) {
  ipcMain.handle(nome, async (e, ...args) => {
    if (!e.senderFrame?.url.startsWith(pathToFileURL(path.join(AQUI, 'telas')).href)) return { ok: false, motivo: 'não permitido' };
    try { return { ok: true, ...(await fn(...args)) }; } catch (err) { return { ok: false, motivo: err.message }; }
  });
}
daMontagem('preparar', async () => ({ painelUrl: await prepararAqui((passo, estado) => janela.webContents.send('passo', { passo, estado })) }));
daMontagem('conexoes', async () => ({ lista: await (await importar('src/agents/conexoes.js')).verConexoes() }));
daMontagem('entrar', async (agente) => {
  const b = await importar('src/agents/research.js');
  const bin = agente === 'claude' ? b.findClaudeBin() : agente === 'codex' ? b.findCodexBin() : null;
  if (!bin) throw new Error('Não encontrei esse programa neste computador.');
  return abrirEntrar(agente, bin);
});
daMontagem('instalar', async (agente) => { if (INSTALAR[agente]) await shell.openExternal(INSTALAR[agente]); return {}; });
daMontagem('abrir', async () => { if (!servidor?.painelUrl) throw new Error('O DarkLune ainda não ligou.'); await abrirNight(servidor.painelUrl); menuDaBandeja(); procurarVersao(); return {}; });
daMontagem('servidor', async (texto) => {
  const e = lerEndereco(texto);
  if (e.erro) throw new Error(e.erro);
  const r = await conferirServidor(e.origem);
  if (!r.ok) throw new Error(r.motivo);
  if (!r.entrar) throw new Error('Esse DarkLune não pede senha. Ligue o modo servidor nele antes de usar de fora.');
  gravarAjustes(PASTA, { modo: 'servidor', servidor: e.origem });
  await abrirNight(`${e.origem}/painel`);
  return {};
});
daMontagem('recomecar', async () => { await trocar(); return {}; });

// ---------- Atualização ----------
const vozNaJanela = () => janela?.webContents.executeJavaScript("!!document.getElementById('voz')").catch(() => false);
async function emLigacao() {
  if (await vozNaJanela()) return true;
  if (!servidor?.painelUrl) return true;
  try {
    const url = new URL('/api/casa/saude', servidor.painelUrl);
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return true;
    const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(6000) });
    if (!r.ok) return true;
    const s = await r.json();
    return !s.vivo || !s.banco || s.ligacao || s.ocupada !== false;
  } catch { return true; }
}
// Nada baixa sozinho. Só existe quando o instalador foi publicado com um lugar de versões (app-update.yml).
let procurando = false;
async function procurarVersao() {
  if (!app.isPackaged || !existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return;
  if (procurando) return;
  procurando = true;
  const { default: { autoUpdater } } = await import('electron-updater');
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  const perguntar = async (message, detail, sim) => (await dialog.showMessageBox(janela, { type: 'info', message, detail, buttons: [sim, 'Depois'], cancelId: 1 })).response === 0;
  let avisada = null;
  autoUpdater.on('update-available', async (i) => {
    if (avisada === i.version) return;
    avisada = i.version;
    if (await perguntar(`Saiu a versão ${i.version} do ${NOME}`, 'O download acontece enquanto você usa.', 'Baixar')) void autoUpdater.downloadUpdate().catch(() => { avisada = null; });
  });
  autoUpdater.on('update-downloaded', async (i) => {
    const atual = servidor;
    if (!atual || !await perguntar(`A versão ${i.version} está pronta`, 'O DarkLune espera os trabalhos e as ligações terminarem, confere uma cópia do banco e abre atualizado.', 'Atualizar quando terminar')) return;
    try {
      await atualizarQuandoLivre(atual, PASTA, emLigacao, () => !saindo && atual === servidor, () => {
        saindo = true;
        autoUpdater.quitAndInstall();
      });
    } catch (e) { avisada = null; dialog.showErrorBox(NOME, e.message); }
  });
  autoUpdater.on('error', () => { /* sem internet: tenta na próxima volta */ });
  const ver = () => void autoUpdater.checkForUpdates().catch(() => {});
  ver();
  setInterval(ver, 6 * 3_600_000).unref?.();
}

async function sair() {
  if (saindo) return;
  saindo = true;
  await servidor?.parar().catch(() => {});
  bandeja?.destroy();
  app.exit(0);
}
