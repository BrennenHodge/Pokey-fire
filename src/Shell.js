// The frame around every screen: the tabs, the overlay pages stacked on them, and app-wide notices.
import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AccountButton } from './account/AccountButton';
import { watchForUpdate } from './appUpdate';
import { lazyPage, preloadPages } from './lazy';
import { useNav } from './nav';
import { OVERLAYS } from './overlays';
import ScanScreen from './screens/ScanScreen';
import { rescueJson, useStoreStatus } from './store';
import { radius, space, TAB_BAR_HEIGHT, type, useTheme } from './theme';
import { Brand, Button, EmptyState, ErrorBoundary, fill, FullScreen, Icon, IconButton, Layer, saveFile, Spinner, ToastHost, useFocusIn, useOnline, useStyles, useToast, useWide } from './ui';
import { usePageTitle } from './ui/pageTitle';
import { behind } from './ui/platform';

const TABS = [
  { key: 'scan', label: 'Scan', icon: 'scan', Screen: ScanScreen },
  { key: 'collection', label: 'Collection', icon: 'albums', Screen: lazyPage(() => import('./screens/CollectionScreen')) },
  { key: 'search', label: 'Search', icon: 'search', Screen: lazyPage(() => import('./screens/SearchScreen')) },
  { key: 'settings', label: 'Settings', icon: 'settings', Screen: lazyPage(() => import('./screens/SettingsScreen')) },
];

const styles = (c) => ({
  topBar: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg },
  bottomBar: { flexDirection: 'row', borderTopWidth: 1, borderColor: c.line, backgroundColor: c.panel },
  tab: { flex: 1, height: TAB_BAR_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 2 },
  tabIcon: { width: 60, height: 30, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: c.soft },
  tabLabel: { ...type.caption, color: c.muted },
  rail: { width: 216, padding: space.md, gap: space.xs, borderRightWidth: 1, borderColor: c.line, backgroundColor: c.panel },
  railBrand: { paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.lg },
  railTab: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, borderRadius: radius.md },
  railLabel: { ...type.label, color: c.muted },
  strong: { color: c.text, fontWeight: '700' },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 28, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: c.soft },
  offlineText: { ...type.caption, color: c.text },
  banner: { margin: space.lg, marginTop: space.sm, padding: space.lg, gap: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, backgroundColor: c.panel },
  bannerText: { ...type.small, flex: 1, color: c.text },
});

// Hidden tabs stay mounted. On the web `visibility` (unlike `display: none`) also keeps their scroll position.
const hidden = Platform.OS === 'web' ? { visibility: 'hidden' } : { display: 'none' };

