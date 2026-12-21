import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import {
  MAX_WOTS_LEAVES,
  applySpentLeavesRecords,
  clearIncompleteAfterNewBatchLanded,
  collectSpentLeaves,
  isIncompleteSpentLedger,
  markLeafSpent,
  mergeSpentMaps,
  readSpentMap,
  selectLeafIndex,
  setBeforeSpentWrite,
  setIncompleteSpentLedger,
  setSpentLeafStorage,
  spentLeavesKey,
  summarizeSpentLeaves,
} from './spentLeaves.js';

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
const HASH_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const HASH_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const SIG_A = '0xsigA';

function unusedChain() {
  return Array(MAX_WOTS_LEAVES).fill(false);
}

describe('Winternitz OTS local spent leaves', () => {
  beforeEach(() => {
    setSpentLeafStorage(new MemoryStorage());
    setBeforeSpentWrite(null);
  });

  it('picks leaf 0 when nothing is spent', () => {
    const pick = selectLeafIndex({
      onChainUsed: unusedChain(),
      spentByIndex: {},
      userOpHash: HASH_A,
    });
    assert.equal(pick.leafIndex, 0);
    assert.equal(pick.reused, false);
  });

  it('after a sign that is rejected, a different UserOp uses a new leaf', () => {
    markLeafSpent({
      chainId: 19480,
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
      signature: SIG_A,
    });
    const spent = readSpentMap(19480, ACCOUNT, VALIDATOR, 1);
    const pick = selectLeafIndex({
      onChainUsed: unusedChain(),
      spentByIndex: spent,
      userOpHash: HASH_B,
    });
    assert.equal(pick.leafIndex, 1);
    assert.equal(pick.reused, false);
  });

  it('retrying the same UserOp hash reuses the same leaf and signature', () => {
    markLeafSpent({
      chainId: 19480,
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
      signature: SIG_A,
    });
    const spent = readSpentMap(19480, ACCOUNT, VALIDATOR, 1);
    const pick = selectLeafIndex({
      onChainUsed: unusedChain(),
      spentByIndex: spent,
      userOpHash: HASH_A,
    });
    assert.equal(pick.leafIndex, 0);
    assert.equal(pick.reused, true);
    assert.equal(pick.signature, SIG_A);
  });

  it('never signs a different hash with a spent leaf even if on-chain still shows unused', () => {
    const spentByIndex = {
      0: { userOpHash: HASH_A, signature: SIG_A },
      2: { userOpHash: '0xcccc', signature: '0xsigC' },
    };
    const onChainUsed = unusedChain();
    const pick = selectLeafIndex({ onChainUsed, spentByIndex, userOpHash: HASH_B });
    assert.equal(pick.leafIndex, 1);
  });

  it('refuses to overwrite a spent leaf with a different hash', () => {
    markLeafSpent({
      chainId: 19480,
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
      signature: SIG_A,
    });
    assert.throws(
      () =>
        markLeafSpent({
          chainId: 19480,
          account: ACCOUNT,
          validator: VALIDATOR,
          epoch: 1,
          leafIndex: 0,
          userOpHash: HASH_B,
          signature: '0xother',
        }),
      (err) => err.code === 'LEAF_REUSE_BLOCKED'
    );
  });

  it('tells the user to reseed when all 16 leaves are spent locally and some are unused on-chain', () => {
    const spentByIndex = {};
    for (let i = 0; i < MAX_WOTS_LEAVES; i++) {
      spentByIndex[i] = { userOpHash: `0x${i.toString(16).padStart(64, 'a')}` };
    }
    try {
      selectLeafIndex({
        onChainUsed: unusedChain(),
        spentByIndex,
        userOpHash: HASH_B,
      });
      assert.fail('expected exhaustion');
    } catch (err) {
      assert.equal(err.code, 'BATCH_LOCALLY_EXHAUSTED');
      assert.equal(err.onChainUnused, 16);
      assert.match(err.message, /Reseed a new key batch/i);
    }
  });

  it('counts locally burned leaves so the UI remaining matches', () => {
    const onChainUsed = unusedChain();
    onChainUsed[3] = true;
    const spentByIndex = {
      0: { userOpHash: HASH_A },
      3: { userOpHash: HASH_B },
    };
    const summary = summarizeSpentLeaves(onChainUsed, spentByIndex);
    assert.equal(summary.onChainUsed, 1);
    assert.equal(summary.locallyBurned, 1);
    assert.equal(summary.remaining, 14);
  });

  it('counts message-only leaves separately without making them reusable', () => {
    const spent = { 0: { userOpHash: HASH_A, purpose: 'eip1271' } };
    const summary = summarizeSpentLeaves(unusedChain(), spent);
    assert.equal(summary.locallyBurned, 1);
    assert.equal(summary.messageLeaves, 1);
    assert.equal(summary.userOpLeaves, 0);
    assert.equal(summary.remaining, 15);
    assert.equal(selectLeafIndex({ onChainUsed: unusedChain(), spentByIndex: spent, userOpHash: HASH_A }).leafIndex, 1);
  });

  it('separates mixed message and legacy failed-send records', () => {
    const used = unusedChain(); used[4] = true;
    const summary = summarizeSpentLeaves(used, {
      0: { purpose: 'eip1271' }, 2: { userOpHash: HASH_A }, 4: { userOpHash: HASH_B },
    });
    assert.equal(summary.messageLeaves, 1);
    assert.equal(summary.userOpLeaves, 1);
    assert.equal(summary.locallyBurned, 2);
    assert.equal(summary.onChainUsed, 1);
    assert.equal(summary.remaining, 13);
  });

  it('does not double-count a message leaf already consumed on-chain', () => {
    const used = unusedChain(); used[0] = true;
    const summary = summarizeSpentLeaves(used, { 0: { purpose: 'eip1271' } });
    assert.equal(summary.messageLeaves, 0);
    assert.equal(summary.locallyBurned, 0);
    assert.equal(summary.remaining, 15);
  });

  it('keeps conflicting message records in the warning count', () => {
    const summary = summarizeSpentLeaves(unusedChain(), { 0: { purpose: 'eip1271', blocked: true } });
    assert.equal(summary.messageLeaves, 0);
    assert.equal(summary.userOpLeaves, 1);
  });

  it('namespaces spent records by chain, account, validator, and epoch', () => {
    const a = spentLeavesKey(19480, ACCOUNT, VALIDATOR, 1);
    const b = spentLeavesKey(84532, ACCOUNT, VALIDATOR, 1);
    const c = spentLeavesKey(19480, ACCOUNT, VALIDATOR, 2);
    assert.notEqual(a, b);
    assert.notEqual(a, c);
  });

  it('simulates: sign, wallet reject, then a different transfer uses a new leaf', () => {
    const onChainUsed = unusedChain();
    const chainId = 84532;
    const epoch = 1;

    const first = selectLeafIndex({ onChainUsed, spentByIndex: {}, userOpHash: HASH_A });
    assert.equal(first.leafIndex, 0);
    markLeafSpent({
      chainId,
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch,
      leafIndex: first.leafIndex,
      userOpHash: HASH_A,
      signature: SIG_A,
    });
    // Wallet rejects: on-chain still unused.

    const spent = readSpentMap(chainId, ACCOUNT, VALIDATOR, epoch);
    const retrySame = selectLeafIndex({ onChainUsed, spentByIndex: spent, userOpHash: HASH_A });
    assert.equal(retrySame.leafIndex, 0);
    assert.equal(retrySame.reused, true);

    const other = selectLeafIndex({ onChainUsed, spentByIndex: spent, userOpHash: HASH_B });
    assert.equal(other.leafIndex, 1);
    assert.equal(other.reused, false);
  });

  it('throws LEAF_SPEND_RECORD_FAILED when stored JSON is corrupt', () => {
    const storage = new MemoryStorage();
    setSpentLeafStorage(storage);
    storage.setItem(spentLeavesKey(19480, ACCOUNT, VALIDATOR, 1), '{not-json');
    assert.throws(
      () => readSpentMap(19480, ACCOUNT, VALIDATOR, 1),
      (err) => err.code === 'LEAF_SPEND_RECORD_FAILED'
    );
  });

  it('throws LEAF_SPEND_RECORD_FAILED when a leaf entry is not an object', () => {
    const storage = new MemoryStorage();
    setSpentLeafStorage(storage);
    storage.setItem(
      spentLeavesKey(19480, ACCOUNT, VALIDATOR, 1),
      JSON.stringify({ leaves: { 0: 'used' } })
    );
    assert.throws(
      () => readSpentMap(19480, ACCOUNT, VALIDATOR, 1),
      (err) => err.code === 'LEAF_SPEND_RECORD_FAILED'
    );
  });

  it('keeps both records when two read-modify-write cycles interleave', () => {
    const args = {
      chainId: 19480,
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
    };
    let nested = false;
    setBeforeSpentWrite(() => {
      if (nested) return;
      nested = true;
      setBeforeSpentWrite(null);
      markLeafSpent({
        ...args,
        leafIndex: 1,
        userOpHash: HASH_B,
        signature: '0xsigB',
      });
    });
    markLeafSpent({
      ...args,
      leafIndex: 0,
      userOpHash: HASH_A,
      signature: SIG_A,
    });
    const map = readSpentMap(19480, ACCOUNT, VALIDATOR, 1);
    assert.equal(map['0']?.userOpHash, HASH_A);
    assert.equal(map['1']?.userOpHash, HASH_B);
  });

  it('refuses the last unused leaf when reserveLast is set', () => {
    const onChainUsed = unusedChain();
    for (let i = 0; i < 15; i++) onChainUsed[i] = true;
    assert.throws(
      () =>
        selectLeafIndex({
          onChainUsed,
          spentByIndex: {},
          userOpHash: HASH_A,
          reserveLast: true,
        }),
      (err) => err.code === 'LAST_LEAF_RESERVED'
    );
    const pick = selectLeafIndex({
      onChainUsed,
      spentByIndex: {},
      userOpHash: HASH_A,
      reserveLast: false,
    });
    assert.equal(pick.leafIndex, 15);
  });

  it('counts locally burned leaves toward the last-key reserve', () => {
    const onChainUsed = unusedChain();
    for (let i = 0; i < 14; i++) onChainUsed[i] = true;
    const spentByIndex = { 14: { userOpHash: HASH_B, signature: '0x' } };
    assert.throws(
      () =>
        selectLeafIndex({
          onChainUsed,
          spentByIndex,
          userOpHash: HASH_A,
          reserveLast: true,
        }),
      (err) => err.code === 'LAST_LEAF_RESERVED'
    );
    const twoLeft = selectLeafIndex({
      onChainUsed,
      spentByIndex: {},
      userOpHash: HASH_A,
      reserveLast: true,
    });
    assert.equal(twoLeft.leafIndex, 14);
  });

  it('collects spent-leaf records for backup and merge-blocks a leaf that signed two hashes', () => {
    markLeafSpent({
      chainId: 19480,
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
      signature: SIG_A,
    });
    const collected = collectSpentLeaves({ chainId: 19480, ids: [ACCOUNT] });
    assert.equal(collected.length, 1);
    assert.equal(collected[0].leaves['0'].userOpHash, HASH_A);

    const local = {
      0: { userOpHash: HASH_B, signature: '0xsigB', at: 1, batchNumber: 1 },
    };
    const { map, blocked } = mergeSpentMaps(local, collected[0].leaves);
    assert.equal(map['0'].blocked, true);
    assert.equal(blocked, 1);
    assert.ok(map['0'].conflictHashes.includes(HASH_A));
    assert.ok(map['0'].conflictHashes.includes(HASH_B));

    applySpentLeavesRecords(
      [
        {
          chainId: 19480,
          account: ACCOUNT,
          validator: VALIDATOR,
          epoch: 1,
          leaves: { 0: { userOpHash: HASH_B, signature: '0xsigB', at: 2, batchNumber: 1 } },
        },
      ],
      { alsoAccount: ACCOUNT }
    );
    const after = readSpentMap(19480, ACCOUNT, VALIDATOR, 1);
    assert.equal(after['0'].blocked, true);
  });

  it('blocks new sends after an incomplete restore and still allows rotation', () => {
    setIncompleteSpentLedger(19480, ACCOUNT, true);
    assert.equal(isIncompleteSpentLedger(19480, ACCOUNT), true);
    assert.throws(
      () =>
        selectLeafIndex({
          onChainUsed: unusedChain(),
          spentByIndex: {},
          userOpHash: HASH_A,
          reserveLast: true,
          incompleteLedger: true,
        }),
      (err) => err.code === 'BACKUP_LEDGER_INCOMPLETE'
    );
    const rotate = selectLeafIndex({
      onChainUsed: unusedChain(),
      spentByIndex: {},
      userOpHash: HASH_A,
      reserveLast: false,
      incompleteLedger: true,
    });
    assert.equal(rotate.leafIndex, 0);
    const lastOnly = unusedChain();
    for (let i = 0; i < 15; i++) lastOnly[i] = true;
    const last = selectLeafIndex({
      onChainUsed: lastOnly,
      spentByIndex: {},
      userOpHash: HASH_A,
      reserveLast: false,
      incompleteLedger: true,
    });
    assert.equal(last.leafIndex, 15);
  });

  it('allows send and ECDSA switch after a landed rotation clears the incomplete flag', () => {
    setIncompleteSpentLedger(19480, ACCOUNT, true);
    assert.throws(
      () =>
        selectLeafIndex({
          onChainUsed: unusedChain(),
          spentByIndex: {},
          userOpHash: HASH_A,
          reserveLast: true,
          incompleteLedger: true,
        }),
      (err) => err.code === 'BACKUP_LEDGER_INCOMPLETE'
    );
    clearIncompleteAfterNewBatchLanded(19480, ACCOUNT);
    assert.equal(isIncompleteSpentLedger(19480, ACCOUNT), false);
    const send = selectLeafIndex({
      onChainUsed: unusedChain(),
      spentByIndex: {},
      userOpHash: HASH_A,
      reserveLast: true,
      incompleteLedger: isIncompleteSpentLedger(19480, ACCOUNT),
    });
    assert.equal(send.leafIndex, 0);
    const spentAfterSend = {
      0: { userOpHash: HASH_A, signature: SIG_A },
    };
    const toEcdsa = selectLeafIndex({
      onChainUsed: unusedChain(),
      spentByIndex: spentAfterSend,
      userOpHash: HASH_B,
      reserveLast: true,
      incompleteLedger: isIncompleteSpentLedger(19480, ACCOUNT),
    });
    assert.equal(toEcdsa.leafIndex, 1);
  });

  it('does not clear the incomplete flag while a rotation is still pending', () => {
    setIncompleteSpentLedger(19480, ACCOUNT, true);
    assert.equal(isIncompleteSpentLedger(19480, ACCOUNT), true);
    assert.throws(
      () =>
        selectLeafIndex({
          onChainUsed: unusedChain(),
          spentByIndex: {},
          userOpHash: HASH_A,
          reserveLast: true,
          incompleteLedger: isIncompleteSpentLedger(19480, ACCOUNT),
        }),
      (err) => err.code === 'BACKUP_LEDGER_INCOMPLETE'
    );
    assert.equal(isIncompleteSpentLedger(19480, ACCOUNT), true);
  });

  it('skips a blocked leaf even when the hash matches', () => {
    const spentByIndex = {
      0: { userOpHash: HASH_A, signature: SIG_A, blocked: true, conflictHashes: [HASH_A, HASH_B] },
    };
    const pick = selectLeafIndex({
      onChainUsed: unusedChain(),
      spentByIndex,
      userOpHash: HASH_A,
    });
    assert.equal(pick.leafIndex, 1);
    assert.equal(pick.reused, false);
  });
});
