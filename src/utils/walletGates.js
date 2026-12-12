/** Routes that need a live ERC-4337 smart account on the active chain. */
export const LIVE_ACCOUNT_PATHS = new Set([
  '/send-transfer',
  '/send',
  '/validator-switch',
  '/switch-validator',
  '/security',
]);

export function pathNameOf(target) {
  if (!target || typeof target !== 'string') return '';
  if (target.startsWith('http') || target.startsWith('/#')) return target;
  return target.split('?')[0].split('#')[0];
}

/**
 * Keep setup order: connect → create account → send / validator switch.
 * External links and in-page hashes pass through.
 */
export function guardAppPath(target, { isConnected, isAccountDeployed } = {}) {
  if (!target || typeof target !== 'string') return target;
  if (target.startsWith('http') || target.startsWith('/#')) return target;
  const pathname = pathNameOf(target);
  if (!LIVE_ACCOUNT_PATHS.has(pathname)) return target;
  if (!isConnected) return '/connect-wallet';
  if (!isAccountDeployed) return '/create-account';
  return target;
}
