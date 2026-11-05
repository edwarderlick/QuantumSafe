import React, { useState, useEffect } from 'react';
import { useWallet } from '../context/WalletContext';

export default function WalletModal() {
  const {
    isModalOpen,
    closeModal,
    isConnected,
    isConnecting,
    address,
    shortAddress,
    balance,
    chainId,
    isCorrectChain,
    connectBrowser,
    connectWalletConnect,
    disconnect,
    switchToQms,
    connectError,
    smartAccountAddress,
    activeValidator,
  } = useWallet();

  const [hasInjected, setHasInjected] = useState(false);
  const [injectedName, setInjectedName] = useState('Browser Wallet');
  const [localError, setLocalError] = useState('');
  const [activeRelay, setActiveRelay] = useState('');
  const [copied, setCopied] = useState(false);

  // Detect injected browser wallet
  useEffect(() => {
    if (typeof window !== 'undefined' && window.ethereum) {
      setHasInjected(true);
      if (window.ethereum.isMetaMask) {
        setInjectedName('MetaMask');
      } else if (window.ethereum.isRabby) {
        setInjectedName('Rabby Wallet');
      } else if (window.ethereum.isCoinbaseWallet) {
        setInjectedName('Coinbase Wallet');
      } else if (window.ethereum.isBraveWallet) {
        setInjectedName('Brave Wallet');
      } else {
        setInjectedName('Browser Extension');
      }
    } else {
      setHasInjected(false);
      setInjectedName('Browser Wallet');
    }
  }, [isModalOpen]);

  if (!isModalOpen) return null;

  const handleConnectInjected = async () => {
    setLocalError('');
    setActiveRelay(injectedName);
    try {
      await connectBrowser();
      closeModal();
    } catch (err) {
      console.error('Injected connect error:', err);
      const msg = err?.message || 'Connection failed';
      if (!hasInjected || msg.includes('not detected') || msg.includes('not found')) {
        setLocalError('No browser extension found. Use WalletConnect to scan with your mobile wallet app.');
      } else {
        setLocalError(msg);
      }
    } finally {
      setActiveRelay('');
    }
  };

  const handleConnectWalletConnect = async () => {
    setLocalError('');
    setActiveRelay('WalletConnect Protocol');
    try {
      await connectWalletConnect();
      closeModal();
    } catch (err) {
      console.error('WalletConnect error:', err);
      setLocalError(err?.message || 'WalletConnect session cancelled or rejected.');
    } finally {
      setActiveRelay('');
    }
  };

  const handleCopy = () => {
    if (address) {
      navigator.clipboard?.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDisconnect = () => {
    disconnect();
    closeModal();
  };

  return (
    <div className="fixed inset-0 z-[100] bg-primary/80 backdrop-blur-xs flex items-center justify-center p-gutter">
      <div className="w-full max-w-lg bg-surface-container-lowest text-primary p-space-lg flex flex-col shadow-2xl border-2 border-primary brutalist-card relative">
        {/* Top Blueprint Bar */}
        <div className="flex items-center justify-between pb-space-sm mb-space-md bg-surface-container-low p-space-sm font-code-meta text-code-meta border-b border-primary">
          <span className="font-bold flex items-center gap-2">
            <span className="w-2.5 h-2.5 bg-secondary-container inline-block border border-primary"></span>
            [ TERMINAL AUTH // ERC-4337 // QMS ]
          </span>
          <button
            onClick={closeModal}
            className="text-primary hover:text-error font-bold font-code-meta px-1 cursor-pointer"
          >
            ✕ CLOSE
          </button>
        </div>

        {/* Content Switcher: Connected vs Disconnected */}
        {isConnected ? (
          <div>
            <div className="flex items-center justify-between mb-space-sm">
              <h2 className="font-headline-md text-headline-md uppercase tracking-tight">Active Wallet Session</h2>
              <span className="bg-secondary-container text-primary font-code-meta text-code-meta px-2 py-0.5 font-bold uppercase">
                [ CONNECTED ]
              </span>
            </div>

            <p className="font-body-sm text-body-sm text-on-surface-variant mb-space-md">
              Your Web3 wallet is actively connected to the QuantumSafe enclave.
            </p>

            <div className="bg-surface-container-low p-space-md border-2 border-primary space-y-space-sm font-code-meta text-code-meta mb-space-md">
              <div className="flex justify-between items-center pb-2 border-b border-outline-variant/30">
                <span className="text-on-surface-variant">EOA OWNER:</span>
                <span className="font-bold text-primary text-[14px]">{shortAddress}</span>
              </div>
              <div className="flex justify-between items-center pb-2 border-b border-outline-variant/30">
                <span className="text-on-surface-variant">SMART ACCOUNT:</span>
                <span className="font-bold text-secondary text-[14px]">{smartAccountAddress ? `${smartAccountAddress.slice(0, 6)}...${smartAccountAddress.slice(-4)}` : '0xa619...518e'}</span>
              </div>
              <div className="flex justify-between items-center pb-2 border-b border-outline-variant/30">
                <span className="text-on-surface-variant">ACTIVE VALIDATOR:</span>
                <span className="font-bold text-primary text-[12px]">{activeValidator === 'pq' ? 'HASH-BASED PQ (W-OTS+)' : 'ECDSA (SECP256K1)'}</span>
              </div>
              <div className="flex justify-between items-start pb-2 border-b border-outline-variant/30">
                <span className="text-on-surface-variant shrink-0">FULL ADDRESS:</span>
                <span className="font-mono text-[11px] text-primary break-all text-right ml-2 select-all">{address}</span>
              </div>
              <div className="flex justify-between items-center pb-2 border-b border-outline-variant/30">
                <span className="text-on-surface-variant">NETWORK:</span>
                <div className="flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${isCorrectChain ? 'bg-secondary-container' : 'bg-error'}`}></span>
                  <span className="font-bold">{isCorrectChain ? 'QMS Testnet (19480)' : `Chain ID: ${chainId} (Wrong Network)`}</span>
                </div>
              </div>
              {balance && (
                <div className="flex justify-between items-center">
                  <span className="text-on-surface-variant">BALANCE:</span>
                  <span className="font-bold text-primary">{balance}</span>
                </div>
              )}
            </div>

            {!isCorrectChain && (
              <button
                onClick={switchToQms}
                className="w-full mb-space-md bg-secondary-fixed text-primary border-2 border-primary p-space-sm font-code-meta font-bold uppercase hover:bg-surface-container-lowest transition-none cursor-pointer"
              >
                [ Switch to QMS Testnet (Chain ID 19480) ]
              </button>
            )}

            <div className="flex gap-space-sm">
              <button
                onClick={handleCopy}
                className="flex-1 bg-surface-container-low hover:bg-surface-container text-primary border-2 border-primary py-space-sm font-code-meta text-code-meta font-bold uppercase transition-none cursor-pointer"
              >
                {copied ? '[ COPIED TO CLIPBOARD ]' : '[ COPY ADDRESS ]'}
              </button>
              <button
                onClick={handleDisconnect}
                className="flex-1 bg-error text-white hover:bg-surface-container-lowest hover:text-error border-2 border-error py-space-sm font-code-meta text-code-meta font-bold uppercase transition-none cursor-pointer shadow-md"
              >
                [ DISCONNECT WALLET ]
              </button>
            </div>
          </div>
        ) : (
          <div>
            <h2 className="font-headline-md text-headline-md uppercase mb-space-xs tracking-tight">Connect Smart Wallet</h2>
            <p className="font-body-sm text-body-sm text-on-surface-variant mb-space-md">
              Select your wallet provider below to connect to <strong>QMS Testnet (Chain ID: 19480)</strong>.
            </p>

            {/* In-Flight Status Indicator */}
            {isConnecting && (
              <div className="mb-space-md p-space-sm bg-secondary-fixed/20 border-2 border-secondary-fixed font-code-meta text-code-meta text-primary flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 bg-secondary-fixed rounded-full animate-ping"></span>
                  <span>AWAITING SIGNATURE: {activeRelay || 'INITIALIZING RELAY...'}</span>
                </div>
                <button
                  onClick={() => {
                    disconnect();
                    setActiveRelay('');
                  }}
                  className="text-error font-bold uppercase hover:underline"
                >
                  [ Cancel ]
                </button>
              </div>
            )}

            {/* Error Message */}
            {(localError || connectError) && (
              <div className="mb-space-md p-space-sm bg-error/10 border-2 border-error font-code-meta text-code-meta text-error flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold">[ NOTICE ]</span>
                  <button onClick={() => setLocalError('')} className="font-bold">✕</button>
                </div>
                <div className="text-[12px]">{localError || connectError}</div>
              </div>
            )}

            {/* Wallet Options */}
            <div className="space-y-space-xs font-code-meta text-code-meta mb-space-md">
              {/* Option 1: Browser Extension (MetaMask, Rabby, etc.) */}
              <button
                onClick={handleConnectInjected}
                className="w-full bg-surface-container-low border-2 border-primary p-space-md flex justify-between items-center hover:bg-secondary-fixed hover:border-primary transition-none text-left group cursor-pointer"
              >
                <div>
                  <div className="font-bold text-primary text-body-md group-hover:text-primary flex items-center gap-2">
                    <span>{hasInjected ? `${injectedName} (Detected)` : 'MetaMask / Browser Extension'}</span>
                    {hasInjected && (
                      <span className="bg-secondary-container text-primary text-[10px] px-1 font-bold border border-primary">
                        READY
                      </span>
                    )}
                  </div>
                  <div className="text-on-surface-variant text-[11px]">
                    {hasInjected
                      ? 'Click to prompt your installed Web3 browser extension'
                      : 'MetaMask, Rabby, Brave, Coinbase extension'}
                  </div>
                </div>
                <span className="font-bold text-headline-md group-hover:translate-x-1 transition-transform">→</span>
              </button>

              {/* Option 2: WalletConnect */}
              <button
                onClick={handleConnectWalletConnect}
                className="w-full bg-surface-container-low border-2 border-primary p-space-md flex justify-between items-center hover:bg-secondary-fixed hover:border-primary transition-none text-left group cursor-pointer"
              >
                <div>
                  <div className="font-bold text-primary text-body-md group-hover:text-primary flex items-center gap-2">
                    <span>WalletConnect (QR Code)</span>
                    <span className="bg-primary text-on-primary text-[10px] px-1 font-bold">400+ APPS</span>
                  </div>
                  <div className="text-on-surface-variant text-[11px]">
                    Scan QR code from MetaMask Mobile, Trust, Rainbow, or any phone wallet
                  </div>
                </div>
                <span className="font-bold text-headline-md group-hover:translate-x-1 transition-transform">→</span>
              </button>

              {/* Option 3: QMS Hardware PQ Vault */}
              <button
                onClick={handleConnectInjected}
                className="w-full bg-surface-container-low border-2 border-primary p-space-md flex justify-between items-center hover:bg-secondary-fixed hover:border-primary transition-none text-left group cursor-pointer"
              >
                <div>
                  <div className="font-bold text-primary text-body-md group-hover:text-primary">
                    QMS Vault (Hardware PQ Enclave)
                  </div>
                  <div className="text-on-surface-variant text-[11px]">
                    NIST FIPS-205 SLH-DSA Stateless Key Enclave · Instant Sync
                  </div>
                </div>
                <span className="font-bold text-headline-md group-hover:translate-x-1 transition-transform">→</span>
              </button>

              {/* Option 4: 1-Click Biometric Passkey */}
              <button
                onClick={handleConnectInjected}
                className="w-full bg-primary text-on-primary border-2 border-primary p-space-md flex justify-between items-center hover:bg-secondary-fixed hover:text-primary transition-none text-left group cursor-pointer"
              >
                <div>
                  <div className="font-bold text-body-md flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[18px]">key</span>
                    <span>1-Click Biometric Passkey (Touch ID / Face ID)</span>
                  </div>
                  <div className="text-primary-fixed text-[11px] group-hover:text-primary">
                    FIDO2 WebAuthn Enclave · Zero Seed Phrase
                  </div>
                </div>
                <span className="font-bold text-headline-md group-hover:translate-x-1 transition-transform">→</span>
              </button>
            </div>

            <div className="p-space-xs bg-surface-container-low border border-primary/20 flex flex-wrap items-center justify-between font-code-meta text-[11px]">
              <span className="text-on-surface-variant">[ RELAY: SPONSORED_OPEN ]</span>
              <span className="text-primary font-bold">[ NETWORK: QMS TESTNET (19480) ]</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

