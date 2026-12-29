import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import { WalletLogoRow } from '../components/ui';
import { PremiumLogo } from '../components/PremiumSurface';
import SeedVaultDialog from '../components/SeedVaultDialog';
import { mustCreateFirst } from '../utils/walletGates';

export default function WalletWelcomePage() {
  const wallet = useWallet();
  const navigate = useNavigate();
  const [restoreOpen, setRestoreOpen] = useState(false);
  const needsAccount = mustCreateFirst(wallet);
  const target = !wallet.isConnected ? '/connect-wallet' : needsAccount ? '/create-account' : '/dashboard';

  return (
    <div className="onb-wrap">
      <div className="onb-hero-grid">
        <section>
          <span className="onb-badge"><i />{wallet.chainConfig.name} · Smart Account</span>
          <h1 className="onb-title">
            A familiar wallet.<br />
            <span>A safer next chapter.</span>
          </h1>
          <p className="onb-lead">
            Create your QuantumSafe smart account using the wallet you already have. One fixed address for your tokens,
            batch transfers, swaps, and hash-based one-time signing keys.
          </p>
          <div className="onb-cta-row">
            <button type="button" className="onb-btn-main" onClick={() => navigate(target)}>
              {wallet.isConnected ? (needsAccount ? 'Create my smart account' : 'Open my wallet') : 'Get started'} →
            </button>
            <button type="button" className="onb-btn-ghost" onClick={() => setRestoreOpen(true)}>
              Restore encrypted backup
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18, flexWrap: 'wrap' }}>
            <WalletLogoRow size={24} />
            <span style={{ fontSize: 12.5, color: 'var(--pp-muted)' }}>Works with MetaMask, Rabby, Coinbase &amp; WalletConnect</span>
          </div>
          <div className="proto-notice" style={{ marginBottom: 0 }}>
            <div className="proto-notice-copy">
              <b>{wallet.chainConfig.name} (Chain {wallet.activeChainId})</b>
              <span>Use test tokens only. Deploying a smart account uses a small network fee paid by your connected wallet.</span>
            </div>
          </div>
        </section>

        <section className="sheet pad">
          <div className="onb-card-preview">
            <div className="ocp-top">
              <PremiumLogo size={26} />
              <span className="ocp-chip">ERC-4337 · W-OTS+</span>
            </div>
            <PremiumLogo className="ocp-mark" />
            <div className="ocp-bot">
              <small>QuantumSafe smart account</small>
              <b>{wallet.smartAccountAddress || 'Predicted after connecting your wallet'}</b>
            </div>
          </div>

          <div className="h-row" style={{ marginBottom: 6 }}>
            <h3>How setup works</h3>
            <span className="tag n">3 steps</span>
          </div>
          <ol className="onb-step-list">
            <li>
              <span className="onb-step-num">01</span>
              <div>
                <h3>Connect your wallet</h3>
                <p>Use MetaMask, Rabby, or WalletConnect. Your existing seed phrase never leaves your wallet.</p>
              </div>
            </li>
            <li>
              <span className="onb-step-num">02</span>
              <div>
                <h3>Deploy your smart account</h3>
                <p>Review your deterministic smart account address and confirm one deployment on {wallet.chainConfig.name}.</p>
              </div>
            </li>
            <li>
              <span className="onb-step-num">03</span>
              <div>
                <h3>Turn on one-time signing &amp; backup</h3>
                <p>Enable W-OTS+ or Hybrid signing and save your encrypted backup file before sending.</p>
              </div>
            </li>
          </ol>
          <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--pp-line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5, color: 'var(--pp-muted)' }}>
            <span>Already set up?</span>
            <Link to={wallet.isConnected ? '/dashboard' : '/connect-wallet'} style={{ color: 'var(--pp-pink)', fontWeight: 600, textDecoration: 'none' }}>
              Open your wallet →
            </Link>
          </div>
        </section>
      </div>

      <SeedVaultDialog
        open={restoreOpen}
        mode="restore"
        onClose={() => setRestoreOpen(false)}
      />
    </div>
  );
}
