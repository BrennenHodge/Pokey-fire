// What shows in place of the camera: the first visit, and when there is no camera to show.
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { palettes, space, ThemeContext, type } from '../theme';
import { Appear, Button, Icon } from '../ui';
import { openSettings } from './access';
import { Corners } from './Viewfinder';

const c = palettes.dark;
const dark = { c, dark: true };

const MESSAGES = {
  primer: { title: 'Scan your cards', text: 'Hold up one card after another. Each is named, priced and added to your collection.', action: 'Turn on camera' },
  denied: {
    icon: 'lock-closed-outline',
    title: 'The camera is blocked',
    text: openSettings ? 'Allow the camera for Poke Fire in your phone’s settings.' : 'Allow the camera for this site in your browser’s settings. The lock or camera icon by the address is the quickest way.',
    action: openSettings ? 'Open settings' : 'Try again',
  },
  missing: { icon: 'camera-outline', title: 'No camera found', text: 'You can still scan cards from photos.', action: 'Try again' },
  busy: { icon: 'camera-outline', title: 'The camera is in use', text: 'Close the app that’s using it, then try again.', action: 'Try again' },
  failed: { icon: 'camera-outline', title: 'The camera didn’t start', text: 'Try again, or scan cards from photos.', action: 'Try again' },
  unsupported: { icon: 'images-outline', title: 'Scan from photos', text: 'This browser can’t show a live camera here, but photos of your cards work just as well.' },
};

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: c.bg },
  inside: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  top: { width: '100%', maxWidth: 360, alignItems: 'center', justifyContent: 'center', gap: space.sm },
  // A little viewfinder with a card in it.
  frame: { width: 132, height: 184, alignItems: 'center', justifyContent: 'center', marginBottom: space.xl },
  card: { width: 108, height: 151, borderRadius: 8, padding: 9, gap: 8, backgroundColor: c.soft },
  art: { height: 62, borderRadius: 4, backgroundColor: c.softPressed },
  line: { height: 7, borderRadius: 4, backgroundColor: c.softPressed },
  icon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: c.soft, marginBottom: space.sm },
  title: { ...type.heading, fontSize: 24, lineHeight: 30, color: c.text, textAlign: 'center' },
  text: { ...type.body, color: c.muted, textAlign: 'center', textWrap: 'balance' },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { ...type.small, fontWeight: '600', color: c.muted },
  buttons: { width: '100%', maxWidth: 360, gap: space.sm, marginTop: space.lg },
  note: { ...type.small, color: c.muted, textAlign: 'center', textWrap: 'balance', marginTop: space.xs },
});

const Drawing = () => (
  <View aria-hidden style={s.frame}>
    <Corners color={c.text} />
    <View style={s.card}>
      <View style={[s.line, { width: '55%' }]} />
      <View style={s.art} />
      <View style={s.line} />
      <View style={[s.line, { width: '80%' }]} />
      <View style={[s.line, { width: '40%' }]} />
    </View>
  </View>
);

/** kind: 'primer' | 'denied' | 'missing' | 'busy' | 'failed' | 'unsupported' */
export default function CameraMessage({ kind, onStart, onPhotos, onRestore }) {
  const { icon, title, text, action } = MESSAGES[kind];
  const small = useWindowDimensions().height < 600; // no room for the drawing
  const primer = kind === 'primer';
  return (
    <ThemeContext.Provider value={dark}>
      <Appear kind="fade" style={s.page}>
        <ScrollView contentContainerStyle={s.inside}>
          <View style={[s.top, primer && { flexGrow: 1 }]}>
            {small ? null : primer ? (
              <Drawing />
            ) : (
              <View style={s.icon}>
                <Icon name={icon} size={32} color={c.text} />
              </View>
            )}
            <Text role="heading" aria-level={1} style={s.title}>
              {title}
            </Text>
            <Text style={s.text}>{text}</Text>
          </View>
          <View style={s.buttons}>
            {action ? <Button label={action} onPress={kind === 'denied' && openSettings ? openSettings : onStart} /> : null}
            <Button secondary={Boolean(action)} label="Choose a photo" onPress={onPhotos} />
            {onRestore ? (
              <Pressable role="button" onPress={onRestore} style={s.link}>
                <Text style={s.linkText}>Restore my cards</Text>
              </Pressable>
            ) : null}
            {primer || kind === 'unsupported' ? (
              <Text style={s.note}>If your phone can’t tell which card it is, the photo goes to our server and an AI service to read it. We don’t keep it.</Text>
            ) : null}
          </View>
        </ScrollView>
      </Appear>
    </ThemeContext.Provider>
  );
}
