import React, { useEffect } from 'react';
import { Routes, Route, useLocation, Navigate } from 'react-router-dom';
import LandingPage from './pages/LandingPage';
import ConnectWalletPage from './pages/ConnectWalletPage';
import DashboardPage from './pages/DashboardPage';
import CreateAccountPage from './pages/CreateAccountPage';
import ValidatorSwitchPage from './pages/ValidatorSwitchPage';
import SendTransferPage from './pages/SendTransferPage';
import SettingsPage from './pages/SettingsPage';
import WalletModal from './components/WalletModal';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <WalletModal />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/landing" element={<LandingPage />} />
        <Route path="/connect-wallet" element={<ConnectWalletPage />} />
        <Route path="/connect" element={<ConnectWalletPage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/create-account" element={<CreateAccountPage />} />
        <Route path="/validator-switch" element={<ValidatorSwitchPage />} />
        <Route path="/switch-validator" element={<ValidatorSwitchPage />} />
        <Route path="/send-transfer" element={<SendTransferPage />} />
        <Route path="/send" element={<SendTransferPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
