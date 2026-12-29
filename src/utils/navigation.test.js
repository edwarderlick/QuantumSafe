import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CREATE_ACCOUNT_FORM_ID, goToCreateAccountForm, walletAppUrl } from './navigation.js';

describe('goToCreateAccountForm', () => {
  it('scrolls to the form when it is already on the page', () => {
    const calls = [];
    const el = {
      scrollIntoView: (opts) => calls.push(['scroll', opts]),
      focus: (opts) => calls.push(['focus', opts]),
    };
    const orig = globalThis.document;
    globalThis.document = { getElementById: (id) => (id === CREATE_ACCOUNT_FORM_ID ? el : null) };
    try {
      let navigated = false;
      goToCreateAccountForm(() => {
        navigated = true;
      });
      assert.equal(navigated, false);
      assert.deepEqual(calls[0], ['scroll', { behavior: 'smooth', block: 'start' }]);
      assert.deepEqual(calls[1], ['focus', { preventScroll: true }]);
    } finally {
      if (orig === undefined) delete globalThis.document;
      else globalThis.document = orig;
    }
  });

  it('opens create-account with a form hash when the form is not on the page', () => {
    const orig = globalThis.document;
    globalThis.document = { getElementById: () => null };
    try {
      let dest = null;
      goToCreateAccountForm((to) => {
        dest = to;
      });
      assert.deepEqual(dest, { pathname: '/create-account', hash: '#' + CREATE_ACCOUNT_FORM_ID });
    } finally {
      if (orig === undefined) delete globalThis.document;
      else globalThis.document = orig;
    }
  });
});

describe('walletAppUrl', () => {
  it('sends create and connect into wallet.html with a setup query', () => {
    assert.equal(walletAppUrl('/create-account'), '/wallet.html?setup=create');
    assert.equal(walletAppUrl('/connect-wallet'), '/wallet.html?setup=connect');
    assert.equal(walletAppUrl('/connect'), '/wallet.html?setup=connect');
  });
  it('maps app pages onto wallet.html hashes', () => {
    assert.equal(walletAppUrl('/dashboard'), '/wallet.html#home');
    assert.equal(walletAppUrl('/swap'), '/wallet.html#swap');
    assert.equal(walletAppUrl('/send-transfer?mode=batch'), '/wallet.html#batch');
    assert.equal(walletAppUrl('/validator-switch'), '/wallet.html#security');
    assert.equal(walletAppUrl('/settings'), '/wallet.html#settings');
  });
  it('leaves landing hashes and external URLs alone', () => {
    assert.equal(walletAppUrl('/#how'), null);
    assert.equal(walletAppUrl('https://faucet.testnet.qms.finance'), null);
  });
});
