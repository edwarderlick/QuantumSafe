import { invalidatePasskeys } from './passkeyVault.js';
import { exportMlDsaRecords, validateMlDsaRecord, prepareMlDsaPassphraseChange } from './mlDsaVault.js';
import { writeMlDsaRecord } from './seedStore.js';
/** In-memory unlocked Winternitz OTS seeds. Cleared on lock, disconnect, idle, and tab close. */

import {
  assertPassphrase,
  decryptBytes,
  decryptSeedHex,
  encryptBytes,
  encryptSeedHex,
  makeBackupDocument,
  parseBackupDocument,
  randomSeedHex,
  sanitizePassphraseHint,
  DEFAULT_PBKDF2_ITERATIONS,
} from './seedVault.js';
import {
  copyEncryptedBatch,
  hasEncryptedSeed,
  hasPlaintextSeed,
  listWotsBatches,
  MAX_WOTS_BATCH,
  readBatchMeta,
  readConflict2EncryptedBlob,
  readConflictEncryptedBlob,
  readEncryptedBlob,
  readPlaintextSeed,
  wipePlaintextSeed,
  writeBatchMeta,
  writeConflict2EncryptedBlob,
  writeConflictEncryptedBlob,
  writeEncryptedBlob,
} from './seedStore.js';
import {
  applySpentLeavesRecords,
  collectSpentLeaves,
  setIncompleteSpentLedger,
} from '../utils/spentLeaves.js';
import { listContacts, mergeContactsFromBackup } from '../utils/addressBook.js';
import { exportCustomTokenRegistry, mergeCustomTokensFromBackup } from '../utils/tokens.js';

export const WOTS_IDLE_MS = 10 * 60 * 1000;

const seeds = new Map();
let passphrase = null;
let sessionHint = '';
let idleTimer = null;
let backupConfirmedKey = '';
const listeners = new Set();

function cacheKey(accountAddress, batchNumber, chainId) {
  return `${Number(chainId)}:${String(accountAddress).toLowerCase()}:b${batchNumber}`;
}

function sameSeedHex(a, b) {
  return String(a || '').toLowerCase() === String(b || '').toLowerCase();
}

function pairKeptMessage(batchNumber) {
  return `Two different quantum keys were found for batch ${batchNumber}. Both were kept.`;
}

function uncheckedPlainMessage(batchNumber) {
  return `An extra quantum key for batch ${batchNumber} could not be checked. The unencrypted copy was kept.`;
}

async function tryDecryptSeed(blob, pass) {
  if (!blob || !pass) return { seed: null, failed: true };
  try {
    return { seed: await decryptSeedHex(blob, pass), failed: false };
  } catch (e) {
    if (e?.code === 'WRONG_PASSPHRASE') return { seed: null, failed: true };
    throw e;
  }
}

function notify() {
  listeners.forEach((fn) => {
    try {
      fn(getWotsSessionState());
    } catch {
      /* ignore */
    }
  });
}

