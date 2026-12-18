import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { unpublish } from '../src/portfolio/sharing';
import { backupLine, backupStatus, codeFile, codeRows, findCode, nudgeDue, readCode, restored, timeAgo } from '../src/settings/backupInfo';
import { goPrivate } from '../src/settings/goPrivate';
import { addsCopies, decodeFile, fingerprint, MAX_BYTES, rememberImport, rowDetail, runImport, summarize } from '../src/settings/importInfo';
import { legalLink, readLegalPage } from '../src/settings/legalText';
import { installWay } from '../src/installPrompt';
import { getSetting, setSetting } from '../src/store';
import { toCode } from '../src/store/recovery';

vi.mock('../src/store', () => ({ getSetting: vi.fn(), setSetting: vi.fn() }));
vi.mock('../src/portfolio/sharing', () => ({ unpublish: vi.fn() }));

const NOW = new Date(2026, 11, 6, 15, 0).getTime();
const MINUTE = 60_000;
const CODE = toCode(`${'abcdefgh23456789'}-${'jkmnpqrstuvwxyz23456789abcdefghj'}`);

describe('the backup, in words', () => {
  it.each([[0, 'just now'], [-5000, 'just now'], [MINUTE, '1 minute ago'], [2 * MINUTE, '2 minutes ago'], [59 * MINUTE, '59 minutes ago'], [60 * MINUTE, '1 hour ago'], [5 * 60 * MINUTE, '5 hours ago'], [24 * 60 * MINUTE, 'yesterday'], [72 * 60 * MINUTE, '3 days ago']])('%i ms is %s', (ms, words) => {
    expect(timeAgo(NOW - ms, NOW)).toBe(words);
  });

  const lastSyncAt = NOW - 2 * MINUTE;
  it.each([
    ['ok', { state: 'ok', lastSyncAt }, 'Backed up 2 minutes ago', 'good'],
    ['just opened', { state: 'starting', lastSyncAt }, 'Your cards are backed up', 'good'],
    ['busy', { state: 'syncing', lastSyncAt }, 'Backing up', 'info'],
    ['offline', { state: 'offline', lastSyncAt }, 'Waiting for a connection', 'info'],
    ['some left out', { state: 'ok', lastSyncAt, error: '2 cards couldn’t be backed up.' }, 'Some cards aren’t backed up', 'warn'],
    ['broken', { state: 'error', lastSyncAt, error: 'No.' }, 'Backup isn’t working', 'bad'],
    ['off', { state: 'off', lastSyncAt }, 'Backup is off', 'warn'],
    ['cards not sent yet', { state: 'starting', lastSyncAt: null }, 'Backup is starting', 'info'],
  ])('%s', (_name, state, text, tone) => {
    expect(backupLine(state, 3, NOW)).toEqual({ text, tone });
  });

  it('suggests saving the code from the third card, and again when there is much more to lose', () => {
    expect([2, 3].map((n) => nudgeDue(undefined, n))).toEqual([false, true]);
    expect([3, 12, 13].map((n) => nudgeDue(3, n))).toEqual([false, false, true]);
    expect([99, 199, 200].map((n) => nudgeDue(100, n))).toEqual([false, false, true]);
    expect(nudgeDue(true, 500)).toBe(false);
  });

  it('has nothing to back up without cards', () => {
    expect(backupStatus({ state: 'starting', lastSyncAt: null }, 0, NOW).title).toBe('Nothing to back up yet');
  });

  it('keeps the reason and the last time when it fails', () => {
    expect(backupStatus({ state: 'error', error: 'This backup is full.', lastSyncAt }, 3, NOW).detail).toBe('This backup is full. Last backup 2 minutes ago.');
  });

  it('counts what a restore brought back', () => {
    expect(restored(0, 12).title).toBe('12 cards came back');
    expect(restored(0, 1).title).toBe('1 card came back');
    expect(restored(3, 1203)).toEqual({ title: '1,200 cards came back', text: 'With the 3 already here, you have 1,203 cards.' });
    expect(restored(5, 5).title).toBe('You already had every card');
    expect(restored(0, 0).title).toBe('That backup is empty');
  });
});

