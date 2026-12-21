import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { preflightAccountDeployment } from './accountDeployment.js';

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

  it('rejects zero and invalid estimates without simulating', async () => {
    for (const estimate of [0n, -1n, undefined, 2_200_000]) {
      await assert.rejects(preflightAccountDeployment({
        estimateContractGas: async () => estimate,
        simulateContract: async () => assert.fail('Invalid estimate must stop'),
      }, request), /Could not estimate/);
    }
  });
});
