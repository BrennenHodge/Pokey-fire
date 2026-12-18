import { Platform } from 'react-native';

/** Even-width letters, for codes that people compare and type. */
export const mono = { fontFamily: Platform.select({ web: 'ui-monospace, Menlo, Consolas, monospace', ios: 'Menlo', default: 'monospace' }) };
