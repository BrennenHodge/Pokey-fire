import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useBilling } from '../billing';
import Intro from '../intro/Intro';
import { lazyPage } from '../lazy';
import { useNav } from '../nav';
import { autoScansLeft, countAutoScan, FREE } from '../pro';
import { buzz, cheer } from '../scan/buzz';
import { askForCamera, cameraAccess, onAccessChange } from '../scan/access';
import CameraMessage from '../scan/CameraMessage';
import CardCamera from '../scan/CardCamera';
import Controls, { CONTROLS_HEIGHT } from '../scan/Controls';
import EntrySheet from '../scan/EntrySheet';
import { NotFoundSheet, QueueSheet, SummarySheet } from '../scan/ListSheets';
import News from '../scan/News';
import OptionsSheet from '../scan/OptionsSheet';
import { readingText } from '../scan/pipeline';
import { recognizer } from '../scan/recognizer';
import { keepUnpriced, prepareRecognizer, retryRecognizer, session, useRecognizer, useScanDownload, useScanOptions, useScanSession } from '../scan/session';
import { shotsFromPhoto } from '../scan/shots';
import { chaChing, ding, shutter } from '../scan/sounds';
import { foreignText, queueCounts, queueOf, trayOf, trayTotals, waitingText } from '../scan/summary';
import Tray, { HEAD_HEIGHT, NOTE_HEIGHT, TRAY_HEIGHT, TrayHead, TrayNote } from '../scan/Tray';
import Viewfinder, { createMarks } from '../scan/Viewfinder';
import { getSetting, useScanQueue, useSetting } from '../store';
import { palettes, space, ThemeContext } from '../theme';
import { Portal, useOnline, useToast, useToastRoom } from '../ui';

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
const FOUND = new Set(['saved', 'choice', 'looked']);
const CHEER_MS = 20_000; // a card found this long after the owner last did something is a queued photo settling: no fanfare
const QUIET_NEWS = new Set(['check', 'saved', 'choice', 'looked', 'again']); // what the outlines already say, when there are several cards

/**
 * 'checking', then 'intro' (first visit), 'on', or what's wrong ('denied', 'missing', 'busy', 'failed', 'unsupported').
 * A returning owner goes straight to the camera, even where the browser will ask them again.
 */
