import React, { createContext, useContext, useEffect, useMemo, useState, useRef, useCallback } from 'react';
import {
  useAccount,
  useConnect,
  useDisconnect,
  useChainId,
  useSwitchChain,
  useBalance,
  useWalletClient,
} from 'wagmi';
import { formatEther } from 'viem';
import {
  DEFAULT_CHAIN_ID,
  QMS_CHAIN_ID,
  CHAINS_CONFIG,
  getChainConfig,
  getContractAddresses,
  getPreviousGenerationByEntryPoint,
  isKnownHashValidator,
  isSupportedChain,
} from '../contracts/addresses';
import {
  checkIsAccountDeployed,
  deploySmartAccount,
  switchValidator,
  sendTransferUserOp,
  rescueLegacyAccountFunds,
  reseedPQValidatorKey,
  prepareReseedKey,
  prepareNextPqBatch,
  getAvailableWotsLeaves,
  markOnChainWotsBatchInstalled,
  getActiveValidator,
  getAccountEntryPoint,
  predictEcdsaAccountAddress,
  isLegacyBrickedAccount,
  estimateLegacyRescueGasBuffer,
  getPublicClient,
  depositToSmartAccount,
  topUpPaymasterDeposit,
  getPaymasterDeposit,
  getStuckFallbackBalance,
  resolveSmartAccount,
  getNonceOrThrow,
} from '../contracts/accountService';
import { guardAppPath, getNextSetupPath } from '../utils/walletGates';
import { recordActivity } from '../utils/activityLog';
import { getWalletConnectConnector } from '../config/wagmi';
import { formatBalance } from '../utils/format';
import { readLegacyMoved, writeLegacyMoved } from '../utils/legacyMoved';
import SeedVaultDialog from '../components/SeedVaultDialog';
import EcdsaSignExplainDialog from '../components/EcdsaSignExplainDialog';
import { isCanceledByUser } from '../utils/userErrors';
import { listWotsBatches, MAX_WOTS_BATCH } from '../crypto/seedStore';
import {
  readPendingUserOp,
  shouldPrepareAndBackupReseed,
} from '../utils/pendingUserOp.js';
import {
  buildWotsBackup,
  downloadWotsBackup,
  hasBackupConfirmed,
  installWotsLockListeners,
  isWotsUnlocked,
  getSessionPassphrase,
  setSessionPassphrase,
  lockWotsSession,
  markBackupConfirmed,
  migratePlaintextSeeds,
  restoreWotsBackup,
  subscribeWotsSession,
  unlockWotsSession,
} from '../crypto/seedSession';

const WalletContext = createContext(null);

export const GAS_ESTIMATES = {
  ecdsa: {
    gasUnits: '~136,000',
    name: 'ECDSA secp256k1 (Classical EVM)',
    overhead: '1.0× (baseline ERC-4337 UserOp)',
    quantumSafe: false,
    statusLabel: 'CLASSICAL ECDSA (QUANTUM-VULNERABLE)',
  },
  pq: {
    gasUnits: '~466,000',
    name: 'Hash-Based Winternitz OTS (Post-Quantum Guard)',
    overhead: '~3.4× (67 keccak256 hash chains)',
    quantumSafe: true,
    statusLabel: 'POST-QUANTUM Winternitz OTS ACTIVE',
  },
};

function namespacedKey(prefix, address, chainId) {
  return `${prefix}_${Number(chainId)}_${address.toLowerCase()}`;
}

function legacyKey(prefix, address) {
  return `${prefix}_${address.toLowerCase()}`;
}

function readPref(prefix, address, chainId) {
  if (!address) return null;
  const namespaced = localStorage.getItem(namespacedKey(prefix, address, chainId));
  if (namespaced != null) return namespaced;
  if (Number(chainId) === QMS_CHAIN_ID) {
    return localStorage.getItem(legacyKey(prefix, address));
  }
  return null;
}

function writePref(prefix, address, chainId, value) {
  if (!address) return;
  localStorage.setItem(namespacedKey(prefix, address, chainId), value);
  if (Number(chainId) === QMS_CHAIN_ID) {
    localStorage.setItem(legacyKey(prefix, address), value);
  }
}

