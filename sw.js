// The app uses normal HTTP caching. This worker handles chance alerts only.
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let chance = {};
  try { chance = event.data?.json() || {}; } catch { return; }
  const expires = Number(chance.expiresAt);
  if (!chance.room || !chance.attempt || !Number.isFinite(expires) || expires <= Date.now()) return;
  event.waitUntil(self.registration.showNotification('Your chance is open', {
    body: 'You and your match can join a three-minute video call now.',
    tag: ['bychance', chance.room, chance.attempt].join('-'),
    data: {url: chance.path || './'}, timestamp: Date.now()
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const scope = new URL(self.registration.scope);
    let target = new URL(scope);
    try {
      const requested = new URL(event.notification.data?.url || './', scope);
      if (requested.origin === scope.origin && requested.pathname.startsWith(scope.pathname)) target = requested;
    } catch {}
    const tabs = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    const existing = tabs.find(tab => tab.url === target.href);
    if (existing) await existing.focus();
    else await self.clients.openWindow(target.href);
  })());
});
