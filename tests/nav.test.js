import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createNav, navLevel, syncHistory } from '../src/navState.js';

const names = (nav) => nav.getState().stack.map((e) => e.name);

describe('navigation state', () => {
  it('starts on Scan, or on a tab that exists', () => {
    expect(createNav().getState().tab).toBe('scan');
    expect(createNav('search').getState().tab).toBe('search');
    expect(createNav('nonsense').getState().tab).toBe('scan');
  });

  it('opens, replaces and closes overlays', () => {
    const nav = createNav();
    nav.open('card', { cardId: 'a' });
    nav.open('set', { setId: 'b' });
    expect(nav.getState().stack).toMatchObject([{ name: 'card', params: { cardId: 'a' } }, { name: 'set' }]);
    nav.replace('sets');
    expect(names(nav)).toEqual(['card', 'sets']);
    nav.close();
    expect(names(nav)).toEqual(['card']);
    nav.open('legal');
    nav.closeAll();
    expect(names(nav)).toEqual([]);
    nav.close();
    nav.replace('share');
    expect(names(nav)).toEqual(['share']);
  });

  it('closes a given overlay only once, so a double tap on Close leaves the one underneath', () => {
    const nav = createNav();
    nav.open('card');
    nav.open('set');
    const top = nav.getState().stack.at(-1).id;
    nav.close(top);
    nav.close(top);
    expect(names(nav)).toEqual(['card']);
  });

  it('leaves everything open behind when switching tabs', () => {
    const nav = createNav();
    const close = vi.fn();
    nav.open('card');
    nav.addLayer(close);
    nav.setTab('search');
    expect(nav.getState()).toMatchObject({ tab: 'search', stack: [], entries: [] });
    expect(close).toHaveBeenCalledOnce();
    nav.setTab('nonsense');
    expect(nav.getState().tab).toBe('search');
  });

  it('goes back one thing at a time: sheet, overlay, home tab, out', () => {
    const nav = createNav('collection');
    nav.open('card');
    let remove;
    const close = vi.fn(() => remove());
    remove = nav.addLayer(close);
    expect(nav.back()).toBe(true);
    expect(close).toHaveBeenCalledOnce();
    expect(names(nav)).toEqual(['card']);
    expect(nav.back()).toBe(true);
    expect(names(nav)).toEqual([]);
    expect(nav.back()).toBe(true);
    expect(nav.getState().tab).toBe('scan');
    expect(nav.back()).toBe(false);
  });

  it('keeps the same state object until something changes', () => {
    const nav = createNav();
    const before = nav.getState();
    nav.close();
    nav.closeAll();
    nav.setTab('scan');
    expect(nav.getState()).toBe(before);
  });
});

/** A browser history: a list of entries, and go() that reports back later like the real one. */
function fakeHistory() {
  const h = {
    entries: [{ state: null }],
    index: 0,
    get state() {
      return h.entries[h.index].state;
    },
    left: false,
    onpop: () => {},
    pushState(state) {
      h.entries = [...h.entries.slice(0, h.index + 1), { state }];
      h.index += 1;
    },
    replaceState(state) {
      h.entries[h.index] = { state };
    },
    go(n) {
      h.pending = () => {
        h.pending = null;
        if (!h.entries[h.index + n]) {
          h.left = true;
          return;
        }
        h.index += n;
        h.onpop(h.entries[h.index].state);
      };
    },
    settle() {
      while (h.pending) h.pending();
    },
    press(n) {
      h.go(n);
      h.settle();
    },
  };
  return h;
}

