import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CREATE_ACCOUNT_FORM_ID, goToCreateAccountForm } from './navigation.js';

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
