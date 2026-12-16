/** Local Winternitz OTS spent-leaf ledger. On-chain isLeafUsed is still the final guard. */

export const MAX_WOTS_LEAVES = 16;
export const SPENT_LEAF_PREFIX = 'quantumsafe_spent_leaves';

let storageOverride = null;
let beforeSpentWrite = null;

export function setSpentLeafStorage(storage) {
  storageOverride = storage || null;
}

/** Test hook: runs after the first read in markLeafSpent, before the merge write. */
export function setBeforeSpentWrite(fn) {
  beforeSpentWrite = typeof fn === 'function' ? fn : null;
}

export function wotsAccountLockName(chainId, accountAddress) {
  return `quantumsafe_wots_${chainId}_${String(accountAddress || '').toLowerCase()}`;
}

export async function withWotsAccountLock(chainId, accountAddress, fn) {
  const name = wotsAccountLockName(chainId, accountAddress);
  const locks = typeof navigator !== 'undefined' ? navigator.locks : null;
  if (locks && typeof locks.request === 'function') {
    return locks.request(name, fn);
  }
  return fn();
}

function spendRecordFailed(message, cause) {
  const err = new Error(message);
  err.code = 'LEAF_SPEND_RECORD_FAILED';
  if (cause) err.cause = cause;
  return err;
}

function store() {
  if (storageOverride) return storageOverride;
  if (typeof localStorage === 'undefined') return null;
  return localStorage;
}

export function normalizeOpHash(hash) {
  return String(hash || '').trim().toLowerCase();
}

export function spentLeavesKey(chainId, account, validator, epoch) {
  return [
    SPENT_LEAF_PREFIX,
    Number(chainId),
    String(account || '').toLowerCase(),
    String(validator || '').toLowerCase(),
    `e${epoch == null ? 0 : Number(epoch)}`,
  ].join('_');
}

export function readSpentMap(chainId, account, validator, epoch) {
  const s = store();
  if (!s || !account || !validator) return {};
  const raw = s.getItem(spentLeavesKey(chainId, account, validator, epoch));
  if (!raw) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw spendRecordFailed(
      'The local Winternitz OTS spent-leaf record is damaged. Refusing to sign until it is repaired.',
      cause
    );
  }
  const leaves =
    parsed && typeof parsed === 'object' && parsed.leaves && typeof parsed.leaves === 'object'
      ? parsed.leaves
      : parsed;
  if (!leaves || typeof leaves !== 'object' || Array.isArray(leaves)) {
    throw spendRecordFailed(
      'The local Winternitz OTS spent-leaf record is damaged. Refusing to sign until it is repaired.'
    );
  }
  const out = {};
  for (const [idx, rec] of Object.entries(leaves)) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
      throw spendRecordFailed(
        'The local Winternitz OTS spent-leaf record is damaged. Refusing to sign until it is repaired.'
      );
    }
    out[String(idx)] = {
      userOpHash: normalizeOpHash(rec.userOpHash),
      signature: rec.signature || '',
      at: rec.at || 0,
      batchNumber: rec.batchNumber ?? null,
    };
  }
  return out;
}

function writeSpentMap(chainId, account, validator, epoch, map) {
  const s = store();
  if (!s) {
    const err = new Error('Cannot record a spent Winternitz OTS leaf without local storage.');
    err.code = 'LEAF_SPEND_RECORD_FAILED';
    throw err;
  }
  const key = spentLeavesKey(chainId, account, validator, epoch);
  s.setItem(key, JSON.stringify({ leaves: map, at: Date.now() }));
  const check = s.getItem(key);
  if (!check) {
    const err = new Error('Spent Winternitz OTS leaf was not saved. The signature will not be sent.');
    err.code = 'LEAF_SPEND_RECORD_FAILED';
    throw err;
  }
}

export function getSpentLeaf(chainId, account, validator, epoch, leafIndex) {
  return readSpentMap(chainId, account, validator, epoch)[String(leafIndex)] || null;
}

/**
 * Record a leaf as spent before the signature is sent to an RPC or wallet.
 * Same UserOp hash may update the stored signature. A different hash is rejected.
 */
