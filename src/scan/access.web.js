// Whether the app may use the camera.

/** 'granted' | 'denied' | 'prompt' (it will ask) | 'unknown' | 'unsupported' (no live camera in this browser) */
export async function cameraAccess() {
  if (!navigator.mediaDevices?.getUserMedia) return 'unsupported';
  try {
    return (await navigator.permissions.query({ name: 'camera' })).state;
  } catch {
    return 'unknown';
  }
}

/** Asks for the camera. On the web, opening it does the asking. */
export const askForCamera = async () => 'granted';

/** Calls back when the camera is allowed or blocked in the browser's own settings. Returns a function that stops. */
export function onAccessChange(callback) {
  let permission = null;
  let stopped = false;
  const change = () => callback(permission.state);
  navigator.permissions?.query({ name: 'camera' }).then(
    (p) => {
      if (stopped) return;
      permission = p;
      permission.addEventListener?.('change', change);
    },
    () => {},
  );
  return () => {
    stopped = true;
    permission?.removeEventListener?.('change', change);
  };
}

/** The browser's settings can't be opened from a page. */
export const openSettings = null;

/** The owner is on mobile data, or has asked their browser to use less. Safari doesn't say. */
export const savesData = () => Boolean(navigator.connection?.saveData) || navigator.connection?.type === 'cellular';

/** Resolves when downloads will be kept for offline: on a first visit the service worker that does that is still starting. */
export async function willKeep() {
  const worker = globalThis.navigator?.serviceWorker;
  if (!worker || worker.controller || !(await worker.getRegistration())) return;
  await new Promise((resolve) => {
    worker.addEventListener('controllerchange', resolve, { once: true });
    setTimeout(resolve, 5000);
  });
}
