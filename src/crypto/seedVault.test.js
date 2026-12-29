import { getPublicClient } from '../contracts/accountService.js';
import { QMS_V2_CONTRACTS } from '../contracts/addresses.js';
import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import {
  BACKUP_TYPE,
  BACKUP_VERSION,
  DEFAULT_PBKDF2_ITERATIONS,
  decryptBytes,
  encryptBytes,
  MAX_PASSPHRASE_HINT_LENGTH,
  decryptSeedHex,
  encryptSeedHex,
  parseBackupDocument,
  peekBackupPassphraseHint,
  randomSeedHex,
  sanitizePassphraseHint,
  seedBytesToHex,
  seedHexToBytes,
  verifyBackupPassphrase,
} from './seedVault.js';
import {
  setSeedStorage,
  readPlaintextSeed,
  seedStorageKey,
  hasEncryptedSeed,
  writeBatchMeta,
  readBatchMeta,
  readEncryptedBlob,
  readConflictEncryptedBlob,
  writeConflictEncryptedBlob,
  hasConflictEncryptedSeed,
  readConflict2EncryptedBlob,
  hasConflict2EncryptedSeed,
  writeEncryptedBlob,
  pickPreparedPqBatch,
  markBatchPrepared,
  markBatchInstalled,
  markBatchesInstalledByRoots,
  chooseReseedBatchNumber,
} from './seedStore.js';
import {
  buildWotsBackup,
  changeWotsPassphrase,
  normalizeBackupFilename,
  createRandomEncryptedSeed,
  getSessionPassphraseHint,
  lockWotsSession,
  markBackupConfirmed,
  hasBackupConfirmed,
  migratePlaintextSeeds,
  readVaultPassphraseHint,
  restoreWotsBackup,
  sealBackupWalletExtras,
  unlockWotsSession,
  getSessionSeed,
} from './seedSession.js';
import { findWotsBatchForRoot, generatePQKeyBatch, getStoredBatch, readExistingWotsSeed, requireSessionSeed } from './wots.js';
import {
  explorerRows,
  markOnChainWotsBatchInstalled,
  PQ_REGISTERED_TOPIC,
  PQ_ROTATED_TOPIC,
  pqRootSeenInExplorerLogs,
  pqRootSeenOnChain,
  prepareNextPqBatch,
  setExplorerFetch,
  setPqHistoryRpcLookup,
} from '../contracts/accountService.js';
import {
  isIncompleteSpentLedger,
  markLeafSpent,
  readSpentMap,
  selectLeafIndex,
  setSpentLeafStorage,
  withWotsAccountLock,
} from '../utils/spentLeaves.js';
import {
  addContact,
  findContactByAddress,
  setAddressBookStorage,
} from '../utils/addressBook.js';
import {
  addCustomToken,
  isCustomTokenTracked,
  setTokenStorage,
} from '../utils/tokens.js';

class MemoryStorage {
  constructor() {
    this.m = new Map();
  }
  getItem(k) {
    return this.m.has(k) ? this.m.get(k) : null;
  }
  setItem(k, v) {
    this.m.set(k, String(v));
  }
  removeItem(k) {
    this.m.delete(k);
  }
  keys() {
    return [...this.m.keys()];
  }
  get length() {
    return this.m.size;
  }
  key(i) {
    return [...this.m.keys()][i] ?? null;
  }
}

const ACCOUNT = '0x1111111111111111111111111111111111111111';
const VALIDATOR = '0x2222222222222222222222222222222222222222';
const PASS = 'correct-horse-battery';
const ITER = 100000;
const ROOT_A = `0x${'aa'.repeat(32)}`;
const ROOT_B = `0x${'bb'.repeat(32)}`;

describe('backup file names', () => {
  it('trims names and appends the JSON extension', () => {
    assert.equal(normalizeBackupFilename('  samir  '), 'samir.json');
  });
  it('preserves an existing JSON extension without duplicating it', () => {
    assert.equal(normalizeBackupFilename('samir.json'), 'samir.json');
    assert.equal(normalizeBackupFilename('samir.JSON'), 'samir.JSON');
  });
  it('strips every invalid filename character and control character', () => {
    assert.equal(normalizeBackupFilename('a/b\\c:d*e?f"g<h>i|j\u0000\n'), 'abcdefghij.json');
  });
  it('uses the fallback for blank or fully stripped input', () => {
    for (const input of ['', '   ', '/\\:*?"<>|', '.', '.json', null]) assert.equal(normalizeBackupFilename(input, 'vault-backup'), 'vault-backup.json');
  });
  it('sanitizes the fallback and has a safe final default', () => {
    assert.equal(normalizeBackupFilename('', '  my/backup.json  '), 'mybackup.json');
    assert.equal(normalizeBackupFilename('', '///'), 'quantumsafe-backup.json');
  });
  it('preserves Unicode names and removes trailing dots or spaces', () => {
    assert.equal(normalizeBackupFilename('नया backup.  '), 'नया backup.json');
  });
});

