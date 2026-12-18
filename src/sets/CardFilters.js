// Filtering and sorting cards on the Search tab and a set's page.
import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { plural } from '../portfolio';
import { SortSheet } from '../portfolio/ArrangeSheets';
import { space, type } from '../theme';
import { Button, Chip, ChipRow, IconButton, Sheet, TextField, useStyles } from '../ui';
import { chosenFilters, filterCount, filterGroups, NO_FILTERS, toggleFilter } from './filters';
import { MAX_PRICED, useNarrowed } from './useNarrowed';

// A longer group shows its first few options until asked for all, but rarity is what people look for most.
const FEW = 8;
const MANY = 12;
// So long that finding one takes typing.
const FIND = { sets: 'Find a set', artists: 'Find an artist' };

const styles = (c) => ({
  group: { gap: space.sm },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.md },
  title: { ...type.label, color: c.text },
  note: { ...type.small, color: c.muted },
  buttons: { flexDirection: 'row', alignItems: 'center' },
});

/** The Filter and Sort buttons. `sorts` is left out where there's nothing to sort yet. */
export function FilterButtons({ filters, sort, sorts, disabled, onFilter, onSort }) {
  const s = useStyles(styles);
  const on = filterCount(filters);
  return (
    <View style={s.buttons}>
      <IconButton icon="options-outline" label={on ? `Filter, ${on} on` : 'Filter'} badge={on} disabled={disabled} onPress={onFilter} />
      {sorts ? <IconButton icon="swap-vertical" label={`Sort, now by ${sorts.find((o) => o.key === sort)?.label ?? sorts[0].label}`} disabled={disabled} onPress={onSort} /> : null}
    </View>
  );
}

/** The filters that are on. Pressing one takes it off. */
export function ChosenFilters({ index, filters, onChange, style }) {
  if (!index || !filterCount(filters)) return null;
  return (
    <ChipRow style={style}>
      {chosenFilters(index, filters).map(({ group, key, label, color }) => (
        <Chip key={`${group} ${key}`} label={label} dot={color} icon="close" spoken={`Remove ${label}`} onPress={() => onChange(toggleFilter(filters, group, key))} />
      ))}
      <Chip label="Clear all" onPress={() => onChange(NO_FILTERS)} />
    </ChipRow>
  );
}

const limit = MAX_PRICED.toLocaleString('en-US');
/** Said where sorting or filtering by price was asked for, but there are too many cards. */
export const tooManyText = `To go by price, narrow it down to ${limit} cards or fewer.`;

/** `sheet` is 'filter', 'sort' or null. `positions` are the cards before any filter; `leaveOut` names groups not to offer. */
export function FilterSheets({ sheet, index, positions, filters, onFilters, owned, sort, sorts, onSort, leaveOut, onClose }) {
  if (sheet === 'sort') return <SortSheet value={sort} options={sorts} onChange={onSort} onClose={onClose} />;
  if (sheet !== 'filter' || !index) return null;
  return <FilterSheet index={index} positions={positions} filters={filters} onChange={onFilters} owned={owned} leaveOut={leaveOut} onClose={onClose} />;
}

function FilterSheet({ index, positions, filters, onChange, owned, leaveOut, onClose }) {
  const s = useStyles(styles);
  const { found, about, tooMany, loading } = useNarrowed(index, positions, { filters, owned, wantPrices: true });
  const groups = useMemo(() => filterGroups(index, positions, filters, about, leaveOut), [index, positions, filters, about, leaveOut]);
  const toggle = (group, key) => onChange(toggleFilter(filters, group, key));
  return (
    <Sheet
      title="Filter"
      onClose={onClose}
      footer={
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button secondary label="Clear" disabled={!filterCount(filters)} onPress={() => onChange(NO_FILTERS)} style={{ flex: 1 }} />
          <Button label={loading ? 'Show cards' : `Show ${plural(found.length, 'card')}`} onPress={onClose} style={{ flex: 2 }} />
        </View>
      }
    >
      {groups.map(({ key, title, options }) => (
        <Group key={key} group={key} title={title} options={options} note={key === 'prices' && tooMany ? `For ${limit} cards or fewer` : null} chosen={filters[key]} onToggle={toggle} />
      ))}
    </Sheet>
  );
}

function Group({ group, title, note, options, chosen, onToggle }) {
  const s = useStyles(styles);
  const [all, setAll] = useState(false);
  const [text, setText] = useState('');
  const long = options.length > MANY && group !== 'rarities';
  let shown = options;
  if (long && all) shown = options.filter((o) => o.label.toLowerCase().includes(text.trim().toLowerCase()));
  else if (long) shown = options.filter((o, at) => at < FEW || chosen.includes(o.key));
  return (
    <View role="group" aria-label={title} style={s.group}>
      <View style={s.head}>
        <Text role="heading" aria-level={2} style={s.title}>
          {title}
        </Text>
        {note ? <Text style={s.note}>{note}</Text> : null}
      </View>
      {long && all && FIND[group] ? <TextField icon="search" placeholder={FIND[group]} value={text} onChangeText={setText} autoCorrect={false} /> : null}
      <ChipRow wrap>
        {shown.map((o) => (
          <Chip key={o.key} label={o.label} count={o.count} dot={o.color} selected={chosen.includes(o.key)} onPress={() => onToggle(group, o.key)} />
        ))}
      </ChipRow>
      {long && all && !shown.length ? <Text style={s.note}>None with that name.</Text> : null}
      {long && !all ? <Button secondary label={`Show all ${options.length.toLocaleString('en-US')}`} onPress={() => setAll(true)} /> : null}
    </View>
  );
}
