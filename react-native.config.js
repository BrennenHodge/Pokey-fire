// ONNX Runtime (used by the on-device card scanner, src/scan/recognizer.js) ships an old unimodule.json, so Expo's
// autolinking takes it for an Expo module and leaves it out of Android's package list: the app would then start without
// it. Naming its Android side here makes Expo link it as the React Native library it is. iOS is found without help.
module.exports = {
  dependencies: {
    'onnxruntime-react-native': {
      platforms: {
        android: { sourceDir: 'android' },
      },
    },
  },
};