describe('encrypted Winternitz OTS seed vault', () => {
  it('rejects invalid PBKDF2 work factors before deriving a key', async () => {
    for (const iter of [0, 99999, 2000001, -1, 100000.5, '100000', NaN, Infinity]) {
      await assert.rejects(decryptBytes({ ct: 'AA==', salt: 'AA==', iv: 'AA==', iter }, PASS), { code: 'BAD_BACKUP' });
    }
  });

  it('accepts both inclusive PBKDF2 bounds and the legacy missing-iteration default', async () => {
    const bytes = new TextEncoder().encode('vault test');
    for (const iterations of [100000, 2000000]) {
      const enc = await encryptBytes(bytes, PASS, { iterations });
      assert.equal(new TextDecoder().decode(await decryptBytes(enc, PASS)), 'vault test');
    }
    const enc = await encryptBytes(bytes, PASS);
    delete enc.iter;
    assert.equal(new TextDecoder().decode(await decryptBytes(enc, PASS)), 'vault test');
  });

  it('authenticates the spent ledger and ignores injected plaintext ledger records', async () => {
    await createRandomEncryptedSeed({ accountAddress: ACCOUNT, chainId: 19480, batchNumber: 1, passphrase: PASS, iterations: ITER });
    markLeafSpent({ chainId: 19480, account: ACCOUNT, validator: VALIDATOR, epoch: 1, leafIndex: 0, batchNumber: 1, purpose: 'eip1271', userOpHash: `0x${'ab'.repeat(32)}` });
    const doc = await sealBackupWalletExtras(buildWotsBackup({ account: ACCOUNT, chainId: 19480 }), PASS);
    assert.equal(doc.spentLeaves, undefined);
    doc.spentLeaves = []; // Unauthenticated top-level edits cannot clear protected records.
    lockWotsSession();
    const empty = new MemoryStorage();
    setSeedStorage(empty); setSpentLeafStorage(empty);
    const result = await restoreWotsBackup({ raw: doc, passphrase: PASS, accountAddress: ACCOUNT, chainId: 19480 });
    assert.equal(result.spentLedgerMissing, false);
    assert.ok(readSpentMap(19480, ACCOUNT, VALIDATOR, 1)['0']);
  });

  it('rejects damaged metadata before writing restored seeds', async () => {
    await createRandomEncryptedSeed({ accountAddress: ACCOUNT, chainId: 19480, batchNumber: 1, passphrase: PASS, iterations: ITER });
    const doc = await sealBackupWalletExtras(buildWotsBackup({ account: ACCOUNT, chainId: 19480 }), PASS);
    doc.walletExtrasEnc.ct = (doc.walletExtrasEnc.ct[0] === 'A' ? 'B' : 'A') + doc.walletExtrasEnc.ct.slice(1);
    lockWotsSession();
    const empty = new MemoryStorage();
    setSeedStorage(empty); setSpentLeafStorage(empty);
    await assert.rejects(restoreWotsBackup({ raw: doc, passphrase: PASS, accountAddress: ACCOUNT, chainId: 19480 }), { code: 'BAD_BACKUP' });
    assert.equal(hasEncryptedSeed(ACCOUNT, 1, 19480), false);
  });

  it('imports legacy v2 encrypted extras with a plaintext spent ledger', async () => {
    await createRandomEncryptedSeed({ accountAddress: ACCOUNT, chainId: 19480, batchNumber: 1, passphrase: PASS, iterations: ITER });
    const doc = buildWotsBackup({ account: ACCOUNT, chainId: 19480 });
    doc.walletExtrasEnc = await encryptBytes(new TextEncoder().encode(JSON.stringify({ addressBook: [], customTokens: {} })), PASS, { iterations: ITER });
    const result = await restoreWotsBackup({ raw: doc, passphrase: PASS, accountAddress: ACCOUNT, chainId: 19480 });
    assert.equal(result.spentLedgerIncluded, true);
    assert.equal(result.spentLedgerMissing, true);
    assert.equal(isIncompleteSpentLedger(19480, ACCOUNT), true);
  });

  it('marks a backup incomplete when encrypted metadata is stripped and a plaintext ledger is supplied', async () => {
    await createRandomEncryptedSeed({ accountAddress: ACCOUNT, chainId: 19480, batchNumber: 1, passphrase: PASS, iterations: ITER });
    const doc = await sealBackupWalletExtras(buildWotsBackup({ account: ACCOUNT, chainId: 19480 }), PASS);
    delete doc.walletExtrasEnc;
    doc.spentLeaves = [];
    doc.spentLedgerAuthenticated = true; // A plaintext claim is not trusted.
    lockWotsSession();
    const empty = new MemoryStorage();
    setSeedStorage(empty); setSpentLeafStorage(empty);
    const result = await restoreWotsBackup({ raw: doc, passphrase: PASS, accountAddress: ACCOUNT, chainId: 19480 });
    assert.equal(result.batches, 1);
    assert.equal(result.spentLedgerIncluded, true);
    assert.equal(result.spentLedgerMissing, true);
    assert.equal(isIncompleteSpentLedger(19480, ACCOUNT), true);
  });

  const originalReadContract=getPublicClient(19480).readContract;
  beforeEach(() => {
    getPublicClient(19480).readContract=async args=>args.functionName==='entryPoint'?QMS_V2_CONTRACTS.entryPoint:originalReadContract(args);
    const storage = new MemoryStorage();
    setSeedStorage(storage);
    setSpentLeafStorage(storage);
    setAddressBookStorage(new MemoryStorage());
    setTokenStorage(new MemoryStorage());
    lockWotsSession();
    setExplorerFetch(null);
    setPqHistoryRpcLookup(null);
  });

  afterEach(() => {
    getPublicClient(19480).readContract=originalReadContract;
    setExplorerFetch(null);
    setPqHistoryRpcLookup(null);
  });

  it('encrypts and decrypts a seed', async () => {
    const seed = randomSeedHex();
    const blob = await encryptSeedHex(seed, PASS, { iterations: ITER });
    assert.ok(blob.ct && blob.salt && blob.iv);
    assert.equal(blob.iter, ITER);
    const out = await decryptSeedHex(blob, PASS);
    assert.equal(out.toLowerCase(), seed.toLowerCase());
  });

  it('rejects a wrong passphrase', async () => {
    const seed = randomSeedHex();
    const blob = await encryptSeedHex(seed, PASS, { iterations: ITER });
    await assert.rejects(() => decryptSeedHex(blob, 'wrong-passphrase-here'), (err) => err.code === 'WRONG_PASSPHRASE');
  });

  it('round-trips a backup file', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const doc = buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 });
    const raw = JSON.stringify(doc);
    const parsed = parseBackupDocument(raw);
    await verifyBackupPassphrase(parsed, PASS);
    lockWotsSession();
    const empty = new MemoryStorage();
    setSeedStorage(empty);
    setSpentLeafStorage(empty);
    const result = await restoreWotsBackup({
      raw,
      passphrase: PASS,
      accountAddress: ACCOUNT,
      chainId: 19480,
    });
    assert.equal(result.spentLedgerMissing, true);
    assert.equal(result.spentLedgerIncluded, true);
    assert.equal(doc.v, BACKUP_VERSION);
    assert.ok(Array.isArray(doc.spentLeaves));
    assert.equal(result.batches, 1);
    assert.ok(getSessionSeed(ACCOUNT, 1, 19480));
  });

  it('includes the used-key record in a backup and merges it on restore', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    markLeafSpent({
      chainId: 19480,
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: `0x${'aa'.repeat(32)}`,
      signature: '0xsig-a',
      batchNumber: 1,
    });
    const doc = buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 });
    assert.equal(doc.v, 2);
    assert.equal(doc.spentLeaves.length, 1);
    assert.equal(doc.spentLeaves[0].leaves['0'].userOpHash, `0x${'aa'.repeat(32)}`);
    assert.equal(doc.spentLeaves[0].leaves['0'].signature, '0xsig-a');

    const other = new MemoryStorage();
    setSeedStorage(other);
    setSpentLeafStorage(other);
    markLeafSpent({
      chainId: 19480,
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: `0x${'bb'.repeat(32)}`,
      signature: '0xsig-b',
      batchNumber: 1,
    });
    const result = await restoreWotsBackup({
      raw: JSON.stringify(doc),
      passphrase: PASS,
      accountAddress: ACCOUNT,
      chainId: 19480,
    });
    assert.equal(result.spentLedgerMissing, true);
    assert.ok(result.spentLeavesMerged >= 1);
    assert.ok(result.spentLeavesBlocked >= 1);
    const merged = readSpentMap(19480, ACCOUNT, VALIDATOR, 1);
    assert.equal(merged['0'].blocked, true);
    assert.equal(isIncompleteSpentLedger(19480, ACCOUNT), true);
  });

  it('restores a version 1 backup and blocks new sends until rotation', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const doc = buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 });
    const v1 = {
      type: BACKUP_TYPE,
      v: 1,
      account: doc.account,
      chainId: doc.chainId,
      createdAt: doc.createdAt,
      batches: doc.batches,
    };
    const other = new MemoryStorage();
    setSeedStorage(other);
    setSpentLeafStorage(other);
    const result = await restoreWotsBackup({
      raw: JSON.stringify(v1),
      passphrase: PASS,
      accountAddress: ACCOUNT,
      chainId: 19480,
    });
    assert.equal(result.spentLedgerMissing, true);
    assert.equal(result.spentLedgerIncluded, false);
    assert.equal(isIncompleteSpentLedger(19480, ACCOUNT), true);
    const unused = Array(16).fill(false);
    assert.throws(
      () =>
        selectLeafIndex({
          onChainUsed: unused,
          spentByIndex: {},
          userOpHash: `0x${'cc'.repeat(32)}`,
          reserveLast: true,
          incompleteLedger: true,
        }),
      (err) => err.code === 'BACKUP_LEDGER_INCOMPLETE'
    );
    const rotate = selectLeafIndex({
      onChainUsed: unused,
      spentByIndex: {},
      userOpHash: `0x${'cc'.repeat(32)}`,
      reserveLast: false,
      incompleteLedger: true,
    });
    assert.equal(rotate.leafIndex, 0);
  });

  it('rejects a bad backup file', () => {
    assert.throws(() => parseBackupDocument('{nope'), (err) => err.code === 'BAD_BACKUP');
    assert.throws(() => parseBackupDocument({ type: 'other', batches: [] }), (err) => err.code === 'BAD_BACKUP');
  });

  it('migrates an old plain-text seed into the encrypted store and deletes the plain copy', async () => {
    const storage = new MemoryStorage();
    setSeedStorage(storage);
    const seed = randomSeedHex();
    storage.setItem(seedStorageKey(ACCOUNT, 1, 19480), seed);
    assert.equal(readPlaintextSeed(ACCOUNT, 1, 19480), seed);

    const { migrated } = await migratePlaintextSeeds({
      candidateIds: [ACCOUNT],
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    assert.equal(migrated, 1);
    assert.equal(readPlaintextSeed(ACCOUNT, 1, 19480), null);
    assert.equal(hasEncryptedSeed(ACCOUNT, 1, 19480), true);
    assert.equal(getSessionSeed(ACCOUNT, 1, 19480).toLowerCase(), seed.toLowerCase());

    lockWotsSession();
    await unlockWotsSession({
      passphrase: PASS,
      candidateIds: [ACCOUNT],
      chainId: 19480,
    });
    assert.equal(getSessionSeed(ACCOUNT, 1, 19480).toLowerCase(), seed.toLowerCase());
  });

  it('seed hex helpers keep 32 bytes', () => {
    const seed = randomSeedHex();
    assert.equal(seedBytesToHex(seedHexToBytes(seed)).toLowerCase(), seed.toLowerCase());
  });

  it('new encryptions default to 600000 PBKDF2 iterations', () => {
    assert.equal(DEFAULT_PBKDF2_ITERATIONS, 600000);
  });

  it('refuses to restore over a different merkle root unless replace is set', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    writeBatchMeta(ACCOUNT, 1, 19480, { merkleRoot: ROOT_A, accountAddress: ACCOUNT, batchNumber: 1 });
    const raw = JSON.stringify(buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 }));

    lockWotsSession();
    setSeedStorage(new MemoryStorage());
    setSpentLeafStorage(new MemoryStorage());
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    writeBatchMeta(ACCOUNT, 1, 19480, { merkleRoot: ROOT_B, accountAddress: ACCOUNT, batchNumber: 1 });
    const before = readEncryptedBlob(ACCOUNT, 1, 19480);

    await assert.rejects(
      () => restoreWotsBackup({ raw, passphrase: PASS, accountAddress: ACCOUNT, chainId: 19480 }),
      (err) => err.code === 'RESTORE_CONFLICT' && err.batchNumber === 1
    );
    assert.deepEqual(readEncryptedBlob(ACCOUNT, 1, 19480), before);
    assert.equal(readBatchMeta(ACCOUNT, 1, 19480).merkleRoot, ROOT_B);

    await restoreWotsBackup({
      raw,
      passphrase: PASS,
      accountAddress: ACCOUNT,
      chainId: 19480,
      replace: true,
    });
    assert.equal(String(readBatchMeta(ACCOUNT, 1, 19480).merkleRoot).toLowerCase(), ROOT_A);
  });

  it('wipes leftover plaintext after a successful restore', async () => {
    const storage = new MemoryStorage();
    setSeedStorage(storage);
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    writeBatchMeta(ACCOUNT, 1, 19480, { merkleRoot: ROOT_A, accountAddress: ACCOUNT, batchNumber: 1 });
    const raw = JSON.stringify(buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 }));

    lockWotsSession();
    const empty = new MemoryStorage();
    setSeedStorage(empty);
    empty.setItem(seedStorageKey(ACCOUNT, 1, 19480), randomSeedHex());
    assert.ok(readPlaintextSeed(ACCOUNT, 1, 19480));

    await assert.rejects(
      () => restoreWotsBackup({ raw, passphrase: PASS, accountAddress: ACCOUNT, chainId: 19480 }),
      (err) => err.code === 'RESTORE_CONFLICT'
    );
    await restoreWotsBackup({
      raw,
      passphrase: PASS,
      accountAddress: ACCOUNT,
      chainId: 19480,
      replace: true,
    });
    assert.equal(readPlaintextSeed(ACCOUNT, 1, 19480), null);
    assert.equal(hasEncryptedSeed(ACCOUNT, 1, 19480), true);
  });

  it('does not mark a leaf spent when the vault is locked', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    lockWotsSession();
    let marked = false;
    await assert.rejects(
      () =>
        withWotsAccountLock(19480, ACCOUNT, async () => {
          requireSessionSeed(ACCOUNT, 1, 19480);
          marked = true;
          markLeafSpent({
            chainId: 19480,
            account: ACCOUNT,
            validator: VALIDATOR,
            epoch: 1,
            leafIndex: 0,
            userOpHash: `0x${'33'.repeat(32)}`,
            batchNumber: 1,
          });
        }),
      (err) => err.code === 'SEED_LOCKED'
    );
    assert.equal(marked, false);
    assert.deepEqual(readSpentMap(19480, ACCOUNT, VALIDATOR, 1), {});
  });

  it('migrates leftover plaintext beside encrypted keys and will not sign from plaintext when encrypted exists', async () => {
    const storage = new MemoryStorage();
    setSeedStorage(storage);
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const encSeed = getSessionSeed(ACCOUNT, 1, 19480);
    const leftover = randomSeedHex();
    const plain2 = randomSeedHex();
    storage.setItem(seedStorageKey(ACCOUNT, 1, 19480), leftover);
    storage.setItem(seedStorageKey(ACCOUNT, 2, 19480), plain2);
    assert.equal(readPlaintextSeed(ACCOUNT, 1, 19480), leftover);

    lockWotsSession();
    assert.throws(() => requireSessionSeed(ACCOUNT, 1, 19480), (err) => err.code === 'SEED_LOCKED');
    assert.equal(readExistingWotsSeed(ACCOUNT, 1, 19480), null);

    await unlockWotsSession({
      passphrase: PASS,
      candidateIds: [ACCOUNT],
      chainId: 19480,
    });
    const { migrated, conflicts } = await migratePlaintextSeeds({
      candidateIds: [ACCOUNT],
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    assert.equal(migrated, 1);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].batchNumber, 1);
    assert.match(conflicts[0].message, /batch 1/);
    assert.equal(readPlaintextSeed(ACCOUNT, 1, 19480), null);
    assert.equal(readPlaintextSeed(ACCOUNT, 2, 19480), null);
    assert.equal(hasConflictEncryptedSeed(ACCOUNT, 1, 19480), true);
    assert.ok(readConflictEncryptedBlob(ACCOUNT, 1, 19480)?.ct);
    assert.equal(getSessionSeed(ACCOUNT, 1, 19480).toLowerCase(), encSeed.toLowerCase());
    assert.equal(getSessionSeed(ACCOUNT, 2, 19480).toLowerCase(), plain2.toLowerCase());

    const doc = buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 });
    assert.equal(doc.batches.filter((b) => b.conflict).length, 1);
    assert.equal(doc.batches.filter((b) => !b.conflict).length, 2);
  });

  it('keeps both keys when mixed plaintext and encrypted seeds differ', async () => {
    const storage = new MemoryStorage();
    setSeedStorage(storage);
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const encSeed = getSessionSeed(ACCOUNT, 1, 19480);
    const other = randomSeedHex();
    storage.setItem(seedStorageKey(ACCOUNT, 1, 19480), other);

    const { migrated, conflicts } = await migratePlaintextSeeds({
      candidateIds: [ACCOUNT],
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    assert.equal(migrated, 0);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].message, 'Two different quantum keys were found for batch 1. Both were kept.');
    assert.equal(readPlaintextSeed(ACCOUNT, 1, 19480), null);
    assert.equal(hasEncryptedSeed(ACCOUNT, 1, 19480), true);
    assert.equal(hasConflictEncryptedSeed(ACCOUNT, 1, 19480), true);
    assert.equal(getSessionSeed(ACCOUNT, 1, 19480).toLowerCase(), encSeed.toLowerCase());
  });

  it('keeps plaintext when the encrypted blob cannot be decrypted', async () => {
    const storage = new MemoryStorage();
    setSeedStorage(storage);
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const leftover = randomSeedHex();
    storage.setItem(seedStorageKey(ACCOUNT, 1, 19480), leftover);
    lockWotsSession();

    const { migrated, conflicts } = await migratePlaintextSeeds({
      candidateIds: [ACCOUNT],
      chainId: 19480,
      passphrase: 'wrong-passphrase-here',
      iterations: ITER,
    });
    assert.equal(migrated, 0);
    assert.equal(conflicts.length, 0);
    assert.equal(readPlaintextSeed(ACCOUNT, 1, 19480), leftover);
    assert.equal(hasConflictEncryptedSeed(ACCOUNT, 1, 19480), false);
  });

  it('raises RESTORE_CONFLICT when an existing key has no saved merkleRoot', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    writeBatchMeta(ACCOUNT, 1, 19480, { merkleRoot: ROOT_A, accountAddress: ACCOUNT, batchNumber: 1 });
    const raw = JSON.stringify(buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 }));

    lockWotsSession();
    setSeedStorage(new MemoryStorage());
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    lockWotsSession();
    assert.equal(readBatchMeta(ACCOUNT, 1, 19480), null);

    await assert.rejects(
      () => restoreWotsBackup({ raw, passphrase: PASS, accountAddress: ACCOUNT, chainId: 19480 }),
      (err) => err.code === 'RESTORE_CONFLICT' && err.batchNumber === 1
    );
    assert.equal(hasEncryptedSeed(ACCOUNT, 1, 19480), true);
  });

  it('stores a third different seed as conflict2 when a conflict copy already exists', async () => {
    const storage = new MemoryStorage();
    setSeedStorage(storage);
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const seedB = randomSeedHex();
    const seedC = randomSeedHex();
    writeConflictEncryptedBlob(
      ACCOUNT,
      1,
      19480,
      await encryptSeedHex(seedB, PASS, { iterations: ITER })
    );
    storage.setItem(seedStorageKey(ACCOUNT, 1, 19480), seedC);

    const { conflicts } = await migratePlaintextSeeds({
      candidateIds: [ACCOUNT],
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].message, 'Two different quantum keys were found for batch 1. Both were kept.');
    assert.equal(readPlaintextSeed(ACCOUNT, 1, 19480), null);
    assert.equal(hasConflictEncryptedSeed(ACCOUNT, 1, 19480), true);
    assert.equal(hasConflict2EncryptedSeed(ACCOUNT, 1, 19480), true);
    const keptB = await decryptSeedHex(readConflictEncryptedBlob(ACCOUNT, 1, 19480), PASS);
    const keptC = await decryptSeedHex(readConflict2EncryptedBlob(ACCOUNT, 1, 19480), PASS);
    assert.equal(keptB.toLowerCase(), seedB.toLowerCase());
    assert.equal(keptC.toLowerCase(), seedC.toLowerCase());

    const doc = buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 });
    assert.equal(doc.batches.filter((b) => b.conflict === 2).length, 1);
    assert.equal(doc.batches.filter((b) => b.conflict === true).length, 1);

    lockWotsSession();
    setSeedStorage(new MemoryStorage());
    await restoreWotsBackup({
      raw: JSON.stringify(doc),
      passphrase: PASS,
      accountAddress: ACCOUNT,
      chainId: 19480,
    });
    assert.equal(hasConflictEncryptedSeed(ACCOUNT, 1, 19480), true);
    assert.equal(hasConflict2EncryptedSeed(ACCOUNT, 1, 19480), true);
    const restoredC = await decryptSeedHex(readConflict2EncryptedBlob(ACCOUNT, 1, 19480), PASS);
    assert.equal(restoredC.toLowerCase(), seedC.toLowerCase());
  });

  it('leaves plaintext when an existing conflict copy cannot be decrypted', async () => {
    const storage = new MemoryStorage();
    setSeedStorage(storage);
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const leftover = randomSeedHex();
    writeConflictEncryptedBlob(
      ACCOUNT,
      1,
      19480,
      await encryptSeedHex(randomSeedHex(), 'other-passphrase-here', { iterations: ITER })
    );
    storage.setItem(seedStorageKey(ACCOUNT, 1, 19480), leftover);

    const { conflicts } = await migratePlaintextSeeds({
      candidateIds: [ACCOUNT],
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].keptPlaintext, true);
    assert.equal(readPlaintextSeed(ACCOUNT, 1, 19480), leftover);
    assert.equal(hasConflict2EncryptedSeed(ACCOUNT, 1, 19480), false);
  });

  it('refuses to overwrite a different conflict copy on restore unless replace is set', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    writeBatchMeta(ACCOUNT, 1, 19480, { merkleRoot: ROOT_A, accountAddress: ACCOUNT, batchNumber: 1 });
    const seedB = randomSeedHex();
    writeConflictEncryptedBlob(
      ACCOUNT,
      1,
      19480,
      await encryptSeedHex(seedB, PASS, { iterations: ITER })
    );
    const raw = JSON.stringify(buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 }));
    const mainEnc = readEncryptedBlob(ACCOUNT, 1, 19480);

    lockWotsSession();
    const local = new MemoryStorage();
    setSeedStorage(local);
    writeEncryptedBlob(ACCOUNT, 1, 19480, mainEnc);
    writeBatchMeta(ACCOUNT, 1, 19480, { merkleRoot: ROOT_A, accountAddress: ACCOUNT, batchNumber: 1 });
    const seedC = randomSeedHex();
    const conflictC = await encryptSeedHex(seedC, PASS, { iterations: ITER });
    writeConflictEncryptedBlob(ACCOUNT, 1, 19480, conflictC);

    await assert.rejects(
      () => restoreWotsBackup({ raw, passphrase: PASS, accountAddress: ACCOUNT, chainId: 19480 }),
      (err) => err.code === 'RESTORE_CONFLICT' && err.batchNumber === 1
    );
    const stillC = await decryptSeedHex(readConflictEncryptedBlob(ACCOUNT, 1, 19480), PASS);
    assert.equal(stillC.toLowerCase(), seedC.toLowerCase());

    await restoreWotsBackup({
      raw,
      passphrase: PASS,
      accountAddress: ACCOUNT,
      chainId: 19480,
      replace: true,
    });
    const replaced = await decryptSeedHex(readConflictEncryptedBlob(ACCOUNT, 1, 19480), PASS);
    assert.equal(replaced.toLowerCase(), seedB.toLowerCase());
  });

  it('restores a backup onto a related old account', async () => {
    const other = '0x3333333333333333333333333333333333333333';
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const batch = generatePQKeyBatch(ACCOUNT, 1, 19480);
    const doc = buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 });
    const otherStore = new MemoryStorage();
    setSeedStorage(otherStore);
    setSpentLeafStorage(otherStore);
    await restoreWotsBackup({
      raw: JSON.stringify(doc),
      passphrase: PASS,
      accountAddress: other,
      chainId: 19480,
      relatedAddresses: [ACCOUNT, other],
    });
    assert.equal(hasEncryptedSeed(other, 1, 19480), true);
    assert.equal(hasEncryptedSeed(ACCOUNT, 1, 19480), true);
    const found = findWotsBatchForRoot(batch.merkleRoot, [other, ACCOUNT], undefined, 19480);
    assert.equal(found.seedId.toLowerCase(), other);
    assert.equal(found.merkleRoot.toLowerCase(), batch.merkleRoot.toLowerCase());
  });

  it('rejects a backup for an unrelated smart account', async () => {
    const other = '0x3333333333333333333333333333333333333333';
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    generatePQKeyBatch(ACCOUNT, 1, 19480);
    const doc = buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 });
    await assert.rejects(
      () =>
        restoreWotsBackup({
          raw: JSON.stringify(doc),
          passphrase: PASS,
          accountAddress: other,
          chainId: 19480,
        }),
      (err) => err.code === 'BAD_BACKUP'
    );
  });

  it('fills merkleRoot from the seed when the backup omitted it', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const batch = generatePQKeyBatch(ACCOUNT, 1, 19480);
    const doc = buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 });
    const stripped = {
      ...doc,
      batches: doc.batches.map((b) => ({ ...b, merkleRoot: null })),
    };
    const otherStore = new MemoryStorage();
    setSeedStorage(otherStore);
    setSpentLeafStorage(otherStore);
    await restoreWotsBackup({
      raw: JSON.stringify(stripped),
      passphrase: PASS,
      accountAddress: ACCOUNT,
      chainId: 19480,
    });
    const meta = readBatchMeta(ACCOUNT, 1, 19480);
    assert.equal(String(meta.merkleRoot).toLowerCase(), batch.merkleRoot.toLowerCase());
    const found = findWotsBatchForRoot(batch.merkleRoot, [ACCOUNT], undefined, 19480);
    assert.ok(found);
  });

  it('drops cached Merkle proofs when restoring so signing rebuilds from the seed', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const batch = generatePQKeyBatch(ACCOUNT, 1, 19480);
    writeBatchMeta(ACCOUNT, 1, 19480, {
      accountAddress: ACCOUNT,
      batchNumber: 1,
      merkleRoot: batch.merkleRoot,
      otsRoots: Array(16).fill(`0x${'11'.repeat(32)}`),
      l1: Array(8).fill(`0x${'22'.repeat(32)}`),
      l2: Array(4).fill(`0x${'33'.repeat(32)}`),
      l3: Array(2).fill(`0x${'44'.repeat(32)}`),
      prepared: true,
      installed: true,
    });
    const doc = buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 });
    await restoreWotsBackup({
      raw: JSON.stringify(doc),
      passphrase: PASS,
      accountAddress: ACCOUNT,
      chainId: 19480,
      replace: true,
    });
    const meta = readBatchMeta(ACCOUNT, 1, 19480);
    assert.equal(String(meta.merkleRoot).toLowerCase(), batch.merkleRoot.toLowerCase());
    assert.equal(meta.otsRoots, undefined);
    assert.equal(meta.l1, undefined);
    assert.equal(meta.installed, true);
    const loaded = getStoredBatch(ACCOUNT, 1, 19480);
    assert.equal(loaded.otsRoots[0].toLowerCase(), batch.otsRoots[0].toLowerCase());
    assert.equal(loaded.merkleRoot.toLowerCase(), batch.merkleRoot.toLowerCase());
  });

  it('finds a stored key for batch 13 and higher', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 13,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const batch = generatePQKeyBatch(ACCOUNT, 13, 19480);
    const found = findWotsBatchForRoot(batch.merkleRoot, [ACCOUNT], undefined, 19480);
    assert.equal(found.batchNumber, 13);
    assert.equal(found.seedId, ACCOUNT);
    assert.equal(found.merkleRoot.toLowerCase(), batch.merkleRoot.toLowerCase());

    lockWotsSession();
    await unlockWotsSession({
      passphrase: PASS,
      candidateIds: [ACCOUNT],
      chainId: 19480,
    });
    assert.ok(getSessionSeed(ACCOUNT, 13, 19480));
  });

  it('includes batch 13 in a backup', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    generatePQKeyBatch(ACCOUNT, 1, 19480);
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 13,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    generatePQKeyBatch(ACCOUNT, 13, 19480);
    const doc = buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 });
    const numbers = doc.batches.map((b) => b.batchNumber).sort((a, b) => a - b);
    assert.deepEqual(numbers, [1, 13]);
  });

  it('reuses a prepared batch after a canceled switch-back', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    generatePQKeyBatch(ACCOUNT, 1, 19480);
    markBatchInstalled(ACCOUNT, 1, 19480);
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 2,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const prepared = generatePQKeyBatch(ACCOUNT, 2, 19480);
    markBatchPrepared(ACCOUNT, 2, 19480);
    const picked = pickPreparedPqBatch({
      accountAddress: ACCOUNT,
      chainId: 19480,
    });
    assert.equal(picked.batchNumber, 2);
    assert.equal(picked.merkleRoot.toLowerCase(), prepared.merkleRoot.toLowerCase());

    const first = await prepareNextPqBatch({
      accountAddress: ACCOUNT,
      ownerAddress: ACCOUNT,
      chainId: 19480,
      installedRoot: `0x${'11'.repeat(32)}`,
      historyRoots: [],
    });
    assert.equal(first.reused, true);
    assert.equal(first.batchNumber, 2);
    const retry = await prepareNextPqBatch({
      accountAddress: ACCOUNT,
      ownerAddress: ACCOUNT,
      chainId: 19480,
      installedRoot: `0x${'11'.repeat(32)}`,
      historyRoots: [],
    });
    assert.equal(retry.reused, true);
    assert.equal(retry.batchNumber, 2);
    assert.equal(retry.merkleRoot.toLowerCase(), first.merkleRoot.toLowerCase());
  });

  it('creates batch 3 after batch 1 was used, reseeded to 2, then switched to ECDSA', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const batch1 = generatePQKeyBatch(ACCOUNT, 1, 19480);
    markBatchPrepared(ACCOUNT, 1, 19480);
    markBatchInstalled(ACCOUNT, 1, 19480);
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 2,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const batch2 = generatePQKeyBatch(ACCOUNT, 2, 19480);
    markBatchPrepared(ACCOUNT, 2, 19480);
    markBatchInstalled(ACCOUNT, 2, 19480);

    const picked = pickPreparedPqBatch({ accountAddress: ACCOUNT, chainId: 19480 });
    assert.equal(picked, null);

    const next = await prepareNextPqBatch({
      accountAddress: ACCOUNT,
      ownerAddress: ACCOUNT,
      chainId: 19480,
      installedRoot: batch2.merkleRoot,
      historyRoots: [],
    });
    assert.equal(next.reused, false);
    assert.equal(next.batchNumber, 3);
    assert.notEqual(next.merkleRoot.toLowerCase(), batch1.merkleRoot.toLowerCase());
    assert.notEqual(next.merkleRoot.toLowerCase(), batch2.merkleRoot.toLowerCase());
    assert.equal(readBatchMeta(ACCOUNT, 3, 19480).prepared, true);
    assert.equal(readBatchMeta(ACCOUNT, 3, 19480).installed, false);

    const retry = await prepareNextPqBatch({
      accountAddress: ACCOUNT,
      ownerAddress: ACCOUNT,
      chainId: 19480,
      installedRoot: batch2.merkleRoot,
      historyRoots: [],
    });
    assert.equal(retry.reused, true);
    assert.equal(retry.batchNumber, 3);
    assert.equal(retry.merkleRoot.toLowerCase(), next.merkleRoot.toLowerCase());
  });

  it('never reuses a batch that was installed once', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    generatePQKeyBatch(ACCOUNT, 1, 19480);
    markBatchPrepared(ACCOUNT, 1, 19480);
    markBatchInstalled(ACCOUNT, 1, 19480);
    markBatchPrepared(ACCOUNT, 1, 19480);

    assert.equal(pickPreparedPqBatch({ accountAddress: ACCOUNT, chainId: 19480 }), null);
    assert.equal(readBatchMeta(ACCOUNT, 1, 19480).installed, true);

    const next = await prepareNextPqBatch({
      accountAddress: ACCOUNT,
      ownerAddress: ACCOUNT,
      chainId: 19480,
      installedRoot: `0x${'00'.repeat(32)}`,
      historyRoots: [],
    });
    assert.equal(next.reused, false);
    assert.equal(next.batchNumber, 2);
  });

  it('creates a new batch when the on-chain root cannot be read', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    generatePQKeyBatch(ACCOUNT, 1, 19480);
    markBatchInstalled(ACCOUNT, 1, 19480);
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 2,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    generatePQKeyBatch(ACCOUNT, 2, 19480);
    markBatchPrepared(ACCOUNT, 2, 19480);

    const next = await prepareNextPqBatch({
      accountAddress: ACCOUNT,
      ownerAddress: ACCOUNT,
      chainId: 19480,
      installedRoot: null,
    });
    assert.equal(next.reused, false);
    assert.equal(next.batchNumber, 3);
  });

  it('skips an installed next slot when choosing a reseed batch', () => {
    writeBatchMeta(ACCOUNT, 1, 19480, {
      accountAddress: ACCOUNT,
      batchNumber: 1,
      merkleRoot: ROOT_A,
      prepared: true,
      installed: true,
    });
    writeBatchMeta(ACCOUNT, 2, 19480, {
      accountAddress: ACCOUNT,
      batchNumber: 2,
      merkleRoot: ROOT_B,
      prepared: true,
      installed: true,
    });
    assert.equal(chooseReseedBatchNumber(1, ACCOUNT, ACCOUNT, 19480), 3);
    assert.equal(chooseReseedBatchNumber(2, ACCOUNT, ACCOUNT, 19480), 3);
  });

  it('does not reuse an unmarked batch after it landed and was later replaced', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const batch1 = generatePQKeyBatch(ACCOUNT, 1, 19480);
    markBatchPrepared(ACCOUNT, 1, 19480);
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 2,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const batch2 = generatePQKeyBatch(ACCOUNT, 2, 19480);
    markBatchPrepared(ACCOUNT, 2, 19480);
    markBatchInstalled(ACCOUNT, 2, 19480);

    assert.equal(readBatchMeta(ACCOUNT, 1, 19480).installed, false);
    assert.equal(pickPreparedPqBatch({ accountAddress: ACCOUNT, chainId: 19480 }).batchNumber, 1);

    const next = await prepareNextPqBatch({
      accountAddress: ACCOUNT,
      ownerAddress: ACCOUNT,
      chainId: 19480,
      installedRoot: batch2.merkleRoot,
      historyRoots: [batch1.merkleRoot, batch2.merkleRoot],
    });
    assert.equal(next.reused, false);
    assert.equal(next.batchNumber, 3);
    assert.notEqual(next.merkleRoot.toLowerCase(), batch1.merkleRoot.toLowerCase());
    assert.equal(readBatchMeta(ACCOUNT, 1, 19480).installed, true);
  });

  it('marks an unmarked current batch installed and does not reuse it', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const batch1 = generatePQKeyBatch(ACCOUNT, 1, 19480);
    markBatchPrepared(ACCOUNT, 1, 19480);
    assert.equal(readBatchMeta(ACCOUNT, 1, 19480).installed, false);

    const synced = await markOnChainWotsBatchInstalled({
      accountAddress: ACCOUNT,
      ownerAddress: ACCOUNT,
      chainId: 19480,
      installedRoot: batch1.merkleRoot,
    });
    assert.equal(synced.batchNumber, 1);
    assert.equal(readBatchMeta(ACCOUNT, 1, 19480).installed, true);

    const next = await prepareNextPqBatch({
      accountAddress: ACCOUNT,
      ownerAddress: ACCOUNT,
      chainId: 19480,
      installedRoot: batch1.merkleRoot,
      historyRoots: [batch1.merkleRoot],
    });
    assert.equal(next.reused, false);
    assert.equal(next.batchNumber, 2);
    assert.notEqual(next.merkleRoot.toLowerCase(), batch1.merkleRoot.toLowerCase());
    assert.equal(pickPreparedPqBatch({ accountAddress: ACCOUNT, chainId: 19480 }).batchNumber, 2);
  });

  it('creates a new batch when the chain history check fails', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    generatePQKeyBatch(ACCOUNT, 1, 19480);
    markBatchInstalled(ACCOUNT, 1, 19480);
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 2,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    generatePQKeyBatch(ACCOUNT, 2, 19480);
    markBatchPrepared(ACCOUNT, 2, 19480);

    const next = await prepareNextPqBatch({
      accountAddress: ACCOUNT,
      ownerAddress: ACCOUNT,
      chainId: 19480,
      installedRoot: `0x${'11'.repeat(32)}`,
      historyRoots: null,
    });
    assert.equal(next.reused, false);
    assert.equal(next.batchNumber, 3);
    assert.equal(readBatchMeta(ACCOUNT, 2, 19480).installed, false);
    assert.equal(readBatchMeta(ACCOUNT, 2, 19480).prepared, true);
  });

  it('marks local batches installed when their roots were seen on chain', () => {
    writeBatchMeta(ACCOUNT, 1, 19480, {
      accountAddress: ACCOUNT,
      batchNumber: 1,
      merkleRoot: ROOT_A,
      prepared: true,
      installed: false,
    });
    writeBatchMeta(ACCOUNT, 2, 19480, {
      accountAddress: ACCOUNT,
      batchNumber: 2,
      merkleRoot: ROOT_B,
      prepared: true,
      installed: false,
    });
    markBatchesInstalledByRoots({
      accountAddress: ACCOUNT,
      chainId: 19480,
      roots: [ROOT_A],
    });
    assert.equal(readBatchMeta(ACCOUNT, 1, 19480).installed, true);
    assert.equal(readBatchMeta(ACCOUNT, 2, 19480).installed, false);
  });

  it('treats explorer missing-topic-operator replies as a failed check', async () => {
    assert.throws(
      () =>
        explorerRows({
          status: '0',
          message: 'Required query parameters missing: topic0_1_opr, topic0_2_opr, topic1_2_opr',
          result: null,
        }),
      /Required query parameters missing/i
    );

    setPqHistoryRpcLookup(async () => {
      throw new Error('eth_getLogs range too large');
    });
    setExplorerFetch(async () => ({
      status: '0',
      message: 'Required query parameters missing: topic0_1_opr, topic0_2_opr, topic1_2_opr',
      result: null,
    }));
    const check = await pqRootSeenOnChain(ACCOUNT, 19480, ROOT_A);
    assert.equal(check.ok, false);
    assert.equal(check.seen, false);
  });

  it('sees a prepared root when explorer lists it as PQKeyRotated newKey', async () => {
    const accountTopic = `0x${ACCOUNT.slice(2).toLowerCase().padStart(64, '0')}`;
    const oldTopic = `0x${'11'.repeat(32)}`;
    const newTopic = ROOT_A;
    setPqHistoryRpcLookup(async () => {
      throw new Error('eth_getLogs range too large');
    });
    setExplorerFetch(async (url) => {
      if (String(url).includes(PQ_ROTATED_TOPIC)) {
        return {
          status: '1',
          message: 'OK',
          result: [
            {
              topics: [PQ_ROTATED_TOPIC, accountTopic, oldTopic, newTopic],
            },
          ],
        };
      }
      return { status: '0', message: 'No logs found', result: [] };
    });
    const check = await pqRootSeenOnChain(ACCOUNT, 19480, ROOT_A);
    assert.equal(check.ok, true);
    assert.equal(check.seen, true);
    assert.equal(
      pqRootSeenInExplorerLogs({
        accountAddress: ACCOUNT,
        root: ROOT_A,
        logs: [{ topics: [PQ_ROTATED_TOPIC, accountTopic, oldTopic, newTopic] }],
      }),
      true
    );
  });

  it('treats a real No logs found explorer reply as not seen', async () => {
    setPqHistoryRpcLookup(async () => {
      throw new Error('eth_getLogs range too large');
    });
    setExplorerFetch(async () => ({
      status: '0',
      message: 'No logs found',
      result: [],
    }));
    const check = await pqRootSeenOnChain(ACCOUNT, 19480, ROOT_A);
    assert.equal(check.ok, true);
    assert.equal(check.seen, false);
    assert.deepEqual(explorerRows({ status: '0', message: 'No logs found', result: [] }), []);
  });

  it('does not reuse an unmarked replaced batch after explorer history shows it', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const batch1 = generatePQKeyBatch(ACCOUNT, 1, 19480);
    markBatchPrepared(ACCOUNT, 1, 19480);
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 2,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const batch2 = generatePQKeyBatch(ACCOUNT, 2, 19480);
    markBatchPrepared(ACCOUNT, 2, 19480);
    markBatchInstalled(ACCOUNT, 2, 19480);

    const accountTopic = `0x${ACCOUNT.slice(2).toLowerCase().padStart(64, '0')}`;
    setPqHistoryRpcLookup(async () => {
      throw new Error('eth_getLogs range too large');
    });
    setExplorerFetch(async (url) => {
      if (String(url).includes(PQ_REGISTERED_TOPIC)) {
        return {
          status: '1',
          message: 'OK',
          result: [
            {
              topics: [PQ_REGISTERED_TOPIC, accountTopic, batch1.merkleRoot],
            },
          ],
        };
      }
      return {
        status: '1',
        message: 'OK',
        result: [
          {
            topics: [PQ_ROTATED_TOPIC, accountTopic, batch1.merkleRoot, batch2.merkleRoot],
          },
        ],
      };
    });

    const next = await prepareNextPqBatch({
      accountAddress: ACCOUNT,
      ownerAddress: ACCOUNT,
      chainId: 19480,
      installedRoot: batch2.merkleRoot,
    });
    assert.equal(next.reused, false);
    assert.equal(next.batchNumber, 3);
    assert.notEqual(next.merkleRoot.toLowerCase(), batch1.merkleRoot.toLowerCase());
    assert.equal(readBatchMeta(ACCOUNT, 1, 19480).installed, true);
  });

  it('treats a 1000-row explorer page as incomplete', async () => {
    const rows = Array.from({ length: 1000 }, () => ({ topics: [PQ_REGISTERED_TOPIC] }));
    setPqHistoryRpcLookup(async () => {
      throw new Error('eth_getLogs range too large');
    });
    setExplorerFetch(async () => ({
      status: '1',
      message: 'OK',
      result: rows,
    }));
    const check = await pqRootSeenOnChain(ACCOUNT, 19480, ROOT_A);
    assert.equal(check.ok, false);
    assert.equal(check.seen, false);
  });

  it('encrypts address book and custom tokens into the backup and merges on restore without leaking to other accounts', async () => {
    const OTHER_ACCOUNT = '0x9999999999999999999999999999999999999999';
    addContact({ name: 'Alice', address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, ACCOUNT);
    addCustomToken(
      19480,
      {
        address: '0x3333333333333333333333333333333333333333',
        symbol: 'USDC',
        decimals: 6,
      },
      ACCOUNT
    );
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    let doc = buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 });
    assert.equal(doc.addressBook.length, 1);
    assert.ok(doc.customTokens['19480']);
    doc = await sealBackupWalletExtras(doc, PASS);
    assert.ok(doc.walletExtrasEnc);
    assert.equal(doc.addressBook, undefined);
    assert.equal(doc.customTokens, undefined);

    lockWotsSession();
    const empty = new MemoryStorage();
    setSeedStorage(empty);
    setSpentLeafStorage(empty);
    const extras = new MemoryStorage();
    setAddressBookStorage(extras);
    setTokenStorage(extras);
    addContact({ name: 'Local', address: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }, ACCOUNT);

    const result = await restoreWotsBackup({
      raw: JSON.stringify(doc),
      passphrase: PASS,
      accountAddress: ACCOUNT,
      chainId: 19480,
    });
    assert.equal(result.contactsAdded, 1);
    assert.equal(result.tokensAdded, 1);
    assert.equal(findContactByAddress('0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', ACCOUNT).name, 'Alice');
    assert.equal(findContactByAddress('0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', ACCOUNT).name, 'Local');
    assert.equal(isCustomTokenTracked(19480, '0x3333333333333333333333333333333333333333', ACCOUNT), true);

    // Other smart account must NOT see Account A's contacts or custom tokens.
    assert.equal(findContactByAddress('0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', OTHER_ACCOUNT), null);
    assert.equal(isCustomTokenTracked(19480, '0x3333333333333333333333333333333333333333', OTHER_ACCOUNT), false);
  });

  it('restores older backups that omit address book and token fields', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    const doc = buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 });
    delete doc.addressBook;
    delete doc.customTokens;
    delete doc.walletExtrasEnc;
    lockWotsSession();
    const empty = new MemoryStorage();
    setSeedStorage(empty);
    setSpentLeafStorage(empty);
    setAddressBookStorage(new MemoryStorage());
    setTokenStorage(new MemoryStorage());
    const result = await restoreWotsBackup({
      raw: JSON.stringify(doc),
      passphrase: PASS,
      accountAddress: ACCOUNT,
      chainId: 19480,
    });
    assert.equal(result.batches, 1);
    assert.equal(result.contactsAdded, 0);
    assert.equal(result.tokensAdded, 0);
  });

  it('sanitizes and caps passphraseHint (trims, strips control chars, max 120 chars)', () => {
    assert.equal(sanitizePassphraseHint(null), '');
    assert.equal(sanitizePassphraseHint('  first\tpet\nname\u0000\u0007  '), 'first pet name');
    const long = `a${'b'.repeat(200)}`;
    assert.equal(sanitizePassphraseHint(long).length, MAX_PASSPHRASE_HINT_LENGTH);
    assert.equal(peekBackupPassphraseHint('{not-json'), '');
    assert.equal(peekBackupPassphraseHint(JSON.stringify({ passphraseHint: '  oak\nstreet ' })), 'oak street');
    assert.equal(peekBackupPassphraseHint(JSON.stringify({ type: BACKUP_TYPE })), '');
  });

  it('persists passphraseHint in local vault and backup round-trip, staying backwards compatible when absent', async () => {
    await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      passphraseHint: '  childhood\tstreet\u0001  ',
      iterations: ITER,
    });
    assert.equal(readVaultPassphraseHint({ candidateIds: [ACCOUNT], chainId: 19480 }), 'childhood street');
    assert.equal(getSessionPassphraseHint(), 'childhood street');

    const doc = buildWotsBackup({ account: ACCOUNT, candidateIds: [ACCOUNT], chainId: 19480 });
    assert.equal(doc.passphraseHint, 'childhood street');
    assert.equal(peekBackupPassphraseHint(JSON.stringify(doc)), 'childhood street');

    // Restore into fresh browser storage preserves hint.
    lockWotsSession();
    const other = new MemoryStorage();
    setSeedStorage(other);
    setSpentLeafStorage(other);
    const res = await restoreWotsBackup({
      raw: JSON.stringify(doc),
      passphrase: PASS,
      accountAddress: ACCOUNT,
      chainId: 19480,
    });
    assert.equal(res.passphraseHint, 'childhood street');
    assert.equal(readVaultPassphraseHint({ candidateIds: [ACCOUNT], chainId: 19480 }), 'childhood street');
    assert.equal(getSessionPassphraseHint(), 'childhood street');

    // Backwards compatibility: older backup without passphraseHint restores cleanly.
    const legacyDoc = { ...doc };
    delete legacyDoc.passphraseHint;
    legacyDoc.batches = legacyDoc.batches.map((b) => {
      const enc = { ...b.enc };
      delete enc.passphraseHint;
      return { ...b, enc };
    });
    lockWotsSession();
    const olderStore = new MemoryStorage();
    setSeedStorage(olderStore);
    setSpentLeafStorage(olderStore);
    const legacyRes = await restoreWotsBackup({
      raw: JSON.stringify(legacyDoc),
      passphrase: PASS,
      accountAddress: ACCOUNT,
      chainId: 19480,
    });
    assert.equal(legacyRes.batches, 1);
    assert.equal(legacyRes.passphraseHint, '');
    assert.equal(readVaultPassphraseHint({ candidateIds: [ACCOUNT], chainId: 19480 }), '');
  });

  it('changeWotsPassphrase re-encrypts all seeds atomically, preserves spent leaves, updates hint, and rejects wrong current passphrase', async () => {
    const seed1 = await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 1,
      chainId: 19480,
      passphrase: PASS,
      passphraseHint: 'old clue',
      iterations: ITER,
    });
    const seed2 = await createRandomEncryptedSeed({
      accountAddress: ACCOUNT,
      batchNumber: 2,
      chainId: 19480,
      passphrase: PASS,
      iterations: ITER,
    });
    markLeafSpent({
      chainId: 19480,
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 4,
      userOpHash: `0x${'44'.repeat(32)}`,
      signature: '0xsig-4',
      batchNumber: 1,
    });

    const newPass = 'even-stronger-passphrase-2026';
    const blob1Before = readEncryptedBlob(ACCOUNT, 1, 19480);

    // Wrong current passphrase fails without mutating storage or hint.
    await assert.rejects(
      () =>
        changeWotsPassphrase({
          candidateIds: [ACCOUNT],
          chainId: 19480,
          currentPassphrase: 'wrong-current-password',
          newPassphrase: newPass,
          passphraseHint: 'new clue',
          iterations: ITER,
        }),
      (err) => err.code === 'WRONG_PASSPHRASE'
    );
    assert.deepEqual(readEncryptedBlob(ACCOUNT, 1, 19480), blob1Before);
    assert.equal(readVaultPassphraseHint({ candidateIds: [ACCOUNT], chainId: 19480 }), 'old clue');

    // Valid passphrase change re-encrypts both batches and updates hint.
    const changed = await changeWotsPassphrase({
      candidateIds: [ACCOUNT],
      chainId: 19480,
      currentPassphrase: PASS,
      newPassphrase: newPass,
      passphraseHint: '  new\nclue  ',
      iterations: ITER,
    });
    assert.equal(changed.reencrypted, 2);
    assert.equal(changed.passphraseHint, 'new clue');
    assert.equal(readVaultPassphraseHint({ candidateIds: [ACCOUNT], chainId: 19480 }), 'new clue');

    // Spent-leaf record is untouched.
    const spent = readSpentMap(19480, ACCOUNT, VALIDATOR, 1);
    assert.equal(spent['4'].userOpHash, `0x${'44'.repeat(32)}`);
    assert.equal(spent['4'].signature, '0xsig-4');

    // Old passphrase no longer unlocks; new passphrase decrypts exact original seeds.
    lockWotsSession();
    await assert.rejects(
      () => unlockWotsSession({ passphrase: PASS, candidateIds: [ACCOUNT], chainId: 19480 }),
      (err) => err.code === 'WRONG_PASSPHRASE'
    );
    const unlocked = await unlockWotsSession({ passphrase: newPass, candidateIds: [ACCOUNT], chainId: 19480 });
    assert.equal(unlocked.unlocked, 2);
    assert.equal(unlocked.passphraseHint, 'new clue');
    assert.equal(getSessionSeed(ACCOUNT, 1, 19480).toLowerCase(), seed1.toLowerCase());
    assert.equal(getSessionSeed(ACCOUNT, 2, 19480).toLowerCase(), seed2.toLowerCase());
  });
});


