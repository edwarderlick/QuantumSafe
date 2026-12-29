import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  beginSilentInjectedConnect,
  connectSelectedInjectedWallet,
  decorateInjectedConnectError,
  endSilentInjectedConnect,
  getInjectedConnectorTarget,
  getSharedInjectedProviderMux,
  listInjectedWallets,
  persistLastInjectedWallet,
  persistOwnerWalletMeta,
  readLastInjectedWallet,
  readOwnerWalletMeta,
  displayOwnerWalletMeta,
  requestInjectedAccounts,
  resetInjectedWalletDiscoveryForTests,
  resolveInjectedWallet,
  startInjectedWalletDiscovery,
  subscribeInjectedWallets,
  wrapProviderForSilentConnect,
} from './injectedWallets.js';

function fakeWindow(ethereum) {
  const emitter = new EventEmitter();
  return {
    ethereum,
    addEventListener(type, fn) { emitter.on(type, fn); },
    dispatchEvent(event) {
      emitter.emit(event.type, event);
      return true;
    },
  };
}

test('EIP-6963 announcements win over window.ethereum and keep real names', () => {
  resetInjectedWalletDiscoveryForTests();
  const win = fakeWindow({ isMetaMask: true });
  startInjectedWalletDiscovery(win);
  win.dispatchEvent({
    type: 'eip6963:announceProvider',
    detail: {
      info: { rdns: 'io.rabby', name: 'Rabby Wallet', uuid: 'rabby-1', icon: 'data:image/svg+xml,rabby' },
      provider: { id: 'rabby' },
    },
  });
  win.dispatchEvent({
    type: 'eip6963:announceProvider',
    detail: {
      info: { rdns: 'io.metamask', name: 'MetaMask', uuid: 'mm-1', icon: 'data:image/png,mm' },
      provider: { id: 'mm' },
    },
  });
  const list = listInjectedWallets(win);
  assert.equal(list.length, 2);
  assert.equal(list[0].name, 'Rabby Wallet');
  assert.equal(list[0].id, 'rabby');
  assert.equal(list[1].id, 'metamask');
  assert.equal(resolveInjectedWallet('io.rabby', win).provider.id, 'rabby');
});

test('falls back to window.ethereum when nothing announces', () => {
  resetInjectedWalletDiscoveryForTests();
  const win = fakeWindow({ isMetaMask: true, request: async () => ['0x1'] });
  const list = listInjectedWallets(win);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'metamask');
  assert.equal(list[0].name, 'MetaMask');
  assert.equal(list[0].detected, true);
});

test('empty list when no injected provider exists', () => {
  resetInjectedWalletDiscoveryForTests();
  assert.deepEqual(listInjectedWallets({}), []);
});

test('requestInjectedAccounts talks to the clicked provider', async () => {
  const calls = [];
  const provider = {
    request: async ({ method }) => {
      calls.push(method);
      return ['0xabc'];
    },
  };
  const accounts = await requestInjectedAccounts({ provider, name: 'Rabby' });
  assert.deepEqual(accounts, ['0xabc']);
  assert.deepEqual(calls, ['eth_requestAccounts']);
});

test('user rejection and pending requests get recoverable codes', () => {
  assert.equal(decorateInjectedConnectError({ code: 4001 }).code, 'CONNECT_REJECTED');
  assert.equal(decorateInjectedConnectError({ code: -32002 }).code, 'CONNECT_PENDING');
  assert.match(decorateInjectedConnectError({ code: -32002 }).message, /already waiting/);
  assert.equal(decorateInjectedConnectError({ code: 'CONNECT_CANCELLED' }).code, 'CONNECT_CANCELLED');
});

test('a cancelled wait ignores a late wallet response', async () => {
  let resolveRequest;
  const provider = {
    request: () => new Promise((resolve) => { resolveRequest = resolve; }),
  };
  const abort = new AbortController();
  const pending = requestInjectedAccounts({ provider }, { signal: abort.signal });
  abort.abort();
  resolveRequest(['0xlate']);
  await assert.rejects(pending, (err) => err.code === 'CONNECT_CANCELLED');
});