describe('browser history', () => {
  let nav;
  let history;
  let sync;
  const start = (tab) => {
    history = fakeHistory();
    connect(createNav(tab));
  };
  const reload = () => connect(createNav(history.state.tab, structuredClone(history.state.pages)));
  const connect = (made) => {
    nav = made;
    const connected = syncHistory(nav, history);
    sync = () => {
      connected.sync();
      history.settle();
    };
    history.onpop = connected.popped;
    history.settle();
  };
  const inStep = () => {
    expect(history.left).toBe(false);
    expect(history.entries[history.index].state.pf).toBe(navLevel(nav.getState()));
  };
  beforeEach(() => start());

  it('closes the top overlay on Back instead of leaving', () => {
    nav.open('card');
    sync();
    nav.open('set');
    sync();
    history.press(-1);
    sync();
    expect(names(nav)).toEqual(['card']);
    inStep();
    history.press(-1);
    sync();
    expect(names(nav)).toEqual([]);
    inStep();
    history.press(-1);
    expect(history.left).toBe(true);
  });

  it('takes back the history entry when an overlay is closed with its button', () => {
    nav.open('card');
    sync();
    nav.close();
    sync();
    expect(history.index).toBe(0);
    inStep();
    history.press(-1);
    expect(history.left).toBe(true);
  });

  it('needs no history change to swap one overlay for another', () => {
    nav.open('spotlight');
    sync();
    nav.close();
    nav.open('card');
    sync();
    expect(history.index).toBe(1);
    history.press(-1);
    sync();
    expect(names(nav)).toEqual([]);
    inStep();
  });

  it('copes with opening something while a close is still on its way', () => {
    nav.open('card');
    sync();
    const { popped, sync: quick } = syncHistory(nav, history);
    history.onpop = popped;
    nav.close();
    quick();
    nav.open('set');
    quick();
    history.settle();
    expect(names(nav)).toEqual(['set']);
    inStep();
  });

  it('returns to the Scan tab before leaving, however many tabs were visited', () => {
    for (const tab of ['collection', 'search', 'settings']) {
      nav.setTab(tab);
      sync();
    }
    history.press(-1);
    sync();
    expect(nav.getState().tab).toBe('scan');
    inStep();
    history.press(-1);
    expect(history.left).toBe(true);
  });

  it('never leaves the app when it was opened straight on another tab', () => {
    start('collection');
    nav.setTab('scan');
    sync();
    inStep();
    nav.open('card');
    sync();
    nav.close();
    sync();
    inStep();
  });

  it('handles a jump back over several entries at once', () => {
    nav.setTab('search');
    sync();
    nav.open('card');
    sync();
    nav.open('set');
    sync();
    history.press(-3);
    sync();
    expect(nav.getState()).toMatchObject({ tab: 'scan', stack: [] });
    inStep();
  });

  it('stays put on Forward', () => {
    nav.open('card');
    sync();
    history.press(-1);
    sync();
    history.press(1);
    sync();
    expect(names(nav)).toEqual([]);
    inStep();
  });

  it('comes back to the same page after a reload, with Back working as before', () => {
    nav.setTab('search');
    sync();
    nav.open('set', { setId: 'a', lang: 'en' });
    sync();
    nav.open('card', { cardId: 'b' });
    sync();
    reload();
    expect(nav.getState()).toMatchObject({ tab: 'search', stack: [{ name: 'set', params: { setId: 'a', lang: 'en' } }, { name: 'card', params: { cardId: 'b' } }] });
    inStep();
    nav.close();
    sync();
    history.press(-1);
    sync();
    expect(names(nav)).toEqual([]);
    inStep();
    history.press(-1);
    sync();
    expect(nav.getState().tab).toBe('scan');
    history.press(-1);
    expect(history.left).toBe(true);
  });

  it('needs no extra Back press when a sheet was open during a reload', () => {
    nav.open('card', { cardId: 'a' });
    sync();
    nav.addLayer(() => {});
    sync();
    reload();
    expect(names(nav)).toEqual(['card']);
    inStep();
    history.press(-1);
    sync();
    expect(names(nav)).toEqual([]);
    inStep();
    history.press(-1);
    expect(history.left).toBe(true);
  });

  it('leaves out of a reload what can’t be opened again', () => {
    nav.open('spotlight', { itemId: 'a', items: [{ id: 'a' }] });
    sync();
    reload();
    expect(names(nav)).toEqual([]);
    inStep();
  });
});