describe('vault-specific saved-backup acknowledgement',()=>{
 let previous;
 beforeEach(()=>{previous=globalThis.localStorage;globalThis.localStorage=new MemoryStorage();setSeedStorage(globalThis.localStorage);lockWotsSession();});
 afterEach(()=>{lockWotsSession();if(previous===undefined)delete globalThis.localStorage;else globalThis.localStorage=previous;});
 it('survives locking the same vault and expires when its encrypted keys change',async()=>{
  await createRandomEncryptedSeed({accountAddress:ACCOUNT,chainId:19480,batchNumber:1,passphrase:PASS,iterations:ITER});
  assert.equal(hasBackupConfirmed(ACCOUNT,19480),false);
  markBackupConfirmed(ACCOUNT,19480);lockWotsSession();
  assert.equal(hasBackupConfirmed(ACCOUNT,19480),true);
  assert.equal(hasBackupConfirmed(ACCOUNT,1),false);
  assert.equal(hasBackupConfirmed(VALIDATOR,19480),false);
  await createRandomEncryptedSeed({accountAddress:ACCOUNT,chainId:19480,batchNumber:2,passphrase:PASS,iterations:ITER});
  assert.equal(hasBackupConfirmed(ACCOUNT,19480),false);
 });
 it('requires a new acknowledgement for a replaced vault at the same address',async()=>{
  await createRandomEncryptedSeed({accountAddress:ACCOUNT,chainId:19480,batchNumber:1,passphrase:PASS,iterations:ITER});
  markBackupConfirmed(ACCOUNT,19480);
  const old=readEncryptedBlob(ACCOUNT,1,19480);
  const replacement=await encryptSeedHex(randomSeedHex(),PASS,{iterations:ITER});writeEncryptedBlob(ACCOUNT,1,19480,replacement);
  assert.notDeepEqual(old,replacement);assert.equal(hasBackupConfirmed(ACCOUNT,19480),false);
 });
});
