import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { humanizeUserError } from './userErrors.js';

describe('humanizeUserError', () => {
  it('explains a retired-account routing failure even when marked as a missing UserOp', () => {
    const err = new Error('execution reverted: QuantumSafeAccount: only EntryPoint');
    err.isUserOpMissing = true;
    assert.equal(humanizeUserError(err).title, 'Move funds from your old account');
    assert.match(humanizeUserError({ code: 'ACCOUNT_ENTRYPOINT_MISMATCH' }).next, /Move all funds/);
  });
  it('treats a mined handleOps with missing UserOp prefund as a gas deposit, not a lost transfer', () => {
    const err = new Error(
      'The smart account could not pre-fund the EntryPoint. Deposit native tokens into the smart account first. Tx: 0xabc'
    );
    err.isUserOpMissing = true;
    err.txHash = '0xabc';
    const info = humanizeUserError(err);
    assert.equal(info.title, 'The smart account needs gas');
    assert.match(info.next, /Deposit native tokens/i);
  });

  it('uses ACCOUNT_PREFUND_LOW even when isUserOpMissing is set', () => {
    const err = new Error('The paymaster is not sponsoring this account, and the smart account needs about 0.001 QMS for UserOp gas.');
    err.code = 'ACCOUNT_PREFUND_LOW';
    err.isUserOpMissing = true;
    const info = humanizeUserError(err);
    assert.equal(info.title, 'The smart account needs gas');
  });

  it('does not call a validator switch failure a transfer', () => {
    const err = new Error('The outer transaction was mined without a UserOperationEvent. No UserOp executed. Tx: 0xdef');
    err.isUserOpMissing = true;
    const info = humanizeUserError(err);
    assert.equal(info.title, 'This request did not land');
    assert.match(info.message, /no UserOperation ran/i);
  });

  it('does not call an inner UserOp revert a send when it was another action', () => {
    const err = new Error('The UserOperation ran, but the inner call failed (setValidator/execute reverted).');
    err.isUserOpReverted = true;
    const info = humanizeUserError(err);
    assert.equal(info.title, 'This request did not go through');
  });
});