describe('typing a recovery code', () => {
  it('counts the groups so far, then accepts it', () => {
    expect(readCode('').state).toBe('empty');
    expect(readCode('  - ').state).toBe('empty');
    expect(readCode(CODE.slice(0, 12))).toMatchObject({ state: 'partial', message: '2 of 13 groups so far' });
    expect(readCode(CODE).state).toBe('good');
    expect(readCode(CODE.toLowerCase().replaceAll('-', ' ')).state).toBe('good');
  });

  it('says what is wrong', () => {
    const last = CODE.endsWith('A') ? 'B' : 'A';
    expect(readCode(CODE.slice(0, -1) + last).message).toMatch(/mistyped/);
    expect(readCode(`${CODE}AB`).message).toMatch(/too long/);
    expect(readCode('ABCO').message).toMatch(/never has the letter O/);
    expect(readCode('ABC!').message).toMatch(/Take out the “!”/);
    expect(readCode(CODE, CODE).message).toMatch(/already uses/);
  });

  it('finds the code in the file it was saved in', () => {
    expect(findCode(codeFile(CODE))).toBe(CODE);
    expect(readCode(codeFile(CODE)).state).toBe('good');
    expect(findCode('not a code')).toBe('not a code');
  });

  it('shows it in rows with nothing lost', () => {
    const rows = codeRows(CODE);
    expect(rows.map((r) => r.length)).toEqual([4, 4, 4, 1]);
    expect(rows.flat().join('-')).toBe(CODE);
  });
});

describe('reading files', () => {
  const bytes = (text, encoding = 'utf8') => new Uint8Array(Buffer.from(text, encoding));
  const french = 'Pokémon';
  it.each([
    ['UTF-8', bytes(french)],
    ['Windows', bytes(french, 'latin1')],
    ['UTF-16', new Uint8Array([0xff, 0xfe, ...bytes(french, 'utf16le')])],
  ])('%s', (_name, file) => expect(decodeFile(file)).toBe(french));

  it('explains the files it can’t read', () => {
    expect(() => decodeFile(new Uint8Array([0x50, 0x4b, 3, 4]))).toThrow(/Excel/);
    expect(() => decodeFile(bytes('%PDF-1.7'))).toThrow(/isn’t a spreadsheet/);
    expect(() => decodeFile(new Uint8Array(MAX_BYTES + 1))).toThrow(/too big/);
  });

  it('knows a file it has seen before, however its lines end', () => {
    expect(fingerprint('﻿a,b\r\n1,2\r\n')).toBe(fingerprint('a,b\n1,2'));
    expect(fingerprint('a,b\n1,2')).not.toBe(fingerprint('a,b\n1,3'));
    expect(rememberImport(null, 'x', 1)).toEqual([{ id: 'x', at: 1 }]);
    expect(rememberImport([{ id: 'x', at: 1, done: 40 }], 'x', 2, 80)).toEqual([{ id: 'x', at: 2, done: 80 }]);
    expect(rememberImport([{ id: 'x', at: 1, done: 80 }], 'x', 2)).toEqual([{ id: 'x', at: 2 }]);
    expect(rememberImport([{ id: 'y', at: 2 }, { id: 'x', at: 1 }], 'x', 3)).toEqual([{ id: 'x', at: 3 }, { id: 'y', at: 2 }]);
    expect(rememberImport(Array.from({ length: 20 }, (_, i) => ({ id: `${i}`, at: i })), 'x', 99)).toHaveLength(20);
  });

  it('sums up what is in one', () => {
    const rows = [{ name: 'A', quantity: 2, set: '151', number: '199' }, { name: 'B', quantity: 1 }, { name: 'C', quantity: 1 }];
    expect(summarize({ format: 'collectr', rows }, 2)).toMatchObject({ source: 'Collectr', cards: 4, more: 1, sample: rows.slice(0, 2) });
    expect(rowDetail(rows[0])).toBe('151 · #199 · 2 copies');
    expect(rowDetail(rows[1])).toBe('');
    expect(addsCopies({ rows })).toBe(true);
    expect(addsCopies({ rows: [{ record: {} }] })).toBe(false);
  });
});

