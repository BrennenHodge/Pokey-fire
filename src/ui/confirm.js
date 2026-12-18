import React, { useEffect, useId, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useLayer } from '../nav';
import { radius, space, type } from '../theme';
import { Appear } from './Appear';
import { Button } from './controls';
import { behind, fill } from './platform';
import { useFocusIn } from './useFocusIn';
import { useStyles } from './useStyles';

const styles = (c) => ({
  scrim: { ...fill, backgroundColor: c.scrim, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  dialog: { width: '100%', maxWidth: 400, backgroundColor: c.raised, borderRadius: radius.xl, padding: space.xl, boxShadow: c.lift },
  title: { ...type.heading, fontSize: 20, lineHeight: 26, color: c.text },
  message: { ...type.body, color: c.muted, marginTop: space.sm },
  buttons: { flexDirection: 'row', gap: space.sm, marginTop: space.xl },
});

let ask = null;

/** Asks a yes/no question: `if (await confirm({ title, message, confirmLabel, danger })) ...` */
export const confirm = (question) => (ask ? ask(question) : Promise.resolve(false));

/** Wraps the app so a question can cover everything in it. */
export function ConfirmHost({ children }) {
  const [open, setOpen] = useState(null);
  const current = useRef(null);
  useEffect(() => {
    ask = (question) =>
      new Promise((resolve) => {
        current.current?.answer(false);
        const next = {
          question,
          answer: (yes) => {
            if (current.current === next) current.current = null;
            setOpen((o) => (o === next ? null : o));
            resolve(yes);
          },
        };
        current.current = next;
        setOpen(next);
      });
    return () => {
      ask = null;
    };
  }, []);
  return (
    <>
      <View style={{ flex: 1 }} {...behind(Boolean(open))}>
        {children}
      </View>
      {open ? <Question {...open.question} answer={open.answer} /> : null}
    </>
  );
}

function Question({ title, message, confirmLabel = 'OK', danger, answer }) {
  const s = useStyles(styles);
  const ref = useRef(null);
  const messageId = useId();
  useLayer(() => answer(false));
  useFocusIn(ref);
  return (
    <Appear kind="fade" style={s.scrim}>
      <View ref={ref} tabIndex={-1} role="alertdialog" aria-modal aria-label={title} aria-describedby={message ? messageId : undefined} style={s.dialog}>
        <Text role="heading" aria-level={1} style={s.title}>
          {title}
        </Text>
        {message ? <Text id={messageId} style={s.message}>{message}</Text> : null}
        <View style={s.buttons}>
          <Button secondary label="Cancel" onPress={() => answer(false)} style={{ flex: 1 }} />
          <Button danger={danger} label={confirmLabel} onPress={() => answer(true)} style={{ flex: 1 }} />
        </View>
      </View>
    </Appear>
  );
}
