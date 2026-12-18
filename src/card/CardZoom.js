// The card's picture over the whole screen. Tap anywhere, Back or Escape to close.
import React, { useRef } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLayer } from '../nav';
import HoloCard from '../portfolio/HoloCard';
import { Appear, fill, IconButton, Portal, useFocusIn } from '../ui';

export function CardZoom(props) {
  return (
    <Portal>
      <Open {...props} />
    </Portal>
  );
}

function Open({ view, onClose }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const ref = useRef(null);
  useLayer(onClose);
  useFocusIn(ref);
  const cardWidth = Math.round(Math.min(width - 32, 560, (height - insets.top - insets.bottom - 128) * (63 / 88)));
  return (
    <Appear kind="fade" style={[fill, { backgroundColor: '#08090b' }]}>
      <View ref={ref} tabIndex={-1} role="dialog" aria-modal aria-label={`${view.name}, full screen`} style={{ flex: 1 }}>
        <Pressable style={[fill, { alignItems: 'center', justifyContent: 'center', cursor: 'zoom-out' }]} tabIndex={-1} onPress={onClose}>
          <HoloCard key={view.picture} uri={view.picture} preview={view.preview} width={cardWidth} name={view.name} caption={view.setName} interactive sweep sweepDelay={0.2} eager />
        </Pressable>
        <View style={{ position: 'absolute', top: insets.top + 6, left: insets.left + 4 }}>
          <IconButton icon="close" label="Close picture" color="#ffffff" onPress={onClose} />
        </View>
      </View>
    </Appear>
  );
}
