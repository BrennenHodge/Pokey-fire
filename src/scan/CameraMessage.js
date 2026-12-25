// What shows in place of the camera when there is none to show.
import React from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { palettes, space, ThemeContext, type } from '../theme';
import { Appear, Button, Icon } from '../ui';
import { openSettings } from './access';

const c = palettes.dark;
const dark = { c, dark: true };

const MESSAGES = {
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
  icon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: c.soft, marginBottom: space.sm },
  title: { ...type.heading, fontSize: 24, lineHeight: 30, color: c.text, textAlign: 'center' },
  text: { ...type.body, color: c.muted, textAlign: 'center', textWrap: 'balance' },
  buttons: { width: '100%', maxWidth: 360, gap: space.sm, marginTop: space.lg },
  note: { ...type.small, color: c.muted, textAlign: 'center', textWrap: 'balance', marginTop: space.xs },
});

/** What's said about a card this device can't recognise. */
export const PRIVACY_NOTE = 'If your phone can’t tell which card it is, the photo goes to our server and an AI service to read it. We don’t keep it.';

/** kind: 'denied' | 'missing' | 'busy' | 'failed' | 'unsupported' */
export default function CameraMessage({ kind, onStart, onPhotos }) {
  const { icon, title, text, action } = MESSAGES[kind];
  const small = useWindowDimensions().height < 600; // no room for the picture
  return (
    <ThemeContext.Provider value={dark}>
      <Appear kind="fade" style={s.page}>
        <ScrollView contentContainerStyle={s.inside}>
          <View style={s.top}>
            {small ? null : (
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
            {kind === 'unsupported' ? <Text style={s.note}>{PRIVACY_NOTE}</Text> : null}
          </View>
        </ScrollView>
      </Appear>
    </ThemeContext.Provider>
  );
}
