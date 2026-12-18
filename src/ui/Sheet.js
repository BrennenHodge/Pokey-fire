import React, { useRef } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLayer } from '../nav';
import { radius, space, type } from '../theme';
import { Appear } from './Appear';
import { IconButton } from './controls';
import { Portal } from './Layer';
import { fill, useWide } from './platform';
import { useToastRoom } from './toast';
import { useFocusIn } from './useFocusIn';
import { useKeyboardSpace } from './useKeyboardSpace';
import { useStyles } from './useStyles';

const styles = (c) => ({
  scrim: { ...fill, backgroundColor: c.scrim },
  bottom: { flex: 1, justifyContent: 'flex-end' },
  middle: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.xl },
  sheet: { width: '100%', maxHeight: '92%', backgroundColor: c.raised, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, overflow: 'hidden', boxShadow: c.lift },
  dialog: { maxWidth: 480, borderRadius: radius.xl, maxHeight: '88%' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: 20, paddingRight: space.sm, paddingVertical: space.sm },
  title: { ...type.heading, color: c.text, flex: 1 },
  // The room at the top is for the ring around a field in use.
  body: { paddingHorizontal: 20, paddingTop: 2, paddingBottom: 20, gap: space.lg },
  footer: { paddingHorizontal: 20, paddingTop: space.md, borderTopWidth: 1, borderColor: c.line, gap: space.sm },
});

/** A bottom sheet on phones, a dialog on wide screens. Mount it to open it; `footer` stays in view. */
export function Sheet(props) {
  return (
    <Portal>
      <OpenSheet {...props} />
    </Portal>
  );
}

function OpenSheet({ title, onClose, children, footer }) {
  const s = useStyles(styles);
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const keyboard = useKeyboardSpace();
  const ref = useRef(null);
  useLayer(onClose);
  useFocusIn(ref);
  useToastRoom('top');
  const bottom = wide ? 20 : Math.max(20, insets.bottom + 8);
  return (
    <View style={fill}>
      <Appear kind="fade" style={fill}>
        <Pressable style={s.scrim} onPress={onClose} tabIndex={-1} aria-hidden />
      </Appear>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} pointerEvents="box-none" style={[wide ? s.middle : s.bottom, keyboard]}>
        <Appear kind={wide ? 'rise' : 'sheet'} style={[s.sheet, wide && s.dialog]}>
          <View ref={ref} tabIndex={-1} role="dialog" aria-modal aria-label={title} style={{ flexShrink: 1 }}>
            <View style={s.head}>
              <Text role="heading" aria-level={1} style={s.title} numberOfLines={2}>
                {title}
              </Text>
              <IconButton icon="close" label="Close" onPress={onClose} />
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={[s.body, !footer && { paddingBottom: bottom }]}>
              {children}
            </ScrollView>
            {footer ? <View style={[s.footer, { paddingBottom: bottom }]}>{footer}</View> : null}
          </View>
        </Appear>
      </KeyboardAvoidingView>
    </View>
  );
}
