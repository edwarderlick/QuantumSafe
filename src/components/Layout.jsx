import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { SPRING, EASE } from '../motion';
import { useLocation, useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import { Icon, LogoMark, BrandLockup, WalletLogo, WalletLogoRow, ChainLogo, detectInjectedWallet, BRAND_NAME } from './ui';
import { CHAINS_CONFIG, SUPPORTED_CHAIN_IDS, getExplorerAddressUrl, isChainEnabled } from '../contracts/addresses';
import { guardAppPath } from '../utils/walletGates';
import { goToWalletApp, walletAppUrl } from '../utils/navigation';

export const GITHUB_URL = 'https://github.com/edwarderlick/QuantumSafe';
export const X_URL = 'https://x.com/QMSNetwork';

function SocialLinks({ className = '' }) {
  return (
    <div className={'social-links' + (className ? ' ' + className : '')}>
      <a href={X_URL} target="_blank" rel="noreferrer" aria-label="Quantum Safe on X" title="@QMSNetwork">
        <Icon name="x" size={15} />
      </a>
      <a href={GITHUB_URL} target="_blank" rel="noreferrer" aria-label="Quantum Safe on GitHub" title="GitHub">
        <Icon name="github" size={17} />
      </a>
    </div>
  );
}

function getMenus(cfg) {
  const addrs = cfg.contracts;
  return [
    {
      id: 'about',
      label: 'About',
      featured: {
        visual: 'brand',
        k: BRAND_NAME,
        t: BRAND_NAME,
        d: 'Hash-chain signatures on the wallet you already use.',
        to: '/#quantum',
        tone: 'mist',
      },
      items: [
        { t: 'How you actually use it', d: 'Connect, choose protection, fund, send.', to: '/#how', mark: 'use' },
        { t: 'Winternitz OTS hash chains', d: 'keccak256 forward. Nobody goes back.', to: '/#wots', mark: 'spark' },
        { t: 'ECDSA vs Winternitz OTS', d: 'Gas, key reuse, and what breaks.', to: '/#compare', mark: 'layers' },
        { t: 'Questions', d: 'Testnet, encrypted backups, and key batches.', to: '/#faq', mark: 'rings' },
      ],
    },
    {
      id: 'wallet',
      label: 'Wallet',
      featured: {
        visual: 'wallets',
        k: 'Open the app',
        t: 'Dashboard',
        d: 'Keep the wallet. Change the math.',
        to: '/dashboard',
        tone: 'mist',
      },
      items: [
        { t: 'Connect wallet', d: 'MetaMask, Rabby, WalletConnect, Coinbase.', to: '/connect-wallet', mark: 'wallet' },
        { t: 'Create account', d: `Deploy an ERC-4337 smart account on ${cfg.shortName}.`, to: '/create-account', mark: 'plus' },
        { t: 'Send', d: 'One Winternitz OTS key, one transfer.', to: '/send-transfer', mark: 'send' },
        { t: 'Swap', d: 'Trade tokens or wrap QMS with QWAP.', to: '/swap', mark: 'layers' },
        { t: 'Activity', d: 'Sends, deposits, and UserOps from this smart account.', to: '/history', mark: 'clock' },
        { t: 'Signing protection', d: 'ECDSA, W-OTS+, or Hybrid. Review your account protection.', to: '/security', mark: 'shield' },
        { t: 'Keys & backups', d: 'Signing-key batches and encrypted backups.', to: '/security', mark: 'gear' },
      ],
    },
    {
      id: 'network',
      label: 'Network',
      featured: {
        visual: 'network',
        k: cfg.name,
        t: 'Explorer',
        d: `Chain ${cfg.chainId} · live`,
        href: cfg.explorerUrl,
        tone: 'mist',
        ext: true,
        chainName: cfg.name,
        chainId: cfg.chainId,
      },
      items: [
        { t: 'Testnet faucet', d: `Get ${cfg.symbol} for outer handleOps gas.`, href: cfg.faucetUrl, mark: 'plus', ext: true },
        { t: 'GitHub', d: 'Source, issues, and the contracts.', href: GITHUB_URL, mark: 'github', ext: true },
        { t: 'X · @QMSNetwork', d: 'Announcements and updates.', href: X_URL, mark: 'x', ext: true },
        { t: 'HashBasedValidator', d: '67 keccak256 chains per signature.', href: getExplorerAddressUrl(addrs.hashBasedValidator, cfg.chainId), mark: 'lock', ext: true },
        { t: 'EntryPoint', d: `ERC-4337 on ${cfg.name}.`, href: getExplorerAddressUrl(addrs.entryPoint, cfg.chainId), mark: 'bolt', ext: true },
      ],
    },
  ];
}

function MegaMark({ kind }) {
  const common = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true };
  const stroke = { stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' };
  let inner = null;
  if (kind === 'use') {
    inner = <path d="M13 2L4 14h7l-1 8 10-12h-7l1-8z" fill="currentColor" />;
  } else if (kind === 'spark') {
    inner = <path d="M12 2.5l1.4 6.2L19.8 10 13.4 13.2 12 21.5l-1.4-8.3L4.2 10l6.2-1.3L12 2.5z" fill="currentColor" />;
  } else if (kind === 'layers') {
    inner = (
      <>
        <path d="M12 4l8 4-8 4-8-4 8-4z" fill="currentColor" opacity="0.95" />
        <path d="M4 12l8 4 8-4" {...stroke} />
        <path d="M4 16l8 4 8-4" {...stroke} />
      </>
    );
  } else if (kind === 'rings') {
    inner = (
      <>
        <circle cx="12" cy="12" r="8" {...stroke} />
        <circle cx="12" cy="12" r="3.2" fill="currentColor" />
      </>
    );
  } else if (kind === 'wallet') {
    inner = (
      <>
        <path d="M4 7h15a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7z" {...stroke} />
        <path d="M4 7l2-3h11v3" {...stroke} />
        <circle cx="16.5" cy="13.5" r="1.1" fill="currentColor" />
      </>
    );
  } else if (kind === 'plus') {
    inner = <path d="M12 5v14M5 12h14" {...stroke} />;
  } else if (kind === 'send') {
    inner = <path d="M4 12l16-8-6 16-2.5-6.5L4 12z" fill="currentColor" />;
  } else if (kind === 'shield') {
    inner = <path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z" fill="currentColor" />;
  } else if (kind === 'gear') {
    inner = (
      <>
        <circle cx="12" cy="12" r="3.2" fill="currentColor" />
        <path d="M12 3.2v2.2M12 18.6v2.2M3.2 12h2.2M18.6 12h2.2M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6" {...stroke} />
      </>
    );
  } else if (kind === 'github') {
    inner = <path d="M12 2C6.48 2 2 6.48 2 12c0 4.42 2.87 8.17 6.84 9.5.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.9-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.56-1.11-4.56-4.95 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02A9.56 9.56 0 0 1 12 6.8c.85.004 1.71.115 2.5.337 1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.85-2.34 4.7-4.57 4.94.36.31.68.92.68 1.85v2.74c0 .27.18.58.69.48A10.01 10.01 0 0 0 22 12c0-5.52-4.48-10-10-10z" fill="currentColor" />;
  } else if (kind === 'x') {
    inner = <path d="M4 4l7.2 8.7L4.4 20h2.6l5.2-6.2L16.8 20H20l-7.4-9L19.4 4h-2.6l-4.8 5.8L7.2 4H4z" fill="currentColor" />;
  } else if (kind === 'lock') {
    inner = (
      <>
        <rect x="6" y="11" width="12" height="9" rx="2" fill="currentColor" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" {...stroke} />
      </>
    );
  } else if (kind === 'bolt') {
    inner = <path d="M13 2L4 14h7l-1 8 10-12h-7l1-8z" fill="currentColor" />;
  } else if (kind === 'clock') {
    inner = (
      <>
        <circle cx="12" cy="12" r="8" {...stroke} />
        <path d="M12 8v4l3 2" {...stroke} />
      </>
    );
  } else {
    inner = <circle cx="12" cy="12" r="4" fill="currentColor" />;
  }
  return (
    <span className={'mega-mark mark-' + kind} aria-hidden="true">
      <svg {...common}>{inner}</svg>
    </span>
  );
}

function MegaFeatured({ feat }) {
  if (feat.visual === 'wallets') {
    return (
      <span className="mega-feat-art">
        <span className="mega-orbit">
          {['metamask', 'rabby', 'walletconnect', 'coinbase', 'brave', 'trust'].map((id) => (
            <WalletLogo key={id} id={id} size={44} />
          ))}
        </span>
        <span className="mega-brand-name">{feat.t}</span>
      </span>
    );
  }
  if (feat.visual === 'network') {
    return (
      <span className="mega-feat-art">
        <span className="mega-net-ring">
          <span className="live-dot" />
          <ChainLogo chainId={feat.chainId} size={64} />
        </span>
        <span className="mega-brand-name">{feat.chainName || feat.k || 'QMS Testnet'}</span>
      </span>
    );
  }
  return (
    <span className="mega-feat-art">
      <BrandLockup size={78} />
    </span>
  );
}

function goTo(target, navigate, pathname) {
  if (!target) return;
  if (target.startsWith('http')) {
    window.open(target, '_blank', 'noopener,noreferrer');
    return;
  }
  const walletHref = walletAppUrl(target);
  if (walletHref) {
    window.location.assign(walletHref);
    return;
  }
  if (target.startsWith('/#')) {
    const hash = target.slice(2);
    const onHome = pathname === '/' || pathname === '/landing';
    if (onHome) {
      const el = document.getElementById(hash);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (window.location.hash !== '#' + hash) {
          window.history.replaceState(null, '', '/#' + hash);
        }
        return;
      }
    }
    navigate({ pathname: '/', hash });
    return;
  }
  navigate(target);
}

