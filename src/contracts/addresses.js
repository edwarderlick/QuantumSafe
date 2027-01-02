/**
 * QuantumSafe deployed contracts, keyed by chain.
 * QMS Testnet (19480) is the default flagship network.
 *
 * QMS defaults to v3. Operational v2 accounts keep their original signing suite.
 * L2 deployments remain unchanged and disabled. PREVIOUS_GENERATION_CATALOG
 * retains operational v2 and older rescue-only suites without changing their addresses.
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
    hashBasedValidatorDeployBlock: 247157,
    logo: '/chains/qms.png?v=2',
    isPrimary: true,
    enabled: true,
    comingSoon: false,
    contracts: {
      entryPoint: '0x80b02dfad89fbf69b69c4ffcccf218a3aaad7396',
      senderCreator: '0x6947a23c13d6f0222dd5277c724cfbfedebc1b22',
      ecdsaValidator: '0x69e001645d57da9e8422c90ac2041bd70cacce5a',
      hashBasedValidator: '0xe9fc870d131421e9f32d3cb48bbc397b73f07c65',
      hybridValidator: '0x35b2ff179177934c2734b5e2f42f0238d0260044',
      // QMS Testnet deployment and runtime verification: ML-DSA-REPORT.md.
      mlDsaValidator: '0x576c1cfE3a05BDD6c8b4e788fB3Ed22d19c3B2d7',
      hybridMlDsaValidator: '0x6214ae9781b769f908162B5Bcc014d57EE6Dea01',
      basicPaymaster: '0x4a24c2f1e1bda0f767898749747bdd0c82f15413',
      accountFactory: '0x0f3df29caa2ceb10f3c5e078962339b0c053ec17',
      factoryDeployBlock: 247162,
      sampleAccount: null,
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
    hashBasedValidatorDeployBlock: 73351474,
    logo: '/chains/base.png?v=2',
    isPrimary: false,
    enabled: false,
    comingSoon: true,
    contracts: {
      entryPoint: '0x6960D44539cb600D780D2C08199CE13809F31610',
      senderCreator: '0xD7F2FAD4A34b555933E421b4EBF75191bC5E63D2',
      ecdsaValidator: '0xeB9C81c64E093aB6a11Fe2dBd333B8576ee7cDDE',
      hashBasedValidator: '0xB96Adb7541c5d0247A859348b565768595232Df8',
      hybridValidator: null,
      basicPaymaster: '0x0f7a6FFdcb91a37bE61FE82a0915F9D9B066EBAD',
      accountFactory: '0x4DC22AdFc2DCe434025218DEB14C88C01821C7a7',
      sampleAccount: '0x86909dEFBfBcC34D6b85CF3d82d0B63418605F3b',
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
    hashBasedValidatorDeployBlock: 338706432,
    logo: '/chains/arbitrum.png?v=1',
    isPrimary: false,
    enabled: false,
    comingSoon: true,
    contracts: {
      entryPoint: '0x6960D44539cb600D780D2C08199CE13809F31610',
      senderCreator: '0xD7F2FAD4A34b555933E421b4EBF75191bC5E63D2',
      ecdsaValidator: '0xeB9C81c64E093aB6a11Fe2dBd333B8576ee7cDDE',
      hashBasedValidator: '0xB96Adb7541c5d0247A859348b565768595232Df8',
      hybridValidator: null,
      basicPaymaster: '0x0f7a6FFdcb91a37bE61FE82a0915F9D9B066EBAD',
      accountFactory: '0x4DC22AdFc2DCe434025218DEB14C88C01821C7a7',
      sampleAccount: '0x86909dEFBfBcC34D6b85CF3d82d0B63418605F3b',
    },
  },
};

export const SUPPORTED_CHAIN_IDS = [QMS_CHAIN_ID, BASE_SEPOLIA_CHAIN_ID, ARBITRUM_SEPOLIA_CHAIN_ID];
export const ENABLED_CHAIN_IDS = SUPPORTED_CHAIN_IDS.filter((id) => CHAINS_CONFIG[id]?.enabled);

export function isSupportedChain(chainId) {
  return SUPPORTED_CHAIN_IDS.includes(Number(chainId));
}

export function isChainEnabled(chainId) {
  const id = Number(chainId);
  return ENABLED_CHAIN_IDS.includes(id);
}

export function getChainConfig(chainId = DEFAULT_CHAIN_ID) {
  const id = Number(chainId);
  return CHAINS_CONFIG[id] || CHAINS_CONFIG[DEFAULT_CHAIN_ID];
}

export function getContractAddresses(chainId = DEFAULT_CHAIN_ID) {
  return getChainConfig(chainId).contracts;
}

function sameAddr(a, b) {
  return !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();
}

/**
 * First live deploy (before Finding 1 / 4). Same CREATE2 on QMS, Base Sepolia, and Arbitrum Sepolia.
 * Rescue only — do not send new UserOps here. No paymaster; the old account pays gas.
 */
