import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';

// The browser's own messages are for developers.
async function ask(start) {
  try {
    return await start();
  } catch (err) {
    const message = err.name === 'NotAllowedError' ? 'The passkey was cancelled.' : 'Your browser couldn’t use a passkey.';
    throw Object.assign(new Error(message, { cause: err }), { code: err.name === 'NotAllowedError' ? 'cancelled' : 'passkey' });
  }
}

export const passkey = {
  supported: () => typeof window !== 'undefined' && browserSupportsWebAuthn(),
  /** Both take the server's options and return what to send back to it. */
  register: (options) => ask(() => startRegistration({ optionsJSON: options })),
  login: (options) => ask(() => startAuthentication({ optionsJSON: options })),
};
