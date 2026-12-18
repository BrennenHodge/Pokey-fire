// Passkeys are a web feature; the native app uses recovery codes.
const unsupported = async () => {
  throw new Error('Passkeys aren’t available here.');
};

export const passkey = { supported: () => false, register: unsupported, login: unsupported };
