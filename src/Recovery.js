import React, { useState } from 'react';
import { useColorScheme, View } from 'react-native';
import { rescueJson } from './store';
import { palettes, space, ThemeContext } from './theme';
import { Button, EmptyState, saveFile } from './ui';

/** Shown when the whole app crashes: a way back in, and a way to get your cards out. */
export default function Recovery({ onRetry }) {
  const dark = useColorScheme() === 'dark';
  const c = dark ? palettes.dark : palettes.light;
  const [problem, setProblem] = useState(null);

  async function save() {
    try {
      await saveFile('poke-fire-cards.json', await rescueJson());
      setProblem(null);
    } catch (err) {
      setProblem(err.name === 'StoreError' ? err.message : 'The export didn’t work. Reload and try it from Settings.');
    }
  }

  return (
    <ThemeContext.Provider value={{ c, dark }}>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <EmptyState
          icon="refresh"
          title="Poke Fire stopped working"
          text={problem || 'Your cards are still saved on this device. Reloading usually fixes it.'}
          action={
            <View style={{ gap: space.sm }}>
              <Button label="Reload" onPress={typeof window !== 'undefined' && window.location?.reload ? () => window.location.reload() : onRetry} />
              <Button secondary label="Export my cards" onPress={save} />
            </View>
          }
        />
      </View>
    </ThemeContext.Provider>
  );
}