/** The Poke Fire app. */
export function AppShell() {
  const { stack } = useNav();
  const { ready, error } = useStoreStatus();
  const wide = useWide();
  useNotices();
  useEffect(() => {
    const timer = setTimeout(preloadPages, 2500);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <Layer covered={stack.length > 0}>
        <Frame wide={wide} />
      </Layer>
      {ready || error ? <Overlays /> : null}
      <ToastHost bottom={wide ? 0 : TAB_BAR_HEIGHT} />
    </>
  );
}

/** The overlay pages that are open, each on its own layer. */
export function Overlays() {
  const { stack } = useNav();
  return stack.map((entry, i) => <Overlay key={entry.id} entry={entry} covered={i < stack.length - 1} />);
}

function Overlay({ entry, covered }) {
  const { close } = useNav();
  const ref = useRef(null);
  useFocusIn(ref);
  const onClose = useCallback(() => close(entry.id), [close, entry.id]);
  const Page = OVERLAYS[entry.name];
  return (
    <View ref={ref} style={fill}>
      <Layer covered={covered}>
        <ErrorBoundary fallback={() => <OverlayProblem onClose={onClose} />}>
          <Suspense fallback={<FullScreen onClose={onClose} />}>
            <Page {...entry.params} onClose={onClose} />
          </Suspense>
        </ErrorBoundary>
      </Layer>
    </View>
  );
}

const OverlayProblem = ({ onClose }) => (
  <FullScreen onClose={onClose}>
    <EmptyState icon="refresh" title="This page stopped working" text="Your cards are safe. Close it and try again." action={<Button label="Close" onPress={onClose} />} />
  </FullScreen>
);

function Frame({ wide }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { tab, setTab, stack } = useNav();
  const { ready, error } = useStoreStatus();
  const online = useOnline();
  // The camera needs all the room there is on a phone held sideways.
  const bare = useWindowDimensions().height < 620 && tab === 'scan' && online;
  const [visited, setVisited] = useState([tab]);
  if (!visited.includes(tab)) setVisited([...visited, tab]);
  usePageTitle(TABS.find((t) => t.key === tab).label);

  return (
    <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column', backgroundColor: c.bg, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
      {wide ? <Tabs rail tab={tab} onChange={setTab} /> : bare ? null : <TopBar />}
      <View role="main" style={{ flex: 1, minHeight: 0 }}>
        <SaveProblem />
        <View style={{ flex: 1 }}>
          {ready || error
            ? TABS.filter((t) => visited.includes(t.key)).map(({ key, label, Screen }) => (
                <View key={key} role="tabpanel" id={`panel-${key}`} aria-label={label} style={[fill, key !== tab && hidden]} {...behind(key !== tab)}>
                  <ErrorBoundary>
                    <Suspense fallback={<Spinner style={{ flex: 1 }} />}>
                      <Screen active={key === tab && !stack.length} />
                    </Suspense>
                  </ErrorBoundary>
                </View>
              ))
            : null}
        </View>
      </View>
      {wide ? null : <Tabs tab={tab} onChange={setTab} />}
    </View>
  );
}

function TopBar() {
  const s = useStyles(styles);
  return (
    <View style={s.topBar}>
      <Brand />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Offline />
        <AccountButton />
      </View>
    </View>
  );
}

function Offline() {
  const s = useStyles(styles);
  const { c } = useTheme();
  const online = useOnline();
  return (
    <View role="status" aria-live="polite">
      {online ? null : (
        <View style={s.offline}>
          <Icon name="cloud-offline-outline" size={16} color={c.text} />
          <Text style={s.offlineText}>Offline</Text>
        </View>
      )}
    </View>
  );
}

/** The bottom bar, or the side rail on wide screens. */
function Tabs({ rail, tab, onChange }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const refs = useRef({});

  // Arrow keys move along the tabs, as screen reader and keyboard users expect.
  function onKeyDown(e) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.nativeEvent?.key ?? e.key];
    if (!step) return;
    const next = TABS[(TABS.findIndex((t) => t.key === tab) + step + TABS.length) % TABS.length].key;
    e.preventDefault();
    onChange(next);
    refs.current[next]?.focus();
  }

  return (
    <View role="tablist" aria-label="Main" aria-orientation={rail ? 'vertical' : 'horizontal'} onKeyDown={onKeyDown} style={rail ? s.rail : [s.bottomBar, { paddingBottom: insets.bottom }]}>
      {rail ? (
        <View style={s.railBrand}>
          <Brand size={20} />
        </View>
      ) : null}
      {TABS.map(({ key, label, icon }) => {
        const on = key === tab;
        const glyph = <Icon name={on ? icon : `${icon}-outline`} size={rail ? 22 : 23} color={on ? c.text : c.muted} />;
        return (
          <Pressable
            key={key}
            ref={(node) => {
              refs.current[key] = node;
            }}
            role="tab"
            aria-selected={on}
            aria-label={label}
            aria-controls={on ? `panel-${key}` : undefined}
            dataSet={{ inset: '' }}
            tabIndex={on ? 0 : -1}
            onPress={() => onChange(key)}
            style={rail ? [s.railTab, on && s.on] : s.tab}
          >
            {rail ? glyph : <View style={[s.tabIcon, on && s.on]}>{glyph}</View>}
            <Text style={[rail ? s.railLabel : s.tabLabel, on && s.strong]}>{label}</Text>
          </Pressable>
        );
      })}
      {rail ? (
        <View style={{ marginTop: 'auto', alignItems: 'flex-start', gap: space.sm, padding: space.sm }}>
          <Offline />
          <AccountButton wide />
        </View>
      ) : null}
    </View>
  );
}

/** Says so, plainly, when cards can't be saved. */
function SaveProblem() {
  const s = useStyles(styles);
  const { c } = useTheme();
  const toast = useToast();
  const { error } = useStoreStatus();
  if (!error) return null;
  const save = async () => {
    try {
      await saveFile('poke-fire-cards.json', await rescueJson());
    } catch (err) {
      toast(err.name === 'StoreError' ? err.message : 'The export didn’t work. Try again.', { tone: 'bad' });
    }
  };
  return (
    <View role="alert" style={s.banner}>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <Icon name="warning-outline" size={20} color={c.warn} />
        <Text style={s.bannerText}>{error.message}</Text>
        <IconButton icon="close" label="Dismiss" onPress={error.dismiss} style={{ margin: -space.md }} />
      </View>
      {error.retry ? <Button label="Try again" onPress={error.retry} /> : null}
      <Button secondary label="Export my cards" onPress={save} />
    </View>
  );
}

function useNotices() {
  const toast = useToast();
  const { recovered } = useStoreStatus();
  useEffect(() => watchForUpdate((reload) => toast('A new version is ready.', { sticky: true, action: { label: 'Reload', onPress: reload } })), [toast]);
  useEffect(() => {
    if (recovered) toast(recovered.message);
  }, [recovered, toast]);
}
