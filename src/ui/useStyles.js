import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useTheme } from '../theme';

/** Builds a stylesheet from the current palette. Define `factory` outside the component. */
export function useStyles(factory) {
  const { c } = useTheme();
  return useMemo(() => StyleSheet.create(factory(c)), [c, factory]);
}
