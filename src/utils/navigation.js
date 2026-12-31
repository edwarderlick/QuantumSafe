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
import { cleanWalletUrl } from './walletRoutes.js';

export const CREATE_ACCOUNT_FORM_ID = 'create-account-form';
export const WALLET_APP_PATH = '/dashboard';

/** Resolve landing links and legacy bookmarks to the public wallet routes. */
export function walletAppUrl(target = '/dashboard') {
  return cleanWalletUrl(target);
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

