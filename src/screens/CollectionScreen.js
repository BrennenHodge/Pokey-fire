import React from 'react';
import Showcase from '../portfolio/Showcase';
import { Button } from '../ui';

/** Your own portfolio: the showcase plus sharing and price updates. */
export default function CollectionScreen({ name, items, lastRefresh, refreshing, onRefresh, onShare, onOpenItem, onScan }) {
  return (
    <Showcase
      owner
      name={name}
      items={items}
      lastRefresh={lastRefresh}
      refreshing={refreshing}
      onRefresh={onRefresh}
      onShare={onShare}
      onOpenItem={onOpenItem}
      emptyAction={<Button icon="scan" label="Scan your first card" onPress={onScan} />}
    />
  );
}
