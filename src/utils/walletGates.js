import { usesWots } from './hybridValidator.js';

/** Routes that need a live ERC-4337 smart account on the active chain. */
export const LIVE_ACCOUNT_PATHS = new Set([
  '/send-transfer',
  '/send',
  '/swap',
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
export function guardAppPath(target, {
  isConnected,
  isAccountDeployed,
  isV2Account,
  needsMigration,
  isFactoryAccountDeployed,
} = {}) {
  if (!target || typeof target !== 'string') return target;
  if (target.startsWith('http') || target.startsWith('/#')) return target;
  const pathname = pathNameOf(target);
  if (!LIVE_ACCOUNT_PATHS.has(pathname)) return target;
  if (!isConnected) return '/connect-wallet';
  if (mustCreateFirst({ isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed })) return '/create-account';
  return target;
}

export function mustCreateFirst({ isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed } = {}) {
  if (!isAccountDeployed) return true;
  if (isV2Account || isFactoryAccountDeployed) return false;
  return Boolean(needsMigration);
}

/** Next incomplete setup step: Connect → Create → Turn on Winternitz OTS → Send. */
export function getNextSetupPath({
  isConnected,
  isAccountDeployed,
  isV2Account,
  activeValidator,
  needsMigration,
  isFactoryAccountDeployed,
} = {}) {
  if (!isConnected) return '/connect-wallet';
  if (mustCreateFirst({ isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed })) return '/create-account';
  if (!usesWots(activeValidator) && !['mldsa','hybrid-mldsa'].includes(activeValidator)) return '/validator-switch';
  return '/send-transfer';
}

export function getNextSetupIndex({
  isConnected,
  isAccountDeployed,
  isV2Account,
  activeValidator,
  needsMigration,
  isFactoryAccountDeployed,
} = {}) {
  if (!isConnected) return 1;
  if (mustCreateFirst({ isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed })) return 2;
  if (!usesWots(activeValidator) && !['mldsa','hybrid-mldsa'].includes(activeValidator)) return 3;
  return 4;
}
