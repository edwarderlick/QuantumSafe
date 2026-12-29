import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  preflightAccountDeployment,
  pendingCreateStorageKey,
  readPendingCreate,
  writePendingCreate,
  clearPendingCreate,
  shouldClearFailedPendingCreate,
} from './accountDeployment.js';

describe('account creation gas preflight', () => {
  const request = { account: 'owner', address: 'factory', functionName: 'createAccount', args: ['validator', 'init', 0n] };

  it('supports a v2 deployment above the old two-million cap and simulates the submitted limit', async () => {
    let simulated;
    const gas = await preflightAccountDeployment({
      estimateContractGas: async (args) => { assert.deepEqual(args, request); return 2_187_462n; },
      simulateContract: async (args) => { simulated = args; },
    }, request);
    assert.ok(gas > 2_187_462n);
    assert.equal(gas, 2_734_328n);
    assert.deepEqual(simulated, { ...request, gas });
  });

  it('also estimates smaller accounts without a fixed v2 gas requirement', async () => {
    const gas = await preflightAccountDeployment({
      estimateContractGas: async () => 1_000_000n,
      simulateContract: async ({ gas }) => assert.equal(gas, 1_250_000n),
    }, request);
    assert.equal(gas, 1_250_000n);
  });

  it('stops when RPC estimation or simulation fails instead of returning a hardcoded limit', async () => {
    let simulated = false;
    await assert.rejects(preflightAccountDeployment({
      estimateContractGas: async () => { throw new Error('RPC unavailable'); },
      simulateContract: async () => { simulated = true; },
    }, request), /RPC unavailable/);
    assert.equal(simulated, false);
    await assert.rejects(preflightAccountDeployment({
      estimateContractGas: async () => 2_200_000n,
      simulateContract: async () => { throw new Error('Deployment reverted'); },
    }, request), /Deployment reverted/);
  });

  it('persists a submitted create so a reload can wait instead of sending again', () => {
    const mem = new Map();
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
    const owner = '0x1111111111111111111111111111111111111111';
    assert.equal(readPendingCreate(owner, 19480, storage), null);
    writePendingCreate(owner, 19480, { hash: '0x' + 'ab'.repeat(32), accountAddress: '0x2222222222222222222222222222222222222222', salt: 0n }, storage);
    const pending = readPendingCreate(owner, 19480, storage);
    assert.equal(pending.hash, '0x' + 'ab'.repeat(32));
    assert.equal(pendingCreateStorageKey(19480, owner).includes('19480'), true);
    clearPendingCreate(owner, 19480, storage);
    assert.equal(readPendingCreate(owner, 19480, storage), null);
  });

  it('clears a saved create only after an on-chain failure', () => {
    assert.equal(shouldClearFailedPendingCreate({ message: 'Factory createAccount reverted on QMS Testnet. No state changed. Tx: 0xab' }), true);
    assert.equal(shouldClearFailedPendingCreate({ receipt: { status: 'reverted' }, message: 'execution reverted' }), true);
    assert.equal(shouldClearFailedPendingCreate({ message: 'createAccount mined but no bytecode at 0x22' }), true);
    assert.equal(shouldClearFailedPendingCreate({ name: 'WaitForTransactionReceiptTimeoutError', message: 'Timed out while waiting for transaction with hash 0xab' }), false);
    assert.equal(shouldClearFailedPendingCreate({ message: 'The transaction is still pending.' }), false);
    assert.equal(shouldClearFailedPendingCreate({ message: 'RPC failed to fetch' }), false);
  });

  it('rejects zero and invalid estimates without simulating', async () => {
    for (const estimate of [0n, -1n, undefined, 2_200_000]) {
      await assert.rejects(preflightAccountDeployment({
        estimateContractGas: async () => estimate,
        simulateContract: async () => assert.fail('Invalid estimate must stop'),
      }, request), /Could not estimate/);
    }
  });
});
