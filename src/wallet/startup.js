import { readWalletRoute, walletRouteUrl } from '../utils/walletRoutes.js';
import { installActionPresentation } from '../utils/actionPresentation.js';

installActionPresentation(document, window);

// Tiny entry: show the server-rendered startup screen before downloading web3.
window.__QS_ROUTES__ = { readWalletRoute, walletRouteUrl };
const screen = document.getElementById('qsStartup');
const status = document.getElementById('qsStartupStatus');
let bridgeSeen = false;
let done = false;
let settle;
let latest;
function reveal() {
  if (done) return;
  done = true;
  clearTimeout(settle);
  clearTimeout(slow);
  clearTimeout(deadline);
  window.removeEventListener('qs:bridge-update', onUpdate);
  document.documentElement.removeAttribute('data-wallet-starting');
  screen?.classList.add('qs-startup-leaving');
  setTimeout(() => { if (screen) screen.hidden = true; }, 200);
}
function onUpdate(event) {
  bridgeSeen = true;
  latest = event.detail;
  clearTimeout(settle);
  const waiting = latest?.isConnecting || latest?.isReconnecting || latest?.isAccountStateLoading || latest?.accountGenerationLoading || latest?.validatorLoading || latest?.keyDataLoading;
  if (status) status.textContent = waiting ? 'Connecting your account. Bringing everything up to date…' : 'Your wallet interface is ready.';
  if (latest?.ready && !waiting) settle = setTimeout(reveal, 300);
}
window.addEventListener('qs:bridge-update', onUpdate);
const slow = setTimeout(() => {
  if (bridgeSeen) reveal(); // Long chain lookups continue in the wallet's discovery UI.
  else if (status) status.textContent = 'Still preparing the interface. This is taking a little longer…';
}, 8000);
const deadline = setTimeout(() => {
  if (bridgeSeen) reveal();
  else fail();
}, 30000);
function fail() {
  if (done) return;
  clearTimeout(slow);clearTimeout(deadline);clearTimeout(settle);
  if (status) status.textContent = 'The wallet interface could not load. Check your connection and try again.';
  const actions = document.getElementById('qsStartupActions');
  if (actions) actions.hidden = false;
  screen?.querySelector('.qs-startup-track')?.setAttribute('hidden', '');
  const retry = document.getElementById('qsStartupRetry');
  if (retry) retry.onclick = () => window.location.reload();
}
// Sequential imports keep the runtime ready before the React bridge publishes.
import('../wallet-runtime.generated.js')
  .then(() => import('../wallet-entry.jsx'))
  .catch(fail);
