// On-device card recognition only exists on the web (recognizer.web.js). Elsewhere every scan goes to the server.
export const recognizer = {
  supported: false,
  ready: false,
  unload() {},
  load: async () => {
    throw new Error('Card recognition is not available here.');
  },
  identify: async () => {
    throw new Error('Card recognition is not available here.');
  },
};

export default recognizer;
