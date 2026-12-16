import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useWallet } from '../context/WalletContext';
import { Icon, Badge, Alert, Button, WalletLogo, WalletLogoRow, LiveNet, detectInjectedWallet, AddressCopy, ErrorDetails } from './ui';
import { humanizeUserError } from '../utils/userErrors';
import { AnimatePresence, motion } from 'framer-motion';
import { QuantumLoader, SuccessBurst, EASE } from '../motion';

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
    switchToChain,
    connectError,
    smartAccountAddress,
    activeValidator,
  } = useWallet();

  const [hasInjected, setHasInjected] = useState(false);
  const [injectedName, setInjectedName] = useState('Browser Wallet');
  const [injectedId, setInjectedId] = useState('metamask');
  const [localError, setLocalError] = useState('');
  const [activeRelay, setActiveRelay] = useState('');
  const [copied, setCopied] = useState(false);
  const [justConnected, setJustConnected] = useState(false);

  // Brief success moment before the modal closes (UI only, the connect call is unchanged)
  const finishConnect = () => {
    setJustConnected(true);
    setTimeout(() => {
      closeModal();
      setJustConnected(false);
    }, 950);
  };

  // Detect injected browser wallet
  useEffect(() => {
    const w = detectInjectedWallet();
    setHasInjected(w.detected);
    setInjectedName(w.detected ? w.name : 'MetaMask / Browser extension');
    setInjectedId(w.id);
  }, [isModalOpen]);

  // Close on Escape
  useEffect(() => {
    if (!isModalOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isModalOpen, closeModal]);

  const handleConnectInjected = async () => {
    setLocalError('');
    setActiveRelay(injectedName);
    try {
      await connectBrowser();
      finishConnect();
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
    setActiveRelay('WalletConnect');
    try {
      await connectWalletConnect();
      finishConnect();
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

  return createPortal(
    <AnimatePresence>
    {isModalOpen && (
    <motion.div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && closeModal()}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      transition={{ duration: 0.22 }}
    >
      <motion.div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-modal-title"
        initial={{ opacity: 0, y: 26, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 14, scale: 0.98, transition: { duration: 0.16 } }}
        transition={{ type: 'spring', stiffness: 400, damping: 30, mass: 0.8 }}
      >
        <div className="modal-head">
          <h2 id="wallet-modal-title">{isConnected ? 'Your wallet' : 'Connect a wallet'}</h2>
          <button type="button" className="close-btn" onClick={closeModal} aria-label="Close">
            <Icon name="close" size={16} />
          </button>
        </div>

        {isConnected ? (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>
            {justConnected && (
              <div className="center" style={{ marginBottom: 6 }}>
                <SuccessBurst size={72} />
                <div style={{ fontWeight: 600, marginTop: 4 }}>Wallet connected</div>
              </div>
            )}
            <p className="text-muted mt-0">You're connected to Quantum Safe on <LiveNet extra={null} />.</p>

            <div className="card-soft kv" style={{ padding: '6px 18px' }}>
              <div className="kv-row">
                <span>Wallet (owner)</span>
                <span className="wallet-chip">
                  <WalletLogo id={injectedId} size={18} />
                  <AddressCopy value={address} />
                </span>
              </div>
              <div className="kv-row">
                <span>Smart account</span>
                <span className={smartAccountAddress ? 'text-pink' : 'text-muted'}>
                  {smartAccountAddress ? <AddressCopy value={smartAccountAddress} /> : 'Not created yet'}
                </span>
              </div>
              <div className="kv-row">
                <span>Security</span>
                <span>{activeValidator === 'pq' ? 'Quantum-safe (Winternitz OTS)' : 'Classic (ECDSA)'}</span>
              </div>
              <div className="kv-row">
                <span>Network</span>
                <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                  {isCorrectChain ? <LiveNet extra={null} /> : <><span className="dot red" /> Chain ID: {chainId} (Wrong network)</>}
                </span>
              </div>
              {balance && (
                <div className="kv-row">
                  <span>Wallet balance</span>
                  <span>{balance}</span>
                </div>
              )}
              <div className="kv-row" style={{ alignItems: 'flex-start' }}>
                <span>Full address</span>
                <AddressCopy value={address} chars={10} tail={8} />
              </div>
            </div>

            {!isCorrectChain && (
              <div className="mt-16">
                <Alert tone="warn" title="Wrong network">
                  Switch your wallet to QMS Testnet (19480), Base Sepolia (84532), or Arbitrum Sepolia (421614) to use Quantum Safe.
                </Alert>
                {switchToQms && (
                  <Button variant="dark" block className="mt-8" onClick={switchToQms}>
                    Switch to QMS Testnet
                  </Button>
                )}
                {switchToChain && (
                  <Button variant="secondary" block className="mt-8" onClick={() => switchToChain(84532)}>
                    Switch to Base Sepolia
                  </Button>
                )}
                {switchToChain && (
                  <Button variant="secondary" block className="mt-8" onClick={() => switchToChain(421614)}>
                    Switch to Arbitrum Sepolia
                  </Button>
                )}
              </div>
            )}

            <div className="row mt-16">
              <Button variant="secondary" icon={copied ? 'check' : 'copy'} block onClick={handleCopy}>
                {copied ? 'Copied' : 'Copy address'}
              </Button>
              <Button variant="danger" icon="power" block onClick={handleDisconnect}>
                Disconnect
              </Button>
            </div>
          </motion.div>
        ) : (
          <div>
            <p className="text-muted mt-0">
              Pick how you want to connect. You'll approve it in your wallet. Default network: <LiveNet extra={null} />. Switch to Base Sepolia or Arbitrum Sepolia from the network pill.
            </p>

            {isConnecting && (
              <motion.div className="mt-16" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>
                <div className="loader-stage"><QuantumLoader size={64} label="Waiting for your wallet" /></div>
                <Alert tone="pink" icon="wallet" title="Waiting for your wallet…">
                  Approve the request in {activeRelay || 'your wallet'}.{' '}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      disconnect();
                      setActiveRelay('');
                    }}
                  >
                    Cancel
                  </button>
                </Alert>
              </motion.div>
            )}

            {(localError || connectError) && (
              <div className="mt-16">
                <Alert tone="error" title={humanizeUserError(localError || connectError).title} onClose={() => setLocalError('')}>
                  <ErrorDetails error={localError || connectError} />
                </Alert>
              </div>
            )}

            <div className="stack-sm mt-16">
              <button type="button" className="wallet-option" onClick={handleConnectInjected} disabled={!!activeRelay}>
                <span className="icon-tile brand">
                  <WalletLogo id={injectedId} size={48} />
                </span>
                <span className="grow">
                  <span className="title">
                    {hasInjected ? injectedName : 'MetaMask / Browser extension'}
                    {hasInjected && <Badge tone="green">Detected</Badge>}
                  </span>
                  <span className="sub">
                    {hasInjected ? 'Use the wallet installed in this browser' : 'MetaMask, Rabby, Brave, Coinbase extension'}
                  </span>
                </span>
                {activeRelay === injectedName ? <span className="spinner" /> : <Icon name="arrow" />}
              </button>

              <button type="button" className="wallet-option" onClick={handleConnectWalletConnect} disabled={!!activeRelay}>
                <span className="icon-tile brand">
                  <WalletLogo id="walletconnect" size={48} />
                </span>
                <span className="grow">
                  <span className="title">WalletConnect</span>
                  <span className="sub">Scan a QR code with MetaMask Mobile, Trust, Rainbow or any phone wallet</span>
                </span>
                {activeRelay === 'WalletConnect' ? <span className="spinner" /> : <Icon name="arrow" />}
              </button>
            </div>
            <div className="row-wrap between mt-16" style={{ alignItems: 'center' }}>
              <span className="text-muted text-xs mb-0">Works with</span>
              <WalletLogoRow />
            </div>

            <p className="text-muted text-xs center mt-16 mb-0">
              New to wallets? Install MetaMask, then come back and pick the first option.
            </p>
          </div>
        )}
      </motion.div>
    </motion.div>
    )}
    </AnimatePresence>,
    document.body
  );
}