describe('importing', () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ name: `Card ${i}`, quantity: 1 }));
  const all = vi.fn(async ({ rows: batch }) => ({ added: batch.length, unmatched: [] }));
  const sizes = (apply) => apply.mock.calls.map(([p]) => p.rows.length);
  beforeEach(() => {
    all.mockClear();
  });

  it('goes a few rows at a time', async () => {
    const onProgress = vi.fn();
    expect(await runImport({ rows }, all, { onProgress })).toEqual({ added: 100, unmatched: [] });
    expect(sizes(all)).toEqual([40, 40, 20]);
    expect(onProgress.mock.lastCall).toEqual([{ done: 100, total: 100 }]);
  });

  it('hands our own full copy over whole', async () => {
    const backup = { rows: rows.map((r) => ({ ...r, record: {} })) };
    await runImport(backup, all);
    expect(all).toHaveBeenCalledExactlyOnceWith(backup, expect.anything());
  });

  it('can be stopped, and lists the rest as not saved', async () => {
    const { added, unmatched } = await runImport({ rows }, all, { stopped: () => all.mock.calls.length > 0 });
    expect(added).toBe(40);
    expect(unmatched).toHaveLength(60);
    expect(unmatched[0]).toEqual({ row: rows[40], reason: 'You stopped the import.', kept: false });
  });

  it('lists every row that wasn’t saved when saving fails', async () => {
    const apply = vi.fn().mockResolvedValueOnce({ added: 40, unmatched: [] }).mockRejectedValueOnce(new Error('Your device is full.'));
    const { added, unmatched } = await runImport({ rows }, apply);
    expect(added).toBe(40);
    expect(unmatched.map((u) => u.row)).toEqual(rows.slice(40));
    expect(unmatched.every((u) => !u.kept && u.reason === 'Your device is full.')).toBe(true);
  });

  it('gives up once nothing gets through', async () => {
    const offline = vi.fn(async ({ rows: batch }) => ({ added: 0, unmatched: batch.map((row) => ({ row, reason: 'You’re offline.', kept: false })) }));
    const { unmatched } = await runImport({ rows }, offline);
    expect(offline).toHaveBeenCalledOnce();
    expect(unmatched.map((u) => u.row)).toEqual(rows);
  });

  it('passes on cards without a match', async () => {
    const apply = vi.fn(async ({ rows: batch }) => ({ added: batch.length, unmatched: [{ row: batch[0], reason: 'No match.', kept: true }] }));
    expect(await runImport({ rows }, apply)).toMatchObject({ added: 100, unmatched: [{ row: rows[0] }, { row: rows[40] }, { row: rows[80] }] });
  });
});

describe('keeping the collection private', () => {
  let saved;
  beforeEach(() => {
    vi.resetAllMocks();
    saved = { share: { id: 'a', key: 'k' }, priv: false };
    getSetting.mockImplementation((key) => saved[key]);
    setSetting.mockImplementation(async (key, value) => {
      saved[key] = value;
      return true;
    });
    unpublish.mockResolvedValue();
  });

  it('waits until the link is gone', async () => {
    let gone;
    unpublish.mockReturnValue(new Promise((resolve) => (gone = resolve)));
    const done = goPrivate();
    expect(saved).toMatchObject({ priv: false, share: { id: 'a' } });
    gone();
    expect(await done).toBe(true);
    expect(saved).toEqual({ priv: true, share: null, oldShares: [] });
  });

  it('turns off links an earlier backup left behind too', async () => {
    saved.oldShares = [{ id: 'old', key: 'k2' }];
    saved.share = null;
    expect(await goPrivate()).toBe(true);
    expect(unpublish).toHaveBeenCalledExactlyOnceWith({ id: 'old', key: 'k2' });
    expect(saved).toEqual({ priv: true, share: null, oldShares: [] });
  });

  it('stays off, with the link kept, when that fails', async () => {
    unpublish.mockRejectedValue(new Error('You’re offline.'));
    await expect(goPrivate()).rejects.toThrow('Your shared link is still on. You’re offline.');
    expect(saved).toEqual({ priv: false, share: { id: 'a', key: 'k' } });
  });

  it('needs no connection without a link', async () => {
    saved.share = null;
    expect(await goPrivate()).toBe(false);
    expect(unpublish).not.toHaveBeenCalled();
    expect(saved.priv).toBe(true);
  });

  it('is not private if that couldn’t be saved', async () => {
    setSetting.mockResolvedValue(false);
    await expect(goPrivate()).rejects.toThrow(/couldn’t be saved/);
  });
});

