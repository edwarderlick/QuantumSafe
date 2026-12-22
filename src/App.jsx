import React, { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, useLocation, Navigate } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import LandingPage from './pages/LandingPage';
import WalletModal from './components/WalletModal';
import { NavBar, Footer } from './components/Layout';
import { SiteAura } from './components/Atmosphere';

const ConnectWalletPage = lazy(() => import('./pages/ConnectWalletPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const CreateAccountPage = lazy(() => import('./pages/CreateAccountPage'));
const ValidatorSwitchPage = lazy(() => import('./pages/ValidatorSwitchPage'));
const SendTransferPage = lazy(() => import('./pages/SendTransferPage'));
const SwapPage = lazy(() => import('./pages/SwapPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const HistoryPage = lazy(() => import('./pages/HistoryPage'));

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
      <WalletModal />
      <div className="qs-app">
        <a className="skip-link" href="#main">Skip to content</a>
        <SiteAura />
        <NavBar />
        <main className="qs-main" id="main">
          <ScrollOnNav />
          <Suspense fallback={<div className="route-fallback" aria-hidden="true" />}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/landing" element={<LandingPage />} />
              <Route path="/connect-wallet" element={<ConnectWalletPage />} />
              <Route path="/connect" element={<ConnectWalletPage />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/create-account" element={<CreateAccountPage />} />
              <Route path="/validator-switch" element={<ValidatorSwitchPage />} />
              <Route path="/switch-validator" element={<ValidatorSwitchPage />} />
              <Route path="/security" element={<ValidatorSwitchPage />} />
              <Route path="/send-transfer" element={<SendTransferPage />} />
              <Route path="/send" element={<SendTransferPage />} />
              <Route path="/swap" element={<SwapPage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/activity" element={<HistoryPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
        <Footer />
      </div>
    </MotionConfig>
  );
}
