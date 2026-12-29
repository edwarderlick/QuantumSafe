import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { humanizeUserError } from './userErrors.js';

describe('humanizeUserError', () => {
  it('reports temporary RPC errors ahead of nonce fields in raw request payloads', () => {
    const payload = JSON.stringify({ method: 'eth_sendTransaction', params: [{ nonce: '0x5', value: '0x500' }] });
    for (const error of [
      { code: 'SERVER_ERROR', message: `HTTP 500: Temporary internal error. Request: ${payload}` },
      { message: `Temporary internal error. Request: ${payload}` },
      { message: `Internal Server Error. Request: ${payload}` },
      { message: `could not coalesce error. Request: ${payload}` },
      { cause: { code: 'SERVER_ERROR' }, message: `Request failed. ${payload}` },
      ...[500, 502, 503, 504].flatMap((status) => [
        { message: `HTTP ${status}. Request: ${payload}` },
        { status, message: `Request failed. ${payload}` },
        { message: `Request failed. ${payload}`, details: JSON.stringify({ statusCode: status }) },
      ]),
    ]) {
      const info = humanizeUserError(error);
      assert.equal(info.title, 'Network temporarily unavailable');
      assert.match(info.message, /QMS RPC node.*temporary error/);
      assert.match(info.next, /few seconds/);
    }
  });

  it('keeps real nonce and replacement errors classified as stale requests', () => {
    for (const message of ['nonce too low', 'invalid nonce', 'already known', 'replacement transaction underpriced', 'AA25 invalid account nonce', 'execution reverted: AA25']) {
      assert.equal(humanizeUserError(new Error(message)).title, 'This request is out of date');
    }
  });

  it('does not infer a nonce error merely from transaction request fields', () => {
    const info = humanizeUserError(new Error('Unknown request failure: {"nonce":"0x0","value":"0x500"}'));
    assert.notEqual(info.title, 'This request is out of date');
    assert.notEqual(info.title, 'Network temporarily unavailable');
  });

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

  it('explains a missing browser wallet and a canceled connection', () => {
    const missing = humanizeUserError(new Error('No browser wallet detected. Please install MetaMask or use WalletConnect.'));
    assert.equal(missing.title, 'No browser wallet found');
    assert.match(missing.next, /WalletConnect/);
    const canceled = humanizeUserError(new Error('Connection rejected'));
    assert.equal(canceled.title, 'Connection canceled');
  });
  it('does not call an inner UserOp revert a send when it was another action', () => {
    const err = new Error('The UserOperation ran, but the inner call failed (setValidator/execute reverted).');
    err.isUserOpReverted = true;
    const info = humanizeUserError(err);
    assert.equal(info.title, 'This request did not go through');
  });
});
