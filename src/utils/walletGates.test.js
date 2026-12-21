import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LIVE_ACCOUNT_PATHS, guardAppPath, getNextSetupIndex, getNextSetupPath, mustCreateFirst } from './walletGates.js';
import { mustCreateSecurityAccount } from './securityUi.js';

const liveV2 = { isConnected: true, isAccountDeployed: true, isV2Account: true, needsMigration: true, isFactoryAccountDeployed: false };

describe('unified account creation gates', () => {
  it('allows every account route for a live v2 despite stale migration/factory flags', () => {
    assert.equal(mustCreateFirst(liveV2), false);
    for (const path of LIVE_ACCOUNT_PATHS) {
      assert.equal(guardAppPath(path, liveV2), path);
      assert.equal(guardAppPath(`${path}?tab=security#status`, liveV2), `${path}?tab=security#status`);
    }
  });
  it('selects the correct security/send setup step for each live v2 mode', () => {
    for (const activeValidator of ['ecdsa', 'pq', 'hybrid']) {
      const state = { ...liveV2, activeValidator };
      assert.equal(getNextSetupPath(state), activeValidator === 'ecdsa' ? '/validator-switch' : '/send-transfer');
      assert.equal(getNextSetupIndex(state), activeValidator === 'ecdsa' ? 3 : 4);
    }
  });
  it('still requires creation when v2 metadata exists without a deployed account', () => {
    const state = { ...liveV2, isAccountDeployed: false, isFactoryAccountDeployed: true };
    assert.equal(mustCreateFirst(state), true);
    assert.equal(guardAppPath('/send-transfer', state), '/create-account');
    assert.equal(getNextSetupPath(state), '/create-account');
    assert.equal(getNextSetupIndex(state), 2);
  });
  it('preserves v1 migration protection and recognizes current-factory accounts', () => {
    const state = { ...liveV2, isV2Account: false };
    assert.equal(mustCreateFirst(state), true);
    assert.equal(guardAppPath('/validator-switch', state), '/create-account');
    assert.equal(mustCreateFirst({ ...state, isFactoryAccountDeployed: true }), false);
    assert.equal(mustCreateFirst({ ...state, needsMigration: false }), false);
  });
  it('requires connection and leaves public or external links untouched', () => {
    const state = { ...liveV2, isConnected: false };
    assert.equal(guardAppPath('/send-transfer', state), '/connect-wallet');
    assert.equal(getNextSetupPath(state), '/connect-wallet');
    assert.equal(getNextSetupIndex(state), 1);
    for (const path of ['/settings', '/dashboard', '/#faq', 'https://example.com/']) assert.equal(guardAppPath(path, state), path);
  });
  it('shares exactly the same readiness decision with Settings and security pages', () => {
    for (const isAccountDeployed of [false, true]) for (const isV2Account of [false, true])
      for (const needsMigration of [false, true]) for (const isFactoryAccountDeployed of [false, true]) {
        const state = { isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed };
        assert.equal(mustCreateFirst(state), mustCreateSecurityAccount(state));
      }
  });
});
