import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useNav } from '../nav';
import { plural } from '../portfolio';
import { exportCsv, importText, rescueJson, useItems, useSetting } from '../store';
import { radius, shortDate, space, type, useTheme } from '../theme';
import { Button, confirm, FullScreen, Icon, Panel, Row, saveFile, Sheet, TextField, useOnline, useStyles, useToast } from '../ui';
import { addsCopies, fingerprint, rowDetail, summarize } from './importInfo';
import { clearImport, startImport, stopImport, useImportJob } from './importJob';
import { Group } from './parts';
import { pickFile } from './pickFile';

const styles = (c) => ({
  big: { ...type.heading, fontSize: 20, lineHeight: 26, color: c.text },
  text: { ...type.body, color: c.text },
  muted: { ...type.small, color: c.muted },
  centre: { alignItems: 'center', gap: space.sm, paddingVertical: space.xl },
  badge: { width: 64, height: 64, borderRadius: radius.pill, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
  notice: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: c.soft, overflow: 'hidden', alignSelf: 'stretch' },
  bar: { height: 8, borderRadius: radius.pill, backgroundColor: c.accent },
});

export default function ImportOverlay({ onClose }) {
  const job = useImportJob();
  const [file, setFile] = useState(null); // { name, id, preview }

  function read({ name, text }) {
    setFile({ name, id: fingerprint(text), preview: importText(text, name) });
  }
  function startOver() {
    clearImport();
    setFile(null);
  }

  if (job.state === 'running') return <Running job={job} onClose={onClose} />;
  if (job.state !== 'idle') return <Finished job={job} onClose={onClose} onAgain={startOver} />;
  if (file) return <Preview file={file} onClose={onClose} onBack={startOver} />;
  return <Start onClose={onClose} onRead={read} />;
}

// --- Choosing a file, and exporting ---

function Start({ onClose, onRead }) {
  const s = useStyles(styles);
  const toast = useToast();
  const items = useItems();
  const [pasting, setPasting] = useState(false);

  async function choose() {
    try {
      const file = await pickFile();
      if (file) onRead(file);
    } catch (e) {
      toast(e.message, { tone: 'bad' });
    }
  }

  async function save(kind) {
    const now = new Date();
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    try {
      if (kind === 'csv') await saveFile(`poke-fire-${day}.csv`, exportCsv(), 'text/csv');
      else await saveFile(`poke-fire-${day}.json`, await rescueJson());
      toast('Export ready');
    } catch (err) {
      toast(err.name === 'StoreError' ? err.message : 'The export didn’t work. Try again.', { tone: 'bad' });
    }
  }

  return (
    <FullScreen title="Import and export" onClose={onClose} maxWidth={560}>
      <Panel style={{ padding: space.xl }}>
        <View style={{ gap: space.xs }}>
          <Text role="heading" aria-level={2} style={s.big}>
            Bring your cards in
          </Text>
          <Text style={s.muted}>From Collectr, TCGplayer, Poke Fire or a CSV spreadsheet. You’ll see what’s in the file before anything is added.</Text>
        </View>
        <Button icon="document-outline" label="Choose a file" onPress={choose} />
        <Button secondary icon="clipboard-outline" label="Paste a list" onPress={() => setPasting(true)} />
      </Panel>
      {items.length ? (
        <Group title="Export your cards">
          <Row icon="grid-outline" title="Spreadsheet" sub="CSV, for Excel, Google Sheets or another app" onPress={() => save('csv')} />
          <Row icon="archive-outline" title="Full copy" sub="JSON, brings everything back into Poke Fire" onPress={() => save('json')} />
        </Group>
      ) : null}
      {pasting ? <PasteSheet onClose={() => setPasting(false)} onRead={onRead} /> : null}
    </FullScreen>
  );
}

function PasteSheet({ onClose, onRead }) {
  const [text, setText] = useState('');
  return (
    <Sheet title="Paste a list" onClose={onClose} footer={<Button label="Continue" disabled={!text.trim()} onPress={() => onRead({ name: 'What you pasted', text })} />}>
      <TextField
        label="Rows from a spreadsheet"
        help="Copy the heading row too, so we know which column is which."
        placeholder={'Name, Set, Number, Quantity\nCharizard ex, 151, 199, 1'}
        value={text}
        onChangeText={setText}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        inputStyle={{ minHeight: 168, textAlignVertical: 'top', resize: 'none' }}
      />
    </Sheet>
  );
}

