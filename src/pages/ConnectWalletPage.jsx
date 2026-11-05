import React, { useRef, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { setupNavigation } from '../utils/navigation';
import { useWallet } from '../context/WalletContext';
import { syncHeaderWalletState } from '../utils/domWalletSync';

export default function ConnectWalletPage() {
  const containerRef = useRef(null);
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

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const cleanupNav = setupNavigation(root, navigate);
    const cleanupHeader = syncHeaderWalletState(root, wallet, navigate);
    return () => {
      cleanupNav();
      cleanupHeader();
    };
  }, [navigate, wallet]);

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
    setActiveRelay('WalletConnect Protocol');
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
    <div ref={containerRef} className="min-h-screen bg-background font-body-md text-on-surface antialiased">
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-50 w-full bg-surface-container-high border-b-2 border-primary shadow-sm">
        <div className="w-full border-b border-primary/20 px-gutter py-space-xs flex flex-wrap items-center justify-between text-on-surface-variant bg-surface-container font-code-meta text-code-meta">
          <div className="flex items-center gap-space-md">
            <span className="tracking-wider text-primary font-bold">[ SYS_ID: G44-NODE // GROUND44 ]</span>
            <span className="hidden sm:inline border-l border-outline-variant pl-space-md">[ Network: QMS Testnet-4 (19480) ]</span>
            <span className="hidden md:inline border-l border-outline-variant pl-space-md">[ Latency: 13ms // Epoch: #84910 ]</span>
          </div>
          <div className="flex items-center gap-space-md">
            <div className="flex items-center gap-space-xs">
              <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-secondary-container' : 'bg-secondary-fixed'} animate-pulse`}></span>
              <span className="text-primary font-bold">
                {isConnected ? '[ Status: Connected ]' : isConnecting ? '[ Status: Handshaking... ]' : '[ Status: Ready ]'}
              </span>
            </div>
            <span className="hidden lg:inline border-l border-outline-variant pl-space-md">COORD: 52.5200° N, 13.4050° E</span>
          </div>
        </div>
        <div className="h-20 w-full px-gutter flex items-center justify-between gap-space-md bg-surface-container-high">
          <div className="flex items-center gap-space-lg">
            <a className="flex items-center gap-space-xs font-headline-md text-headline-md tracking-tight text-primary uppercase" data-path="landing" href="#">
              <span className="bg-primary text-on-primary px-space-xs py-0.5 font-code-meta text-code-meta border border-primary">44</span>GROUND44
            </a>
            <nav className="hidden xl:flex items-center border-2 border-primary bg-surface-container-lowest shadow-sm" data-active-classes="bg-primary text-on-primary font-semibold">
              <a className="px-space-md py-space-xs text-primary font-bold font-code-meta text-code-meta uppercase border-r border-primary hover:bg-secondary-container hover:text-primary transition-none" data-path="landing" href="#">Landing</a>
              <a aria-current="page" className="px-space-md py-space-xs uppercase border-r border-primary transition-none bg-primary text-on-primary font-semibold shadow-inner" data-path="connect-wallet" href="#">Connect Wallet</a>
              <a className="px-space-md py-space-xs text-primary font-bold font-code-meta text-code-meta uppercase border-r border-primary hover:bg-secondary-container hover:text-primary transition-none" data-path="dashboard" href="#">Dashboard</a>
              <a className="px-space-md py-space-xs text-primary font-bold font-code-meta text-code-meta uppercase border-r border-primary hover:bg-secondary-container hover:text-primary transition-none" data-path="create-account" href="#">Create Account</a>
              <a className="px-space-md py-space-xs text-primary font-bold font-code-meta text-code-meta uppercase border-r border-primary hover:bg-secondary-container hover:text-primary transition-none" data-path="validator-switch" href="#">Validator Switch</a>
              <a className="px-space-md py-space-xs text-primary font-bold font-code-meta text-code-meta uppercase border-r border-primary hover:bg-secondary-container hover:text-primary transition-none" data-path="send-transfer" href="#">Send Transfer</a>
              <a className="px-space-md py-space-xs text-primary font-bold font-code-meta text-code-meta uppercase hover:bg-secondary-container hover:text-primary transition-none" data-path="settings" href="#">Settings</a>
            </nav>
          </div>
          <div className="flex items-center gap-space-md">
            <div className="flex items-center border-2 border-primary bg-surface-container-lowest px-space-md py-space-xs shadow-sm cursor-pointer hover:bg-surface-container">
              <div className="flex items-center gap-space-xs">
                <span className={`w-2.5 h-2.5 ${isConnected ? 'bg-secondary-container' : 'bg-secondary-container'} border border-primary`}></span>
                <span className="font-code-meta text-code-meta tracking-wider text-primary font-bold">
                  {isConnected ? shortAddress : isConnecting ? 'CONNECTING...' : '[ CONNECT WALLET ]'}
                </span>
              </div>
              <span className="ml-space-md pl-space-md border-l border-outline-variant font-code-meta text-code-meta text-on-surface-variant hidden sm:inline">
                {isConnected ? '[ CONNECTED ]' : '[ QMS-4 ]'}
              </span>
            </div>
            <div className="w-8 h-8 rounded-full bg-primary border border-primary flex items-center justify-center cursor-pointer">
              <span className="material-symbols-outlined text-on-primary text-[18px]">person</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Connection Interface */}
      <main className="w-full pt-32 pb-20 px-gutter flex items-center justify-center">
        <div className="w-full max-w-xl bg-surface-container-lowest text-primary p-space-xl flex flex-col shadow-2xl border-2 border-primary brutalist-card">
          <div className="flex items-center justify-between pb-space-md mb-space-md bg-surface-container-low p-space-sm font-code-meta text-code-meta border-b border-primary">
            <span className="font-bold flex items-center gap-2">
              <span className="w-2.5 h-2.5 bg-secondary-container inline-block border border-primary"></span>
              [ TERMINAL AUTHENTICATION // ERC-4337 ]
            </span>
            <span className="text-secondary font-bold font-code-meta">[ STEP 2 OF 7 ]</span>
          </div>

          <h1 className="font-headline-lg text-headline-lg uppercase mb-space-xs tracking-tight">Connect Smart Wallet</h1>
          <p className="font-body-md text-body-md text-on-surface-variant mb-space-lg leading-relaxed">
            Select your preferred connection relay below to initialize a post-quantum session on QMS Testnet.
          </p>

          {/* Connection Status Banner */}
          {isConnecting && (
            <div className="mb-space-md p-space-md bg-secondary-fixed/20 border-2 border-secondary-fixed font-code-meta text-code-meta text-primary flex items-center justify-between">
              <div className="flex items-center gap-space-sm">
                <span className="w-3 h-3 bg-secondary-fixed rounded-full animate-ping"></span>
                <span>[ AWAITING APPROVAL: {activeRelay || 'WALLET HANDSHAKE...'} ]</span>
              </div>
              <button
                onClick={() => {
                  disconnect();
                  setActiveRelay('');
                }}
                className="text-error font-bold uppercase text-[11px] hover:underline"
              >
                [ Cancel ]
              </button>
            </div>
          )}

          {isConnected && (
            <div className="mb-space-md p-space-md bg-secondary-container/20 border-2 border-primary font-code-meta text-code-meta text-primary flex items-center justify-between">
              <div>
                <span className="font-bold text-secondary">[ CONNECTED ]</span>
                <span className="ml-2 font-mono text-[13px]">{shortAddress} ({address})</span>
              </div>
              <button
                onClick={disconnect}
                className="text-error font-bold hover:underline uppercase text-[11px]"
              >
                [ Disconnect ]
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="mb-space-md p-space-md bg-error/10 border-2 border-error font-code-meta text-code-meta text-error flex flex-col gap-2">
              <div className="flex items-start justify-between">
                <span className="font-bold uppercase">[ CONNECTION NOTICE ]</span>
                <button onClick={() => setErrorMsg('')} className="font-bold text-error">✕</button>
              </div>
              <div className="text-[12px] leading-relaxed">{errorMsg}</div>
              {errorMsg.includes('WalletConnect') && (
                <button
                  onClick={handleConnectWalletConnect}
                  className="self-start mt-1 bg-primary text-on-primary px-space-md py-1 text-[11px] font-bold uppercase hover:bg-secondary-fixed hover:text-primary transition-none"
                >
                  [ Open WalletConnect QR Code ]
                </button>
              )}
            </div>
          )}

          {/* Interactive Connection Buttons */}
          <div className="space-y-space-sm font-code-meta text-code-meta mb-space-lg">
            <button
              onClick={() => handleConnectBrowser('MetaMask / Browser Extension')}
              className="w-full bg-surface-container-low border-2 border-primary p-space-md flex justify-between items-center hover:bg-secondary-fixed hover:border-primary transition-none text-left group cursor-pointer"
            >
              <div>
                <div className="font-bold text-primary text-body-md group-hover:text-primary">MetaMask / Browser Extension</div>
                <div className="text-on-surface-variant text-[11px]">Connect installed injected Web3 provider (MetaMask, Rabby, Brave, etc.)</div>
              </div>
              <span className="font-bold text-headline-md group-hover:translate-x-1 transition-transform">→</span>
            </button>

            <button
              onClick={handleConnectWalletConnect}
              className="w-full bg-surface-container-low border-2 border-primary p-space-md flex justify-between items-center hover:bg-secondary-fixed hover:border-primary transition-none text-left group cursor-pointer"
            >
              <div>
                <div className="font-bold text-primary text-body-md group-hover:text-primary">WalletConnect QR Protocol</div>
                <div className="text-on-surface-variant text-[11px]">Scan QR code with any mobile wallet app or desktop client</div>
              </div>
              <span className="font-bold text-headline-md group-hover:translate-x-1 transition-transform">→</span>
            </button>

            <button
              onClick={() => handleConnectBrowser('QMS Vault')}
              className="w-full bg-surface-container-low border-2 border-primary p-space-md flex justify-between items-center hover:bg-secondary-fixed hover:border-primary transition-none text-left group cursor-pointer"
            >
              <div>
                <div className="font-bold text-primary text-body-md group-hover:text-primary">QMS Vault (Hardware PQ Enclave)</div>
                <div className="text-on-surface-variant text-[11px]">NIST FIPS-205 SLH-DSA Stateless Key Enclave · Instant Signer</div>
              </div>
              <span className="font-bold text-headline-md group-hover:translate-x-1 transition-transform">→</span>
            </button>

            <button
              onClick={() => handleConnectBrowser('Passkey Direct')}
              className="w-full bg-primary text-on-primary border-2 border-primary p-space-md flex justify-between items-center hover:bg-secondary-fixed hover:text-primary transition-none text-left group cursor-pointer"
            >
              <div>
                <div className="font-bold text-body-md flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[18px]">key</span>
                  <span>1-Click Biometric Passkey (Touch ID / Face ID)</span>
                </div>
                <div className="text-primary-fixed text-[11px] group-hover:text-primary">WebAuthn FIDO2 Enclave · Direct Auth</div>
              </div>
              <span className="font-bold text-headline-md group-hover:translate-x-1 transition-transform">→</span>
            </button>
          </div>

          <div className="p-space-md bg-surface-container-low border border-primary/20 flex flex-wrap items-center justify-between font-code-meta text-code-meta gap-2">
            <span className="text-on-surface-variant">[ RELAY: SPONSORED_OPEN ]</span>
            <span className="text-primary font-bold">[ NETWORK: QMS TESTNET (19480) ]</span>
            <span className="text-secondary font-bold">[ 100% SUBSIDIZED GAS ]</span>
          </div>

          <div className="mt-space-lg flex gap-space-sm">
            <button
              onClick={() => navigate('/')}
              className="flex-1 bg-surface-container-low text-primary border-2 border-primary py-space-sm font-code-meta uppercase font-bold text-center hover:bg-surface-container transition-none"
            >
              [ ← Back to Landing ]
            </button>
            <button
              onClick={() => navigate('/dashboard')}
              className="flex-2 bg-secondary-container hover:bg-primary text-primary hover:text-on-primary border-2 border-primary py-space-sm px-space-md font-code-meta uppercase font-bold text-center transition-none"
            >
              [ Enter Dashboard → ]
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
