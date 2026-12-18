import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import { randomSeedHex } from './seedVault.js';
import {
  lockWotsSession,
  setSessionSeed,
} from './seedSession.js';
import {
  setSeedStorage,
  writeBatchMeta,
  readBatchMeta,
} from './seedStore.js';
import {
  buildBatchFromSeed,
  cachedTreeMatchesSeed,
  findWotsBatchForRoot,
  generatePQKeyBatch,
  getStoredBatch,
  signWotsUserOp,
} from './wots.js';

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
}

const ACCOUNT = '0x1111111111111111111111111111111111111111';
const CHAIN = 19480;
const HASH = `0x${'ab'.repeat(32)}`;

describe('Winternitz OTS stored batch vs seed', () => {
  beforeEach(() => {
    setSeedStorage(new MemoryStorage());
    lockWotsSession();
  });

  it('rebuilds Merkle proofs when cached otsRoots belong to a different seed', () => {
    const seedA = randomSeedHex();
    setSessionSeed(ACCOUNT, 1, CHAIN, seedA);
    const honest = generatePQKeyBatch(ACCOUNT, 1, CHAIN);
    const seedB = randomSeedHex();
    const treeB = buildBatchFromSeed(seedB, ACCOUNT, 1);
    writeBatchMeta(ACCOUNT, 1, CHAIN, {
      accountAddress: ACCOUNT,
      batchNumber: 1,
      merkleRoot: honest.merkleRoot,
      otsRoots: treeB.otsRoots,
      l1: treeB.l1,
      l2: treeB.l2,
      l3: treeB.l3,
    });
    assert.equal(cachedTreeMatchesSeed(readBatchMeta(ACCOUNT, 1, CHAIN), seedA), false);
    const loaded = getStoredBatch(ACCOUNT, 1, CHAIN);
    assert.equal(loaded.merkleRoot.toLowerCase(), honest.merkleRoot.toLowerCase());
    assert.equal(loaded.otsRoots[0].toLowerCase(), honest.otsRoots[0].toLowerCase());
    const sig = signWotsUserOp(ACCOUNT, 1, 0, HASH, CHAIN);
    assert.equal((sig.length - 2) / 2, 2304);
  });

  it('does not match on-chain using a cached merkleRoot when the unlocked seed is different', () => {
    const seedA = randomSeedHex();
    setSessionSeed(ACCOUNT, 1, CHAIN, seedA);
    const treeA = generatePQKeyBatch(ACCOUNT, 1, CHAIN);
    const seedB = randomSeedHex();
    setSessionSeed(ACCOUNT, 1, CHAIN, seedB);
    const found = findWotsBatchForRoot(treeA.merkleRoot, [ACCOUNT], undefined, CHAIN);
    assert.equal(found, null);
  });

  it('still finds a batch from cached merkleRoot when the vault is locked', () => {
    const seedA = randomSeedHex();
    setSessionSeed(ACCOUNT, 1, CHAIN, seedA);
    const treeA = generatePQKeyBatch(ACCOUNT, 1, CHAIN);
    lockWotsSession();
    const found = findWotsBatchForRoot(treeA.merkleRoot, [ACCOUNT], undefined, CHAIN);
    assert.ok(found);
    assert.equal(found.merkleRoot.toLowerCase(), treeA.merkleRoot.toLowerCase());
  });
});
