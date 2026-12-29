const RDNS_TO_ID = {
  'io.metamask': 'metamask',
  'io.metamask.flask': 'metamask',
  'io.rabby': 'rabby',
  'com.coinbase.wallet': 'coinbase',
  'com.brave.wallet': 'brave',
  'com.trustwallet.app': 'trust',
  'me.rainbow': 'rainbow',
};

const FALLBACK_ICONS = {
  metamask: '/wallets/metamask.png',
  rabby: '/wallets/rabby.png',
  coinbase: '/wallets/coinbase.png',
  brave: '/wallets/brave.svg',
  trust: '/wallets/trust.svg',
  rainbow: '/wallets/rainbow.png',
  browser: '',
};

let announced = new Map();
let started = false;
const listeners = new Set();

function winOf(win) {
  if (win) return win;
  return typeof window !== 'undefined' ? window : undefined;
}

function idFromFlags(ethereum) {
  if (!ethereum) return 'browser';
  if (ethereum.isRabby) return 'rabby';
  if (ethereum.isBraveWallet) return 'brave';
  if (ethereum.isCoinbaseWallet) return 'coinbase';
  if (ethereum.isMetaMask) return 'metamask';
  return 'browser';
}

function nameFromId(id) {
  return ({
    metamask: 'MetaMask',
    rabby: 'Rabby',
    coinbase: 'Coinbase Wallet',
    brave: 'Brave Wallet',
    trust: 'Trust Wallet',
    rainbow: 'Rainbow',
    browser: 'Browser wallet',
  })[id] || 'Browser wallet';
}

function normalizeWallet({ info, provider, fallbackEthereum } = {}) {
  const rdns = String(info?.rdns || '');
  const id = RDNS_TO_ID[rdns.toLowerCase()] || idFromFlags(fallbackEthereum || provider);
  const name = String(info?.name || nameFromId(id));
  const icon = String(info?.icon || FALLBACK_ICONS[id] || '');
  const uuid = String(info?.uuid || rdns || id);
  return {
    id,
    name,
    rdns: rdns || id,
    uuid,
    icon,
    provider,
    detected: true,
  };
}

function notify() {
  const list = listInjectedWallets();
  for (const fn of listeners) {
    try { fn(list); } catch { /* listener errors must not break discovery */ }
  }
}

function onAnnounce(event) {
  const detail = event?.detail;
  const info = detail?.info;
  const provider = detail?.provider;
  if (!info?.rdns || !provider) return;
  announced.set(String(info.rdns), { info, provider });
  notify();
}

export function startInjectedWalletDiscovery(win) {
  const w = winOf(win);
  if (!w || started || typeof w.addEventListener !== 'function') return;
  started = true;
  w.addEventListener('eip6963:announceProvider', onAnnounce);
  try {
    w.dispatchEvent(new Event('eip6963:requestProvider'));
  } catch {
    /* some test windows have no EventTarget dispatch */
  }
}

export function resetInjectedWalletDiscoveryForTests() {
  announced = new Map();
  started = false;
  listeners.clear();
  resetInjectedProviderMuxForTests();
}

export function subscribeInjectedWallets(fn, win) {
  startInjectedWalletDiscovery(win);
  listeners.add(fn);
  try { fn(listInjectedWallets(win)); } catch { /* ignore */ }
  return () => listeners.delete(fn);
}

export function listInjectedWallets(win) {
  const w = winOf(win);
  if (w) startInjectedWalletDiscovery(w);
  const out = [];
  const seen = new Set();
  for (const entry of announced.values()) {
    const wallet = normalizeWallet(entry);
    const key = (wallet.rdns || wallet.uuid).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(wallet);
  }
  if (out.length) return out;
  const ethereum = w?.ethereum;
  if (ethereum) return [normalizeWallet({ provider: ethereum, fallbackEthereum: ethereum })];
  return [];
}

export function resolveInjectedWallet(target, win) {
  const list = listInjectedWallets(win);
  if (target?.provider) {
    return normalizeWallet({
      info: {
        rdns: target.rdns,
        name: target.name,
        icon: target.icon,
        uuid: target.uuid,
      },
      provider: target.provider,
      fallbackEthereum: target.provider,
    });
  }
  if (target == null || target === '') return list[0] || null;
  const key = String(target.rdns || target.id || target).toLowerCase();
  return list.find((w) => w.rdns.toLowerCase() === key || w.id === key || w.uuid.toLowerCase() === key) || null;
}

