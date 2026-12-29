import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import { WalletLogo, WalletLogoRow, detectInjectedWallet, ErrorDetails } from '../components/ui';
import { subscribeInjectedWallets } from '../utils/injectedWallets.js';
import SeedVaultDialog from '../components/SeedVaultDialog';
import { humanizeUserError } from '../utils/userErrors';

const short = (v) => (v ? `${v.slice(0, 6)}…${v.slice(-4)}` : '');

export default function ConnectWalletPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const { isConnected, isConnecting, address, connectBrowser, connectWalletConnect, cancelConnect, disconnect, nextSetupPath, isAccountStateLoading } = wallet;
  const [errorMsg, setErrorMsg] = useState('');
  const [errorObj, setErrorObj] = useState(null);
  const [activeRelay, setActiveRelay] = useState('');
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [wallets, setWallets] = useState(() => detectInjectedWallet().wallets || []);
  useEffect(() => subscribeInjectedWallets(setWallets), []);

  useEffect(() => {
    if (isConnected && !isAccountStateLoading) {
      const timer = setTimeout(() => {
        navigate(nextSetupPath || '/create-account');
      }, 450);
      return () => clearTimeout(timer);
    }
  }, [isConnected, isAccountStateLoading, navigate, nextSetupPath]);

  const handleConnectBrowser = async (wallet) => {
    setErrorMsg('');
    setErrorObj(null);
    setActiveRelay(wallet?.name || 'Browser wallet');
    try {
      await connectBrowser(wallet);
    } catch (err) {
      if (err?.code === 'CONNECT_CANCELLED') return;
      console.error('Browser connection failed:', err);
      const info = humanizeUserError(err);
      const msg = err?.message || info.message;
      if (err?.code === 'NO_INJECTED' || msg.includes('No browser wallet') || msg.includes('not detected')) {
        setErrorMsg('No browser extension (MetaMask/Rabby) found. Use WalletConnect below to scan with a mobile wallet.');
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
    <div className="onb-wrap">
      <div className="onb-steps-bar" role="navigation" aria-label="Setup steps">
        <button type="button" className="onb-step-pill active" onClick={() => navigate('/connect-wallet')}><i>1</i>Connect</button>
        <button type="button" className="onb-step-pill" onClick={() => navigate('/create-account')}><i>2</i>Create account</button>
        <button type="button" className="onb-step-pill" onClick={() => navigate('/validator-switch')}><i>3</i>Signing keys</button>
      </div>

      <div className="page-head">
        <div>
          <h1 className="title">Connect your wallet</h1>
          <p className="sub">Your wallet becomes the owner of your QuantumSafe smart account. Nothing is signed yet.</p>
        </div>
      </div>

      <div className="onb-hero-grid">
        <section className="sheet pad">
          {isConnecting && (
            <div className="proto-notice">
              <div className="proto-notice-copy">
                <b>Waiting for approval in {activeRelay || 'your wallet'}…</b>
                <span>Confirm the connection prompt in your wallet extension or mobile app.</span>
              </div>
              <button
                type="button"
                className="proto-pill-btn"
                onClick={() => { cancelConnect?.(); disconnect(); setActiveRelay(''); }}
              >
                Cancel
              </button>
            </div>
          )}

          {isConnected && address && (
            <div className="proto-notice ok">
              <div className="proto-notice-copy">
                <b>Wallet connected ({short(address)})</b>
                <span>{isAccountStateLoading ? 'Checking your smart account status…' : 'Redirecting to the next step…'}</span>
              </div>
              <button type="button" className="proto-pill-btn primary" onClick={() => navigate(nextSetupPath || '/create-account')}>
                Continue →
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="proto-notice err">
              <div className="proto-notice-copy">
                <b>Could not connect</b>
                <span>{errorMsg}</span>
                {errorObj && <ErrorDetails error={errorObj} />}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {wallets.length === 0 ? (
              <div className="onb-wallet-opt" role="status">
                <WalletLogo id="metamask" size={34} />
                <div className="ow-meta">
                  <b>No browser wallet installed</b>
                  <small>Install MetaMask, Rabby, or another extension, or scan with WalletConnect</small>
                </div>
              </div>
            ) : wallets.map((wallet) => (
              <button
                key={wallet.rdns || wallet.uuid || wallet.id}
                type="button"
                className="onb-wallet-opt"
                disabled={isConnecting}
                onClick={() => handleConnectBrowser(wallet)}
              >
                {wallet.icon
                  ? <img src={wallet.icon} alt="" width={34} height={34} />
                  : <WalletLogo id={wallet.id || 'metamask'} size={34} />}
                <div className="ow-meta">
                  <b>
                    {wallet.name}
                    <span className="tag p">Detected</span>
                  </b>
                  <small>Use the wallet installed in this browser</small>
                </div>
                <span style={{ color: 'var(--pp-muted)', fontSize: 16 }}>→</span>
              </button>
            ))}

            <button
              type="button"
              className="onb-wallet-opt"
              disabled={isConnecting}
              onClick={handleConnectWalletConnect}
            >
              <WalletLogo id="walletconnect" size={34} />
              <div className="ow-meta">
                <b>WalletConnect</b>
                <small>Scan a QR code with any mobile wallet app</small>
              </div>
              <span style={{ color: 'var(--pp-muted)', fontSize: 16 }}>→</span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--pp-line)', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 12, color: 'var(--pp-muted)' }}>Works with</span>
              <WalletLogoRow size={22} />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="proto-pill-btn" onClick={() => navigate('/welcome')}>← Back</button>
              <button type="button" className="proto-pill-btn dark" onClick={() => navigate('/dashboard')}>Go to Home</button>
            </div>
          </div>
        </section>

        <aside style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="sheet pad">
            <div className="h-row">
              <h3>What happens next</h3>
              <span className="tag g">{wallet.chainConfig.name}</span>
            </div>
            <div className="onb-kv">
              <div className="onb-kv-row"><span>1. Connect</span><b>You are here</b></div>
              <div className="onb-kv-row"><span>2. Create account</span><b>Deploy ERC-4337 smart account</b></div>
              <div className="onb-kv-row"><span>3. Signing keys</span><b>Enable W-OTS+ or Hybrid</b></div>
              <div className="onb-kv-row"><span>4. Backup</span><b>Save encrypted key file</b></div>
            </div>
          </section>

          <section className="sheet pad">
            <div className="h-row">
              <h3>Returning user?</h3>
              <span className="tag n">Encrypted vault</span>
            </div>
            <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--pp-muted)', lineHeight: 1.5 }}>
              If you already exported a QuantumSafe encrypted key backup on another device, you can restore it now or after connecting.
            </p>
            <button type="button" className="proto-pill-btn" onClick={() => setRestoreOpen(true)}>
              Restore from backup file
            </button>
          </section>
        </aside>
      </div>

      <SeedVaultDialog open={restoreOpen} mode="restore" onClose={() => setRestoreOpen(false)} />
    </div>
  );
}
