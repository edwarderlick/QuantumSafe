import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import {
  isUnspendableLegacyBalance,
  LEGACY_DUST_WEI,
  skipLegacyAccounts,
  isLegacySkipped,
  clearSkippedLegacyAccounts,
  hasSkippedLegacyAccounts,
} from './legacyMoved.js';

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

describe('legacy leftover dust', () => {
  it('treats zero balance as unspendable', () => {
    assert.equal(isUnspendableLegacyBalance(0n, 0n), true);
    assert.equal(isUnspendableLegacyBalance(0n, 10n ** 15n), true);
  });

  it('treats leftover at or below the rescue gas buffer as unspendable', () => {
    const spendable = LEGACY_DUST_WEI + 10n;
    assert.equal(isUnspendableLegacyBalance(spendable, spendable), true);
    assert.equal(isUnspendableLegacyBalance(spendable - 1n, spendable), true);
    assert.equal(isUnspendableLegacyBalance(spendable, spendable - 1n), false);
  });

  it('treats leftover that formats as 0.0000 as unspendable even if the buffer is 0', () => {
    assert.equal(isUnspendableLegacyBalance(1n, 0n), true);
    assert.equal(isUnspendableLegacyBalance(LEGACY_DUST_WEI - 1n, 0n), true);
    assert.equal(isUnspendableLegacyBalance(LEGACY_DUST_WEI, 0n), false);
  });
});

describe('skipped leftover accounts', () => {
  const owner = '0x1111111111111111111111111111111111111111';
  const old = '0xDCc1CBd98c2b6DC10321cdff64A6fc2755F887C9';
  let prev;

  beforeEach(() => {
    prev = globalThis.localStorage;
    globalThis.localStorage = new MemoryStorage();
  });

  afterEach(() => {
    if (prev === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prev;
  });

  it('hides a leftover old account after skip', () => {
    assert.equal(isLegacySkipped(owner, 19480, old), false);
    skipLegacyAccounts(owner, 19480, [old]);
    assert.equal(isLegacySkipped(owner, 19480, old), true);
    assert.equal(isLegacySkipped(owner, 19480, owner), false);
  });

  it('clears skipped leftovers', () => {
    skipLegacyAccounts(owner, 19480, [old]);
    clearSkippedLegacyAccounts(owner, 19480);
    assert.equal(isLegacySkipped(owner, 19480, old), false);
  });

  it('reports whether any old accounts are hidden in this browser', () => {
    assert.equal(hasSkippedLegacyAccounts(owner, 19480), false);
    skipLegacyAccounts(owner, 19480, [old]);
    assert.equal(hasSkippedLegacyAccounts(owner, 19480), true);
    clearSkippedLegacyAccounts(owner, 19480);
    assert.equal(hasSkippedLegacyAccounts(owner, 19480), false);
  });
});

// Confirmed migration leftovers must survive refreshes without hiding later deposits.
describe('confirmed move remainder', () => {
  const owner='0xowner',old='0xold';
  beforeEach(()=>{globalThis.localStorage=new MemoryStorage();});
  afterEach(()=>{delete globalThis.localStorage;});
  it('reconciles existing successful moves at their receipt block and preserves the original record',async()=>{
    const {writeLegacyMoved,readLegacyMoved,reconcileLegacyMove,isConfirmedMoveRemainder}=await import('./legacyMoved.js');
    writeLegacyMoved(owner,19480,old,{txHash:'0xtx',amount:'1',at:123});let reads=0;
    const client={getTransactionReceipt:async()=>({status:'success',blockNumber:42n}),getBalance:async args=>{reads++;assert.equal(args.address,old);assert.equal(args.blockNumber,42n);return 100000000000000n;}};
    const record=await reconcileLegacyMove(owner,19480,old,client);
    assert.equal(record.at,123);assert.equal(record.amount,'1');assert.equal(readLegacyMoved(owner,19480,old).remainingBalanceWei,'100000000000000');
    assert.equal(isConfirmedMoveRemainder(100000000000000n,record),true);
    assert.equal(isConfirmedMoveRemainder(99999999999999n,record),true);
    assert.equal(isConfirmedMoveRemainder(100000000000001n,record),false);
    await reconcileLegacyMove(owner,19480,old,client);assert.equal(reads,1);
  });
  it('does not mark failed receipts or unavailable reads as completed leftovers',async()=>{
    const {writeLegacyMoved,readLegacyMoved,reconcileLegacyMove,isConfirmedMoveRemainder}=await import('./legacyMoved.js');
    writeLegacyMoved(owner,19480,old,{txHash:'0xtx'});
    const failed=await reconcileLegacyMove(owner,19480,old,{getTransactionReceipt:async()=>({status:'reverted',blockNumber:42n}),getBalance:async()=>{throw Error('Should not read');}});
    assert.equal(isConfirmedMoveRemainder(10n,failed),false);
    await assert.rejects(reconcileLegacyMove(owner,19480,old,{getTransactionReceipt:async()=>{throw Error('RPC unavailable');}}),/RPC unavailable/);
    assert.equal(readLegacyMoved(owner,19480,old).remainingBalanceWei,null);
    assert.equal(readLegacyMoved(owner,1,old),null);
    assert.equal(readLegacyMoved('0xother',19480,old),null);
  });
});