test('one connection flow requests accounts once and silences wagmi follow-ups', async () => {
  resetInjectedWalletDiscoveryForTests();
  const calls = [];
  const provider = {
    request: async ({ method }) => {
      calls.push(method);
      if (method === 'eth_requestAccounts') return ['0xabc'];
      throw new Error('unexpected ' + method);
    },
  };
  const win = fakeWindow(undefined);
  win.dispatchEvent = (event) => {
    if (event.type === 'eip6963:requestProvider') {
      win.dispatchEvent({
        type: 'eip6963:announceProvider',
        detail: { info: { rdns: 'io.metamask', name: 'MetaMask', uuid: 'mm' }, provider },
      });
    }
    return true;
  };
  const storage = new Map();
  const mem = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) };
  persistLastInjectedWallet({ rdns: 'io.metamask', id: 'metamask', name: 'MetaMask' }, mem);
  const result = await connectSelectedInjectedWallet({
    target: { rdns: 'io.metamask', provider, name: 'MetaMask' },
    connectWagmi: async ({ wallet, accounts }) => {
      const wrapped = wrapProviderForSilentConnect(wallet.provider, accounts);
      await wrapped.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] });
      await wrapped.request({ method: 'eth_requestAccounts' });
      return { accounts };
    },
  });
  assert.deepEqual(result.accounts, ['0xabc']);
  assert.deepEqual(calls, ['eth_requestAccounts']);
});

test('persisted wallet is reused for page reload reconnect', () => {
  resetInjectedWalletDiscoveryForTests();
  const storage = new Map();
  const mem = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) };
  persistLastInjectedWallet({ rdns: 'io.rabby', id: 'rabby', name: 'Rabby Wallet' }, mem);
  assert.equal(readLastInjectedWallet(mem).rdns, 'io.rabby');
  const win = fakeWindow(undefined);
  startInjectedWalletDiscovery(win);
  win.dispatchEvent({
    type: 'eip6963:announceProvider',
    detail: {
      info: { rdns: 'io.metamask', name: 'MetaMask', uuid: 'mm' },
      provider: { id: 'mm-provider' },
    },
  });
  win.dispatchEvent({
    type: 'eip6963:announceProvider',
    detail: {
      info: { rdns: 'io.rabby', name: 'Rabby Wallet', uuid: 'r1' },
      provider: { id: 'rabby-provider' },
    },
  });
  const target = getInjectedConnectorTarget(win, mem);
  assert.equal(target.id, 'injected');
  assert.equal(target.name, 'Rabby Wallet');
  assert.equal(target.provider.source.id, 'rabby-provider');
  assert.equal(getInjectedConnectorTarget(win, mem).provider, target.provider);
});

test('silent wrapper returns captured accounts only during the handshake', async () => {
  endSilentInjectedConnect();
  const live = { accounts: ['0xaaa'] };
  const calls = [];
  const provider = {
    request: async ({ method }) => {
      calls.push(method);
      if (method === 'eth_accounts' || method === 'eth_requestAccounts') return live.accounts;
      throw new Error('unexpected ' + method);
    },
  };
  beginSilentInjectedConnect(['0xaaa']);
  const wrapped = wrapProviderForSilentConnect(provider, ['0xaaa']);
  assert.deepEqual(await wrapped.request({ method: 'eth_requestAccounts' }), ['0xaaa']);
  assert.deepEqual(await wrapped.request({ method: 'eth_accounts' }), ['0xaaa']);
  assert.deepEqual(
    await wrapped.request({ method: 'wallet_requestPermissions' }),
    [{ parentCapability: 'eth_accounts' }],
  );
  assert.deepEqual(calls, []);
  endSilentInjectedConnect();
  live.accounts = ['0xbbb'];
  assert.deepEqual(await wrapped.request({ method: 'eth_accounts' }), ['0xbbb']);
  live.accounts = [];
  assert.deepEqual(await wrapped.request({ method: 'eth_accounts' }), []);
  assert.deepEqual(calls, ['eth_accounts', 'eth_accounts']);
});

test('revoking access after connect returns empty accounts from the real provider', async () => {
  endSilentInjectedConnect();
  const provider = {
    request: async ({ method }) => {
      if (method === 'eth_accounts') return [];
      throw new Error('unexpected ' + method);
    },
  };
  beginSilentInjectedConnect(['0xaaa']);
  const wrapped = wrapProviderForSilentConnect(provider, ['0xaaa']);
  endSilentInjectedConnect();
  assert.deepEqual(await wrapped.request({ method: 'eth_accounts' }), []);
});

