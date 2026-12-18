import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { connectBack, startPlace } from './navBack';
import { createNav } from './navState';

const NavContext = createContext(null);

export function NavProvider({ children }) {
  const [nav] = useState(() => {
    const { tab, pages } = startPlace();
    return createNav(tab, pages);
  });
  useEffect(() => connectBack(nav), [nav]);
  return <NavContext.Provider value={nav}>{children}</NavContext.Provider>;
}

/** { tab, stack: [{ id, name, params }], setTab, open, close, replace, closeAll } */
export function useNav() {
  const nav = useContext(NavContext);
  const state = useSyncExternalStore(nav.subscribe, nav.getState, nav.getState);
  return useMemo(
    () => ({
      tab: state.tab,
      stack: state.stack,
      setTab: nav.setTab,
      open: nav.open,
      // Safe to hand straight to onPress, which passes an event.
      close: (id) => nav.close(typeof id === 'number' ? id : undefined),
      replace: nav.replace,
      closeAll: nav.closeAll,
    }),
    [nav, state],
  );
}

/** For sheets and dialogs: while mounted, Back and Escape call `onClose`. */
export function useLayer(onClose) {
  const nav = useContext(NavContext);
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });
  useEffect(() => nav?.addLayer(() => latest.current?.()), [nav]);
}
