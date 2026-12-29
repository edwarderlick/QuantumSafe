import React, { useEffect } from 'react';
import { Routes, Route, useLocation, Navigate } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import LandingPage from './pages/LandingPage';
import WalletModal from './components/WalletModal';
import { NavBar, Footer } from './components/Layout';
import { SiteAura } from './components/Atmosphere';
import { walletAppUrl } from './utils/navigation';

function WalletRedirect({ hash = 'home' }) {
  const { pathname, search } = useLocation();
  useEffect(() => {
    const q = new URLSearchParams(search);
    const resolvedHash =
      pathname === '/send-transfer' && q.get('mode') === 'batch' ? 'batch' : hash;
    const isOnboarding = ['/welcome', '/app', '/connect-wallet', '/connect', '/create-account'].includes(pathname);
    if (isOnboarding) {
      window.location.replace(walletAppUrl(pathname + (search || '')) || '/wallet.html?setup=connect');
    } else {
      window.location.replace('/wallet.html' + (search || '') + '#' + resolvedHash);
    }
  }, [pathname, search, hash]);
  return null;
}

function ScrollOnNav() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const t = window.setTimeout(() => {
        document.querySelector(hash)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
      return () => window.clearTimeout(t);
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="qs-app">
        <WalletModal />
        <a className="skip-link" href="#main">Skip to content</a>
        <SiteAura />
        <NavBar />
        <main className="qs-main" id="main">
          <ScrollOnNav />
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/landing" element={<LandingPage />} />
            <Route path="/dashboard" element={<WalletRedirect hash="home" />} />
            <Route path="/swap" element={<WalletRedirect hash="swap" />} />
            <Route path="/send-transfer" element={<WalletRedirect hash="send" />} />
            <Route path="/send" element={<WalletRedirect hash="send" />} />
            <Route path="/bridge" element={<WalletRedirect hash="bridge" />} />
            <Route path="/history" element={<WalletRedirect hash="activity" />} />
            <Route path="/activity" element={<WalletRedirect hash="activity" />} />
            <Route path="/validator-switch" element={<WalletRedirect hash="security" />} />
            <Route path="/switch-validator" element={<WalletRedirect hash="security" />} />
            <Route path="/security" element={<WalletRedirect hash="security" />} />
            <Route path="/settings" element={<WalletRedirect hash="settings" />} />
            <Route path="/welcome" element={<WalletRedirect hash="home" />} />
            <Route path="/app" element={<WalletRedirect hash="home" />} />
            <Route path="/connect-wallet" element={<WalletRedirect hash="home" />} />
            <Route path="/connect" element={<WalletRedirect hash="home" />} />
            <Route path="/create-account" element={<WalletRedirect hash="home" />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        <Footer />
      </div>
    </MotionConfig>
  );
}