function NetworkPill({ className = '' }) {
  const { isConnected, isCorrectChain, switchToChain, chainConfig, chainId } = useWallet();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('net');
    if (q === 'open' || q === '1') setOpen(true);
  }, []);

  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, []);

  const pick = async (id) => {
    if (!isChainEnabled(id)) return;
    setOpen(false);
    if (Number(id) === Number(chainId)) return;
    try {
      await switchToChain(id);
    } catch (err) {
      console.warn('Network switch failed:', err);
    }
  };

  const menu = (
    <div className="net-menu" role="menu">
      {SUPPORTED_CHAIN_IDS.map((id) => {
        const c = CHAINS_CONFIG[id];
        const active = Number(chainId) === Number(id);
        const disabled = !c.enabled || !!c.comingSoon;
        return (
          <button
            key={id}
            type="button"
            role="menuitem"
            disabled={disabled}
            aria-disabled={disabled ? 'true' : undefined}
            className={'net-menu-item' + (active ? ' active' : '') + (disabled ? ' is-disabled' : '')}
            onClick={() => {
              if (disabled) return;
              pick(id);
            }}
            title={disabled ? `${c.name} is coming soon` : `Switch to ${c.name}`}
          >
            <ChainLogo chainId={id} size={32} />
            <span className="net-menu-copy">
              <span className="net-menu-name">
                {c.name}
                {c.isPrimary ? (
                  <span className="net-menu-tag">Primary</span>
                ) : (
                  <span className="net-menu-tag coming-soon">Coming soon</span>
                )}
              </span>
              <span className="net-menu-meta">{disabled ? `${id} · Coming soon` : `${id} · ${c.symbol}`}</span>
            </span>
          </button>
        );
      })}
    </div>
  );

  if (isConnected && !isCorrectChain) {
    return (
      <div className={'net-switcher' + (className ? ' ' + className : '')} ref={ref}>
        <button
          type="button"
          className="net-pill warn"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          title="Your wallet is on another network. Switch to QMS Testnet (19480). Base Sepolia and Arbitrum Sepolia are coming soon."
        >
          <span className="dot red" /> Wrong network · Switch
        </button>
        {open ? menu : null}
      </div>
    );
  }

  return (
    <div className={'net-switcher' + (className ? ' ' + className : '')} ref={ref}>
      <button
        type="button"
        className="net-pill live"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={`${chainConfig.name} is live · chain ID ${chainConfig.chainId}`}
      >
        <ChainLogo chainId={chainConfig.chainId} size={18} />
        <span className="live-dot" /> {chainConfig.name} <span className="live-tag">Live</span>
      </button>
      {open ? menu : null}
    </div>
  );
}

