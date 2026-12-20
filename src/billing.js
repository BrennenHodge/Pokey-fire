// Whether this person has Pro, and buying it. Purchases go through RevenueCat: the App Store and Google
// Play in the apps, Stripe on the web. Billing is on only where the server has a RevenueCat key for this
// platform (/api/config); anywhere else everything is unlocked. What Pro includes is in pro.js.
import { useSyncExternalStore } from 'react';
import { Linking, Platform } from 'react-native';
import { readInfo, readPlans, stillPro } from './billingInfo';
import { getConfig } from './config';
import { canUse } from './pro';
import { getSetting, setSetting } from './store';

const SAVED = 'billing'; // on this device: { on, pro, expires, renews }, for starting without a connection

let key = null; // RevenueCat's key for this platform, once the server has given one
let sdk = null; // react-native-purchases, loaded only when it's needed: it's bigger than the rest of the app
let connecting = null;
let starting = null;
let wanted; // the account's billing id to use, null for none; undefined until an account has been heard of
let who = null; // the billing id RevenueCat is using now
let state = { on: false, pro: false, ready: false, expires: null, renews: false, manageUrl: null };
const listeners = new Set();

function set(patch, keep = false) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
  if (keep) setSetting(SAVED, { on: state.on, pro: state.pro, expires: state.expires, renews: state.renews });
}

const learn = (info) => set({ ...readInfo(info), on: true, ready: true }, true);

// On the web Pro always belongs to an account (the upgrade page asks for one), so a visitor without one has
// nothing to look up, and RevenueCat waits until they sign in or open that page.
const needed = () => Platform.OS !== 'web' || Boolean(wanted);

function connect() {
  connecting ||= (async () => {
    const { default: Purchases } = await import('react-native-purchases');
    Purchases.configure({ apiKey: key, appUserID: wanted || undefined });
    who = wanted || null;
    Purchases.addCustomerInfoUpdateListener(learn);
    sdk = Purchases;
  })().catch((err) => {
    connecting = null;
    throw err;
  });
  return connecting;
}

async function load() {
  await connect();
  learn(await sdk.getCustomerInfo());
  await follow();
}

// Pro belongs to the account when there is one, so it's there on every device that's signed in.
async function follow() {
  if (!sdk || (wanted || null) === who) return;
  const next = wanted || null;
  try {
    learn(next ? (await sdk.logIn(next)).customerInfo : await sdk.logOut());
    who = next;
  } catch {
    // Still whoever it was. The next start, or the next change of account, tries again.
  }
}

/** Finds out whether billing is on and whether this person has Pro. Call once the store is loaded. */
export function startBilling() {
  starting ||= (async () => {
    const saved = getSetting(SAVED);
    if (saved?.on) set({ on: true, pro: stillPro(saved), expires: saved.expires ?? null, renews: Boolean(saved.renews) });
    try {
      key = (await getConfig()).billing?.[Platform.OS] || null;
      if (!key) {
        set({ on: false, pro: false, ready: true }, true);
        return;
      }
      // Pro is on sale here from now on, whether or not RevenueCat answers: blocking it mustn't unlock anything.
      set({ on: true }, true);
      if (needed()) await load();
      else set({ pro: false, ready: true, expires: null, renews: false }, true);
    } catch {
      starting = null; // what was known last time stands; opening the upgrade page tries again
    }
  })();
  return starting;
}

/** Tells billing whose account this device is signed in to: its `billing` id, or null. */
export function setBillingUser(id) {
  const signedOut = wanted && !id;
  wanted = id || null;
  // Pro went with the account. If this device bought it without one, "Restore a purchase" brings it back.
  if (signedOut && state.on) set({ pro: false, expires: null, renews: false, manageUrl: null }, true);
  if (sdk) follow();
  else if (key && needed()) load().catch(() => {});
}

async function ready() {
  await startBilling();
  if (key && !sdk) await load().catch(() => {});
  if (!sdk) throw new Error('Purchases aren’t available right now. Check your connection and try again.');
  return sdk;
}

const friendly = (err) => new Error(err?.code === 'NETWORK_ERROR' || /network/i.test(err?.message || '') ? 'That needs a connection. Try again in a moment.' : 'That purchase didn’t go through. You haven’t been charged.');

/** The plans on sale: [{ kind: 'year' | 'month' | 'lifetime', price, amount, currency, trial, pkg }]. */
export async function plans() {
  const Purchases = await ready();
  return readPlans((await Purchases.getOfferings()).current);
}

/** Buys a plan from plans(). Resolves to whether they now have Pro: false when they backed out. */
export async function buy(plan) {
  const Purchases = await ready();
  try {
    learn((await Purchases.purchasePackage(plan.pkg)).customerInfo);
    return state.pro;
  } catch (err) {
    if (err?.userCancelled) return false;
    throw friendly(err);
  }
}

/** Looks for a purchase made before, on another phone or a reinstall. Resolves to whether Pro was found. */
export async function restore() {
  const Purchases = await ready();
  try {
    learn(await Purchases.restorePurchases());
  } catch {
    throw new Error('We couldn’t check for purchases. Try again in a moment.');
  }
  return state.pro;
}

/** Opens the place where the subscription is changed or cancelled. False if there isn't one to open. */
export async function manage() {
  if (!state.manageUrl) return false;
  await Linking.openURL(state.manageUrl);
  return true;
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const get = () => state;

/** { on, pro, ready, expires, renews, manageUrl } */
export const useBilling = () => useSyncExternalStore(subscribe, get, get);

/** Whether this person can use a feature from pro.js. */
export const useCan = (feature) => canUse(feature, useBilling());
