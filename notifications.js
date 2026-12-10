const OPT_IN_KEY = 'bychance.chance-alerts';
let optedIn = false;
let worker;
const displayed = new Set();

function supportsAlerts() {
  return globalThis.isSecureContext && 'Notification' in window &&
    'serviceWorker' in navigator && 'ServiceWorkerRegistration' in window &&
    'showNotification' in ServiceWorkerRegistration.prototype;
}

function rememberOptIn() {
  optedIn = true;
  try { localStorage.setItem(OPT_IN_KEY, '1'); } catch { /* The current tab still works. */ }
}

export function alertMode() {
  if (!supportsAlerts()) return 'unavailable';
  if (Notification.permission === 'denied') return 'denied';
  try { optedIn ||= localStorage.getItem(OPT_IN_KEY) === '1'; } catch {}
  return optedIn && Notification.permission === 'granted' ? 'on' : 'off';
}

function registration() {
  if (!worker) {
    const script = new URL('./sw.js', import.meta.url);
    worker = navigator.serviceWorker.register(script.href)
      .then(() => navigator.serviceWorker.ready)
      .catch(error => { worker = null; throw error; });
  }
  return worker;
}

// Invoke directly from a tap, before yielding the user gesture on mobile.
export async function enableAlerts(push) {
  if (!supportsAlerts()) return 'unavailable';
  if (Notification.permission === 'denied') return 'denied';
  const permission = Notification.permission === 'granted'
    ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') return alertMode();
  const sw = await registration();
  if (push?.vapidPublicKey && push.adapter && push.room) {
    if (!sw.pushManager) throw new Error('This browser does not support background push.');
    const raw = push.vapidPublicKey.replace(/-/g, '+').replace(/_/g, '/');
    const applicationServerKey = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
    const subscription = await sw.pushManager.getSubscription() || await sw.pushManager.subscribe({
      userVisibleOnly: true, applicationServerKey
    });
    await push.adapter.savePushSubscription(push.room, {
      ...subscription.toJSON(),
      // A signed-in participant returns to the same seat on notification tap.
      path: location.pathname + location.search
    });
  }
  rememberOptIn();
  return 'on';
}

export async function announceChance(state) {
  if (state?.phase !== 'ringing' || state.expiresAt <= Date.now() || alertMode() !== 'on') return false;
  const tag = ['bychance', state.room, state.attempt].join('-');
  if (displayed.has(tag)) return false;
  displayed.add(tag);
  try {
    const sw = await registration();
    if (state.expiresAt <= Date.now()) return false;
    await sw.showNotification('Your chance is open', {
      body: 'You and your match can join a three-minute video call now.',
      tag, data: {url: location.href}, timestamp: Date.now()
    });
    return true;
  } catch {
    displayed.delete(tag);
    return false;
  }
}
