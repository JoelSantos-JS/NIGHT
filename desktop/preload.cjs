// Só a tela de montagem (arquivo do próprio app) ganha estes pedidos. O main confere de novo de onde veio cada um.
const { contextBridge, ipcRenderer } = require('electron');
if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('night', {
    preparar: () => ipcRenderer.invoke('preparar'),
    conexoes: () => ipcRenderer.invoke('conexoes'),
    entrar: (agente) => ipcRenderer.invoke('entrar', agente),
    instalar: (agente) => ipcRenderer.invoke('instalar', agente),
    abrir: () => ipcRenderer.invoke('abrir'),
    servidor: (endereco) => ipcRenderer.invoke('servidor', endereco),
    recomecar: () => ipcRenderer.invoke('recomecar'),
    aoPasso: (fn) => ipcRenderer.on('passo', (_e, p) => fn(p)),
  });
}
