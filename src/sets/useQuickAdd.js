import React, { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { defaultVariant, needsChoice } from '../../shared/variants.js';
import VariantPicker from '../card/VariantPicker';
import { fetchPrices } from '../livePrices';
import { collection } from '../store';
import { space, type, useTheme } from '../theme';
import { CardImage, IconButton, Sheet, Spinner, useToast } from '../ui';

// A card is better saved without a price (the next refresh fills it in) than not saved.
const PRICE_WAIT_MS = 4000;
const variantsFor = (id) =>
  Promise.race([fetchPrices([id]).then((prices) => prices.get(id) ?? [], () => []), new Promise((resolve) => setTimeout(resolve, PRICE_WAIT_MS, []))]);

/**
 * Adding a card in one tap: { add(card), adding: the ids being looked up, sheet }. Render `sheet`: it
 * asks which printing when that makes a real difference to the price.
 */
export function useQuickAdd() {
  const toast = useToast();
  const [adding, setAdding] = useState(() => new Set());
  const [asking, setAsking] = useState(null); // { card, variants }
  const busy = useRef(new Set());

  const save = useCallback(
    async (card, variants, key) => {
      try {
        const { undo } = await collection.addCard({ ...card, prices: { variants } }, key);
        toast(`Added ${card.name}`, { action: { label: 'Undo', onPress: () => undo().catch((err) => toast(err.message, { tone: 'bad' })) } });
      } catch (err) {
        toast(err.message, { tone: 'bad' });
      }
    },
    [toast],
  );

  const add = useCallback(
    async (card) => {
      if (busy.current.has(card.id)) return;
      busy.current.add(card.id);
      setAdding(new Set(busy.current));
      const variants = card.prices?.variants ?? (await variantsFor(card.id));
      if (needsChoice(variants)) setAsking({ card, variants });
      else await save(card, variants, defaultVariant(variants, card.suggestedVariant)?.key);
      busy.current.delete(card.id);
      setAdding(new Set(busy.current));
    },
    [save],
  );

  const sheet = asking ? (
    <PrintingSheet
      {...asking}
      onClose={() => setAsking(null)}
      onPick={(key) => {
        setAsking(null);
        save(asking.card, asking.variants, key);
      }}
    />
  ) : null;
  return { add, adding, sheet };
}

function PrintingSheet({ card, variants, onPick, onClose }) {
  const { c } = useTheme();
  return (
    <Sheet title="Which one do you have?" onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <CardImage uri={card.image} width={56} name={card.name} />
        <View style={{ flex: 1 }}>
          <Text style={{ ...type.label, color: c.text }}>{card.name}</Text>
          <Text style={{ ...type.small, color: c.muted }}>{[card.setName, card.number && `#${card.number}`].filter(Boolean).join(' · ')}</Text>
        </View>
      </View>
      <VariantPicker variants={variants} value={null} onChange={onPick} />
    </Sheet>
  );
}

// Puts the + itself, not the space around it, at the edge.
const edge = { marginRight: -10 };

/** The + at the end of a card. */
export function AddButton({ card, busy, onAdd }) {
  const { c } = useTheme();
  const name = [card.name, card.setName, card.number].filter(Boolean).join(', ');
  if (busy) return <Spinner label={`Adding ${name}`} color={c.muted} style={[edge, { width: 44, height: 44 }]} />;
  return <IconButton icon="add" label={`Add ${name}`} onPress={() => onAdd(card)} color={c.text} style={edge} />;
}
