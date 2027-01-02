/** Encrypted and leftover plaintext Winternitz OTS seed locations in localStorage. */

const QMS_CHAIN_ID = 19480;

/** Highest Winternitz OTS batch index this browser will scan, back up, or unlock. */
export const MAX_WOTS_BATCH = 256;

let storageOverride = null;

export function setSeedStorage(storage) {
  storageOverride = storage || null;
}

function store() {
  if (storageOverride) return storageOverride;
  if (typeof localStorage === 'undefined') return null;
  return localStorage;
}

export function seedStorageKey(accountAddress, batchNumber, chainId = QMS_CHAIN_ID) {
  return `quantumsafe_seed_${Number(chainId)}_${String(accountAddress).toLowerCase()}_b${batchNumber}`;
}

export function encSeedStorageKey(accountAddress, batchNumber, chainId = QMS_CHAIN_ID) {
  return `quantumsafe_seed_enc_${Number(chainId)}_${String(accountAddress).toLowerCase()}_b${batchNumber}`;
}

export function encConflictStorageKey(accountAddress, batchNumber, chainId = QMS_CHAIN_ID) {
  return `quantumsafe_seed_enc_conflict_${Number(chainId)}_${String(accountAddress).toLowerCase()}_b${batchNumber}`;
}

export function encConflict2StorageKey(accountAddress, batchNumber, chainId = QMS_CHAIN_ID) {
  return `quantumsafe_seed_enc_conflict2_${Number(chainId)}_${String(accountAddress).toLowerCase()}_b${batchNumber}`;
}

export function metaStorageKey(accountAddress, batchNumber, chainId = QMS_CHAIN_ID) {
  return `quantumsafe_batch_meta_${Number(chainId)}_${String(accountAddress).toLowerCase()}_b${batchNumber}`;
}

export function legacySeedKey(accountAddress, batchNumber) {
  return `quantumsafe_seed_${String(accountAddress).toLowerCase()}_b${batchNumber}`;
}

export function legacyMetaKey(accountAddress, batchNumber) {
  return `quantumsafe_batch_meta_${String(accountAddress).toLowerCase()}_b${batchNumber}`;
}

function readItem(namespacedKey, legacyKey, chainId) {
  const s = store();
  if (!s) return null;
  const ns = s.getItem(namespacedKey);
  if (ns) return ns;
  if (Number(chainId) === QMS_CHAIN_ID && legacyKey) return s.getItem(legacyKey);
  return null;
}

function writeItem(key, value) {
  const s = store();
  if (!s) {
    const err = new Error('Cannot save an encrypted Winternitz OTS seed without local storage.');
    err.code = 'SEED_STORE_FAILED';
    throw err;
  }
  s.setItem(key, value);
}

function removeItem(key) {
  const s = store();
  if (!s) return;
  s.removeItem(key);
}

// ML-DSA shares the same storage adapter and encrypted-vault boundary as W-OTS+.
// Multiple key hashes preserve older backups across key rotations.
export function readMlDsaRecords(account, chainId) {
  const raw = store()?.getItem(`quantumsafe_mldsa_enc_${Number(chainId)}_${String(account).toLowerCase()}`);
  if (!raw) return [];
  try {
    const records = JSON.parse(raw);
    if (!Array.isArray(records) || records.length > 64 || records.some(r=>r?.algorithm!=='ML-DSA-44' || !/^0x[0-9a-f]{2624}$/i.test(r.publicKey||'') || !/^0x[0-9a-f]{64}$/i.test(r.keyHash||'') || !r.enc?.ct)) throw new Error();
    return records;
  } catch { throw Object.assign(new Error('The encrypted ML-DSA vault is damaged. Restore a backup.'), { code:'BAD_BACKUP' }); }
}

export function writeMlDsaRecord(account, chainId, record, {replace = false} = {}) {
  const records = readMlDsaRecords(account, chainId);
  const previous = records.find(r => r.keyHash === record.keyHash);
  if (previous && JSON.stringify(previous) !== JSON.stringify(record) && !replace) {
    // Never replace an encrypted copy implicitly during restore.
    return false;
  }
  if (previous && replace) records[records.indexOf(previous)] = record;
  else if (!previous) records.push(record);
  if (records.length > 64) throw new Error('This ML-DSA vault has reached its key limit.');
  writeItem(`quantumsafe_mldsa_enc_${Number(chainId)}_${String(account).toLowerCase()}`, JSON.stringify(records));
  return true;
}

