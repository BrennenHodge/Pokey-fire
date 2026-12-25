// The pictures of the intro: the camera's view of some cards on a table, drawn with the scanner's own outlines and price
// tags so that it looks the same when the real one opens. The cards are made up (none is anyone's artwork).
import React from 'react';
import { Animated, Image, StyleSheet, Text, View } from 'react-native';
import { Outline, Tag } from '../scan/Viewfinder';
import { money, palettes, radius, space, tabular, type } from '../theme';
import { Icon } from '../ui';
import cinder from './cinder.jpg';
import night from './night.jpg';
import sprout from './sprout.jpg';
import storm from './storm.jpg';
import table from './table.jpg';
import tide from './tide.jpg';

const c = palettes.dark;
const GREEN = '#4ade80';
const SHAPE = 480 / 670;

const CARDS = {
  cinder: { image: cinder, name: 'Cinder Peak', kind: 'Holo', price: 184.2 },
  tide: { image: tide, name: 'Tidewake', kind: 'Reverse holo', price: 42.5 },
  sprout: { image: sprout, name: 'Sproutling', kind: 'Normal', price: 3.75 },
  storm: { image: storm, name: 'Stormcall', kind: 'Holo', price: 67.1 },
  night: { image: night, name: 'Nightveil', kind: 'Holo', price: 26.4 },
};
// Where the cards of the second picture lie: the middle of each, in shares of the picture, and how far it's turned.
const SPREAD = [
  ['cinder', 0.24, 0.3, -9],
  ['night', 0.72, 0.25, 13],
  ['tide', 0.5, 0.5, 4],
  ['sprout', 0.23, 0.76, 11],
  ['storm', 0.77, 0.73, -14],
];
// What the collection was worth, from first to last, in shares of the chart's height.
const LINE = [0.1, 0.16, 0.13, 0.24, 0.3, 0.27, 0.42, 0.5, 0.46, 0.6, 0.72, 0.69, 0.86, 0.94];

const s = StyleSheet.create({
  fill: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  card: { position: 'absolute', boxShadow: '0px 6px 16px rgba(0,0,0,0.5)' },
  found: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.md, padding: 10, paddingRight: space.lg, borderRadius: radius.lg, backgroundColor: c.raised, boxShadow: c.lift },
  name: { ...type.label, color: c.text },
  sub: { ...type.small, ...tabular, lineHeight: 18, color: c.muted },
  sheet: { alignSelf: 'center', gap: space.md, padding: space.lg, borderRadius: radius.xl, backgroundColor: c.panel, borderWidth: 1, borderColor: c.line },
  total: { ...type.display, ...tabular, color: c.text },
  up: { ...type.label, ...tabular, color: c.good },
  point: { position: 'absolute', height: 3, borderRadius: 1.5, backgroundColor: GREEN },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});

/** A card lying at x, y (its middle), turned by `turn` degrees, with what the scanner says about it. */
function Lying({ card, x, y, width, turn }) {
  const { image, price } = CARDS[card];
  const height = width / SHAPE;
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const corner = (u, v) => [x + u * width * cos - v * height * sin, y + u * width * sin + v * height * cos];
  return (
    <>
      <View style={[s.card, { left: x - width / 2, top: y - height / 2, width, height, borderRadius: width * 0.05, transform: [{ rotate: `${turn}deg` }] }]}>
        <Image source={image} style={{ width, height, borderRadius: width * 0.05 }} />
      </View>
      <Outline quad={[corner(-0.5, -0.5), corner(0.5, -0.5), corner(0.5, 0.5), corner(-0.5, 0.5)]} color={GREEN} />
      <Tag x={x} y={y} text={money(price)} done />
    </>
  );
}

const Table = ({ children }) => (
  <>
    <Image source={table} resizeMode="cover" style={s.fill} />
    {children}
  </>
);

/** One card, named and priced. slide(d): moves what's in front by d pixels against the swipe, for depth. */
export function OneCard({ w, h, top, slide }) {
  const { name, kind } = CARDS.cinder;
  const room = h - top - 84;
  const width = Math.min(w * 0.56, room * 0.9 * SHAPE, 300);
  return (
    <Table>
      <Animated.View style={[s.fill, slide(26)]}>
        <Lying card="cinder" x={w / 2} y={top + room / 2} width={width} turn={-7} />
      </Animated.View>
      <Animated.View style={[s.found, { bottom: 18 }, slide(60)]}>
        <Icon name="checkmark-circle" size={28} color={GREEN} />
        <View>
          <Text style={s.name}>{name}</Text>
          <Text style={s.sub}>{`${kind} · Added to your collection`}</Text>
        </View>
      </Animated.View>
    </Table>
  );
}

/** Five at once. */
export function ManyCards({ w, h, top, slide }) {
  const [boxW, boxH] = [Math.min(w, 560), h - top];
  const width = Math.min(boxW * 0.31, boxH * 0.35 * SHAPE);
  return (
    <Table>
      {SPREAD.map(([card, x, y, turn], i) => (
        <Animated.View key={card} style={[s.fill, slide(18 + i * 9)]}>
          <Lying card={card} x={(w - boxW) / 2 + x * boxW} y={top + y * boxH} width={width} turn={turn} />
        </Animated.View>
      ))}
    </Table>
  );
}

/** The collection, added up. */
export function Collection({ w, h, top, slide }) {
  const width = Math.min(w - 40, 400);
  const inside = width - space.lg * 2 - 2;
  const room = h - top;
  const rows = Math.max(0, Math.min(3, Math.floor((room - 230) / 58)));
  const chart = Math.max(32, Math.min(110, room - 170 - rows * 58));
  const total = Object.values(CARDS).reduce((sum, card) => sum + card.price, 0);
  const at = (i) => [(i / (LINE.length - 1)) * inside, chart - 3 - LINE[i] * (chart - 6)];
  return (
    <View style={[s.fill, { paddingTop: top, justifyContent: 'center' }]}>
      <Animated.View style={[s.sheet, { width }, slide(30)]}>
        <View>
          <Text style={s.sub}>Your collection</Text>
          <Text style={s.total}>{money(total)}</Text>
          <Text style={s.up}>Up $28.40 this month</Text>
        </View>
        <View style={{ height: chart }}>
          {LINE.slice(1).map((_, i) => {
            const [[x, y], [x2, y2]] = [at(i), at(i + 1)];
            const length = Math.hypot(x2 - x, y2 - y) + 3;
            return <View key={i} style={[s.point, { width: length, left: (x + x2 - length) / 2, top: (y + y2 - 3) / 2, transform: [{ rotate: `${Math.atan2(y2 - y, x2 - x)}rad` }] }]} />;
          })}
        </View>
        {['cinder', 'storm', 'tide'].slice(0, rows).map((key) => (
          <View key={key} style={s.row}>
            <Image source={CARDS[key].image} style={{ width: 32, height: 32 / SHAPE, borderRadius: 3 }} />
            <View style={{ flex: 1 }}>
              <Text style={s.name}>{CARDS[key].name}</Text>
              <Text style={s.sub}>{CARDS[key].kind}</Text>
            </View>
            <Text style={[s.name, tabular]}>{money(CARDS[key].price)}</Text>
          </View>
        ))}
      </Animated.View>
    </View>
  );
}
