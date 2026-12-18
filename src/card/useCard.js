import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { briefById } from '../catalogue';
import { useOnline } from '../ui';

// Cards looked up since the app opened, so opening one again shows everything at once.
const seen = new Map();

/**
 * A card by id: { card, brief, fresh, error, retry }. `given` is what the caller already had (a Card or a
 * Brief) and `lookUpBrief` asks for the catalogue's entry while the card itself is on its way. `fresh`
 * turns true once the server has answered.
 */
export function useCard(cardId, given, lookUpBrief) {
  const [card, setCard] = useState(() => seen.get(cardId) || (given?.prices ? given : null));
  const [brief, setBrief] = useState(given || null);
  const [fresh, setFresh] = useState(false);
  const [error, setError] = useState(null);
  const [tries, setTries] = useState(0);
  const online = useOnline();

  useEffect(() => {
    if (!cardId) return undefined;
    const stop = new AbortController();
    api.card(cardId, { signal: stop.signal }).then(
      (found) => {
        seen.set(cardId, found);
        setCard(found);
        setFresh(true);
        setError(null);
      },
      (err) => {
        if (!stop.signal.aborted) setError(err);
      },
    );
    return () => stop.abort();
  }, [cardId, tries, online]);

  useEffect(() => {
    if (!cardId || !lookUpBrief || brief) return undefined;
    let live = true;
    briefById(cardId).then(
      (found) => live && setBrief(found),
      () => {}, // the card's own lookup says so if there's a problem
    );
    return () => {
      live = false;
    };
  }, [cardId, lookUpBrief, brief]);

  const retry = useCallback(() => {
    setError(null);
    setTries((n) => n + 1);
  }, []);
  return { card, brief, fresh, error, retry };
}

const histories = new Map();

/** Past prices of one printing: { points, loading, failed }. Only TCGplayer printings have any. */
export function useHistory(cardId, variantKey) {
  const id = cardId && variantKey?.startsWith('tp-') ? `${cardId}~${variantKey}` : null;
  const [state, setState] = useState({ id: null, points: [], failed: false });
  useEffect(() => {
    if (!id || histories.has(id)) return undefined;
    const stop = new AbortController();
    api.history(cardId, variantKey, { signal: stop.signal }).then(
      ({ points }) => {
        histories.set(id, points);
        setState({ id, points, failed: false });
      },
      () => {
        if (!stop.signal.aborted) setState({ id, points: [], failed: true });
      },
    );
    return () => stop.abort();
  }, [id, cardId, variantKey]);
  const points = histories.get(id) ?? (state.id === id ? state.points : []);
  return { points, loading: Boolean(id) && !histories.has(id) && state.id !== id, failed: state.id === id && state.failed };
}
