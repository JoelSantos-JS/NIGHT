import { app, BrowserWindow, desktopCapturer, dialog, globalShortcut, screen, session } from 'electron';
import path from 'node:path';
import { atalho, fonte } from './recorte.mjs';
import { gravarAjustes, lerAjustes } from './pasta.mjs';

const TECLAS = ['Ctrl+Alt+Shift+L', 'Ctrl+Alt+Shift+R', 'Ctrl+Alt+Shift+F8', 'Ctrl+Alt+Shift+F9'];
const TELAS = path.join(import.meta.dirname, '..', 'telas');

export function apontar(janela, pasta, atualizar, servidor) {
  const painel = janela.webContents;
  const local = session.fromPartition('recorte', { cache: false });
  let caixa, pronta, monitor, permitido, ativo = false, numero = 0, frases = {};
  const t = s => frases[s] || s;
  const aviso = s => void dialog.showMessageBox({ type: 'warning', message: s });
  painel.on('did-start-navigation', e => {
    if (e.isMainFrame && !e.isSameDocument && ativo) caixa.destroy();
  });

  // Partição sem disco. Uma autorização, para um único quadro no arquivo local.
  local.setDisplayMediaRequestHandler(async (req, responder) => {
    if (!permitido || req.frame !== caixa?.webContents.mainFrame) return responder({});
    permitido = false;
    const alvo = monitor;
    const fontes = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).catch(() => []);
    const video = fonte(fontes, alvo);
    responder(video && alvo === monitor ? { video } : {});
  });

  function pedir(w, dados) {
    return new Promise((ok, falhou) => {
      const retorno = 'recorte-' + ++numero;
      const limite = setTimeout(cancelar, dados ? 135_000 : 3000);
      function limpar() {
        clearTimeout(limite);
        w.off('closed', cancelar);
        painel.ipc.off(retorno, receber);
      }
      function cancelar() {
        limpar();
        falhou();
        if (dados && !painel.isDestroyed()) painel.send('recorte', retorno, { cancelar: true });
      }
      function receber(_, r) { limpar(); ok(r); }
      w.once('closed', cancelar);
      painel.ipc.once(retorno, receber);
      painel.send('recorte', retorno, dados);
    });
  }

  function preparar() {
    const w = caixa = new BrowserWindow({
      frame: false, show: false, alwaysOnTop: true, skipTaskbar: true, resizable: false,
      backgroundColor: '#0e0e10', autoHideMenuBar: true,
      webPreferences: { session: local, preload: path.join(TELAS, 'recorte.cjs'), sandbox: true,
        contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, devTools: false },
    });
    const wc = w.webContents;
    wc.on('will-navigate', e => e.preventDefault());
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('render-process-gone', () => w.destroy());
    w.once('closed', () => {
      caixa = monitor = null;
      ativo = permitido = false;
      if (!janela.isDestroyed()) setImmediate(() => { if (!janela.isDestroyed()) preparar(); });
    });
    pronta = w.loadFile(path.join(TELAS, 'recorte.html')).then(() => true, () => false);
  }

  async function abrir() {
    if (!caixa) return;
    if (ativo) return caixa.destroy();
    const remoto = servidor();
    if (remoto === null) return aviso(t('Abra o painel do DarkLune primeiro.'));
    ativo = true;
    const w = caixa, wc = w.webContents;
    const mouse = screen.getCursorScreenPoint();
    monitor = screen.getDisplayNearestPoint(mouse);
    const { bounds, workArea, scaleFactor } = monitor;
    w.setBounds(bounds);
    const limite = setTimeout(() => {
      if (!w.isDestroyed()) { w.destroy(); aviso(t('Não consegui marcar a tela. Confira o monitor e o painel do DarkLune.')); }
    }, 6000);
    try {
      if (!await pronta || w.isDestroyed()) throw new Error();
      // getDisplayMedia precisa de foco. A janela só fica visível depois de parar o vídeo.
      w.setOpacity(0);
      w.show();
      w.focus();
      permitido = true;
      const tamanho = [Math.round(bounds.width * scaleFactor), Math.round(bounds.height * scaleFactor)];
      const [info] = await Promise.all([pedir(w), wc.executeJavaScript(`congelarMonitor(${tamanho.join(',')})`, true)]);
      if (w.isDestroyed() || !info?.bots?.length || servidor() !== remoto) throw new Error();
      frases = info.frases;
      atualizar();
      let marcada = false;
      wc.ipc.once('marcou', (_, x, y) => {
        marcada = true;
        const width = Math.min(420, workArea.width), height = Math.min(remoto ? 304 : 268, workArea.height);
        const dentro = (p, min, total, n) => Math.max(min, Math.min(Math.round(p), min + total - n));
        w.setBounds({ width, height, x: dentro(bounds.x + x, workArea.x, workArea.width, width),
          y: dentro(bounds.y + y, workArea.y, workArea.height, height) });
      });
      wc.ipc.handle('perguntar', async (_, dados) => {
        if (w.isDestroyed() || !marcada || servidor() !== remoto) return { erro: t('Abra o painel do DarkLune primeiro.') };
        return pedir(w, dados).catch(() => ({ erro: t('Confira a conversa antes de tentar de novo.') }));
      });
      wc.send('marcar', { ...info, remoto, x: mouse.x - bounds.x, y: mouse.y - bounds.y });
      w.setOpacity(1);
    } catch {
      if (!w.isDestroyed()) { w.destroy(); aviso(t('Não consegui marcar a tela. Confira o monitor e o painel do DarkLune.')); }
    } finally { clearTimeout(limite); }
  }

  janela.once('closed', () => caixa?.destroy());
  preparar(); // Aquece só a janela. Não consulta monitores nem abre vídeo.
  const registrar = atalho(globalShortcut, abrir, tecla => aviso(tecla + ' · ' + t('Atalho ocupado. Escolha outro na bandeja do DarkLune.')));
  const salvo = lerAjustes(pasta).atalhoRecorte;
  let atual = registrar(TECLAS.includes(salvo) ? salvo : TECLAS[0]);
  app.once('will-quit', () => { if (atual) globalShortcut.unregister(atual); });
  return { menu: () => [
    { label: t('Perguntar sobre um recorte') + (atual ? '    ' + atual : ''), click: abrir },
    { label: t('Atalho do recorte'), submenu: TECLAS.map(label => ({
      label, type: 'checkbox', checked: label === atual, click: () => {
        atual = registrar(label);
        if (atual === label) gravarAjustes(pasta, { atalhoRecorte: atual });
        atualizar();
      },
    })) },
  ] };
}