export const LEGACY_ENTRY_POINT = '0x238fcCE01e9dC3279C0b0868fCfb2cA3e1Ed2152';

export const FIRST_GENERATION_CONTRACTS = {
  entryPoint: LEGACY_ENTRY_POINT,
  ecdsaValidator: '0x932Dc77d98010cef34eAA1d3C2A222047E6A1E65',
  hashBasedValidator: '0x454ad7dc725C645A6F1b78059B5335b6Fe5c42Ba',
  basicPaymaster: '0xE97408a04D91cc9502D79577b6113c384f9AE606',
  accountFactory: '0x95c9666200751695fDa00db6D41e22565464244C',
  sampleAccount: '0xd43Fb85A98F88F805affe27f31330FF5B0E6A6b4',
};

/** @deprecated Use FIRST_GENERATION_CONTRACTS or getPreviousGenerations(chainId). */
export const LEGACY_CONTRACTS = FIRST_GENERATION_CONTRACTS;

/**
 * Finding 1 / 4 deploy. Leave this catalog as-is so rescue still knows these EntryPoints.
 */
export const FINDING_1_4_GENERATION = {
  [QMS_CHAIN_ID]: {
    entryPoint: '0xB284D272fCF50BC9CEDe0dCEA41bB7FD95298608',
    senderCreator: '0x61BE470494D257eb6f4e25097153BE16335eB7ee',
    ecdsaValidator: '0xeF75c3e037d29A384b656fcD5558ee61379f2971',
    hashBasedValidator: '0x0ecfEf1baFDE2aDD35Eb64a753daa78d1CfE73D7',
    basicPaymaster: '0x6a0DaD332E9d847D6742550B3fb11903770EeA5e',
    accountFactory: '0x5f3DbAa1D284A27a14E87Fe3F421286059Abda0C',
    sampleAccount: '0xB31A725726f5aA20A26015935B201bE2aAF6900F',
  },
  [BASE_SEPOLIA_CHAIN_ID]: {
    entryPoint: '0xa2728183e0124772Fd80A2D2a0BC3Fc53eDFe779',
    senderCreator: '0x9521E19ccA0cD52f71D2F2b227EF739062eFEFAb',
    ecdsaValidator: '0x8Bb9df90217b4ec02d395333c8185385ADEa3b9C',
    hashBasedValidator: '0x2F1fb0fd90950FdB120542F7c5b5eB702632b889',
    basicPaymaster: '0xeF75c3e037d29A384b656fcD5558ee61379f2971',
    accountFactory: '0xB284D272fCF50BC9CEDe0dCEA41bB7FD95298608',
    sampleAccount: '0x1EA364943505233b9291c6f2dEf31BbA4C639cdf',
  },
  [ARBITRUM_SEPOLIA_CHAIN_ID]: {
    entryPoint: '0xa2728183e0124772Fd80A2D2a0BC3Fc53eDFe779',
    senderCreator: '0x9521E19ccA0cD52f71D2F2b227EF739062eFEFAb',
    ecdsaValidator: '0x8Bb9df90217b4ec02d395333c8185385ADEa3b9C',
    hashBasedValidator: '0x2F1fb0fd90950FdB120542F7c5b5eB702632b889',
    basicPaymaster: '0xeF75c3e037d29A384b656fcD5558ee61379f2971',
    accountFactory: '0xB284D272fCF50BC9CEDe0dCEA41bB7FD95298608',
    sampleAccount: '0x1EA364943505233b9291c6f2dEf31BbA4C639cdf',
  },
};

