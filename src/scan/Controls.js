// The buttons under the tray.
import React from 'react';
import { Pressable, View } from 'react-native';
import { radius, space, useTheme } from '../theme';
import { Icon, useStyles } from '../ui';

export const CONTROLS_HEIGHT = 80;

const styles = (c) => ({
  row: { height: CONTROLS_HEIGHT, width: '100%', maxWidth: 420, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg },
  side: { flex: 1, flexDirection: 'row', gap: space.sm },
  round: { width: 48, height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: c.soft },
  ring: { width: 68, height: 68, borderRadius: 34, borderWidth: 3, borderColor: c.text, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 54, height: 54, borderRadius: 27, backgroundColor: c.accent },
  dotPressed: { backgroundColor: c.accentPressed, transform: [{ scale: 0.92 }] },
  off: { opacity: 0.35 },
});

function Round({ icon, label, on, onPress, ...props }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  return (
    <Pressable role="button" aria-label={label} onPress={onPress} style={(p) => [s.round, (on || p.pressed || p.hovered) && s.on]} {...props}>
      <Icon name={icon} size={26} color={c.text} />
    </Pressable>
  );
}

/** torch: null when there isn't one, otherwise whether it's on. ready: the camera is running. */
export default function Controls({ ready, torch, onShutter, onTorch, onPhotos, onOptions }) {
  const s = useStyles(styles);
  return (
    <View style={s.row}>
      <View style={s.side}>
        <Round icon="images-outline" label="Scan from photos" onPress={onPhotos} />
      </View>
      <Pressable role="button" aria-label="Scan what’s in view" disabled={!ready} onPress={onShutter} style={[s.ring, !ready && s.off]}>
        {({ pressed }) => <View style={[s.dot, pressed && s.dotPressed]} />}
      </Pressable>
      <View style={[s.side, { justifyContent: 'flex-end' }]}>
        {torch == null ? null : <Round icon={torch ? 'flash' : 'flash-outline'} label="Light" on={torch} aria-pressed={torch} onPress={onTorch} />}
        <Round icon="options-outline" label="Scan options" onPress={onOptions} />
      </View>
    </View>
  );
}
