import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import { markLeafSpent, readSpentMap, setSpentLeafStorage } from './spentLeaves.js';
import {
  abandonPendingUserOp,
  clearPendingUserOp,
  deserializeUserOp,
  pendingIsMoveFundsTo,
  planReseedAttempt,
  previousKeyUsedMessage,
  previousKeyUsedNote,
  moveFundsSuccessNote,
  shouldHideMigrateBanner,
  shouldResumeNextLegacySweep,
  readPendingUserOp,
  shouldPrepareAndBackupReseed,
  resolvePendingUserOp,
  setPendingUserOpStorage,
  writePendingUserOp,
  pendingTransferPreview,
} from './pendingUserOp.js';
import { encodeFunctionData, parseEther } from 'viem';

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
const VALIDATOR = '0x2222222222222222222222222222222222222222';
const HASH_A = `0x${'aa'.repeat(32)}`;
const CALL_A = '0xdeadbeef';
const CALL_B = '0xfeedface';

function sampleUserOp(overrides = {}) {
  return {
    sender: ACCOUNT,
    nonce: 3n,
    initCode: '0x',
    callData: CALL_A,
    callGasLimit: 150000n,
    verificationGasLimit: 350000n,
    preVerificationGas: 60000n,
    maxFeePerGas: 100n,
    maxPriorityFeePerGas: 1n,
    paymasterAndData: '0xpay',
    signature: '0xsigned-once',
    ...overrides,
  };
}