export function readPlaintextSeed(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID) {
  const raw = readItem(
    seedStorageKey(accountAddress, batchNumber, chainId),
    legacySeedKey(accountAddress, batchNumber),
    chainId
  );
  if (!raw) return null;
  if (raw.trim().startsWith('{')) return null;
  return raw;
}

export function wipePlaintextSeed(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID) {
  removeItem(seedStorageKey(accountAddress, batchNumber, chainId));
  if (Number(chainId) === QMS_CHAIN_ID) {
    removeItem(legacySeedKey(accountAddress, batchNumber));
  }
}

export function readEncryptedBlob(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID) {
  const raw = readItem(encSeedStorageKey(accountAddress, batchNumber, chainId), null, chainId);
  return parseEncBlob(raw, 'The encrypted Winternitz OTS seed on this device is damaged.');
}

export function writeEncryptedBlob(accountAddress, batchNumber, chainId, blob) {
  writeItem(encSeedStorageKey(accountAddress, batchNumber, chainId), JSON.stringify(blob));
}

function parseEncBlob(raw, damagedMessage) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed?.ct) return null;
    return parsed;
  } catch {
    const err = new Error(damagedMessage);
    err.code = 'SEED_STORE_FAILED';
    throw err;
  }
}

export function readConflictEncryptedBlob(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID) {
  const raw = readItem(encConflictStorageKey(accountAddress, batchNumber, chainId), null, chainId);
  return parseEncBlob(raw, 'The extra Winternitz OTS seed on this device is damaged.');
}

export function writeConflictEncryptedBlob(accountAddress, batchNumber, chainId, blob) {
  writeItem(encConflictStorageKey(accountAddress, batchNumber, chainId), JSON.stringify(blob));
}

export function hasConflictEncryptedSeed(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID) {
  return !!readConflictEncryptedBlob(accountAddress, batchNumber, chainId);
}

export function readConflict2EncryptedBlob(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID) {
  const raw = readItem(encConflict2StorageKey(accountAddress, batchNumber, chainId), null, chainId);
  return parseEncBlob(raw, 'The extra Winternitz OTS seed on this device is damaged.');
}

export function writeConflict2EncryptedBlob(accountAddress, batchNumber, chainId, blob) {
  writeItem(encConflict2StorageKey(accountAddress, batchNumber, chainId), JSON.stringify(blob));
}

export function hasConflict2EncryptedSeed(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID) {
  return !!readConflict2EncryptedBlob(accountAddress, batchNumber, chainId);
}