function WalletButton() {
  const { isConnected, isConnecting, shortAddress, address, openModal, disconnect } = useWallet();
  const injected = detectInjectedWallet();
  if (isConnected && shortAddress) {
    return (
      <>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => goToWalletApp('/connect-wallet')} title={'Connected: ' + address + '\nClick to view details or disconnect'}>
          <WalletLogo id={injected.id} size={18} />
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
    <button type="button" className="btn btn-primary btn-sm no-arrow" onClick={() => goToWalletApp('/connect-wallet')}>
      {isConnecting ? <span className="spinner" /> : <Icon name="wallet" size={16} />}
      <span>
        {isConnecting ? 'Connecting…' : <>Connect<span className="wallet-btn-label-long"> wallet</span></>}
      </span>
    </button>
  );
}

function menuIsHot(menu, pathname) {
  if (menu.featured.to && pathname === menu.featured.to) return true;
  return menu.items.some((it) => it.to && pathname === it.to);
}

function MegaPanel({ menu, onPick }) {
  const feat = menu.featured;
  return (
    <div className="mega-grid">
      <div className="mega-list">
        {menu.items.map((it, i) => (
          <motion.button
            type="button"
            className="mega-link"
            key={it.t}
            onClick={() => onPick(it.to || it.href)}
            initial={{ x: -8 }}
            animate={{ x: 0 }}
            transition={{ duration: 0.42, ease: EASE, delay: 0.04 * i }}
            whileHover={{ x: 4 }}
          >
            <MegaMark kind={it.mark} />
            <span className="mega-link-copy">
              <strong>
                {it.t}
                {it.ext ? <Icon name="external" size={13} className="mega-ext" /> : null}
              </strong>
              <span>{it.d}</span>
            </span>
          </motion.button>
        ))}
      </div>
      <motion.button
        type="button"
        className={'mega-feat visual tone-' + (feat.tone || 'mist')}
        onClick={() => onPick(feat.to || feat.href)}
        initial={{ scale: 0.98, y: 6 }}
        animate={{ scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 28, delay: 0.08 }}
        whileHover={{ scale: 1.015 }}
      >
        <MegaFeatured feat={feat} />
        {feat.ext ? <span className="mega-go">Open explorer →</span> : null}
      </motion.button>
    </div>
  );
}