describe('pending signed Winternitz OTS UserOp', () => {
  beforeEach(() => {
    const storage = new MemoryStorage();
    setPendingUserOpStorage(storage);
    setSpentLeafStorage(storage);
  });

  it('reuses the saved signed op for the same nonce and callData without marking a new leaf', () => {
    markLeafSpent({
      chainId: 19480,
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
      signature: '0xsigned-once',
      batchNumber: 1,
    });
    writePendingUserOp({
      userOp: sampleUserOp(),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
    });
    const pending = readPendingUserOp(19480, ACCOUNT);
    const decision = resolvePendingUserOp({
      pending,
      chainId: 19480,
      account: ACCOUNT,
      nonce: 3n,
      callData: CALL_A,
      currentNonce: 3n,
      baseFee: 50n,
    });
    assert.equal(decision.action, 'resubmit');
    assert.equal(decision.pending.leafIndex, 0);
    assert.equal(deserializeUserOp(decision.pending.userOp).signature, '0xsigned-once');
    const spent = readSpentMap(19480, ACCOUNT, VALIDATOR, 1);
    assert.equal(Object.keys(spent).length, 1);
    assert.equal(spent['0'].signature, '0xsigned-once');
  });

  it('drops a pending op whose verification gas is below the current Winternitz OTS floor', () => {
    writePendingUserOp({
      userOp: sampleUserOp({ verificationGasLimit: 350000n }),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
    });
    const pending = readPendingUserOp(19480, ACCOUNT);
    const decision = resolvePendingUserOp({
      pending,
      chainId: 19480,
      account: ACCOUNT,
      nonce: 3n,
      callData: CALL_A,
      currentNonce: 3n,
      baseFee: 50n,
      minVerificationGasLimit: 550000n,
    });
    assert.equal(decision.action, 'clear-and-sign');
  });

  it('clears the saved op after the nonce moves', () => {
    writePendingUserOp({
      userOp: sampleUserOp(),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
    });
    const pending = readPendingUserOp(19480, ACCOUNT);
    const decision = resolvePendingUserOp({
      pending,
      chainId: 19480,
      account: ACCOUNT,
      nonce: 3n,
      callData: CALL_A,
      currentNonce: 4n,
      baseFee: 50n,
    });
    assert.equal(decision.action, 'clear-and-sign');
    clearPendingUserOp(19480, ACCOUNT);
    assert.equal(readPendingUserOp(19480, ACCOUNT), null);
  });

  it('refuses to sign a new op when the saved maxFeePerGas is below the base fee', () => {
    writePendingUserOp({
      userOp: sampleUserOp({ maxFeePerGas: 10n }),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
    });
    const decision = resolvePendingUserOp({
      pending: readPendingUserOp(19480, ACCOUNT),
      chainId: 19480,
      account: ACCOUNT,
      nonce: 3n,
      callData: CALL_A,
      currentNonce: 3n,
      baseFee: 50n,
    });
    assert.equal(decision.action, 'fee-stale');
  });

  it('treats a different call as a new operation that may use a new key', () => {
    writePendingUserOp({
      userOp: sampleUserOp(),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
    });
    const decision = resolvePendingUserOp({
      pending: readPendingUserOp(19480, ACCOUNT),
      chainId: 19480,
      account: ACCOUNT,
      nonce: 3n,
      callData: CALL_B,
      currentNonce: 3n,
      baseFee: 50n,
    });
    assert.equal(decision.action, 'sign-new');
    assert.equal(decision.previousKeyUsed, true);
    assert.match(previousKeyUsedMessage(), /already used a one-time key/i);
  });

  it('returns previousKeyUsed when a changed action signs a new op', () => {
    writePendingUserOp({
      userOp: sampleUserOp(),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
      action: 'send',
    });
    const decision = resolvePendingUserOp({
      pending: readPendingUserOp(19480, ACCOUNT),
      chainId: 19480,
      account: ACCOUNT,
      nonce: 3n,
      callData: CALL_B,
      currentNonce: 3n,
      baseFee: 50n,
    });
    assert.equal(decision.previousKeyUsed, true);
    assert.equal(decision.action, 'sign-new');
  });

  it('resubmits a pending reseed and does not plan a new batch', () => {
    writePendingUserOp({
      userOp: sampleUserOp({ callData: '0xreseed' }),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 15,
      userOpHash: HASH_A,
      action: 'reseed',
      nextBatch: 4,
      nextKeyRoot: `0x${'dd'.repeat(32)}`,
    });
    const pending = readPendingUserOp(19480, ACCOUNT);
    const plan = planReseedAttempt(pending, 3n);
    assert.equal(plan.kind, 'resubmit');
    assert.equal(plan.pending.nextBatch, 4);
    const decision = resolvePendingUserOp({
      pending,
      chainId: 19480,
      account: ACCOUNT,
      nonce: 3n,
      callData: pending.userOp.callData,
      currentNonce: 3n,
      baseFee: 50n,
    });
    assert.equal(decision.action, 'resubmit');
    assert.equal(decision.pending.nextBatch, 4);
  });

  it('shows the changed-action note on Move all funds when previousKeyUsed is true', () => {
    assert.equal(
      previousKeyUsedNote({ previousKeyUsed: true, action: 'move funds' }),
      'The earlier attempt already used a one-time key.'
    );
    assert.equal(previousKeyUsedNote({ previousKeyUsed: false, action: 'move funds' }), '');
    assert.equal(previousKeyUsedNote(null), '');
  });

  it('shows the Move all funds note after success even when the new account is live and the old account is dust-only', () => {
    const note = moveFundsSuccessNote({
      phase: 'success',
      success: { previousKeyUsed: true },
      newAccountCreated: true,
      settled: true,
      hasFundsToMove: false,
      hideIfNothingToMove: false,
    });
    assert.equal(shouldHideMigrateBanner({
      phase: 'success',
      newAccountCreated: true,
      settled: true,
      hasFundsToMove: false,
    }), false);
    assert.equal(note, 'The earlier attempt already used a one-time key.');
  });

  it('shows the Move all funds note after success when hideIfNothingToMove is set', () => {
    const note = moveFundsSuccessNote({
      phase: 'success',
      success: { previousKeyUsed: true },
      newAccountCreated: true,
      settled: true,
      hasFundsToMove: false,
      hideIfNothingToMove: true,
    });
    assert.equal(shouldHideMigrateBanner({
      phase: 'success',
      newAccountCreated: true,
      settled: true,
      hasFundsToMove: false,
      hideIfNothingToMove: true,
    }), false);
    assert.equal(note, 'The earlier attempt already used a one-time key.');
  });

  it('still hides the Move all funds banner when there is no success from this session', () => {
    assert.equal(shouldHideMigrateBanner({
      phase: 'edit',
      newAccountCreated: true,
      settled: true,
      hasFundsToMove: false,
    }), true);
    assert.equal(shouldHideMigrateBanner({
      phase: 'edit',
      hideIfNothingToMove: true,
      hasFundsToMove: false,
      settled: true,
    }), true);
    assert.equal(shouldHideMigrateBanner({
      phase: 'edit',
      newAccountCreated: false,
      settled: true,
      hasFundsToMove: false,
      needsMigration: true,
    }), true);
    assert.equal(shouldHideMigrateBanner({
      phase: 'edit',
      newAccountCreated: true,
      settled: false,
      hasFundsToMove: false,
      needsMigration: true,
    }), true);
    assert.equal(moveFundsSuccessNote({
      phase: 'edit',
      success: { previousKeyUsed: true },
      newAccountCreated: true,
      settled: true,
      hasFundsToMove: false,
    }), '');
    assert.equal(moveFundsSuccessNote({
      phase: 'edit',
      success: { previousKeyUsed: true },
      hideIfNothingToMove: true,
      hasFundsToMove: false,
      settled: true,
    }), '');
  });

  it('resumes the move step when another funded old account remains after a sweep', () => {
    assert.equal(shouldResumeNextLegacySweep({
      phase: 'success',
      remainingLegacyCount: 1,
      nextLegacyAddress: '0xabc',
    }), true);
    assert.equal(shouldResumeNextLegacySweep({
      phase: 'success',
      remainingLegacyCount: 0,
      nextLegacyAddress: '0xabc',
    }), true);
    assert.equal(shouldResumeNextLegacySweep({
      phase: 'success',
      remainingLegacyCount: 2,
      nextLegacyAddress: '',
    }), true);
    assert.equal(shouldResumeNextLegacySweep({
      phase: 'success',
      remainingLegacyCount: 0,
      nextLegacyAddress: '',
    }), false);
    assert.equal(shouldResumeNextLegacySweep({
      phase: 'edit',
      remainingLegacyCount: 1,
      nextLegacyAddress: '0xabc',
    }), false);
  });

  it('plans a new reseed after the pending reseed nonce has already been used', () => {
    writePendingUserOp({
      userOp: sampleUserOp({ callData: '0xreseed' }),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 15,
      userOpHash: HASH_A,
      action: 'reseed',
      nextBatch: 4,
    });
    const plan = planReseedAttempt(readPendingUserOp(19480, ACCOUNT), 4n);
    assert.equal(plan.kind, 'prepare-new');
    assert.equal(plan.clearPending, true);
    assert.equal(shouldPrepareAndBackupReseed(readPendingUserOp(19480, ACCOUNT), 4n), true);
  });

  it('runs the backup step for a new reseed after a pending op nonce has moved', () => {
    writePendingUserOp({
      userOp: sampleUserOp(),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
      action: 'send',
    });
    assert.equal(shouldPrepareAndBackupReseed(readPendingUserOp(19480, ACCOUNT), 4n), true);
  });

  it('blocks a second reseed while another signed op is pending for the same nonce', () => {
    writePendingUserOp({
      userOp: sampleUserOp(),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
      action: 'send',
    });
    const plan = planReseedAttempt(readPendingUserOp(19480, ACCOUNT), 3n);
    assert.equal(plan.kind, 'blocked');
    assert.equal(shouldPrepareAndBackupReseed(readPendingUserOp(19480, ACCOUNT), 3n), false);
    writePendingUserOp({
      userOp: sampleUserOp({ callData: '0xreseed' }),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 15,
      userOpHash: HASH_A,
      action: 'reseed',
      nextBatch: 4,
    });
    assert.equal(shouldPrepareAndBackupReseed(readPendingUserOp(19480, ACCOUNT), 3n), false);
  });

  it('returns the saved nextBatch on a reseed retry', () => {
    writePendingUserOp({
      userOp: sampleUserOp({ callData: '0xreseed' }),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 15,
      userOpHash: HASH_A,
      action: 'reseed',
      nextBatch: 7,
    });
    const pending = readPendingUserOp(19480, ACCOUNT);
    assert.equal(pending.nextBatch, 7);
    const decision = resolvePendingUserOp({
      pending,
      chainId: 19480,
      account: ACCOUNT,
      nonce: 3n,
      callData: '0xreseed',
      currentNonce: 3n,
      baseFee: 50n,
    });
    assert.equal(decision.pending.nextBatch, 7);
  });

  it('matches Move all funds only when the saved op is that action and the execute target is this destination', () => {
    const destA = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const destB = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const moveA =
      '0xb61d27f6' +
      destA.slice(2).padStart(64, '0') +
      (1).toString(16).padStart(64, '0') +
      (96).toString(16).padStart(64, '0') +
      (0).toString(16).padStart(64, '0');
    const sendWithDestInData = `0xdead${destA.slice(2)}ffff`;
    writePendingUserOp({
      userOp: sampleUserOp({ callData: moveA }),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
      action: 'move funds',
    });
    const pending = readPendingUserOp(19480, ACCOUNT);
    assert.equal(pendingIsMoveFundsTo(pending, destA), true);
    assert.equal(pendingIsMoveFundsTo(pending, destB), false);
    writePendingUserOp({
      userOp: sampleUserOp({ callData: sendWithDestInData }),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 0,
      userOpHash: HASH_A,
      action: 'send',
    });
    assert.equal(pendingIsMoveFundsTo(readPendingUserOp(19480, ACCOUNT), destA), false);
  });

  it('loads a pending op only for the matching chain and account', () => {
    writePendingUserOp({
      userOp: sampleUserOp(),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 2,
      userOpHash: HASH_A,
      amount: '0.5',
      symbol: 'QMS',
      recipient: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    });
    assert.equal(readPendingUserOp(19480, ACCOUNT).leafIndex, 2);
    assert.equal(readPendingUserOp(84532, ACCOUNT), null);
    assert.equal(readPendingUserOp(19480, '0x4444444444444444444444444444444444444444'), null);
  });

  it('abandons the pending op without un-spending the local WOTS leaf', () => {
    markLeafSpent({
      chainId: 19480,
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 4,
      userOpHash: HASH_A,
      signature: '0xsigned-once',
      batchNumber: 1,
    });
    writePendingUserOp({
      userOp: sampleUserOp(),
      chainId: 19480,
      entryPoint: '0x3333333333333333333333333333333333333333',
      account: ACCOUNT,
      validator: VALIDATOR,
      epoch: 1,
      leafIndex: 4,
      userOpHash: HASH_A,
    });
    abandonPendingUserOp(19480, ACCOUNT);
    assert.equal(readPendingUserOp(19480, ACCOUNT), null);
    const spent = readSpentMap(19480, ACCOUNT, VALIDATOR, 1);
    assert.equal(spent['4'].userOpHash, HASH_A);
    assert.equal(spent['4'].signature, '0xsigned-once');
    assert.equal(Object.keys(spent).length, 1);
  });

  it('previews native QMS and ERC-20 transfers from stored callData', () => {
    const recipient = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const token = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const executeAbi = [{ type: 'function', name: 'execute', inputs: [{ name: 'target', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'data', type: 'bytes' }], outputs: [{ name: 'result', type: 'bytes' }] }];
    const transferAbi = [{ type: 'function', name: 'transfer', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [{ type: 'bool' }] }];
    const native = pendingTransferPreview({ userOp: { callData: encodeFunctionData({ abi: executeAbi, functionName: 'execute', args: [recipient, parseEther('0.1'), '0x'] }) } }, 'QMS');
    assert.equal(native.hasTransfer, true);
    assert.equal(native.amount, '0.1');
    assert.equal(native.symbol, 'QMS');
    assert.equal(native.recipient.toLowerCase(), recipient);
    const inner = encodeFunctionData({ abi: transferAbi, functionName: 'transfer', args: [recipient, 1_500_000n] });
    const erc20 = pendingTransferPreview({ symbol: 'USDC', tokenDecimals: 6, userOp: { callData: encodeFunctionData({ abi: executeAbi, functionName: 'execute', args: [token, 0n, inner] }) } }, 'QMS');
    assert.equal(erc20.hasTransfer, true);
    assert.equal(erc20.amount, '1.5');
    assert.equal(erc20.symbol, 'USDC');
    const none = pendingTransferPreview({ action: 'reseed', userOp: { callData: '0xdeadbeef' } }, 'QMS');
    assert.equal(none.hasTransfer, false);
    const zero = pendingTransferPreview({ userOp: { callData: encodeFunctionData({ abi: executeAbi, functionName: 'execute', args: [recipient, 0n, '0x'] }) } }, 'QMS');
    assert.equal(zero.hasTransfer, false);
  });
});
