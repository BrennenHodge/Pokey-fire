import { Platform } from 'react-native';

// Chrome, Edge and Android offer to install the app themselves (their own popup and menu item), so the
// app never asks. iPhone and iPad can only add it to the Home Screen by hand; Help says how.

const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

// iPadOS reports itself as a Mac; touch support gives it away.
const isIOS = (ua, touchPoints) => /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);

// Pages opened inside Instagram, Facebook and so on can't be installed. Real iOS browsers all say Safari.
const isInApp = (ua) => /FBAN|FBAV|Instagram|Line\/|TikTok|musical_ly|Snapchat|Pinterest|Twitter/i.test(ua) || !/Safari\//.test(ua);

/** How this browser adds the app to the Home Screen by hand: 'ios', 'ios-in-app', or null (nothing to explain). */
export function installWay({ ua, touchPoints = 0, standalone = false }) {
  if (standalone || !isIOS(ua, touchPoints)) return null;
  return isInApp(ua) ? 'ios-in-app' : 'ios';
}

/** installWay for this browser; always null in the native apps. */
export function useInstallWay() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  return installWay({ ua: navigator.userAgent, touchPoints: navigator.maxTouchPoints, standalone: isStandalone() });
}
