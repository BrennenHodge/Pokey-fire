// What both live cameras (CardCamera.web.js and CardCamera.js) do with each picture: find every card in it, read the ones
// we don't know yet, and take each card once. No guide to line up with and no button to press.
import { createWatcher } from './live';

const MOST_READS = 4;
const READING_MS = 220; // about how long to spend reading before looking again, so the outlines keep up with the cards

/**
 * recognizer: this device's. settings(): { auto: take cards without being told to, foreign: they're not in English }
 * One of these outlives the camera, which closes while another page is open, so a card isn't taken again on the way back.
 */
export function createScanLoop({ recognizer, settings, now = Date.now }) {
  const watcher = createWatcher({ foreign: () => settings().foreign, quiet: () => !settings().auto });
  let each = READING_MS / 2; // how long reading one card takes here
  let pressed = false;

  return {
    /**
     * One picture. view: the part of it to look in. onMarks(marks): the outlines, as soon as they're known.
     * Resolves to { shots: what to take (see live.js), pressed: whether the owner asked for them, status }.
     */
    async step(picture, view, onMarks) {
      const byHand = pressed;
      pressed = false;
      const seen = now();
      const { cards, light } = await recognizer.look(picture, view);
      watcher.look(seen, cards, light);
      onMarks(watcher.marks());
      const wanted = watcher.next(byHand ? 12 : Math.max(1, Math.min(MOST_READS, Math.floor(READING_MS / each))));
      let shots = [];
      if (wanted.length) {
        const t0 = now();
        const reads = await recognizer.read(wanted.map((w) => w.quad));
        each = each * 0.7 + ((now() - t0) / wanted.length) * 0.3;
        shots = watcher.heard(now(), reads.map((read, i) => ({ ...read, id: wanted[i].id })));
      }
      if (byHand) {
        const others = watcher.takeAll(now());
        if (!shots.length || others.some((s) => s.kind !== 'again')) shots.push(...others);
      }
      if (shots.length) onMarks(watcher.marks());
      return { shots, pressed: byHand, status: watcher.status() };
    },
    /** The owner pressed the button: the next picture's cards are taken. */
    press() {
      pressed = true;
    },
    pause() {
      pressed = false;
      watcher.pause();
    },
    /** Take these cards once more: again(refs). */
    again: watcher.again,
    /** How long to wait before the next picture, given how long this one took: a phone that never rests gets hot. */
    rest: (took) => (watcher.idle(now()) > 8000 ? 250 : Math.max(16, took * 0.25)),
  };
}
