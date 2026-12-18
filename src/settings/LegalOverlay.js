import React, { useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { SITE_URL } from '../api';
import { useNav } from '../nav';
import { space, type } from '../theme';
import { Button, EmptyState, FullScreen, Row, Skeleton, useStyles } from '../ui';
import AboutPrices from './AboutPrices';
import { legalLink, readLegalPage } from './legalText';
import { Group } from './parts';

const TITLES = { privacy: 'Privacy', terms: 'Terms', about: 'About Poke Fire', prices: 'About prices' };

const styles = (c) => ({
  heading: { ...type.heading, color: c.text, marginTop: space.md },
  text: { ...type.body, color: c.text },
  date: { ...type.small, color: c.muted },
  bold: { fontWeight: '700' },
  link: { color: c.accentText, textDecorationLine: 'underline' },
});

const loaded = new Map();

async function load(page) {
  const response = await fetch(`${SITE_URL}/legal/${page}.html`);
  if (!response.ok) throw new Error('This page couldn’t be loaded.');
  const blocks = readLegalPage(await response.text());
  loaded.set(page, blocks);
  return blocks;
}

/** The privacy, terms and about pages (public/legal), and where prices come from. */
export default function LegalOverlay({ page: wanted, onClose }) {
  const page = TITLES[wanted] ? wanted : 'about';
  return (
    <FullScreen title={TITLES[page]} onClose={onClose} maxWidth={640}>
      {page === 'prices' ? <AboutPrices /> : <Page page={page} />}
    </FullScreen>
  );
}

function Page({ page }) {
  const { open } = useNav();
  const [blocks, setBlocks] = useState(loaded.get(page) ?? null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (loaded.has(page)) return undefined;
    let live = true;
    load(page).then(
      (found) => live && setBlocks(found),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [page, tries]);

  function retry() {
    setFailed(false);
    setTries(tries + 1);
  }

  if (failed) return <EmptyState icon="cloud-offline-outline" title="This page didn’t load" text="Check your connection and try again." action={<Button label="Try again" onPress={retry} />} />;
  if (!blocks) return <Loading />;
  return (
    <>
      <View style={{ gap: space.md }}>
        {blocks.map((block, i) => (
          <Block key={i} block={block} />
        ))}
      </View>
      <Group>
        {['privacy', 'terms', 'about']
          .filter((other) => other !== page)
          .map((other) => (
            <Row key={other} title={TITLES[other]} onPress={() => open('legal', { page: other })} />
          ))}
      </Group>
    </>
  );
}

function Block({ block: { kind, parts } }) {
  const s = useStyles(styles);
  const text = parts.map((part, i) => <Part key={i} {...part} />);
  if (kind === 'heading') {
    return (
      <Text role="heading" aria-level={2} style={s.heading}>
        {text}
      </Text>
    );
  }
  if (kind === 'item') {
    return (
      <View style={{ flexDirection: 'row', gap: space.sm, paddingLeft: space.xs }}>
        <Text aria-hidden style={s.text}>
          •
        </Text>
        <Text style={[s.text, { flex: 1 }]}>{text}</Text>
      </View>
    );
  }
  return <Text style={kind === 'date' ? s.date : s.text}>{text}</Text>;
}

function Part({ text, bold, href }) {
  const s = useStyles(styles);
  const { open } = useNav();
  if (!href) return bold ? <Text style={s.bold}>{text}</Text> : text;
  const page = legalLink(href);
  const follow = () => (page ? open('legal', { page }) : Linking.openURL(href));
  return (
    <Text role="link" style={s.link} onPress={follow}>
      {text}
    </Text>
  );
}

const LINES = ['90%', '100%', '60%', '100%', '95%', '80%', '100%', '70%'];

const Loading = () => (
  <View style={{ gap: space.md }}>
    {LINES.map((width, i) => (
      <Skeleton key={i} width={width} />
    ))}
  </View>
);