function useCameraState() {
  const [state, setState] = useState('checking');
  const [used, setUsed] = useSetting('seenIntro');
  const usedBefore = useRef(used);

  const start = useCallback(async () => {
    usedBefore.current = true;
    setUsed(true);
    const access = await askForCamera();
    setState(access === 'granted' ? 'on' : access);
  }, [setUsed]);
  useEffect(() => {
    let live = true;
    const decide = (access) => {
      if (!live) return;
      if (!usedBefore.current) setState('intro');
      else if (access === 'denied' || access === 'unsupported') setState(access);
      else if (access === 'granted') setState('on');
      else start();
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

  return { state, start, failed: setState };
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
  const { state, start, failed } = useCameraState();
  const scanner = useRecognizer();
  const [marks] = useState(createMarks);
  const [live, setLive] = useState(null); // { torch } while the camera is running
  const [torch, setTorch] = useState(false);
  const [status, setStatus] = useState('starting'); // a key of STATUS_TEXT (Viewfinder.js)
  const [flashes, setFlashes] = useState(0); // pictures the owner has taken with the button
  const [size, setSize] = useState(null);
  const [sheet, setSheet] = useState(null); // { name, id }
  const heard = useRef(news?.at); // news from before the page opened isn't cheered
  const actedAt = useRef(0); // when the owner last took a picture or answered something here
  const cheeredAt = useRef(0);

  const tray = useMemo(() => trayOf(entries, items), [entries, items]);
  const totals = useMemo(() => trayTotals(tray), [tray]);
  const queue = useMemo(() => queueOf(photos, entries), [photos, entries]);
  const counts = useMemo(() => queueCounts(queue), [queue]);
  const why = waitingText({ limit, online });
  const running = state === 'on' && active;
  const [begun, setBegun] = useState(false); // once it's been on, the camera stays there, resting, behind the other pages
  if (running && !begun) setBegun(true);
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
  useEffect(() => {
    if (running) return;
    setLive(null);
    setTorch(false);
    setStatus('starting');
    setFlashes(0);
  }, [running]);

  // Ready to scan by the time the camera is.
  useEffect(() => {
    if (running || (active && state === 'intro' && !recognizer.download)) prepareRecognizer();
  }, [running, active, state]);

  const inset = side ? { top: 0, right: SIDE, bottom: 0 } : { top: headed ? HEAD_HEIGHT : 0, right: 0, bottom: deck };
  const area = useMemo(() => size && { x: 0, y: inset.top, w: size.width - inset.right, h: size.height - inset.top - inset.bottom }, [size, inset.top, inset.right, inset.bottom]);

  const tell = (message) => toast(message, { tone: 'bad' });
  const attempt = (work) => {
    actedAt.current = Date.now();
    return Promise.resolve(work).catch((e) => tell(e.message));
  };

  function onLive(details) {
    setLive(details);
    setStatus('search');
  }

  // With several cards in view, the outlines say what happened to each; a notice about one of them would only be in the way.
  const crowded = useMemo(() => marks.get().length > 1, [marks, news?.at]);

  // A cash register for what's found; a soft note for a card that's already in the tray.
  useEffect(() => {
    if (!news || news.at === heard.current) return;
    heard.current = news.at;
    if (!active || Date.now() - actedAt.current > CHEER_MS || Date.now() - cheeredAt.current < 400) return;
    cheeredAt.current = Date.now();
    if (FOUND.has(news.kind)) {
      if (options.sound) chaChing();
      cheer();
    } else if (news.kind === 'again' && !crowded) {
      if (options.sound) ding();
      buzz();
    }
  }, [news, active, crowded, options.sound]);

  function onShots(shots) {
    const byHand = !shots[0].auto;
    const fresh = shots.filter((shot) => shot.kind !== 'again');
    // Taken before, but no longer in the tray: the owner took it out, so here it is again.
    const gone = shots.filter((shot) => shot.kind === 'again' && !session.seen(shot));
    if (gone.length) {
      camera.current?.again(gone.map((shot) => shot.ref));
      if (byHand) camera.current?.capture();
    }
    actedAt.current = Date.now();
    if (byHand) {
      if (options.sound) shutter();
      buzz();
      setFlashes((n) => n + 1);
    } else if (fresh.length && billing.on && !billing.pro) {
      const used = countAutoScan(getSetting('autoScans'), Date.now(), fresh.length);
      setAutoUsed(used);
      if (autoScansLeft(used, billing) === 0) {
        toast(`That’s today’s ${FREE.autoScans} hands-free scans. Tap the button to keep scanning.`, { sticky: true, action: { label: 'See Pro', onPress: () => open('pro', { feature: 'autoScan' }) } });
      }
    }
    fresh.forEach((shot) => session.add(shot));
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
    let bad = 0;
    await prepareRecognizer(); // finding every card in a photo takes the scanner
    // One at a time: photos are big, and phones are short of memory.
    for (const asset of picked.assets.slice(0, MOST_PHOTOS)) {
      try {
        const shots = await shotsFromPhoto(asset, { lang: options.lang });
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
    const refs = session.get().entries.find((e) => e.id === id)?.marks ?? [];
    session.discard(id);
    camera.current?.again(refs);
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
  const newsEntry =
    news && !(crowded && QUIET_NEWS.has(news.kind)) && tray.find((e) => e.id === news.id && (news.kind === 'choice' ? e.status === 'saved' : news.kind === 'again' ? e.status === 'saved' || e.status === 'looked' : e.status === news.kind));
  const manual = !hands && (status === 'reading' || status === 'still');
  const shown = !live ? 'starting' : status === 'blind' && scanner.state === 'loading' ? 'loading' : manual ? 'tap' : status;
  const note = {
    ask: { text: `Hands-free scanning is a ${recognizer.download} MB download`, action: ['Get it', () => download.set(true)] },
    getting: { text: `Getting hands-free scanning ready (${recognizer.download} MB)`, action: ['Not now', () => download.set(false)] },
  }[live && download.notice] ?? { text: options.autoAdd ? 'Cards you scan are added to your collection' : 'Adding is off. You’ll just see prices' };

  // The first visit starts with what the app is for.
  if (state === 'intro') {
    return active ? (
      <Portal>
        <Intro onMove={prepareRecognizer} onDone={start} onRestore={items.length ? null : () => open('backup', { restore: true })} />
      </Portal>
    ) : null;
  }
  const problem = state !== 'on' && state !== 'checking' ? state : null;

  const head = headed ? <TrayHead totals={totals} queue={counts} onQueue={() => setSheet({ name: 'queue' })} onDone={tray.length ? () => setSheet({ name: 'summary' }) : null} /> : null;

  return (
    <View style={s.page} onLayout={(e) => setSize(e.nativeEvent.layout)}>
      <ThemeContext.Provider value={DARK}>
        <View style={[s.camera, problem ? inset : { right: inset.right }]}>
          {begun && state === 'on' ? (
            <CardCamera
              ref={camera}
              active={running}
              area={area}
              auto={hands && !sheet}
              foreign={options.lang !== 'en'}
              onShots={onShots}
              onMarks={marks.set}
              onStatus={setStatus}
              onLive={onLive}
              onProblem={failed}
              onLost={() => {
                recognizer.unload();
                prepareRecognizer();
              }}
            />
          ) : null}
          {problem ? <CameraMessage kind={problem} onStart={start} onPhotos={choosePhotos} /> : running ? <Viewfinder area={area} marks={marks} tray={tray} status={shown} progress={scanner.progress} flashes={flashes} covered={Boolean(newsEntry) && !side} /> : null}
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
