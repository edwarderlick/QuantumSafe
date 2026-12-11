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
import { qmsTestnet } from '../config/wagmi';
import { CONTRACT_ADDRESSES } from '../contracts/addresses';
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

const WalletContext = createContext(null);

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

  // Smart Account state
  const [smartAccountAddress, setSmartAccountAddress] = useState('');
  const [isAccountDeployed, setIsAccountDeployed] = useState(false);
  const [activeValidator, setActiveValidator] = useState('ecdsa'); // 'ecdsa' or 'pq'
  const [lastTxHash, setLastTxHash] = useState('');
  const [lastUserOpHash, setLastUserOpHash] = useState('');
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [isLegacyBricked, setIsLegacyBricked] = useState(false);
  const [accountSalt, setAccountSalt] = useState(0n);

  // Post-Quantum W-OTS+ Key Management State
  const [signaturesLeft, setSignaturesLeft] = useState(16);
  const [keyBatch, setKeyBatch] = useState(1);
  const [paymasterDeposit, setPaymasterDeposit] = useState(null);
  const [stuckFallback, setStuckFallback] = useState(null);

  useEffect(() => {
    getPaymasterDeposit().then((dep) => setPaymasterDeposit(dep));
  }, []);

  const { data: balanceData, refetch: refetchBalance } = useBalance({
    address,
    chainId: qmsTestnet.id,
    query: { refetchInterval: 15000, enabled: !!address },
  });

  const { data: smartAccountBalance, refetch: refetchSmartBalance } = useBalance({
    address: smartAccountAddress || undefined,
    chainId: qmsTestnet.id,
    query: { refetchInterval: 15000, enabled: !!smartAccountAddress },
  });

  // Shorten address: 0x1234...5678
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

  // Expose on window for easy access from DOM handlers
  useEffect(() => {
    window.openWalletModal = openModal;
    window.closeWalletModal = closeModal;
    return () => {
      window.openWalletModal = undefined;
      window.closeWalletModal = undefined;
    };
  }, []);

  // Sync / Predict smart account address when connected
  useEffect(() => {
    if (!address) {
      setSmartAccountAddress('');
      setIsAccountDeployed(false);
      setIsLegacyBricked(false);
      setActiveValidator('ecdsa');
      setSignaturesLeft(16);
      setStuckFallback(null);
      return;
    }

    const initAccountState = async () => {
      // Check stored salt or default to 0
      const savedSaltStr = localStorage.getItem(`quantumsafe_salt_${address.toLowerCase()}`);
      let currentSalt = savedSaltStr !== null ? BigInt(savedSaltStr) : 0n;

      const storedAcct = localStorage.getItem(`quantumsafe_smart_account_${address.toLowerCase()}`);
      let resolved = await resolveSmartAccount({
        ownerAddress: address,
        storedAddress: storedAcct,
        salt: currentSalt,
      });

      let targetAcct = resolved.address;
      if (!targetAcct) {
        setAccountSalt(currentSalt);
        setSmartAccountAddress('');
        setIsAccountDeployed(false);
        setActiveValidator('ecdsa');
        return;
      }

      const isBricked = await isLegacyBrickedAccount(targetAcct);
      if (isBricked) {
        console.warn('Legacy unspendable dummy root account detected. Switching to Salt #1...');
        currentSalt = 1n;
        localStorage.setItem(`quantumsafe_salt_${address.toLowerCase()}`, '1');
        resolved = await resolveSmartAccount({
          ownerAddress: address,
          storedAddress: null,
          salt: currentSalt,
        });
        targetAcct = resolved.address;
        setIsLegacyBricked(true);
      } else {
        setIsLegacyBricked(false);
      }

      setAccountSalt(currentSalt);
      setSmartAccountAddress(targetAcct);
      localStorage.setItem(`quantumsafe_smart_account_${address.toLowerCase()}`, targetAcct);

      const deployed = resolved.deployed || (await checkIsAccountDeployed(targetAcct));
      setIsAccountDeployed(deployed);

      if (deployed) {
        const onChainVal = await getActiveValidator(targetAcct);
        if (onChainVal) {
          const isPq = onChainVal.toLowerCase() === CONTRACT_ADDRESSES.hashBasedValidator.toLowerCase();
          setActiveValidator(isPq ? 'pq' : 'ecdsa');
          localStorage.setItem(`quantumsafe_validator_${address.toLowerCase()}`, isPq ? 'pq' : 'ecdsa');
        }

        const rem = await getOnChainRemainingSignatures(targetAcct);
        setSignaturesLeft(rem);
      } else {
        setActiveValidator('ecdsa');
        localStorage.setItem(`quantumsafe_validator_${address.toLowerCase()}`, 'ecdsa');
        setSignaturesLeft(16);
      }

      const savedBatch = localStorage.getItem(`quantumsafe_batch_${address.toLowerCase()}`);
      setKeyBatch(savedBatch !== null ? parseInt(savedBatch, 10) : 1);

      getStuckFallbackBalance(address, currentSalt).then((stuck) => setStuckFallback(stuck));
    };

    initAccountState().catch((err) => console.warn('initAccountState error:', err));
  }, [address]);

  // Connect via browser extension (injected / MetaMask / Rabby / Brave)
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
        chainId: qmsTestnet.id,
      });

      if (result?.chainId !== qmsTestnet.id && switchChainAsync) {
        try {
          await switchChainAsync({ chainId: qmsTestnet.id });
        } catch (switchErr) {
          console.warn('Network switch to QMS Testnet dismissed or failed:', switchErr);
        }
      }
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

  // Connect via WalletConnect (QR modal)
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
        chainId: qmsTestnet.id,
      });

      if (result?.chainId !== qmsTestnet.id && switchChainAsync) {
        try {
          await switchChainAsync({ chainId: qmsTestnet.id });
        } catch (switchErr) {
          console.warn('Network switch to QMS Testnet dismissed or failed:', switchErr);
        }
      }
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

  const switchToQms = async () => {
    if (!switchChainAsync) {
      throw new Error('Wallet cannot switch networks from this session.');
    }
    try {
      await switchChainAsync({ chainId: qmsTestnet.id });
      setLastError('');
    } catch (err) {
      const msg = err?.shortMessage || err?.message || 'Could not switch to QMS Testnet';
      setLastError(msg);
      throw err;
    }
  };

  // Auto switch chain when connected on another network
  useEffect(() => {
    if (isConnected && chainId && chainId !== qmsTestnet.id && switchChainAsync) {
      switchChainAsync({ chainId: qmsTestnet.id }).catch((err) => {
        console.warn('Auto-switch to QMS Testnet:', err);
      });
    }
  }, [isConnected, chainId, switchChainAsync]);

  /**
   * Action: Deploy smart account on QMS Testnet via AccountFactory
   */
  const deployAccountAction = async (scheme = 'W-OTS+', forcedSalt = null) => {
    if (!walletClient || !address) {
      openModal();
      throw new Error('Please connect your Web3 wallet first.');
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      const targetSalt = forcedSalt !== null ? BigInt(forcedSalt) : accountSalt;

      const existing = await resolveSmartAccount({
        ownerAddress: address,
        storedAddress: smartAccountAddress,
        salt: targetSalt,
      });
      if (existing.deployed && existing.address) {
        setSmartAccountAddress(existing.address);
        setIsAccountDeployed(true);
        localStorage.setItem(`quantumsafe_smart_account_${address.toLowerCase()}`, existing.address);
        const onChainVal = await getActiveValidator(existing.address);
        const isPq = onChainVal?.toLowerCase() === CONTRACT_ADDRESSES.hashBasedValidator.toLowerCase();
        setActiveValidator(isPq ? 'pq' : 'ecdsa');
        refetchBalance?.();
        refetchSmartBalance?.();
        return { txHash: null, accountAddress: existing.address, alreadyDeployed: true };
      }

      const result = await deploySmartAccount({
        walletClient,
        ownerAddress: address,
        validatorAddress: CONTRACT_ADDRESSES.ecdsaValidator,
        salt: targetSalt,
      });

      if (!result?.accountAddress) {
        throw new Error('Factory did not return a smart account address.');
      }

      const live = await checkIsAccountDeployed(result.accountAddress);
      if (!live) {
        throw new Error(
          'createAccount finished without bytecode at the smart account. The account is not live — do not deposit or switch yet.'
        );
      }

      setSmartAccountAddress(result.accountAddress);
      setIsAccountDeployed(true);
      setActiveValidator('ecdsa');
      setIsLegacyBricked(false);
      localStorage.setItem(`quantumsafe_smart_account_${address.toLowerCase()}`, result.accountAddress);
      localStorage.setItem(`quantumsafe_validator_${address.toLowerCase()}`, 'ecdsa');
      localStorage.setItem(`quantumsafe_salt_${address.toLowerCase()}`, targetSalt.toString());
      if (result?.txHash) {
        setLastTxHash(result.txHash);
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

  /**
   * Action: Switch validator on QMS Testnet
   */
  const switchValidatorAction = async (newScheme = 'pq', usePaymaster = true) => {
    if (!walletClient || !address) {
      openModal();
      throw new Error('Please connect your Web3 wallet first.');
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
      });

      setActiveValidator(isPq ? 'pq' : 'ecdsa');
      localStorage.setItem(`quantumsafe_validator_${address.toLowerCase()}`, isPq ? 'pq' : 'ecdsa');

      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);

      // Refresh on-chain state
      getOnChainRemainingSignatures(smartAccountAddress).then((rem) => setSignaturesLeft(rem));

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

  /**
   * Action: Deposit QMS from connected EOA to Smart Account
   */
  const depositAction = async (amountQms = '0.5') => {
    if (!walletClient || !address) {
      openModal();
      throw new Error('Please connect your Web3 wallet first.');
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      const result = await depositToSmartAccount({
        walletClient,
        smartAccountAddress,
        amountQms,
        ownerAddress: address,
        salt: accountSalt,
      });
      if (result?.txHash) setLastTxHash(result.txHash);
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

  /**
   * Action: Top up BasicPaymaster deposit in EntryPoint
   */
  const topUpPaymasterAction = async (amountQms = '0.2') => {
    if (!walletClient || !address) {
      openModal();
      throw new Error('Please connect your Web3 wallet first.');
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      const result = await topUpPaymasterDeposit({
        walletClient,
        amountQms,
      });
      if (result?.txHash) setLastTxHash(result.txHash);
      refetchBalance?.();
      getPaymasterDeposit().then((dep) => setPaymasterDeposit(dep));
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

  /**
   * Consumes one OTS signature from the current post-quantum key batch
   */
  const consumeSignature = () => {
    if (activeValidator === 'pq') {
      setSignaturesLeft((prev) => {
        const next = Math.max(0, prev - 1);
        if (address) {
          localStorage.setItem(`quantumsafe_sigs_${address.toLowerCase()}`, next.toString());
        }
        return next;
      });
    }
  };

  /**
   * Action: Reseed / Rotate Post-Quantum W-OTS+ key batch on QMS Testnet
   */
  const reseedKeyAction = async () => {
    if (!walletClient || !address) {
      openModal();
      throw new Error('Please connect your Web3 wallet first.');
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      const result = await reseedPQValidatorKey({
        walletClient,
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        currentBatch: keyBatch,
      });

      const nextBatch = result?.nextBatch || keyBatch + 1;
      setSignaturesLeft(16);
      setKeyBatch(nextBatch);
      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);

      localStorage.setItem(`quantumsafe_sigs_${address.toLowerCase()}`, '16');
      localStorage.setItem(`quantumsafe_batch_${address.toLowerCase()}`, nextBatch.toString());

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

  /**
   * Action: Send transfer via UserOperation on QMS Testnet
   */
  const sendTransferAction = async ({ recipient, amount, usePaymaster = true }) => {
    if (!walletClient || !address) {
      openModal();
      throw new Error('Please connect your Web3 wallet first.');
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
      });

      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);

      // Consume one OTS leaf if in PQ validator mode
      consumeSignature();
      getOnChainRemainingSignatures(smartAccountAddress).then((rem) => setSignaturesLeft(rem));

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
      gasUnits: '21,000',
      costQms: '0.000021',
      costUsd: '$0.000003',
      name: 'ECDSA secp256k1 (Classical EVM)',
      overhead: '1.0x (Baseline)',
      quantumSafe: false,
      statusLabel: 'CLASSICAL ECDSA (QUANTUM-VULNERABLE)',
    },
    pq: {
      gasUnits: '185,000',
      costQms: '0.000185',
      costUsd: '$0.000028',
      name: 'Hash-Based W-OTS+ (Post-Quantum Guard)',
      overhead: '8.8x (67 Keccak Hash Chains, ~2,304B witness)',
      quantumSafe: true,
      statusLabel: 'POST-QUANTUM W-OTS+ ACTIVE',
    },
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
    isCorrectChain: chainId === qmsTestnet.id,
    balance: balanceData?.value !== undefined
      ? `${parseFloat(formatEther(balanceData.value)).toFixed(4)} ${balanceData.symbol || 'QMS'}`
      : balanceData?.formatted
      ? `${parseFloat(balanceData.formatted).toFixed(4)} ${balanceData.symbol || 'QMS'}`
      : null,
    rawBalance: balanceData?.value !== undefined
      ? parseFloat(formatEther(balanceData.value))
      : balanceData?.formatted
      ? parseFloat(balanceData.formatted)
      : 0,
    smartAccountBalance: smartAccountBalance?.value !== undefined
      ? `${parseFloat(formatEther(smartAccountBalance.value)).toFixed(4)} ${smartAccountBalance.symbol || 'QMS'}`
      : smartAccountBalance?.formatted
      ? `${parseFloat(smartAccountBalance.formatted).toFixed(4)} ${smartAccountBalance.symbol || 'QMS'}`
      : '0.0000 QMS',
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
    switchToQms,
    deployAccountAction,
    switchValidatorAction,
    sendTransferAction,
    depositAction,
    topUpPaymasterAction,
    paymasterDeposit,
    isLegacyBricked,
    accountSalt,
    stuckFallback,
  };

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used within a WalletProvider');
  return ctx;
}
