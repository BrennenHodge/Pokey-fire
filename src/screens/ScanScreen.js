import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useBilling } from '../billing';
import { lazyPage } from '../lazy';
import { useNav } from '../nav';
import { autoScansLeft, countAutoScan, FREE } from '../pro';
import { buzz, cheer } from '../scan/buzz';
import { Flight } from '../scan/Celebrate';
import { askForCamera, cameraAccess, onAccessChange } from '../scan/access';
import { guideRect } from '../scan/analyze';
import CameraMessage from '../scan/CameraMessage';
import CardCamera from '../scan/CardCamera';
import Controls, { CONTROLS_HEIGHT } from '../scan/Controls';
import EntrySheet from '../scan/EntrySheet';
import { NotFoundSheet, QueueSheet, SummarySheet } from '../scan/ListSheets';
import News from '../scan/News';
import OptionsSheet from '../scan/OptionsSheet';
import { readingText } from '../scan/pipeline';
import { keepUnpriced, prepareRecognizer, retryRecognizer, session, useScanDownload, useScanOptions, useScanSession } from '../scan/session';
import { shotsFromPhoto } from '../scan/shots';
import { chaChing, ding, shutter } from '../scan/sounds';
import { foreignText, queueCounts, queueOf, trayOf, trayTotals, waitingText } from '../scan/summary';
import Tray, { HEAD_HEIGHT, newestPicture, NOTE_HEIGHT, TRAY_HEIGHT, TrayHead, TrayNote } from '../scan/Tray';
import Viewfinder from '../scan/Viewfinder';
import { useScanQueue, useSetting } from '../store';
import { palettes, space, ThemeContext, worthText } from '../theme';
import { useOnline, useToast, useToastRoom } from '../ui';

const CardPicker = lazyPage(() => import('../card/CardPicker'));

// Everything here is laid over the camera, so it's dark whatever the app's theme is.
const DARK = { c: palettes.dark, dark: true };
const GLASS = 'rgba(12,13,16,0.66)';
const SIDE = 320; // width of the column beside the camera, when the phone is held sideways

const s = StyleSheet.create({
  page: { flex: 1, overflow: 'hidden', backgroundColor: '#000000' },
  camera: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  head: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: GLASS },
  deck: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: GLASS },
  column: { position: 'absolute', top: 0, right: 0, bottom: 0, width: SIDE, backgroundColor: palettes.dark.bg },
  news: { position: 'absolute', left: space.sm, right: space.sm, bottom: CONTROLS_HEIGHT, pointerEvents: 'box-none' },
});

const MOST_PHOTOS = 30;
const GOT_IT_MS = 1100; // how long "Got it" stays up after a picture
const FOUND = new Set(['saved', 'choice', 'looked']);
const CHEER_MS = 20_000; // a card found this long after the owner last did something is a queued photo settling: no fanfare
const FOUND_MS = 1300; // how long the tick is up

/**
 * 'checking', then 'primer' (first visit), 'on', or what's wrong ('denied', 'missing', 'busy', 'failed', 'unsupported').
 * A returning owner goes straight to the camera, even where the browser will ask them again.
 */
function useCameraState() {
  const [state, setState] = useState('checking');
  const [used, setUsed] = useSetting('seenIntro');
  const usedBefore = useRef(used);

  const start = useCallback(async () => {
    const access = await askForCamera();
    setState(access === 'granted' ? 'on' : access);
  }, []);
  useEffect(() => {
    let live = true;
    const decide = (access) => {
      if (!live) return;
      if (access === 'denied' || access === 'unsupported') setState(access);
      else if (access === 'granted') setState('on');
      else if (usedBefore.current) start();
      else setState('primer');
    };
    cameraAccess().then(decide, () => decide('unknown'));
    const stop = onAccessChange((access) => {
      if (access === 'granted') setState((s) => (s === 'denied' ? 'on' : s));
    });
    return () => {
      live = false;
      stop();
    };
  }, [start]);

  const started = useCallback(() => {
    usedBefore.current = true;
    setUsed(true);
  }, [setUsed]);
  return { state, start, started, failed: setState };
}

