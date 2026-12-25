// The scanner's files that come with the phone apps. metro.config.js lets .onnx files in.
import info from '../../public/scan/version.json';

export const bundled = {
  info,
  find: require('../../public/scan/find.onnx'),
  read: require('../../public/scan/read.onnx'),
  cards: () => require('../../public/scan/cards.json'), // a big list, so it isn't opened until it's needed
};
