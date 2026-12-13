import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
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
  isSupportedChain,
} from '../contracts/addresses';
import {
  checkIsAccountDeployed,
  deploySmartAccount,
  switchValidator,
  sendTransferUserOp,
  reseedPQValidatorKey,
  getOnChainRemainingSignatures,
  getActiveValidator,
  isLegacyBrickedAccount,
  depositToSmartAccount,
  topUpPaymasterDeposit,
  getPaymasterDeposit,
  getStuckFallbackBalance,
  resolveSmartAccount,
} from '../contracts/accountService';
import { guardAppPath } from '../utils/walletGates';
import { recordActivity } from '../utils/activityLog';

const WalletContext = createContext(null);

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
  const [accountSalt, setAccountSalt] = useState(0n);

  const [signaturesLeft, setSignaturesLeft] = useState(16);
  const [keyBatch, setKeyBatch] = useState(1);
  const [paymasterDeposit, setPaymasterDeposit] = useState(null);
  const [stuckFallback, setStuckFallback] = useState(null);

  const isCorrectChain = isSupportedChain(chainId);
  const activeChainId = isCorrectChain ? Number(chainId) : DEFAULT_CHAIN_ID;
  const chainConfig = useMemo(() => getChainConfig(activeChainId), [activeChainId]);
  const contractAddresses = useMemo(() => getContractAddresses(activeChainId), [activeChainId]);
  const nativeSymbol = chainConfig.symbol || 'QMS';

  useEffect(() => {
    let cancelled = false;
    setPaymasterDeposit(null);
    getPaymasterDeposit(activeChainId).then((dep) => {
      if (!cancelled) setPaymasterDeposit(dep);
    });
    return () => {
      cancelled = true;
    };
  }, [activeChainId]);

  const { data: balanceData, refetch: refetchBalance } = useBalance({
    address,
    chainId: activeChainId,
    query: { refetchInterval: 15000, enabled: !!address },
  });

  const { data: smartAccountBalance, refetch: refetchSmartBalance } = useBalance({
    address: smartAccountAddress || undefined,
    chainId: activeChainId,
    query: { refetchInterval: 15000, enabled: !!smartAccountAddress },
  });

  const shortAddress = useMemo(() => {
    if (!address) return '';
    return `${address.slice(0, 6)}...${address.slice(-4)}`;
  }, [address]);

  const shortSmartAddress = useMemo(() => {
    if (!smartAccountAddress) return '';
    return `${smartAccountAddress.slice(0, 6)}...${smartAccountAddress.slice(-4)}`;
  }, [smartAccountAddress]);

  const openModal = () => setIsModalOpen(true);
  const closeModal = () => setIsModalOpen(false);

  useEffect(() => {
    window.openWalletModal = openModal;
    window.closeWalletModal = closeModal;
    return () => {
      window.openWalletModal = undefined;
      window.closeWalletModal = undefined;
    };
  }, []);

  useEffect(() => {
    if (!address) {
      setSmartAccountAddress('');
      setIsAccountDeployed(false);
      setIsLegacyBricked(false);
      setActiveValidator('ecdsa');
      setSignaturesLeft(16);
      setStuckFallback(null);
      setIsActionLoading(false);
      return;
    }

    let cancelled = false;
    setIsActionLoading(false);
    setLastError('');
    setLastTxHash('');
    setLastUserOpHash('');
    setStuckFallback(null);

    const initAccountState = async () => {
      const savedSaltStr = readPref('quantumsafe_salt', address, activeChainId);
      let currentSalt = savedSaltStr !== null ? BigInt(savedSaltStr) : 0n;

      const storedAcct = readPref('quantumsafe_smart_account', address, activeChainId);
      let resolved = await resolveSmartAccount({
        ownerAddress: address,
        storedAddress: storedAcct,
        salt: currentSalt,
        chainId: activeChainId,
      });
      if (cancelled) return;

      let targetAcct = resolved.address;
      if (!targetAcct) {
        setAccountSalt(currentSalt);
        setSmartAccountAddress('');
        setIsAccountDeployed(false);
        setActiveValidator('ecdsa');
        return;
      }

      const isBricked = await isLegacyBrickedAccount(targetAcct, activeChainId);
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
        targetAcct = resolved.address;
        setIsLegacyBricked(true);
      } else {
        setIsLegacyBricked(false);
      }

      setAccountSalt(currentSalt);
      setSmartAccountAddress(targetAcct);
      writePref('quantumsafe_smart_account', address, activeChainId, targetAcct);

      const deployed = resolved.deployed || (await checkIsAccountDeployed(targetAcct, activeChainId));
      if (cancelled) return;
      setIsAccountDeployed(deployed);

      if (deployed) {
        const onChainVal = await getActiveValidator(targetAcct, activeChainId);
        if (cancelled) return;
        if (onChainVal) {
          const isPq = onChainVal.toLowerCase() === contractAddresses.hashBasedValidator.toLowerCase();
          setActiveValidator(isPq ? 'pq' : 'ecdsa');
          writePref('quantumsafe_validator', address, activeChainId, isPq ? 'pq' : 'ecdsa');
        }

        const rem = await getOnChainRemainingSignatures(targetAcct, activeChainId);
        if (cancelled) return;
        setSignaturesLeft(rem);
      } else {
        setActiveValidator('ecdsa');
        writePref('quantumsafe_validator', address, activeChainId, 'ecdsa');
        setSignaturesLeft(16);
      }

      const savedBatch = readPref('quantumsafe_batch', address, activeChainId);
      setKeyBatch(savedBatch !== null ? parseInt(savedBatch, 10) : 1);

      getStuckFallbackBalance(address, currentSalt, activeChainId).then((stuck) => {
        if (!cancelled) setStuckFallback(stuck);
      });
    };

    initAccountState().catch((err) => {
      if (!cancelled) console.warn('initAccountState error:', err);
    });
    return () => {
      cancelled = true;
    };
  }, [address, activeChainId, contractAddresses.hashBasedValidator]);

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
      const wcConnector = connectors.find((c) => c.id === 'walletConnect');
      if (!wcConnector) {
        throw new Error('WalletConnect connector not configured.');
      }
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
      disconnectWagmi();
      setLastError('');
    } catch (e) {
      console.error('Disconnect error:', e);
    }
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

  const deployAccountAction = async (scheme = 'W-OTS+', forcedSalt = null) => {
    requireWallet();
    requireSupportedChain();
    setIsActionLoading(true);
    setLastError('');
    try {
      const targetSalt = forcedSalt !== null ? BigInt(forcedSalt) : accountSalt;

      const existing = await resolveSmartAccount({
        ownerAddress: address,
        storedAddress: smartAccountAddress,
        salt: targetSalt,
        chainId: activeChainId,
      });
      if (existing.deployed && existing.address) {
        setSmartAccountAddress(existing.address);
        setIsAccountDeployed(true);
        writePref('quantumsafe_smart_account', address, activeChainId, existing.address);
        const onChainVal = await getActiveValidator(existing.address, activeChainId);
        const isPq = onChainVal?.toLowerCase() === contractAddresses.hashBasedValidator.toLowerCase();
        setActiveValidator(isPq ? 'pq' : 'ecdsa');
        refetchBalance?.();
        refetchSmartBalance?.();
        return { txHash: null, accountAddress: existing.address, alreadyDeployed: true };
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
      setActiveValidator('ecdsa');
      setIsLegacyBricked(false);
      writePref('quantumsafe_smart_account', address, activeChainId, result.accountAddress);
      writePref('quantumsafe_validator', address, activeChainId, 'ecdsa');
      writePref('quantumsafe_salt', address, activeChainId, targetSalt.toString());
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
          ? 'W-OTS+ is already active on this smart account.'
          : 'ECDSA is already active on this smart account.'
      );
      err.code = 'ALREADY_ACTIVE';
      throw err;
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      const isPq = newScheme === 'pq';
      const result = await switchValidator({
        walletClient,
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        newValidator: isPq ? 'pq' : 'ecdsa',
        usePaymaster,
        chainId: activeChainId,
      });

      setActiveValidator(isPq ? 'pq' : 'ecdsa');
      writePref('quantumsafe_validator', address, activeChainId, isPq ? 'pq' : 'ecdsa');

      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);
      if (result?.txHash) {
        logActivity({
          type: 'switch',
          txHash: result.txHash,
          userOpHash: result.userOpHash,
          title: isPq ? 'Switched to W-OTS+' : 'Switched to ECDSA',
        });
      }

      getOnChainRemainingSignatures(smartAccountAddress, activeChainId).then((rem) => setSignaturesLeft(rem));

      refetchBalance?.();
      refetchSmartBalance?.();
      return result;
    } catch (err) {
      console.error('switchValidatorAction error:', err);
      const msg = err?.shortMessage || err?.message || 'Validator switch failed';
      setLastError(msg);
      throw err;
    } finally {
      setIsActionLoading(false);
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
      const err = new Error('Reseed only works while W-OTS+ is active. Switch to W-OTS+ first.');
      err.code = 'WRONG_VALIDATOR';
      throw err;
    }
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

      const nextBatch = result?.nextBatch || keyBatch + 1;
      setSignaturesLeft(16);
      setKeyBatch(nextBatch);
      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);
      if (result?.txHash) {
        logActivity({
          type: 'reseed',
          txHash: result.txHash,
          userOpHash: result.userOpHash,
          title: `Reseeded W-OTS+ batch #${nextBatch}`,
        });
      }

      writePref('quantumsafe_sigs', address, activeChainId, '16');
      writePref('quantumsafe_batch', address, activeChainId, nextBatch.toString());

      refetchBalance?.();
      refetchSmartBalance?.();
      return result;
    } catch (err) {
      console.error('reseedKeyAction error:', err);
      const msg = err?.shortMessage || err?.message || 'Key reseed failed';
      setLastError(msg);
      throw err;
    } finally {
      setIsActionLoading(false);
    }
  };

  const sendTransferAction = async ({ recipient, amount, usePaymaster = true }) => {
    requireLiveAccount();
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
      getOnChainRemainingSignatures(smartAccountAddress, activeChainId).then((rem) => setSignaturesLeft(rem));

      refetchBalance?.();
      refetchSmartBalance?.();
      return result;
    } catch (err) {
      console.error('sendTransferAction error:', err);
      const msg = err?.shortMessage || err?.message || 'Transfer UserOp failed';
      setLastError(msg);
      throw err;
    } finally {
      setIsActionLoading(false);
    }
  };

  const gasEstimates = {
    ecdsa: {
      gasUnits: '~136,000',
      name: 'ECDSA secp256k1 (Classical EVM)',
      overhead: '1.0× (baseline ERC-4337 UserOp)',
      quantumSafe: false,
      statusLabel: 'CLASSICAL ECDSA (QUANTUM-VULNERABLE)',
    },
    pq: {
      gasUnits: '~466,000',
      name: 'Hash-Based W-OTS+ (Post-Quantum Guard)',
      overhead: '~3.4× (67 keccak256 hash chains)',
      quantumSafe: true,
      statusLabel: 'POST-QUANTUM W-OTS+ ACTIVE',
    },
  };

  const formatBal = (data, fallback) => {
    if (data?.value !== undefined) {
      return `${parseFloat(formatEther(data.value)).toFixed(4)} ${data.symbol || nativeSymbol}`;
    }
    if (data?.formatted) {
      return `${parseFloat(data.formatted).toFixed(4)} ${data.symbol || nativeSymbol}`;
    }
    return fallback;
  };

  const value = {
    address,
    shortAddress,
    smartAccountAddress,
    shortSmartAddress,
    isAccountDeployed,
    activeValidator,
    isQuantumSafe: activeValidator === 'pq',
    signaturesLeft,
    keyBatch,
    isKeyLowWarning: activeValidator === 'pq' && signaturesLeft <= 3,
    gasEstimates,
    consumeSignature,
    reseedKeyAction,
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
    refetchBalance,
    refetchSmartBalance,
    lastError,
    setLastError,
    isModalOpen,
    openModal,
    closeModal,
    connectBrowser,
    connectWalletConnect,
    disconnect,
    switchToChain,
    switchToQms,
    guardPath: (path) => guardAppPath(path, { isConnected: !!(isConnected && address), isAccountDeployed }),
    deployAccountAction,
    switchValidatorAction,
    sendTransferAction,
    depositAction,
    topUpPaymasterAction,
    paymasterDeposit,
    isLegacyBricked,
    accountSalt,
    stuckFallback,
    connectError,
  };

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used within a WalletProvider');
  return ctx;
}
