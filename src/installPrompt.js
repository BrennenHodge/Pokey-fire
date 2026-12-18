import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

// Chrome/Edge/Android fire `beforeinstallprompt` once, often before React mounts,
// so capture it at module load and hand it to whichever screen asks later.
let deferred = null;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
}

const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

// iPadOS reports itself as a Mac; touch support gives it away.
const isIOS = (ua, touchPoints) => /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);

// Pages opened inside Instagram, Facebook and so on can't be installed. Real iOS browsers all say Safari.
const isInApp = (ua) => /FBAN|FBAV|Instagram|Line\/|TikTok|musical_ly|Snapchat|Pinterest|Twitter/i.test(ua) || !/Safari\//.test(ua);

/** How this browser installs the app: 'prompt' (it can ask), 'ios' or 'ios-in-app' (by hand), or null. */
export function installWay({ ua, touchPoints = 0, standalone = false, canPrompt = false }) {
  if (standalone) return null;
  if (canPrompt) return 'prompt';
  if (!isIOS(ua, touchPoints)) return null;
  return isInApp(ua) ? 'ios-in-app' : 'ios';
}

/** { way, install }: `way` is null when there's nothing to install (always so in the native apps). */
export function useInstallPrompt() {
  const [, rerender] = useState(0);
  useEffect(() => {
    const fn = () => rerender((n) => n + 1);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);
  if (Platform.OS !== 'web' || typeof window === 'undefined') return { way: null };
  return {
    way: installWay({ ua: navigator.userAgent, touchPoints: navigator.maxTouchPoints, standalone: isStandalone(), canPrompt: Boolean(deferred) }),
    /** Shows the browser's own question. It can only be asked once. */
    async install() {
      if (!deferred) return;
      deferred.prompt();
      await deferred.userChoice;
      deferred = null;
      notify();
    },
  };
}
