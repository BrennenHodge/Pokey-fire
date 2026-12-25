// Whether the app may use the camera. (access.web.js is the browser's version and says what each function is for.)
import { AppState, Linking } from 'react-native';
import { VisionCamera } from 'react-native-vision-camera';

const STATES = { authorized: 'granted', 'not-determined': 'prompt' };

export const cameraAccess = async () => STATES[VisionCamera.cameraPermissionStatus] ?? 'denied';
export const askForCamera = async () => ((await VisionCamera.requestCameraPermission()) ? 'granted' : 'denied');

// The only way to change it is in the phone's settings, so look again on the way back.
export function onAccessChange(callback) {
  const listener = AppState.addEventListener('change', (s) => {
    if (s === 'active') cameraAccess().then(callback, () => {});
  });
  return () => listener.remove();
}

export const openSettings = () => Linking.openSettings();
export const savesData = () => false;

/** Resolves when downloads will be kept for offline. */
export const willKeep = async () => {};
