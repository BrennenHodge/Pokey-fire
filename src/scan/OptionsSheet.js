import React from 'react';
import { Platform, Text, View } from 'react-native';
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
        label="Scanning"
        options={[
          { key: 'single', label: 'One by one' },
          { key: 'binder', label: 'Binder page' },
        ]}
        value={options.mode}
        onChange={(mode) => change({ mode })}
      />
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
        <ToggleRow title="Take pictures automatically" sub={options.mode === 'binder' ? 'One by one only' : null} value={options.autoCapture} onChange={(autoCapture) => change({ autoCapture })} />
        <ToggleRow title="Sounds" sub="A click for each photo, a cha-ching for each card found" value={options.sound} onChange={(sound) => change({ sound })} />
        <ToggleRow title="Add to my collection" sub={options.autoAdd ? null : 'Off: just shows prices'} value={options.autoAdd} onChange={(autoAdd) => change({ autoAdd })} />
        {recognizer.supported ? <ToggleRow title="Faster scanning" sub={`Downloads about ${Platform.OS === 'web' ? 12 : 9} MB, once`} value={download.on} onChange={download.set} /> : null}
      </Panel>
    </Sheet>
  );
}
