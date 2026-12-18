// Navigation state, kept free of React so it can be tested: which tab is showing, which overlay
// pages are stacked on top, and which sheets or dialogs ("layers") are open above those.

export const TABS = ['scan', 'collection', 'search', 'settings'];
export const HOME = 'scan';

const isOverlay = (e) => Boolean(e.name);

/** `pages` are the overlays to start with: [{ name, params }]. */
export function createNav(initialTab = HOME, pages = []) {
  let nextId = 1;
  const overlay = (name, params = {}) => ({ id: nextId++, name, params });
  const first = pages.map((page) => overlay(page.name, page.params));
  let state = { tab: TABS.includes(initialTab) ? initialTab : HOME, entries: first, stack: first };
  const listeners = new Set();

  function set(tab, entries) {
    state = { tab, entries, stack: entries.filter(isOverlay) };
    listeners.forEach((fn) => fn());
  }
  const remove = (id) => {
    if (state.entries.some((e) => e.id === id)) set(state.tab, state.entries.filter((e) => e.id !== id));
  };

  const nav = {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    /** Switching tabs leaves whatever was open on top of the old one. */
    setTab(tab) {
      if (!TABS.includes(tab)) return;
      const open = state.entries;
      if (tab !== state.tab || open.length) set(tab, []);
      open.forEach((e) => e.close?.());
    },
    open(name, params) {
      set(state.tab, [...state.entries, overlay(name, params)]);
    },
    /** Closes one overlay: the given id, or the top one. Closing an id twice does nothing. */
    close(id) {
      const target = id ?? state.stack.at(-1)?.id;
      if (target != null) remove(target);
    },
    replace(name, params) {
      const top = state.stack.at(-1);
      const next = overlay(name, params);
      set(state.tab, top ? state.entries.map((e) => (e === top ? next : e)) : [...state.entries, next]);
    },
    closeAll() {
      if (state.stack.length) set(state.tab, state.entries.filter((e) => !isOverlay(e)));
    },

    /** Registers an open sheet or dialog so Back and Escape close it first. Returns the unregister. */
    addLayer(close) {
      const id = nextId++;
      set(state.tab, [...state.entries, { id, close }]);
      return () => remove(id);
    },

    /** What the Back button does: close the top thing, then go home. False when there is nothing left to do. */
    back() {
      const top = state.entries.at(-1);
      if (top) {
        remove(top.id);
        top.close?.();
        return true;
      }
      if (state.tab === HOME) return false;
      set(HOME, []);
      return true;
    },
  };
  return nav;
}

// The pages a reload brings back: those that can be opened again from a few plain values.
function keptPages(stack) {
  const until = stack.findIndex(({ params }) => Object.values(params).some((v) => v !== null && typeof v === 'object'));
  return (until < 0 ? stack : stack.slice(0, until)).map(({ name, params }) => ({ name, params }));
}

/** How many Back presses it takes to get out of the app from here. */
export const navLevel = ({ tab, entries }) => entries.length + (tab === HOME ? 0 : 1);

/**
 * Keeps the browser's history in step with the navigation state, so the Back button or gesture
 * undoes exactly one thing. The navigation state is the truth; a history entry carries its level, the
 * first entry's level, and what a reload needs to come back to the same page.
 * `history` is window.history; call `popped(event.state)` from popstate. Returns { sync, popped }.
 */
export function syncHistory(nav, history) {
  const level = () => navLevel(nav.getState());
  const entry = (at) => ({ pf: at, floor, tab: nav.getState().tab, pages: keptPages(nav.getState().stack) });
  const before = history.state?.pf >= level() ? history.state : null; // from before a reload
  let at = before?.pf ?? level();
  let floor = before?.floor ?? at; // the first entry's level: going back past it would leave the app
  let waiting = null; // set while a history.go() we asked for is still on its way

  sync();

  function sync() {
    if (waiting) return;
    const want = level();
    while (at < want) history.pushState(entry(++at), '');
    if (at > want && at > floor) {
      const steps = at - Math.max(want, floor);
      at -= steps;
      // A safety net in case the browser never reports the move.
      waiting = setTimeout(settled, 1000);
      history.go(-steps);
      return;
    }
    if (at > want) at = floor = want;
    history.replaceState(entry(at), '');
  }

  function settled() {
    clearTimeout(waiting);
    waiting = null;
    sync();
  }

  function popped(state) {
    if (waiting) {
      settled();
      return;
    }
    const to = state?.pf ?? floor;
    if (to < level()) {
      at = to;
      for (let n = level() - to; n > 0; n--) nav.back();
    } else {
      // Forward into something already closed: there is nothing to reopen, so stay put.
      at = level();
      history.replaceState(entry(at), '');
    }
  }

  return { sync, popped };
}
