import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import { Icon, LogoMark } from './ui';
import { QMS_EXPLORER_URL } from '../contracts/addresses';

const LINKS = [
  { to: '/', label: 'Home', end: true },
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/create-account', label: 'Create account' },
  { to: '/validator-switch', label: 'Security' },
  { to: '/send-transfer', label: 'Send' },
  { to: '/settings', label: 'Settings' },
];

function NetworkPill() {
  const { isConnected, isCorrectChain, switchToQms } = useWallet();
  if (isConnected && !isCorrectChain) {
    return (
      <button type="button" className="net-pill warn" onClick={() => switchToQms?.()} title="Your wallet is on another network. Click to switch to QMS Testnet.">
        <span className="dot red" /> Wrong network · Switch
      </button>
    );
  }
  return (
    <span className="net-pill hide-sm" title="QMS Testnet, chain ID 19480">
      <span className={'dot ' + (isConnected ? '' : 'grey')} /> QMS Testnet
    </span>
  );
}

function WalletButton() {
  const { isConnected, isConnecting, shortAddress, address, openModal, disconnect } = useWallet();
  if (isConnected && shortAddress) {
    return (
      <>
        <button type="button" className="btn btn-secondary btn-sm" onClick={openModal} title={'Connected: ' + address + '\nClick to view details or disconnect'}>
          <span className="dot" />
          <span className="mono">{shortAddress}</span>
        </button>
        <button
          type="button"
          id="header-direct-disconnect-btn"
          className="close-btn"
          title="Disconnect wallet session"
          aria-label="Disconnect wallet"
          onClick={(e) => {
            e.preventDefault();
            disconnect();
          }}
        >
          <Icon name="power" size={16} />
        </button>
      </>
    );
  }
  return (
    <button type="button" className="btn btn-primary btn-sm no-arrow" onClick={openModal}>
      {isConnecting ? <span className="spinner" /> : <Icon name="wallet" size={16} />}
      <span>
        {isConnecting ? 'Connecting…' : <>Connect<span className="wallet-btn-label-long"> wallet</span></>}
      </span>
    </button>
  );
}

export function NavBar() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className="qs-nav-wrap">
      <nav className="qs-nav" aria-label="Main">
        <button type="button" className="brand" onClick={() => navigate('/')} aria-label="QuantumSafe home">
          <LogoMark />
          QuantumSafe
        </button>
        <div className="nav-links">
          {LINKS.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
              {l.label}
            </NavLink>
          ))}
        </div>
        <div className="nav-right">
          <NetworkPill />
          <WalletButton />
          <button type="button" className="menu-btn" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <Icon name={open ? 'close' : 'menu'} size={20} />
          </button>
        </div>
      </nav>
      <div className={'mobile-menu' + (open ? ' open' : '')}>
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
            {l.label}
          </NavLink>
        ))}
      </div>
    </div>
  );
}

export function Footer() {
  const navigate = useNavigate();
  return (
    <footer className="qs-footer">
      <div className="footer-inner">
        <div className="footer-col">
          <div className="brand" style={{ cursor: 'default', marginBottom: 10 }}>
            <LogoMark size={26} /> QuantumSafe
          </div>
          <p className="text-muted" style={{ margin: 0, maxWidth: 300 }}>
            A smart-account wallet with quantum-safe, hash-based signatures. Built on the QMS Testnet.
          </p>
        </div>
        <div className="footer-col">
          <h4>App</h4>
          <button type="button" onClick={() => navigate('/dashboard')}>Dashboard</button>
          <button type="button" onClick={() => navigate('/create-account')}>Create account</button>
          <button type="button" onClick={() => navigate('/send-transfer')}>Send</button>
        </div>
        <div className="footer-col">
          <h4>Security</h4>
          <button type="button" onClick={() => navigate('/validator-switch')}>Choose validator</button>
          <button type="button" onClick={() => navigate('/settings')}>Keys & settings</button>
        </div>
        <div className="footer-col">
          <h4>Network</h4>
          <a href={QMS_EXPLORER_URL} target="_blank" rel="noreferrer">QMS Explorer ↗</a>
          <span className="text-muted" style={{ display: 'block', padding: '4px 0' }}>Chain ID 19480</span>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© 2026 QuantumSafe Wallet · Testnet prototype</span>
        <span>ERC-4337 smart accounts · W-OTS+ signatures</span>
      </div>
    </footer>
  );
}

export default function Layout({ children }) {
  return (
    <div className="qs-app">
      <NavBar />
      <main className="qs-main">{children}</main>
      <Footer />
    </div>
  );
}