function WotsLeafPill({ className = '' }) {
  const navigate = useNavigate();
  const { isConnected, isAccountDeployed, activeValidator, signaturesLeft } = useWallet();
  if (!isConnected || !isAccountDeployed || !['pq', 'hybrid'].includes(activeValidator)) return null;
  const remaining = Number(signaturesLeft);
  const low = Number.isFinite(remaining) && remaining <= 4;
  return (
    <button
      type="button"
      className={'net-pill wots-leaf-pill' + (low ? ' warn-leaf' : '') + (className ? ' ' + className : '')}
      title={
        low
          ? `${remaining} of 16 Winternitz OTS leaves left. Reseed soon in Settings.`
          : `${remaining} of 16 Winternitz OTS leaves left`
      }
      onClick={() => navigate('/settings')}
    >
      {activeValidator === 'hybrid' ? 'Hybrid (ECDSA + WOTS) ? ' : ''}{remaining} / 16 PQ leaves
    </button>
  );
}

export function LandingWalletActions() {
  return <div className="landing-wallet-actions">
    <span className="landing-live-badge"><ChainLogo chainId={19480} size={18} className="landing-network-logo" /><span>QMS Testnet <small>LIVE</small></span></span>
    <a className="btn btn-primary btn-sm no-arrow landing-open-wallet" href="/dashboard">Open wallet</a>
  </div>;
}