export function readBatchMeta(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID) {
  const raw = readItem(
    metaStorageKey(accountAddress, batchNumber, chainId),
    legacyMetaKey(accountAddress, batchNumber),
    chainId
  );
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function writeBatchMeta(accountAddress, batchNumber, chainId, meta) {
  writeItem(metaStorageKey(accountAddress, batchNumber, chainId), JSON.stringify(meta));
}

export function patchBatchMeta(accountAddress, batchNumber, chainId, patch) {
  const prev = readBatchMeta(accountAddress, batchNumber, chainId) || {};
  const next = { ...prev, ...patch, accountAddress, batchNumber };
  writeBatchMeta(accountAddress, batchNumber, chainId, next);
  return next;
}

/** Prepared for a Winternitz OTS switch. Never clears installed once it is true. */
export function markBatchPrepared(accountAddress, batchNumber, chainId = QMS_CHAIN_ID) {
  const prev = readBatchMeta(accountAddress, batchNumber, chainId) || {};
  return patchBatchMeta(accountAddress, batchNumber, chainId, {
    prepared: true,
    installed: prev.installed === true,
  });
}

/** On-chain at least once. Stays true forever so used one-time keys are never reinstalled. */
export function markBatchInstalled(accountAddress, batchNumber, chainId = QMS_CHAIN_ID) {
  return patchBatchMeta(accountAddress, batchNumber, chainId, { installed: true });
}

export function wasBatchInstalled(accountAddress, batchNumber, chainId = QMS_CHAIN_ID) {
  return readBatchMeta(accountAddress, batchNumber, chainId)?.installed === true;
}

const ZERO_ROOT = `0x${'00'.repeat(32)}`;

function normRoot(root) {
  return String(root || '').toLowerCase();
}

function isZeroRoot(root) {
  const v = normRoot(root);
  return !v || v === ZERO_ROOT;
}

/** Mark every local batch whose Merkle root is in `roots` as installed. */
export function markBatchesInstalledByRoots({
  accountAddress,
  ownerAddress,
  chainId = QMS_CHAIN_ID,
  roots = [],
} = {}) {
  const want = new Set((roots || []).map(normRoot).filter((r) => r && !isZeroRoot(r)));
  if (want.size === 0) return [];
  const listed = listWotsBatches([accountAddress, ownerAddress], MAX_WOTS_BATCH, chainId);
  const marked = [];
  for (const item of listed) {
    const root = normRoot(item.merkleRoot);
    if (!root || !want.has(root)) continue;
    markBatchInstalled(item.seedId, item.batchNumber, chainId);
    marked.push(item);
  }
  return marked;
}

/**
 * Next batch for rotateKey. If signing.batchNumber + 1 was already installed, skip to a fresh slot.
 */
export function chooseReseedBatchNumber(
  signingBatchNumber,
  accountAddress,
  ownerAddress,
  chainId = QMS_CHAIN_ID
) {
  const candidate = Number(signingBatchNumber) + 1;
  const ids = [accountAddress, ownerAddress].filter(Boolean);
  for (const id of ids) {
    if (wasBatchInstalled(id, candidate, chainId)) {
      const listed = listWotsBatches(ids, MAX_WOTS_BATCH, chainId);
      let maxB = 0;
      for (const item of listed) {
        if (item.batchNumber > maxB) maxB = item.batchNumber;
      }
      return maxB + 1;
    }
  }
  return candidate;
}

export function hasEncryptedSeed(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID) {
  return !!readEncryptedBlob(accountAddress, batchNumber, chainId);
}

export function hasPlaintextSeed(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID) {
  return !!readPlaintextSeed(accountAddress, batchNumber, chainId);
}

export function listWotsBatches(candidateIds, maxBatch = MAX_WOTS_BATCH, chainId = QMS_CHAIN_ID) {
  const ids = [...new Set((typeof candidateIds === 'string' ? [candidateIds] : Array.isArray(candidateIds) ? candidateIds : []).filter(Boolean).map((id) => String(id).toLowerCase()))];
  const out = [];
  for (const id of ids) {
    for (let b = 1; b <= maxBatch; b++) {
      const enc = !!readEncryptedBlob(id, b, chainId);
      const plain = !!readPlaintextSeed(id, b, chainId);
      const conflict = !!readConflictEncryptedBlob(id, b, chainId);
      const conflict2 = !!readConflict2EncryptedBlob(id, b, chainId);
      const meta = readBatchMeta(id, b, chainId);
      if (!enc && !plain && !meta && !conflict && !conflict2) continue;
      out.push({
        seedId: id,
        batchNumber: b,
        encrypted: enc,
        plaintext: plain,
        conflict,
        conflict2,
        merkleRoot: meta?.merkleRoot || null,
        prepared: meta?.prepared === true,
        installed: meta?.installed === true,
      });
    }
  }
  return out;
}

/**
 * Highest local batch marked prepared and never installed.
 * Old used batches are installed, so a switch-back must not pick them.
 */
export function pickPreparedPqBatch({
  accountAddress,
  ownerAddress,
  chainId = QMS_CHAIN_ID,
} = {}) {
  const listed = listWotsBatches([accountAddress, ownerAddress], MAX_WOTS_BATCH, chainId);
  const unused = [];
  for (const item of listed) {
    if (!item.encrypted && !item.merkleRoot) continue;
    const root = String(item.merkleRoot || '').toLowerCase();
    if (!root || root === ZERO_ROOT) continue;
    if (item.prepared !== true) continue;
    if (item.installed === true) continue;
    unused.push(item);
  }
  if (unused.length === 0) return null;
  unused.sort((a, b) => b.batchNumber - a.batchNumber);
  const acct = String(accountAddress || '').toLowerCase();
  return unused.find((b) => b.seedId === acct) || unused[0];
}

export function copyEncryptedBatch(fromId, fromBatch, toId, toBatch, chainId = QMS_CHAIN_ID) {
  const blob = readEncryptedBlob(fromId, fromBatch, chainId);
  if (blob) writeEncryptedBlob(toId, toBatch, chainId, blob);
  const meta = readBatchMeta(fromId, fromBatch, chainId);
  if (meta) {
    writeBatchMeta(toId, toBatch, chainId, { ...meta, accountAddress: toId, batchNumber: toBatch });
  }
  return !!(blob || meta);
}
