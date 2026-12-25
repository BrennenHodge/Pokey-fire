const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// The card scanner's models come with the phone apps (src/scan/bundled.js).
config.resolver.assetExts.push('onnx');

module.exports = config;
