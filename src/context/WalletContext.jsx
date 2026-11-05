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
import { qmsTestnet } from '../config/wagmi';
import { CONTRACT_ADDRESSES } from '../contracts/addresses';
import {
  predictSmartAccountAddress,
  checkIsAccountDeployed,
  deploySmartAccount,
  switchValidator,
  sendTransferUserOp,
  reseedPQValidatorKey,
  getOnChainRemainingSignatures,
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
  const [smartAccountAddress, setSmartAccountAddress] = useState(CONTRACT_ADDRESSES.sampleAccount);
  const [isAccountDeployed, setIsAccountDeployed] = useState(false);
  const [activeValidator, setActiveValidator] = useState('ecdsa'); // 'ecdsa' or 'pq'
  const [lastTxHash, setLastTxHash] = useState('');
  const [lastUserOpHash, setLastUserOpHash] = useState('');
  const [isActionLoading, setIsActionLoading] = useState(false);

  // Post-Quantum W-OTS+ Key Management State
  const [signaturesLeft, setSignaturesLeft] = useState(16);
  const [keyBatch, setKeyBatch] = useState(1);

  const { data: balanceData, refetch: refetchBalance } = useBalance({
    address,
    chainId: qmsTestnet.id,
  });

  const { data: smartAccountBalance, refetch: refetchSmartBalance } = useBalance({
    address: smartAccountAddress,
    chainId: qmsTestnet.id,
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
      setSmartAccountAddress(CONTRACT_ADDRESSES.sampleAccount);
      setIsAccountDeployed(false);
      return;
    }

    const saved = localStorage.getItem(`quantumsafe_smart_account_${address.toLowerCase()}`);
    if (saved) {
      setSmartAccountAddress(saved);
      checkIsAccountDeployed(saved).then((dep) => setIsAccountDeployed(dep));
    } else {
      predictSmartAccountAddress(address).then((predicted) => {
        if (predicted) {
          setSmartAccountAddress(predicted);
          checkIsAccountDeployed(predicted).then((dep) => setIsAccountDeployed(dep));
        }
      });
    }

    const savedVal = localStorage.getItem(`quantumsafe_validator_${address.toLowerCase()}`);
    if (savedVal) {
      setActiveValidator(savedVal);
    }

    const targetAcct = saved || null;
    if (targetAcct) {
      getOnChainRemainingSignatures(targetAcct).then((rem) => {
        setSignaturesLeft(rem);
      });
    } else {
      predictSmartAccountAddress(address).then((predicted) => {
        if (predicted) {
          getOnChainRemainingSignatures(predicted).then((rem) => {
            setSignaturesLeft(rem);
          });
        }
      });
    }

    const savedBatch = localStorage.getItem(`quantumsafe_batch_${address.toLowerCase()}`);
    if (savedBatch !== null) {
      setKeyBatch(parseInt(savedBatch, 10));
    } else {
      setKeyBatch(1);
    }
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
  const deployAccountAction = async (scheme = 'W-OTS+') => {
    if (!walletClient || !address) {
      openModal();
      throw new Error('Please connect your Web3 wallet first.');
    }
    setIsActionLoading(true);
    setLastError('');
    try {
      const isPq = scheme.includes('W-OTS') || scheme.includes('SLH') || scheme === 'pq';
      const validator = isPq
        ? CONTRACT_ADDRESSES.hashBasedValidator
        : CONTRACT_ADDRESSES.ecdsaValidator;

      const result = await deploySmartAccount({
        walletClient,
        ownerAddress: address,
        validatorAddress: validator,
        salt: 0n,
      });

      if (result?.accountAddress) {
        setSmartAccountAddress(result.accountAddress);
        setIsAccountDeployed(true);
        setActiveValidator(isPq ? 'pq' : 'ecdsa');
        localStorage.setItem(`quantumsafe_smart_account_${address.toLowerCase()}`, result.accountAddress);
        localStorage.setItem(`quantumsafe_validator_${address.toLowerCase()}`, isPq ? 'pq' : 'ecdsa');
      }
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
      });

      if (result?.txHash) setLastTxHash(result.txHash);
      if (result?.userOpHash) setLastUserOpHash(result.userOpHash);

      // Consume one OTS leaf if in PQ validator mode
      consumeSignature();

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
      statusLabel: 'CLASSICAL VULNERABLE',
    },
    pq: {
      gasUnits: '185,000',
      costQms: '0.000185',
      costUsd: '$0.000028',
      name: 'Hash-Based W-OTS+ (Post-Quantum Guard)',
      overhead: '8.8x (67 Keccak Hash Chains)',
      quantumSafe: true,
      statusLabel: '100% QUANTUM IMMUNE',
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
    balance: balanceData ? `${parseFloat(balanceData.formatted).toFixed(4)} ${balanceData.symbol}` : null,
    smartAccountBalance: smartAccountBalance
      ? `${parseFloat(smartAccountBalance.formatted).toFixed(4)} ${smartAccountBalance.symbol}`
      : null,
    walletClient,
    connectBrowser,
    connectWalletConnect,
    disconnect,
    switchToQms: () => switchChainAsync && switchChainAsync({ chainId: qmsTestnet.id }),
    connectError: lastError || (connectError ? connectError.message : ''),
    isModalOpen,
    openModal,
    closeModal,
    deployAccountAction,
    switchValidatorAction,
    sendTransferAction,
    contracts: CONTRACT_ADDRESSES,
  };

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet() {
  const context = useContext(WalletContext);
  if (!context) {
    throw new Error('useWallet must be used within a WalletProvider');
  }
  return context;
}
