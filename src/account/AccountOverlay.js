import React, { useEffect, useState } from 'react';
import { account, useAccount } from '../store';
import { FullScreen, useToast } from '../ui';
import { arrival, arrived } from './arrival';
import Profile from './Profile';
import SignIn from './SignIn';
import Username from './Username';

/** Signing in, choosing a username, and the account once that's done. */
export default function AccountOverlay({ onClose }) {
  const toast = useToast();
  const user = useAccount();
  const [coming, setComing] = useState(arrival);
  const [renaming, setRenaming] = useState(false);

  useEffect(() => {
    account.refresh().catch(() => {});
    arrived();
  }, []);

  function signedIn({ username }) {
    if (!username) return; // they choose one here first
    toast(`Signed in as ${username}`);
    onClose();
  }

  function named(username) {
    toast(renaming ? 'Username changed' : `Welcome, ${username}`);
    if (renaming) setRenaming(false);
    else onClose();
  }

  if (!user) {
    return (
      <FullScreen title="" label="Sign in" onClose={onClose} maxWidth={440}>
        <SignIn coming={coming} onCame={() => setComing(null)} onDone={signedIn} />
      </FullScreen>
    );
  }
  if (!user.username || renaming) {
    return (
      <FullScreen title="" label="Username" onClose={renaming ? () => setRenaming(false) : onClose} maxWidth={440}>
        <Username before={user.username} onDone={named} />
      </FullScreen>
    );
  }
  return (
    <FullScreen title="Account" onClose={onClose} maxWidth={560}>
      <Profile user={user} onRename={() => setRenaming(true)} onGone={onClose} />
    </FullScreen>
  );
}
