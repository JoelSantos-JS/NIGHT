const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('recorte', {
  aoAbrir: fn => { ipcRenderer.once('marcar', (_, info) => fn(info)); },
  marcou: (x, y) => ipcRenderer.send('marcou', x, y),
  perguntar: dados => ipcRenderer.invoke('perguntar', dados),
});