// --- What's in the file ---

function Preview({ file, onClose, onBack }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const items = useItems();
  const online = useOnline();
  const [imports] = useSetting('imports');
  const { name, id, preview } = file;
  const { source, cards, sample, more } = summarize(preview);

  if (!preview.rows.length) return <Unreadable file={file} onClose={onClose} onBack={onBack} />;

  const doubles = addsCopies(preview);
  const before = doubles && imports?.find((x) => x.id === id);
  const left = before?.done ? preview.rows.slice(before.done) : [];
  // Our own spreadsheet, while the cards in it may still be here.
  const ours = doubles && preview.format === 'pokeyfire' && items.length > 0;
  const waiting = doubles && !online;

  async function start() {
    if (left.length) {
      startImport({ ...preview, rows: left }, id, { from: before.done });
      return;
    }
    if (before) {
      const yes = await confirm({ title: 'Import it again?', message: `You already imported this on ${shortDate(before.at)}. Every card in it will be added a second time.`, confirmLabel: 'Import again' });
      if (!yes) return;
    }
    startImport(preview, id);
  }

  return (
    <FullScreen title="Check before importing" onClose={onClose} maxWidth={560} footer={<Button label={left.length ? `Import the other ${plural(left.length, 'row')}` : `Import ${plural(cards, 'card')}`} disabled={waiting} onPress={start} />}>
      <View style={{ gap: 2 }}>
        <Text role="heading" aria-level={2} style={s.big}>
          {plural(cards, 'card')} found
        </Text>
        <Text style={s.muted} numberOfLines={2}>
          {source} · {name}
        </Text>
      </View>
      {waiting ? <Notice icon="cloud-offline-outline" color={c.warn} text="You’re offline. Cards are looked up online, so connect first." /> : null}
      {left.length ? <Notice icon="information-circle-outline" color={c.muted} text={`The first ${before.done.toLocaleString('en-US')} rows were imported on ${shortDate(before.at)}. It can carry on from there.`} /> : null}
      {before && !left.length ? <Notice icon="alert-circle-outline" color={c.warn} text={`You already imported this on ${shortDate(before.at)}. Importing it again adds every card a second time.`} /> : null}
      {ours && !before ? <Notice icon="alert-circle-outline" color={c.warn} text="This spreadsheet came from Poke Fire. Cards you still have will be added a second time. The full copy (JSON) doesn’t do that." /> : null}
      <Group title="In this file" note={more ? `And ${more.toLocaleString('en-US')} more` : null}>
        {sample.map((row, i) => (
          <Row key={i} title={row.name} sub={rowDetail(row)} />
        ))}
      </Group>
      <Problems title={`${plural(preview.problems.length, 'row')} will be skipped`} problems={preview.problems} />
      <Button secondary label="Choose something else" onPress={onBack} />
    </FullScreen>
  );
}

function Notice({ icon, color, text }) {
  const s = useStyles(styles);
  return (
    <Panel style={s.notice}>
      <Icon name={icon} size={22} color={color} />
      <Text style={[s.text, type.small, { flex: 1 }]}>{text}</Text>
    </Panel>
  );
}

const SHOWN = 4;

function Problems({ title, problems }) {
  const [all, setAll] = useState(false);
  if (!problems.length) return null;
  const shown = all ? problems : problems.slice(0, SHOWN);
  return (
    <>
      <Group title={title}>
        {shown.map((p, i) => (
          <Row key={i} title={p.text || `Row ${p.line}`} sub={p.text && p.line ? `Row ${p.line}: ${p.message}` : p.message} />
        ))}
      </Group>
      {shown.length < problems.length ? <Button secondary label={`Show all ${problems.length}`} onPress={() => setAll(true)} /> : null}
    </>
  );
}

