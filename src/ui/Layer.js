// A layer is one full-size surface (the tabs, or an overlay page) plus a place for the sheets
// opened from it. While a sheet is open, the layer's own content is out of reach behind it.
import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { behind, fill } from './platform';

const LayerContext = createContext(null);

export function Layer({ children, style, covered = false }) {
  const [sheets, setSheets] = useState([]);
  const layer = useMemo(
    () => ({
      show: (key, node) => setSheets((all) => (all.some((s) => s.key === key) ? all.map((s) => (s.key === key ? { key, node } : s)) : [...all, { key, node }])),
      hide: (key) => setSheets((all) => all.filter((s) => s.key !== key)),
    }),
    [],
  );
  return (
    <LayerContext.Provider value={layer}>
      <View style={[fill, style]} {...behind(covered)}>
        <View style={{ flex: 1 }} {...behind(sheets.length > 0)}>
          {children}
        </View>
        {sheets.map((s) => (
          <View key={s.key} style={fill} pointerEvents="box-none">
            {s.node}
          </View>
        ))}
      </View>
    </LayerContext.Provider>
  );
}

let nextKey = 1;

/** Renders its children over the whole layer instead of where it sits in the tree. */
export function Portal({ children }) {
  const layer = useContext(LayerContext);
  const [key] = useState(() => nextKey++);
  useLayoutEffect(() => layer.show(key, children), [layer, key, children]);
  useEffect(() => () => layer.hide(key), [layer, key]);
  return null;
}
