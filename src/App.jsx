import React from 'react';
import { Routes, Route, useLocation, Navigate } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import LandingPage from './pages/LandingPage';
import ConnectWalletPage from './pages/ConnectWalletPage';
import DashboardPage from './pages/DashboardPage';
import CreateAccountPage from './pages/CreateAccountPage';
import ValidatorSwitchPage from './pages/ValidatorSwitchPage';
import SendTransferPage from './pages/SendTransferPage';
import SettingsPage from './pages/SettingsPage';
import WalletModal from './components/WalletModal';
import { NavBar, Footer } from './components/Layout';
import { EASE } from './motion';

export default function App() {
  const location = useLocation();
  return (
    <MotionConfig reducedMotion="user">
      <WalletModal />
      <div className="qs-app">
        <NavBar />
        <main className="qs-main">
          <AnimatePresence mode="wait" initial={false} onExitComplete={() => window.scrollTo(0, 0)}>
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE } }}
              exit={{ opacity: 0, y: -10, transition: { duration: 0.18, ease: [0.4, 0, 1, 1] } }}
            >
              <Routes location={location}>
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
            </motion.div>
          </AnimatePresence>
        </main>
        <Footer />
      </div>
    </MotionConfig>
  );
}
