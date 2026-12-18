// Decides when the camera takes a picture by itself: once a new card is in the frame, still and in focus.
import { brightness, likeness, lookAt } from './analyze';
import { boxOf, quadOf } from './findCard';

// Focus scores (see sharpness), tuned on card pictures with simulated defocus and camera noise.
const SHARP = 0.45;
const SHARP_ENOUGH = 0.2; // for cameras that can't do better
const SAME = 0.55; // likeness above which it's still the card that was just taken
const JUMP = 0.035; // movement of a corner, as a share of the frame's width, that isn't holding still
const GAP_MS = 260; // the outline may flicker for this long
const CHANGED_MS = 220; // the last card has to be gone this long before another is looked for
const AGAIN_MS = 900; // and this long before one that looks just like it counts as a second copy
const BREAK_MS = 1500;
const HINT_MS = 4000;
const DARK = 38;

/**
 * Feed it every frame looked at: step({ t (ms), gray, w, h, found, sharp, cardPx, minPx, guide }), where `found` is
 * findCard's answer and `sharp` the focus inside it. It returns
 *   status   a key of STATUS_TEXT
 *   keep     true when this is the best frame so far of a card being held still: hold on to its picture
 *   capture  true when it's time to use the picture held on to
 * Tell it taken(frame) for pictures taken with the shutter.
 * steadyMs/frames: how long a sharp card must be still; patience: how long before a soft one will do.
 */
export function createAutoCapture({ steadyMs = 140, frames = 2, patience = 600, lastResort = 1300 } = {}) {
  let run = null; // the card being held still: { since, seen, n, box, sharp, best }
  let taken = null; // the last card taken: { look, quad, goneAt }
  let before = null; // the same, once it's gone: { look, goneAt }
  let idleSince = null; // since when there's been nothing taken

  const held = (box, w) => run && ['x', 'y'].every((k) => {
    const size = k === 'x' ? 'w' : 'h';
    return Math.abs(box[k] - run.box[k]) <= w * JUMP && Math.abs(box[k] + box[size] - run.box[k] - run.box[size]) <= w * JUMP;
  });

  function remember({ gray, w, h, found, guide }) {
    const quad = found?.quad ?? quadOf(guide);
    taken = { look: lookAt(gray, w, h, quad), quad, goneAt: null };
    before = null;
    run = null;
    idleSince = null;
  }

  /** True while the card that was just taken is still there. */
  function lingering({ t, gray, w, h, found }) {
    if (!taken) return false;
    const look = found && lookAt(gray, w, h, found.quad);
    const same = (found && likeness(look, taken.look) > SAME) || likeness(lookAt(gray, w, h, taken.quad), taken.look) > SAME;
    if (same) {
      // Follow it as it drifts about the frame.
      if (found) taken = { look, quad: found.quad, goneAt: null };
      else taken.goneAt = null;
      return true;
    }
    taken.goneAt ??= t;
    if (t - taken.goneAt < CHANGED_MS) return true;
    before = { look: taken.look, goneAt: taken.goneAt };
    taken = null;
    return false;
  }

  const stuck = (t) => t - idleSince >= HINT_MS;

  function idle(t, status, gray) {
    return { status: brightness(gray) < DARK ? 'dark' : stuck(t) ? 'tap' : status, keep: false, capture: false };
  }

  return {
    taken: remember,
    /** The owner wants another picture of the same card. */
    again() {
      run = taken = before = idleSince = null;
    },
    /** The camera is back after a break, probably still pointing at the card it took last. */
    resume(t) {
      const look = (taken ?? before)?.look;
      before = look ? { look, goneAt: t + BREAK_MS } : null;
      run = null;
      taken = null;
      idleSince = null;
    },
    step(frame) {
      const { t, gray, w, h, found, sharp, cardPx, minPx } = frame;
      if (lingering(frame)) return { status: 'next', keep: false, capture: false };
      idleSince ??= t;

      if (!found) {
        if (run && t - run.seen <= GAP_MS) return { status: 'steady', keep: false, capture: false };
        run = null;
        return idle(t, 'search', gray);
      }
      if (cardPx < minPx) {
        run = null;
        return idle(t, 'closer', gray);
      }

      const box = boxOf(found.quad);
      const look = lookAt(gray, w, h, found.quad);
      // A run belongs to one card: another one put down in the same place starts again.
      if (!held(box, w) || (run.look && likeness(look, run.look) <= SAME)) {
        run = { since: t, n: 0, box, best: 0, sharp: 0, seen: t, look: null };
      }
      // A second look at the card just taken, after a wobble: don't take it twice.
      if (before && t - before.goneAt < AGAIN_MS && likeness(look, before.look) > SAME) {
        remember(frame);
        return { status: 'next', keep: false, capture: false };
      }
      const rising = sharp > run.sharp * 1.15 && sharp < SHARP * 2;
      run.n++;
      run.seen = t;
      run.sharp = sharp;
      // Average the outline, so a slow drift isn't mistaken for holding still.
      run.box = Object.fromEntries(Object.entries(run.box).map(([k, v]) => [k, v * 0.8 + box[k] * 0.2]));
      const keep = run.n === 1 || sharp > run.best;
      if (keep) run.look = look;
      run.best = Math.max(run.best, sharp);

      const ms = t - run.since;
      const still = ms >= steadyMs && run.n >= frames;
      const capture =
        still &&
        ((run.best >= SHARP && (!rising || ms >= steadyMs * 2)) || (run.best >= SHARP_ENOUGH && ms >= patience) || ms >= lastResort);
      if (capture) {
        remember(frame);
        return { status: 'got', keep, capture };
      }
      return { status: stuck(t) ? 'tap' : sharp >= SHARP || ms < steadyMs * 2 ? 'steady' : 'focus', keep, capture };
    },
  };
}
