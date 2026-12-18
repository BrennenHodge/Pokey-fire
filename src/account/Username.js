import React, { useState } from 'react';
import { account } from '../store';
import { Button, TextField } from '../ui';
import { tidyUsername } from './info';
import { Top } from './SignIn';

export default function Username({ before, onDone }) {
  const [text, setText] = useState(before ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function save() {
    if (busy) return;
    if (text.length < 3) {
      setError('Use at least 3 characters.');
      return;
    }
    setBusy(true);
    try {
      await account.setUsername(text);
      onDone(text);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <>
      <Top title={before ? 'Change your username' : 'Choose a username'}>It’s the name people see when you share your collection.</Top>
      <TextField
        label="Username"
        placeholder="card_collector"
        help="3 to 20 letters, numbers or underscores."
        error={error}
        value={text}
        onChangeText={(next) => {
          setText(tidyUsername(next));
          setError(null);
        }}
        onSubmitEditing={save}
        blurOnSubmit={false}
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        enterKeyHint="done"
        autoFocus
      />
      <Button label={before ? 'Save' : 'Continue'} loading={busy} onPress={save} />
    </>
  );
}
