import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createSessionKeyAndRefresh, keyHealthAction, mustCreateSecurityAccount } from './securityUi.js';
import PendingSwitchDisclosure from '../components/PendingSwitchDisclosure.js';

const liveV2 = { isAccountDeployed: true, isV2Account: true, needsMigration: true, isFactoryAccountDeployed: false, activeValidator: 'ecdsa' };
const pending = { newValidator: '0x1111111111111111111111111111111111111111', executeAfter: Math.floor(Date.now() / 1000) + 86400 };

describe('security page account readiness', () => {
  it('keeps a deployed v2 ready even while migration or factory flags lag', () => {
    assert.equal(mustCreateSecurityAccount(liveV2), false);
    assert.equal(keyHealthAction(liveV2), 'enable');
    assert.equal(keyHealthAction({ ...liveV2, activeValidator: 'pq' }), 'reseed');
    assert.equal(keyHealthAction({ ...liveV2, activeValidator: 'hybrid' }), 'reseed');
  });
  it('also recognizes a deployed current-factory account before version detection finishes', () => {
    const state = { ...liveV2, isV2Account: false, isFactoryAccountDeployed: true };
    assert.equal(mustCreateSecurityAccount(state), false);
    assert.equal(keyHealthAction(state), 'enable');
  });
  it('still requires creation for an undeployed account or a retired v1 migration', () => {
    assert.equal(keyHealthAction({ ...liveV2, isAccountDeployed: false }), 'create');
    assert.equal(keyHealthAction({ ...liveV2, isV2Account: false }), 'create');
    assert.equal(mustCreateSecurityAccount({ isAccountDeployed: true }), false);
  });
  it('prioritizes pending-switch status over enable or reseed, including a ready switch', () => {
    for (const activeValidator of ['ecdsa', 'pq', 'hybrid']) {
      assert.equal(keyHealthAction({ ...liveV2, activeValidator, pendingValidatorSwitch: pending }), 'pending');
      assert.equal(keyHealthAction({ ...liveV2, activeValidator, pendingValidatorSwitch: { ...pending, executeAfter: 1 } }), 'pending');
    }
    assert.equal(keyHealthAction({ ...liveV2, pendingValidatorSwitch: { ...pending, newValidator: `0x${'0'.repeat(40)}` } }), 'enable');
  });
});

describe('session-key creation form completion', () => {
  it('keeps values until creation succeeds, clears all fields, and awaits a fresh on-chain list', async () => {
    let finishCreate, finishRefresh;
    let fields = { perTx: '0.01', total: '0.05', hours: '1', target: 'saved recipient' };
    const events = [];
    const result = { txHash: 'confirmed-transaction' };
    const policy = { limit: 1 };
    const completion = createSessionKeyAndRefresh({
      createSessionKeyAction: (received) => { assert.equal(received, policy); events.push('create'); return new Promise((resolve) => { finishCreate = resolve; }); },
      refreshSessionKeysAction: () => { events.push('refresh'); return new Promise((resolve) => { finishRefresh = resolve; }); },
    }, policy, () => { fields = { perTx: '', total: '', hours: '', target: '' }; events.push('reset'); });
    assert.equal(fields.target, 'saved recipient');
    finishCreate(result);
    await Promise.resolve();
    assert.deepEqual(fields, { perTx: '', total: '', hours: '', target: '' });
    assert.deepEqual(events, ['create', 'reset', 'refresh']);
    let completed = false;
    completion.then(() => { completed = true; });
    await Promise.resolve();
    assert.equal(completed, false);
    finishRefresh();
    assert.equal(await completion, result);
  });
  it('preserves the form on failure or cancellation without claiming success', async () => {
    for (const code of ['ACTION_REJECTED', 'HANDLE_OPS_SIM_FAIL']) {
      const error = Object.assign(new Error('not created'), { code });
      await assert.rejects(createSessionKeyAndRefresh({
        createSessionKeyAction: async () => { throw error; },
        refreshSessionKeysAction: () => assert.fail('Creation did not succeed'),
      }, {}, () => assert.fail('Do not clear a failed form')), (err) => err === error);
    }
  });
  it('keeps a mined creation successful if only the subsequent status refresh fails', async () => {
    let reset = false;
    const result = await createSessionKeyAndRefresh({
      createSessionKeyAction: async () => ({ txHash: 'confirmed-transaction' }),
      refreshSessionKeysAction: async () => { throw new Error('RPC down'); },
    }, {}, () => { reset = true; });
    assert.equal(reset, true);
    assert.equal(result.txHash, 'confirmed-transaction');
    assert.equal(result.sessionRefreshFailed, true);
  });
});

describe('pending validator switch disclosure', () => {
  const controls = React.createElement('button', { id: 'replacement-controls' }, 'Select another validator');
  it('renders replacement controls in a closed, keyboard-accessible disclosure when pending', () => {
    const html = renderToStaticMarkup(React.createElement(PendingSwitchDisclosure, { pending: true, scope: 'pending-1' }, controls));
    assert.match(html, /^<details\b/);
    assert.doesNotMatch(html, /<details[^>]*\bopen(?:[=>\s])/);
    assert.match(html, /<summary>Replace pending switch with another validator<\/summary>/);
    assert.match(html, /replaces the pending switch and starts a new 24-hour wait/);
    assert.match(html, /id="replacement-controls"/);
  });
  it('leaves ordinary engine selection visible when no v2 switch is pending', () => {
    const html = renderToStaticMarkup(React.createElement(PendingSwitchDisclosure, { pending: false }, controls));
    assert.match(html, /^<button/);
    assert.doesNotMatch(html, /<details|<summary/);
  });
  it('resets disclosure identity for a different account or replacement proposal', () => {
    const first = PendingSwitchDisclosure({ pending: true, scope: 'account-a:proposal-1', children: controls });
    const next = PendingSwitchDisclosure({ pending: true, scope: 'account-a:proposal-2', children: controls });
    assert.notEqual(first.key, next.key);
  });
});
