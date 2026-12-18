// Notices when a new version of the web app has been published. The service worker (public/sw.js)
// does the checking and downloading; this asks it to, and tells the app when there's something new.

const CHECK_EVERY = 15 * 60 * 1000;

// The scripts this page is running, before any pages loaded later add theirs.
const running = [...document.querySelectorAll('script[src^="/_expo/"]')].map((s) => s.getAttribute('src'));

/** Calls `onReady(reload)` once when a newer version is downloaded and waiting. Returns a stop function. */
export function watchForUpdate(onReady) {
  const worker = navigator.serviceWorker;
  if (!worker) return undefined;
  let registration = null;
  let told = false;
  let checkedAt = 0;

  function reload() {
    const waiting = registration.waiting;
    if (!waiting) {
      window.location.reload();
      return;
    }
    let done = false;
    const once = () => {
      if (!done) window.location.reload();
      done = true;
    };
    worker.addEventListener('controllerchange', once);
    setTimeout(once, 3000);
    waiting.postMessage({ type: 'SKIP_WAITING' });
  }

  function ready() {
    if (told) return;
    told = true;
    onReady(reload);
  }

  function check() {
    if (!registration || document.visibilityState !== 'visible' || Date.now() - checkedAt < CHECK_EVERY) return;
    checkedAt = Date.now();
    registration.update().catch(() => {});
    registration.active?.postMessage({ type: 'CHECK_VERSION', running });
  }

  const onMessage = (e) => {
    if (e.data?.type === 'NEW_VERSION') ready();
  };
  worker.addEventListener('message', onMessage);
  document.addEventListener('visibilitychange', check);
  const timer = setInterval(check, CHECK_EVERY);

  // Never resolves where there's no service worker (localhost).
  worker.ready.then((r) => {
    registration = r;
    if (r.waiting) ready();
    r.addEventListener('updatefound', () => {
      const next = r.installing;
      next?.addEventListener('statechange', () => {
        if (next.state === 'installed' && worker.controller) ready();
      });
    });
    check();
  });

  return () => {
    worker.removeEventListener('message', onMessage);
    document.removeEventListener('visibilitychange', check);
    clearInterval(timer);
  };
}
