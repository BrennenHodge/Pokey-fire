import React, { useState } from 'react';
import { useShare } from '../portfolio/shareLink';
import { useSetting } from '../store';
import { Button, Sheet, TextField, useToast } from '../ui';

// What a shared page has room for (the server cuts it there too).
const MAX_NAME = 30;

export default function NameSheet({ onClose }) {
  const toast = useToast();
  const [name, setName] = useSetting('name');
  const [share] = useShare();
  const [text, setText] = useState(name);

  async function save() {
    if (await setName(text.trim().replace(/\s+/g, ' '))) onClose();
    else toast('Your name couldn’t be saved. Try again.', { tone: 'bad' });
  }

  return (
    <Sheet title="Your name for sharing" onClose={onClose} footer={<Button label="Save" onPress={save} />}>
      <TextField
        label="Name"
        placeholder="A collector"
        help={share ? 'Your shared page shows the new name the next time you update it.' : 'Shown on your portfolio if you share it. A nickname is best.'}
        value={text}
        onChangeText={setText}
        onSubmitEditing={save}
        maxLength={MAX_NAME}
        autoComplete="nickname"
        autoCapitalize="words"
        enterKeyHint="done"
        autoFocus
      />
    </Sheet>
  );
}
