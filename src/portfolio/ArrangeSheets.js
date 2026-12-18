// The sheets that sort and filter a collection.
import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { cardCount } from '../collection';
import { plural } from '../portfolio';
import { space, type } from '../theme';
import { Button, Chip, ChipRow, Icon, Panel, Row, Sheet, TextField, useStyles } from '../ui';
import { arrange, filterCount, filterOptions, NO_FILTERS, SORTS } from './arrange';

const styles = (c) => ({
  group: { gap: space.sm },
  groupTitle: { ...type.label, color: c.text },
  none: { ...type.small, color: c.muted },
});

export function SortSheet({ value, onChange, onClose, options = SORTS }) {
  return (
    <Sheet title="Sort by" onClose={onClose}>
      <Panel flush>
        {options.map((o) => (
          <Row
            key={o.key}
            title={o.label}
            right={o.key === value ? <Icon name="checkmark" size={22} /> : <View style={{ width: 22 }} />}
            onPress={() => {
              onChange(o.key);
              onClose();
            }}
          />
        ))}
      </Panel>
    </Sheet>
  );
}

const FEW_SETS = 8;

const GROUPS = [
  ['checks', 'Show only'],
  ['sets', 'Set'],
  ['finishes', 'Finish'],
  ['conditions', 'Condition'],
  ['languages', 'Language'],
];

export function FilterSheet({ items, query, filters, onChange, onClose }) {
  const s = useStyles(styles);
  const options = useMemo(() => filterOptions(items), [items]);
  const found = useMemo(() => cardCount(arrange(items, { query, filters })), [items, query, filters]);
  const [allSets, setAllSets] = useState(false);
  const [setQuery, setSetQuery] = useState('');

  const toggle = (group, key) => onChange({ ...filters, [group]: filters[group].includes(key) ? filters[group].filter((k) => k !== key) : [...filters[group], key] });

  function choices(group) {
    const list = options[group];
    if (group !== 'sets') return list;
    if (allSets) return list.filter((o) => o.label.toLowerCase().includes(setQuery.trim().toLowerCase()));
    return list.filter((o, i) => i < FEW_SETS || filters.sets.includes(o.key));
  }

  return (
    <Sheet
      title="Filter"
      onClose={onClose}
      footer={
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button secondary label="Clear" disabled={!filterCount(filters)} onPress={() => onChange(NO_FILTERS)} style={{ flex: 1 }} />
          <Button label={`Show ${plural(found, 'card')}`} onPress={onClose} style={{ flex: 2 }} />
        </View>
      }
    >
      {GROUPS.filter(([group]) => group === 'checks' ? options.checks.length : options[group].length > 1 || filters[group].length).map(([group, title]) => (
        <View key={group} style={s.group}>
          <Text role="heading" aria-level={2} style={s.groupTitle}>
            {title}
          </Text>
          {group === 'sets' && allSets ? <TextField icon="search" placeholder="Find a set" value={setQuery} onChangeText={setSetQuery} /> : null}
          <ChipRow wrap>
            {choices(group).map((o) => (
              <Chip key={o.key} label={o.label} count={o.count} selected={filters[group].includes(o.key)} onPress={() => toggle(group, o.key)} />
            ))}
          </ChipRow>
          {group === 'sets' && allSets && !choices('sets').length ? <Text style={s.none}>No set with that name.</Text> : null}
          {group === 'sets' && !allSets && options.sets.length > FEW_SETS ? <Button secondary label={`All ${options.sets.length} sets`} onPress={() => setAllSets(true)} /> : null}
        </View>
      ))}
    </Sheet>
  );
}