function Unreadable({ file, onClose, onBack }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { problems } = file.preview;
  const one = problems.length === 1;
  return (
    <FullScreen title="Import" onClose={onClose} maxWidth={560} footer={<Button label="Choose something else" onPress={onBack} />}>
      <View style={s.centre}>
        <View style={s.badge}>
          <Icon name="document-outline" size={30} color={c.muted} />
        </View>
        <Text role="heading" aria-level={2} style={[s.big, { textAlign: 'center' }]}>
          No cards to import
        </Text>
        <Text style={[s.muted, { textAlign: 'center', maxWidth: 340 }]}>{one ? problems[0].message : 'None of the rows in this file can be imported.'}</Text>
      </View>
      {one ? (
        <Panel>
          <Text style={[s.text, { fontWeight: '600' }]}>What works</Text>
          <Text style={s.muted}>A CSV file whose first row names the columns. It needs at least a Name column. Set, Number, Quantity and Condition help us find the right card.</Text>
        </Panel>
      ) : (
        <Problems title="What’s wrong with them" problems={problems} />
      )}
    </FullScreen>
  );
}

// --- Importing ---

function Running({ job, onClose }) {
  const s = useStyles(styles);
  const { done, total, stopping } = job;
  const share = total ? done / total : 0;
  return (
    <FullScreen title="Importing" onClose={onClose} maxWidth={560} footer={<Button secondary label={stopping ? 'Stopping' : 'Stop'} disabled={stopping} onPress={stopImport} />}>
      <View style={[s.centre, { gap: space.lg }]}>
        <Text role="heading" aria-level={2} style={s.big}>
          Finding your cards
        </Text>
        <View role="progressbar" aria-label="Import progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} style={s.track}>
          <View style={[s.bar, { width: `${Math.max(2, share * 100)}%` }]} />
        </View>
        <Text style={s.muted}>
          {done.toLocaleString('en-US')} of {plural(total, 'row')}
        </Text>
        <Text style={[s.muted, { textAlign: 'center' }]}>You can close this page and keep using the app.</Text>
      </View>
    </FullScreen>
  );
}

function Finished({ job, onClose, onAgain }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { open, setTab } = useNav();
  const items = useItems();
  // Seen once is enough: the next visit starts fresh.
  useEffect(() => clearImport, []);

  if (job.state === 'failed') {
    return (
      <FullScreen title="Import" onClose={onClose} maxWidth={560} footer={<Button label="Try again" onPress={() => startImport(job.preview, job.id)} />}>
        <Heading icon="alert-circle-outline" color={c.bad} title="The import didn’t finish" text={job.message} />
        <Button secondary label="Choose something else" onPress={onAgain} />
      </FullScreen>
    );
  }

  const kept = job.unmatched.filter((u) => u.kept);
  const failed = job.unmatched.filter((u) => !u.kept);
  const retry = () => startImport({ ...job.preview, rows: failed.map((u) => u.row) }, job.id, { before: { added: job.added, unmatched: kept } });
  const saved = ({ name, number }) => items.find((i) => i.manual && i.name === name && i.number === number);
  const next = failed.length ? (
    <Button label={`Try the other ${plural(failed.length, 'row')}`} onPress={retry} />
  ) : job.added ? (
    <Button label="See my cards" onPress={() => setTab('collection')} />
  ) : (
    <Button label="Done" onPress={onClose} />
  );

  return (
    <FullScreen title="Import" onClose={onClose} maxWidth={560} footer={next}>
      <Heading
        icon={job.added ? 'checkmark' : 'information-circle-outline'}
        color={job.added ? c.good : c.muted}
        title={job.added ? `${plural(job.added, 'card')} added` : failed.length ? 'Nothing was added' : 'You already have these cards'}
        text={failed.length ? `${plural(failed.length, 'row')} couldn’t be imported. ${failed[0].reason}` : null}
      />
      {kept.length ? (
        <Group title={`${plural(kept.length, 'card')} without a match`} note="These are saved with the details from your file. Open one to find the right card.">
          {kept.slice(0, 50).map(({ row, reason }, i) => {
            const item = saved(row);
            return <Row key={i} title={row.name} sub={[rowDetail(row), reason].filter(Boolean).join('\n')} onPress={item ? () => open('card', { itemId: item.id }) : undefined} />;
          })}
        </Group>
      ) : null}
    </FullScreen>
  );
}

function Heading({ icon, color, title, text }) {
  const s = useStyles(styles);
  return (
    <View role="status" style={s.centre}>
      <View style={s.badge}>
        <Icon name={icon} size={32} color={color} />
      </View>
      <Text role="heading" aria-level={2} style={[s.big, { textAlign: 'center' }]}>
        {title}
      </Text>
      {text ? <Text style={[s.muted, { textAlign: 'center', maxWidth: 360 }]}>{text}</Text> : null}
    </View>
  );
}
