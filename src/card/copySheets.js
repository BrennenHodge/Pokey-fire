// The small forms for changing a saved copy.
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { ebaySoldUrl } from '../../shared/links.js';
import { space, type, useTheme } from '../theme';
import { Button, Chip, ChipRow, Sheet, TextField } from '../ui';
import { gradeText, parseMoney } from './cardPage';
import { LinkButton } from './links';

const NOTE_MAX = 500;
const typedPrice = (n) => (n == null ? '' : String(n));

/** Saves, then closes; stays open if saving failed (`onSave` resolves false). */
function useSave(onSave, onClose) {
  const [saving, setSaving] = useState(false);
  const save = async (patch) => {
    setSaving(true);
    const saved = await onSave(patch);
    setSaving(false);
    if (saved) onClose();
  };
  return [saving, save];
}

/** One price. Leaving it empty clears it. */
export function MoneySheet({ title, label, help, field, value, onSave, onClose }) {
  const [text, setText] = useState(typedPrice(value));
  const [error, setError] = useState(null);
  const [saving, save] = useSave(onSave, onClose);
  function submit() {
    const n = parseMoney(text);
    if (Number.isNaN(n)) setError('Type a price, like 12.50');
    else save({ [field]: n });
  }
  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {value == null ? null : <Button secondary label="Clear" onPress={() => save({ [field]: null })} style={{ flex: 1 }} />}
          <Button label="Save" loading={saving} onPress={submit} style={{ flex: 1 }} />
        </View>
      }
    >
      <TextField
        label={label}
        help={help}
        error={error}
        placeholder="0.00"
        inputMode="decimal"
        autoFocus
        value={text}
        onChangeText={(t) => {
          setText(t);
          setError(null);
        }}
        onSubmitEditing={submit}
      />
    </Sheet>
  );
}

export function NoteSheet({ value, onSave, onClose }) {
  const [text, setText] = useState(value || '');
  const [saving, save] = useSave(onSave, onClose);
  return (
    <Sheet title="Note" onClose={onClose} footer={<Button label="Save" loading={saving} onPress={() => save({ note: text.trim() })} />}>
      <TextField
        label="Only you see this"
        placeholder="Where it came from, where it’s kept"
        multiline
        autoFocus
        maxLength={NOTE_MAX}
        help={text.length > NOTE_MAX - 100 ? `${NOTE_MAX - text.length} characters left` : null}
        value={text}
        onChangeText={setText}
        inputStyle={{ minHeight: 120, textAlignVertical: 'top', lineHeight: 22 }}
      />
    </Sheet>
  );
}

const COMPANIES = ['PSA', 'BGS', 'CGC', 'SGC', 'TAG'];
const GRADES = ['10', '9.5', '9', '8.5', '8', '7', '6', '5', '4', '3', '2', '1'];

export function GradeSheet({ card, variant, item, affiliate, onSave, onClose }) {
  const { c } = useTheme();
  const [company, setCompany] = useState(item.grade?.company ?? null);
  const [value, setValue] = useState(item.grade?.value ?? null);
  const [text, setText] = useState(typedPrice(item.gradedPrice));
  const [error, setError] = useState(null);
  const [saving, save] = useSave(onSave, onClose);
  const grade = company && value ? { company, value } : null;
  // PSA gives no half grade between 9 and 10.
  const grades = GRADES.filter((g) => company !== 'PSA' || g !== '9.5');
  const label = { ...type.small, fontWeight: '600', color: c.text };

  function submit() {
    const price = parseMoney(text);
    if (Number.isNaN(price)) setError('Type a price, like 250');
    else save({ grade, gradedPrice: price });
  }
  return (
    <Sheet
      title="Grade"
      onClose={onClose}
      footer={
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {item.grade ? <Button secondary label="Not graded" onPress={() => save({ grade: null, gradedPrice: null })} style={{ flex: 1 }} /> : null}
          <Button label="Save" loading={saving} disabled={!grade} onPress={submit} style={{ flex: 1 }} />
        </View>
      }
    >
      <View style={{ gap: space.sm }}>
        <Text style={label}>Graded by</Text>
        <ChipRow wrap>
          {COMPANIES.map((id) => (
            <Chip
              key={id}
              label={id}
              selected={company === id}
              onPress={() => {
                setCompany(id);
                if (id === 'PSA' && value === '9.5') setValue(null);
              }}
              style={{ flexGrow: 1, paddingHorizontal: space.sm }}
            />
          ))}
        </ChipRow>
      </View>
      <View style={{ gap: space.sm }}>
        <Text style={label}>Grade</Text>
        <ChipRow wrap>
          {grades.map((g) => (
            <Chip key={g} label={g} selected={value === g} onPress={() => setValue(g)} style={{ minWidth: 46, paddingHorizontal: space.xs }} />
          ))}
        </ChipRow>
      </View>
      {grade ? (
        <View style={{ gap: space.sm }}>
          <TextField
            label={`What a ${gradeText(grade)} is worth, in dollars`}
            help="Our prices are for ungraded cards. Leave this empty and the ungraded price counts."
            placeholder="0.00"
            inputMode="decimal"
            value={text}
            error={error}
            onChangeText={(t) => {
              setText(t);
              setError(null);
            }}
            onSubmitEditing={submit}
          />
          <LinkButton href={ebaySoldUrl(card, variant, grade, affiliate.ebay)} label={`Sold ${gradeText(grade)} on eBay`} />
        </View>
      ) : null}
    </Sheet>
  );
}