export function decorateInjectedConnectError(err) {
  const code = err?.code;
  const message = String(err?.shortMessage || err?.message || '');
  if (code === 'CONNECT_CANCELLED' || /connect(?:ion)? cancelled/i.test(message)) {
    const next = new Error('Connection cancelled.');
    next.code = 'CONNECT_CANCELLED';
    return next;
  }
  if (code === 4001 || /user rejected|denied account|rejected the request|user denied/i.test(message)) {
    const next = new Error('You rejected the connection in your wallet.');
    next.code = 'CONNECT_REJECTED';
    return next;
  }
  if (code === -32002 || /already processing|request already pending|already pending/i.test(message)) {
    const next = new Error('A connection request is already waiting in your wallet. Open the extension, then approve or reject it.');
    next.code = 'CONNECT_PENDING';
    return next;
  }
  if (code === 'NO_INJECTED' || /no browser wallet|not detected|install metamask/i.test(message)) {
    const next = new Error('No browser wallet detected. Please install MetaMask or use WalletConnect.');
    next.code = 'NO_INJECTED';
    return next;
  }
  return err instanceof Error ? err : new Error(message || 'Connection failed or rejected.');
}

export async function requestInjectedAccounts(wallet, { signal } = {}) {
  const provider = wallet?.provider;
  if (!provider || typeof provider.request !== 'function') {
    throw decorateInjectedConnectError({ code: 'NO_INJECTED' });
  }
  try {
    const accounts = await provider.request({ method: 'eth_requestAccounts' });
    if (signal?.aborted) throw decorateInjectedConnectError({ code: 'CONNECT_CANCELLED' });
    return accounts;
  } catch (err) {
    if (signal?.aborted) throw decorateInjectedConnectError({ code: 'CONNECT_CANCELLED' });
    throw decorateInjectedConnectError(err);
  }
}

const EIP1193_EVENTS = ['accountsChanged', 'chainChanged', 'disconnect', 'connect', 'message'];

export function createInjectedProviderMux() {
  const listeners = new Map();
  const bound = new Map();
  let source = null;

  function emit(event, ...args) {
    for (const fn of listeners.get(event) || []) {
      try { fn(...args); } catch { /* listener errors must not break the mux */ }
    }
  }

  function unbind() {
    if (!source) {
      bound.clear();
      return;
    }
    for (const [event, handler] of bound) {
      try {
        if (typeof source.removeListener === 'function') source.removeListener(event, handler);
        else if (typeof source.off === 'function') source.off(event, handler);
        else if (typeof source.removeEventListener === 'function') source.removeEventListener(event, handler);
      } catch {
        /* some providers throw on unknown events */
      }
    }
    bound.clear();
  }

  function bind(provider) {
    unbind();
    source = provider || null;
    if (!source) return;
    const subscribe = typeof source.on === 'function' ? source.on.bind(source)
      : typeof source.addListener === 'function' ? source.addListener.bind(source)
      : typeof source.addEventListener === 'function' ? source.addEventListener.bind(source)
      : null;
    if (!subscribe) return;
    for (const event of EIP1193_EVENTS) {
      const handler = (...args) => emit(event, ...args);
      bound.set(event, handler);
      try { subscribe(event, handler); } catch { /* ignore unsupported events */ }
    }
  }

  return {
    get source() { return source; },
    setSource(provider) { bind(provider); },
    emit,
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
    },
    addListener(event, fn) { this.on(event, fn); },
    removeListener(event, fn) { listeners.get(event)?.delete(fn); },
    off(event, fn) { this.removeListener(event, fn); },
    request(args) {
      if (silentAccounts) {
        const method = args?.method;
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') {
          return Promise.resolve(Array.isArray(silentAccounts) ? silentAccounts : []);
        }
        if (method === 'wallet_requestPermissions') {
          return Promise.resolve([{ parentCapability: 'eth_accounts' }]);
        }
      }
      if (!source || typeof source.request !== 'function') {
        return Promise.reject(decorateInjectedConnectError({ code: 'NO_INJECTED' }));
      }
      return source.request(args);
    },
  };
}

let sharedMux = null;

export function getSharedInjectedProviderMux() {
  if (!sharedMux) sharedMux = createInjectedProviderMux();
  return sharedMux;
}

export function resetInjectedProviderMuxForTests() {
  sharedMux = createInjectedProviderMux();
}

export const LAST_INJECTED_STORAGE_KEY = 'quantumsafe_last_injected';
export const OWNER_WALLET_META_KEY = 'quantumsafe_owner_wallet_meta';

function compactWalletIcon(icon) {
  const value = String(icon || '');
  if (!value || value.startsWith('data:') || value.length > 400) return '';
  return value;
}

function compactWalletMeta(wallet) {
  if (!wallet) return null;
  return {
    rdns: wallet.rdns || '',
    id: wallet.id || '',
    name: wallet.name || '',
    icon: compactWalletIcon(wallet.icon),
    uuid: wallet.uuid || '',
    kind: wallet.kind || '',
  };
}

let silentAccounts = null;