describe('legal pages', () => {
  const page = (name) => readFileSync(new URL(`../public/legal/${name}.html`, import.meta.url), 'utf8');

  it.each(['privacy', 'terms', 'about'])('%s can be shown in the app, whole', (name) => {
    const html = page(name);
    const blocks = readLegalPage(html);
    const text = blocks.flatMap((b) => b.parts.map((p) => p.text)).join('');
    const main = html.match(/<main>([\s\S]*)<\/main>/)[1].replace(/<!--[\s\S]*?-->|<h1>.*?<\/h1>/g, '').replace(/<[^>]+>/g, '');
    expect(text.replace(/\s+/g, '')).toBe(main.replace(/\s+/g, ''));
    expect(blocks.filter((b) => b.kind === 'heading').length).toBe(html.match(/<h2/g).length);
    for (const { href } of blocks.flatMap((b) => b.parts)) if (href?.startsWith('/')) expect(legalLink(href)).toBeTruthy();
  });

  it('reads bold text and links', () => {
    expect(readLegalPage('<main><h1>T</h1><p>A <strong>b</strong> &amp; <a href="/legal/terms.html#x">c</a>.</p></main>')).toEqual([
      { kind: 'text', parts: [{ text: 'A ', bold: false, href: null }, { text: 'b', bold: true, href: null }, { text: ' & ', bold: false, href: null }, { text: 'c', bold: false, href: '/legal/terms.html#x' }, { text: '.', bold: false, href: null }] },
    ]);
    expect(legalLink('https://tcgdex.dev')).toBe(null);
  });

  it('refuses a page that isn’t one of ours', () => {
    expect(() => readLegalPage('<html><body><div id="root"></div></body></html>')).toThrow();
  });

  it('names controls that are really in the app', () => {
    const app = ['screens/SettingsScreen', 'settings/BackupOverlay', 'portfolio/ShareSheet', 'account/Profile'].map((f) => readFileSync(new URL(`../src/${f}.js`, import.meta.url), 'utf8')).join('');
    const named = [...page('privacy').matchAll(/“([^”]+)”/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(3);
    for (const control of named) expect(app).toContain(`title="${control}"`);
  });
});

describe('installing', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
  const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
  const android = 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';
  it.each([
    ['Android that can ask', { ua: android, canPrompt: true }, 'prompt'],
    ['Android that can’t', { ua: android }, null],
    ['iPhone', { ua: iphone, touchPoints: 5 }, 'ios'],
    ['iPad', { ua: ipad, touchPoints: 5 }, 'ios'],
    ['Mac', { ua: ipad, touchPoints: 0 }, null],
    ['inside Instagram', { ua: `${iphone.replace(' Safari/604.1', '')} Instagram 400.0`, touchPoints: 5 }, 'ios-in-app'],
    ['inside another app', { ua: iphone.replace(' Safari/604.1', ''), touchPoints: 5 }, 'ios-in-app'],
    ['already installed', { ua: iphone, touchPoints: 5, standalone: true }, null],
  ])('%s', (_name, browser, way) => expect(installWay(browser)).toBe(way));
});
