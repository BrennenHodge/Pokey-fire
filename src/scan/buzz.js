import * as Haptics from 'expo-haptics';

/** A light tap in the hand. */
export function buzz() {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** A double tap in the hand: something went right. */
export function cheer() {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}
