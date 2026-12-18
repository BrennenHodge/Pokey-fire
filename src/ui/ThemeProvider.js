import React, { useEffect, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { useSetting, useStoreStatus } from '../store';
import { palettes, ThemeContext } from '../theme';
import { paintDocument, savedTheme, saveTheme } from './documentTheme';

/** Light, dark, or whatever the system is set to (the default). */
export function ThemeProvider({ children }) {
  const system = useColorScheme();
  const { ready } = useStoreStatus();
  const [setting] = useSetting('theme');
  const choice = (ready ? setting : savedTheme()) || 'system';
  const dark = (choice === 'system' ? system : choice) === 'dark';
  const theme = useMemo(() => ({ c: dark ? palettes.dark : palettes.light, dark }), [dark]);

  useEffect(() => paintDocument(theme.c.bg, dark), [theme, dark]);
  useEffect(() => {
    if (ready) saveTheme(choice);
  }, [ready, choice]);

  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}
