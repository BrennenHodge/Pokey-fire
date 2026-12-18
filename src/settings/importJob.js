// The import that's running. It lives outside the page, so closing the page doesn't stop it.
import { useSyncExternalStore } from 'react';
import { applyImport, getSetting, setSetting } from '../store';
import { addsCopies, rememberImport, runImport } from './importInfo';

const IDLE = { state: 'idle' };
let job = IDLE;
const listeners = new Set();

function set(next) {
  job = next;
  listeners.forEach((fn) => fn());
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** { state: 'idle' | 'running' | 'done' | 'failed', done, total, added, unmatched, message } */
export const useImportJob = () => useSyncExternalStore(subscribe, () => job, () => job);

/**
 * `id` is the file's fingerprint. `from` is how many of its rows an import that was cut short had saved.
 * `before` is the result so far, when trying the rows that failed again.
 */
export async function startImport(preview, id, { from = 0, before = null } = {}) {
  if (job.state === 'running') return;
  const total = from + preview.rows.length;
  // Noted as it goes, so that closing the app half way and importing the file again doubles nothing.
  async function remember(done) {
    if (addsCopies(preview)) await setSetting('imports', rememberImport(getSetting('imports'), id, Date.now(), done < total ? done : undefined));
  }
  set({ state: 'running', done: 0, total: preview.rows.length, stopping: false });
  try {
    const { added, unmatched } = await runImport(preview, applyImport, {
      onProgress: (p) => {
        set({ ...job, ...p });
        remember(before ? total : from + p.done);
      },
      stopped: () => job.stopping,
    });
    set({ state: 'done', preview, id, added: (before?.added ?? 0) + added, unmatched: [...(before?.unmatched ?? []), ...unmatched] });
  } catch (err) {
    set({ state: 'failed', preview, id, message: err.message });
  }
}

export function stopImport() {
  if (job.state === 'running') set({ ...job, stopping: true });
}

export function clearImport() {
  if (job.state !== 'running') set(IDLE);
}