export function subscribeWotsSession(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getWotsSessionState() {
  return {
    unlocked: isWotsUnlocked(),
    seedCount: seeds.size,
    backupConfirmedKey,
  };
}

export function isWotsUnlocked() {
  return !!passphrase;
}

export function getSessionPassphrase() {
  return passphrase;
}

export function getSessionPassphraseHint() {
  return sessionHint;
}

export function setSessionPassphrase(pass, { passphraseHint } = {}) {
  if (!pass) {
    const err = new Error('Unlock your quantum key with your passphrase.');
    err.code = 'SEED_LOCKED';
    throw err;
  }
  passphrase = pass;
  if (passphraseHint !== undefined) {
    sessionHint = sanitizePassphraseHint(passphraseHint);
  }
  touchWotsIdle();
  notify();
}

export function readVaultPassphraseHint({ candidateIds, chainId, maxBatch = MAX_WOTS_BATCH } = {}) {
  const ids = candidateIds || [];
  if (!ids.length) return '';
  const listed = listWotsBatches(ids, maxBatch, chainId);
  for (const item of listed) {
    const blob = readEncryptedBlob(item.seedId, item.batchNumber, chainId);
    const hint = sanitizePassphraseHint(blob?.passphraseHint || '');
    if (hint) return hint;
  }
  for (const item of listed) {
    const c1 = readConflictEncryptedBlob(item.seedId, item.batchNumber, chainId);
    const h1 = sanitizePassphraseHint(c1?.passphraseHint || '');
    if (h1) return h1;
    const c2 = readConflict2EncryptedBlob(item.seedId, item.batchNumber, chainId);
    const h2 = sanitizePassphraseHint(c2?.passphraseHint || '');
    if (h2) return h2;
  }
  return '';
}

export function getSessionSeed(accountAddress, batchNumber, chainId) {
  return seeds.get(cacheKey(accountAddress, batchNumber, chainId)) || null;
}

export function setSessionSeed(accountAddress, batchNumber, chainId, seedHex) {
  seeds.set(cacheKey(accountAddress, batchNumber, chainId), seedHex);
  touchWotsIdle();
  notify();
}

function clearIdle() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

export function touchWotsIdle() {
  clearIdle();
  if (!passphrase) return;
  if (typeof window === 'undefined') return;
  idleTimer = window.setTimeout(() => {
    lockWotsSession();
  }, WOTS_IDLE_MS);
}

export function lockWotsSession() {
  passphrase = null;
  sessionHint = '';
  seeds.clear();
  backupConfirmedKey = '';
  clearIdle();
  notify();
}

function backupAcknowledgementKey(account, chainId) {
  return 'quantumsafe_backup_saved_v1_'+Number(chainId)+'_'+String(account).toLowerCase();
}
function backupVaultIdentity(ids, chainId) {
  return JSON.stringify(listWotsBatches(ids, MAX_WOTS_BATCH, chainId).filter(b=>b.encrypted).map(b=>({
    seedId:b.seedId.toLowerCase(), batch:b.batchNumber, enc:readEncryptedBlob(b.seedId,b.batchNumber,chainId),
    conflict:readConflictEncryptedBlob(b.seedId,b.batchNumber,chainId), conflict2:readConflict2EncryptedBlob(b.seedId,b.batchNumber,chainId),
  })).sort((a,b)=>a.seedId.localeCompare(b.seedId)||a.batch-b.batch));
}
export function markBackupConfirmed(accountAddress, chainId, candidateIds = []) {
  backupConfirmedKey = Number(chainId)+':'+String(accountAddress).toLowerCase();
  const ids=[...new Set([accountAddress,...candidateIds].filter(Boolean))];
  try { localStorage.setItem(backupAcknowledgementKey(accountAddress,chainId),JSON.stringify({ids,vault:backupVaultIdentity(ids,chainId)})); } catch { /* An unavailable browser store cannot persist acknowledgement. */ }
}
export function hasBackupConfirmed(accountAddress, chainId) {
  try {
    const saved=JSON.parse(localStorage.getItem(backupAcknowledgementKey(accountAddress,chainId))||'null');
    if(saved?.ids?.length && saved.vault && saved.vault!=='[]')return saved.vault===backupVaultIdentity(saved.ids,chainId);
  } catch { /* Leave the backup gate closed if its identity cannot be checked. */ }
  return false;
}

export async function unlockWotsSession({
  passphrase: pass,
  candidateIds,
  chainId,
  maxBatch = MAX_WOTS_BATCH,
  iterations,
} = {}) {
  const ids = candidateIds || [];
  const listed = listWotsBatches(ids, maxBatch, chainId);
  const encrypted = listed.filter((b) => b.encrypted);
  const mlDsa = exportMlDsaRecords(ids, chainId);
  if (!encrypted.length && mlDsa.length) {
    for (const record of mlDsa) await validateMlDsaRecord(record, pass);
    setSessionPassphrase(pass);
    return { unlocked: mlDsa.length, failed: 0, passphraseHint: '' };
  }
  if (encrypted.length === 0 && listed.some((b) => b.plaintext)) {
    const err = new Error('This browser still has an old unencrypted quantum key. Set a passphrase to protect it first.');
    err.code = 'SEED_NEEDS_MIGRATE';
    throw err;
  }
  if (encrypted.length === 0) {
    const err = new Error('This browser does not have an encrypted quantum key to unlock.');
    err.code = 'WOTS_SEED_MISSING';
    throw err;
  }
  let ok = 0;
  let wrong = 0;
  for (const item of encrypted) {
    const blob = readEncryptedBlob(item.seedId, item.batchNumber, chainId);
    try {
      const seed = await decryptSeedHex(blob, pass);
      setSessionSeed(item.seedId, item.batchNumber, chainId, seed);
      ok += 1;
    } catch (e) {
      if (e?.code === 'WRONG_PASSPHRASE') wrong += 1;
      else throw e;
    }
  }
  if (ok === 0) {
    const err = new Error('That passphrase does not match this key backup.');
    err.code = 'WRONG_PASSPHRASE';
    throw err;
  }
  passphrase = pass;
  sessionHint = readVaultPassphraseHint({ candidateIds: ids, chainId, maxBatch });
  touchWotsIdle();
  notify();
  return { unlocked: ok, failed: wrong, passphraseHint: sessionHint };
}

export async function encryptAndStoreSeed({
  accountAddress,
  batchNumber,
  chainId,
  seedHex,
  passphrase: pass,
  passphraseHint,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
}) {
  const usePass = pass || passphrase;
  if (!usePass) {
    const err = new Error('Unlock your quantum key to save a new batch.');
    err.code = 'SEED_LOCKED';
    throw err;
  }
  const hint = sanitizePassphraseHint(passphraseHint !== undefined ? passphraseHint : sessionHint);
  const blob = await encryptSeedHex(seedHex, usePass, { iterations });
  if (hint) blob.passphraseHint = hint;
  writeEncryptedBlob(accountAddress, batchNumber, chainId, blob);
  wipePlaintextSeed(accountAddress, batchNumber, chainId);
  passphrase = usePass;
  sessionHint = hint;
  setSessionSeed(accountAddress, batchNumber, chainId, seedHex);
  return blob;
}

export async function createRandomEncryptedSeed({
  accountAddress,
  batchNumber,
  chainId,
  passphrase: pass,
  passphraseHint,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
}) {
  const seedHex = randomSeedHex();
  await encryptAndStoreSeed({
    accountAddress,
    batchNumber,
    chainId,
    seedHex,
    passphrase: pass,
    passphraseHint,
    iterations,
  });
  return seedHex;
}

export async function migratePlaintextSeeds({
  candidateIds,
  chainId,
  passphrase: pass,
  passphraseHint,
  maxBatch = MAX_WOTS_BATCH,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
} = {}) {
  const listed = listWotsBatches(candidateIds, maxBatch, chainId).filter((b) => b.plaintext);
  if (listed.length === 0) return { migrated: 0, conflicts: [] };
  const usePass = pass || passphrase;
  const hint = sanitizePassphraseHint(passphraseHint !== undefined ? passphraseHint : sessionHint);
  let migrated = 0;
  const conflicts = [];
  for (const item of listed) {
    const seed = readPlaintextSeed(item.seedId, item.batchNumber, chainId);
    if (!seed) continue;
    const blob = readEncryptedBlob(item.seedId, item.batchNumber, chainId);
    if (blob) {
      if (!usePass) continue;
      let decrypted = null;
      try {
        decrypted = await decryptSeedHex(blob, usePass);
      } catch (e) {
        if (e?.code === 'WRONG_PASSPHRASE') continue;
        throw e;
      }
      if (sameSeedHex(decrypted, seed)) {
        wipePlaintextSeed(item.seedId, item.batchNumber, chainId);
        continue;
      }
      const conflictBlob = readConflictEncryptedBlob(item.seedId, item.batchNumber, chainId);
      if (conflictBlob) {
        const checked = await tryDecryptSeed(conflictBlob, usePass);
        if (checked.failed) {
          conflicts.push({
            seedId: item.seedId,
            batchNumber: item.batchNumber,
            keptPlaintext: true,
            message: uncheckedPlainMessage(item.batchNumber),
          });
          continue;
        }
        if (sameSeedHex(checked.seed, seed)) {
          wipePlaintextSeed(item.seedId, item.batchNumber, chainId);
          continue;
        }
        const conflict2Blob = readConflict2EncryptedBlob(item.seedId, item.batchNumber, chainId);
        if (conflict2Blob) {
          const checked2 = await tryDecryptSeed(conflict2Blob, usePass);
          if (checked2.failed) {
            conflicts.push({
              seedId: item.seedId,
              batchNumber: item.batchNumber,
              keptPlaintext: true,
              message: uncheckedPlainMessage(item.batchNumber),
            });
            continue;
          }
          if (sameSeedHex(checked2.seed, seed)) {
            wipePlaintextSeed(item.seedId, item.batchNumber, chainId);
            continue;
          }
          conflicts.push({
            seedId: item.seedId,
            batchNumber: item.batchNumber,
            keptPlaintext: true,
            message: uncheckedPlainMessage(item.batchNumber),
          });
          continue;
        }
        const extra2 = await encryptSeedHex(seed, usePass, { iterations });
        if (hint) extra2.passphraseHint = hint;
        writeConflict2EncryptedBlob(item.seedId, item.batchNumber, chainId, extra2);
        wipePlaintextSeed(item.seedId, item.batchNumber, chainId);
        conflicts.push({
          seedId: item.seedId,
          batchNumber: item.batchNumber,
          message: pairKeptMessage(item.batchNumber),
        });
        continue;
      }
      const extra = await encryptSeedHex(seed, usePass, { iterations });
      if (hint) extra.passphraseHint = hint;
      writeConflictEncryptedBlob(item.seedId, item.batchNumber, chainId, extra);
      wipePlaintextSeed(item.seedId, item.batchNumber, chainId);
      conflicts.push({
        seedId: item.seedId,
        batchNumber: item.batchNumber,
        message: pairKeptMessage(item.batchNumber),
      });
      continue;
    }
    await encryptAndStoreSeed({
      accountAddress: item.seedId,
      batchNumber: item.batchNumber,
      chainId,
      seedHex: seed,
      passphrase: usePass,
      passphraseHint: hint,
      iterations,
    });
    migrated += 1;
  }
  if (usePass) passphrase = usePass;
  if (passphraseHint !== undefined) sessionHint = hint;
  touchWotsIdle();
  notify();
  return { migrated, conflicts };
}

export function buildWotsBackup({ account, candidateIds, chainId, maxBatch = MAX_WOTS_BATCH }) {
  const ids = [...new Set([account, ...(candidateIds || [])].filter(Boolean))];
  const listed = listWotsBatches(ids, maxBatch, chainId);
  const batches = [];
  for (const item of listed) {
    const enc = readEncryptedBlob(item.seedId, item.batchNumber, chainId);
    const meta = readBatchMeta(item.seedId, item.batchNumber, chainId);
    if (enc) {
      batches.push({
        seedId: item.seedId,
        batchNumber: item.batchNumber,
        protocolVersion: meta?.protocolVersion ?? 2,
        merkleRoot: meta?.merkleRoot || item.merkleRoot || null,
        enc,
      });
    }
    const conflictEnc = readConflictEncryptedBlob(item.seedId, item.batchNumber, chainId);
    if (conflictEnc) {
      batches.push({
        seedId: item.seedId,
        batchNumber: item.batchNumber,
        merkleRoot: null,
        enc: conflictEnc,
        conflict: true,
      });
    }
    const conflict2Enc = readConflict2EncryptedBlob(item.seedId, item.batchNumber, chainId);
    if (conflict2Enc) {
      batches.push({
        seedId: item.seedId,
        batchNumber: item.batchNumber,
        merkleRoot: null,
        enc: conflict2Enc,
        conflict: 2,
      });
    }
  }
  // After CREATE2 prediction, reusable keys are copied to the real account.
  // Do not export temporary preparation identities as unrelated accounts.
  const accountMlDsa = account ? exportMlDsaRecords([account], chainId) : [];
  const mlDsaKeys = accountMlDsa.length ? accountMlDsa : exportMlDsaRecords(ids, chainId);
  if (batches.length === 0 && !mlDsaKeys.length) {
    const err = new Error('There is no encrypted quantum key to back up yet.');
    err.code = 'WOTS_SEED_MISSING';
    throw err;
  }
  const spentLeaves = collectSpentLeaves({ chainId, ids });
  const passphraseHint = readVaultPassphraseHint({ candidateIds: ids, chainId, maxBatch }) || sessionHint;
  return makeBackupDocument({
    account,
    chainId,
    batches,
    mlDsaKeys,
    spentLeaves,
    addressBook: listContacts(account),
    customTokens: exportCustomTokenRegistry(account),
    passphraseHint,
  });
}

export async function sealBackupWalletExtras(doc, pass = getSessionPassphrase()) {
  if (!doc || typeof doc !== 'object') return doc;
  const extras = {
    spentLeaves: Array.isArray(doc.spentLeaves) ? doc.spentLeaves : [],
    account: doc.account,
    chainId: doc.chainId,
    addressBook: Array.isArray(doc.addressBook) ? doc.addressBook : listContacts(doc.account),
    customTokens:
      doc.customTokens && typeof doc.customTokens === 'object'
        ? doc.customTokens
        : exportCustomTokenRegistry(doc.account),
  };
  if (!pass) throw Object.assign(new Error('Unlock your vault before downloading a backup.'), { code: 'SEED_LOCKED' });
  const bytes = new TextEncoder().encode(JSON.stringify(extras));
  const walletExtrasEnc = await encryptBytes(bytes, pass);
  const next = { ...doc, walletExtrasEnc };
  delete next.addressBook;
  delete next.customTokens;
  delete next.spentLeaves;
  return next;
}

async function extrasFromBackup(doc, pass) {
  if (doc?.walletExtrasEnc) {
    try {
      const bytes = await decryptBytes(doc.walletExtrasEnc, pass);
      const parsed = JSON.parse(new TextDecoder().decode(bytes));
      if (!parsed || typeof parsed !== 'object') throw new Error('Invalid backup metadata');
      if ('spentLeaves' in parsed) {
        if (!Array.isArray(parsed.spentLeaves) || parsed.account !== doc.account || Number(parsed.chainId) !== Number(doc.chainId)) throw new Error('Backup metadata does not match');
        return { ...parsed, spentLedgerAuthenticated: true };
      }
      // Legacy v2 extras encrypted contacts/tokens, but left the ledger outside.
      return { ...parsed, spentLeaves: doc.spentLeaves, spentLedgerAuthenticated: false };
    } catch (cause) {
      throw Object.assign(new Error('The encrypted backup metadata could not be verified.'), { code: 'BAD_BACKUP', cause });
    }
  }
  return {
    addressBook: doc?.addressBook,
    customTokens: doc?.customTokens,
    spentLeaves: doc?.spentLeaves,
    spentLedgerAuthenticated: false,
  };
}

export function normalizeBackupFilename(input, fallback = 'quantumsafe-backup') {
  const clean = (value) => String(value ?? '').replace(/[\/\\:*?"<>|\u0000-\u001f\u007f]/g, '').trim().replace(/[. ]+$/g, '');
  let name = clean(input);
  if (!name || /^\.json$/i.test(name)) name = clean(fallback);
  if (!name || /^\.json$/i.test(name)) name = 'quantumsafe-backup';
  return /\.json$/i.test(name) ? name : `${name}.json`;
}

export function downloadWotsBackup(doc, filename) {
  if (typeof document === 'undefined') return;
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = normalizeBackupFilename(filename, `quantumsafe-wots-backup-${doc.chainId}.json`);
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function restoreConflictError(batchNumber) {
  const err = new Error(
    `This browser already has a different quantum key for batch ${batchNumber}. Restoring would replace it.`
  );
  err.code = 'RESTORE_CONFLICT';
  err.batchNumber = batchNumber;
  return err;
}

function sameMerkleRoot(a, b) {
  if (!a || !b) return false;
  return String(a).toLowerCase() === String(b).toLowerCase();
}

async function merkleRootFromSeedHex(seedHex, seedId, batchNumber, protocolVersion = 2) {
  if (!seedHex) return null;
  const { buildBatchFromSeed } = await import('./wots.js');
  return buildBatchFromSeed(seedHex, seedId, batchNumber, protocolVersion).merkleRoot;
}

async function existingMerkleRoot(seedId, batchNumber, chainId) {
  const metaRoot = readBatchMeta(seedId, batchNumber, chainId)?.merkleRoot || null;
  if (metaRoot) return metaRoot;

  const blob = readEncryptedBlob(seedId, batchNumber, chainId);
  if (blob) {
    let seed = getSessionSeed(seedId, batchNumber, chainId);
    if (!seed && passphrase) {
      try {
        seed = await decryptSeedHex(blob, passphrase);
      } catch {
        return null;
      }
    }
    if (!seed) return null;
    return merkleRootFromSeedHex(seed, seedId, batchNumber);
  }

  const plain = readPlaintextSeed(seedId, batchNumber, chainId);
  if (!plain) return null;
  return merkleRootFromSeedHex(plain, seedId, batchNumber);
}

async function restoreSlotConflict(seedId, batchNumber, chainId, incomingRoot) {
  const exists = hasEncryptedSeed(seedId, batchNumber, chainId) || hasPlaintextSeed(seedId, batchNumber, chainId);
  if (!exists) return null;
  const existingRoot = await existingMerkleRoot(seedId, batchNumber, chainId);
  if (!existingRoot) return restoreConflictError(batchNumber);
  if (sameMerkleRoot(existingRoot, incomingRoot)) return null;
  return restoreConflictError(batchNumber);
}

function normAddr(value) {
  return String(value || '').toLowerCase();
}

function addrSet(list) {
  return new Set((list || []).filter(Boolean).map(normAddr));
}

export async function restoreWotsBackup({
  raw,
  passphrase: pass,
  accountAddress,
  chainId,
  replace = false,
  relatedAddresses = [],
} = {}) {
  const doc = parseBackupDocument(raw);
  const allowed = addrSet([accountAddress, ...relatedAddresses]);
  const backupIds = addrSet([doc.account, ...(doc.batches || []).map((b) => b?.seedId)]);
  const backupMatchesTarget = !accountAddress || [...backupIds].some((id) => allowed.has(id));
  if (accountAddress && backupIds.size && !backupMatchesTarget) {
    const err = new Error(
      'This backup belongs to a different smart account. Check the file and try again.'
    );
    err.code = 'BAD_BACKUP';
    throw err;
  }
  if (chainId && doc.chainId && Number(doc.chainId) !== Number(chainId)) {
    const err = new Error('This backup was made on a different network.');
    err.code = 'BAD_BACKUP';
    throw err;
  }
  // Authenticate metadata before writing any restored seeds or spent records.
  const extras = await extrasFromBackup(doc, pass);
  const mlDsaKeys = doc.mlDsaKeys || [];
  // Authenticate every ML-DSA entry before writing any vault material.
  for (const record of mlDsaKeys) {
    if (!record.account || (allowed.size && !allowed.has(normAddr(record.account)))) throw Object.assign(new Error('This ML-DSA key belongs to a different account.'),{code:'BAD_BACKUP'});
    await validateMlDsaRecord(record, pass);
  }
  const pending = [];
  for (const item of doc.batches) {
    if (!item?.enc || !item.seedId) continue;
    const seed = await decryptSeedHex(item.enc, pass);
    let merkleRoot = item.merkleRoot || null;
    if (!merkleRoot && !item.conflict) {
      merkleRoot = await merkleRootFromSeedHex(seed, item.seedId, item.batchNumber, item.protocolVersion ?? 2);
    }
    pending.push({ ...item, seed, merkleRoot });
  }
  if (pending.length === 0 && !mlDsaKeys.length) {
    const err = new Error('This backup has no encrypted key inside.');
    err.code = 'BAD_BACKUP';
    throw err;
  }
  if (!replace) {
    for (const item of pending) {
      if (item.conflict) continue;
      const conflict =
        (await restoreSlotConflict(item.seedId, item.batchNumber, doc.chainId, item.merkleRoot)) ||
        (accountAddress &&
        item.seedId.toLowerCase() !== String(accountAddress).toLowerCase()
          ? await restoreSlotConflict(accountAddress, item.batchNumber, doc.chainId, item.merkleRoot)
          : null);
      if (conflict) throw conflict;
    }
  }
  const backupHint = sanitizePassphraseHint(doc.passphraseHint || '');
  for (const {account: keyAccount, ...record} of mlDsaKeys) writeMlDsaRecord(keyAccount, doc.chainId, record, {replace});
  for (const item of pending) {
    const encToWrite = backupHint ? { ...item.enc, passphraseHint: backupHint } : item.enc;
    if (item.conflict) {
      const level = item.conflict === 2 || item.conflict === 'conflict2' ? 2 : 1;
      const existing =
        level === 2
          ? readConflict2EncryptedBlob(item.seedId, item.batchNumber, doc.chainId)
          : readConflictEncryptedBlob(item.seedId, item.batchNumber, doc.chainId);
      if (existing && !replace) {
        const incomingSeed = await decryptSeedHex(item.enc, pass);
        const existingCheck = await tryDecryptSeed(existing, pass);
        if (existingCheck.failed || !sameSeedHex(existingCheck.seed, incomingSeed)) {
          throw restoreConflictError(item.batchNumber);
        }
      }
      if (level === 2) {
        writeConflict2EncryptedBlob(item.seedId, item.batchNumber, doc.chainId, encToWrite);
      } else {
        writeConflictEncryptedBlob(item.seedId, item.batchNumber, doc.chainId, encToWrite);
      }
      continue;
    }
    writeEncryptedBlob(item.seedId, item.batchNumber, doc.chainId, encToWrite);
    if (item.merkleRoot) {
      const meta = readBatchMeta(item.seedId, item.batchNumber, doc.chainId) || {};
      writeBatchMeta(item.seedId, item.batchNumber, doc.chainId, {
        accountAddress: item.seedId,
        batchNumber: item.batchNumber,
        protocolVersion: item.protocolVersion ?? 2,
        merkleRoot: item.merkleRoot,
        prepared: meta.prepared === true,
        installed: meta.installed === true,
      });
    }
    wipePlaintextSeed(item.seedId, item.batchNumber, doc.chainId);
    if (accountAddress && item.seedId.toLowerCase() !== String(accountAddress).toLowerCase()) {
      copyEncryptedBatch(item.seedId, item.batchNumber, accountAddress, item.batchNumber, doc.chainId);
      wipePlaintextSeed(accountAddress, item.batchNumber, doc.chainId);
    }
  }
  await unlockWotsSession({
    passphrase: pass,
    candidateIds: [accountAddress, doc.account, ...relatedAddresses, ...pending.map((p) => p.seedId)],
    chainId: doc.chainId,
  });
  sessionHint =
    backupHint ||
    readVaultPassphraseHint({
      candidateIds: [accountAddress, doc.account, ...relatedAddresses, ...pending.map((p) => p.seedId)],
      chainId: doc.chainId,
    });
  const spentIncluded = Array.isArray(extras.spentLeaves);
  let spentLeavesMerged = 0;
  let spentLeavesBlocked = 0;
  if (spentIncluded) {
    const stats = applySpentLeavesRecords(extras.spentLeaves, {
      alsoAccount: accountAddress || doc.account,
    });
    spentLeavesMerged = stats.merged;
    spentLeavesBlocked = stats.blocked;
  }
  // Plaintext records can conservatively add spent leaves, but cannot prove
  // the ledger is complete (including when encrypted metadata was stripped).
  const spentLedgerMissing = !spentIncluded || extras.spentLedgerAuthenticated !== true;
  const acc = accountAddress || doc.account;
  if (acc) setIncompleteSpentLedger(doc.chainId, acc, spentLedgerMissing);
  if (doc.account && acc && String(doc.account).toLowerCase() !== String(acc).toLowerCase()) {
    setIncompleteSpentLedger(doc.chainId, doc.account, spentLedgerMissing);
  }
  const contactsMerged = mergeContactsFromBackup(extras.addressBook, acc);
  const tokensMerged = mergeCustomTokensFromBackup(extras.customTokens, acc);
  return {
    chainId: doc.chainId,
    account: doc.account,
    batches: pending.length,
    spentLedgerMissing,
    spentLedgerIncluded: spentIncluded,
    spentLeavesMerged,
    spentLeavesBlocked,
    contactsAdded: contactsMerged.added,
    tokensAdded: tokensMerged.added,
    replaced: !!replace,
    passphraseHint: backupHint,
  };
}

/**
 * Atomically re-encrypts local WOTS seeds under a new passphrase.
 * Decrypts and re-encrypts everything in memory before writing anything to storage.
 * Leaves spent-leaf records and batch metadata completely untouched.
 */
export async function changeWotsPassphrase({
  candidateIds,
  chainId,
  currentPassphrase,
  newPassphrase,
  passphraseHint,
  maxBatch = MAX_WOTS_BATCH,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
} = {}) {
  assertPassphrase(newPassphrase);
  const hint = sanitizePassphraseHint(passphraseHint);
  const ids = candidateIds || [];
  const listed = listWotsBatches(ids, maxBatch, chainId);
  const mainSlots = listed.filter((b) => b.encrypted);
  const conflictSlots = listed.filter((b) => b.conflict);
  const conflict2Slots = listed.filter((b) => b.conflict2);
  const mlDsaSlots = exportMlDsaRecords(ids, chainId);
  if (mainSlots.length === 0 && conflictSlots.length === 0 && conflict2Slots.length === 0 && !mlDsaSlots.length) {
    const err = new Error('This browser does not have any encrypted quantum keys to re-encrypt.');
    err.code = 'WOTS_SEED_MISSING';
    throw err;
  }

  const curPass = currentPassphrase || passphrase;
  if (!curPass) {
    const err = new Error('Enter your current passphrase to change it.');
    err.code = 'SEED_LOCKED';
    throw err;
  }

  // Phase 1: verify & decrypt all main blobs (and matching conflict blobs) before writing anything.
  const decrypted = [];
  for (const item of mainSlots) {
    const blob = readEncryptedBlob(item.seedId, item.batchNumber, chainId);
    try {
      const seed = await decryptSeedHex(blob, curPass);
      decrypted.push({ kind: 'main', seedId: item.seedId, batchNumber: item.batchNumber, seed });
    } catch (e) {
      if (e?.code === 'WRONG_PASSPHRASE') {
        const err = new Error("That current passphrase does not match this browser's quantum key.");
        err.code = 'WRONG_PASSPHRASE';
        throw err;
      }
      throw e;
    }
  }
  for (const item of conflictSlots) {
    const blob = readConflictEncryptedBlob(item.seedId, item.batchNumber, chainId);
    const checked = await tryDecryptSeed(blob, curPass);
    if (!checked.failed && checked.seed) {
      decrypted.push({ kind: 'conflict', seedId: item.seedId, batchNumber: item.batchNumber, seed: checked.seed });
    }
  }
  for (const item of conflict2Slots) {
    const blob = readConflict2EncryptedBlob(item.seedId, item.batchNumber, chainId);
    const checked = await tryDecryptSeed(blob, curPass);
    if (!checked.failed && checked.seed) {
      decrypted.push({ kind: 'conflict2', seedId: item.seedId, batchNumber: item.batchNumber, seed: checked.seed });
    }
  }
  const changedMlDsa = await prepareMlDsaPassphraseChange({ids,chainId,currentPassphrase:curPass,newPassphrase,iterations});
  if (decrypted.length === 0 && !changedMlDsa.length) {
    const err = new Error("That current passphrase does not match this browser's quantum key.");
    err.code = 'WRONG_PASSPHRASE';
    throw err;
  }

  // Phase 2: re-encrypt all decrypted seeds in memory.
  const reEncrypted = [];
  for (const entry of decrypted) {
    const blob = await encryptSeedHex(entry.seed, newPassphrase, { iterations });
    if (hint) blob.passphraseHint = hint;
    reEncrypted.push({ ...entry, blob });
  }

  // Invalidate before the first write; partial commits must not retain stale wrappers.
  invalidatePasskeys({ candidateIds: ids, chainId });
  for (const {account,...record} of changedMlDsa) writeMlDsaRecord(account,chainId,record,{replace:true});

  // Phase 3: commit all re-encrypted blobs and update in-memory session.
  for (const entry of reEncrypted) {
    if (entry.kind === 'main') {
      writeEncryptedBlob(entry.seedId, entry.batchNumber, chainId, entry.blob);
    } else if (entry.kind === 'conflict') {
      writeConflictEncryptedBlob(entry.seedId, entry.batchNumber, chainId, entry.blob);
    } else {
      writeConflict2EncryptedBlob(entry.seedId, entry.batchNumber, chainId, entry.blob);
    }
  }

  passphrase = newPassphrase;
  sessionHint = hint;
  for (const entry of reEncrypted) {
    if (entry.kind === 'main') {
      seeds.set(cacheKey(entry.seedId, entry.batchNumber, chainId), entry.seed);
    }
  }
  touchWotsIdle();
  notify();

  return { reencrypted: reEncrypted.length + changedMlDsa.length, passphraseHint: hint };
}

export function installWotsLockListeners() {
  if (typeof window === 'undefined') return () => {};
  const onHide = () => {
    lockWotsSession();
  };
  const onActivity = () => {
    if (isWotsUnlocked()) touchWotsIdle();
  };
  window.addEventListener('pagehide', onHide);
  window.addEventListener('beforeunload', onHide);
  window.addEventListener('pointerdown', onActivity);
  window.addEventListener('keydown', onActivity);
  return () => {
    window.removeEventListener('pagehide', onHide);
    window.removeEventListener('beforeunload', onHide);
    window.removeEventListener('pointerdown', onActivity);
    window.removeEventListener('keydown', onActivity);
  };
}
