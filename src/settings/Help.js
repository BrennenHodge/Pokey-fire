import React from 'react';
import { Text, View } from 'react-native';
import { useInstallWay } from '../installHelp';
import { useNav } from '../nav';
import { type, useTheme } from '../theme';
import { Button } from '../ui';
import InstallSteps from './InstallSteps';
import { Group, Question } from './parts';

const SCAN_TIPS = ['Lay the card flat on a plain, dark surface.', 'Keep the whole card in the frame, and take it out of a shiny sleeve.', 'Tilt away from lamps: glare hides the number in the corner.'];

/** Short answers to what people ask most. */
export default function Help() {
  const { open } = useNav();
  const install = useInstallWay();
  return (
    <Group title="Help">
      <Question title="Why does it ask which version I have?">
        <Answer>The same card is often printed plain, holo and reverse holo, and the prices can be far apart. When that’s true, we ask instead of guessing.</Answer>
      </Question>
      <Question title="Where do prices come from?">
        <Answer>Mostly from TCGplayer, where people buy and sell cards in the US. Each price shows its source and date.</Answer>
        <More label="About prices" onPress={() => open('legal', { page: 'prices' })} />
      </Question>
      <Question title="How do I get a good scan?">
        <View role="list" style={{ gap: 4 }}>
          {SCAN_TIPS.map((tip) => (
            <Tip key={tip}>{tip}</Tip>
          ))}
        </View>
      </Question>
      <Question title="How do I move to a new phone?">
        <Answer>Sign in on this phone, then sign in the same way on the new one. Your cards will be there.</Answer>
        <More label="Open my account" onPress={() => open('account')} />
      </Question>
      {install ? (
        <Question title="How do I add it to my Home Screen?">
          <Answer>It opens full screen, works offline, and Safari keeps your cards even if you don’t visit for a while.</Answer>
          <InstallSteps inApp={install === 'ios-in-app'} />
        </Question>
      ) : null}
      <Question title="Can I bring my cards from another app?">
        <Answer>Yes. Export them from Collectr, TCGplayer or a spreadsheet as a CSV file, then import that file here.</Answer>
        <More label="Import cards" onPress={() => open('import')} />
      </Question>
    </Group>
  );
}

function Answer({ children }) {
  const { c } = useTheme();
  return <Text style={{ ...type.body, color: c.muted }}>{children}</Text>;
}

function Tip({ children }) {
  const { c } = useTheme();
  return (
    <View role="listitem" style={{ flexDirection: 'row', gap: 8 }}>
      <Text aria-hidden style={{ ...type.body, color: c.muted }}>
        •
      </Text>
      <Text style={{ ...type.body, color: c.muted, flex: 1 }}>{children}</Text>
    </View>
  );
}

const More = ({ label, onPress }) => <Button secondary label={label} onPress={onPress} />;
