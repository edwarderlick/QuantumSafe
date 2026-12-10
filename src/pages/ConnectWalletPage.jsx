import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { Alert, Button, Icon, SetupStepper, Badge } from '../components/ui';
import { motion } from 'framer-motion';
import { Stagger, StaggerItem, QuantumLoader, EASE } from '../motion';

export default function ConnectWalletPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const { isConnected, isConnecting, shortAddress, address, connectBrowser, connectWalletConnect, disconnect } = wallet;
  const [errorMsg, setErrorMsg] = useState('');
  const [activeRelay, setActiveRelay] = useState('');

  // If already connected, auto-navigate to Dashboard
  useEffect(() => {
    if (isConnected) {
      const timer = setTimeout(() => {
        navigate('/dashboard');
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [isConnected, navigate]);

  const handleConnectBrowser = async (providerLabel) => {
    setErrorMsg('');
    setActiveRelay(providerLabel);
    try {
      await connectBrowser();
      navigate('/dashboard');
    } catch (err) {
      console.error('Browser connection failed:', err);
      const msg = err?.message || 'Connection failed or rejected.';
      if (msg.includes('No browser wallet') || msg.includes('not detected')) {
        setErrorMsg('No browser extension (MetaMask/Rabby) found. Click below to use WalletConnect QR code on your mobile wallet.');
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setActiveRelay('');
    }
  };

  const handleConnectWalletConnect = async () => {
    setErrorMsg('');
    setActiveRelay('WalletConnect');
    try {
      await connectWalletConnect();
      navigate('/dashboard');
    } catch (err) {
      console.error('WalletConnect failed:', err);
      setErrorMsg(err?.message || 'WalletConnect session cancelled or rejected.');
    } finally {
      setActiveRelay('');
    }
  };

  return (
    <Layout>
      <div className="page">
        <div className="container container-sm">
          <SetupStepper current={1} onGo={navigate} />
          <motion.div className="card" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE }}>
            <div className="eyebrow">Step 1 of 4</div>
            <h1 style={{ fontSize: 38, margin: '6px 0 8px' }}>Connect your wallet</h1>
            <p className="text-body mt-0">
              Your wallet becomes the owner of your QuantumSafe smart account. You'll approve the connection in your wallet. Nothing is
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
                  <span className="mono">{shortAddress}</span> <span className="text-xs mono break">({address})</span>. Taking you to your
                  dashboard…{' '}
                  <button type="button" className="link-btn" onClick={disconnect}>
                    Disconnect
                  </button>
                </Alert>
              </div>
            )}

            {errorMsg && (
              <div className="mt-16">
                <Alert tone="error" title="Connection problem" onClose={() => setErrorMsg('')}>
                  {errorMsg}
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
                onClick={() => handleConnectBrowser('MetaMask / Browser Extension')}
              >
                <span className="icon-tile"><Icon name="wallet" size={22} /></span>
                <span className="grow">
                  <span className="title">MetaMask / Browser extension <Badge tone="pink">Recommended</Badge></span>
                  <span className="sub">MetaMask, Rabby, Brave and other installed wallets</span>
                </span>
                {activeRelay === 'MetaMask / Browser Extension' ? <span className="spinner" /> : <Icon name="arrow" />}
              </StaggerItem>
              <StaggerItem as="button" type="button" className="wallet-option" disabled={!!activeRelay} onClick={handleConnectWalletConnect}>
                <span className="icon-tile grey"><Icon name="qr" size={22} /></span>
                <span className="grow">
                  <span className="title">WalletConnect</span>
                  <span className="sub">Scan a QR code with any mobile wallet app</span>
                </span>
                {activeRelay === 'WalletConnect' ? <span className="spinner" /> : <Icon name="arrow" />}
              </StaggerItem>
            </Stagger>

            <div className="card-soft row-wrap between mt-24 text-sm">
              <span className="row" style={{ gap: 8 }}><span className="dot" /> QMS Testnet (19480)</span>
              <span className="text-muted">Smart account fees sponsored by paymaster</span>
            </div>

            <div className="row-wrap mt-24">
              <Button variant="secondary" icon="back" onClick={() => navigate('/')}>
                Back to home
              </Button>
              <Button arrow onClick={() => navigate('/dashboard')}>
                Go to dashboard
              </Button>
            </div>
          </motion.div>
        </div>
      </div>
    </Layout>
  );
}
