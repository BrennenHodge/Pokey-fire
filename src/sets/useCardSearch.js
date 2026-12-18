import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { isJapanese } from '../../shared/search.js';
import { api } from '../api';
import { useCatalogue } from '../catalogue';
import { allCards, filterCount, NO_FILTERS } from './filters';
import { cardAt, findCards } from './find';
import { useNarrowed, useOwnedPositions } from './useNarrowed';

const PAGE = 60;
const TYPING_MS = 250;
const NONE = [];
const NOBODY = new Map();

/** The server's answer, for when the catalogue isn't on the device. */
function useServerSearch(text, lang, enabled) {
  const wanted = enabled && text.length >= 2 ? `${lang}|${text}` : null;
  const [answer, setAnswer] = useState({ wanted: null });
  const [tries, setTries] = useState(0);
  const loadingMore = useRef(null);

  useEffect(() => {
    if (!wanted) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.search(text, { lang, signal: controller.signal }).then(
        ({ results, total }) => setAnswer({ wanted, results, total }),
        (err) => err.name !== 'AbortError' && setAnswer({ wanted, error: err.message }),
      );
    }, TYPING_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
      loadingMore.current?.abort();
      loadingMore.current = null;
    };
  }, [wanted, text, lang, tries]);

  const current = answer.wanted === wanted ? answer : { wanted };
  const more = useCallback(() => {
    if (!current.results || current.results.length >= current.total || loadingMore.current) return;
    const controller = new AbortController();
    loadingMore.current = controller;
    api
      .search(text, { lang, offset: current.results.length, signal: controller.signal })
      .then(({ results }) => {
        const seen = new Set(current.results.map((r) => r.id));
        setAnswer((a) => (a === current ? { ...a, results: [...a.results, ...results.filter((r) => !seen.has(r.id))], total: results.length ? a.total : a.results.length } : a));
      })
      .catch(() => {}) // scrolling further asks again
      .finally(() => {
        if (loadingMore.current === controller) loadingMore.current = null;
      });
  }, [current, text, lang]);
  const retry = useCallback(() => {
    setAnswer({ wanted: null });
    setTries((n) => n + 1);
  }, []);
  return { ...current, more, retry };
}

/**
 * Cards matching `text`, as it's typed: { text, lang, results, total, loading, error, retry, more, index, matches,
 * owned, tooMany }. They're filtered and sorted (see filters.js); `matches` are the positions before that, and with
 * nothing typed, `browse` makes them every card. `counts` is the Map from ownedCounts.
 * Japanese text searches Japanese cards whatever `lang` says. `more` adds the next page. Runs on the
 * device once the catalogue has loaded, and through the server until then.
 */
export function useCardSearch(typed, chosenLang, { filters = NO_FILTERS, sort, counts = NOBODY, browse = false } = {}) {
  const text = useDeferredValue(typed.trim().slice(0, 100));
  const lang = isJapanese(text) ? 'ja' : chosenLang;
  const { index, catalogue, error: noCatalogue, retry: reload } = useCatalogue(lang);

  const matches = useMemo(() => {
    if (!index) return NONE;
    return text ? findCards(index, text) : browse ? allCards(index) : NONE;
  }, [index, text, browse]);
  const owned = useOwnedPositions(index, counts);
  const narrowed = useNarrowed(index, matches, { filters, sort, owned });
  const { found, tooMany } = narrowed;
  const [page, setPage] = useState({ found: NONE, count: PAGE });
  const count = page.found === found ? page.count : PAGE;
  const onDevice = useMemo(() => (index ? found.slice(0, count).map((i) => cardAt(index, i)) : NONE), [index, found, count]);
  const moreOnDevice = useCallback(() => {
    if (count < found.length) setPage({ found, count: count + PAGE });
  }, [found, count]);

  // The server doesn't filter: that waits for the catalogue.
  const filtered = filterCount(filters) > 0;
  const server = useServerSearch(text, lang, !index && !filtered);
  const common = { text, lang, index, catalogue, matches, owned, tooMany };
  if (index) {
    // Waiting for prices only matters when there's nothing to show without them.
    const failed = filters.prices.length && !tooMany ? narrowed.error : null;
    return { ...common, results: onDevice, total: found.length, loading: narrowed.loading && !found.length, error: failed && !found.length ? failed : null, retry: narrowed.retry, more: moreOnDevice };
  }
  return {
    ...common,
    results: server.results ?? NONE,
    total: server.total ?? 0,
    loading: filtered ? !noCatalogue : text.length >= 2 && !server.results && !server.error,
    error: (filtered ? noCatalogue : server.error) ?? null,
    retry() {
      reload();
      server.retry();
    },
    more: server.more,
  };
}
