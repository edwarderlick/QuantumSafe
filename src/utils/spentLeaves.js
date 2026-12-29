/** Local Winternitz OTS spent-leaf ledger. On-chain isLeafUsed is still the final guard. */

export const MAX_WOTS_LEAVES = 16;
export const SPENT_LEAF_PREFIX = 'quantumsafe_spent_leaves';
export const INCOMPLETE_LEDGER_PREFIX = 'quantumsafe_spent_incomplete';

const SPENT_KEY_RE = new RegExp(
  `^${SPENT_LEAF_PREFIX}_(\\d+)_(0x[a-fA-F0-9]{40})_(0x[a-fA-F0-9]{40})_e(\\d+)$`,
  'i'
);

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
    const hashes = Array.isArray(rec.conflictHashes)
      ? rec.conflictHashes.map((h) => normalizeOpHash(h)).filter((h) => h.length > 2)
      : [];
    out[String(idx)] = {
      userOpHash: normalizeOpHash(rec.userOpHash),
      signature: rec.signature || '',
      at: rec.at || 0,
      batchNumber: rec.batchNumber ?? null,
      ...(rec.purpose ? { purpose: rec.purpose } : {}),
      blocked: !!rec.blocked,
      ...(hashes.length ? { conflictHashes: hashes } : {}),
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
  purpose = '',
  keyCount = MAX_WOTS_LEAVES,
} = {}) {
  const hash = normalizeOpHash(userOpHash);
  if (!account || !validator || hash.length < 3) {
    const err = new Error('Cannot mark a Winternitz OTS leaf spent without account, validator, and UserOp hash.');
    err.code = 'LEAF_SPEND_RECORD_FAILED';
    throw err;
  }
  const idx = Number(leafIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= keyCount) {
    const err = new Error('Invalid Winternitz OTS leaf index.');
    err.code = 'LEAF_SPEND_RECORD_FAILED';
    throw err;
  }
  const map = readSpentMap(chainId, account, validator, epoch);
  const existing = map[String(idx)];
  if (existing?.blocked) {
    const err = new Error(
      `Leaf ${idx} already signed two different UserOps. That one-time key is blocked.`
    );
    err.code = 'LEAF_REUSE_BLOCKED';
    throw err;
  }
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
    ...(purpose || existing?.purpose ? { purpose: purpose || existing?.purpose } : {}),
  };
  if (beforeSpentWrite) beforeSpentWrite({ map, rec, leafIndex: idx });
  const latest = readSpentMap(chainId, account, validator, epoch);
  const latestExisting = latest[String(idx)];
  if (latestExisting?.blocked) {
    const err = new Error(
      `Leaf ${idx} already signed two different UserOps. That one-time key is blocked.`
    );
    err.code = 'LEAF_REUSE_BLOCKED';
    throw err;
  }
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
    ...(rec.purpose || latestExisting?.purpose ? { purpose: rec.purpose || latestExisting?.purpose } : {}),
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

export function incompleteLedgerError() {
  const err = new Error(
    'This backup has no used-key record, so a key that looks free here may already have signed in another browser. Start a new key batch before sending.'
  );
  err.code = 'BACKUP_LEDGER_INCOMPLETE';
  return err;
}

function storageKeys() {
  const s = store();
  if (!s) return [];
  if (typeof s.keys === 'function') return [...s.keys()];
  if (typeof s.length === 'number' && typeof s.key === 'function') {
    const out = [];
    for (let i = 0; i < s.length; i += 1) {
      const k = s.key(i);
      if (k != null) out.push(k);
    }
    return out;
  }
  return Object.keys(s);
}

export function incompleteLedgerKey(chainId, account) {
  return [
    INCOMPLETE_LEDGER_PREFIX,
    Number(chainId),
    String(account || '').toLowerCase(),
  ].join('_');
}

export function setIncompleteSpentLedger(chainId, account, incomplete) {
  const s = store();
  if (!s || !account) return;
  const key = incompleteLedgerKey(chainId, account);
  if (incomplete) s.setItem(key, '1');
  else s.removeItem(key);
}

