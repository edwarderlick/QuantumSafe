import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { comparePqState } from './pqState.js';

const ROOT_A = `0x${'aa'.repeat(32)}`;
const ROOT_B = `0x${'bb'.repeat(32)}`;

function pq({ used = 3, epoch = 1, root = ROOT_A } = {}) {
  return {
    mode: 'pq',
    merkleRoot: root,
    epoch,
    usedLeaves: used,
    remainingLeaves: 16 - used,
  };
}

function local({ spent = 3, root = ROOT_A, batch = 1, extra = {} } = {}) {
  return {
    batchNumber: batch,
    merkleRoot: root,
    spentCount: spent,
    remaining: 16 - spent,
    ledgerDamaged: false,
    spentLedgerMissing: false,
    backupConfirmed: true,
    seedFound: true,
    ...extra,
  };
}

describe('on-chain vs local PQ state', () => {
  it('reports in-sync when root, epoch, and spent count match', () => {
    const result = comparePqState({ onChain: pq(), local: local() });
    assert.equal(result.status, 'in-sync');
    assert.equal(result.code, 'in-sync');
    assert.equal(result.tone, 'green');
    assert.equal(result.epoch, 1);
    assert.equal(result.localSpent, 3);
    assert.equal(result.onChainUsed, 3);
  });

  it('reports root-mismatch when local Merkle root differs from on-chain', () => {
    const result = comparePqState({
      onChain: pq({ root: ROOT_A }),
      local: local({ root: ROOT_B }),
    });
    assert.equal(result.status, 'mismatch');
    assert.equal(result.code, 'root-mismatch');
    assert.equal(result.tone, 'red');
    assert.equal(result.action, 'restore');
  });

  it('reports leaf-count-mismatch when local spent leaves differ from on-chain used leaves', () => {
    const extra = comparePqState({ onChain: pq({ used: 2 }), local: local({ spent: 4 }) });
    assert.equal(extra.status, 'mismatch');
    assert.equal(extra.code, 'leaf-count-mismatch');
    assert.match(extra.message, /pending/i);

    const missing = comparePqState({ onChain: pq({ used: 5 }), local: local({ spent: 1 }) });
    assert.equal(missing.code, 'leaf-count-mismatch');
    assert.equal(missing.action, 'restore');
  });

  it('reports incomplete-ledger for a damaged or missing used-key log', () => {
    const damaged = comparePqState({
      onChain: pq(),
      local: local({ extra: { ledgerDamaged: true } }),
    });
    assert.equal(damaged.status, 'mismatch');
    assert.equal(damaged.code, 'incomplete-ledger');

    const incomplete = comparePqState({
      onChain: pq(),
      local: local({ extra: { spentLedgerMissing: true } }),
    });
    assert.equal(incomplete.status, 'attention');
    assert.equal(incomplete.code, 'incomplete-ledger');
    assert.equal(incomplete.tone, 'amber');
  });

  it('treats ECDSA as in-sync with an ecdsa code', () => {
    const result = comparePqState({
      onChain: { mode: 'ecdsa', merkleRoot: '', epoch: 0, usedLeaves: 0, remainingLeaves: 16 },
      local: local({ spent: 0, root: '', extra: { seedFound: false } }),
    });
    assert.equal(result.status, 'in-sync');
    assert.equal(result.code, 'ecdsa');
  });
});
