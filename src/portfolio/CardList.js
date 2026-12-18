// A long list of equal-height rows that only draws the part near the screen, under a header that
// scrolls away and a toolbar that sticks to the top. Stays quick with thousands of cards.
import React, { memo, useCallback, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { Platform, ScrollView, useWindowDimensions, View } from 'react-native';
import { space } from '../theme';
import { usePull } from './pull';

// Rows are drawn a few at a time, so scrolling past one row doesn't redraw anything.
const CHUNK_ROWS = 4;
// How far beyond the screen rows are ready, in screen heights.
const AHEAD = 1.25;

const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

const Chunk = memo(
  function Chunk({ items, columns, rowHeight, gap, renderItem, top }) {
    const rows = [];
    for (let i = 0; i < items.length; i += columns) rows.push(items.slice(i, i + columns));
    return (
      <View style={{ position: 'absolute', top, left: 0, right: 0 }}>
        {rows.map((row) => (
          <View key={row[0].id} style={{ height: rowHeight, flexDirection: 'row', gap }}>
            {row.map(renderItem)}
          </View>
        ))}
      </View>
    );
  },
  (a, b) => a.columns === b.columns && a.rowHeight === b.rowHeight && a.gap === b.gap && a.renderItem === b.renderItem && a.top === b.top && sameList(a.items, b.items),
);

/**
 * `renderItem(item)` must be stable (useCallback) and its item `rowHeight` tall. `gutter` is the side margin.
 * `fill` leaves room under a short list, so the toolbar can stay at the top while searching.
 * ref: { toToolbar() } brings the toolbar to the top, if the page is scrolled past it (or always with `true`).
 */
export default function CardList({ ref, items, columns = 1, rowHeight, gap = 0, gutter = 0, maxWidth, renderItem, header, toolbar, footer, empty, fill, refreshing, onRefresh, bottom = space.xxl }) {
  const { height: windowHeight } = useWindowDimensions();
  const scroller = useRef(null);
  // Until the header has been measured, assume it fills most of the first screen.
  const at = useRef({ y: 0, height: windowHeight, header: 500, toolbar: 100 });
  const chunkHeight = rowHeight * CHUNK_ROWS;
  const perChunk = columns * CHUNK_ROWS;

  const measure = useCallback(() => {
    const { y, height, header: above, toolbar: bar } = at.current;
    const from = y - above - bar;
    return { first: Math.max(0, Math.floor((from - height * AHEAD) / chunkHeight)), last: Math.floor((from + height * (1 + AHEAD)) / chunkHeight) };
  }, [chunkHeight]);
  const [range, setRange] = useState(measure);
  const update = useCallback(() => {
    setRange((old) => {
      const next = measure();
      return old.first === next.first && old.last === next.last ? old : next;
    });
  }, [measure]);
  useLayoutEffect(update, [update, items]);

  const note = (key) => (e) => {
    at.current[key] = e.nativeEvent.layout.height;
    update();
  };

  useImperativeHandle(ref, () => ({
    toToolbar(always) {
      // Once the page has been drawn with whatever just changed.
      requestAnimationFrame(() => {
        const top = at.current.header;
        if (always || at.current.y > top) scroller.current?.scrollTo({ y: top, animated: false });
      });
    },
  }));

  const pull = usePull({ scroller, refreshing, onRefresh });
  const count = Math.ceil(items.length / perChunk);
  const chunks = [];
  for (let c = Math.min(range.first, Math.max(0, count - 1)); c <= range.last && c < count; c++) chunks.push(c);
  const column = { width: '100%', maxWidth, alignSelf: 'center' };

  return (
    <View style={{ flex: 1 }}>
      {pull.indicator}
      <ScrollView
        ref={scroller}
        stickyHeaderIndices={[1]}
        keyboardShouldPersistTaps="handled"
        // In a browser every scroll counts as a drag, even the page moving while you type.
        keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
        refreshControl={pull.refreshControl}
        scrollEventThrottle={16}
        onLayout={note('height')}
        onScroll={(e) => {
          at.current.y = e.nativeEvent.contentOffset.y;
          update();
        }}
        contentContainerStyle={{ flexGrow: 1 }}
      >
        <View onLayout={note('header')}>
          <View style={column}>{header}</View>
        </View>
        <View onLayout={note('toolbar')}>{toolbar ? <View style={column}>{toolbar}</View> : null}</View>
        <View style={fill && { minHeight: at.current.height - at.current.toolbar }}>
          {items.length ? (
            <View style={[column, { paddingHorizontal: gutter }]}>
              <View style={{ height: Math.ceil(items.length / columns) * rowHeight }}>
                {chunks.map((c) => (
                  <Chunk key={c} top={c * chunkHeight} items={items.slice(c * perChunk, (c + 1) * perChunk)} columns={columns} rowHeight={rowHeight} gap={gap} renderItem={renderItem} />
                ))}
              </View>
            </View>
          ) : (
            empty
          )}
        </View>
        <View style={[column, { paddingBottom: bottom, marginTop: 'auto' }]}>{footer}</View>
      </ScrollView>
    </View>
  );
}