/**
 * Finding 5 / EIP-1271 deploy. Retired on QMS, Base Sepolia, and Arbitrum after the
 * security-fix redeploy. Leave this catalog as-is so rescue still knows these EntryPoints.
 */
export const FINDING_5_GENERATION = {
  [QMS_CHAIN_ID]: {
    entryPoint: '0x27a510a274A7D2ede2A11a6929b60A406d7f326D',
    senderCreator: '0x9a988b128b7AC2Ed9E9160976cCE2894BB60Dd06',
    ecdsaValidator: '0xFD75F719e7d8C7fC3ACc4a54E6d9F10453Dc89b2',
    hashBasedValidator: '0x23b23B34BabD152FB4af9e4e83ebD1Bbc62B02E5',
    basicPaymaster: '0x6960D44539cb600D780D2C08199CE13809F31610',
    accountFactory: '0xBB92204312007d08A1568Ed67AfB877034e9023A',
    sampleAccount: '0x7516e71Ab06084D4e21c76458C4486134738ffe5',
  },
  [BASE_SEPOLIA_CHAIN_ID]: {
    entryPoint: '0x6a0DaD332E9d847D6742550B3fb11903770EeA5e',
    senderCreator: '0x860e511e7E5E68bbFf34B03b0354D62E67F31809',
    ecdsaValidator: '0x41B471c63206047876C168Ae902E202a998De683',
    hashBasedValidator: '0xf5b94636Bd2C8A5A5c035555cEEf7724A8319D22',
    basicPaymaster: '0xFD75F719e7d8C7fC3ACc4a54E6d9F10453Dc89b2',
    accountFactory: '0x27a510a274A7D2ede2A11a6929b60A406d7f326D',
    sampleAccount: '0xE11f6aB6e00ab27fDd8FdeD9E7c730e914503037',
  },
  [ARBITRUM_SEPOLIA_CHAIN_ID]: {
    entryPoint: '0x6a0DaD332E9d847D6742550B3fb11903770EeA5e',
    senderCreator: '0x860e511e7E5E68bbFf34B03b0354D62E67F31809',
    ecdsaValidator: '0x41B471c63206047876C168Ae902E202a998De683',
    hashBasedValidator: '0xf5b94636Bd2C8A5A5c035555cEEf7724A8319D22',
    basicPaymaster: '0xFD75F719e7d8C7fC3ACc4a54E6d9F10453Dc89b2',
    accountFactory: '0x27a510a274A7D2ede2A11a6929b60A406d7f326D',
    sampleAccount: '0xE11f6aB6e00ab27fDd8FdeD9E7c730e914503037',
  },
};

/** Retired QMS v1 security-fix deployment; retained for account sweeps. */
export const RETIRED_QMS_V1_CONTRACTS = {
  entryPoint: '0x4DC22AdFc2DCe434025218DEB14C88C01821C7a7',
  senderCreator: '0x24dbF1A9ccf3CB4F1C4ECA6B29260B1E63a4387a',
  ecdsaValidator: '0x0f7a6FFdcb91a37bE61FE82a0915F9D9B066EBAD',
  hashBasedValidator: '0x8A7f64a8f3a9D78B06f1359bf1Bc43504FFB4Ad9',
  hybridValidator: null,
  basicPaymaster: '0xbE1fdA73Da8938b06f490EB208c80C82e000cAB2',
  accountFactory: '0x04c55d9EaB127210B284D278449f45510776E35b',
  sampleAccount: '0x764f31dFb1fDF2e8984a121c8ffF17dE6e3C3FDb',
};

export const QMS_V2_CONTRACTS = {
  id: 'qms-v2', name: 'QuantumSafe v2', protocolVersion: 2, operational: true, factoryDeployBlock: 182588,

      entryPoint: '0x03afbAee23525d3eC11790912ef3C05f41DB7fae',
      senderCreator: '0xA41aBE550085d5fA6FC45786F5151B4733bD6e27',
      ecdsaValidator: '0xF8A81767e52DFdBfA96F2e89628b6068a7996567',
      hashBasedValidator: '0x4540148D88a1D7dB5811824b05d4d10132bf406D',
      hybridValidator: import.meta.env?.VITE_QMS_HYBRID_VALIDATOR || '0xB24f55907aa5A43e772B1Ea0d3955c802767adE5',
      basicPaymaster: '0x027985143467e4B5b9A5F808E98Dea80c14eA5d0',
      accountFactory: '0x251E9521bE6B4A42A8F424a0778e13f85FE9FB1E',
      sampleAccount: '0xDffd04eD14cB4BAa7AF653a7dCED05615cE03af3',

};

