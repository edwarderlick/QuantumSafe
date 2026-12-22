import BackupFilenameDialog from '../components/BackupFilenameDialog';
import { signAccountMessage, verifyAccountMessage } from '../contracts/accountService.js';
import { enrollPasskey, readPasskeyEntry, unlockWithPasskey } from '../crypto/passkeyVault.js';
import { sendBatchTransfer } from '../contracts/accountService.js';
import { executeAccountCalls } from '../contracts/accountService.js';
import { QWAP_APPROVAL_ABI, isQwapSupportedChain } from '../utils/qwap.js';
import { createLocalSessionKey, clearLocalSessionKey, validateSessionPolicy } from '../utils/sessionKeys.js';
import { skipSigningExplanation } from '../utils/signingPreferences.js';
import { fetchSessionKeysSnapshot, getSessionKeysSupport, manageSessionKey } from '../contracts/accountService.js';
import { detectValidatorMode, usesWots, hybridAvailable } from '../utils/hybridValidator.js';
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
import { formatEther, encodeFunctionData, getAddress } from 'viem';
import {
  DEFAULT_CHAIN_ID,
  QMS_CHAIN_ID,
  CHAINS_CONFIG,
  getChainConfig,
  getContractAddresses,
  getPreviousGenerationByEntryPoint,
  isKnownHashValidator,
  isChainEnabled,
  isSupportedChain,
} from '../contracts/addresses';
import {
  checkIsAccountDeployed,
  deploySmartAccount,
  switchValidator,
  getAccountVersion,
  getPendingValidatorSwitch,
  getRecoveryStateOnChain,
  proposeValidatorSwitch,
  executeValidatorSwitch,
  cancelValidatorSwitch,
  generateRecoveryBackup,
  commitRecoveryRoot,
  recoverPqRootWithBackup,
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
  discoverRetiredAccounts,
  getPaymasterSenderEligibility,
  getLegacyRescueReadiness,
  resubmitPendingUserOp,
} from '../contracts/accountService';
import { guardAppPath, getNextSetupPath } from '../utils/walletGates';
import { recordActivity } from '../utils/activityLog';
import { getWalletConnectConnector } from '../config/wagmi';
import { formatBalance } from '../utils/format';
import {
  isUnspendableLegacyBalance,
  readLegacyMoved,
  writeLegacyMoved,
  skipLegacyAccounts,
  isLegacySkipped,
  clearSkippedLegacyAccounts,
  hasSkippedLegacyAccounts,
} from '../utils/legacyMoved';
import SeedVaultDialog from '../components/SeedVaultDialog';
import EcdsaSignExplainDialog from '../components/EcdsaSignExplainDialog';
import { isCanceledByUser } from '../utils/userErrors';
import { listWotsBatches, MAX_WOTS_BATCH } from '../crypto/seedStore';
import {
  abandonPendingUserOp,
  clearPendingUserOp,
  pendingNonceUsed,
  readPendingUserOp,
  shouldPrepareAndBackupReseed,
} from '../utils/pendingUserOp.js';
import {
  buildWotsBackup,
  changeWotsPassphrase,
  downloadWotsBackup,
  readVaultPassphraseHint,
  sealBackupWalletExtras,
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

function clearPref(prefix, address, chainId) {
  if (!address) return;
  localStorage.removeItem(namespacedKey(prefix, address, chainId));
  if (Number(chainId) === QMS_CHAIN_ID) {
    localStorage.removeItem(legacyKey(prefix, address));
  }
}

function wotsBatchPrefKey(chainId, accountAddress, hashBasedValidator) {
  return `quantumsafe_batch_${Number(chainId)}_${String(accountAddress).toLowerCase()}_${String(hashBasedValidator || '').toLowerCase()}`;
}

function readWotsBatchPref(chainId, accountAddress, hashBasedValidator) {
  if (!accountAddress || !hashBasedValidator) return null;
  return localStorage.getItem(wotsBatchPrefKey(chainId, accountAddress, hashBasedValidator));
}

function writeWotsBatchPref(chainId, accountAddress, hashBasedValidator, value) {
  if (!accountAddress || !hashBasedValidator) return;
  localStorage.setItem(wotsBatchPrefKey(chainId, accountAddress, hashBasedValidator), String(value));
}

async function fundedRetiredAccounts(candidates, chainId) {
  const funded = [];
  const seen = new Set();
  const client = getPublicClient(chainId);
  for (const item of candidates) {
    const addr = item?.address;
    if (!addr) continue;
    const k = String(addr).toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    let bal;
    try {
      bal = await client.getBalance({ address: addr });
    } catch {
      continue;
    }
    let buffer = 0n;
    try {
      buffer = await estimateLegacyRescueGasBuffer(addr, chainId);
    } catch {
      buffer = 0n;
    }
    if (isUnspendableLegacyBalance(bal, buffer)) continue;
    funded.push({ ...item, address: addr, balance: bal, buffer });
  }
  return funded;
}

async function rankRetiredForRescue(funded, ownerAddress, chainId) {
  const ranked = [];
  for (const item of funded) {
    try {
      const rescue = await getLegacyRescueReadiness(item.address, ownerAddress, chainId);
      ranked.push({ ...item, rescue });
    } catch {
      ranked.push({ ...item, rescue: { canSign: false, isPq: false, isEcdsa: false } });
    }
  }
  ranked.sort((a, b) => Number(!!b.rescue?.canSign) - Number(!!a.rescue?.canSign));
  return ranked;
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
  const [legacyAccounts, setLegacyAccounts] = useState([]);
  const [factoryPredictedAddress, setFactoryPredictedAddress] = useState('');
  const [accountSalt, setAccountSalt] = useState(0n);
  const [legacyMoved, setLegacyMoved] = useState(null);
  const [legacyDustOnly, setLegacyDustOnly] = useState(false);
  const [legacyWotsSeedMissing, setLegacyWotsSeedMissing] = useState(false);
  const [accountResetEpoch, setAccountResetEpoch] = useState(0);
  const [hasHiddenLegacyAccounts, setHasHiddenLegacyAccounts] = useState(false);
  const [wotsStoreEpoch, setWotsStoreEpoch] = useState(0);
  const [legacyRescueBuffer, setLegacyRescueBuffer] = useState(null);
  const [isFactoryAccountDeployed, setIsFactoryAccountDeployed] = useState(false);
  const [isAccountStateLoading, setIsAccountStateLoading] = useState(false);
  const accountStateReadyKeyRef = useRef('');
  const [vaultPrompt, setVaultPrompt] = useState(null);
  const [vaultError, setVaultError] = useState(null);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [wotsUnlocked, setWotsUnlocked] = useState(() => isWotsUnlocked());
  const vaultWaiterRef = useRef(null);
  const [backupFilenamePrompt, setBackupFilenamePrompt] = useState(null);
  const backupFilenameWaiter = useRef(null);
  const finishBackupFilename = (filename) => {
    const resolve = backupFilenameWaiter.current;
    backupFilenameWaiter.current = null;
    setBackupFilenamePrompt(null);
    resolve?.(filename);
  };
  useEffect(() => {
    finishBackupFilename(null);
  }, [chainId, address, smartAccountAddress]);
  const [ecdsaExplain, setEcdsaExplain] = useState(null);
  const ecdsaExplainWaiterRef = useRef(null);

  const [signaturesLeft, setSignaturesLeft] = useState(16);
  const [locallyBurnedLeaves, setLocallyBurnedLeaves] = useState(0);
  const [messageSpentLeaves, setMessageSpentLeaves] = useState(0);
  const [wotsLedgerDamaged, setWotsLedgerDamaged] = useState(false);
  const [keyBatch, setKeyBatch] = useState(1);
  const [paymasterDeposit, setPaymasterDeposit] = useState(null);
  const [isPaymasterSponsored, setIsPaymasterSponsored] = useState(false);
  const [sponsorSendsEnabled, setSponsorSendsEnabled] = useState(true);
  const [stuckFallback, setStuckFallback] = useState(null);
  const [pendingUserOp, setPendingUserOp] = useState(null);
  const [accountVersion, setAccountVersion] = useState('');
  const [sessionState, setSessionState] = useState({ supported: false, keys: [], account: '', chainId: 0 });
  const sessionRefreshSeq = useRef(0);
  const [isV2Account, setIsV2Account] = useState(false);
  const [pendingValidatorSwitch, setPendingValidatorSwitch] = useState(null);
  const [recoveryState, setRecoveryState] = useState({
    supported: false,
    configured: false,
    recoveryRoot: '',
    recoveryEpoch: 0,
    usedCount: 0,
    remainingCount: 16,
    usedLeaves: [],
  });

  const isCorrectChain = isChainEnabled(chainId);
  const activeChainId = isCorrectChain ? Number(chainId) : DEFAULT_CHAIN_ID;
  const chainConfig = useMemo(() => getChainConfig(activeChainId), [activeChainId]);
  const contractAddresses = useMemo(() => getContractAddresses(activeChainId), [activeChainId]);
  const activeWotsValidatorAddress = activeValidator === 'hybrid' ? contractAddresses.hybridValidator : contractAddresses.hashBasedValidator;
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

  useEffect(() => {
    if (!smartAccountAddress || !isAccountDeployed) {
      setIsPaymasterSponsored(false);
      return undefined;
    }
    let cancelled = false;
    getPaymasterSenderEligibility(smartAccountAddress, activeChainId)
      .then((ok) => {
        if (!cancelled) setIsPaymasterSponsored(!!ok);
      })
      .catch(() => {
        if (!cancelled) setIsPaymasterSponsored(false);
      });
    return () => {
      cancelled = true;
    };
  }, [smartAccountAddress, isAccountDeployed, activeChainId]);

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
      setLegacyAccounts([]);
      setIsPaymasterSponsored(false);
      setFactoryPredictedAddress('');
      setLegacyMoved(null);
      setLegacyDustOnly(false);
      setLegacyWotsSeedMissing(false);
      setLegacyRescueBuffer(null);
      setHasHiddenLegacyAccounts(false);
      setIsFactoryAccountDeployed(false);
      setActiveValidator('ecdsa');
      setSignaturesLeft(16);
      setLocallyBurnedLeaves(0); setMessageSpentLeaves(0);
      setWotsLedgerDamaged(false);
      setStuckFallback(null);
      setIsActionLoading(false);
      setIsAccountStateLoading(false);
      accountStateReadyKeyRef.current = `:${activeChainId}`;
      return;
    }

    let cancelled = false;
    let retiredTask = null;
    let retiredTimer = null;
    setIsAccountStateLoading(true);
    setAccountSalt(0n);
    setLocallyBurnedLeaves(0); setMessageSpentLeaves(0);
    setWotsLedgerDamaged(false);
    setNeedsMigration(false);
    setLegacyAccountAddress('');
    setLegacyAccounts([]);
    setIsPaymasterSponsored(false);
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
      setHasHiddenLegacyAccounts(hasSkippedLegacyAccounts(address, activeChainId));
      const savedSaltStr = readPref('quantumsafe_salt', address, activeChainId);
      let currentSalt = savedSaltStr !== null ? BigInt(savedSaltStr) : 0n;

      const storedAcctRaw = readPref('quantumsafe_smart_account', address, activeChainId);
      const storedAcct =
        storedAcctRaw && isLegacySkipped(address, activeChainId, storedAcctRaw) ? null : storedAcctRaw;
      const savedLegacyRaw = readPref('quantumsafe_legacy_account', address, activeChainId);
      const savedLegacy =
        savedLegacyRaw && isLegacySkipped(address, activeChainId, savedLegacyRaw) ? '' : savedLegacyRaw;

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
        // Keep retired accounts exclusively in migration state.
        targetAcct = predictedNew || '';
        deployed = false;
        legacyAddr = storedAcct;
        writePref('quantumsafe_legacy_account', address, activeChainId, storedAcct);
        if (targetAcct) writePref('quantumsafe_smart_account', address, activeChainId, targetAcct);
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

      const discovered = predictedIsCurrent ? [] : await discoverRetiredAccounts(address, activeChainId);
      if (cancelled) return;
      const currentFactory = (predictedNew || '').toLowerCase();
      const retiredCandidates = [];
      const retiredSeen = new Set();
      const pushRetired = (item) => {
        if (!item?.address) return;
        const k = String(item.address).toLowerCase();
        if (!k || retiredSeen.has(k)) return;
        if (currentFactory && k === currentFactory) return;
        if (isLegacySkipped(address, activeChainId, k)) return;
        retiredSeen.add(k);
        retiredCandidates.push(item);
      };
      for (const item of discovered) pushRetired(item);
      if (legacyAddr) pushRetired({ address: legacyAddr, salt: 0n });

      if (!targetAcct) {
        setAccountSalt(currentSalt);
        setSmartAccountAddress('');
        setIsAccountDeployed(false);
        setIsFactoryAccountDeployed(false);
        setActiveValidator('ecdsa');
        const fundedEmpty = await rankRetiredForRescue(
          await fundedRetiredAccounts(retiredCandidates, activeChainId),
          address,
          activeChainId
        );
        if (cancelled) return;
        setLegacyAccounts(fundedEmpty);
        setLegacyAccountAddress(fundedEmpty[0]?.address || '');
        setLegacyWotsSeedMissing(!!(fundedEmpty[0]?.rescue?.isPq && !fundedEmpty[0]?.rescue?.canSign));
        if (fundedEmpty[0]?.address) {
          writePref('quantumsafe_legacy_account', address, activeChainId, fundedEmpty[0].address);
        } else {
          clearPref('quantumsafe_legacy_account', address, activeChainId);
        }
        setNeedsMigration(fundedEmpty.length > 0);
        setLegacyMoved(fundedEmpty[0] ? readLegacyMoved(address, activeChainId, fundedEmpty[0].address) : null);
        setLegacyDustOnly(retiredCandidates.length > 0 && fundedEmpty.length === 0);
        setLegacyRescueBuffer(fundedEmpty[0]?.buffer ?? null);
        setLocallyBurnedLeaves(0); setMessageSpentLeaves(0);
        setWotsLedgerDamaged(false);
        setKeyBatch(1);
        return;
      }

      setAccountSalt(currentSalt);
      setSmartAccountAddress(targetAcct);
      setIsAccountDeployed(deployed);

      if (deployed) {
        const onChainEp = await getAccountEntryPoint(targetAcct, activeChainId);
        if (cancelled) return;
        const stale =
          onChainEp &&
          contractAddresses.entryPoint &&
          onChainEp.toLowerCase() !== contractAddresses.entryPoint.toLowerCase();

        if (stale) pushRetired({ address: targetAcct, entryPoint: onChainEp, salt: currentSalt });

        const refreshRetired = async () => {
          if (cancelled) return;
          if (predictedIsCurrent) {
            const discoveredLater = await discoverRetiredAccounts(address, activeChainId);
            if (cancelled) return;
            for (const item of discoveredLater) pushRetired(item);
          }
          const funded = await fundedRetiredAccounts(retiredCandidates, activeChainId);
          if (cancelled) return;
          const ranked = await rankRetiredForRescue(funded, address, activeChainId);
          if (cancelled) return;
          const primaryOld = ranked[0]?.address || '';
          setLegacyAccounts(ranked);
          setLegacyAccountAddress(primaryOld);
          setLegacyWotsSeedMissing(!!(ranked[0]?.rescue?.isPq && !ranked[0]?.rescue?.canSign));
          if (primaryOld) writePref('quantumsafe_legacy_account', address, activeChainId, primaryOld);
          else clearPref('quantumsafe_legacy_account', address, activeChainId);

          let showBanner = false;
          let dustOnly = retiredCandidates.length > 0 && funded.length === 0;
          let movedRec = null;
          if (primaryOld) {
            movedRec = readLegacyMoved(address, activeChainId, primaryOld);
            setLegacyRescueBuffer(ranked[0]?.buffer ?? 0n);
            showBanner = true;
          } else {
            setLegacyRescueBuffer(null);
            showBanner = false;
          }
          setLegacyMoved(movedRec);
          setLegacyDustOnly(dustOnly);
          setNeedsMigration(showBanner);

        };
        // Finish current-account readiness before scanning retired generations.
        if (predictedIsCurrent) retiredTask = refreshRetired;
        else await refreshRetired();

        const onChainVal = await getActiveValidator(targetAcct, activeChainId);
        if (cancelled) return;
        let isPq = false;
        if (onChainVal) {
          isPq = isKnownHashValidator(onChainVal, activeChainId) || detectValidatorMode(onChainVal, contractAddresses) === 'hybrid';
          setActiveValidator(detectValidatorMode(onChainVal, contractAddresses) === 'hybrid' ? 'hybrid' : isPq ? 'pq' : 'ecdsa');
          writePref('quantumsafe_validator', address, activeChainId, detectValidatorMode(onChainVal, contractAddresses) === 'hybrid' ? 'hybrid' : isPq ? 'pq' : 'ecdsa');
        }

        const retired = stale ? getPreviousGenerationByEntryPoint(onChainEp, activeChainId) : null;
        const retiredHash = retired?.hashBasedValidator;
        const hashForBatch = retiredHash || (detectValidatorMode(onChainVal, contractAddresses) === 'hybrid' ? contractAddresses.hybridValidator : contractAddresses.hashBasedValidator);
        if (isPq) {
          const savedBatch = readWotsBatchPref(activeChainId, targetAcct, hashForBatch);
          setKeyBatch(savedBatch !== null ? parseInt(savedBatch, 10) : 1);
        } else {
          setKeyBatch(1);
        }
        const budget = await getAvailableWotsLeaves(targetAcct, activeChainId, hashForBatch);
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
        setMessageSpentLeaves(budget.messageLeaves || 0);
        setWotsLedgerDamaged(!!budget.ledgerDamaged);
      } else {
        const fundedUndeployed = await rankRetiredForRescue(
          await fundedRetiredAccounts(retiredCandidates, activeChainId),
          address,
          activeChainId
        );
        if (cancelled) return;
        setLegacyAccounts(fundedUndeployed);
        setLegacyAccountAddress(fundedUndeployed[0]?.address || '');
        setLegacyWotsSeedMissing(!!(fundedUndeployed[0]?.rescue?.isPq && !fundedUndeployed[0]?.rescue?.canSign));
        if (fundedUndeployed[0]?.address) {
          writePref('quantumsafe_legacy_account', address, activeChainId, fundedUndeployed[0].address);
          setLegacyRescueBuffer(fundedUndeployed[0]?.buffer ?? 0n);
          setLegacyDustOnly(false);
          setLegacyMoved(readLegacyMoved(address, activeChainId, fundedUndeployed[0].address));
          setNeedsMigration(true);
        } else {
          clearPref('quantumsafe_legacy_account', address, activeChainId);
          setNeedsMigration(false);
          setLegacyMoved(null);
          setLegacyWotsSeedMissing(false);
          setLegacyDustOnly(retiredCandidates.length > 0);
          setLegacyRescueBuffer(null);
        }
        setActiveValidator('ecdsa');
        writePref('quantumsafe_validator', address, activeChainId, 'ecdsa');
        setSignaturesLeft(16);
        setLocallyBurnedLeaves(0); setMessageSpentLeaves(0);
        setWotsLedgerDamaged(false);
        setKeyBatch(1);
      }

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
          if (retiredTask) retiredTimer = setTimeout(() => {
            if (!cancelled) retiredTask().catch(() => { /* Retry on the next account refresh. */ });
          }, 0);
        }
      });
    return () => {
      cancelled = true;
      clearTimeout(retiredTimer);
      setIsAccountStateLoading(false);
    };
  }, [address, activeChainId, contractAddresses.hashBasedValidator, contractAddresses.entryPoint, contractAddresses.ecdsaValidator, contractAddresses.hybridValidator, accountResetEpoch]);

  useEffect(() => {
    if (!legacyAccountAddress || legacyBalanceData?.value == null) return;
    const dust = isUnspendableLegacyBalance(legacyBalanceData.value, legacyRescueBuffer ?? 0n);
    setLegacyDustOnly(dust);
    if (dust) {
      setNeedsMigration(false);
    } else {
      setNeedsMigration(true);
    }
  }, [legacyAccountAddress, legacyRescueBuffer, legacyBalanceData]);

  useEffect(() => {
    if (!legacyAccountAddress || !address) {
      setLegacyWotsSeedMissing(false);
      return undefined;
    }
    let cancelled = false;
    getLegacyRescueReadiness(legacyAccountAddress, address, activeChainId, [smartAccountAddress])
      .then((ready) => {
        if (!cancelled) setLegacyWotsSeedMissing(!!(ready.isPq && !ready.canSign));
      })
      .catch(() => {
        if (!cancelled) setLegacyWotsSeedMissing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [legacyAccountAddress, address, activeChainId, wotsUnlocked, wotsStoreEpoch, smartAccountAddress]);

  const ensureSupportedChain = async (resultChainId) => {
    if (isChainEnabled(resultChainId) || !switchChainAsync) return;
    try {
      await switchChainAsync({ chainId: DEFAULT_CHAIN_ID });
    } catch (switchErr) {
      console.warn('Network switch to QMS Testnet failed:', switchErr);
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

  const wotsIds = () => [...new Set([smartAccountAddress, legacyAccountAddress, address].filter(Boolean))];

  const backupFileName = (account, chain) =>
    `quantumsafe-wots-backup-${Number(chain)}-${String(account || 'account').slice(2, 8)}.json`;

  const promptBackupFilename = (defaultFilename) => new Promise((resolve) => {
    backupFilenameWaiter.current?.(null);
    backupFilenameWaiter.current = resolve;
    setBackupFilenamePrompt({ defaultFilename });
  });

  const downloadCurrentBackup = async (account, chain, ids, filename) => {
    const acc = account || vaultPrompt?.account || smartAccountAddress;
    const ch = chain || vaultPrompt?.chainId || activeChainId;
    const idList = ids || vaultPrompt?.ids || wotsIds();
    let doc = buildWotsBackup({ account: acc, candidateIds: idList, chainId: ch });
    doc = await sealBackupWalletExtras(doc);
    downloadWotsBackup(doc, filename || backupFileName(acc, ch));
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
    skipSigningExplanation() ? Promise.resolve(true) : new Promise((resolve, reject) => {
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
      if (cfg.mode === 'setup' || cfg.mode === 'migrate') {
        if (fields.passphrase !== fields.confirm) {
          const err = new Error('Those passphrases do not match.');
          err.code = 'WEAK_PASSPHRASE';
          throw err;
        }
        if (!fields.acknowledged) {
          const err = new Error(
            'Confirm that you saved your passphrase somewhere safe and understand it cannot be reset.'
          );
          err.code = 'WEAK_PASSPHRASE';
          throw err;
        }
      }
      if (cfg.mode === 'unlock') {
        await unlockWotsSession({
          passphrase: fields.usePasskey ? await unlockWithPasskey({ account: cfg.account, chainId: cfg.chainId }) : fields.passphrase,
          candidateIds: cfg.ids,
          chainId: cfg.chainId,
        });
      } else if (cfg.mode === 'setup') {
        setSessionPassphrase(fields.passphrase, { passphraseHint: fields.hint });
        setWotsStoreEpoch((n) => n + 1);
      } else if (cfg.mode === 'migrate') {
        const migrated = await migratePlaintextSeeds({
          candidateIds: cfg.ids,
          chainId: cfg.chainId,
          passphrase: fields.passphrase,
          passphraseHint: fields.hint,
        });
        setWotsStoreEpoch((n) => n + 1);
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
            relatedAddresses: cfg.ids,
          });
          setWotsStoreEpoch((n) => n + 1);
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
          relatedAddresses: cfg.ids,
          replace: true,
        });
        setWotsStoreEpoch((n) => n + 1);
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

  const ensureWotsPrepared = async (purpose = 'sign', opts = {}) => {
    const chainId = activeChainId;
    const account = opts.account || smartAccountAddress;
    const ids = [...new Set([...(opts.ids || wotsIds()), account].filter(Boolean))];
    if (!account && purpose !== 'restore') {
      const err = new Error('Create your account first.');
      err.code = 'ACCOUNT_NOT_DEPLOYED';
      throw err;
    }
    const listed = listWotsBatches(ids, MAX_WOTS_BATCH, chainId);
    const hasEnc = listed.some((b) => b.encrypted);
    const hasPlain = listed.some((b) => b.plaintext);
    const promptCfg = { purpose, account, ids, chainId };

    let downloadedBackup = false;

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
      return { downloadedBackup };
    }

    if (hasPlain) {
      await migrateRemainingPlaintext();
      if (!hasEnc) {
        downloadCurrentBackup(account, chainId, ids);
        downloadedBackup = true;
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
        downloadedBackup = true;
        await promptVault({ ...promptCfg, mode: 'backup-confirm' });
      }
    }
    return { downloadedBackup };
  };

  const backupWotsKeyAction = async () => {
    requireLiveAccount();
    const filename = await promptBackupFilename(backupFileName(smartAccountAddress, activeChainId));
    if (!filename) return null;
    const ids = wotsIds();
    const listed = listWotsBatches(ids, MAX_WOTS_BATCH, activeChainId);
    if (!listed.some((b) => b.encrypted)) {
      if (listed.some((b) => b.plaintext)) {
        await ensureWotsPrepared('sign');
      } else {
        const err = new Error(
          'This browser does not have the Winternitz OTS seeds that match the key on this smart account. Restore a backup or send from the browser where you turned on Winternitz OTS.'
        );
        err.code = 'WOTS_SEED_MISSING';
        throw err;
      }
    }
    let doc = buildWotsBackup({
      account: smartAccountAddress,
      candidateIds: ids,
      chainId: activeChainId,
    });
    doc = await sealBackupWalletExtras(doc);
    downloadWotsBackup(doc, filename);
    return doc;
  };

  const enablePasskeyUnlockAction = async () => {
    requireLiveAccount();
    await ensureWotsPrepared('sign');
    const result = await enrollPasskey({ account: smartAccountAddress, chainId: activeChainId,
      candidateIds: wotsIds(), passphrase: getSessionPassphrase() });
    setWotsStoreEpoch((n) => n + 1);
    return result;
  };

  const signAccountMessageAction = async ({ message, confirmedPq, expectedMode }) => {
    requireLiveAccount();
    if (usesWots(activeValidator)) await ensureWotsPrepared('sign');
    setIsActionLoading(true);
    try {
      return await signAccountMessage({ walletClient, accountAddress: smartAccountAddress, ownerAddress: address,
        chainId: activeChainId, message, confirmedPq, expectedMode });
    } finally {
      setIsActionLoading(false);
      await refreshWotsBudget().catch(() => {});
    }
  };

  const verifyAccountMessageAction = async ({ message, signature }) => {
    requireLiveAccount();
    return verifyAccountMessage({ accountAddress: smartAccountAddress, chainId: activeChainId, message, signature });
  };

  const changeWotsPassphraseAction = async ({
    currentPassphrase,
    newPassphrase,
    confirmPassphrase,
    passphraseHint,
  } = {}) => {
    requireWallet();
    requireSupportedChain();
    if (newPassphrase !== confirmPassphrase) {
      const err = new Error('Those new passphrases do not match.');
      err.code = 'WEAK_PASSPHRASE';
      throw err;
    }
    const result = await changeWotsPassphrase({
      candidateIds: wotsIds(),
      chainId: activeChainId,
      currentPassphrase,
      newPassphrase,
      passphraseHint,
    });
    setWotsStoreEpoch((n) => n + 1);
    return result;
  };

  const hasLocalEncryptedWots = useMemo(() => {
    const ids = [...new Set([smartAccountAddress, legacyAccountAddress, address].filter(Boolean))];
    if (!ids.length) return false;
    try {
      return listWotsBatches(ids, MAX_WOTS_BATCH, activeChainId).some(
        (b) => b.encrypted || b.conflict || b.conflict2
      );
    } catch {
      return false;
    }
  }, [smartAccountAddress, legacyAccountAddress, address, activeChainId, wotsStoreEpoch, wotsUnlocked, lastTxHash]);

  const wotsPassphraseHint = useMemo(() => {
    const ids = [...new Set([smartAccountAddress, legacyAccountAddress, address].filter(Boolean))];
    if (!ids.length) return '';
    try {
      return readVaultPassphraseHint({ candidateIds: ids, chainId: activeChainId });
    } catch {
      return '';
    }
  }, [smartAccountAddress, legacyAccountAddress, address, activeChainId, wotsStoreEpoch, wotsUnlocked, lastTxHash]);

  const startOverLocalAccountAction = () => {
    requireWallet();
    requireSupportedChain();
    const skip = [];
    for (const item of legacyAccounts || []) {
      if (item?.address) skip.push(item.address);
    }
    if (legacyAccountAddress) skip.push(legacyAccountAddress);
    if (
      smartAccountAddress &&
      legacyAccountAddress &&
      String(smartAccountAddress).toLowerCase() === String(legacyAccountAddress).toLowerCase()
    ) {
      skip.push(smartAccountAddress);
      clearPref('quantumsafe_smart_account', address, activeChainId);
    }
    skipLegacyAccounts(address, activeChainId, skip);
    setHasHiddenLegacyAccounts(hasSkippedLegacyAccounts(address, activeChainId));
    clearPref('quantumsafe_legacy_account', address, activeChainId);
    setLegacyAccounts([]);
    setLegacyAccountAddress('');
    setNeedsMigration(false);
    setLegacyWotsSeedMissing(false);
    setLegacyDustOnly(false);
    setLegacyMoved(null);
    setLegacyRescueBuffer(null);
    setAccountResetEpoch((n) => n + 1);
    return { skipped: skip.length };
  };

  const showSkippedLegacyAccountsAction = () => {
    requireWallet();
    requireSupportedChain();
    clearSkippedLegacyAccounts(address, activeChainId);
    setHasHiddenLegacyAccounts(false);
    setAccountResetEpoch((n) => n + 1);
    return { restored: true };
  };

  const selectLegacyAccountAction = (accountAddress) => {
    const want = String(accountAddress || '').toLowerCase();
    const list = Array.isArray(legacyAccounts) ? [...legacyAccounts] : [];
    const idx = list.findIndex((item) => String(item.address || '').toLowerCase() === want);
    if (idx < 0) return;
    const picked = list[idx];
    const ranked = [picked, ...list.filter((_, i) => i !== idx)];
    setLegacyAccounts(ranked);
    setLegacyAccountAddress(picked.address);
    setLegacyWotsSeedMissing(!!(picked.rescue?.isPq && !picked.rescue?.canSign));
    setLegacyRescueBuffer(picked.buffer ?? null);
    setNeedsMigration(true);
    setLegacyDustOnly(false);
    setLegacyMoved(address && activeChainId ? readLegacyMoved(address, activeChainId, picked.address) : null);
    writePref('quantumsafe_legacy_account', address, activeChainId, picked.address);
  };

  const restoreWotsKeyAction = async () => {
    requireWallet();
    requireSupportedChain();
    const account = legacyWotsSeedMissing
      ? (legacyAccountAddress || smartAccountAddress)
      : smartAccountAddress;
    const restore = await ensureWotsPrepared('restore', { account, ids: wotsIds() });
    setWotsStoreEpoch((n) => n + 1);
    if (legacyAccountAddress) {
      const ready = await getLegacyRescueReadiness(
        legacyAccountAddress,
        address,
        activeChainId,
        [smartAccountAddress, account]
      );
      setLegacyWotsSeedMissing(!!(ready.isPq && !ready.canSign));
      if (ready.isPq && !ready.canSign) {
        const err = new Error(
          'That backup restored, but it does not match the Winternitz OTS key on the old account. Use the JSON you downloaded when you turned on Winternitz OTS on that old account, on this same network. A backup from a newer account cannot move these funds.'
        );
        err.code = 'WOTS_BACKUP_MISMATCH';
        throw err;
      }
    }
    return restore;
  };

  const switchToChain = async (targetId) => {
    const id = Number(targetId);
    if (!isSupportedChain(id)) {
      throw new Error('Unsupported chain. Quantum Safe is currently live on QMS Testnet (19480).');
    }
    if (!isChainEnabled(id)) {
      const cfg = getChainConfig(id);
      throw new Error(`${cfg.name} is coming soon. Please use QMS Testnet (19480) for now.`);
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
    if (isConnected && chainId && !isChainEnabled(chainId) && switchChainAsync) {
      switchChainAsync({ chainId: DEFAULT_CHAIN_ID }).catch((err) => {
        console.warn('Auto-switch to QMS Testnet (inactive or unsupported wallet chain):', err);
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
        `Switch to QMS Testnet (19480) first. Base Sepolia and Arbitrum Sepolia are coming soon. This wallet is on chain ${chainId}.`
      );
      err.code = 'WRONG_NETWORK';
      throw err;
    }
  };

  const requireLiveAccount = () => {
    requireWallet();
    requireSupportedChain();
    if (isAccountStateLoading || accountStateReadyKeyRef.current !== `${address}:${activeChainId}`) {
      const err = new Error('Your account is still being checked. Wait a moment before trying again.');
      err.code = 'ACCOUNT_STATE_LOADING';
      throw err;
    }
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
          const isPq = usesWots(detectValidatorMode(onChainVal, contractAddresses));
          setActiveValidator(detectValidatorMode(onChainVal, contractAddresses));
          const oldAddr = legacyAccountAddress && legacyAccountAddress.toLowerCase() !== existing.address.toLowerCase()
            ? legacyAccountAddress
            : '';
          if (oldAddr) {
            const oldBal = await getPublicClient(activeChainId).getBalance({ address: oldAddr });
            const buffer = await estimateLegacyRescueGasBuffer(oldAddr, activeChainId);
            setNeedsMigration(!isUnspendableLegacyBalance(oldBal, buffer));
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
        setNeedsMigration(!isUnspendableLegacyBalance(oldBal, buffer));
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

  const v2RefreshSeqRef = useRef(0);
  const refreshV2StateAction = useCallback(async () => {
    const seq = ++v2RefreshSeqRef.current;
    const isLatest = () => seq === v2RefreshSeqRef.current;
    if (!smartAccountAddress || !isAccountDeployed) {
      setAccountVersion('');
      setIsV2Account(false);
      setPendingValidatorSwitch(null);
      setRecoveryState({
        supported: false,
        configured: false,
        recoveryRoot: '',
        recoveryEpoch: 0,
        usedCount: 0,
        remainingCount: 16,
        usedLeaves: [],
      });
      return null;
    }
    const [verRes, pendRes, recRes] = await Promise.all([
      getAccountVersion(smartAccountAddress, activeChainId),
      getPendingValidatorSwitch(smartAccountAddress, activeChainId),
      getRecoveryStateOnChain(smartAccountAddress, activeChainId),
    ]);
    if (!isLatest()) return null;
    setAccountVersion(verRes.version || '');
    setIsV2Account(!!verRes.isV2);
    setPendingValidatorSwitch(pendRes.supported ? pendRes.pending : null);
    setRecoveryState({
      supported: !!recRes.supported,
      ...recRes.state,
      usedLeaves: recRes.usedLeaves || [],
    });
    return { verRes, pendRes, recRes };
  }, [smartAccountAddress, isAccountDeployed, activeChainId, contractAddresses.hashBasedValidator, activeValidator]);

  useEffect(() => {
    refreshV2StateAction();
  }, [refreshV2StateAction, lastTxHash, lastUserOpHash]);

  const refreshSessionKeysAction = useCallback(async () => {
    const seq = ++sessionRefreshSeq.current;
    if (!smartAccountAddress || !isAccountDeployed) {
      setSessionState({ supported: false, keys: [], account: '', chainId: 0 });
      return;
    }
    const snapshot = await fetchSessionKeysSnapshot(smartAccountAddress, activeChainId);
    if (seq === sessionRefreshSeq.current) setSessionState({ ...snapshot, account: smartAccountAddress, chainId: activeChainId });
  }, [smartAccountAddress, isAccountDeployed, activeChainId]);

  useEffect(() => {
    refreshSessionKeysAction();
    const timer = setInterval(refreshSessionKeysAction, 15000);
    return () => { ++sessionRefreshSeq.current; clearInterval(timer); };
  }, [refreshSessionKeysAction, lastTxHash, lastUserOpHash]);

  const changeSessionKeyAction = async ({ revoke = false, keyAddress, policy }) => {
    requireLiveAccount();
    if (!(await getSessionKeysSupport(smartAccountAddress, activeChainId))) throw new Error('Session keys are available on v2 deploy.');
    if (!revoke) validateSessionPolicy(policy, smartAccountAddress);
    if (usesWots(activeValidator)) await ensureWotsPrepared('sign');
    setIsActionLoading(true);
    setLastError('');
    try {
      const local = revoke ? null : createLocalSessionKey(activeChainId, smartAccountAddress);
      const result = await manageSessionKey({ walletClient, accountAddress: smartAccountAddress, ownerAddress: address,
        keyAddress: revoke ? keyAddress : local.keyAddress, policy, revoke, usePaymaster: isPaymasterSponsored,
        chainId: activeChainId, onBeforeEcdsaSign: promptEcdsaSignExplain });
      if (result.txHash) setLastTxHash(result.txHash);
      if (result.userOpHash) setLastUserOpHash(result.userOpHash);
      logActivity({ type: 'session', txHash: result.txHash, userOpHash: result.userOpHash, title: revoke ? 'Revoked session key' : 'Authorized scoped session key' });
      return result;
    } catch (err) {
      if (!isCanceledByUser(err)) setLastError(err?.shortMessage || err?.message || 'Session key action failed');
      throw err;
    } finally {
      setIsActionLoading(false);
      refreshWotsBudget();
      await refreshSessionKeysAction();
      refetchSmartBalance?.();
    }
  };

  const createSessionKeyAction = (policy) => changeSessionKeyAction({ policy });
  const revokeSessionKeyAction = (keyAddress) => changeSessionKeyAction({ revoke: true, keyAddress });
  const clearSessionKeyLocallyAction = async (keyAddress) => {
    clearLocalSessionKey(activeChainId, smartAccountAddress, keyAddress);
    await refreshSessionKeysAction();
  };

  const proposeValidatorSwitchAction = async (newScheme = 'pq', usePaymaster = true) => {
    requireLiveAccount();
    const wantPq = usesWots(newScheme);
    if (newScheme === 'hybrid' && !hybridAvailable(contractAddresses)) throw new Error('Hybrid is available on v2 deploy');
    if (newScheme === activeValidator) {
      const err = new Error(
        wantPq
          ? 'Winternitz OTS is already active on this smart account.'
          : 'ECDSA is already active on this smart account.'
      );
      err.code = 'ALREADY_ACTIVE';
      throw err;
    }
    let prep = { downloadedBackup: false };
    if (wantPq) {
      prep = (await ensureWotsPrepared('enable')) || prep;
    } else if (usesWots(activeValidator)) {
      prep = (await ensureWotsPrepared('sign')) || prep;
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      let pqBatch = null;
      if (wantPq) {
        pqBatch = await prepareNextPqBatch({
          accountAddress: smartAccountAddress,
          ownerAddress: address,
          chainId: activeChainId,
        });
        if (!prep.downloadedBackup) {
          await downloadCurrentBackup(smartAccountAddress, activeChainId, wotsIds());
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
      }
      const result = await proposeValidatorSwitch({
        walletClient,
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        newValidator: newScheme,
        usePaymaster,
        chainId: activeChainId,
        pqBatch,
        onBeforeEcdsaSign: promptEcdsaSignExplain,
      });
      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);
      if (result?.txHash) {
        logActivity({
          type: 'switch',
          txHash: result.txHash,
          userOpHash: result.userOpHash,
          title: `Proposed switch to ${newScheme === 'hybrid' ? 'Hybrid (ECDSA + WOTS)' : wantPq ? 'Winternitz OTS' : 'ECDSA'} (24h)`,
        });
      }
      await refreshV2StateAction();
      return result;
    } catch (err) {
      if (!isCanceledByUser(err)) {
        setLastError(err?.shortMessage || err?.message || 'Propose validator switch failed');
      }
      throw err;
    } finally {
      setIsActionLoading(false);
      refreshWotsBudget();
    }
  };

  const executeValidatorSwitchAction = async (usePaymaster = true) => {
    requireLiveAccount();
    if (usesWots(activeValidator)) {
      await ensureWotsPrepared('sign');
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      const result = await executeValidatorSwitch({
        walletClient,
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        usePaymaster,
        chainId: activeChainId,
        onBeforeEcdsaSign: promptEcdsaSignExplain,
      });
      const isPq = usesWots(result?.targetScheme);
      setActiveValidator(result.targetScheme);
      writePref('quantumsafe_validator', address, activeChainId, result.targetScheme);
      if (isPq && result?.nextBatch) {
        setKeyBatch(result.nextBatch);
        setSignaturesLeft(16);
        setLocallyBurnedLeaves(0); setMessageSpentLeaves(0);
        writePref('quantumsafe_sigs', address, activeChainId, '16');
        writeWotsBatchPref(activeChainId, smartAccountAddress, (result?.targetValidator || activeWotsValidatorAddress), result.nextBatch);
      }
      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);
      if (result?.txHash) {
        logActivity({
          type: 'switch',
          txHash: result.txHash,
          userOpHash: result.userOpHash,
          title: isPq ? 'Executed switch to Winternitz OTS' : 'Executed switch to ECDSA',
        });
      }
      await refreshV2StateAction();
      refetchBalance?.();
      refetchSmartBalance?.();
      return result;
    } catch (err) {
      if (!isCanceledByUser(err)) {
        setLastError(err?.shortMessage || err?.message || 'Execute validator switch failed');
      }
      throw err;
    } finally {
      setIsActionLoading(false);
      refreshWotsBudget();
    }
  };

  const cancelValidatorSwitchAction = async (usePaymaster = true) => {
    requireLiveAccount();
    if (usesWots(activeValidator)) {
      await ensureWotsPrepared('sign');
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      const result = await cancelValidatorSwitch({
        walletClient,
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        usePaymaster,
        chainId: activeChainId,
        onBeforeEcdsaSign: promptEcdsaSignExplain,
      });
      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);
      if (result?.txHash) {
        logActivity({
          type: 'switch',
          txHash: result.txHash,
          userOpHash: result.userOpHash,
          title: 'Canceled pending validator switch',
        });
      }
      await refreshV2StateAction();
      return result;
    } catch (err) {
      if (!isCanceledByUser(err)) {
        setLastError(err?.shortMessage || err?.message || 'Cancel validator switch failed');
      }
      throw err;
    } finally {
      setIsActionLoading(false);
      refreshWotsBudget();
    }
  };

  const generateRecoveryBackupAction = async (passphrase) => {
    requireLiveAccount();
    const res = await generateRecoveryBackup({
      accountAddress: smartAccountAddress,
      chainId: activeChainId,
      passphrase,
      hashBasedValidator: activeValidator === 'hybrid' ? contractAddresses.hybridValidator : contractAddresses.hashBasedValidator,
    });
    const filename = `quantumsafe-pq-recovery-${Number(activeChainId)}-${smartAccountAddress.slice(2, 8)}.json`;
    downloadWotsBackup(res.backupDoc, filename);
    return res;
  };

  const commitRecoveryRootAction = async (recoveryRoot, usePaymaster = true) => {
    requireLiveAccount();
    if (usesWots(activeValidator)) {
      await ensureWotsPrepared('sign');
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      const result = await commitRecoveryRoot({
        walletClient,
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        recoveryRoot,
        usePaymaster,
        chainId: activeChainId,
        onBeforeEcdsaSign: promptEcdsaSignExplain,
      });
      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);
      if (result?.txHash) {
        logActivity({
          type: 'recovery',
          txHash: result.txHash,
          userOpHash: result.userOpHash,
          title: 'Updated PQ recovery root',
        });
      }
      await refreshV2StateAction();
      return result;
    } catch (err) {
      if (!isCanceledByUser(err)) {
        setLastError(err?.shortMessage || err?.message || 'Failed to commit recovery root');
      }
      throw err;
    } finally {
      setIsActionLoading(false);
      refreshWotsBudget();
    }
  };

  const recoverPqRootAction = async ({ backupDoc, passphrase }) => {
    requireLiveAccount();
    const prep = (await ensureWotsPrepared('enable')) || { downloadedBackup: false };
    setIsActionLoading(true);
    setLastError('');
    try {
      const newPqBatch = await prepareNextPqBatch({
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        chainId: activeChainId,
      });
      if (!prep.downloadedBackup) {
        await downloadCurrentBackup(smartAccountAddress, activeChainId, wotsIds());
      }
      const result = await recoverPqRootWithBackup({
        walletClient,
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        backupDoc,
        passphrase,
        chainId: activeChainId,
        newPqBatch,
      });
      if (result?.newBatch) {
        setKeyBatch(result.newBatch);
        setSignaturesLeft(16);
        setLocallyBurnedLeaves(0); setMessageSpentLeaves(0);
        writePref('quantumsafe_sigs', address, activeChainId, '16');
        writeWotsBatchPref(activeChainId, smartAccountAddress, (result?.targetValidator || activeWotsValidatorAddress), result.newBatch);
      }
      if (result?.txHash) {
        setLastTxHash(result.txHash);
        logActivity({
          type: 'reseed',
          txHash: result.txHash,
          title: `Recovered PQ root to batch #${result.newBatch}`,
        });
      }
      await refreshV2StateAction();
      return result;
    } catch (err) {
      if (!isCanceledByUser(err)) {
        setLastError(err?.shortMessage || err?.message || 'PQ root recovery failed');
      }
      throw err;
    } finally {
      setIsActionLoading(false);
      refreshWotsBudget();
    }
  };

  const switchValidatorAction = async (newScheme = 'pq', usePaymaster = true) => {
    if (isV2Account) {
      return proposeValidatorSwitchAction(newScheme, usePaymaster);
    }
    requireLiveAccount();
    const wantPq = usesWots(newScheme);
    if (newScheme === 'hybrid' && !hybridAvailable(contractAddresses)) throw new Error('Hybrid is available on v2 deploy');
    if (newScheme === activeValidator) {
      const err = new Error(
        wantPq
          ? 'Winternitz OTS is already active on this smart account.'
          : 'ECDSA is already active on this smart account.'
      );
      err.code = 'ALREADY_ACTIVE';
      throw err;
    }
    let prep = { downloadedBackup: false };
    if (wantPq) {
      prep = (await ensureWotsPrepared('enable')) || prep;
    } else if (usesWots(activeValidator)) {
      prep = (await ensureWotsPrepared('sign')) || prep;
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      const isPq = usesWots(newScheme);
      let pqBatch = null;
      if (isPq) {
        pqBatch = await prepareNextPqBatch({
          accountAddress: smartAccountAddress,
          ownerAddress: address,
          chainId: activeChainId,
        });
        if (!prep.downloadedBackup) {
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
      }
      const result = await switchValidator({
        walletClient,
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        newValidator: newScheme,
        usePaymaster,
        chainId: activeChainId,
        pqBatch,
        onBeforeEcdsaSign: promptEcdsaSignExplain,
      });

      setActiveValidator(newScheme);
      writePref('quantumsafe_validator', address, activeChainId, newScheme);
      if (isPq && (result?.nextBatch || pqBatch?.batchNumber)) {
        const nextBatch = result?.nextBatch || pqBatch.batchNumber;
        setKeyBatch(nextBatch);
        setSignaturesLeft(16);
        setLocallyBurnedLeaves(0); setMessageSpentLeaves(0);
        writePref('quantumsafe_sigs', address, activeChainId, '16');
        writeWotsBatchPref(activeChainId, smartAccountAddress, (result?.targetValidator || activeWotsValidatorAddress), nextBatch);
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
      setLocallyBurnedLeaves(0); setMessageSpentLeaves(0);
      return;
    }
    setSignaturesLeft(budget.remaining);
    setLocallyBurnedLeaves(budget.locallyBurned || 0);
    setMessageSpentLeaves(budget.messageLeaves || 0);
    if (address) {
      writePref('quantumsafe_sigs', address, activeChainId, String(budget.remaining));
    }
  };

  const pendingRefreshSeqRef = useRef(0);
  const refreshPendingUserOp = useCallback(async () => {
    const seq = ++pendingRefreshSeqRef.current;
    const isLatest = () => seq === pendingRefreshSeqRef.current;
    const acct = smartAccountAddress;
    const chain = activeChainId;
    if (!acct) {
      setPendingUserOp(null);
      return null;
    }
    const pending = readPendingUserOp(chain, acct);
    // Update synchronously so a chain/account switch never shows another scope's op.
    setPendingUserOp(pending || null);
    if (!pending) return null;
    try {
      const nonce = await getNonceOrThrow(acct, chain, pending.entryPoint);
      if (pendingNonceUsed(pending.userOp?.nonce, nonce)) {
        clearPendingUserOp(chain, acct);
        if (isLatest()) setPendingUserOp(null);
        return null;
      }
    } catch {
      /* keep showing the saved op if nonce cannot be read */
    }
    if (!isLatest()) return pending;
    setPendingUserOp(readPendingUserOp(chain, acct) || null);
    return pending;
  }, [smartAccountAddress, activeChainId]);

  // Never expose a saved op that belongs to a different chain or smart account.
  const scopedPendingUserOp = useMemo(() => {
    if (!pendingUserOp || !smartAccountAddress) return null;
    if (Number(pendingUserOp.chainId) !== Number(activeChainId)) return null;
    if (String(pendingUserOp.account || '').toLowerCase() !== String(smartAccountAddress).toLowerCase()) {
      return null;
    }
    return pendingUserOp;
  }, [pendingUserOp, smartAccountAddress, activeChainId]);

  useEffect(() => {
    refreshPendingUserOp();
  }, [refreshPendingUserOp, lastTxHash, lastUserOpHash, isActionLoading]);

  const refreshWotsBudget = (accountAddr, validator) => {
    const acct = accountAddr || smartAccountAddress;
    if (!acct) return Promise.resolve();
    return getAvailableWotsLeaves(acct, activeChainId, validator).then(applyWotsBudget);
  };

  const consumeSignature = () => {
    if (usesWots(activeValidator)) {
      setSignaturesLeft((prev) => {
        const next = Math.max(0, prev - 1);
        if (address) {
          writePref('quantumsafe_sigs', address, activeChainId, next.toString());
        }
        return next;
      });
    }
  };

  const reseedKeyAction = async (opts = {}) => {
    requireLiveAccount();
    if (!usesWots(activeValidator)) {
      const err = new Error('Reseed only works while Winternitz OTS is active. Switch to Winternitz OTS first.');
      err.code = 'WRONG_VALIDATOR';
      throw err;
    }
    opts?.onStage?.(0);
    await ensureWotsPrepared('reseed');
    opts?.onStage?.(1);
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
      writeWotsBatchPref(activeChainId, smartAccountAddress, (result?.targetValidator || activeWotsValidatorAddress), nextBatch);
      setLocallyBurnedLeaves(0); setMessageSpentLeaves(0);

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
      (legacyAccounts[0]?.address &&
        (!smartAccountAddress || legacyAccounts[0].address.toLowerCase() !== smartAccountAddress.toLowerCase())
        ? legacyAccounts[0].address
        : null) ||
      (legacyAccountAddress &&
      (!smartAccountAddress || legacyAccountAddress.toLowerCase() !== smartAccountAddress.toLowerCase())
        ? legacyAccountAddress
        : smartAccountAddress);
    if (!from) {
      const err = new Error('No old smart account to move funds from.');
      err.code = 'ACCOUNT_NOT_DEPLOYED';
      throw err;
    }
    if (!needsMigration && legacyDustOnly) {
      throw new Error('This account is already on the current EntryPoint. Use Send to move funds.');
    }
    const readiness = await getLegacyRescueReadiness(from, address, activeChainId, [
      smartAccountAddress,
      legacyAccountAddress,
    ]);
    if (readiness.isPq && !readiness.canSign) {
      const err = new Error(
        'This browser does not have the Winternitz OTS seeds that match the key on this smart account. Sends cannot be signed until those local keys are present (they were created when you first enabled Winternitz OTS on this device).'
      );
      err.code = 'WOTS_SEED_MISSING';
      throw err;
    }
    if (readiness.isPq) {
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

      setLegacyAccountAddress(from);
      writePref('quantumsafe_legacy_account', address, activeChainId, from);

      const newAddr = predicted || factoryPredictedAddress;
      let liveNew = false;
      if (newAddr) {
        liveNew = await checkIsAccountDeployed(newAddr, activeChainId);
        if (liveNew) {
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
      const dustOnly = isUnspendableLegacyBalance(oldBal, buffer);
      const remaining = await fundedRetiredAccounts(
        (legacyAccounts.length ? legacyAccounts : []).filter(
          (item) => item.address && item.address.toLowerCase() !== from.toLowerCase()
        ),
        activeChainId
      );
      setLegacyAccounts(remaining);
      setLegacyAccountAddress(remaining[0]?.address || '');
      if (remaining[0]?.address) {
        writePref('quantumsafe_legacy_account', address, activeChainId, remaining[0].address);
      } else {
        clearPref('quantumsafe_legacy_account', address, activeChainId);
      }
      setLegacyRescueBuffer(remaining[0]?.buffer ?? buffer);
      setLegacyDustOnly(dustOnly && remaining.length === 0);
      const newLive = liveNew || (newAddr ? await checkIsAccountDeployed(newAddr, activeChainId) : false);
      if (newLive) setIsFactoryAccountDeployed(true);
      setNeedsMigration(remaining.length > 0 || (!dustOnly && !newLive));

      const budgetAcct = newLive ? newAddr : (isFactoryAccountDeployed ? smartAccountAddress : '');
      if (budgetAcct && budgetAcct.toLowerCase() !== from.toLowerCase()) {
        refreshWotsBudget(budgetAcct);
      }

      refetchBalance?.();
      refetchSmartBalance?.();
      refetchPredictedBalance?.();
      return {
        ...result,
        remainingLegacyCount: remaining.length,
        nextLegacyAddress: remaining[0]?.address || '',
      };
    } catch (err) {
      if (!isCanceledByUser(err)) {
        console.error('rescueLegacyFundsAction error:', err);
        const msg = err?.shortMessage || err?.message || 'Could not move funds from the old account.';
        setLastError(msg);
      }
      throw err;
    } finally {
      setIsActionLoading(false);
      const budgetAcct = factoryPredictedAddress || smartAccountAddress;
      if (budgetAcct && budgetAcct.toLowerCase() !== from.toLowerCase()) {
        refreshWotsBudget(budgetAcct);
      }
    }
  };

  const sendTransferAction = async ({
    recipient,
    amount,
    usePaymaster = true,
    tokenAddress = null,
    tokenDecimals = 18,
    tokenSymbol = '',
    sessionKeyAddress = null,
  }) => {
    requireLiveAccount();
    if (!sessionKeyAddress && usesWots(activeValidator)) {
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
        usePaymaster: usePaymaster && sponsorSendsEnabled,
        salt: accountSalt,
        chainId: activeChainId,
        onBeforeEcdsaSign: promptEcdsaSignExplain,
        tokenAddress,
        tokenDecimals,
        tokenSymbol,
        sessionKeyAddress,
      });

      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);
      if (result?.txHash) {
        const sendSymbol = result.tokenSymbol || tokenSymbol || nativeSymbol;
        const unconfirmed = !!result.tokenBalanceUnchanged;
        logActivity({
          type: 'send',
          txHash: result.txHash,
          userOpHash: result.userOpHash,
          amount: result.amountQms || amount,
          to: result.recipientAddress || recipient,
          symbol: sendSymbol,
          tokenAddress: result.tokenAddress || tokenAddress || '',
          success: !unconfirmed,
          unconfirmed,
          note: unconfirmed
            ? result.tokenBalanceNote ||
              'The UserOp mined, but the token balance did not decrease. Treat this send as unconfirmed.'
            : '',
          title: unconfirmed
            ? `Token send unconfirmed (${result.amountQms || amount} ${sendSymbol})`
            : `Sent ${result.amountQms || amount} ${sendSymbol}`,
        });
      }

      if (!result.sessionKeyUsed) consumeSignature();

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
      refreshSessionKeysAction();
      refreshPendingUserOp();
    }
  };

  const sendBatchTransferAction = async ({ rows, usePaymaster = true, sessionKeyAddress = null }) => {
    if (sessionKeyAddress) throw new Error('Session keys support single native transfers only.');
    requireLiveAccount();
    if (usesWots(activeValidator)) await ensureWotsPrepared('sign');
    setIsActionLoading(true);
    setLastError('');
    try {
      const result = await sendBatchTransfer({ walletClient, accountAddress: smartAccountAddress, ownerAddress: address,
        rows, chainId: activeChainId, salt: accountSalt, usePaymaster: usePaymaster && sponsorSendsEnabled, onBeforeEcdsaSign: promptEcdsaSignExplain });
      setLastTxHash(result.txHash);
      setLastUserOpHash(result.userOpHash);
      logActivity({ type: 'batch', txHash: result.txHash, userOpHash: result.userOpHash, batch: result.batch,
        title: result.batchUnconfirmed ? 'Batch token movements unconfirmed' : 'Batch sent to ' + result.batch.rows.length + ' recipients',
        unconfirmed: result.batchUnconfirmed, success: !result.batchUnconfirmed,
        note: result.batchUnconfirmed ? 'The UserOp mined, but token balance changes could not be verified. Check the receipt before retrying.' : '' });
      consumeSignature();
      refetchBalance?.(); refetchSmartBalance?.();
      return result;
    } catch (err) {
      if (err.batch && err.txHash) {
        setLastTxHash(err.txHash);
        logActivity({ type: 'batch', batch: err.batch, txHash: err.txHash, userOpHash: err.userOpHash,
          success: false, title: 'Batch execution failed', note: 'Check the mined receipt; reverted batches do not make partial transfers.' });
      }
      if (!isCanceledByUser(err)) setLastError(err?.shortMessage || err?.message || 'Batch send failed');
      throw err;
    } finally {
      setIsActionLoading(false); refreshWotsBudget(); refreshPendingUserOp();
    }
  };

  const executeAccountCallsAction = async ({ calls, usePaymaster = true, sessionKeyAddress = null }) => {
    if (sessionKeyAddress) throw new Error('Use your primary key for swaps and approvals.');
    requireLiveAccount();
    if (usesWots(activeValidator)) await ensureWotsPrepared('sign');
    setIsActionLoading(true); setLastError('');
    try {
      const result = await executeAccountCalls({ walletClient, accountAddress: smartAccountAddress, ownerAddress: address,
        calls, chainId: activeChainId, salt: accountSalt, usePaymaster: usePaymaster && sponsorSendsEnabled, onBeforeEcdsaSign: promptEcdsaSignExplain });
      setLastTxHash(result.txHash); setLastUserOpHash(result.userOpHash);
      logActivity({ ...result.activity, txHash: result.txHash, userOpHash: result.userOpHash });
      consumeSignature(); refetchBalance?.(); refetchSmartBalance?.();
      return result;
    } catch (err) {
      if (!isCanceledByUser(err)) setLastError(err?.shortMessage || err?.message || 'Contract action failed');
      throw err;
    } finally { setIsActionLoading(false); refreshWotsBudget(); refreshPendingUserOp(); }
  };
  const revokeTokenApprovalAction = async ({ tokenAddress, spender }) => {
    if (!isQwapSupportedChain(activeChainId)) throw new Error('Token approvals are available on QMS Testnet only.');
    return executeAccountCallsAction({ calls: [{ to: getAddress(tokenAddress), value: 0n,
      data: encodeFunctionData({ abi: QWAP_APPROVAL_ABI, functionName: 'approve', args: [getAddress(spender), 0n] }) }] });
  };

  const resendPendingUserOpAction = async () => {
    requireLiveAccount();
    setIsActionLoading(true);
    setLastError('');
    try {
      const result = await resubmitPendingUserOp({
        walletClient,
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        chainId: activeChainId,
      });
      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);
      if (result?.txHash) {
        const sendSymbol = result.tokenSymbol || nativeSymbol;
        logActivity({
          type: result.activity?.type || (result.batch ? 'batch' : 'send'),
          note: result.activity?.note || '',
          batch: result.batch || null,
          unconfirmed: !!result.batchUnconfirmed,
          success: !result.batchUnconfirmed,
          txHash: result.txHash,
          userOpHash: result.userOpHash,
          amount: result.amountQms || '',
          to: result.recipientAddress || '',
          symbol: sendSymbol,
          tokenAddress: result.tokenAddress || '',
          title: result.activity?.title || (result.batch ? (result.batchUnconfirmed ? 'Batch token movements unconfirmed' : 'Batch sent to ' + result.batch.rows.length + ' recipients') : result.amountQms
            ? `Sent ${result.amountQms} ${sendSymbol}`
            : 'Resent signed UserOp'),
        });
      }
      refetchBalance?.();
      refetchSmartBalance?.();
      await refreshPendingUserOp();
      return result;
    } catch (err) {
      if (err.batch && err.txHash) {
        setLastTxHash(err.txHash);
        logActivity({ type: 'batch', batch: err.batch, txHash: err.txHash, userOpHash: err.userOpHash,
          success: false, title: 'Batch execution failed', note: 'Check the mined receipt; reverted batches do not make partial transfers.' });
      }
      if (!isCanceledByUser(err)) {
        const msg = err?.shortMessage || err?.message || 'Pending UserOp resend failed';
        setLastError(msg);
      }
      throw err;
    } finally {
      setIsActionLoading(false);
      refreshWotsBudget();
      refreshPendingUserOp();
    }
  };

  const abandonPendingUserOpAction = async () => {
    if (smartAccountAddress) {
      abandonPendingUserOp(activeChainId, smartAccountAddress);
    }
    await refreshPendingUserOp();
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
    setSponsorSendsEnabled,
    enablePasskeyUnlockAction, signAccountMessageAction, verifyAccountMessageAction,
    sendBatchTransferAction,
    executeAccountCallsAction, revokeTokenApprovalAction,
    createSessionKeyAction, revokeSessionKeyAction, clearSessionKeyLocallyAction, refreshSessionKeysAction,
    consumeSignature,
    reseedKeyAction,
    connectBrowser,
    connectWalletConnect,
    disconnect,
    switchToChain,
    switchToQms,
    deployAccountAction,
    switchValidatorAction,
    proposeValidatorSwitchAction,
    executeValidatorSwitchAction,
    cancelValidatorSwitchAction,
    generateRecoveryBackupAction,
    commitRecoveryRootAction,
    recoverPqRootAction,
    refreshV2StateAction,
    sendTransferAction,
    resendPendingUserOpAction,
    abandonPendingUserOpAction,
    rescueLegacyFundsAction,
    depositAction,
    topUpPaymasterAction,
    backupWotsKeyAction,
    changeWotsPassphraseAction,
    restoreWotsKeyAction,
    selectLegacyAccountAction,
    startOverLocalAccountAction,
    showSkippedLegacyAccountsAction,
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
      isQuantumSafe: usesWots(activeValidator),
      signaturesLeft,
      locallyBurnedLeaves,
      messageSpentLeaves,
      wotsLedgerDamaged,
      keyBatch,
      isKeyLowWarning: usesWots(activeValidator) && !wotsLedgerDamaged && signaturesLeft > 0 && signaturesLeft <= 2,
      isRotationPrompt: usesWots(activeValidator) && !wotsLedgerDamaged && signaturesLeft > 0 && signaturesLeft <= 2,
      isLastKeyReserved: usesWots(activeValidator) && !wotsLedgerDamaged && signaturesLeft === 1,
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
      smartAccountBalanceWei: smartAccountBalance?.value ?? 0n,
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
        isV2Account,
        needsMigration,
        isFactoryAccountDeployed,
      }),
      deployAccountAction: call('deployAccountAction'),
      switchValidatorAction: call('switchValidatorAction'),
      proposeValidatorSwitchAction: call('proposeValidatorSwitchAction'),
      executeValidatorSwitchAction: call('executeValidatorSwitchAction'),
      cancelValidatorSwitchAction: call('cancelValidatorSwitchAction'),
      generateRecoveryBackupAction: call('generateRecoveryBackupAction'),
      commitRecoveryRootAction: call('commitRecoveryRootAction'),
      recoverPqRootAction: call('recoverPqRootAction'),
      refreshV2StateAction: call('refreshV2StateAction'),
      accountVersion,
      isV2Account,
      pendingValidatorSwitch,
      recoveryState,
      sessionKeysSupported: sessionState.account === smartAccountAddress && sessionState.chainId === activeChainId && sessionState.supported,
      sessionKeys: sessionState.account === smartAccountAddress && sessionState.chainId === activeChainId ? sessionState.keys : [],
      createSessionKeyAction: call('createSessionKeyAction'),
      revokeSessionKeyAction: call('revokeSessionKeyAction'),
      clearSessionKeyLocallyAction: call('clearSessionKeyLocallyAction'),
      refreshSessionKeysAction: call('refreshSessionKeysAction'),
      sendTransferAction: call('sendTransferAction'),
      sendBatchTransferAction: call('sendBatchTransferAction'),
      executeAccountCallsAction: call('executeAccountCallsAction'),
      revokeTokenApprovalAction: call('revokeTokenApprovalAction'),
      resendPendingUserOpAction: call('resendPendingUserOpAction'),
      abandonPendingUserOpAction: call('abandonPendingUserOpAction'),
      pendingUserOp: scopedPendingUserOp,
      rescueLegacyFundsAction: call('rescueLegacyFundsAction'),
      depositAction: call('depositAction'),
      topUpPaymasterAction: call('topUpPaymasterAction'),
      backupWotsKeyAction: call('backupWotsKeyAction'),
      changeWotsPassphraseAction: call('changeWotsPassphraseAction'),
      enablePasskeyUnlockAction: call('enablePasskeyUnlockAction'),
      signAccountMessageAction: call('signAccountMessageAction'),
      verifyAccountMessageAction: call('verifyAccountMessageAction'),
      hasLocalEncryptedWots,
      wotsPassphraseHint,
      restoreWotsKeyAction: call('restoreWotsKeyAction'),
      selectLegacyAccountAction: call('selectLegacyAccountAction'),
      startOverLocalAccountAction: call('startOverLocalAccountAction'),
      showSkippedLegacyAccountsAction: call('showSkippedLegacyAccountsAction'),
      hasHiddenLegacyAccounts,
      wotsUnlocked,
      legacyWotsSeedMissing,
      paymasterDeposit,
      isPaymasterSponsored,
      sponsorSendsEnabled,
      useSponsoredSends: isPaymasterSponsored && sponsorSendsEnabled,
      setSponsorSendsEnabled: call('setSponsorSendsEnabled'),
      isLegacyBricked,
      needsMigration,
      legacyAccountAddress,
      legacyAccounts,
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
        isV2Account,
        activeValidator,
        needsMigration,
        isFactoryAccountDeployed,
      }),
      legacyAccountBalance: formatBal(legacyBalanceData, null),
    };
  }, [
    sessionState,
    address,
    shortAddress,
    smartAccountAddress,
    shortSmartAddress,
    isAccountDeployed,
    activeValidator,
    signaturesLeft,
    locallyBurnedLeaves,
    messageSpentLeaves,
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
    isPaymasterSponsored,
    sponsorSendsEnabled,
    isLegacyBricked,
    needsMigration,
    legacyAccountAddress,
    legacyAccounts,
    factoryPredictedAddress,
    accountSalt,
    stuckFallback,
    scopedPendingUserOp,
    accountVersion,
    isV2Account,
    pendingValidatorSwitch,
    recoveryState,
    connectError,
    legacyMoved,
    legacyDustOnly,
    hasHiddenLegacyAccounts,
    legacyWotsSeedMissing,
    isFactoryAccountDeployed,
    isAccountStateLoading,
    wotsUnlocked,
    hasLocalEncryptedWots,
    wotsPassphraseHint,
  ]);

  return (
    <WalletContext.Provider value={value}>
      {children}
      <SeedVaultDialog
        open={!!vaultPrompt}
        mode={vaultPrompt?.mode || 'unlock'}
        passkeyEnrolled={!!vaultPrompt && !!readPasskeyEntry({ account: vaultPrompt.account, chainId: vaultPrompt.chainId })}
        busy={vaultBusy}
        error={vaultError}
        onSubmit={handleVaultSubmit}
        onCancel={handleVaultCancel}
        onDownloadAgain={async () => {
          const cfg = vaultPrompt;
          if (!cfg || vaultBusy) return;
          setVaultBusy(true);
          try {
            const filename = await promptBackupFilename(backupFileName(cfg.account, cfg.chainId));
            if (filename) await downloadCurrentBackup(cfg.account, cfg.chainId, cfg.ids, filename);
          } catch (error) { setVaultError(error); }
          finally { setVaultBusy(false); }
        }}
        conflictBatch={vaultPrompt?.batchNumber}
        messages={vaultPrompt?.messages}
        spentLedgerMissing={vaultPrompt?.spentLedgerMissing}
        passphraseHint={
          vaultPrompt
            ? readVaultPassphraseHint({ candidateIds: vaultPrompt.ids, chainId: vaultPrompt.chainId })
            : ''
        }
      />
      <BackupFilenameDialog open={!!backupFilenamePrompt} defaultFilename={backupFilenamePrompt?.defaultFilename}
        onChoose={finishBackupFilename} onCancel={() => finishBackupFilename(null)} />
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
