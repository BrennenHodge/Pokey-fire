import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text } from 'react-native';
import { api } from '../api';
import { radius, space, type, useTheme } from '../theme';
import { useStyles } from '../ui';
import { goToGoogle } from './arrival';

const styles = (c) => ({
  button: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md, paddingHorizontal: 20, borderRadius: radius.md, borderWidth: 1, borderColor: c.field, backgroundColor: c.panel },
  pressed: { backgroundColor: c.soft },
  text: { ...type.label, fontSize: 16, color: c.text },
});

const Mark = () => (
  <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

let known; // the client id, once the server has said

/** Continue with Google, where that's set up. `or` goes under it. */
export function GoogleButton({ onError, or }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const [clientId, setClientId] = useState(known ?? null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (known !== undefined) return;
    api.config().then(
      ({ google }) => {
        known = google ?? null;
        setClientId(known);
      },
      () => {},
    );
  }, []);

  // Back from Google without signing in, the browser may show this page just as it was left.
  useEffect(() => {
    const again = () => setBusy(false);
    window.addEventListener('pageshow', again);
    return () => window.removeEventListener('pageshow', again);
  }, []);

  if (!clientId) return null;

  async function go() {
    setBusy(true);
    try {
      await goToGoogle(clientId);
    } catch (e) {
      setBusy(false);
      onError(e.message);
    }
  }

  return (
    <>
      <Pressable role="button" aria-busy={busy} disabled={busy} onPress={go} style={(p) => [s.button, (p.pressed || p.hovered) && s.pressed]}>
        {busy ? <ActivityIndicator size="small" color={c.text} /> : <Mark />}
        <Text style={s.text}>Continue with Google</Text>
      </Pressable>
      {or}
    </>
  );
}
