import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import { usesWots, validatorLabel } from '../utils/hybridValidator';
import { mustCreateFirst } from '../utils/walletGates';
import { loadActivity } from '../utils/activityLog';
import { PremiumIcon, PremiumLogo, PremiumTheme } from './PremiumSurface';

const short = value => value ? `${value.slice(0, 6)}…${value.slice(-4)}` : '';
const navigation = [
  ['home', '/dashboard', 'Home'], ['swap', '/swap', 'Swap'], ['send', '/send-transfer', 'Send'],
  ['batch', '/send-transfer?mode=batch', 'Batch send'], ['bridge', '/bridge', 'Bridge'],
  ['activity', '/history', 'Activity'], ['security', '/validator-switch', 'Security'], ['settings', '/settings', 'Settings'],
];

const SunIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
  </svg>
);

const MoonIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z" />
  </svg>
);

export default function PrototypeWalletWorkspace({ children }) {
  const wallet = useWallet(), location = useLocation(), navigate = useNavigate();
  const [open, setOpen] = useState(false), [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('quantumsafe.app.theme') === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
  });
  const brandAnimation = useRef(null), view = useRef(null), sidebar = useRef(null);
  const current = navigation.find(([, path]) => path === location.pathname + location.search)
    || navigation.find(([, path]) => path === location.pathname);
  const title = current?.[2] || (['/app', '/welcome'].includes(location.pathname) ? 'Welcome' : location.pathname.includes('connect') ? 'Connect wallet' : 'Create account');
  const isPq = usesWots(wallet.activeValidator), mustCreate = mustCreateFirst(wallet);
  const setup = !wallet.isConnected ? '/connect-wallet' : mustCreate ? '/create-account' : '/validator-switch';
  const activityCount = useMemo(() => {
    if (!wallet.address || !wallet.smartAccountAddress) return 0;
    try {
      return loadActivity(wallet.address, wallet.smartAccountAddress, wallet.activeChainId).length;
    } catch {
      return 0;
    }
  }, [wallet.address, wallet.smartAccountAddress, wallet.activeChainId, location.pathname]);

  useEffect(() => {
    document.documentElement.dataset.walletTheme = theme;
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('quantumsafe.app.theme', theme); } catch { /* Private browsing. */ }
    return () => { delete document.documentElement.dataset.walletTheme; delete document.documentElement.dataset.theme; };
  }, [theme]);
  useEffect(() => { setOpen(false); view.current?.querySelector('main')?.scrollTo(0, 0); }, [location.pathname, location.search]);
  useEffect(() => () => brandAnimation.current?.cancel(), []);
  useEffect(() => {
    if (!open) return undefined;
    const escape = event => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', escape);
    sidebar.current?.querySelector('a.active')?.focus();
    return () => window.removeEventListener('keydown', escape);
  }, [open]);

  const spin = event => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const mark = event.currentTarget.querySelector('svg');
    if (!mark?.animate) return;
    brandAnimation.current?.cancel();
    brandAnimation.current = mark.animate(
      [
        { transform: 'perspective(240px) rotateY(0deg) rotate(0deg) scale(1)' },
        { transform: 'perspective(240px) rotateY(25deg) rotate(155deg) scale(.88)', offset: 0.42 },
        { transform: 'perspective(240px) rotateY(-12deg) rotate(330deg) scale(1.08)', offset: 0.8 },
        { transform: 'perspective(240px) rotateY(0deg) rotate(360deg) scale(1)' },
      ],
      { duration: 680, easing: 'cubic-bezier(.22,.75,.22,1)' }
    );
  };

  return (
    <PremiumTheme.Provider value={theme}>
      <div className="premium-wallet-root" data-theme={theme}>
      <div className="premium-wallet-theme" data-theme={theme}>
        <div className="paper-bg" aria-hidden="true" />
        <div className="app">
          <aside ref={sidebar} className={'side' + (open ? ' open' : '')} aria-label="Wallet sidebar">
            <Link to="/dashboard" className="brand" onClick={spin} aria-label="QuantumSafe home">
              <PremiumLogo className="mark" />
              <div className="name">Quantum<span>Safe</span></div>
            </Link>
            <button type="button" className="acct" onClick={wallet.openModal}>
              <div className="avatar" aria-hidden="true" />
              <div className="meta">
                <b>{wallet.isConnected ? 'My wallet' : 'Connect wallet'}</b>
                <small>{wallet.isConnected ? short(wallet.address) : 'Get started'}</small>
              </div>
              <span className="chev" aria-hidden="true">⌃</span>
            </button>
            <nav className="nav" aria-label="Wallet navigation">
              <div className="label">Wallet</div>
              {navigation.map(([key, path, label], index) => (
                <React.Fragment key={key}>
                  {index === 6 && <div className="label" style={{ marginTop: 8 }}>Manage</div>}
                  <Link
                    to={path}
                    className={current?.[0] === key ? 'active' : ''}
                    aria-current={current?.[0] === key ? 'page' : undefined}
                    title={label}
                  >
                    <span className="ni"><PremiumIcon name={key} /></span>
                    <span>{label}</span>
                    {key === 'activity' && activityCount > 0 && <span className="badge">{activityCount}</span>}
                  </Link>
                </React.Fragment>
              ))}
            </nav>
            <div className="side-foot">
              <div className="pq-card">
                <PremiumLogo className="ring" />
                <div className="k">Signing keys</div>
                <div className="v">
                  {wallet.isConnected && wallet.isAccountDeployed
                    ? validatorLabel(wallet.activeValidator)
                    : 'Your account, your keys'}
                </div>
                {isPq && wallet.isAccountDeployed ? (
                  <>
                    <div className="leaves">
                      {Array.from({ length: 16 }, (_, i) => (
                        <i key={i} className={i < wallet.signaturesLeft ? 'on' : ''} />
                      ))}
                    </div>
                    <small>{wallet.signaturesLeft} of 16 one-time signatures left</small>
                  </>
                ) : (
                  <small>
                    {wallet.isAccountDeployed
                      ? 'Classic signing · Manage security'
                      : 'Connect and create your smart account'}
                  </small>
                )}
                <button type="button" className="prototype-setup-link" onClick={() => navigate(setup)}>
                  {!wallet.isConnected ? 'Connect wallet' : mustCreate ? 'Create account' : 'Manage security'} →
                </button>
              </div>
              <Link className="demo-note prototype-about" to="/">About QuantumSafe ↗</Link>
            </div>
          </aside>
          <div ref={view} className="main">
            <header className="top">
              <button
                type="button"
                className="icon-btn mobile-menu"
                onClick={() => setOpen(!open)}
                aria-label={open ? 'Close navigation' : 'Open navigation'}
                aria-expanded={open}
              >
                <svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
              </button>
              <div className="crumb">Wallet / <b>{title}</b></div>
              <div className="spacer" />
              <button
                type="button"
                className="chip"
                onClick={() => wallet.isConnected && !wallet.isCorrectChain ? wallet.switchToChain(wallet.activeChainId) : navigate('/settings')}
              >
                <span className="dot" />
                {wallet.chainConfig.name}
              </button>
              <button type="button" className="chip pink" onClick={() => navigate(setup)}>
                <PremiumIcon name="shield" size={13} />
                {!wallet.isConnected
                  ? 'Connect wallet'
                  : wallet.isAccountStateLoading
                    ? 'Checking account'
                    : mustCreate
                      ? 'Create account'
                      : isPq
                        ? `${wallet.signaturesLeft}/16 keys left`
                        : 'Account live'}
              </button>
              <button
                type="button"
                className="theme-toggle"
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                aria-pressed={theme === 'dark'}
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              >
                <span className="theme-track" aria-hidden="true">
                  <span className="theme-thumb" />
                  <span className="theme-sun"><SunIcon /></span>
                  <span className="theme-moon"><MoonIcon /></span>
                </span>
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="View account activity"
                onClick={() => navigate('/history')}
              >
                <svg viewBox="0 0 24 24"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10 21a2 2 0 0 0 4 0" /></svg>
              </button>
            </header>
            {children}
          </div>
          {open && <div className="side-scrim open" onClick={() => setOpen(false)} />}
        </div>
      </div>
      </div>
    </PremiumTheme.Provider>
  );
}
