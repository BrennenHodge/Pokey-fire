// Typing in an amount of cash or a percentage.
import React, { useState } from 'react';
import { Text } from 'react-native';
import { money, type, useTheme } from '../theme';
import { Button, Chip, ChipRow, Sheet, TextField } from '../ui';
import { offerPercent } from '../value/trade';
import { parseAmount } from './showState';

const BILLS = [5, 10, 20, 50, 100];
const BIG = { fontSize: 24, fontWeight: '700' };

/** Cash on one side of a trade. Tapping bills adds them up, so it takes no typing. */
export function AmountSheet({ title, value, onChange, onClose }) {
  const [text, setText] = useState(value ? String(value) : '');
  const amount = text.trim() ? parseAmount(text) : 0;
  function done() {
    if (amount == null) return;
    onChange(amount);
    onClose();
  }
  return (
    <Sheet title={title} onClose={onClose} footer={<Button label="Done" disabled={amount == null} onPress={done} />}>
      <TextField
        label="Amount in dollars"
        inputMode="decimal"
        placeholder="0"
        value={text}
        onChangeText={setText}
        onSubmitEditing={done}
        selectTextOnFocus
        error={amount == null ? 'Type an amount, like 25' : null}
        inputStyle={BIG}
      />
      <ChipRow wrap>
        {BILLS.map((bill) => (
          <Chip key={bill} label={`+$${bill}`} onPress={() => setText(String((amount ?? 0) + bill))} />
        ))}
        <Chip label="None" onPress={() => setText('')} />
      </ChipRow>
    </Sheet>
  );
}

/** Any percentage of the value, or the one that an amount offered for `total` works out to. */
export function OfferSheet({ title, total = 0, percent, choices, onChange, onClose }) {
  const { c } = useTheme();
  const [text, setText] = useState(String(percent));
  const [offer, setOffer] = useState('');
  const typed = parseAmount(text, 200);
  function done() {
    if (!typed) return;
    onChange(typed);
    onClose();
  }
  return (
    <Sheet title={title} onClose={onClose} footer={<Button label={typed ? `Use ${typed}%` : 'Use this'} disabled={!typed} onPress={done} />}>
      {choices ? (
        <ChipRow wrap>
          {choices.map((n) => (
            <Chip key={n} label={`${n}%`} selected={typed === n} onPress={() => setText(String(n))} />
          ))}
        </ChipRow>
      ) : null}
      <TextField
        label="Percent of market value"
        inputMode="decimal"
        value={text}
        onChangeText={(next) => {
          setText(next);
          setOffer('');
        }}
        onSubmitEditing={done}
        selectTextOnFocus
        error={typed ? null : 'Type a number from 1 to 200'}
        inputStyle={BIG}
      />
      {total > 0 ? (
        <>
          <TextField
            label="Or the cash offered"
            inputMode="decimal"
            placeholder="Dollars"
            value={offer}
            onChangeText={(next) => {
              setOffer(next);
              const share = offerPercent(total, parseAmount(next) ?? 0);
              if (share) setText(String(share));
            }}
            onSubmitEditing={done}
          />
          {typed ? (
            <Text style={{ ...type.small, color: c.muted }}>
              {money((total * typed) / 100)} of {money(total)}
            </Text>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}
