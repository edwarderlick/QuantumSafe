// Public routes are independent of the generated HTML entry served by Vite/Vercel.
export const WALLET_PATHS = Object.freeze({
  home: '/dashboard', swap: '/swap', send: '/send', batch: '/send?mode=batch',
  bridge: '/bridge', activity: '/activity', security: '/security', settings: '/settings',
});
const aliases = {
  '/wallet': 'home', '/wallet.html': 'home', '/dashboard': 'home',
  '/swap': 'swap', '/send': 'send', '/send-transfer': 'send', '/bridge': 'bridge',
  '/history': 'activity', '/activity': 'activity', '/validator-switch': 'security',
  '/switch-validator': 'security', '/security': 'security', '/settings': 'settings',
};
export function readWalletRoute(location) {
  const hash = String(location.hash || '').slice(1);
  if (Object.hasOwn(WALLET_PATHS, hash)) return hash;
  const path = String(location.pathname || '').toLowerCase().replace(/\/$/, '');
  const route = aliases[path] || 'home';
  return route === 'send' && new URLSearchParams(location.search).get('mode') === 'batch' ? 'batch' : route;
}
export function walletRouteUrl(route, search = '') {
  const url = new URL(WALLET_PATHS[route] || WALLET_PATHS.home, 'https://wallet.local');
  const query = new URLSearchParams(search);
  query.delete('mode');
  if (route === 'batch') query.set('mode', 'batch');
  url.searchParams.forEach((value, key) => query.set(key, value));
  return url.pathname + (query.size ? '?' + query.toString() : '');
}
export function cleanWalletUrl(target = '/dashboard') {
  const raw = String(target || '/dashboard');
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/#')) return null;
  const url = new URL(raw, 'https://wallet.local');
  const path = url.pathname.toLowerCase().replace(/\/$/, '');
  if (['/welcome', '/app', '/connect-wallet', '/connect', '/create-account'].includes(path)) {
    url.searchParams.set('setup', path === '/create-account' ? 'create' : 'connect');
    return walletRouteUrl('home', url.search);
  }
  if (!Object.hasOwn(aliases, path)) return null;
  return walletRouteUrl(readWalletRoute(url), url.search);
}
