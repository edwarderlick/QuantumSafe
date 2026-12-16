/** Persist a successful legacy rescue: owner + chain + old account. */

function movedKey(owner, chainId, oldAccount) {
  return `quantumsafe_legacy_moved_${Number(chainId)}_${String(owner).toLowerCase()}_${String(oldAccount).toLowerCase()}`;
}

export function readLegacyMoved(owner, chainId, oldAccount) {
  if (!owner || !oldAccount || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(movedKey(owner, chainId, oldAccount));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      txHash: parsed.txHash || '',
      amount: parsed.amount || '',
      at: parsed.at || 0,
    };
  } catch {
    return null;
  }
}

export function writeLegacyMoved(owner, chainId, oldAccount, { txHash, amount } = {}) {
  if (!owner || !oldAccount || typeof localStorage === 'undefined') return;
  localStorage.setItem(
    movedKey(owner, chainId, oldAccount),
    JSON.stringify({
      txHash: txHash || '',
      amount: amount || '',
      at: Date.now(),
    })
  );
}
