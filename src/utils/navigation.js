export function setupNavigation(container, navigate) {
  if (!container) return () => {};

  const handleClick = (e) => {
    // Check if clicked element or parent has data-path
    const target = e.target.closest('[data-path]');
    if (target) {
      e.preventDefault();
      const path = target.getAttribute('data-path');
      navigateTo(path, navigate);
      return;
    }

    // Check if hero connect button
    const connectBtn = e.target.closest('#heroConnectBtn');
    if (connectBtn) {
      // open modal if available
      const modal = container.querySelector('#connectModal');
      if (modal) {
        modal.classList.remove('hidden');
        modal.classList.add('flex');
      }
    }
  };

  container.addEventListener('click', handleClick);
  return () => {
    container.removeEventListener('click', handleClick);
  };
}

import { guardAppPath } from './walletGates.js';

export const CREATE_ACCOUNT_FORM_ID = 'create-account-form';
export const WALLET_APP_PATH = '/wallet.html';

const WALLET_HASH_BY_PATH = {
  '/dashboard': 'home',
  '/swap': 'swap',
  '/send-transfer': 'send',
  '/send': 'send',
  '/bridge': 'bridge',
  '/history': 'activity',
  '/activity': 'activity',
  '/validator-switch': 'security',
  '/switch-validator': 'security',
  '/security': 'security',
  '/settings': 'settings',
};

const WALLET_SETUP_PATHS = ['/welcome', '/app', '/connect-wallet', '/connect', '/create-account'];

/** Map an in-app route to wallet.html so landing and nav skip the React redirect flash. */
export function walletAppUrl(target = '/dashboard') {
  if (!target) return WALLET_APP_PATH + '#home';
  const raw = String(target);
  if (raw.startsWith('http') || raw.startsWith('/#')) return null;
  if (raw.startsWith(WALLET_APP_PATH)) return raw;
  let path = raw;
  let search = '';
  let hash = '';
  const hashIdx = raw.indexOf('#');
  if (hashIdx >= 0) {
    hash = raw.slice(hashIdx + 1).replace(/^#/, '');
    path = raw.slice(0, hashIdx);
  }
  const qIdx = path.indexOf('?');
  if (qIdx >= 0) {
    search = path.slice(qIdx + 1);
    path = path.slice(0, qIdx);
  }
  const q = new URLSearchParams(search);
  if (WALLET_SETUP_PATHS.includes(path)) {
    q.set('setup', path === '/create-account' ? 'create' : 'connect');
    const qs = q.toString();
    return WALLET_APP_PATH + (qs ? '?' + qs : '');
  }
  if (!hash) {
    if (path === '/send-transfer' && q.get('mode') === 'batch') hash = 'batch';
    else hash = WALLET_HASH_BY_PATH[path] || '';
  }
  if (!hash) return null;
  return WALLET_APP_PATH + '#' + hash;
}

export function goToWalletApp(target) {
  const app = walletAppUrl(target);
  if (!app) return false;
  window.location.assign(app);
  return true;
}

/** Scroll to the create-account steps, or open that page and land on the form. */
export function goToCreateAccountForm(navigate) {
  const el = document.getElementById(CREATE_ACCOUNT_FORM_ID);
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (typeof el.focus === 'function') el.focus({ preventScroll: true });
    return;
  }
  navigate({ pathname: '/create-account', hash: '#' + CREATE_ACCOUNT_FORM_ID });
}

export function navigateTo(path, navigate, gateState) {
  const gate = (p) => (gateState ? guardAppPath(p, gateState) : p);
  switch (path) {
    case 'landing':
      navigate('/');
      break;
    case 'connect-wallet':
    case 'connect':
      navigate('/connect-wallet');
      break;
    case 'dashboard':
      navigate('/dashboard');
      break;
    case 'create-account':
      navigate('/create-account');
      break;
    case 'validator-switch':
    case 'switch-validator':
      navigate(gate('/validator-switch'));
      break;
    case 'send-transfer':
    case 'send':
      navigate(gate('/send-transfer'));
      break;
    case 'history':
    case 'activity':
      navigate('/history');
      break;
    case 'settings':
      navigate('/settings');
      break;
    default:
      if (path && path.startsWith('/')) {
        navigate(gate(path));
      }
      break;
  }
}

