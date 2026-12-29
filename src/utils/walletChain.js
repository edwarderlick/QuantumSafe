import { isChainEnabled } from '../contracts/addresses.js';

const NAMED_CHAINS = {
  1: 'Ethereum Mainnet',
  10: 'Optimism',
  56: 'BNB Smart Chain',
  137: 'Polygon',
  8453: 'Base',
  42161: 'Arbitrum One',
  11155111: 'Sepolia',
  19480: 'QMS Testnet',
  84532: 'Base Sepolia',
  421614: 'Arbitrum Sepolia',
};

export function parseHexChainId(value) {
  if (value == null || value === '') return 0;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.trunc(value);
  const raw = String(value).trim();
  if (!raw) return 0;
  try {
    const n = raw.startsWith('0x') || raw.startsWith('0X') ? Number.parseInt(raw, 16) : Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function walletNetworkLabel(chainId) {
  const id = Number(chainId);
  if (!Number.isFinite(id) || id <= 0) return 'an unknown network';
  return NAMED_CHAINS[id] || `chain ${id}`;
}

/**
 * Wagmi useChainId() only returns configured chains. On Ethereum Mainnet it
 * keeps the previous/default id, so isCorrectChain would stay true.
 * Prefer useAccount().chainId, then the connected provider's eth_chainId.
 */
export function resolveWalletChainId({
  isConnected = false,
  accountChainId,
  providerChainId,
  configuredChainId,
} = {}) {
  const account = parseHexChainId(accountChainId);
  if (account) return account;
  const provider = parseHexChainId(providerChainId);
  if (provider) return provider;
  if (!isConnected) return parseHexChainId(configuredChainId);
  return 0;
}

export function walletIsOnEnabledChain({ isConnected = false, walletChainId } = {}) {
  if (!isConnected) return false;
  return isChainEnabled(walletChainId);
}

export function shouldDropStaleConnect({
  connectedThisAttempt = false,
  attemptEpoch = 0,
  currentEpoch = 0,
  connectingEpoch = 0,
  lastSuccessfulEpoch = 0,
} = {}) {
  if (!connectedThisAttempt) return false;
  if (attemptEpoch === currentEpoch) return false;
  if (lastSuccessfulEpoch > attemptEpoch) return false;
  if (connectingEpoch > attemptEpoch) return false;
  return true;
}
