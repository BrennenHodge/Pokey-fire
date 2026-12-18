import React, { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { api } from '../api';
import { useNav } from '../nav';
import { account, setSetting, useSetting } from '../store';
import { space, type, useTheme } from '../theme';
import { Button, Spinner, TextField, useStyles } from '../ui';
import { Flame } from '../ui/Flame';
import { GoogleButton } from './GoogleButton';
import { codeDigits, stillWaiting } from './info';

const styles = (c) => ({
  top: { alignItems: 'center', gap: space.sm, paddingTop: space.lg, paddingBottom: space.sm },
  title: { ...type.title, color: c.text, textAlign: 'center' },
  text: { ...type.body, color: c.muted, textAlign: 'center', textWrap: 'balance' },
  small: { ...type.small, color: c.muted, textAlign: 'center', textWrap: 'balance' },
  link: { color: c.accentText, textDecorationLine: 'underline' },
  bad: { ...type.small, color: c.bad, textAlign: 'center' },
  strong: { color: c.text, fontWeight: '600' },
});

export function Top({ title, children }) {
  const s = useStyles(styles);
  return (
    <View style={s.top}>
      <Flame size={44} />
      <Text role="heading" aria-level={2} style={s.title}>
        {title}
      </Text>
      {children ? <Text style={s.text}>{children}</Text> : null}
    </View>
  );
}

function Problem({ children }) {
  const s = useStyles(styles);
  return children ? (
    <Text role="alert" style={s.bad}>
      {children}
    </Text>
  ) : null;
}

/** `coming`: what arrival.web.js found, if they're on their way back from Google or an email. */
export default function SignIn({ coming, onCame, onDone }) {
  const [login, setLogin] = useSetting('login');
  const [error, setError] = useState(coming?.kind === 'problem' ? coming.message : null);

  function back(message) {
    setError(message);
    onCame();
  }
  async function finish(way) {
    const user = await way;
    await setSetting('login', null);
    onDone(user);
  }

  if (coming?.kind === 'google') return <FromGoogle coming={coming} finish={finish} onProblem={back} />;
  if (coming?.kind === 'link') return <FromLink link={coming.link} finish={finish} onProblem={back} />;
  if (stillWaiting(login)) return <Code login={login} finish={finish} onAgain={setLogin} onCancel={() => setLogin(null)} />;
  return <Start error={error} onError={setError} onSent={setLogin} />;
}

function Start({ error, onError, onSent }) {
  const s = useStyles(styles);
  const { open } = useNav();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);

  async function send() {
    if (busy) return;
    onError(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setProblem('Type your email address.');
      return;
    }
    setBusy(true);
    try {
      const { request } = await api.accountEmail(email.trim());
      await onSent({ request, email: email.trim(), at: Date.now() });
    } catch (e) {
      setProblem(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Top title="Sign in or sign up">Your cards stay safe, and you can see them on any phone or computer.</Top>
      <Problem>{error}</Problem>
      <GoogleButton onError={onError} or={<Text style={s.small}>or</Text>} />
      <TextField
        label="Email"
        placeholder="you@example.com"
        error={problem}
        value={email}
        onChangeText={(text) => {
          setEmail(text);
          setProblem(null);
        }}
        onSubmitEditing={send}
        blurOnSubmit={false}
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        enterKeyHint="send"
      />
      <Button label="Email me a sign-in link" loading={busy} onPress={send} />
      <Text style={s.small}>
        By signing in you accept our{' '}
        <Text role="link" style={s.link} onPress={() => open('legal', { page: 'terms' })}>
          Terms
        </Text>{' '}
        and{' '}
        <Text role="link" style={s.link} onPress={() => open('legal', { page: 'privacy' })}>
          Privacy policy
        </Text>
        .
      </Text>
    </>
  );
}

function Code({ login, finish, onAgain, onCancel }) {
  const s = useStyles(styles);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);

  async function check(digits) {
    if (busy || digits.length < 6) return;
    setBusy('code');
    setError(null);
    try {
      await finish(account.withCode(login.request, digits));
    } catch (e) {
      setError(e.message);
      if (e.code === 'wrong-code' || e.code === 'expired') setCode('');
      setBusy(null);
    }
  }

  function change(text) {
    const digits = codeDigits(text);
    setCode(digits);
    setError(null);
    if (digits.length === 6 && digits !== code) check(digits);
  }

  async function again() {
    setBusy('again');
    setError(null);
    setNote(null);
    try {
      const { request } = await api.accountEmail(login.email);
      await onAgain({ request, email: login.email, at: Date.now() });
      setCode('');
      setNote('Sent. Use the newest email.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Top title="Check your email">
        We sent a sign-in link and a code to <Text style={s.strong}>{login.email}</Text>. Tap the link, or type the code here.
      </Top>
      <TextField
        label="6-digit code"
        placeholder="000000"
        help={note ?? 'Not there? Look in your spam folder.'}
        error={error}
        value={code}
        onChangeText={change}
        onSubmitEditing={() => check(code)}
        blurOnSubmit={false}
        inputMode="numeric"
        autoComplete="one-time-code"
        enterKeyHint="go"
        autoFocus
        inputStyle={{ fontSize: 24, letterSpacing: 8, textAlign: 'center' }}
      />
      <Button label="Sign in" loading={busy === 'code'} disabled={code.length < 6} onPress={() => check(code)} />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button secondary label="Send again" loading={busy === 'again'} disabled={busy === 'code'} onPress={again} style={{ flex: 1 }} />
        <Button secondary label="Change email" disabled={busy != null} onPress={onCancel} style={{ flex: 1 }} />
      </View>
    </>
  );
}

function Wait({ label }) {
  const { c } = useTheme();
  return (
    <View role="status" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, minHeight: 240 }}>
      <Spinner />
      <Text style={{ ...type.body, color: c.muted }}>{label}</Text>
    </View>
  );
}

/** Runs something once, when it first appears. */
function useOnce(task) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    task();
  });
}

function FromGoogle({ coming, finish, onProblem }) {
  useOnce(() => finish(account.withGoogle(coming)).catch((e) => onProblem(e.message)));
  return <Wait label="Signing you in" />;
}

// Opening the link doesn't sign in by itself: mail programs open links to check them, and somebody could
// send a link to their own account.
function FromLink({ link, finish, onProblem }) {
  const s = useStyles(styles);
  const [email, setEmail] = useState(null);
  const [busy, setBusy] = useState(false);
  useOnce(() =>
    api.accountLink(link).then(
      (found) => setEmail(found.email),
      (e) => onProblem(e.message),
    ),
  );
  if (!email) return <Wait label="Opening your link" />;

  async function go() {
    setBusy(true);
    await finish(account.withLink(link)).catch((e) => onProblem(e.message));
  }

  return (
    <>
      <Top title="Sign in to Poke Fire">
        You’re signing in as <Text style={s.strong}>{email}</Text>.
      </Top>
      <Button label="Sign in" loading={busy} onPress={go} />
      <Button secondary label="Cancel" disabled={busy} onPress={() => onProblem(null)} />
    </>
  );
}