export const PREVIOUS_GENERATION_CATALOG = {
  [QMS_CHAIN_ID]: [
    QMS_V2_CONTRACTS,
    FIRST_GENERATION_CONTRACTS,
    FINDING_1_4_GENERATION[QMS_CHAIN_ID],
    FINDING_5_GENERATION[QMS_CHAIN_ID],
    RETIRED_QMS_V1_CONTRACTS,
  ],
  [BASE_SEPOLIA_CHAIN_ID]: [
    FIRST_GENERATION_CONTRACTS,
    FINDING_1_4_GENERATION[BASE_SEPOLIA_CHAIN_ID],
    FINDING_5_GENERATION[BASE_SEPOLIA_CHAIN_ID],
  ],
  [ARBITRUM_SEPOLIA_CHAIN_ID]: [
    FIRST_GENERATION_CONTRACTS,
    FINDING_1_4_GENERATION[ARBITRUM_SEPOLIA_CHAIN_ID],
    FINDING_5_GENERATION[ARBITRUM_SEPOLIA_CHAIN_ID],
  ],
};

export function getLegacyContractAddresses() {
  return FIRST_GENERATION_CONTRACTS;
}

/** Retired generations for this chain (catalog entries whose EntryPoint is not CHAINS_CONFIG). */
export function getPreviousGenerations(chainId = DEFAULT_CHAIN_ID) {
  const id = Number(chainId);
  const catalog = PREVIOUS_GENERATION_CATALOG[id] || [];
  const currentEp = getContractAddresses(id).entryPoint;
  return catalog.filter((g) => !sameAddr(g.entryPoint, currentEp));
}

export function lookupPreviousGeneration(entryPoint, chainId = DEFAULT_CHAIN_ID) {
  if (!entryPoint) return null;
  const catalog = PREVIOUS_GENERATION_CATALOG[Number(chainId)] || [];
  return catalog.find((g) => sameAddr(g.entryPoint, entryPoint)) || null;
}

/** Match a retired EntryPoint. Returns null while that EntryPoint is still CHAINS_CONFIG. */
export function getPreviousGenerationByEntryPoint(entryPoint, chainId = DEFAULT_CHAIN_ID) {
  const hit = lookupPreviousGeneration(entryPoint, chainId);
  if (!hit) return null;
  if (sameAddr(hit.entryPoint, getContractAddresses(chainId).entryPoint)) return null;
  return hit;
}

export function isKnownHashValidator(validator, chainId = DEFAULT_CHAIN_ID) {
  if (!validator) return false;
  if (sameAddr(validator, getContractAddresses(chainId).hashBasedValidator)) return true;
  const catalog = PREVIOUS_GENERATION_CATALOG[Number(chainId)] || [];
  return catalog.some((g) => sameAddr(validator, g.hashBasedValidator));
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

/** Immutable EntryPoint determines the signature protocol, never the current default. */
export function generationForEntryPoint(chainId, entryPoint) {
  if (sameAddr(entryPoint, getContractAddresses(chainId).entryPoint)) return { ...getContractAddresses(chainId), protocolVersion: Number(chainId) === QMS_CHAIN_ID ? 3 : 1, operational: true };
  return getPreviousGenerationByEntryPoint(entryPoint, chainId) || null;
}
export function operationalEntryPoint(chainId, entryPoint) { return generationForEntryPoint(chainId, entryPoint)?.operational === true; }
export function generationForValidator(chainId, validator) {
  const suites = [generationForEntryPoint(chainId, getContractAddresses(chainId).entryPoint), ...getPreviousGenerations(chainId)];
  return suites.find(g => ['ecdsaValidator','hashBasedValidator','hybridValidator','mlDsaValidator','hybridMlDsaValidator'].some(k => sameAddr(g[k],validator))) || null;
}
