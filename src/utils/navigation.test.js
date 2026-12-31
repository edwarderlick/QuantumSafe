import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CREATE_ACCOUNT_FORM_ID, goToCreateAccountForm, walletAppUrl } from './navigation.js';
import { readWalletRoute, walletRouteUrl } from './walletRoutes.js';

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
  it('preserves legacy bookmarks and query parameters without exposing the HTML entry', () => {
    assert.equal(walletAppUrl('/wallet.html#security'), '/security');
    assert.equal(walletAppUrl('/wallet.html?setup=create#home'), '/dashboard?setup=create');
    assert.equal(walletAppUrl('/send-transfer?mode=batch&source=review'), '/send?source=review&mode=batch');
    assert.equal(walletAppUrl('/wallet/'), '/dashboard');
    assert.equal(walletAppUrl('//example.com'), null);
    assert.equal(walletAppUrl('/unknown'), null);
  });
  it('resolves direct paths and back/forward locations independently of the current view', () => {
    for (const route of ['home','swap','send','batch','bridge','activity','security','settings']) {
      const url = new URL(walletRouteUrl(route), 'https://wallet.local');
      assert.equal(readWalletRoute(url), route);
    }
    assert.equal(readWalletRoute(new URL('https://wallet.local/dashboard#swap')), 'swap');
    assert.equal(walletRouteUrl('send','?mode=batch&source=review'), '/send?source=review');
  });
  it('sends create and connect into clean dashboard routes with a setup query', () => {
    assert.equal(walletAppUrl('/create-account'), '/dashboard?setup=create');
    assert.equal(walletAppUrl('/connect-wallet'), '/dashboard?setup=connect');
    assert.equal(walletAppUrl('/connect'), '/dashboard?setup=connect');
  });
  it('maps app pages onto clean wallet routes', () => {
    assert.equal(walletAppUrl('/dashboard'), '/dashboard');
    assert.equal(walletAppUrl('/swap'), '/swap');
    assert.equal(walletAppUrl('/send-transfer?mode=batch'), '/send?mode=batch');
    assert.equal(walletAppUrl('/validator-switch'), '/security');
    assert.equal(walletAppUrl('/settings'), '/settings');
  });
  it('leaves landing hashes and external URLs alone', () => {
    assert.equal(walletAppUrl('/#how'), null);
    assert.equal(walletAppUrl('https://faucet.testnet.qms.finance'), null);
  });
});