export function WalletProvider({ children }) {
  const { address, isConnected, status } = useAccount();
  const { connectors, connectAsync, isPending, error: connectError } = useConnect();
  const { disconnect: disconnectWagmi } = useDisconnect();
  const chainId = useChainId();
  const { switchChainAsync } = useSwitchChain();
  const { data: walletClient } = useWalletClient();

  const [isManualConnecting, setIsManualConnecting] = useState(false);
  const [lastError, setLastError] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);

  const [smartAccountAddress, setSmartAccountAddress] = useState('');
  const [isAccountDeployed, setIsAccountDeployed] = useState(false);
  const [activeValidator, setActiveValidator] = useState('ecdsa');
  const [lastTxHash, setLastTxHash] = useState('');
  const [lastUserOpHash, setLastUserOpHash] = useState('');
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [isLegacyBricked, setIsLegacyBricked] = useState(false);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [legacyAccountAddress, setLegacyAccountAddress] = useState('');
  const [factoryPredictedAddress, setFactoryPredictedAddress] = useState('');
  const [accountSalt, setAccountSalt] = useState(0n);
  const [legacyMoved, setLegacyMoved] = useState(null);
  const [legacyDustOnly, setLegacyDustOnly] = useState(false);
  const [legacyRescueBuffer, setLegacyRescueBuffer] = useState(null);
  const [isFactoryAccountDeployed, setIsFactoryAccountDeployed] = useState(false);
  const [isAccountStateLoading, setIsAccountStateLoading] = useState(false);
  const accountStateReadyKeyRef = useRef('');
  const [vaultPrompt, setVaultPrompt] = useState(null);
  const [vaultError, setVaultError] = useState(null);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [wotsUnlocked, setWotsUnlocked] = useState(() => isWotsUnlocked());
  const vaultWaiterRef = useRef(null);
  const [ecdsaExplain, setEcdsaExplain] = useState(null);
  const ecdsaExplainWaiterRef = useRef(null);

  const [signaturesLeft, setSignaturesLeft] = useState(16);
  const [locallyBurnedLeaves, setLocallyBurnedLeaves] = useState(0);
  const [wotsLedgerDamaged, setWotsLedgerDamaged] = useState(false);
  const [keyBatch, setKeyBatch] = useState(1);
  const [paymasterDeposit, setPaymasterDeposit] = useState(null);
  const [stuckFallback, setStuckFallback] = useState(null);

  const isCorrectChain = isSupportedChain(chainId);
  const activeChainId = isCorrectChain ? Number(chainId) : DEFAULT_CHAIN_ID;
  const chainConfig = useMemo(() => getChainConfig(activeChainId), [activeChainId]);
  const contractAddresses = useMemo(() => getContractAddresses(activeChainId), [activeChainId]);
  const nativeSymbol = chainConfig.symbol || 'QMS';

  useEffect(() => {
    if (!address) {
      setPaymasterDeposit(null);
      return undefined;
    }
    let cancelled = false;
    setPaymasterDeposit(null);
    getPaymasterDeposit(activeChainId).then((dep) => {
      if (!cancelled) setPaymasterDeposit(dep);
    });
    return () => {
      cancelled = true;
    };
  }, [activeChainId, address]);

  const { data: balanceData, refetch: refetchBalance } = useBalance({
    address,
    chainId: activeChainId,
    query: { refetchInterval: 15000, refetchIntervalInBackground: false, enabled: !!address },
  });

  const { data: smartAccountBalance, refetch: refetchSmartBalance } = useBalance({
    address: smartAccountAddress || undefined,
    chainId: activeChainId,
    query: { refetchInterval: 15000, refetchIntervalInBackground: false, enabled: !!smartAccountAddress },
  });

  const predictedIsPrimary =
    !!factoryPredictedAddress &&
    !!smartAccountAddress &&
    factoryPredictedAddress.toLowerCase() === smartAccountAddress.toLowerCase();
  const { data: predictedBalanceData, refetch: refetchPredictedBalance } = useBalance({
    address: factoryPredictedAddress || undefined,
    chainId: activeChainId,
    query: {
      refetchInterval: 15000,
      refetchIntervalInBackground: false,
      enabled: !!factoryPredictedAddress && !predictedIsPrimary,
    },
  });

  const { data: legacyBalanceData } = useBalance({
    address: legacyAccountAddress || undefined,
    chainId: activeChainId,
    query: {
      refetchInterval: 15000,
      refetchIntervalInBackground: false,
      enabled: !!legacyAccountAddress,
    },
  });

  const shortAddress = useMemo(() => {
    if (!address) return '';
    return `${address.slice(0, 6)}...${address.slice(-4)}`;
  }, [address]);

  const shortSmartAddress = useMemo(() => {
    if (!smartAccountAddress) return '';
    return `${smartAccountAddress.slice(0, 6)}...${smartAccountAddress.slice(-4)}`;
  }, [smartAccountAddress]);

  const openModal = useCallback(() => setIsModalOpen(true), []);
  const closeModal = useCallback(() => setIsModalOpen(false), []);

  useEffect(() => {
    window.openWalletModal = openModal;
    window.closeWalletModal = closeModal;
    return () => {
      window.openWalletModal = undefined;
      window.closeWalletModal = undefined;
    };
  }, []);

  useEffect(() => subscribeWotsSession((s) => setWotsUnlocked(s.unlocked)), []);

  useEffect(() => installWotsLockListeners(), []);

  useEffect(() => {
    lockWotsSession();
    if (!address) {
      setSmartAccountAddress('');
      setIsAccountDeployed(false);
      setIsLegacyBricked(false);
      setNeedsMigration(false);
      setLegacyAccountAddress('');
      setFactoryPredictedAddress('');
      setLegacyMoved(null);
      setLegacyDustOnly(false);
      setLegacyRescueBuffer(null);
      setIsFactoryAccountDeployed(false);
      setActiveValidator('ecdsa');
      setSignaturesLeft(16);
      setLocallyBurnedLeaves(0);
      setWotsLedgerDamaged(false);
      setStuckFallback(null);
      setIsActionLoading(false);
      setIsAccountStateLoading(false);
      accountStateReadyKeyRef.current = `:${activeChainId}`;
      return;
    }

    let cancelled = false;
    setIsAccountStateLoading(true);
    setAccountSalt(0n);
    setLocallyBurnedLeaves(0);
    setWotsLedgerDamaged(false);
    setNeedsMigration(false);
    setLegacyAccountAddress('');
    setLegacyMoved(null);
    setLegacyDustOnly(false);
    setLegacyRescueBuffer(null);
    setFactoryPredictedAddress('');
    setIsAccountDeployed(false);
    setIsFactoryAccountDeployed(false);
    setIsActionLoading(false);
    setLastError('');
    setLastTxHash('');
    setLastUserOpHash('');
    setStuckFallback(null);

    const initAccountState = async () => {
      setIsAccountStateLoading(true);
      const savedSaltStr = readPref('quantumsafe_salt', address, activeChainId);
      let currentSalt = savedSaltStr !== null ? BigInt(savedSaltStr) : 0n;

      const storedAcct = readPref('quantumsafe_smart_account', address, activeChainId);
      const savedLegacy = readPref('quantumsafe_legacy_account', address, activeChainId);

      const predictedNew = await predictEcdsaAccountAddress(address, 0n, activeChainId);
      if (cancelled) return;
      setFactoryPredictedAddress(predictedNew || '');

      const predictedLive = !!(predictedNew && (await checkIsAccountDeployed(predictedNew, activeChainId)));
      if (cancelled) return;
      const predictedEp = predictedLive ? await getAccountEntryPoint(predictedNew, activeChainId) : null;
      if (cancelled) return;
      const predictedIsCurrent =
        predictedLive &&
        predictedEp &&
        contractAddresses.entryPoint &&
        predictedEp.toLowerCase() === contractAddresses.entryPoint.toLowerCase();

      const storedLive = !!(storedAcct && (await checkIsAccountDeployed(storedAcct, activeChainId)));
      if (cancelled) return;
      const storedEp = storedLive ? await getAccountEntryPoint(storedAcct, activeChainId) : null;
      if (cancelled) return;
      const storedIsLegacy =
        storedLive &&
        storedEp &&
        contractAddresses.entryPoint &&
        storedEp.toLowerCase() !== contractAddresses.entryPoint.toLowerCase();

      const pickLegacy = async (candidate) => {
        if (!candidate) return '';
        if (!(await checkIsAccountDeployed(candidate, activeChainId))) return '';
        const ep = await getAccountEntryPoint(candidate, activeChainId);
        if (
          ep &&
          contractAddresses.entryPoint &&
          ep.toLowerCase() !== contractAddresses.entryPoint.toLowerCase()
        ) {
          return candidate;
        }
        return '';
      };

      let legacyAddr = (await pickLegacy(savedLegacy)) || (await pickLegacy(storedAcct));
      if (cancelled) return;

      if (storedIsLegacy || predictedIsCurrent) {
        currentSalt = 0n;
        setIsLegacyBricked(false);
      } else {
        let resolved = await resolveSmartAccount({
          ownerAddress: address,
          storedAddress: storedAcct,
          salt: currentSalt,
          chainId: activeChainId,
        });
        if (cancelled) return;
        const probe = resolved.address;
        const isBricked = probe ? await isLegacyBrickedAccount(probe, activeChainId) : false;
        if (cancelled) return;
        if (isBricked) {
          console.warn('Legacy unspendable dummy root account detected. Switching to Salt #1...');
          currentSalt = 1n;
          writePref('quantumsafe_salt', address, activeChainId, '1');
          resolved = await resolveSmartAccount({
            ownerAddress: address,
            storedAddress: null,
            salt: currentSalt,
            chainId: activeChainId,
          });
          if (cancelled) return;
          setIsLegacyBricked(true);
        } else {
          setIsLegacyBricked(false);
        }
      }

      if (!storedIsLegacy && !predictedIsCurrent && currentSalt !== 0n) {
        const predictedAtSalt = await predictEcdsaAccountAddress(address, currentSalt, activeChainId);
        if (cancelled) return;
        if (predictedAtSalt) setFactoryPredictedAddress(predictedAtSalt);
      }

      let targetAcct = '';
      let deployed = false;
      if (predictedIsCurrent) {
        targetAcct = predictedNew;
        deployed = true;
        currentSalt = 0n;
        writePref('quantumsafe_smart_account', address, activeChainId, targetAcct);
        writePref('quantumsafe_salt', address, activeChainId, '0');
        if (legacyAddr && legacyAddr.toLowerCase() === targetAcct.toLowerCase()) legacyAddr = '';
        if (legacyAddr) writePref('quantumsafe_legacy_account', address, activeChainId, legacyAddr);
      } else if (storedIsLegacy) {
        targetAcct = storedAcct;
        deployed = true;
        legacyAddr = storedAcct;
        writePref('quantumsafe_legacy_account', address, activeChainId, storedAcct);
      } else {
        const resolved = await resolveSmartAccount({
          ownerAddress: address,
          storedAddress: storedAcct,
          salt: currentSalt,
          chainId: activeChainId,
        });
        if (cancelled) return;
        targetAcct = resolved.address;
        deployed = resolved.deployed || (targetAcct ? await checkIsAccountDeployed(targetAcct, activeChainId) : false);
        if (targetAcct) writePref('quantumsafe_smart_account', address, activeChainId, targetAcct);
      }

      if (!targetAcct) {
        setAccountSalt(currentSalt);
        setSmartAccountAddress('');
        setIsAccountDeployed(false);
        setIsFactoryAccountDeployed(false);
        setActiveValidator('ecdsa');
        setNeedsMigration(false);
        setLegacyAccountAddress('');
        setLegacyMoved(null);
        setLegacyDustOnly(false);
        setLegacyRescueBuffer(null);
        setLocallyBurnedLeaves(0);
        setWotsLedgerDamaged(false);
        return;
      }

      setAccountSalt(currentSalt);
      setSmartAccountAddress(targetAcct);
      setIsAccountDeployed(deployed);
      setLegacyAccountAddress(legacyAddr || '');

      if (deployed) {
        const onChainEp = await getAccountEntryPoint(targetAcct, activeChainId);
        if (cancelled) return;
        const stale =
          onChainEp &&
          contractAddresses.entryPoint &&
          onChainEp.toLowerCase() !== contractAddresses.entryPoint.toLowerCase();

        let showBanner = false;
        let dustOnly = false;
        let movedRec = null;
        if (legacyAddr || stale) {
          const oldAddr = legacyAddr || targetAcct;
          movedRec = readLegacyMoved(address, activeChainId, oldAddr);
          const oldBal = await getPublicClient(activeChainId).getBalance({ address: oldAddr });
          if (cancelled) return;
          const buffer = await estimateLegacyRescueGasBuffer(oldAddr, activeChainId);
          if (cancelled) return;
          dustOnly = oldBal <= buffer;
          showBanner = !(predictedIsCurrent && dustOnly);
          setLegacyRescueBuffer(buffer);
        } else {
          setLegacyRescueBuffer(null);
        }
        setLegacyMoved(movedRec);
        setLegacyDustOnly(dustOnly);
        setNeedsMigration(showBanner);
        if (stale && !legacyAddr) {
          setLegacyAccountAddress(targetAcct);
          writePref('quantumsafe_legacy_account', address, activeChainId, targetAcct);
        }

        const onChainVal = await getActiveValidator(targetAcct, activeChainId);
        if (cancelled) return;
        if (onChainVal) {
          const isPq = isKnownHashValidator(onChainVal, activeChainId);
          setActiveValidator(isPq ? 'pq' : 'ecdsa');
          writePref('quantumsafe_validator', address, activeChainId, isPq ? 'pq' : 'ecdsa');
        }

        const retired = stale ? getPreviousGenerationByEntryPoint(onChainEp, activeChainId) : null;
        const retiredHash = retired?.hashBasedValidator;
        const budget = await getAvailableWotsLeaves(targetAcct, activeChainId, retiredHash);
        if (cancelled) return;
        try {
          await markOnChainWotsBatchInstalled({
            accountAddress: targetAcct,
            ownerAddress: address,
            chainId: activeChainId,
            hashBasedValidator: retiredHash,
          });
        } catch {
          /* installed flag is best-effort */
        }
        if (cancelled) return;
        setSignaturesLeft(budget.remaining);
        setLocallyBurnedLeaves(budget.locallyBurned || 0);
        setWotsLedgerDamaged(!!budget.ledgerDamaged);
      } else {
        setNeedsMigration(false);
        setLegacyAccountAddress('');
        setLegacyMoved(null);
        setLegacyDustOnly(false);
        setLegacyRescueBuffer(null);
        setActiveValidator('ecdsa');
        writePref('quantumsafe_validator', address, activeChainId, 'ecdsa');
        setSignaturesLeft(16);
        setLocallyBurnedLeaves(0);
        setWotsLedgerDamaged(false);
      }

      const savedBatch = readPref('quantumsafe_batch', address, activeChainId);
      setKeyBatch(savedBatch !== null ? parseInt(savedBatch, 10) : 1);

      getStuckFallbackBalance(address, currentSalt, activeChainId).then((stuck) => {
        if (!cancelled) setStuckFallback(stuck);
      });

      const predictedAddr = (await predictEcdsaAccountAddress(address, currentSalt, activeChainId)) || predictedNew;
      if (cancelled) return;
      if (predictedAddr) setFactoryPredictedAddress(predictedAddr);
      if (predictedAddr) {
        const factoryLive = await checkIsAccountDeployed(predictedAddr, activeChainId);
        if (cancelled) return;
        const factoryEp = factoryLive ? await getAccountEntryPoint(predictedAddr, activeChainId) : null;
        if (cancelled) return;
        setIsFactoryAccountDeployed(
          !!(
            factoryLive &&
            factoryEp &&
            contractAddresses.entryPoint &&
            factoryEp.toLowerCase() === contractAddresses.entryPoint.toLowerCase()
          )
        );
      } else {
        setIsFactoryAccountDeployed(false);
      }
    };

    initAccountState()
      .catch((err) => {
        if (!cancelled) console.warn('initAccountState error:', err);
      })
      .finally(() => {
        if (!cancelled) {
          accountStateReadyKeyRef.current = `${address}:${activeChainId}`;
          setIsAccountStateLoading(false);
        }
      });
    return () => {
      cancelled = true;
      setIsAccountStateLoading(false);
    };
  }, [address, activeChainId, contractAddresses.hashBasedValidator, contractAddresses.entryPoint, contractAddresses.ecdsaValidator]);

  useEffect(() => {
    if (!legacyAccountAddress || legacyRescueBuffer == null || legacyBalanceData?.value == null) return;
    const dust = legacyBalanceData.value <= legacyRescueBuffer;
    setLegacyDustOnly(dust);
    if (!dust) setNeedsMigration(true);
  }, [legacyAccountAddress, legacyRescueBuffer, legacyBalanceData]);

  const ensureSupportedChain = async (resultChainId) => {
    if (isSupportedChain(resultChainId) || !switchChainAsync) return;
    try {
      await switchChainAsync({ chainId: DEFAULT_CHAIN_ID });
    } catch (switchErr) {
      console.warn('Network switch to a supported Quantum Safe chain failed:', switchErr);
    }
  };

  const connectBrowser = async () => {
    setLastError('');
    setIsManualConnecting(true);
    try {
      if (typeof window !== 'undefined' && !window.ethereum) {
        throw new Error('No browser wallet detected. Please install MetaMask or use WalletConnect.');
      }
      const injectedConnector = connectors.find((c) => c.id === 'injected');
      if (!injectedConnector) {
        throw new Error('Injected connector not available.');
      }
      const result = await connectAsync({
        connector: injectedConnector,
      });
      await ensureSupportedChain(result?.chainId);
      return result;
    } catch (err) {
      console.error('Browser connection failed:', err);
      const msg = err?.message || 'Connection failed or rejected.';
      setLastError(msg);
      throw err;
    } finally {
      setIsManualConnecting(false);
    }
  };

  const connectWalletConnect = async () => {
    setLastError('');
    setIsManualConnecting(true);
    try {
      const wcConnector = await getWalletConnectConnector();
      const result = await connectAsync({
        connector: wcConnector,
        chainId: DEFAULT_CHAIN_ID,
      });
      await ensureSupportedChain(result?.chainId);
      return result;
    } catch (err) {
      console.error('WalletConnect failed:', err);
      const msg = err?.message || 'WalletConnect session rejected or closed.';
      setLastError(msg);
      throw err;
    } finally {
      setIsManualConnecting(false);
    }
  };

  const disconnect = () => {
    try {
      lockWotsSession();
      disconnectWagmi();
      setLastError('');
    } catch (e) {
      console.error('Disconnect error:', e);
    }
  };

  const wotsIds = () => [...new Set([smartAccountAddress, address].filter(Boolean))];

  const backupFileName = (account, chain) =>
    `quantumsafe-wots-backup-${Number(chain)}-${String(account || 'account').slice(2, 8)}.json`;

  const downloadCurrentBackup = (account, chain, ids) => {
    const acc = account || vaultPrompt?.account || smartAccountAddress;
    const ch = chain || vaultPrompt?.chainId || activeChainId;
    const idList = ids || vaultPrompt?.ids || wotsIds();
    const doc = buildWotsBackup({ account: acc, candidateIds: idList, chainId: ch });
    downloadWotsBackup(doc, backupFileName(acc, ch));
    return doc;
  };

  const promptVault = (config) =>
    new Promise((resolve, reject) => {
      vaultWaiterRef.current = { resolve, reject };
      setVaultError(null);
      setVaultBusy(false);
      setVaultPrompt(config);
    });

  const finishVault = (result, error) => {
    const waiter = vaultWaiterRef.current;
    vaultWaiterRef.current = null;
    setVaultPrompt(null);
    setVaultError(null);
    setVaultBusy(false);
    if (error) waiter?.reject(error);
    else waiter?.resolve(result);
  };

  const handleVaultCancel = () => {
    const err = new Error('You closed the quantum key window.');
    err.code = 'VAULT_CANCELED';
    finishVault(null, err);
  };

  const promptEcdsaSignExplain = (actionName) =>
    new Promise((resolve, reject) => {
      ecdsaExplainWaiterRef.current = { resolve, reject };
      setEcdsaExplain({ actionName: actionName || 'action' });
    });

  const finishEcdsaExplain = (ok) => {
    const waiter = ecdsaExplainWaiterRef.current;
    ecdsaExplainWaiterRef.current = null;
    setEcdsaExplain(null);
    if (ok) {
      waiter?.resolve(true);
      return;
    }
    const err = new Error('You canceled before signing.');
    err.code = 'SIGN_EXPLAIN_CANCELED';
    waiter?.reject(err);
  };

  const handleVaultSubmit = async (fields) => {
    const cfg = vaultPrompt;
    if (!cfg) return;
    try {
      setVaultBusy(true);
      setVaultError(null);
      if ((cfg.mode === 'setup' || cfg.mode === 'migrate') && fields.passphrase !== fields.confirm) {
        const err = new Error('Those passphrases do not match.');
        err.code = 'WEAK_PASSPHRASE';
        throw err;
      }
      if (cfg.mode === 'unlock') {
        await unlockWotsSession({
          passphrase: fields.passphrase,
          candidateIds: cfg.ids,
          chainId: cfg.chainId,
        });
      } else if (cfg.mode === 'setup') {
        setSessionPassphrase(fields.passphrase);
      } else if (cfg.mode === 'migrate') {
        const migrated = await migratePlaintextSeeds({
          candidateIds: cfg.ids,
          chainId: cfg.chainId,
          passphrase: fields.passphrase,
        });
        if (migrated.conflicts?.length) {
          setVaultPrompt({
            ...cfg,
            mode: 'seed-pair',
            messages: migrated.conflicts.map((c) => c.message),
          });
          setVaultBusy(false);
          return;
        }
      } else if (cfg.mode === 'seed-pair') {
        finishVault(fields);
        return;
      } else if (cfg.mode === 'restore') {
        if (!fields.raw) {
          const err = new Error('Choose a backup file first.');
          err.code = 'BAD_BACKUP';
          throw err;
        }
        try {
          const restore = await restoreWotsBackup({
            raw: fields.raw,
            passphrase: fields.passphrase,
            accountAddress: cfg.account,
            chainId: cfg.chainId,
          });
          finishVault({ ...fields, restore });
          return;
        } catch (err) {
          if (err?.code !== 'RESTORE_CONFLICT') throw err;
          try {
            downloadCurrentBackup(cfg.account, cfg.chainId, cfg.ids);
          } catch {
            /* still offer replace after the conflict */
          }
          setVaultPrompt({
            ...cfg,
            mode: 'restore-conflict',
            raw: fields.raw,
            passphrase: fields.passphrase,
            batchNumber: err.batchNumber,
          });
          setVaultError(err);
          setVaultBusy(false);
          return;
        }
      } else if (cfg.mode === 'restore-conflict') {
        if (!fields.saved) {
          const err = new Error('Confirm that you saved a backup of the key already in this browser, then replace.');
          err.code = 'BACKUP_NOT_CONFIRMED';
          throw err;
        }
        const restore = await restoreWotsBackup({
          raw: cfg.raw,
          passphrase: cfg.passphrase,
          accountAddress: cfg.account,
          chainId: cfg.chainId,
          replace: true,
        });
        finishVault({ ...fields, restore });
        return;
      } else if (cfg.mode === 'backup-confirm') {
        if (!fields.saved) {
          const err = new Error('Confirm that you saved the backup file before you continue.');
          err.code = 'BACKUP_NOT_CONFIRMED';
          throw err;
        }
        markBackupConfirmed(cfg.account, cfg.chainId);
      }
      finishVault(fields);
    } catch (err) {
      setVaultError(err);
      setVaultBusy(false);
    }
  };

  const ensureWotsPrepared = async (purpose = 'sign') => {
    const chainId = activeChainId;
    const account = smartAccountAddress;
    const ids = wotsIds();
    if (!account && purpose !== 'restore') {
      const err = new Error('Create your account first.');
      err.code = 'ACCOUNT_NOT_DEPLOYED';
      throw err;
    }
    const listed = listWotsBatches(ids, MAX_WOTS_BATCH, chainId);
    const hasEnc = listed.some((b) => b.encrypted);
    const hasPlain = listed.some((b) => b.plaintext);
    const promptCfg = { purpose, account, ids, chainId };

    const migrateRemainingPlaintext = async () => {
      const now = listWotsBatches(ids, MAX_WOTS_BATCH, chainId);
      if (!now.some((b) => b.plaintext)) return;
      if (!isWotsUnlocked()) {
        if (now.some((b) => b.encrypted)) {
          await promptVault({ ...promptCfg, mode: 'unlock' });
        } else {
          await promptVault({ ...promptCfg, mode: 'migrate' });
          return;
        }
      }
      const pass = getSessionPassphrase();
      if (!pass) {
        await promptVault({ ...promptCfg, mode: 'migrate' });
        return;
      }
      const migrated = await migratePlaintextSeeds({ candidateIds: ids, chainId, passphrase: pass });
      if (migrated.conflicts?.length) {
        await promptVault({
          ...promptCfg,
          mode: 'seed-pair',
          messages: migrated.conflicts.map((c) => c.message),
        });
      }
    };

    if (purpose === 'restore') {
      const { restore } = await promptVault({ ...promptCfg, mode: 'restore' });
      await promptVault({
        ...promptCfg,
        mode: 'restore-warn',
        spentLedgerMissing: restore?.spentLedgerMissing,
      });
      return restore;
    }

    if (purpose === 'enable') {
      if (hasPlain) {
        await migrateRemainingPlaintext();
      } else if (!isWotsUnlocked()) {
        if (hasEnc) {
          await promptVault({ ...promptCfg, mode: 'unlock' });
        } else {
          await promptVault({ ...promptCfg, mode: 'setup' });
        }
      }
      return;
    }

    if (hasPlain) {
      await migrateRemainingPlaintext();
      if (!hasEnc) {
        downloadCurrentBackup(account, chainId, ids);
        await promptVault({ ...promptCfg, mode: 'backup-confirm' });
      }
    } else if (!isWotsUnlocked()) {
      if (hasEnc) {
        await promptVault({ ...promptCfg, mode: 'unlock' });
      } else {
        const { restore } = await promptVault({ ...promptCfg, mode: 'restore' });
        await promptVault({
          ...promptCfg,
          mode: 'restore-warn',
          spentLedgerMissing: restore?.spentLedgerMissing,
        });
        return restore;
      }
    }

    if (purpose === 'reseed') {
      const pending = readPendingUserOp(chainId, account);
      let prepareAndBackup = !pending;
      if (pending) {
        try {
          const nonceNow = await getNonceOrThrow(account, chainId, pending.entryPoint);
          prepareAndBackup = shouldPrepareAndBackupReseed(pending, nonceNow);
        } catch {
          prepareAndBackup = false;
        }
      }
      if (prepareAndBackup) {
        await prepareReseedKey({
          accountAddress: account,
          ownerAddress: address,
          chainId,
        });
        downloadCurrentBackup(account, chainId, ids);
        await promptVault({ ...promptCfg, mode: 'backup-confirm' });
      }
    }
  };

  const backupWotsKeyAction = async () => {
    requireLiveAccount();
    const ids = wotsIds();
    const listed = listWotsBatches(ids, MAX_WOTS_BATCH, activeChainId);
    if (!listed.some((b) => b.encrypted)) {
      if (listed.some((b) => b.plaintext)) {
        await ensureWotsPrepared('sign');
        return;
      }
      const err = new Error(
        'This browser does not have the Winternitz OTS seeds that match the key on this smart account. Restore a backup or send from the browser where you turned on Winternitz OTS.'
      );
      err.code = 'WOTS_SEED_MISSING';
      throw err;
    }
    const doc = buildWotsBackup({
      account: smartAccountAddress,
      candidateIds: ids,
      chainId: activeChainId,
    });
    downloadWotsBackup(doc, backupFileName(smartAccountAddress, activeChainId));
    return doc;
  };

  const restoreWotsKeyAction = async () => {
    requireWallet();
    requireSupportedChain();
    return ensureWotsPrepared('restore');
  };

  const switchToChain = async (targetId) => {
    const id = Number(targetId);
    if (!isSupportedChain(id)) {
      throw new Error('Unsupported chain. Quantum Safe runs on QMS Testnet (19480), Base Sepolia (84532), and Arbitrum Sepolia (421614).');
    }
    if (!switchChainAsync) {
      throw new Error('Wallet cannot switch networks from this session.');
    }
    try {
      await switchChainAsync({ chainId: id });
      setLastError('');
    } catch (err) {
      const cfg = getChainConfig(id);
      const msg = err?.shortMessage || err?.message || `Could not switch to ${cfg.name}`;
      setLastError(msg);
      throw err;
    }
  };

  const switchToQms = () => switchToChain(QMS_CHAIN_ID);

  useEffect(() => {
    if (isConnected && chainId && !isSupportedChain(chainId) && switchChainAsync) {
      switchChainAsync({ chainId: DEFAULT_CHAIN_ID }).catch((err) => {
        console.warn('Auto-switch to QMS Testnet (unsupported wallet chain):', err);
      });
    }
  }, [isConnected, chainId, switchChainAsync]);

  const requireWallet = () => {
    if (!walletClient || !address) {
      openModal();
      const err = new Error('Please connect your Web3 wallet first.');
      err.code = 'NOT_CONNECTED';
      throw err;
    }
  };

  const requireSupportedChain = () => {
    if (!isCorrectChain) {
      const err = new Error(
        `Switch to QMS Testnet (19480), Base Sepolia (84532), or Arbitrum Sepolia (421614) first. This wallet is on chain ${chainId}.`
      );
      err.code = 'WRONG_NETWORK';
      throw err;
    }
  };

  const requireLiveAccount = () => {
    requireWallet();
    requireSupportedChain();
    if (!isAccountDeployed) {
      const err = new Error('Create your smart account first. This action needs a live ERC-4337 account.');
      err.code = 'ACCOUNT_NOT_DEPLOYED';
      throw err;
    }
  };

  const logActivity = (entry) => {
    const owner = entry.owner || address;
    const account = entry.account || smartAccountAddress;
    if (!owner || !account) return;
    if (!entry.txHash && !entry.userOpHash) return;
    recordActivity({
      chainId: activeChainId,
      owner,
      account,
      symbol: nativeSymbol,
      ts: Date.now(),
      success: true,
      source: 'local',
      ...entry,
    });
  };

  const deployAccountAction = async (scheme = 'Winternitz OTS', forcedSalt = null) => {
    requireWallet();
    requireSupportedChain();
    setIsActionLoading(true);
    setLastError('');
    try {
      const targetSalt = forcedSalt !== null ? BigInt(forcedSalt) : (accountSalt ?? 0n);

      const existing = await resolveSmartAccount({
        ownerAddress: address,
        storedAddress: smartAccountAddress,
        salt: targetSalt,
        chainId: activeChainId,
      });
      if (existing.deployed && existing.address) {
        const onChainEp = await getAccountEntryPoint(existing.address, activeChainId);
        const stale =
          onChainEp &&
          contractAddresses.entryPoint &&
          onChainEp.toLowerCase() !== contractAddresses.entryPoint.toLowerCase();
        if (!stale) {
          setSmartAccountAddress(existing.address);
          setIsAccountDeployed(true);
          setIsFactoryAccountDeployed(true);
          setAccountSalt(targetSalt);
          writePref('quantumsafe_smart_account', address, activeChainId, existing.address);
          writePref('quantumsafe_salt', address, activeChainId, targetSalt.toString());
          const onChainVal = await getActiveValidator(existing.address, activeChainId);
          const isPq = onChainVal?.toLowerCase() === contractAddresses.hashBasedValidator.toLowerCase();
          setActiveValidator(isPq ? 'pq' : 'ecdsa');
          const oldAddr = legacyAccountAddress && legacyAccountAddress.toLowerCase() !== existing.address.toLowerCase()
            ? legacyAccountAddress
            : '';
          if (oldAddr) {
            const oldBal = await getPublicClient(activeChainId).getBalance({ address: oldAddr });
            const buffer = await estimateLegacyRescueGasBuffer(oldAddr, activeChainId);
            setNeedsMigration(oldBal > buffer);
          } else {
            setNeedsMigration(false);
          }
          refetchBalance?.();
          refetchSmartBalance?.();
          return { txHash: null, accountAddress: existing.address, alreadyDeployed: true };
        }
        setLegacyAccountAddress(existing.address);
        writePref('quantumsafe_legacy_account', address, activeChainId, existing.address);
      }

      const result = await deploySmartAccount({
        walletClient,
        ownerAddress: address,
        validatorAddress: contractAddresses.ecdsaValidator,
        salt: targetSalt,
        chainId: activeChainId,
      });

      if (!result?.accountAddress) {
        throw new Error('Factory did not return a smart account address.');
      }

      const live = await checkIsAccountDeployed(result.accountAddress, activeChainId);
      if (!live) {
        throw new Error(
          'createAccount finished without bytecode at the smart account. The account is not live — do not deposit or switch yet.'
        );
      }

      setSmartAccountAddress(result.accountAddress);
      setIsAccountDeployed(true);
      setIsFactoryAccountDeployed(true);
      setActiveValidator('ecdsa');
      setIsLegacyBricked(false);
      setAccountSalt(targetSalt);
      writePref('quantumsafe_smart_account', address, activeChainId, result.accountAddress);
      writePref('quantumsafe_validator', address, activeChainId, 'ecdsa');
      writePref('quantumsafe_salt', address, activeChainId, targetSalt.toString());
      const oldAddr =
        (legacyAccountAddress &&
          legacyAccountAddress.toLowerCase() !== result.accountAddress.toLowerCase() &&
          legacyAccountAddress) ||
        (smartAccountAddress &&
          smartAccountAddress.toLowerCase() !== result.accountAddress.toLowerCase() &&
          smartAccountAddress) ||
        '';
      if (oldAddr) {
        setLegacyAccountAddress(oldAddr);
        writePref('quantumsafe_legacy_account', address, activeChainId, oldAddr);
        const oldBal = await getPublicClient(activeChainId).getBalance({ address: oldAddr });
        const buffer = await estimateLegacyRescueGasBuffer(oldAddr, activeChainId);
        setNeedsMigration(oldBal > buffer);
      } else {
        setNeedsMigration(false);
      }
      if (result?.txHash) {
        setLastTxHash(result.txHash);
        logActivity({
          type: 'deploy',
          txHash: result.txHash,
          account: result.accountAddress,
          owner: address,
        });
      }
      refetchBalance?.();
      refetchSmartBalance?.();
      return result;
    } catch (err) {
      console.error('deployAccountAction error:', err);
      const msg = err?.shortMessage || err?.message || 'Smart Account deployment failed';
      setLastError(msg);
      throw err;
    } finally {
      setIsActionLoading(false);
    }
  };

  const switchValidatorAction = async (newScheme = 'pq', usePaymaster = true) => {
    requireLiveAccount();
    const wantPq = newScheme === 'pq';
    if ((wantPq && activeValidator === 'pq') || (!wantPq && activeValidator === 'ecdsa')) {
      const err = new Error(
        wantPq
          ? 'Winternitz OTS is already active on this smart account.'
          : 'ECDSA is already active on this smart account.'
      );
      err.code = 'ALREADY_ACTIVE';
      throw err;
    }
    if (wantPq) {
      await ensureWotsPrepared('enable');
    } else if (activeValidator === 'pq') {
      await ensureWotsPrepared('sign');
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      const isPq = newScheme === 'pq';
      let pqBatch = null;
      if (isPq) {
        pqBatch = await prepareNextPqBatch({
          accountAddress: smartAccountAddress,
          ownerAddress: address,
          chainId: activeChainId,
        });
        downloadCurrentBackup(smartAccountAddress, activeChainId, wotsIds());
        if (!hasBackupConfirmed(smartAccountAddress, activeChainId)) {
          await promptVault({
            purpose: 'enable',
            account: smartAccountAddress,
            ids: wotsIds(),
            chainId: activeChainId,
            mode: 'backup-confirm',
          });
        }
      }
      const result = await switchValidator({
        walletClient,
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        newValidator: isPq ? 'pq' : 'ecdsa',
        usePaymaster,
        chainId: activeChainId,
        pqBatch,
        onBeforeEcdsaSign: promptEcdsaSignExplain,
      });

      setActiveValidator(isPq ? 'pq' : 'ecdsa');
      writePref('quantumsafe_validator', address, activeChainId, isPq ? 'pq' : 'ecdsa');
      if (isPq && (result?.nextBatch || pqBatch?.batchNumber)) {
        const nextBatch = result?.nextBatch || pqBatch.batchNumber;
        setKeyBatch(nextBatch);
        setSignaturesLeft(16);
        setLocallyBurnedLeaves(0);
        writePref('quantumsafe_sigs', address, activeChainId, '16');
        writePref('quantumsafe_batch', address, activeChainId, String(nextBatch));
      }

      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);
      if (result?.txHash) {
        logActivity({
          type: 'switch',
          txHash: result.txHash,
          userOpHash: result.userOpHash,
          title: isPq ? 'Switched to Winternitz OTS' : 'Switched to ECDSA',
        });
      }

      refetchBalance?.();
      refetchSmartBalance?.();
      return result;
    } catch (err) {
      if (!isCanceledByUser(err)) {
        console.error('switchValidatorAction error:', err);
        const msg = err?.shortMessage || err?.message || 'Validator switch failed';
        setLastError(msg);
      }
      throw err;
    } finally {
      setIsActionLoading(false);
      refreshWotsBudget();
    }
  };

  const depositAction = async (amountQms = '0.5') => {
    requireLiveAccount();
    setIsActionLoading(true);
    setLastError('');
    try {
      const result = await depositToSmartAccount({
        walletClient,
        smartAccountAddress,
        amountQms,
        ownerAddress: address,
        salt: accountSalt,
        chainId: activeChainId,
      });
      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.txHash) {
        logActivity({
          type: 'deposit',
          txHash: result.txHash,
          amount: result.amountQms || amountQms,
        });
      }
      refetchBalance?.();
      refetchSmartBalance?.();
      return result;
    } catch (err) {
      console.error('depositAction error:', err);
      const msg = err?.shortMessage || err?.message || 'Deposit failed';
      setLastError(msg);
      throw err;
    } finally {
      setIsActionLoading(false);
    }
  };

  const topUpPaymasterAction = async (amountQms = '0.2') => {
    requireWallet();
    requireSupportedChain();
    setIsActionLoading(true);
    setLastError('');
    try {
      const result = await topUpPaymasterDeposit({
        walletClient,
        amountQms,
        chainId: activeChainId,
      });
      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.txHash) {
        logActivity({
          type: 'paymaster',
          txHash: result.txHash,
          amount: result.amountQms || amountQms,
          account: smartAccountAddress || address,
        });
      }
      refetchBalance?.();
      getPaymasterDeposit(activeChainId).then((dep) => setPaymasterDeposit(dep));
      return result;
    } catch (err) {
      console.error('topUpPaymasterAction error:', err);
      const msg = err?.shortMessage || err?.message || 'Paymaster top-up failed';
      setLastError(msg);
      throw err;
    } finally {
      setIsActionLoading(false);
    }
  };

  const applyWotsBudget = (budget) => {
    if (!budget) return;
    setWotsLedgerDamaged(!!budget.ledgerDamaged);
    if (budget.ledgerDamaged) {
      setSignaturesLeft(0);
      setLocallyBurnedLeaves(0);
      return;
    }
    setSignaturesLeft(budget.remaining);
    setLocallyBurnedLeaves(budget.locallyBurned || 0);
    if (address) {
      writePref('quantumsafe_sigs', address, activeChainId, String(budget.remaining));
    }
  };

  const refreshWotsBudget = (accountAddr, validator) => {
    const acct = accountAddr || smartAccountAddress;
    if (!acct) return Promise.resolve();
    return getAvailableWotsLeaves(acct, activeChainId, validator).then(applyWotsBudget);
  };

  const consumeSignature = () => {
    if (activeValidator === 'pq') {
      setSignaturesLeft((prev) => {
        const next = Math.max(0, prev - 1);
        if (address) {
          writePref('quantumsafe_sigs', address, activeChainId, next.toString());
        }
        return next;
      });
    }
  };

  const reseedKeyAction = async () => {
    requireLiveAccount();
    if (activeValidator !== 'pq') {
      const err = new Error('Reseed only works while Winternitz OTS is active. Switch to Winternitz OTS first.');
      err.code = 'WRONG_VALIDATOR';
      throw err;
    }
    await ensureWotsPrepared('reseed');
    setIsActionLoading(true);
    setLastError('');
    try {
      const result = await reseedPQValidatorKey({
        walletClient,
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        currentBatch: keyBatch,
        chainId: activeChainId,
      });

      const nextBatch = result?.nextBatch ?? keyBatch + 1;
      setSignaturesLeft(16);
      setKeyBatch(nextBatch);
      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);
      if (result?.txHash) {
        logActivity({
          type: 'reseed',
          txHash: result.txHash,
          userOpHash: result.userOpHash,
          title: `Reseeded Winternitz OTS batch #${nextBatch}`,
        });
      }

      writePref('quantumsafe_sigs', address, activeChainId, '16');
      writePref('quantumsafe_batch', address, activeChainId, nextBatch.toString());
      setLocallyBurnedLeaves(0);

      refetchBalance?.();
      refetchSmartBalance?.();
      return result;
    } catch (err) {
      if (!isCanceledByUser(err)) {
        console.error('reseedKeyAction error:', err);
        const msg = err?.shortMessage || err?.message || 'Key reseed failed';
        setLastError(msg);
      }
      throw err;
    } finally {
      setIsActionLoading(false);
      refreshWotsBudget();
    }
  };

  const rescueLegacyFundsAction = async (destinationAddress, { allowCustomDestination = false } = {}) => {
    requireWallet();
    requireSupportedChain();
    const from =
      legacyAccountAddress &&
      (!smartAccountAddress || legacyAccountAddress.toLowerCase() !== smartAccountAddress.toLowerCase())
        ? legacyAccountAddress
        : smartAccountAddress;
    if (!from) {
      const err = new Error('No old smart account to move funds from.');
      err.code = 'ACCOUNT_NOT_DEPLOYED';
      throw err;
    }
    if (!needsMigration && legacyDustOnly) {
      throw new Error('This account is already on the current EntryPoint. Use Send to move funds.');
    }
    const rescueIds = [...new Set([from, address].filter(Boolean))];
    if (
      activeValidator === 'pq' ||
      listWotsBatches(rescueIds, MAX_WOTS_BATCH, activeChainId).some((b) => b.encrypted || b.plaintext)
    ) {
      await ensureWotsPrepared('sign');
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      const rescueSalt = accountSalt ?? 0n;
      const predicted = await predictEcdsaAccountAddress(address, rescueSalt, activeChainId);
      const dest = (destinationAddress || predicted || factoryPredictedAddress || '').trim();
      const result = await rescueLegacyAccountFunds({
        walletClient,
        accountAddress: from,
        ownerAddress: address,
        destinationAddress: dest,
        salt: rescueSalt,
        allowCustomDestination,
        chainId: activeChainId,
        onBeforeEcdsaSign: promptEcdsaSignExplain,
      });

      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);
      if (result?.txHash) {
        logActivity({
          type: 'send',
          title: 'Moved funds off old account',
          txHash: result.txHash,
          userOpHash: result.userOpHash,
          amount: result.amountQms,
          to: result.recipientAddress || dest,
          account: from,
        });
      }

      consumeSignature();
      const rescued = getPreviousGenerationByEntryPoint(await getAccountEntryPoint(from, activeChainId), activeChainId);
      refreshWotsBudget(from, rescued?.hashBasedValidator);

      setLegacyAccountAddress(from);
      writePref('quantumsafe_legacy_account', address, activeChainId, from);

      const newAddr = predicted || factoryPredictedAddress;
      if (newAddr) {
        const newLive = await checkIsAccountDeployed(newAddr, activeChainId);
        if (newLive) {
          setSmartAccountAddress(newAddr);
          setIsAccountDeployed(true);
          setIsFactoryAccountDeployed(true);
          writePref('quantumsafe_smart_account', address, activeChainId, newAddr);
        }
      }

      if (result?.txHash) {
        writeLegacyMoved(address, activeChainId, from, {
          txHash: result.txHash,
          amount: result.amountQms,
        });
        setLegacyMoved({
          txHash: result.txHash,
          amount: result.amountQms,
          at: Date.now(),
        });
      }

      const oldBal = await getPublicClient(activeChainId).getBalance({ address: from });
      const buffer = await estimateLegacyRescueGasBuffer(from, activeChainId);
      const dustOnly = oldBal <= buffer;
      setLegacyRescueBuffer(buffer);
      setLegacyDustOnly(dustOnly);
      const newLive = newAddr ? await checkIsAccountDeployed(newAddr, activeChainId) : false;
      if (newLive) setIsFactoryAccountDeployed(true);
      setNeedsMigration(!(newLive && dustOnly));

      refetchBalance?.();
      refetchSmartBalance?.();
      refetchPredictedBalance?.();
      return result;
    } catch (err) {
      if (!isCanceledByUser(err)) {
        console.error('rescueLegacyFundsAction error:', err);
        const msg = err?.shortMessage || err?.message || 'Could not move funds from the old account.';
        setLastError(msg);
      }
      throw err;
    } finally {
      setIsActionLoading(false);
      const rescued = getPreviousGenerationByEntryPoint(await getAccountEntryPoint(from, activeChainId), activeChainId);
      refreshWotsBudget(from, rescued?.hashBasedValidator);
    }
  };

  const sendTransferAction = async ({ recipient, amount, usePaymaster = true }) => {
    requireLiveAccount();
    if (activeValidator === 'pq') {
      await ensureWotsPrepared('sign');
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      const result = await sendTransferUserOp({
        walletClient,
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        recipientAddress: recipient,
        amountQms: amount,
        usePaymaster,
        salt: accountSalt,
        chainId: activeChainId,
        onBeforeEcdsaSign: promptEcdsaSignExplain,
      });

      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);
      if (result?.txHash) {
        logActivity({
          type: 'send',
          txHash: result.txHash,
          userOpHash: result.userOpHash,
          amount: result.amountQms || amount,
          to: result.recipientAddress || recipient,
        });
      }

      consumeSignature();

      refetchBalance?.();
      refetchSmartBalance?.();
      return result;
    } catch (err) {
      if (!isCanceledByUser(err)) {
        console.error('sendTransferAction error:', err);
        const msg = err?.shortMessage || err?.message || 'Transfer UserOp failed';
        setLastError(msg);
      }
      throw err;
    } finally {
      setIsActionLoading(false);
      refreshWotsBudget();
    }
  };

  const formatBal = (data, fallback) => {
    if (data?.value !== undefined) {
      return formatBalance(parseFloat(formatEther(data.value)), data.symbol || nativeSymbol);
    }
    if (data?.formatted) {
      return formatBalance(parseFloat(data.formatted), data.symbol || nativeSymbol);
    }
    return fallback;
  };

  const actionsRef = useRef({});
  actionsRef.current = {
    consumeSignature,
    reseedKeyAction,
    connectBrowser,
    connectWalletConnect,
    disconnect,
    switchToChain,
    switchToQms,
    deployAccountAction,
    switchValidatorAction,
    sendTransferAction,
    rescueLegacyFundsAction,
    depositAction,
    topUpPaymasterAction,
    backupWotsKeyAction,
    restoreWotsKeyAction,
    refetchBalance,
    refetchSmartBalance,
    setLastError,
  };

  const value = useMemo(() => {
    const call = (name) => (...args) => actionsRef.current[name]?.(...args);
    return {
      address,
      shortAddress,
      smartAccountAddress,
      shortSmartAddress,
      isAccountDeployed,
      activeValidator,
      isQuantumSafe: activeValidator === 'pq',
      signaturesLeft,
      locallyBurnedLeaves,
      wotsLedgerDamaged,
      keyBatch,
      isKeyLowWarning: activeValidator === 'pq' && !wotsLedgerDamaged && signaturesLeft > 0 && signaturesLeft <= 2,
      isRotationPrompt: activeValidator === 'pq' && !wotsLedgerDamaged && signaturesLeft > 0 && signaturesLeft <= 2,
      isLastKeyReserved: activeValidator === 'pq' && !wotsLedgerDamaged && signaturesLeft === 1,
      gasEstimates: GAS_ESTIMATES,
      consumeSignature: call('consumeSignature'),
      reseedKeyAction: call('reseedKeyAction'),
      lastTxHash,
      lastUserOpHash,
      isActionLoading,
      isConnected: !!(isConnected && address),
      isConnecting: isManualConnecting || isPending,
      status,
      chainId,
      activeChainId,
      chainConfig,
      contractAddresses,
      nativeSymbol,
      supportedChains: CHAINS_CONFIG,
      isCorrectChain,
      balance: formatBal(balanceData, null),
      rawBalance: balanceData?.value !== undefined
        ? parseFloat(formatEther(balanceData.value))
        : balanceData?.formatted
        ? parseFloat(balanceData.formatted)
        : 0,
      smartAccountBalance: formatBal(smartAccountBalance, `0.0000 ${nativeSymbol}`),
      rawSmartAccountBalance: smartAccountBalance?.value !== undefined
        ? parseFloat(formatEther(smartAccountBalance.value))
        : smartAccountBalance?.formatted
        ? parseFloat(smartAccountBalance.formatted)
        : 0,
      refetchBalance: call('refetchBalance'),
      refetchSmartBalance: call('refetchSmartBalance'),
      lastError,
      setLastError: call('setLastError'),
      isModalOpen,
      openModal,
      closeModal,
      connectBrowser: call('connectBrowser'),
      connectWalletConnect: call('connectWalletConnect'),
      disconnect: call('disconnect'),
      switchToChain: call('switchToChain'),
      switchToQms: call('switchToQms'),
      guardPath: (path) => guardAppPath(path, {
        isConnected: !!(isConnected && address),
        isAccountDeployed,
        needsMigration,
        isFactoryAccountDeployed,
      }),
      deployAccountAction: call('deployAccountAction'),
      switchValidatorAction: call('switchValidatorAction'),
      sendTransferAction: call('sendTransferAction'),
      rescueLegacyFundsAction: call('rescueLegacyFundsAction'),
      depositAction: call('depositAction'),
      topUpPaymasterAction: call('topUpPaymasterAction'),
      backupWotsKeyAction: call('backupWotsKeyAction'),
      restoreWotsKeyAction: call('restoreWotsKeyAction'),
      wotsUnlocked,
      paymasterDeposit,
      isLegacyBricked,
      needsMigration,
      legacyAccountAddress,
      factoryPredictedAddress,
      accountSalt,
      stuckFallback,
      connectError,
      legacyMoved,
      legacyDustOnly,
      waitingFunds: (() => {
        const waitingData = predictedIsPrimary ? smartAccountBalance : predictedBalanceData;
        const waitingValue = waitingData?.value;
        if (!isAccountDeployed && factoryPredictedAddress && waitingValue != null && waitingValue > 0n) {
          return {
            address: factoryPredictedAddress,
            amount: formatBal(waitingData, `0.0000 ${nativeSymbol}`),
          };
        }
        return null;
      })(),
      isFactoryAccountDeployed,
      isAccountStateLoading:
        isAccountStateLoading ||
        (!!address && accountStateReadyKeyRef.current !== `${address}:${activeChainId}`),
      newAccountCreated: isFactoryAccountDeployed,
      nextSetupPath: getNextSetupPath({
        isConnected: !!(isConnected && address),
        isAccountDeployed,
        activeValidator,
        needsMigration,
        isFactoryAccountDeployed,
      }),
      legacyAccountBalance: formatBal(legacyBalanceData, null),
    };
  }, [
    address,
    shortAddress,
    smartAccountAddress,
    shortSmartAddress,
    isAccountDeployed,
    activeValidator,
    signaturesLeft,
    locallyBurnedLeaves,
    wotsLedgerDamaged,
    keyBatch,
    lastTxHash,
    lastUserOpHash,
    isActionLoading,
    isConnected,
    isManualConnecting,
    isPending,
    status,
    chainId,
    activeChainId,
    chainConfig,
    contractAddresses,
    nativeSymbol,
    isCorrectChain,
    balanceData,
    smartAccountBalance,
    predictedBalanceData,
    predictedIsPrimary,
    legacyBalanceData,
    lastError,
    isModalOpen,
    openModal,
    closeModal,
    paymasterDeposit,
    isLegacyBricked,
    needsMigration,
    legacyAccountAddress,
    factoryPredictedAddress,
    accountSalt,
    stuckFallback,
    connectError,
    legacyMoved,
    legacyDustOnly,
    isFactoryAccountDeployed,
    isAccountStateLoading,
    wotsUnlocked,
  ]);

  return (
    <WalletContext.Provider value={value}>
      {children}
      <SeedVaultDialog
        open={!!vaultPrompt}
        mode={vaultPrompt?.mode || 'unlock'}
        busy={vaultBusy}
        error={vaultError}
        onSubmit={handleVaultSubmit}
        onCancel={handleVaultCancel}
        onDownloadAgain={() => downloadCurrentBackup()}
        conflictBatch={vaultPrompt?.batchNumber}
        messages={vaultPrompt?.messages}
        spentLedgerMissing={vaultPrompt?.spentLedgerMissing}
      />
      <EcdsaSignExplainDialog
        open={!!ecdsaExplain}
        actionName={ecdsaExplain?.actionName || 'action'}
        onContinue={() => finishEcdsaExplain(true)}
        onCancel={() => finishEcdsaExplain(false)}
      />
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used within a WalletProvider');
  return ctx;
}
