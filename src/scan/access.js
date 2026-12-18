// Whether the app may use the camera. (access.web.js is the browser's version and says what each function is for.)
import { AppState, Linking } from 'react-native';
import { Camera } from 'expo-camera';

const state = ({ granted, canAskAgain }) => (granted ? 'granted' : canAskAgain ? 'prompt' : 'denied');

export const cameraAccess = async () => state(await Camera.getCameraPermissionsAsync());
export const askForCamera = async () => ((await Camera.requestCameraPermissionsAsync()).granted ? 'granted' : 'denied');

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