test('two injected wallets: the app listens only to the connected provider', async () => {
  resetInjectedWalletDiscoveryForTests();
  const seen = [];
  function fakeProvider(id) {
    const emitter = new EventEmitter();
    return {
      id,
      on: emitter.on.bind(emitter),
      removeListener: emitter.removeListener.bind(emitter),
      emit: emitter.emit.bind(emitter),
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [`0x${id}`];
        throw new Error('unexpected ' + method);
      },
    };
  }
  const metamask = fakeProvider('mm');
  const rabby = fakeProvider('rabby');
  const mux = getSharedInjectedProviderMux();
  mux.on('accountsChanged', (accounts) => seen.push(accounts));
  mux.setSource(metamask);
  metamask.emit('accountsChanged', ['0xmm-1']);
  assert.deepEqual(seen, [['0xmm-1']]);
  mux.setSource(rabby);
  metamask.emit('accountsChanged', ['0xmm-ignored']);
  rabby.emit('accountsChanged', ['0xrabby-1']);
  assert.deepEqual(seen, [['0xmm-1'], ['0xrabby-1']]);
  rabby.emit('accountsChanged', []);
  assert.deepEqual(seen.at(-1), []);
  const win = fakeWindow(undefined);
  startInjectedWalletDiscovery(win);
  win.dispatchEvent({
    type: 'eip6963:announceProvider',
    detail: { info: { rdns: 'io.metamask', name: 'MetaMask', uuid: 'mm' }, provider: metamask },
  });
  win.dispatchEvent({
    type: 'eip6963:announceProvider',
    detail: { info: { rdns: 'io.rabby', name: 'Rabby Wallet', uuid: 'r1' }, provider: rabby },
  });
  const storage = new Map();
  const mem = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) };
  await connectSelectedInjectedWallet({
    target: { rdns: 'io.rabby', provider: rabby, name: 'Rabby Wallet' },
    win,
    connectWagmi: async () => ({ accounts: ['0xrabby'] }),
  });
  persistLastInjectedWallet({ rdns: 'io.rabby', id: 'rabby', name: 'Rabby Wallet', provider: rabby }, mem);
  const target = getInjectedConnectorTarget(win, mem);
  assert.equal(target.provider, getSharedInjectedProviderMux());
  assert.equal(target.provider.source.id, 'rabby');
  metamask.emit('accountsChanged', ['0xmm-after']);
  rabby.emit('accountsChanged', ['0xrabby-2']);
  assert.equal(seen.at(-1)[0], '0xrabby-2');
  assert.ok(!seen.some((row) => row[0] === '0xmm-after' || row[0] === '0xmm-ignored'));
});

test('owner wallet meta persists independently of the first announced extension', () => {
  const storage = new Map();
  const mem = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) };
  persistOwnerWalletMeta({ rdns: 'io.rabby', id: 'rabby', name: 'Rabby Wallet', icon: '/wallets/rabby.png' }, mem);
  persistLastInjectedWallet({ rdns: 'io.metamask', id: 'metamask', name: 'MetaMask' }, mem);
  assert.equal(readOwnerWalletMeta(mem).name, 'Rabby Wallet');
  assert.equal(readOwnerWalletMeta(mem).icon, '/wallets/rabby.png');
  const wallets = [
    { id: 'metamask', name: 'MetaMask', rdns: 'io.metamask' },
    { id: 'rabby', name: 'Rabby Wallet', rdns: 'io.rabby', icon: '/wallets/rabby.png' },
  ];
  assert.equal(displayOwnerWalletMeta(readOwnerWalletMeta(mem), wallets).name, 'Rabby Wallet');
  assert.equal(displayOwnerWalletMeta(null, wallets).name, 'Connected wallet');
  persistOwnerWalletMeta({ name: 'Rabby Wallet', icon: 'data:image/png;base64,AAAA' }, mem);
  assert.equal(readOwnerWalletMeta(mem).icon, '');
});

test('subscribers receive later EIP-6963 wallets', () => {
  resetInjectedWalletDiscoveryForTests();
  const win = fakeWindow(undefined);
  const seen = [];
  const stop = subscribeInjectedWallets((list) => seen.push(list.length), win);
  win.dispatchEvent({
    type: 'eip6963:announceProvider',
    detail: { info: { rdns: 'io.metamask', name: 'MetaMask', uuid: 'mm' }, provider: {} },
  });
  assert.ok(seen.includes(1));
  stop();
});
