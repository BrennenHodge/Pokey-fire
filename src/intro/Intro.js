// What the app is for, in three screens: shown once, on the first visit. Skip and the last button both go to the camera.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useReducedMotion } from '../portfolio/motion';
import { PRIVACY_NOTE } from '../scan/CameraMessage';
import { palettes, radius, space, ThemeContext, type } from '../theme';
import { Brand, Button, fill, useFocusIn } from '../ui';
import { paintBrowserBar } from '../ui/documentTheme';
import { usePageTitle } from '../ui/pageTitle';
import { behind } from '../ui/platform';
import { Collection, ManyCards, OneCard } from './scenes';

const c = palettes.dark;
const dark = { c, dark: true };

const PAGES = [
  { Scene: OneCard, title: 'Scan a card.\nSee what it’s worth.', text: 'Point your camera at a Pokémon card. Its name and price come up by themselves.' },
  { Scene: ManyCards, title: 'Got a pile? Lay them out.', text: 'Every card in view is scanned at once, at any angle. There’s nothing to line up.' },
  { Scene: Collection, title: 'Know what it all adds up to', text: 'Every card you scan is saved and added up. It’s free, and you don’t need an account.' },
];

const s = StyleSheet.create({
  page: { ...fill, backgroundColor: c.bg },
  scene: { overflow: 'hidden', backgroundColor: c.bg },
  top: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, height: 56, pointerEvents: 'box-none' },
  pill: { height: 44, justifyContent: 'center', paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: 'rgba(12,13,16,0.72)' },
  skip: { ...type.label, color: c.text },
  words: { gap: space.sm, paddingHorizontal: space.xl, paddingTop: space.xl },
  title: { ...type.title, color: c.text, textWrap: 'balance' },
  text: { ...type.body, fontSize: 17, color: c.muted, textWrap: 'pretty' },
  note: { ...type.small, color: c.muted, textWrap: 'pretty' },
  foot: { gap: space.lg, paddingHorizontal: space.xl, paddingTop: space.lg },
  dots: { flexDirection: 'row', gap: space.sm },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.field },
  dotOn: { width: 24, backgroundColor: c.text },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { ...type.label, color: c.accentText },
});

/** onMove: the visitor is reading on, so get ready. onDone: to the camera. onRestore: null when there's nothing to restore. */
export default function Intro({ onMove, onDone, onRestore }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const scroller = useRef(null);
  const box = useRef(null);
  const [x] = useState(() => new Animated.Value(0));
  const [page, setPage] = useState(0);
  const [wordsHeight, setWordsHeight] = useState({});
  const [footHeight, setFootHeight] = useState(0);
  const beside = width > height * 1.05; // the words go beside the picture
  const last = page === PAGES.length - 1;
  useFocusIn(box);
  usePageTitle('Welcome');
  useEffect(() => paintBrowserBar(c.bg), []);

  // The page stays put when the window changes size, or the phone is turned.
  useEffect(() => {
    scroller.current?.scrollTo({ x: page * width, animated: false });
  }, [width]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (to) => {
    onMove?.();
    scroller.current?.scrollTo({ x: to * width, animated: !reduced });
    if (reduced) setPage(to);
  };
  const done = () => {
    onMove?.();
    onDone();
  };

  const sceneW = beside ? width / 2 : width;
  // The picture gets the room that the words don't need.
  const sceneHeight = (i) => (beside ? height : Math.max(180, height - (wordsHeight[i] ?? 180) - footHeight));
  const top = insets.top + 56;

  return (
    <ThemeContext.Provider value={dark}>
      <StatusBar style="light" />
      <View ref={box} tabIndex={-1} role="dialog" aria-modal aria-label="Welcome to Poke Fire" style={s.page}>
        <Animated.ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          bounces={false}
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], {
            useNativeDriver: Platform.OS !== 'web',
            listener: ({ nativeEvent }) => {
              const at = Math.max(0, Math.min(PAGES.length - 1, Math.round(nativeEvent.contentOffset.x / width)));
              if (at === page) return;
              setPage(at);
              onMove?.();
            },
          })}
          style={{ flex: 1 }}
        >
          {PAGES.map(({ Scene, title, text }, i) => {
            const sceneH = sceneHeight(i);
            const slide = (d) => ({ transform: [{ translateX: reduced ? 0 : x.interpolate({ inputRange: [(i - 1) * width, i * width, (i + 1) * width], outputRange: [d, 0, -d] }) }] });
            return (
              <View key={title} style={{ width, flexDirection: beside ? 'row' : 'column' }} {...behind(i !== page)}>
                <View aria-hidden style={[s.scene, { width: sceneW, height: sceneH }]}>
                  <Scene w={sceneW} h={sceneH} top={top} slide={slide} />
                </View>
                <View style={beside ? { flex: 1, justifyContent: 'center', paddingBottom: footHeight } : null}>
                  <View onLayout={({ nativeEvent }) => setWordsHeight((all) => ({ ...all, [i]: Math.ceil(nativeEvent.layout.height) }))} style={[s.words, beside && { maxWidth: 520 }]}>
                    <Text role="heading" aria-level={1} style={s.title}>
                      {title}
                    </Text>
                    <Text style={s.text}>{text}</Text>
                    {i === PAGES.length - 1 ? <Text style={s.note}>{PRIVACY_NOTE}</Text> : null}
                    {i === PAGES.length - 1 && onRestore ? (
                      <Pressable role="button" onPress={onRestore} style={s.link}>
                        <Text style={s.linkText}>Restore my cards</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              </View>
            );
          })}
        </Animated.ScrollView>

        <View onLayout={({ nativeEvent }) => setFootHeight(Math.ceil(nativeEvent.layout.height))} style={[s.foot, { paddingBottom: insets.bottom + space.xl }, beside && { position: 'absolute', bottom: 0, left: width / 2, width: Math.min(520, width / 2) }]}>
          <View role="img" aria-label={`Page ${page + 1} of ${PAGES.length}`} style={s.dots}>
            {PAGES.map(({ title }, i) => (
              <View key={title} style={[s.dot, i === page && s.dotOn]} />
            ))}
          </View>
          <Button label={last ? 'Scan my first card' : 'Next'} onPress={last ? done : () => go(page + 1)} />
        </View>

        <View style={[s.top, { top: insets.top }]}>
          <View style={[s.pill, { paddingLeft: space.md }]}>
            <Brand size={17} />
          </View>
          {last ? null : (
            <Pressable role="button" onPress={done} style={s.pill}>
              <Text style={s.skip}>Skip</Text>
            </Pressable>
          )}
        </View>
      </View>
    </ThemeContext.Provider>
  );
}
