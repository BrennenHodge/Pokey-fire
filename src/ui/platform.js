import { Platform, useWindowDimensions } from 'react-native';
import { WIDE } from '../theme';

export const web = Platform.OS === 'web';

export const fill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 };

export const useWide = () => useWindowDimensions().width >= WIDE;

/** Props for content sitting behind something else: no focus, taps or screen reader access. */
export const behind = (hidden) =>
  web ? { inert: hidden } : { accessibilityElementsHidden: hidden, importantForAccessibility: hidden ? 'no-hide-descendants' : 'auto' };
