/**
 * QuantumSafe deployed contracts, keyed by chain.
 * QMS Testnet (19480) is the default flagship network.
 */

export const QMS_CHAIN_ID = 19480;
export const BASE_SEPOLIA_CHAIN_ID = 84532;
export const ARBITRUM_SEPOLIA_CHAIN_ID = 421614;
export const DEFAULT_CHAIN_ID = QMS_CHAIN_ID;

export const CHAINS_CONFIG = {
  [QMS_CHAIN_ID]: {
    chainId: QMS_CHAIN_ID,
    name: 'QMS Testnet',
    shortName: 'QMS',
    symbol: 'QMS',
    rpcUrl: 'https://rpc.testnet.qms.finance',
    explorerUrl: 'https://testnet.qmsscan.io',
    explorerName: 'QMSScan',
    faucetUrl: 'https://faucet.testnet.qms.finance',
    explorerApiUrl: 'https://testnet.qmsscan.io/api',
    logo: '/chains/qms.png?v=2',
    isPrimary: true,
    contracts: {
      entryPoint: '0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152',
      ecdsaValidator: '0x932Dc77d98010cef34eAA1d3C2A222047E6A1E65',
      hashBasedValidator: '0x454ad7dc725C645A6F1b78059B5335b6Fe5c42Ba',
      basicPaymaster: '0xE97408a04D91cc9502D79577b6113c384f9AE606',
      accountFactory: '0x95c9666200751695fDa00db6D41e22565464244C',
      sampleAccount: '0xd43Fb85A98F88F805affe27f31330FF5B0E6A6b4',
    },
  },
  [BASE_SEPOLIA_CHAIN_ID]: {
    chainId: BASE_SEPOLIA_CHAIN_ID,
    name: 'Base Sepolia',
    shortName: 'Base',
    symbol: 'ETH',
    rpcUrl: 'https://sepolia.base.org',
    explorerUrl: 'https://sepolia.basescan.org',
    explorerName: 'BaseScan',
    faucetUrl: 'https://www.alchemy.com/faucets/base-sepolia',
    explorerApiUrl: 'https://base-sepolia.blockscout.com/api',
    logo: '/chains/base.png?v=2',
    isPrimary: false,
    contracts: {
      entryPoint: '0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152',
      ecdsaValidator: '0x932Dc77d98010cef34eAA1d3C2A222047E6A1E65',
      hashBasedValidator: '0x454ad7dc725C645A6F1b78059B5335b6Fe5c42Ba',
      basicPaymaster: '0xE97408a04D91cc9502D79577b6113c384f9AE606',
      accountFactory: '0x95c9666200751695fDa00db6D41e22565464244C',
      sampleAccount: '0xd43Fb85A98F88F805affe27f31330FF5B0E6A6b4',
    },
  },
  [ARBITRUM_SEPOLIA_CHAIN_ID]: {
    chainId: ARBITRUM_SEPOLIA_CHAIN_ID,
    name: 'Arbitrum Sepolia',
    shortName: 'Arb',
    symbol: 'ETH',
    rpcUrl: 'https://sepolia-rollup.arbitrum.io/rpc',
    explorerUrl: 'https://sepolia.arbiscan.io',
    explorerName: 'Arbiscan',
    faucetUrl: 'https://www.alchemy.com/faucets/arbitrum-sepolia',
    explorerApiUrl: 'https://arbitrum-sepolia.blockscout.com/api',
    logo: '/chains/arbitrum.png?v=1',
    isPrimary: false,
    contracts: {
      entryPoint: '0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152',
      ecdsaValidator: '0x932Dc77d98010cef34eAA1d3C2A222047E6A1E65',
      hashBasedValidator: '0x454ad7dc725C645A6F1b78059B5335b6Fe5c42Ba',
      basicPaymaster: '0xE97408a04D91cc9502D79577b6113c384f9AE606',
      accountFactory: '0x95c9666200751695fDa00db6D41e22565464244C',
      sampleAccount: '0xd43Fb85A98F88F805affe27f31330FF5B0E6A6b4',
    },
  },
};

export const SUPPORTED_CHAIN_IDS = [QMS_CHAIN_ID, BASE_SEPOLIA_CHAIN_ID, ARBITRUM_SEPOLIA_CHAIN_ID];

export function isSupportedChain(chainId) {
  return SUPPORTED_CHAIN_IDS.includes(Number(chainId));
}

export function getChainConfig(chainId = DEFAULT_CHAIN_ID) {
  const id = Number(chainId);
  return CHAINS_CONFIG[id] || CHAINS_CONFIG[DEFAULT_CHAIN_ID];
}

export function getContractAddresses(chainId = DEFAULT_CHAIN_ID) {
  return getChainConfig(chainId).contracts;
}

/** QMS Testnet aliases — keep existing imports working. */
export const QMS_RPC_URL = CHAINS_CONFIG[QMS_CHAIN_ID].rpcUrl;
export const QMS_EXPLORER_URL = CHAINS_CONFIG[QMS_CHAIN_ID].explorerUrl;
export const QMS_FAUCET_URL = CHAINS_CONFIG[QMS_CHAIN_ID].faucetUrl;
export const CONTRACT_ADDRESSES = CHAINS_CONFIG[QMS_CHAIN_ID].contracts;

export function getExplorerTxUrl(txHash, chainId = DEFAULT_CHAIN_ID) {
  const cfg = getChainConfig(chainId);
  if (!txHash) return cfg.explorerUrl;
  return `${cfg.explorerUrl}/tx/${txHash}`;
}

export function getExplorerAddressUrl(address, chainId = DEFAULT_CHAIN_ID) {
  const cfg = getChainConfig(chainId);
  if (!address) return cfg.explorerUrl;
  return `${cfg.explorerUrl}/address/${address}`;
}
