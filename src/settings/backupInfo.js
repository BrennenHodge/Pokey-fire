// What to say about the backup, and reading recovery codes as they're typed.
import { plural } from '../portfolio';
import { fromCode } from '../store/recovery';
import { relativeDate } from '../theme';

const MINUTE = 60_000;

/** "just now", "2 minutes ago", "3 hours ago", then the day. */
export function timeAgo(at, now = Date.now()) {
  const minutes = Math.floor((now - at) / MINUTE);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${plural(minutes, 'minute')} ago`;
  if (minutes < 12 * 60) return `${plural(Math.floor(minutes / 60), 'hour')} ago`;
  return relativeDate(at, new Date(now));
}

/** { title, detail, icon, tone } for what useBackup() returns. `cards` is how many are saved here. */
export function backupStatus({ state, error, lastSyncAt }, cards, now) {
  const last = lastSyncAt ? `Last backup ${timeAgo(lastSyncAt, now)}` : null;
  if (state === 'off') return { title: 'Backup is off', detail: 'Your cards are only saved on this device.', icon: 'cloud-offline-outline', tone: 'warn' };
  if (state === 'error') return { title: 'Backup isn’t working', detail: [error, last && `${last}.`].filter(Boolean).join(' '), icon: 'alert-circle-outline', tone: 'bad' };
  if (state === 'offline') return { title: 'Waiting for a connection', detail: last ?? 'Your cards will be backed up when you’re online.', icon: 'cloud-offline-outline', tone: 'info' };
  if (state === 'syncing') return { title: 'Backing up', detail: last ?? 'This takes a few seconds.', icon: 'cloud-upload-outline', tone: 'info' };
  if (last && error) return { title: 'Some cards aren’t backed up', detail: `${error} ${last}.`, icon: 'alert-circle-outline', tone: 'warn' };
  if (last) return { title: 'Your cards are backed up', detail: last, icon: 'cloud-done-outline', tone: 'good' };
  return cards
    ? { title: 'Backup is starting', detail: 'This takes a few seconds.', icon: 'cloud-upload-outline', tone: 'info' }
    : { title: 'Nothing to back up yet', detail: 'Your cards are backed up by themselves once you add one.', icon: 'cloud-outline', tone: 'info' };
}

/** The same in one line, for the Settings list. */
export function backupLine(backup, cards, now) {
  const { title, tone } = backupStatus(backup, cards, now);
  const text = backup.state === 'ok' && tone === 'good' ? `Backed up ${timeAgo(backup.lastSyncAt, now)}` : title;
  return { text, tone };
}

/**
 * Whether to suggest saving the recovery code. `seen` is true once it has been saved, or how many cards
 * there were when the suggestion was dismissed: it comes back when there's much more to lose.
 */
export function nudgeDue(seen, cards) {
  if (seen === true) return false;
  return cards >= (seen ? Math.max(seen * 2, seen + 10) : 3);
}

const GROUPS = 13;
const LENGTH = GROUPS * 4;
// A code inside other text, such as the file the code was saved in.
const CODE = /\b(?:[a-z0-9]{4}[-–—]){12}[a-z0-9]{4}\b/i;

/** Just the code, if there's one somewhere in this text; otherwise the text itself. */
export const findCode = (text) => CODE.exec(text)?.[0] ?? text;

const bad = (message) => ({ state: 'bad', message, code: null });

/** { state: 'empty' | 'partial' | 'bad' | 'good', message, code } for what's been typed or pasted so far. */
export function readCode(text, ownCode = null) {
  const typed = findCode(text).replace(/[\s\-–—]/g, '');
  if (!typed) return { state: 'empty', message: null, code: null };
  const odd = /[^a-z0-9]/i.exec(typed)?.[0];
  if (odd) return bad(`A code only has letters and numbers. Take out the “${odd}”.`);
  if (/[o0]/i.test(typed)) return bad('A code never has the letter O or a zero. Check those characters.');
  if (typed.length > LENGTH) return bad(`That’s too long. A code has ${GROUPS} groups of 4 characters.`);
  if (typed.length < LENGTH) return { state: 'partial', message: `${Math.floor(typed.length / 4)} of ${GROUPS} groups so far`, code: null };
  try {
    fromCode(typed);
  } catch (err) {
    return bad(err.message);
  }
  if (ownCode && fromCode(ownCode).token === fromCode(typed).token) return bad('This is the code for the backup this device already uses.');
  return { state: 'good', message: 'That code looks right.', code: typed };
}

/** The code in rows that fit a phone. */
export const codeRows = (code, perRow = 4) => {
  const groups = code.split('-');
  return Array.from({ length: Math.ceil(groups.length / perRow) }, (_, i) => groups.slice(i * perRow, (i + 1) * perRow));
};

export const codeFile = (code) =>
  [
    'Poke Fire recovery code',
    '',
    code,
    '',
    'To get your cards back, open Poke Fire and go to Settings, Backup, Restore on this phone. Then paste this code or open this file.',
    'Anyone with this code can open your collection, so keep it private.',
    '',
  ].join('\r\n');

/** What a restore did, from the number of cards here before and after. */
export function restored(before, after) {
  if (!after) return { title: 'That backup is empty', text: 'It worked, but there are no cards in it.' };
  const back = after - before;
  if (back <= 0) return { title: 'You already had every card', text: `You have ${plural(after, 'card')}, and this device now uses that backup.` };
  const title = back === 1 ? '1 card came back' : `${back.toLocaleString('en-US')} cards came back`;
  return { title, text: before ? `With the ${before.toLocaleString('en-US')} already here, you have ${plural(after, 'card')}.` : 'This device now uses that backup.' };
}
