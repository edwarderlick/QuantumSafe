export const PENDING_CREATE_PREFIX = 'quantumsafe_pending_create';

function storageOf(storage) {
  if (storage) return storage;
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function pendingCreateStorageKey(chainId, owner) {
  return `${PENDING_CREATE_PREFIX}_${Number(chainId)}_${String(owner || '').toLowerCase()}`;
}

export function readPendingCreate(owner, chainId, storage) {
  const s = storageOf(storage);
  if (!s || !owner) return null;
  try {
    const raw = s.getItem(pendingCreateStorageKey(chainId, owner));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.hash || !/^0x[0-9a-fA-F]{64}$/.test(parsed.hash)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writePendingCreate(owner, chainId, record, storage) {
  const s = storageOf(storage);
  if (!s || !owner || !record?.hash) return;
  try {
    s.setItem(pendingCreateStorageKey(chainId, owner), JSON.stringify({
      hash: record.hash,
      accountAddress: record.accountAddress || '',
      salt: String(record.salt ?? '0'),
      ts: record.ts || Date.now(),
    }));
  } catch {
    /* quota / private mode */
  }
}

export function clearPendingCreate(owner, chainId, storage) {
  const s = storageOf(storage);
  if (!s || !owner) return;
  try {
    s.removeItem(pendingCreateStorageKey(chainId, owner));
  } catch {
    /* ignore */
  }
}

function receiptLooksFailed(receipt) {
  const status = receipt?.status;
  return status === 'reverted' || status === 0 || status === 0n || status === '0x0' || status === '0';
}

/** Clear a saved create hash only after the chain has rejected it. Keep it while confirmation is still pending. */
export function shouldClearFailedPendingCreate(err) {
  if (!err) return false;
  if (receiptLooksFailed(err.receipt)) return true;
  const msg = `${err.shortMessage || ''} ${err.message || ''} ${err.name || ''} ${err.code || ''}`;
  if (/timed?\s*out|timeout|WaitForTransactionReceiptTimeout|could not be found within|still pending|not yet mined/i.test(msg)) {
    return false;
  }
  return /reverted|no bytecode|did not deploy|execution reverted|status:\s*reverted/i.test(msg);
}

/** Estimate CREATE2 deployment instead of capping larger v2 accounts at v1 gas. */
export async function preflightAccountDeployment(client, request) {
  const estimate = await client.estimateContractGas(request);
  if (typeof estimate !== 'bigint' || estimate <= 0n) {
    throw new Error('Could not estimate account creation gas. Nothing was submitted; please try again.');
  }
  // Round up a 25% margin; unused gas is not charged.
  const gas = estimate + (estimate + 3n) / 4n;
  await client.simulateContract({ ...request, gas });
  return gas;
}