export function isIncompleteSpentLedger(chainId, account) {
  const s = store();
  if (!s || !account) return false;
  return s.getItem(incompleteLedgerKey(chainId, account)) === '1';
}

/** Call only after a new batch is installed on-chain (rotation or first ECDSA→Winternitz install). */
export function clearIncompleteAfterNewBatchLanded(chainId, account) {
  setIncompleteSpentLedger(chainId, account, false);
}

function normalizeLeafRec(rec) {
  if (!rec || typeof rec !== 'object') {
    return { userOpHash: '', signature: '', at: 0, batchNumber: null, blocked: false };
  }
  const hashes = Array.isArray(rec.conflictHashes)
    ? rec.conflictHashes.map((h) => normalizeOpHash(h)).filter((h) => h.length > 2)
    : [];
  return {
    userOpHash: normalizeOpHash(rec.userOpHash),
    signature: rec.signature || '',
    at: rec.at || 0,
    batchNumber: rec.batchNumber ?? null,
    ...(rec.purpose ? { purpose: rec.purpose } : {}),
    blocked: !!rec.blocked,
    ...(hashes.length ? { conflictHashes: hashes } : {}),
  };
}

function blockLeafRec(a, b) {
  const hashes = [
    ...new Set(
      [
        normalizeOpHash(a?.userOpHash),
        normalizeOpHash(b?.userOpHash),
        ...(a?.conflictHashes || []),
        ...(b?.conflictHashes || []),
      ]
        .map((h) => normalizeOpHash(h))
        .filter((h) => h.length > 2)
    ),
  ];
  return {
    userOpHash: hashes[0] || '',
    signature: a?.signature || b?.signature || '',
    at: a?.at || b?.at || Date.now(),
    batchNumber: a?.batchNumber ?? b?.batchNumber ?? null,
    ...(a?.purpose || b?.purpose ? { purpose: a?.purpose || b?.purpose } : {}),
    blocked: true,
    conflictHashes: hashes,
  };
}

export function mergeSpentMaps(localMap, incomingMap) {
  const out = {};
  for (const [idx, rec] of Object.entries(localMap || {})) {
    out[String(idx)] = normalizeLeafRec(rec);
  }
  let merged = 0;
  let blocked = 0;
  for (const [idx, incoming] of Object.entries(incomingMap || {})) {
    const leaf = normalizeLeafRec(incoming);
    const existing = out[String(idx)];
    if (!existing) {
      out[String(idx)] = leaf;
      merged += 1;
      if (leaf.blocked) blocked += 1;
      continue;
    }
    const h1 = normalizeOpHash(existing.userOpHash);
    const h2 = normalizeOpHash(leaf.userOpHash);
    if (existing.blocked || leaf.blocked || (h1 && h2 && h1 !== h2)) {
      const wasBlocked = !!existing.blocked;
      out[String(idx)] = blockLeafRec(existing, leaf);
      merged += 1;
      if (!wasBlocked) blocked += 1;
      continue;
    }
    const preferIncomingSig = leaf.signature && !existing.signature;
    out[String(idx)] = {
      userOpHash: h1 || h2,
      signature: existing.signature || leaf.signature || '',
      at: existing.at || leaf.at || 0,
      batchNumber: existing.batchNumber ?? leaf.batchNumber ?? null,
      ...(existing.purpose || leaf.purpose ? { purpose: existing.purpose || leaf.purpose } : {}),
      blocked: false,
    };
    if (preferIncomingSig) merged += 1;
  }
  return { map: out, merged, blocked };
}

export function collectSpentLeaves({ chainId, ids } = {}) {
  const idSet = new Set((ids || []).filter(Boolean).map((id) => String(id).toLowerCase()));
  const chain = Number(chainId);
  const records = [];
  for (const key of storageKeys()) {
    const m = String(key).match(SPENT_KEY_RE);
    if (!m) continue;
    if (Number(m[1]) !== chain) continue;
    const account = m[2].toLowerCase();
    if (idSet.size && !idSet.has(account)) continue;
    const validator = m[3].toLowerCase();
    const epoch = Number(m[4]);
    records.push({
      chainId: chain,
      account,
      validator,
      epoch,
      leaves: readSpentMap(chain, account, validator, epoch),
    });
  }
  return records;
}