export function markLeafSpent({
  chainId,
  account,
  validator,
  epoch,
  leafIndex,
  userOpHash,
  signature = '',
  batchNumber = null,
} = {}) {
  const hash = normalizeOpHash(userOpHash);
  if (!account || !validator || hash.length < 3) {
    const err = new Error('Cannot mark a Winternitz OTS leaf spent without account, validator, and UserOp hash.');
    err.code = 'LEAF_SPEND_RECORD_FAILED';
    throw err;
  }
  const idx = Number(leafIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= MAX_WOTS_LEAVES) {
    const err = new Error('Invalid Winternitz OTS leaf index.');
    err.code = 'LEAF_SPEND_RECORD_FAILED';
    throw err;
  }
  const map = readSpentMap(chainId, account, validator, epoch);
  const existing = map[String(idx)];
  if (existing && existing.userOpHash && existing.userOpHash !== hash) {
    const err = new Error(
      `Leaf ${idx} already signed a different UserOp. Reusing that one-time key would leak the Winternitz secret.`
    );
    err.code = 'LEAF_REUSE_BLOCKED';
    throw err;
  }
  const rec = {
    userOpHash: hash,
    signature: signature || existing?.signature || '',
    at: existing?.at || Date.now(),
    batchNumber: batchNumber ?? existing?.batchNumber ?? null,
  };
  if (beforeSpentWrite) beforeSpentWrite({ map, rec, leafIndex: idx });
  const latest = readSpentMap(chainId, account, validator, epoch);
  const latestExisting = latest[String(idx)];
  if (latestExisting && latestExisting.userOpHash && latestExisting.userOpHash !== hash) {
    const err = new Error(
      `Leaf ${idx} already signed a different UserOp. Reusing that one-time key would leak the Winternitz secret.`
    );
    err.code = 'LEAF_REUSE_BLOCKED';
    throw err;
  }
  latest[String(idx)] = {
    userOpHash: hash,
    signature: rec.signature || latestExisting?.signature || '',
    at: latestExisting?.at || rec.at,
    batchNumber: rec.batchNumber ?? latestExisting?.batchNumber ?? null,
  };
  writeSpentMap(chainId, account, validator, epoch, latest);
  return latest[String(idx)];
}

/**
 * Pick the next leaf. Same UserOp hash may reuse its stored signature.
 * Locally spent leaves for any other hash are skipped even if on-chain still shows unused.
 */
export function lastLeafReservedError() {
  const err = new Error(
    'The last one-time key in this batch is saved to start a new batch. A normal send would use it up and lock the account. Start a new key batch first.'
  );
  err.code = 'LAST_LEAF_RESERVED';
  return err;
}

export function countAvailableLeaves(onChainUsed, spentByIndex) {
  const used = Array.isArray(onChainUsed) ? onChainUsed : [];
  const spent = spentByIndex && typeof spentByIndex === 'object' ? spentByIndex : {};
  let n = 0;
  for (let i = 0; i < MAX_WOTS_LEAVES; i++) {
    if (used[i]) continue;
    if (spent[String(i)] || spent[i]) continue;
    n += 1;
  }
  return n;
}

export function selectLeafIndex({ onChainUsed, spentByIndex, userOpHash, reserveLast = false } = {}) {
  const used = Array.isArray(onChainUsed) ? onChainUsed : [];
  const spent = spentByIndex && typeof spentByIndex === 'object' ? spentByIndex : {};
  const hash = normalizeOpHash(userOpHash);

  if (hash) {
    for (let i = 0; i < MAX_WOTS_LEAVES; i++) {
      const rec = spent[String(i)] || spent[i];
      if (!rec) continue;
      if (normalizeOpHash(rec.userOpHash) !== hash) continue;
      if (used[i]) continue;
      return {
        leafIndex: i,
        reused: true,
        signature: rec.signature || null,
      };
    }
  }

  if (reserveLast && countAvailableLeaves(used, spent) <= 1) {
    throw lastLeafReservedError();
  }

  for (let i = 0; i < MAX_WOTS_LEAVES; i++) {
    if (used[i]) continue;
    if (spent[String(i)] || spent[i]) continue;
    return { leafIndex: i, reused: false, signature: null };
  }

  let onChainUnused = 0;
  for (let i = 0; i < MAX_WOTS_LEAVES; i++) {
    if (!used[i]) onChainUnused += 1;
  }
  const err = new Error(
    onChainUnused > 0
      ? 'This browser already signed with every Winternitz OTS key in this batch. Some of those sends never landed on-chain, so those keys still look free there. Reseed a new key batch. Do not reuse a leaf.'
      : 'This Winternitz OTS batch has no unused leaves (16/16 used). Reseed from Settings before the next UserOp.'
  );
  err.code = onChainUnused > 0 ? 'BATCH_LOCALLY_EXHAUSTED' : 'BATCH_EXHAUSTED';
  err.onChainUnused = onChainUnused;
  throw err;
}

export function summarizeSpentLeaves(onChainUsed, spentByIndex) {
  const used = Array.isArray(onChainUsed) ? onChainUsed : [];
  const spent = spentByIndex && typeof spentByIndex === 'object' ? spentByIndex : {};
  let onChainUsedCount = 0;
  let locallyBurned = 0;
  let remaining = 0;
  for (let i = 0; i < MAX_WOTS_LEAVES; i++) {
    const chainUsed = !!used[i];
    const local = !!(spent[String(i)] || spent[i]);
    if (chainUsed) onChainUsedCount += 1;
    else if (local) locallyBurned += 1;
    if (!chainUsed && !local) remaining += 1;
  }
  return {
    remaining,
    locallyBurned,
    onChainUsed: onChainUsedCount,
    onChainUnused: MAX_WOTS_LEAVES - onChainUsedCount,
  };
}
