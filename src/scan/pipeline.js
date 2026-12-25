// A scanning session: takes pictures of cards, works out which cards they are and saves them.
// Knows nothing about screens or cameras (session.js connects it to the app), so it can be tested.
//
// An entry is one card in the tray:
//   { id, scans, marks, thumb, status, at, card, variant (key), itemId, copies, choice, busy, matches, reading, reason, queueId }
//   status 'working'  being identified
//          'saved'    in the collection, as part of the item `itemId`
//          'looked'   only looked up, because adding is off
//          'check'    one of `matches`, and the owner has to say which
//          'none'     not recognised
//          'waiting'  no connection, or out of scans: the photo is kept and tried again later
//          'unsaved'  identified, but the device wouldn't save it
//   choice: its printings differ in price and nobody has said which it is. busy: being changed to another card.
//   scans: names for the pictures it's from, which it keeps whatever becomes of it.
//   marks: what the live camera calls the cards it's from (`ref` in live.js), so that it can say what they are on the picture.
// Photos the server is asked about, that are waiting, or that need the owner are also in scanQueue, so they survive
// closing the app.
import { defaultVariant, needsChoice } from '../../shared/variants.js';

const AT_ONCE = 2;
const RETRY_MS = [15_000, 30_000, 60_000, 180_000, 300_000];
const OFF_MS = 600_000; // how long to leave it when the server doesn't say
const CARD_MS = 8000;
const LIMITS = new Set(['too-fast', 'device-limit', 'daily-limit', 'off']);
const MAX_MATCHES = 5;

/** The printing a card is saved as. finish: one the owner has locked for the whole batch, or 'auto'. */
export function pickVariant(card, finish = 'auto') {
  const pick = (variants) => ({ key: defaultVariant(variants, card.suggestedVariant)?.key ?? null, choice: needsChoice(variants) });
  const variants = card.prices?.variants || [];
  const locked = pick(variants.filter((v) => v.finish === finish));
  return locked.key ? locked : pick(variants);
}

/** "Charizard 4/102", to search with. */
export function readingText(reading) {
  if (!reading?.name && !reading?.number) return '';
  const number = reading.number ? `${reading.number}${reading.setTotal ? `/${reading.setTotal}` : ''}` : '';
  return [reading.name, number].filter(Boolean).join(' ');
}

const least = (card) => ({ ...card, matchScore: undefined });

/** Entries for the same thing become one, where the newer was. `keep`: the id of the one to go on with, usually the older. */
function stack(entries, keep) {
  const places = new Map();
  const out = [];
  for (const entry of entries) {
    // A card whose printing isn't known keeps a tile to itself, so that it can be asked about by itself.
    const key = entry.choice || entry.busy ? null : { saved: entry.itemId, looked: `${entry.card?.id} ${entry.variant}` }[entry.status];
    const place = key ? places.get(key) : undefined;
    if (place === undefined) {
      if (key) places.set(key, out.length);
      out.push(entry);
    } else {
      const other = out[place];
      out[place] = { ...(other.id === keep ? other : entry), at: other.at, copies: other.copies + entry.copies, scans: [...other.scans, ...entry.scans], marks: [...new Set([...(other.marks ?? []), ...(entry.marks ?? [])])] };
    }
  }
  return out;
}

const cardOf = ({ cardId, lang, name, number, setId, setName, setTotal, rarity, image }) => ({ id: cardId, lang, name, number, setId, setName, setTotal, rarity, image });

/**
 * recognizer, api, collection, scanQueue: as in the app. options(): the owner's scan settings.
 * briefById(id): a card from the catalogue on this device, or null. exclusive(name, task): runs it unless another tab
 * is running one of that name.
 */
