import React from 'react';
import { Text, View } from 'react-native';
import { space, type, useTheme } from '../theme';
import { Panel, Segmented, Sheet, ToggleRow } from '../ui';
import { recognizer } from './recognizer';
import { useScanDownload, useScanOptions } from './session';

function Choice({ label, options, value, onChange }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      <Text style={{ ...type.small, fontWeight: '600', color: c.text }}>{label}</Text>
      <Segmented label={label} options={options} value={value} onChange={onChange} />
    </View>
  );
}

export default function OptionsSheet({ onClose }) {
  const [options, change] = useScanOptions();
  const download = useScanDownload();
  return (
    <Sheet title="Scan options" onClose={onClose}>
      <Choice
        label="Language"
        options={[
          { key: 'en', label: 'English' },
          { key: 'ja', label: 'Japanese' },
        ]}
        value={options.lang}
        onChange={(lang) => change({ lang })}
      />
      <Choice
        label="Version"
        options={[
          { key: 'auto', label: 'Ask' },
          { key: 'normal', label: 'Normal' },
          { key: 'holofoil', label: 'Holo' },
          { key: 'reverse-holofoil', label: 'Reverse' },
        ]}
        value={options.finish}
        onChange={(finish) => change({ finish })}
      />
      <Panel flush>
        <ToggleRow title="Hands-free" sub={options.autoCapture ? 'Every card in view is scanned by itself' : 'Off: tap the button to scan what’s in view'} value={options.autoCapture} onChange={(autoCapture) => change({ autoCapture })} />
        <ToggleRow title="Sounds" sub="A cha-ching for each card found" value={options.sound} onChange={(sound) => change({ sound })} />
        <ToggleRow title="Add to my collection" sub={options.autoAdd ? null : 'Off: just shows prices'} value={options.autoAdd} onChange={(autoAdd) => change({ autoAdd })} />
        {download.needed ? <ToggleRow title="Scan on this device" sub={`Downloads about ${recognizer.download} MB, once. Hands-free needs it`} value={download.on} onChange={download.set} /> : null}
      </Panel>
    </Sheet>
  );
}
