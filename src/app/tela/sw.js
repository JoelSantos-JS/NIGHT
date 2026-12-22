// Só notificação: o DarkLune não funciona sem o servidor dele, então nada fica guardado para uso sem conexão.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* aviso sem conteúdo */ }
  e.waitUntil(self.registration.showNotification(d.titulo || 'DarkLune', { body: d.texto || '', tag: d.id, icon: '/tela/icone-192.png', badge: '/tela/icone-192.png', data: { onde: d.onde || '' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = '/painel#/ir/' + encodeURIComponent(e.notification.data.onde || 'inicio');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((abas) => {
    const aba = abas.find((a) => new URL(a.url).pathname === '/painel');
    return aba ? aba.focus().then((a) => a.navigate(url)) : self.clients.openWindow(url);
  }));
});