export function createPipeline({ recognizer, api, collection, scanQueue, options, briefById = async () => null, exclusive = (name, task) => task(), isOnline = () => true, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)), onSaved = () => {} }) {
  // items: the collection that entries are up to date with. last: the cards in the tray before this one.
  let state = { entries: [], items: [], news: null, limit: null, last: [] };
  const listeners = new Set();
  let owned = new Map(); // the collection: item id -> item
  const started = now().toString(36);
  let nextId = 1;
  const naming = () => {
    const id = `s${nextId++}`;
    return { id, scans: [`${started}-${id}`] };
  };

  function set(patch) {
    state = { ...state, ...patch };
    listeners.forEach((fn) => fn());
  }
  const find = (id) => state.entries.find((e) => e.id === id);
  const patched = (id, patch) => state.entries.map((e) => (e.id === id ? { ...e, ...patch } : e));
  const update = (id, patch) => set({ entries: patched(id, patch) });
  const drop = (id) => set({ entries: state.entries.filter((e) => e.id !== id), news: state.news?.id === id ? null : state.news });
  const announce = (id, kind) => set({ news: { id, kind, at: now() } });
  const settled = (entry) => entry?.status === 'saved' || entry?.status === 'looked';
  /** Still waiting to hear what it is, and the owner hasn't said. */
  const open = (id) => {
    const entry = find(id);
    return entry?.status === 'working' && !entry.chosen;
  };

  // Changes to the collection take turns, so that a second tap starts from what the first one did.
  let last = Promise.resolve();
  let changing = false;
  function inTurn(task) {
    const result = last.then(async () => {
      changing = true;
      try {
        return await task();
      } finally {
        changing = false;
      }
    });
    last = result.catch(() => {});
    return result;
  }

  // ---- Photos kept for later ----

  const keep = async (id, image, lang, patch) => {
    try {
      const before = find(id)?.queueId;
      const kept = before ?? (await scanQueue.add({ image, lang }));
      const entry = find(id);
      if (!entry || settled(entry)) {
        if (!before) await scanQueue.remove(kept); // it was dealt with meanwhile
        return;
      }
      if (!before) update(id, { queueId: kept });
      await scanQueue.update(kept, patch);
    } catch {
      // It stays in the tray; it just won't survive closing the app.
    }
  };
  const forget = (queueId) => (queueId ? scanQueue.remove(queueId).catch(() => {}) : null);
  function dismiss(id) {
    const { queueId } = find(id) ?? {};
    drop(id);
    return forget(queueId);
  }

  // ---- Asking the server, a couple of cards at a time ----

  let running = 0;
  const line = [];
  function release() {
    running--;
    line.shift()?.();
  }
  async function turn() {
    if (running >= AT_ONCE) await new Promise((resolve) => line.push(resolve));
    running++;
  }

  let tries = 0;
  let later = null;
  function tryLater(ms) {
    clearTimeout(later);
    later = setTimeout(drain, ms);
    later.unref?.();
  }

  const limited = () => Boolean(state.limit && state.limit.until > now());

  /** -> { result } or { problem }: 'soon' (it will be asked again in a moment), 'later' or 'failed'. */
  async function ask(image, { lang, candidates }) {
    await turn();
    try {
      for (let attempt = 1; ; attempt++) {
        if (limited()) return { problem: state.limit.code === 'too-fast' ? 'soon' : 'later' };
        if (!isOnline()) return { problem: 'later' };
        try {
          const result = await api.identify(image, { lang, candidates });
          tries = 0;
          if (state.limit) set({ limit: null });
          return { result };
        } catch (err) {
          if (LIMITS.has(err.code)) {
            const ms = Math.min(err.retryAfter ? err.retryAfter * 1000 : OFF_MS, 48 * 3_600_000);
            set({ limit: { code: err.code, until: now() + ms } });
            tryLater(ms + 1000);
            return { problem: err.code === 'too-fast' ? 'soon' : 'later' };
          }
          if (err.code === 'bad-image') return { problem: 'failed' };
          if (err.code !== 'reader-failed') {
            tryLater(RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
            return { problem: 'later' };
          }
          if (attempt >= 2) return { problem: 'failed' };
          await wait(1200);
        }
      }
    } finally {
      release();
    }
  }

  /** The full card with its prices; without a connection, what the catalogue on this device knows. Null if neither has it. */
  async function lookUp(cardId) {
    try {
      return await api.card(cardId, { quick: true, timeout: CARD_MS });
    } catch {
      return briefById(cardId).catch(() => null);
    }
  }
  const briefs = async (ids) => (await Promise.all(ids.map((id) => briefById(id).catch(() => null)))).filter(Boolean);

  async function recognise(image, lang) {
    if (lang !== 'en' || !recognizer.ready) return null;
    try {
      return await recognizer.identify(image);
    } catch {
      return null;
    }
  }

  // ---- From photo to card ----

  async function identify(id, image, how) {
    try {
      await workOut(id, image, how);
    } catch {
      if (!open(id)) return;
      update(id, { status: 'none', reason: 'unreadable', matches: [] });
      announce(id, 'none');
    }
  }

  /** known: what this device has already made of it. again: it's been tried before, so it's in the queue, and ours alone. */
  async function workOut(id, photo, { lang, known, again = false }) {
    // The picture isn't needed for a card that's known already, and may not be ready.
    const local = known && lang === 'en' ? known : await recognise(await photo, lang);
    if (!open(id)) return;
    if (local?.status === 'sure') {
      const card = await lookUp(local.best.cardId);
      if (card) {
        await conclude(id, null, lang, { status: 'sure', matches: [card] });
        return;
      }
    }
    const image = await photo;
    if (!open(id)) return;
    if (again) {
      await askAbout(id, image, { lang, again, local });
      return;
    }
    // The answer may take a while, and the app may be closed before it comes.
    await keep(id, image, lang, { thumb: find(id)?.thumb });
    if (!open(id)) return;
    const { queueId } = find(id);
    let mine = !queueId;
    const askNow = () => {
      mine = true;
      return askAbout(id, image, { lang, again, local });
    };
    await (queueId ? exclusive(queueId, askNow) : askNow());
    if (!mine) drop(id); // another tab has picked it up
  }

  async function askAbout(id, image, { lang, again, local }) {
    const guesses = local?.candidates?.map((c) => c.cardId) ?? [];
    const { result, problem } = await ask(image, { lang, candidates: guesses.length ? guesses : undefined });
    if (!open(id)) return;
    if (result && (result.status !== 'none' || result.reason === 'not-a-card')) {
      await conclude(id, image, lang, result);
    } else if (problem === 'soon') {
      waitFor(id, again);
    } else {
      // This device only knows English cards, so it has nothing to say about one that isn't.
      const english = result?.reading?.lang ? result.reading.lang === 'en' : Boolean(local?.english);
      const matches = english ? await briefs(guesses) : [];
      if (!open(id)) return;
      if (matches.length) await conclude(id, image, lang, { ...result, status: 'check', matches });
      else if (problem === 'later') waitFor(id, again);
      else await conclude(id, image, lang, result ?? { status: 'none', reason: 'unreadable' });
    }
  }

  function waitFor(id, again) {
    update(id, { status: 'waiting' });
    if (!again) announce(id, 'waiting');
  }

  async function conclude(id, image, lang, { status, reason = null, reading = null, matches = [] }) {
    if (!open(id)) return;
    if (status === 'sure' && matches.length) {
      await inTurn(async () => {
        if (!open(id)) return;
        const same = repeated(id, matches[0]);
        if (same) {
          await dismiss(id);
          announce(same, 'again');
        } else await settle(id, matches[0]);
      });
      return;
    }
    const found = matches.length ? { status: 'check', reason, reading, matches: matches.slice(0, MAX_MATCHES).map(least) } : { status: 'none', reason, reading, matches: [] };
    const { thumb } = find(id);
    update(id, found);
    announce(id, found.status);
    await keep(id, image, lang, { ...found, thumb });
  }

  // Looking away from a card and back again takes another picture of it. Only the owner can say that it's another copy.
  const shots = []; // the pictures taken, in order: { id, auto, cardId, as (the entry it became) }

  function repeated(id, card) {
    const i = shots.findIndex((s) => s.id === id);
    if (i < 0) return null;
    const neighbours = [shots[i].auto && shots[i - 1], shots[i + 1]?.auto && shots[i + 1]];
    const same = neighbours.find((s) => s && s.cardId === card.id && find(s.as));
    if (!same) return null;
    Object.assign(shots[i], { cardId: same.cardId, as: same.as });
    return same.as;
  }

  /** The entry a card ended up in, which may be an older one for the same card. */
  function settledAs(id, matches) {
    const as = find(id)?.id ?? state.entries.find(matches)?.id ?? null;
    for (const shot of shots) if (shot.as === id) shot.as = as;
    return as;
  }

  /** Adds an entry's card to the collection, or only looks it up. key: its printing, if the owner chose one. */
  function settle(id, card, key) {
    const shot = shots.find((s) => s.id === id);
    if (shot) Object.assign(shot, { cardId: card.id, as: id });
    return options().autoAdd === false ? look(id, card, key) : save(id, card, key);
  }

  async function look(id, card, key) {
    const { queueId } = find(id);
    const { key: usual, choice } = pickVariant(card, options().finish);
    const variant = key ?? usual;
    const looked = { status: 'looked', card, variant, choice: !key && choice, copies: 1, matches: null, queueId: null, at: now() };
    set({ entries: stack(patched(id, looked)) });
    announce(settledAs(id, (e) => e.status === 'looked' && e.card.id === card.id && e.variant === variant), 'looked');
    onSaved();
    await forget(queueId);
  }

  async function save(id, card, key) {
    const entry = find(id);
    if (!entry) return;
    const { key: usual, choice: unsaid } = pickVariant(card, options().finish);
    const variant = key ?? usual;
    const choice = !key && unsaid;
    const copies = entry.copies || 1;
    let added;
    try {
      added = await collection.addCard(card, variant, { quantity: copies, needsCheck: choice || !card.prices });
    } catch (err) {
      update(id, { status: 'unsaved', card, key, message: err.message });
      announce(id, 'unsaved');
      return;
    }
    const { itemId } = added;
    if (!find(id)) {
      // Taken out of the tray in the meantime.
      await added.undo().catch(() => {});
      return;
    }
    const { queueId } = find(id);
    set({ entries: stack(patched(id, { status: 'saved', card, variant, itemId, copies, choice, matches: null, queueId: null, at: now() })) });
    announce(settledAs(id, (e) => e.status === 'saved' && e.itemId === itemId && !e.choice), choice ? 'choice' : 'saved');
    onSaved();
    await forget(queueId);
    if (choice || !card.prices) await doubt(itemId);
  }

  // ---- Cards in the collection that nobody has said the printing of ----

  const doubted = new Set(); // items this session marked

  async function doubt(itemId) {
    doubted.add(itemId);
    const item = owned.get(itemId);
    if (item && !item.needsCheck) await collection.updateItem(itemId, { needsCheck: true }).catch(() => {});
  }

  /** Clears the mark, unless another copy is still in doubt. said: the owner has just said what it is. */
  async function trust(itemId, said) {
    if (!(said || doubted.has(itemId)) || state.entries.some((e) => e.status === 'saved' && e.itemId === itemId && e.choice)) return;
    doubted.delete(itemId);
    if (owned.get(itemId)?.needsCheck) await collection.updateItem(itemId, { needsCheck: false }).catch(() => {});
  }

  // ---- Changing what's in the tray. All of these run in turn. ----

  /** How many of an entry's copies are still in the collection. */
  const copiesOf = (entry) => Math.min(entry.copies, owned.get(entry.itemId)?.quantity ?? 0);

  /** Turns an entry's copies into another card or printing. Resolves to the item they're part of now. */
  async function move(entry, card, variant) {
    const item = owned.get(entry.itemId);
    const copies = copiesOf(entry);
    if (!copies) throw new Error('That card isn’t in your collection any more.');
    if (item.quantity === copies) return (await collection.replaceCard(item.id, card, variant)).itemId;
    const added = await collection.addCard(card, variant, { quantity: copies });
    if (added.itemId === item.id) await added.undo();
    else await collection.setQuantity(item.id, item.quantity - copies);
    return added.itemId;
  }

  /** Makes an entry another card or printing. key: the printing, if the owner chose one. */
  async function swap(id, card, key) {
    const entry = find(id);
    if (!entry) return;
    const { key: usual, choice: unsaid } = pickVariant(card, options().finish);
    const variant = key ?? usual;
    const choice = !key && unsaid;
    const from = entry.itemId;
    const same = entry.card.id === card.id && entry.variant === variant;
    try {
      const itemId = entry.status !== 'saved' || same ? from : await move(entry, card, variant);
      set({ entries: stack(patched(id, { card, variant, itemId, choice, busy: false }), id) });
      for (const shot of shots) if (shot.as === id) shot.cardId = card.id;
      if (entry.status !== 'saved') return;
      if (choice) await doubt(itemId);
      else await trust(itemId, true);
      if (itemId !== from) await trust(from);
    } finally {
      if (find(id)?.busy) update(id, { busy: false });
    }
  }

  async function setCopies(id, copies) {
    const entry = find(id);
    if (!entry || copies < 1) return;
    if (entry.status === 'saved') {
      const have = copiesOf(entry);
      if (!have) return;
      await collection.setQuantity(entry.itemId, owned.get(entry.itemId).quantity - have + copies);
    }
    update(id, { copies });
  }

  async function remove(id) {
    const entry = find(id);
    if (!entry) return null;
    const { itemId } = entry;
    const copies = entry.status === 'saved' ? copiesOf(entry) : 0;
    const change = copies ? await collection.setQuantity(itemId, owned.get(itemId).quantity - copies) : null;
    await dismiss(id);
    if (copies) await trust(itemId);
    if (!settled(entry)) return null;
    return () =>
      inTurn(async () => {
        await change?.undo();
        set({ entries: stack([entry, ...state.entries]) });
      });
  }

  /** Cards saved without their details, for want of a connection, get a price and the question that goes with it. */
  async function complete() {
    for (const { id, card } of state.entries.filter((e) => e.status === 'saved' && !e.variant && !e.card.prices)) {
      const full = await api.card(card.id, { timeout: CARD_MS }).catch(() => null);
      if (full) await inTurn(() => (find(id) ? swap(id, full) : null)).catch(() => {});
    }
  }

  /** An entry's card with its prices: one from an earlier run of the app, or from offline, doesn't have them. */
  async function detail(id) {
    const { card } = find(id) ?? {};
    if (!card || card.prices) return;
    const full = await api.card(card.id, { timeout: CARD_MS }).catch(() => null);
    if (full && find(id)?.card.id === full.id) update(id, { card: full });
  }

  function addEntry(thumb, extra) {
    const entry = { ...naming(), thumb, status: 'working', at: now(), copies: 0, ...extra };
    set({ entries: [entry, ...state.entries] });
    return entry.id;
  }

  // ---- Keeping up with changes made elsewhere ----

  /** Call when the collection or the queue changes. items: the collection. */
  function follow(items) {
    const before = owned;
    owned = new Map(items.map((item) => [item.id, item]));
    const queued = new Set(scanQueue.list().map((s) => s.id));
    const left = new Map(); // items that have lost copies: id -> how many are left for older entries
    let changed = false;
    const entries = state.entries.flatMap((entry) => {
      // Another tab has dealt with its photo.
      if (entry.queueId && !queued.has(entry.queueId) && ['waiting', 'check', 'none'].includes(entry.status)) {
        changed = true;
        return [];
      }
      if (entry.status !== 'saved') return [entry];
      const was = before.get(entry.itemId);
      const is = owned.get(entry.itemId);
      // The owner has said, on the card's own page, that it's right.
      if (entry.choice && was?.needsCheck && is && !is.needsCheck) {
        changed = true;
        return [{ ...entry, choice: false }];
      }
      if (!was || changing || (is?.quantity ?? 0) >= was.quantity) return [entry];
      // It's been changed to another printing or card there, which makes it another item.
      const to = is ? null : items.find((i) => i.cardId === was.cardId && i.quantity - (before.get(i.id)?.quantity ?? 0) >= was.quantity) ?? items.find((i) => i.addedAt === was.addedAt && !before.has(i.id));
      if (!to) {
        // Copies have been taken out.
        const here = left.get(was.id) ?? is?.quantity ?? 0;
        const copies = Math.min(entry.copies, here);
        left.set(was.id, here - copies);
        if (copies === entry.copies) return [entry];
        changed = true;
        return copies ? [{ ...entry, copies }] : [];
      }
      changed = true;
      return [{ ...entry, itemId: to.id, variant: to.variant, choice: false, card: to.cardId === entry.card.id ? entry.card : cardOf(to) }];
    });
    if (changed) set({ items, entries: stack(entries), news: entries.some((e) => e.id === state.news?.id) ? state.news : null });
    else if (items !== state.items) set({ items });
  }

  // ---- Photos from earlier ----

  let draining = null;
  async function drainQueue() {
    const waiting = () => scanQueue.list().filter((s) => s.status === 'waiting' && s.image && !state.entries.some((e) => e.queueId === s.id && e.status === 'working'));
    await Promise.all([
      complete(),
      ...waiting().map((scan) =>
        exclusive(scan.id, async () => {
          if (!waiting().some((s) => s.id === scan.id)) return; // another tab got there first
          const entry = state.entries.find((e) => e.queueId === scan.id);
          const id = entry?.id ?? addEntry(scan.thumb ?? scan.image, { queueId: scan.id });
          if (entry) update(id, { status: 'working' });
          await identify(id, scan.image, { lang: scan.lang, again: true });
        }),
      ),
    ]);
  }
  function drain() {
    if (!isOnline() || limited()) return draining ?? Promise.resolve();
    draining ??= drainQueue()
      .catch(() => {})
      .finally(() => {
        draining = null;
      });
    return draining;
  }

  return {
    get: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /**
     * A card: { image (a data URL, or a promise of one), thumb (the same), known: what this device has made of it (a
     * verdict, as in recognizer.web.js), ref: what the live camera calls it, auto: the camera took it by itself, copy: it
     * was seen beside another one like it }. Resolves once it's dealt with.
     */
    async add(shot) {
      const { lang = 'en' } = options();
      const later = typeof shot.thumb?.then === 'function';
      const id = addEntry(later ? null : shot.thumb, shot.ref ? { marks: [shot.ref] } : null);
      if (later) shot.thumb.then((thumb) => find(id) && update(id, { thumb }), () => {});
      // The camera knows by itself when it's looking at a card it was sure of before.
      shots.push({ id, auto: shot.auto && !shot.copy && shot.known?.status !== 'sure', cardId: null, as: null });
      await identify(id, shot.image, { lang, known: shot.known });
    },
    /** The camera is looking at a card it has taken before. False if it isn't in the tray any more. */
    seen({ known, ref }) {
      const entry = state.entries.find((e) => e.marks?.includes(ref)) ?? state.entries.find((e) => settled(e) && e.card.id === known?.best?.cardId);
      if (!entry) return false;
      if (!settled(entry)) return true;
      if (!entry.marks?.includes(ref)) update(entry.id, { marks: [...(entry.marks ?? []), ref] });
      announce(entry.id, 'again');
      return true;
    },
    /** The owner says which card it is: for an entry, or for a photo left from earlier (from scanQueue). */
    async choose(ref, card, key) {
      const entry = find(ref) ?? state.entries.find((e) => e.queueId === ref);
      const scan = scanQueue.list().find((s) => s.id === ref);
      if (!entry && !scan) return;
      const id = entry?.id ?? addEntry(scan.thumb ?? scan.image, { queueId: ref });
      update(id, settled(entry) ? { busy: true } : { status: 'working', chosen: true, card });
      const full = card.prices ? card : ((await lookUp(card.id)) ?? card);
      await inTurn(() => {
        const current = find(id);
        if (!current) return null;
        return settled(current) ? swap(id, full, key) : settle(id, full, key);
      });
    },
    setVariant: (id, key) =>
      inTurn(() => {
        const entry = find(id);
        return entry ? swap(id, entry.card, key) : null;
      }),
    /** How many copies of it were scanned. */
    setCopies: (id, copies) => inTurn(() => setCopies(id, copies)),
    /** One more copy of it, which may be another printing. */
    async another(id) {
      await detail(id);
      const { card, thumb, status } = find(id) ?? {};
      if (!card) return;
      const copy = addEntry(thumb, { card });
      await inTurn(() => (status === 'looked' ? look : save)(copy, card));
    },
    /** Adds a card that was only looked up. */
    keep: (id) =>
      inTurn(() => {
        const entry = find(id);
        return entry?.status === 'looked' ? save(id, entry.card, entry.choice ? undefined : entry.variant) : null;
      }),
    /** Takes back the latest copy of an entry. */
    undo: (id) =>
      inTurn(async () => {
        const entry = find(id);
        if (entry?.copies > 1) await setCopies(id, entry.copies - 1);
        else await remove(id);
      }),
    /** Takes an entry out of the tray, and its copies out of the collection. Resolves to a function that puts it back. */
    remove: (id) => inTurn(() => remove(id)),
    /** Tries again to save a card the device wouldn't. */
    retrySave: (id) =>
      inTurn(() => {
        const entry = find(id);
        if (entry?.status !== 'unsaved') return null;
        update(id, { status: 'working', chosen: true });
        return save(id, entry.card, entry.key);
      }),
    /** Throws a photo away. Resolves to a function that puts it back in the queue. */
    async discard(ref) {
      const entry = find(ref) ?? state.entries.find((e) => e.queueId === ref);
      const queueId = entry?.queueId ?? ref;
      const { id: _id, image, lang, ...rest } = scanQueue.list().find((s) => s.id === queueId) ?? {};
      if (entry) drop(entry.id);
      await forget(queueId);
      return async () => {
        if (image) await scanQueue.update(await scanQueue.add({ image, lang }), rest);
      };
    },
    detail,
    follow,
    hush: () => set({ news: null }),
    drain,
    /** Brings back a session from an earlier run of the app. */
    restore({ entries }) {
      set({ entries: stack([...state.entries, ...entries.map((e) => ({ ...naming(), ...e }))]) });
    },
    /** Ends the session. Cards are already saved; anything still being worked on stays. */
    clear() {
      set({ entries: state.entries.filter((e) => e.status === 'working' || e.status === 'unsaved'), news: null, last: state.entries.filter(settled) });
    },
  };
}
