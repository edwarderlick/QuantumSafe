const listeners = new Set();

export function subscribeTxStage(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function reportTxStage(stage, detail = {}) {
  const payload = { stage, ...detail };
  for (const fn of listeners) {
    try { fn(payload); } catch { /* stage listeners must not break the tx */ }
  }
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent('qs:tx-stage', { detail: payload }));
  } catch {
    /* jsdom / test windows without CustomEvent */
  }
}
