// One card, full size, on a dark backdrop: its artwork, what it's worth and where it
// ranks in the portfolio.
import React from 'react';
import { Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { itemValue } from '../collection';
import { hiRes, percent } from '../portfolio';
import { money, ORANGE } from '../theme';
import { Button } from '../ui';
import HoloCard from './HoloCard';

const st = {
  safe: { flex: 1, backgroundColor: '#0a0a0c' },
  close: { alignSelf: 'flex-end', padding: 14 },
  page: { alignItems: 'center', gap: 18, paddingHorizontal: 20, paddingBottom: 32, flexGrow: 1, justifyContent: 'center' },
  name: { color: '#ffffff', fontSize: 24, fontWeight: '900', textAlign: 'center' },
  muted: { color: 'rgba(255,255,255,0.72)', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  value: { color: ORANGE, fontSize: 36, fontWeight: '900', textAlign: 'center', fontVariant: ['tabular-nums'] },
};

export default function Spotlight({ item, rank, count, total, onManage, onClose }) {
  const { width, height } = useWindowDimensions();
  const cardW = Math.round(Math.max(150, Math.min(320, width - 96, (height - 330) * (63 / 88))));
  const value = itemValue(item);
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={st.safe}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={st.close} hitSlop={8}>
          <Ionicons name="close" size={28} color="#ffffff" />
        </Pressable>
        <ScrollView contentContainerStyle={st.page}>
          <HoloCard uri={hiRes(item.image)} preview={item.image} width={cardW} name={item.name} caption={item.setName} interactive sweep sweepDelay={0.25} eager />
          <View style={{ gap: 4, maxWidth: 420 }}>
            <Text style={st.name}>{item.name}</Text>
            <Text style={st.muted}>
              {[item.setName && `${item.setName}${item.number ? ` #${item.number}` : ''}`, item.rarity, item.variantLabel].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <View style={{ gap: 2 }}>
            <Text style={st.value}>{item.price ? `${item.priceSource === 'cardmarket' ? '≈ ' : ''}${money(value)}` : 'No price yet'}</Text>
            {item.quantity > 1 ? <Text style={st.muted}>{item.quantity} copies at {money(item.price)} each</Text> : null}
            {rank && value > 0 ? (
              <Text style={st.muted}>
                Number {rank} of {count} by value · {percent(total ? value / total : 0)} of the portfolio
              </Text>
            ) : null}
          </View>
          {onManage ? <Button secondary icon="pricetag-outline" label="Price details and edit" onPress={onManage} style={{ alignSelf: 'stretch', maxWidth: 420, width: '100%' }} /> : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