export default function ScanScreen({ active }) {
  const toast = useToast();
  const { open, setTab } = useNav();
  const online = useOnline();
  const [options] = useScanOptions();
  const billing = useBilling();
  const [autoUsed, setAutoUsed] = useSetting('autoScans');
  // Without Pro the camera takes so many pictures by itself each day; after that it's the button.
  const hands = options.autoCapture && autoScansLeft(autoUsed, billing) > 0;
  const { entries, items, news, limit } = useScanSession();
  const photos = useScanQueue();
  const download = useScanDownload();
  const camera = useRef(null);
  const { state, start, started, failed } = useCameraState();
  const [live, setLive] = useState(null); // { torch } while the camera is running
  const [torch, setTorch] = useState(false);
  const [status, setStatus] = useState('starting');
  const [taken, setTaken] = useState(0);
  const [size, setSize] = useState(null);
  const [sheet, setSheet] = useState(null); // { name, id }
  const [gotIt, setGotIt] = useState(false);
  const [flights, setFlights] = useState([]); // photos on their way to the tray: [{ key, uri, from }]
  const [found, setFound] = useState(null); // { key, price } for the card just found
  const heard = useRef(news?.at); // news from before the page opened isn't cheered
  const actedAt = useRef(0); // when the owner last took a picture or answered something here
  const cheeredAt = useRef(0);

  const tray = useMemo(() => trayOf(entries, items), [entries, items]);
  const totals = useMemo(() => trayTotals(tray), [tray]);
  const queue = useMemo(() => queueOf(photos, entries), [photos, entries]);
  const counts = useMemo(() => queueCounts(queue), [queue]);
  const why = waitingText({ limit, online });
  const binder = options.mode === 'binder';
  const running = state === 'on' && active;
  const side = size?.height < 420 && size.width > size.height * 1.3;
  const headed = tray.length > 0 || counts.look + counts.waiting > 0;
  const deck = CONTROLS_HEIGHT + (tray.length ? TRAY_HEIGHT : NOTE_HEIGHT);
  useToastRoom(active ? deck : null, { aboveTabs: true });

  // Photos left over from last time, and whenever the connection comes back.
  useEffect(() => {
    if (!online) return;
    session.drain();
    retryRecognizer();
  }, [online]);

  // A camera that's off has nothing to say, and no light.
  // Nor anything to celebrate when it comes back.
  useEffect(() => {
    if (running) return;
    setLive(null);
    setTorch(false);
    setStatus('starting');
    setTaken(0);
    setFound(null);
    setFlights([]);
  }, [running]);

  const inset = side ? { top: 0, right: SIDE, bottom: 0 } : { top: headed ? HEAD_HEIGHT : 0, right: 0, bottom: deck };
  const guide = useMemo(
    () => size && guideRect(size.width - inset.right, size.height, { share: binder ? 0.94 : 0.8, top: inset.top + space.sm, bottom: inset.bottom + space.xl }),
    [size, binder, inset.top, inset.right, inset.bottom],
  );

  const tell = (message) => toast(message, { tone: 'bad' });
  const attempt = (work) => {
    actedAt.current = Date.now();
    return Promise.resolve(work).catch((e) => tell(e.message));
  };

  function onLive(details) {
    setLive(details);
    setStatus('search');
    started();
    prepareRecognizer();
  }

  // "Got it" stays up long enough to be read: the camera moves on to "Next card" at once.
  useEffect(() => {
    if (!gotIt) return undefined;
    const timer = setTimeout(() => setGotIt(false), GOT_IT_MS);
    return () => clearTimeout(timer);
  }, [gotIt, taken]);

  // A cash register and a tick for each card found; a soft note for one that's already in the tray.
  useEffect(() => {
    if (!news || news.at === heard.current) return;
    heard.current = news.at;
    if (!active || Date.now() - actedAt.current > CHEER_MS || Date.now() - cheeredAt.current < 400) return;
    cheeredAt.current = Date.now();
    if (FOUND.has(news.kind)) {
      const entry = tray.find((e) => e.id === news.id);
      const price = entry && entry.price != null ? worthText(entry.price, entry.estimate) : null;
      if (options.sound) chaChing();
      cheer();
      if (running) setFound({ key: news.at, price });
    } else if (news.kind === 'again') {
      if (options.sound) ding();
      buzz();
    }
  }, [news, active, running, tray, options.sound]);

  useEffect(() => {
    if (!found) return undefined;
    const timer = setTimeout(() => setFound(null), FOUND_MS);
    return () => clearTimeout(timer);
  }, [found]);

  function onShots(shots) {
    if (!shots.length) {
      setStatus('empty');
      return;
    }
    if (binder) setStatus('binder');
    if (shots[0].auto && billing.on && !billing.pro) {
      const used = countAutoScan(autoUsed);
      setAutoUsed(used);
      if (autoScansLeft(used, billing) === 0) {
        toast(`That’s today’s ${FREE.autoScans} hands-free scans. Tap the button to keep scanning.`, { sticky: true, action: { label: 'See Pro', onPress: () => open('pro', { feature: 'autoScan' }) } });
      }
    }
    actedAt.current = Date.now();
    if (options.sound) shutter();
    buzz();
    prepareRecognizer();
    setTaken((n) => n + 1);
    setGotIt(true);
    if (!binder && shots.length === 1 && guide && shots[0].thumb) {
      const flight = { key: `${Date.now()} ${Math.random()}`, uri: shots[0].thumb, from: guide };
      setFlights((now) => [...now.slice(-2), flight]);
      // The last card's notice makes way, so the new photo is seen landing in the tray.
      const shown = session.get().news;
      const last = shown && session.get().entries.find((e) => e.id === shown.id);
      if (last && (last.status === 'saved' || last.status === 'looked')) session.hush();
    }
    shots.forEach((shot) => session.add(shot));
  }

  async function choosePhotos() {
    let picked;
    try {
      picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: MOST_PHOTOS, quality: 1 });
    } catch {
      tell('Those photos couldn’t be opened.');
      return;
    }
    if (picked.canceled) return;
    prepareRecognizer();
    let bad = 0;
    // One at a time: photos are big, and phones are short of memory.
    for (const asset of picked.assets.slice(0, MOST_PHOTOS)) {
      try {
        const shots = await shotsFromPhoto(asset, { binder });
        if (!shots.length) tell('There were no cards in that photo.');
        shots.forEach((shot) => session.add(shot));
      } catch {
        bad++;
      }
    }
    if (bad) tell(bad === 1 ? 'One photo couldn’t be opened. Try a JPEG or PNG.' : `${bad} photos couldn’t be opened. Try JPEG or PNG.`);
  }

  async function toggleTorch() {
    const on = !torch;
    setTorch(on);
    await Promise.resolve(camera.current?.torch(on)).catch(() => setTorch(false));
  }

  async function remove(id) {
    setSheet(null);
    try {
      const restore = await session.remove(id);
      session.hush();
      if (restore) toast('Removed', { action: { label: 'Undo', onPress: () => attempt(restore()) } });
    } catch (e) {
      tell(e.message);
    }
  }

  async function discard(id) {
    const restore = await session.discard(id);
    toast('Photo thrown away', { action: { label: 'Undo', onPress: () => attempt(restore().then(session.drain)) } });
  }

  async function keep(of) {
    setSheet(null);
    try {
      await keepUnpriced(of.id, of.reading);
      toast('Added without a price');
    } catch (e) {
      tell(e.message);
    }
  }

  function retake(id) {
    setSheet(null);
    session.discard(id);
    camera.current?.again?.();
  }

  const openEntry = useCallback((id) => {
    const entry = session.get().entries.find((e) => e.id === id);
    if (!entry) return;
    if (entry.status === 'unsaved') session.retrySave(id);
    else if (entry.status === 'waiting') setSheet({ name: 'queue' });
    else setSheet({ name: { saved: 'entry', looked: 'entry', check: 'pick', none: 'none' }[entry.status], id });
    session.detail(id);
  }, []);

  function finish() {
    setSheet(null);
    session.clear();
  }

  const close = () => setSheet(null);
  const entry = sheet?.id ? tray.find((e) => e.id === sheet.id) : null;
  const queued = sheet?.id && !entry ? queue.find((q) => q.id === sheet.id) : null;
  const picking = sheet?.name === 'pick' ? entry ?? queued : null;
  const unread = sheet?.name === 'none' ? entry ?? (queued && { ...queued, thumb: queued.thumb ?? queued.image }) : null;
  const settled = entry?.status === 'saved' || entry?.status === 'looked';
  const flying = flights.length > 0; // the newest card's notice waits until its photo has landed
  const newsEntry = !flying && news && tray.find((e) => e.id === news.id && (news.kind === 'choice' ? e.status === 'saved' : news.kind === 'again' ? e.status === 'saved' || e.status === 'looked' : e.status === news.kind));
  const missed = (status === 'got' || status === 'next') && (entries[0]?.status === 'none' || entries[0]?.status === 'unsaved');
  const shown = !live ? 'starting' : binder ? (status === 'empty' ? 'empty' : 'binder') : missed ? 'missed' : gotIt ? 'got' : !hands ? 'manual' : status;
  const landing = size && newestPicture(side ? { left: size.width - SIDE, top: size.height - CONTROLS_HEIGHT - TRAY_HEIGHT, width: SIDE } : { left: 0, top: size.height - CONTROLS_HEIGHT - TRAY_HEIGHT, width: size.width });
  const note = {
    ask: { text: 'Faster scanning is a 12 MB download', action: ['Get it', () => download.set(true)] },
    getting: { text: 'Getting faster scanning ready (12 MB)', action: ['Not now', () => download.set(false)] },
  }[live && download.notice] ?? { text: options.autoAdd ? 'Cards you scan are added to your collection' : 'Adding is off. You’ll just see prices' };

  // The first visit has the page to itself, until a photo brings in a card.
  if (state === 'primer' && !tray.length) return <CameraMessage kind="primer" onStart={start} onPhotos={choosePhotos} onRestore={items.length ? null : () => open('backup', { restore: true })} />;
  const problem = state !== 'on' && state !== 'checking' ? state : null;

  const head = headed ? <TrayHead totals={totals} queue={counts} onQueue={() => setSheet({ name: 'queue' })} onDone={tray.length ? () => setSheet({ name: 'summary' }) : null} /> : null;

  return (
    <View style={s.page} onLayout={(e) => setSize(e.nativeEvent.layout)}>
      <ThemeContext.Provider value={DARK}>
        <View style={[s.camera, problem ? inset : { right: inset.right }]}>
          {running ? (
            <CardCamera ref={camera} guide={guide} auto={hands && !sheet} binder={binder} onShots={onShots} onStatus={setStatus} onLive={onLive} onProblem={failed} />
          ) : null}
          {problem ? <CameraMessage kind={problem} onStart={start} onPhotos={choosePhotos} /> : running ? <Viewfinder rect={guide} status={shown} binder={binder} taken={taken} covered={Boolean(newsEntry) && !side} found={found} /> : null}
        </View>

        {side || !head ? null : <View style={s.head}>{head}</View>}
        <View style={side ? s.column : s.deck}>
          {side ? <View style={{ flex: 1 }}>{head}</View> : null}
          {tray.length ? <Tray entries={tray} covered={Boolean(newsEntry)} onOpen={openEntry} /> : <TrayNote {...note} />}
          <Controls ready={Boolean(live)} torch={live?.torch ? torch : null} onShutter={() => camera.current?.capture()} onTorch={toggleTorch} onPhotos={choosePhotos} onOptions={() => setSheet({ name: 'options' })} />
        </View>

        <View style={[s.news, side && { left: 'auto', width: SIDE - space.lg }]} role="status" aria-live="polite">
          {newsEntry ? (
            <News
              key={`${news.id} ${news.at}`}
              entry={newsEntry}
              kind={news.kind}
              waiting={why}
              onUndo={() => attempt(session.undo(newsEntry.id))}
              onAdd={() => attempt(session.keep(newsEntry.id))}
              onAnother={() => attempt(session.another(newsEntry.id))}
              onVariant={(key) => attempt(session.setVariant(newsEntry.id, key))}
              onChoose={(card) => attempt(session.choose(newsEntry.id, card))}
              onKeep={() => keep(newsEntry)}
              onSearch={() => setSheet({ name: 'pick', id: newsEntry.id })}
              onRetake={() => retake(newsEntry.id)}
              onOpen={() => openEntry(newsEntry.id)}
              onClose={session.hush}
            />
          ) : null}
        </View>
        {landing
          ? flights.map((f) => <Flight key={f.key} uri={f.uri} from={f.from} to={landing} onDone={() => setFlights((now) => now.filter((x) => x.key !== f.key))} />)
          : null}
      </ThemeContext.Provider>

      {sheet?.name === 'options' ? <OptionsSheet onClose={close} /> : null}
      {sheet?.name === 'entry' && entry ? (
        <EntrySheet
          entry={entry}
          onClose={close}
          onVariant={(key) => attempt(session.setVariant(entry.id, key))}
          onCopies={(n) => attempt(session.setCopies(entry.id, n))}
          onAdd={() => {
            close();
            attempt(session.keep(entry.id));
          }}
          onWrong={() => setSheet({ name: 'pick', id: entry.id })}
          onCard={() => {
            close();
            open('card', { cardId: entry.card.id, itemId: entry.item?.id });
          }}
          onRemove={() => remove(entry.id)}
        />
      ) : null}
      {unread ? <NotFoundSheet entry={unread} onSearch={() => setSheet({ name: 'pick', id: unread.id })} onRetake={() => retake(unread.id)} onKeep={() => keep(unread)} onClose={close} /> : null}
      {picking ? (
        <Suspense fallback={null}>
          <CardPicker
            title={settled ? 'Which card is it?' : picking.matches?.length ? 'Is it one of these?' : 'Which card is it?'}
            candidates={picking.matches ?? []}
            query={picking.matches?.length ? '' : settled ? entry.name : readingText(picking.reading)}
            lang={picking.reading?.lang ?? picking.lang ?? entry?.item?.lang ?? options.lang}
            onPick={(card) => {
              close();
              attempt(session.choose(picking.id, card));
            }}
            onClose={close}
          />
        </Suspense>
      ) : null}
      {sheet?.name === 'queue' ? (
        <QueueSheet
          queue={queue}
          waiting={why}
          onRetry={online && !(limit?.until > Date.now()) ? session.drain : null}
          onChoose={(q, card) => attempt(session.choose(q.id, card))}
          onSearch={(q) => setSheet({ name: foreignText(q) ? 'none' : 'pick', id: q.id })}
          onDiscard={(q) => discard(q.id)}
          onClose={close}
        />
      ) : null}
      {sheet?.name === 'summary' ? (
        <SummarySheet
          tray={tray}
          totals={totals}
          onOpen={openEntry}
          onCollection={() => {
            finish();
            setTab('collection');
          }}
          onDone={finish}
          onClose={close}
        />
      ) : null}
    </View>
  );
}
