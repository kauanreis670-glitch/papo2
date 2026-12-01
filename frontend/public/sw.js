// Service Worker mínimo (instalação PWA). Web Push será adicionado na Fase 9.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', () => {});