function storageOf(storage) {
  if (storage) return storage;
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function persistLastInjectedWallet(wallet, storage) {
  const s = storageOf(storage);
  if (!s || !wallet) return;
  try {
    s.setItem(LAST_INJECTED_STORAGE_KEY, JSON.stringify(compactWalletMeta(wallet)));
  } catch {
    /* quota / private mode */
  }
  if (wallet.provider) getSharedInjectedProviderMux().setSource(wallet.provider);
}

export function readLastInjectedWallet(storage) {
  const s = storageOf(storage);
  if (!s) return null;
  try {
    const raw = s.getItem(LAST_INJECTED_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function persistOwnerWalletMeta(wallet, storage) {
  const s = storageOf(storage);
  if (!s || !wallet) return;
  try {
    s.setItem(OWNER_WALLET_META_KEY, JSON.stringify(compactWalletMeta(wallet)));
  } catch {
    /* quota / private mode */
  }
}

export function readOwnerWalletMeta(storage) {
  const s = storageOf(storage);
  if (!s) return null;
  try {
    const raw = s.getItem(OWNER_WALLET_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function displayOwnerWalletMeta(remembered, wallets) {
  const list = Array.isArray(wallets) ? wallets : [];
  const key = (v) => String(v || '').toLowerCase();
  const match = remembered
    ? list.find((w) =>
      (remembered.rdns && w.rdns && key(w.rdns) === key(remembered.rdns))
      || (remembered.id && w.id && key(w.id) === key(remembered.id))
      || (remembered.uuid && w.uuid && key(w.uuid) === key(remembered.uuid)))
    : null;
  const name = match?.name || remembered?.name;
  const icon = match?.icon || remembered?.icon;
  const id = match?.id || remembered?.id;
  if (name || icon || id) {
    return {
      ...(remembered || {}),
      ...(match || {}),
      name: name || 'Connected wallet',
      icon: icon || '',
      id: id || '',
    };
  }
  return { name: 'Connected wallet' };
}

export function beginSilentInjectedConnect(accounts) {
  silentAccounts = Array.isArray(accounts) ? accounts : [];
}

export function endSilentInjectedConnect() {
  silentAccounts = null;
}

export function wrapProviderForSilentConnect(provider, accounts) {
  const list = Array.isArray(accounts) ? accounts : [];
  if (!provider) return provider;
  return new Proxy(provider, {
    get(target, prop, receiver) {
      if (prop === 'request') {
        return (args) => {
          // Wagmi may keep this proxy after connect. Intercept only while the
          // handshake flag is set so later eth_accounts / revoke hit the real provider.
          if (silentAccounts) {
            const method = args?.method;
            const captured = Array.isArray(silentAccounts) ? silentAccounts : list;
            if (method === 'eth_requestAccounts' || method === 'eth_accounts') {
              return Promise.resolve(captured);
            }
            if (method === 'wallet_requestPermissions') {
              return Promise.resolve([{ parentCapability: 'eth_accounts' }]);
            }
          }
          return target.request(args);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export function getInjectedConnectorTarget(win, storage) {
  const last = readLastInjectedWallet(storage);
  const selected = (last && resolveInjectedWallet(last, win)) || listInjectedWallets(win)[0];
  const mux = getSharedInjectedProviderMux();
  if (selected?.provider && mux.source !== selected.provider) mux.setSource(selected.provider);
  return {
    id: 'injected',
    name: selected?.name || 'Browser wallet',
    provider: mux,
  };
}

/**
 * One user-facing request: eth_requestAccounts on the clicked provider.
 * Wagmi connect then reads already-authorized accounts (no second popup).
 */
export async function connectSelectedInjectedWallet({
  target,
  win,
  connectWagmi,
  signal,
  isCurrent = () => true,
} = {}) {
  startInjectedWalletDiscovery(win);
  const wallet = resolveInjectedWallet(target, win);
  if (!wallet?.provider) {
    throw decorateInjectedConnectError({ code: 'NO_INJECTED' });
  }
  persistLastInjectedWallet(wallet);
  const mux = getSharedInjectedProviderMux();
  mux.setSource(wallet.provider);
  const accounts = await requestInjectedAccounts(wallet, { signal });
  if (signal?.aborted || !isCurrent()) {
    throw decorateInjectedConnectError({ code: 'CONNECT_CANCELLED' });
  }
  beginSilentInjectedConnect(accounts);
  try {
    let result;
    try {
      result = await connectWagmi({ wallet, accounts });
    } catch (connectErr) {
      if (signal?.aborted || !isCurrent()) {
        throw decorateInjectedConnectError({ code: 'CONNECT_CANCELLED' });
      }
      const msg = String(connectErr?.shortMessage || connectErr?.message || '');
      if (/already connected/i.test(msg)) {
        result = { accounts };
      } else {
        throw decorateInjectedConnectError(connectErr);
      }
    }
    if (signal?.aborted || !isCurrent()) {
      throw decorateInjectedConnectError({ code: 'CONNECT_CANCELLED' });
    }
    mux.setSource(wallet.provider);
    mux.emit('accountsChanged', accounts || []);
    return result || { accounts };
  } finally {
    endSilentInjectedConnect();
  }
}