export function NavBar() {
  const [open, setOpen] = useState(false);
  const [mega, setMega] = useState(null);
  const [mobileSection, setMobileSection] = useState(null);
  const location = useLocation();
  const navigate = useNavigate();
  const { chainConfig, isConnected, isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed } = useWallet();
  const isLanding = location.pathname === '/' || location.pathname === '/landing';
  const MENUS = getMenus(chainConfig);
  const gate = (target) => guardAppPath(target, {
    isConnected,
    isAccountDeployed,
    isV2Account,
    needsMigration,
    isFactoryAccountDeployed,
  });
  const closeTimer = useRef(0);
  const wrapRef = useRef(null);

  useEffect(() => {
    setOpen(false);
    setMobileSection(null);
    const q = new URLSearchParams(location.search).get('menu');
    if (q && MENUS.some((m) => m.id === q)) setMega(q);
    else setMega(null);
  }, [location.pathname, location.hash, location.search]);

  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const y = window.scrollY;
        setHidden(y > 140 && y > lastY.current + 4 && !mega);
        if (y < lastY.current - 4 || y <= 140) setHidden(false);
        lastY.current = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, [mega]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setMega(null);
        setOpen(false);
      }
    };
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setMega(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, []);

  const showMega = (id) => {
    window.clearTimeout(closeTimer.current);
    setMega(id);
    setHidden(false);
  };
  const hideMega = () => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setMega(null), 160);
  };

  const pick = (target) => {
    setMega(null);
    setOpen(false);
    goTo(gate(target), navigate, location.pathname);
  };

  const activeMenu = MENUS.find((m) => m.id === mega);

  return (
    <div
      ref={wrapRef}
      className={'qs-nav-wrap' + (hidden && !open && !mega ? ' nav-hidden' : '')}
      onMouseLeave={hideMega}
    >
      <nav className={'qs-nav' + (isConnected ? ' is-connected' : '')} aria-label="Main">
        <button type="button" className="brand" onClick={() => navigate('/')} aria-label="Quantum Safe home">
          <LogoMark size={36} />
          {BRAND_NAME}
        </button>
        <div className="nav-links">
          {MENUS.map((m) => {
            const hot = mega === m.id || (!mega && menuIsHot(m, location.pathname));
            return (
              <div key={m.id} className={'nav-item' + (mega === m.id ? ' open' : '')} onMouseEnter={() => showMega(m.id)}>
                <button
                  type="button"
                  className={'nav-link' + (hot ? ' active' : '')}
                  aria-expanded={mega === m.id}
                  aria-haspopup="true"
                  onClick={() => (mega === m.id ? setMega(null) : showMega(m.id))}
                >
                  {hot && <motion.span layoutId="nav-pill" className="nav-pill" transition={SPRING} />}
                  <span className="nav-label">{m.label}</span>
                  <Icon name="chevron" size={14} className="nav-caret" />
                </button>
              </div>
            );
          })}
        </div>
        <div className="nav-right">
          {isLanding ? <LandingWalletActions /> : <>
          {!isConnected ? <SocialLinks className="nav-social hide-sm" /> : null}
          <NetworkPill className="hide-sm" />
          <WotsLeafPill className="hide-sm" />
          <div className="nav-wallet">
            <WalletButton />
          </div>
          </>}
          <button type="button" className="menu-btn" aria-label="Open menu" aria-expanded={open} onClick={() => { setOpen((o) => !o); setMega(null); }}>
            <Icon name={open ? 'close' : 'menu'} size={20} />
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {activeMenu && (
          <motion.div
            key={activeMenu.id}
            className="mega"
            initial={{ y: -8 }}
            animate={{ y: 0 }}
            exit={{ y: -6 }}
            transition={{ duration: 0.2, ease: EASE }}
            style={{ transformOrigin: 'top center' }}
            onMouseEnter={() => showMega(activeMenu.id)}
          >
            <MegaPanel menu={activeMenu} onPick={pick} />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {open && (
          <motion.div
            className="mobile-menu open"
            initial={{ y: -8, scale: 0.99 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: -6, scale: 0.99 }}
            transition={{ duration: 0.35, ease: EASE }}
            style={{ transformOrigin: 'top center' }}
          >
            {MENUS.map((m, i) => (
              <motion.div key={m.id} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4, ease: EASE, delay: 0.03 * i }}>
                <button
                  type="button"
                  className={'nav-link' + (mobileSection === m.id ? ' active-m' : '')}
                  onClick={() => setMobileSection((s) => (s === m.id ? null : m.id))}
                >
                  {m.label}
                  <Icon name="chevron" size={16} className={'nav-caret' + (mobileSection === m.id ? ' up' : '')} />
                </button>
                <AnimatePresence>
                  {mobileSection === m.id && (
                    <motion.div
                      className="mobile-mega"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.28, ease: EASE }}
                    >
                      <button type="button" className="mega-link" onClick={() => pick(m.featured.to || m.featured.href)}>
                        <span className="mega-mark mark-brand"><LogoMark size={18} /></span>
                        <span>
                          <strong>{m.featured.t}</strong>
                          <span>{m.featured.d}</span>
                        </span>
                      </button>
                      {m.items.map((it) => (
                        <button type="button" className="mega-link" key={it.t} onClick={() => pick(it.to || it.href)}>
                          <MegaMark kind={it.mark} />
                          <span>
                            <strong>
                              {it.t}
                              {it.ext ? <Icon name="external" size={13} className="mega-ext" /> : null}
                            </strong>
                            <span>{it.d}</span>
                          </span>
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            ))}
            <NetworkPill className="mobile-net" />
            <WotsLeafPill className="mobile-net" />
            <SocialLinks className="mobile-social" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Footer() {
  const navigate = useNavigate();
  const location = useLocation();
  const { chainConfig, isConnected, isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed } = useWallet();
  const gate = (target) => guardAppPath(target, {
    isConnected,
    isAccountDeployed,
    isV2Account,
    needsMigration,
    isFactoryAccountDeployed,
  });
  return (
    <footer className="qs-footer">
      <div className="footer-inner">
        <div className="footer-col">
          <button type="button" className="brand" style={{ marginBottom: 10 }} onClick={() => navigate('/')} aria-label="Quantum Safe home">
            <LogoMark size={26} /> {BRAND_NAME}
          </button>
          <p className="text-muted" style={{ margin: 0, maxWidth: 420 }}>
            ERC-4337 smart accounts. Winternitz OTS signatures. Live on QMS Testnet (19480); Base Sepolia and Arbitrum Sepolia coming soon.
          </p>
          <div className="mt-8"><WalletLogoRow size={22} /></div>
          <SocialLinks className="footer-social" />
        </div>
        <div className="footer-col">
          <h4>Wallet</h4>
          <button type="button" onClick={() => goToWalletApp('/connect-wallet')}>Connect wallet</button>
          <button type="button" onClick={() => goToWalletApp('/dashboard')}>Dashboard</button>
          <button type="button" onClick={() => goToWalletApp('/create-account')}>Create account</button>
          <button type="button" onClick={() => goToWalletApp(gate('/send-transfer'))}>Send</button>
          <button type="button" onClick={() => goToWalletApp(gate('/swap'))}>Swap</button>
          <button type="button" onClick={() => goToWalletApp('/history')}>Activity</button>
          <button type="button" onClick={() => goToWalletApp('/settings')}>Settings</button>
        </div>
        <div className="footer-col">
          <h4>About</h4>
          <button type="button" onClick={() => goTo('/#how', navigate, location.pathname)}>How it works</button>
          <button type="button" onClick={() => goTo('/#quantum', navigate, location.pathname)}>The quantum problem</button>
          <button type="button" onClick={() => goTo('/#wots', navigate, location.pathname)}>Winternitz OTS hash chains</button>
          <button type="button" onClick={() => goToWalletApp('/security')}>Signing protection &amp; backups</button>
        </div>
        <div className="footer-col">
          <h4>Network</h4>
          <a href={chainConfig.faucetUrl} target="_blank" rel="noreferrer">Testnet faucet ↗</a>
          <a href={chainConfig.explorerUrl} target="_blank" rel="noreferrer">{chainConfig.explorerName} ↗</a>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer">GitHub ↗</a>
          <a href={X_URL} target="_blank" rel="noreferrer">X · @QMSNetwork ↗</a>
          <span className="text-muted" style={{ display: 'block', padding: '4px 0' }}>{chainConfig.name} · {chainConfig.chainId}</span>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© 2026 Quantum Safe Wallet · Testnet prototype</span>
        <span className="footer-bottom-links">
          <a href={GITHUB_URL} target="_blank" rel="noreferrer">GitHub</a>
          <span aria-hidden="true">·</span>
          <a href={X_URL} target="_blank" rel="noreferrer">@QMSNetwork</a>
        </span>
      </div>
    </footer>
  );
}

// Pages keep wrapping themselves in <Layout>; the nav and footer now live once in App so route transitions only animate the page body.
export default function Layout({ children }) {
  return <>{children}</>;
}
