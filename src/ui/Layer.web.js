// Same as Layer.js, with real DOM portals so text fields inside a sheet behave normally.
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { View } from 'react-native';
import { behind, fill } from './platform';

const LayerContext = createContext(null);

export function Layer({ children, style, covered = false }) {
  const [host, setHost] = useState(null);
  const [open, setOpen] = useState(0);
  const layer = useMemo(
    () => ({
      host,
      enter: () => {
        setOpen((n) => n + 1);
        return () => setOpen((n) => n - 1);
      },
    }),
    [host],
  );
  return (
    <LayerContext.Provider value={layer}>
      <View style={[fill, style]} {...behind(covered)}>
        <View style={{ flex: 1 }} {...behind(open > 0)}>
          {children}
        </View>
        <View ref={setHost} style={fill} pointerEvents="box-none" />
      </View>
    </LayerContext.Provider>
  );
}

export function Portal({ children }) {
  const layer = useContext(LayerContext);
  useEffect(() => layer.enter(), [layer]);
  return layer.host ? createPortal(children, layer.host) : null;
}
