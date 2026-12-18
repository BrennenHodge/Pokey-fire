import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palettes, space, ThemeContext, type, useTheme } from '../theme';
import { Appear } from './Appear';
import { IconButton } from './controls';
import { paintBrowserBar } from './documentTheme';
import { usePageTitle } from './pageTitle';
import { fill } from './platform';
import { useToastRoom } from './toast';
import { useFocusIn } from './useFocusIn';

const darkTheme = { c: palettes.dark, dark: true };

/**
 * An overlay page. Its content scrolls; pass `scroll={false}` to bring your own list. `footer` stays
 * in view at the bottom, `right` sits at the end of the title bar, and `dark` is dark in both themes.
 * `label` names the page for screen readers when there's no title to show.
 */
export function FullScreen({ dark, ...props }) {
  const theme = useTheme();
  useEffect(() => (dark ? paintBrowserBar(palettes.dark.bg) : undefined), [dark]);
  return (
    <ThemeContext.Provider value={dark ? darkTheme : theme}>
      <Page {...props} />
    </ThemeContext.Provider>
  );
}

function Page({ title, label = title, onClose, children, footer, right, scroll = true, maxWidth = 720 }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const ref = useRef(null);
  const [footerHeight, setFooterHeight] = useState(0);
  useFocusIn(ref);
  usePageTitle(label);
  useToastRoom(footer ? footerHeight : insets.bottom);
  const column = { width: '100%', maxWidth, alignSelf: 'center' };
  const bottom = footer ? 0 : insets.bottom;
  return (
    <Appear style={[fill, { backgroundColor: c.bg, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <View ref={ref} tabIndex={-1} role="dialog" aria-modal aria-label={label} style={{ flex: 1, paddingTop: insets.top }}>
        <View style={[column, { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 56, paddingHorizontal: space.xs }]}>
          <IconButton icon="close" label="Close" onPress={onClose} />
          <Text role="heading" aria-level={1} numberOfLines={1} style={{ ...type.heading, color: c.text, flex: 1 }}>
            {title}
          </Text>
          {right}
        </View>
        {scroll ? (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[column, { flexGrow: 1, gap: space.lg, padding: space.lg, paddingTop: space.sm, paddingBottom: space.xl + bottom }]}>
            {children}
          </ScrollView>
        ) : (
          <View style={[column, { flex: 1, minHeight: 0, paddingBottom: bottom }]}>{children}</View>
        )}
        {footer ? (
          <View style={{ borderTopWidth: 1, borderColor: c.line }} onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}>
            <View style={[column, { gap: space.sm, padding: space.lg, paddingTop: space.md, paddingBottom: Math.max(space.md, insets.bottom) }]}>{footer}</View>
          </View>
        ) : null}
      </View>
    </Appear>
  );
}
