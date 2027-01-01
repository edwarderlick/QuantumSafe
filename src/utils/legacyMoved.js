/** Persist a successful legacy rescue: owner + chain + old account. */

/** Formats as 0.0000 at 4 decimals; too small to pay another UserOp on these testnets. */
export const LEGACY_DUST_WEI = 50_000_000_000_000n; // 0.00005 native

/** True when leftover cannot be moved (0, below rescue gas, or below display precision). */
export function isUnspendableLegacyBalance(balance, buffer) {
  let bal = 0n;
  try {
    bal = BigInt(balance ?? 0);
  } catch {
    return true;
  }
  if (bal <= 0n) return true;
  if (buffer != null && buffer !== '') {
    try {
      if (bal <= BigInt(buffer)) return true;
    } catch {
      /* ignore a bad buffer and still apply the display dust floor */
    }
  }
  return bal < LEGACY_DUST_WEI;
}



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
      remainingBalanceWei: parsed.remainingBalanceWei ?? null,
      blockNumber: parsed.blockNumber ?? null,
    };
  } catch {
    return null;
  }
}

export function writeLegacyMoved(owner, chainId, oldAccount, { txHash, amount, remainingBalanceWei = null, blockNumber = null, at = Date.now() } = {}) {
  if (!owner || !oldAccount || typeof localStorage === 'undefined') return;
  localStorage.setItem(
    movedKey(owner, chainId, oldAccount),
    JSON.stringify({
      txHash: txHash || '',
      amount: amount || '',
      at,
      remainingBalanceWei: remainingBalanceWei == null ? null : String(remainingBalanceWei),
      blockNumber: blockNumber == null ? null : String(blockNumber),
    })
  );
}

function skippedKey(owner, chainId) {
  return `quantumsafe_legacy_skipped_${Number(chainId)}_${String(owner).toLowerCase()}`;
}

export function readSkippedLegacyAccounts(owner, chainId) {
  if (!owner || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(skippedKey(owner, chainId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((a) => String(a).toLowerCase()).filter(Boolean);
  } catch {
    return [];
  }
}

export function isLegacySkipped(owner, chainId, account) {
  if (!account) return false;
  return readSkippedLegacyAccounts(owner, chainId).includes(String(account).toLowerCase());
}

export function skipLegacyAccounts(owner, chainId, accounts) {
  if (!owner || typeof localStorage === 'undefined') return [];
  const next = new Set(readSkippedLegacyAccounts(owner, chainId));
  for (const item of accounts || []) {
    if (item) next.add(String(item).toLowerCase());
  }
  const list = [...next];
  localStorage.setItem(skippedKey(owner, chainId), JSON.stringify(list));
  return list;
}

export function clearSkippedLegacyAccounts(owner, chainId) {
  if (!owner || typeof localStorage === 'undefined') return;
  localStorage.removeItem(skippedKey(owner, chainId));
}

export function hasSkippedLegacyAccounts(owner, chainId) {
  return readSkippedLegacyAccounts(owner, chainId).length > 0;
}

// A confirmed sweep deliberately leaves its gas reserve behind. Only a balance
// above that verified remainder should prompt another migration.
export function isConfirmedMoveRemainder(balance, record) {
  if (!record?.txHash || record.remainingBalanceWei == null || record.blockNumber == null) return false;
  try { return BigInt(balance) >= 0n && BigInt(record.remainingBalanceWei) >= 0n && BigInt(balance) <= BigInt(record.remainingBalanceWei); }
  catch { return false; }
}
export async function reconcileLegacyMove(owner, chainId, account, client) {
  const record = readLegacyMoved(owner, chainId, account);
  if (!record?.txHash || record.remainingBalanceWei != null && record.blockNumber != null) return record;
  const receipt = await client.getTransactionReceipt({ hash: record.txHash });
  if (receipt.status !== 'success' || receipt.blockNumber == null) return record;
  const remainder = await client.getBalance({ address: account, blockNumber: receipt.blockNumber });
  const updated = { ...record, remainingBalanceWei: String(remainder), blockNumber: String(receipt.blockNumber) };
  writeLegacyMoved(owner, chainId, account, updated);
  return updated;
}