export function applySpentLeavesRecords(records, { alsoAccount } = {}) {
  let merged = 0;
  let blocked = 0;
  for (const rec of records || []) {
    const targets = [rec.account];
    if (
      alsoAccount &&
      String(alsoAccount).toLowerCase() !== String(rec.account || '').toLowerCase()
    ) {
      targets.push(alsoAccount);
    }
    for (const account of targets) {
      const local = readSpentMap(rec.chainId, account, rec.validator, rec.epoch);
      const stats = mergeSpentMaps(local, rec.leaves);
      writeSpentMap(rec.chainId, account, rec.validator, rec.epoch, stats.map);
      merged += stats.merged;
      blocked += stats.blocked;
    }
  }
  return { merged, blocked };
}

export function countAvailableLeaves(onChainUsed, spentByIndex) {
  const used = Array.isArray(onChainUsed) ? onChainUsed : [];
  const spent = spentByIndex && typeof spentByIndex === 'object' ? spentByIndex : {};
  let n = 0;
  for (let i = 0; i < Math.max(MAX_WOTS_LEAVES, used.length); i++) {
    if (used[i]) continue;
    if (spent[String(i)] || spent[i]) continue;
    n += 1;
  }
  return n;
}

export function selectLeafIndex({
  onChainUsed,
  spentByIndex,
  userOpHash,
  reserveLast = false,
  incompleteLedger = false,
} = {}) {
  const used = Array.isArray(onChainUsed) ? onChainUsed : [];
  const spent = spentByIndex && typeof spentByIndex === 'object' ? spentByIndex : {};
  const hash = normalizeOpHash(userOpHash);

  if (hash) {
    for (let i = 0; i < Math.max(MAX_WOTS_LEAVES, used.length); i++) {
      const rec = spent[String(i)] || spent[i];
      if (!rec || rec.blocked || rec.purpose === 'eip1271') continue;
      if (normalizeOpHash(rec.userOpHash) !== hash) continue;
      if (used[i]) continue;
      return {
        leafIndex: i,
        reused: true,
        signature: rec.signature || null,
      };
    }
  }

  if (incompleteLedger && reserveLast) {
    throw incompleteLedgerError();
  }

  if (reserveLast && countAvailableLeaves(used, spent) <= 1) {
    throw lastLeafReservedError();
  }

  for (let i = 0; i < Math.max(MAX_WOTS_LEAVES, used.length); i++) {
    if (used[i]) continue;
    if (spent[String(i)] || spent[i]) continue;
    return { leafIndex: i, reused: false, signature: null };
  }

  let onChainUnused = 0;
  for (let i = 0; i < Math.max(MAX_WOTS_LEAVES, used.length); i++) {
    if (!used[i]) onChainUnused += 1;
  }
  const err = new Error(
    onChainUnused > 0
      ? 'This browser already signed with every Winternitz OTS key in this batch. Some of those sends never landed on-chain, so those keys still look free there. Reseed a new key batch. Do not reuse a leaf.'
      : `This Winternitz OTS batch has no unused leaves (${used.length || 16}/${used.length || 16} used). Reseed from Settings before the next UserOp.`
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
  let messageLeaves = 0;
  let remaining = 0;
  for (let i = 0; i < Math.max(MAX_WOTS_LEAVES, used.length); i++) {
    const chainUsed = !!used[i];
    const record = spent[String(i)] || spent[i];
    const local = !!record;
    if (chainUsed) onChainUsedCount += 1;
    else if (local) {
      locallyBurned += 1;
      if (record.purpose === 'eip1271' && !record.blocked) messageLeaves += 1;
    }
    if (!chainUsed && !local) remaining += 1;
  }
  return {
    remaining,
    locallyBurned,
    messageLeaves,
    userOpLeaves: locallyBurned - messageLeaves,
    onChainUsed: onChainUsedCount,
    onChainUnused: Math.max(MAX_WOTS_LEAVES, used.length) - onChainUsedCount,
  };
}
