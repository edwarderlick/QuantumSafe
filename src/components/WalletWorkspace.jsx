import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import { Icon, LogoMark } from './ui';
import { usesWots, validatorLabel } from '../utils/hybridValidator';
import { mustCreateFirst } from '../utils/walletGates';

const short = (value) => value ? `${value.slice(0, 6)}…${value.slice(-4)}` : '';
const links = [
  ['/dashboard', 'Home', 'home'], ['/swap', 'Swap', 'swap'],
  ['/send-transfer', 'Send', 'send'], ['/send-transfer?mode=batch', 'Batch send', 'list'],
  ['/bridge', 'Bridge', 'chain'], ['/history', 'Activity', 'clock'],
  ['/validator-switch', 'Security', 'shield'], ['/settings', 'Settings', 'settings'],
];

export default function WalletWorkspace({ children }) {
  const wallet = useWallet(), location = useLocation(), navigate = useNavigate();
  const brandAnimation = useRef(null);
  useEffect(() => () => brandAnimation.current?.cancel(), []);
  const rotateBrand = event => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const logo = event.currentTarget.querySelector('svg');
    if (!logo?.animate) return;
    brandAnimation.current?.cancel();
    brandAnimation.current = logo.animate([
      { transform: 'perspective(240px) rotateY(0deg) rotate(0deg) scale(1)', offset: 0 },
      { transform: 'perspective(240px) rotateY(25deg) rotate(155deg) scale(.88)', offset: .42 },
      { transform: 'perspective(240px) rotateY(-12deg) rotate(330deg) scale(1.08)', offset: .8 },
      { transform: 'perspective(240px) rotateY(0deg) rotate(360deg) scale(1)', offset: 1 },
    ], { duration: 680, easing: 'cubic-bezier(.22,.75,.22,1)' });
  };
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('quantumsafe.app.theme') === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
  });
  useEffect(() => {
    document.documentElement.dataset.walletTheme = theme;
    try { localStorage.setItem('quantumsafe.app.theme', theme); } catch { /* Private browsing. */ }
    return () => { delete document.documentElement.dataset.walletTheme; };
  }, [theme]);
  const needsAccount = mustCreateFirst(wallet);
  const ots = usesWots(wallet.activeValidator);
  const current = links.find(([path]) => path === location.pathname + location.search)
    || links.find(([path]) => path === location.pathname);
  const title = current?.[1] || (['/app', '/welcome'].includes(location.pathname) ? 'Welcome' : location.pathname.includes('connect') ? 'Connect wallet' : 'Create account');
  return <div className="wallet-shell">
    <aside className="workspace-sidebar" aria-label="Wallet sidebar">
      <NavLink to="/dashboard" className="workspace-brand" onClick={rotateBrand} aria-label="QuantumSafe home"><LogoMark size={32} /><span>Quantum<b>Safe</b></span></NavLink>
      <button className="workspace-account" onClick={wallet.openModal}>
        <span className="workspace-avatar"><LogoMark size={23} /></span>
        <span><strong>{wallet.isConnected ? 'My wallet' : 'Connect your wallet'}</strong><small>{wallet.isConnected ? short(wallet.address) : 'MetaMask, Rabby and more'}</small></span>
        <Icon name="chevron" size={14} />
      </button>
      <nav className="workspace-links" aria-label="Wallet navigation">
        <span className="workspace-nav-label">Wallet</span>
        {links.map(([path, label, icon], index) => <React.Fragment key={path}>
          {index === 6 && <span className="workspace-nav-label">Manage</span>}
          <NavLink to={path} className={({ isActive }) => 'workspace-link' + (isActive && (path.includes('?') ? location.search === '?mode=batch' : !(path === '/send-transfer' && location.search.includes('mode=batch'))) ? ' active' : '')}>
            <Icon name={icon} size={18} /><span>{label}</span>
          </NavLink>
        </React.Fragment>)}
      </nav>
      <div className="workspace-key-card"><span>Account protection</span><strong>{wallet.isConnected && wallet.isAccountDeployed ? validatorLabel(wallet.activeValidator) : 'Your account, your keys'}</strong>
        {wallet.isConnected && wallet.isAccountDeployed && ots ? <><div className="workspace-leaves" aria-hidden="true">{Array.from({ length: 16 }, (_, i) => <i key={i} className={i < wallet.signaturesLeft ? 'available' : ''} />)}</div><small>{wallet.signaturesLeft} of 16 one-time signatures left</small></> : <small>{wallet.isConnected ? wallet.isAccountDeployed ? 'Classic signing is active. Explore your security options.' : 'Create an account to get started.' : 'Connect an existing wallet to begin.'}</small>}
        <button onClick={() => navigate(!wallet.isConnected ? '/connect-wallet' : needsAccount ? '/create-account' : '/validator-switch')}>{!wallet.isConnected ? 'Connect wallet' : needsAccount ? 'Create smart account' : 'Manage security'}<Icon name="arrow" size={14} /></button>
      </div>
      <a className="workspace-site-link" href="/">About QuantumSafe <Icon name="external" size={12} /></a>
    </aside>
    <div className="workspace-body">
      <header className="workspace-header"><span>Wallet / <b>{title}</b></span><div>
        <span className="workspace-network"><i />{wallet.chainConfig.name}</span>
        <button className="workspace-status" onClick={() => navigate(!wallet.isConnected ? '/connect-wallet' : needsAccount ? '/create-account' : '/validator-switch')}><Icon name="shield" size={14} />{!wallet.isConnected ? 'Connect to start' : wallet.isAccountStateLoading ? 'Checking account' : needsAccount ? 'Set up account' : ots ? `${wallet.signaturesLeft}/16 keys left` : 'Account live'}</button>
        <button className="workspace-theme" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} aria-pressed={theme === 'dark'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><span className="theme-switch-track"><span className="theme-switch-thumb">{theme === 'dark' ? '☾' : '☀'}</span></span></button>
      </div></header>
      {children}
    </div>
  </div>;
}
