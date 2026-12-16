import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { Alert, Button, Icon, SetupStepper, Badge, WalletLogo, WalletLogoRow, LiveNet, detectInjectedWallet, AddressCopy, ErrorDetails } from '../components/ui';
import { humanizeUserError } from '../utils/userErrors';
import { motion } from 'framer-motion';
import { Stagger, StaggerItem, QuantumLoader, EASE } from '../motion';
import { PageAura } from '../components/Atmosphere';

export default function ConnectWalletPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const { isConnected, isConnecting, address, connectBrowser, connectWalletConnect, disconnect, nextSetupPath, isAccountStateLoading } = wallet;
  const [errorMsg, setErrorMsg] = useState('');
  const [errorObj, setErrorObj] = useState(null);
  const [activeRelay, setActiveRelay] = useState('');
  const injected = detectInjectedWallet();

  useEffect(() => {
    if (isConnected && !isAccountStateLoading) {
      const timer = setTimeout(() => {
        navigate(nextSetupPath || '/create-account');
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [isConnected, isAccountStateLoading, navigate, nextSetupPath]);

  const handleConnectBrowser = async (providerLabel) => {
    setErrorMsg('');
    setErrorObj(null);
    setActiveRelay(providerLabel);
    try {
      await connectBrowser();
    } catch (err) {
      console.error('Browser connection failed:', err);
      const info = humanizeUserError(err);
      const msg = err?.message || info.message;
      if (msg.includes('No browser wallet') || msg.includes('not detected')) {
        setErrorMsg('No browser extension (MetaMask/Rabby) found. Click below to use WalletConnect QR code on your mobile wallet.');
      } else {
        setErrorObj(err);
        setErrorMsg(info.message);
      }
    } finally {
      setActiveRelay('');
    }
  };

  const handleConnectWalletConnect = async () => {
    setErrorMsg('');
    setErrorObj(null);
    setActiveRelay('WalletConnect');
    try {
      await connectWalletConnect();
    } catch (err) {
      console.error('WalletConnect failed:', err);
      const info = humanizeUserError(err);
      setErrorObj(err);
      setErrorMsg(info.message);
    } finally {
      setActiveRelay('');
    }
  };

  return (
    <Layout>
      <div className="page">
        <PageAura />
        <div className="container">
          <SetupStepper current={1} onGo={navigate} />
          <div className="grid grid-main">
          <motion.div className="card" initial={{ y: 12 }} animate={{ y: 0 }} transition={{ duration: 0.4, ease: EASE }}>
            <div className="eyebrow">Step 1 of 4</div>
            <h1 style={{ margin: '8px 0 10px' }}>Connect your wallet</h1>
            <p className="lead" style={{ margin: 0 }}>
              Your wallet becomes the owner of your Quantum Safe smart account. You'll approve the connection in your wallet. Nothing is
              sent or signed yet.
            </p>

            {isConnecting && (
              <div className="mt-16">
                <div className="loader-stage"><QuantumLoader size={60} label="Waiting for approval" /></div>
                <Alert tone="pink" icon="wallet" title="Waiting for approval…">
                  Check {activeRelay || 'your wallet'} to approve the connection.{' '}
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
              </div>
            )}

            {isConnected && (
              <div className="mt-16">
                <Alert tone="success" title="Connected">
                  <AddressCopy value={address} />. Taking you to the next step…{' '}
                  <button type="button" className="link-btn" onClick={disconnect}>
                    Disconnect
                  </button>
                </Alert>
              </div>
            )}

            {errorMsg && (
              <div className="mt-16">
                <Alert tone="error" title={errorObj ? humanizeUserError(errorObj).title : 'Connection problem'} onClose={() => { setErrorMsg(''); setErrorObj(null); }}>
                  {errorMsg}
                  {errorObj ? <ErrorDetails error={errorObj}><></></ErrorDetails> : null}
                  {errorMsg.includes('WalletConnect') && (
                    <div className="mt-8">
                      <Button size="sm" variant="dark" icon="qr" onClick={handleConnectWalletConnect}>
                        Open WalletConnect QR code
                      </Button>
                    </div>
                  )}
                </Alert>
              </div>
            )}

            <Stagger onMount delay={0.15} className="stack-sm mt-24">
              <StaggerItem
                as="button"
                type="button"
                className="wallet-option"
                disabled={!!activeRelay}
                onClick={() => handleConnectBrowser(injected.detected ? injected.name : 'MetaMask / Browser Extension')}
              >
                <span className="icon-tile brand"><WalletLogo id={injected.id} size={48} /></span>
                <span className="grow">
                  <span className="title">
                    {injected.detected ? injected.name : 'MetaMask / Browser extension'}
                    {injected.detected ? <Badge tone="green">Detected</Badge> : <Badge tone="pink">Recommended</Badge>}
                  </span>
                  <span className="sub">MetaMask, Rabby, Brave, Coinbase and other installed wallets</span>
                </span>
                {activeRelay && activeRelay !== 'WalletConnect' ? <span className="spinner" /> : <Icon name="arrow" />}
              </StaggerItem>
              <StaggerItem as="button" type="button" className="wallet-option" disabled={!!activeRelay} onClick={handleConnectWalletConnect}>
                <span className="icon-tile brand"><WalletLogo id="walletconnect" size={48} /></span>
                <span className="grow">
                  <span className="title">WalletConnect</span>
                  <span className="sub">Scan a QR code with any mobile wallet app</span>
                </span>
                {activeRelay === 'WalletConnect' ? <span className="spinner" /> : <Icon name="arrow" />}
              </StaggerItem>
            </Stagger>

            <div className="row-wrap mt-16" style={{ alignItems: 'center', gap: 12 }}>
              <span className="text-muted text-xs mb-0">Works with</span>
              <WalletLogoRow />
            </div>
            <div className="card-soft row-wrap between mt-24 text-sm">
              <span className="row" style={{ gap: 8 }}><LiveNet extra={null} /></span>
              <span className="text-muted">Inner UserOp gas: paymaster. Outer handleOps: your wallet.</span>
            </div>

            <div className="row-wrap mt-24">
              <Button variant="secondary" icon="back" onClick={() => navigate('/')}>
                Back to home
              </Button>
              <Button arrow onClick={() => navigate(isConnected ? (nextSetupPath || '/dashboard') : '/dashboard')}>
                {isConnected ? 'Continue' : 'Go to dashboard'}
              </Button>
            </div>
          </motion.div>

          <motion.aside
            className="stack side-panel"
            initial={{ y: 12 }}
            animate={{ y: 0 }}
            transition={{ duration: 0.45, ease: EASE }}
          >
            <div className="card card-pink">
              <div className="loader-stage"><QuantumLoader size={72} label="Quantum-safe core" /></div>
              <h3 className="center">What happens next</h3>
              <p className="text-muted center mt-0">Your wallet becomes the owner. Nothing is signed until you create the account.</p>
              <div className="kv">
                <div className="kv-row"><span>1. Connect</span><span>You are here</span></div>
                <div className="kv-row"><span>2. Create</span><span>Deploy ERC-4337</span></div>
                <div className="kv-row"><span>3. Turn on Winternitz OTS</span><span>Hash-based keys</span></div>
                <div className="kv-row"><span>4. Send</span><span>One-time keys</span></div>
              </div>
            </div>
            <div className="card">
              <div className="row between">
                <span className="icon-tile"><Icon name="shield" size={20} /></span>
                <LiveNet />
              </div>
              <h3 className="mt-16">Same wallet, stronger keys</h3>
              <p className="text-muted mb-0">No new seed phrase. Hash-based Winternitz OTS keys are generated for this smart account, and you can switch security any time.</p>
            </div>
          </motion.aside>
          </div>
        </div>
      </div>
    </Layout>
  );
}
