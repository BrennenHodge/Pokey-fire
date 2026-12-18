// Somebody coming back to sign in, from Google or from a link in an email. Both open /signin, with what
// they carry after the #. It's read once, as the app starts, and taken out of the address straight away.
import { randomId } from '../store/random';

const KEY = 'pf-google';
const GOOGLE = 'https://accounts.google.com/o/oauth2/v2/auth';
const TRIP_LASTS = 15 * 60_000;

const FAILED = { kind: 'problem', message: 'Signing in with Google didn’t work. Please try again.' };

function takeTrip() {
  try {
    const trip = JSON.parse(localStorage.getItem(KEY));
    localStorage.removeItem(KEY);
    return trip && Date.now() - trip.at < TRIP_LASTS ? trip : null;
  } catch {
    return null;
  }
}

export function readArrival(hash, trip) {
  const params = new URLSearchParams(hash.slice(1));
  if (params.has('link')) return { kind: 'link', link: params.get('link') };
  // Closing Google's page isn't a problem.
  if (params.get('error') === 'access_denied') return { kind: 'nothing' };
  if (!params.has('id_token')) return params.has('error') ? FAILED : { kind: 'nothing' };
  if (!trip || params.get('state') !== trip.state) return FAILED;
  return { kind: 'google', credential: params.get('id_token'), nonce: trip.nonce };
}

let found = null;
if (typeof window !== 'undefined' && window.location?.pathname === '/signin') {
  found = readArrival(window.location.hash, takeTrip());
  window.history.replaceState(null, '', '/');
}

/** { kind: 'google', credential, nonce }, { kind: 'link', link }, { kind: 'problem', message }, { kind: 'nothing' } or null. */
export const arrival = () => found;
/** It has been dealt with. */
export const arrived = () => {
  found = null;
};

/** Goes to Google, which sends the browser back to /signin. */
export async function goToGoogle(clientId) {
  const trip = { state: randomId(24), nonce: randomId(32), at: Date.now() };
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(trip.nonce));
  try {
    localStorage.setItem(KEY, JSON.stringify(trip));
  } catch {
    throw new Error('Your browser isn’t letting Poke Fire save, which Google sign-in needs. Use your email instead.');
  }
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${window.location.origin}/signin`,
    response_type: 'id_token',
    scope: 'openid email',
    state: trip.state,
    nonce: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''),
    prompt: 'select_account',
  });
  window.location.assign(`${GOOGLE}?${query}`);
}
