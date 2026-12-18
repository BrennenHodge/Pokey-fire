// Browsers refuse to vibrate before the page has been touched, and iPhones never do.
const may = () => navigator.userActivation?.hasBeenActive !== false;

/** A light tap in the hand, where the phone can do it. */
export function buzz() {
  if (may()) navigator.vibrate?.(14);
}

/** A double tap in the hand: something went right. */
export function cheer() {
  if (may()) navigator.vibrate?.([18, 60, 34]);
}
