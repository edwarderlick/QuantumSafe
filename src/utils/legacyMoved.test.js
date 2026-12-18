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
