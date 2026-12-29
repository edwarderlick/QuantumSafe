import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatUnits } from 'viem';
import { QWAP_TOKENS } from '../utils/qwapConfig';
import tradeCss from '../styles/prototype-trade.css?raw';
import { PREMIUM_GLYPHS } from './premiumGlyphs';
import { PREMIUM_ICONS, PREMIUM_NAV_ICONS } from './premiumIcons';

export const PremiumTheme = createContext('light');

export function PremiumLogo({ className = 'qm', size, ...props }) {
  return <svg className={className} width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" {...props}><path d="M22 7h20l15 15v20L42 57H22L7 42V22Z" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" /><path d="m32 22 10 10-10 10-10-10Z" fill="currentColor" /><path d="m41 41 14 14" stroke="currentColor" strokeWidth="6" strokeLinecap="round" /></svg>;
}

export function PremiumIcon({ name, className = '', size = 18 }) {
  return <span className={'premium-icon ' + className} style={{ width: size, height: size }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: PREMIUM_ICONS[name] || PREMIUM_NAV_ICONS[name] || PREMIUM_ICONS.clock }} />;
}

export function PremiumTokenMark({ token, className = '' }) {
  const address = token?.address?.toLowerCase();
  const symbol = address === 'native' ? 'QMS' : QWAP_TOKENS.find(item => item.address.toLowerCase() === address)?.symbol;
  const css = { QMS: 'qms', WQMS: 'wqms', USDC: 'usdc', USDT: 'usdt', WETH: 'weth', WBTC: 'wbtc' }[symbol] || 'custom';
  return <span className={`tlogo ${css} ${className}`} aria-hidden="true">{symbol ? <span className="premium-token-art" dangerouslySetInnerHTML={{ __html: PREMIUM_GLYPHS[symbol] }} /> : <span>{token?.symbol?.slice(0, 2) || '?'}</span>}</span>;
}

export function PremiumSurface({ children, className = '' }) {
  const theme = useContext(PremiumTheme), ref = useRef(null), [root, setRoot] = useState(null);
  useLayoutEffect(() => {
    const shadow = ref.current.shadowRoot || ref.current.attachShadow({ mode: 'open' });
    setRoot(shadow);
  }, []);
  return <div ref={ref} className={'prototype-trade-host ' + className} data-theme={theme}>{root && createPortal(<><style>{tradeCss}</style>{children}</>, root)}</div>;
}

export function PremiumPicker({ token, assets, onChange, disabled, label, exclude }) {
  const [open, setOpen] = useState(false), [search, setSearch] = useState('');
  const searchRef = useRef(null), trigger = useRef(null), panel = useRef(null);
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  const rows = assets.filter(asset => asset.address?.toLowerCase() !== exclude?.toLowerCase() && `${asset.name || ''} ${asset.symbol} ${asset.address}`.toLowerCase().includes(search.toLowerCase()));
  return <><button ref={trigger} type="button" className="tok-btn" disabled={disabled} aria-label={`${label}: ${token?.symbol || 'Choose token'}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => { setSearch(''); setOpen(true); }}><PremiumTokenMark token={token} /><b>{token?.symbol || 'Token'}</b><span aria-hidden="true">▾</span></button>
    {open && <div className="picker show" role="dialog" aria-modal="true" aria-label="Select a token" onClick={event => event.target === event.currentTarget && close()} onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); close(); }
      if (event.key === 'Tab') {
        const controls = [...panel.current.querySelectorAll('input,button')];
        if (event.shiftKey && event.target === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
        else if (!event.shiftKey && event.target === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
      }
    }}><div className="sheet" ref={panel}><div className="premium-picker-heading"><div className="ph">Select a token</div><button aria-label="Close token picker" onClick={close}>×</button></div><input ref={searchRef} type="search" placeholder="Search name or symbol" aria-label="Search tokens" value={search} onChange={event => setSearch(event.target.value)} />{rows.map(asset => <button key={asset.address} onClick={() => { onChange(asset.address); close(); }}><PremiumTokenMark token={asset} /><div><b>{asset.name || asset.symbol}</b><small style={{ color: 'var(--muted)', display: 'block' }}>{asset.symbol}</small></div><div className="b" title={formatUnits(asset.balance ?? 0n, asset.decimals)}>{Number(formatUnits(asset.balance ?? 0n, asset.decimals)).toLocaleString('en-US', { maximumFractionDigits: 6 })}</div></button>)}{!rows.length && <div className="empty-state">No tokens match.</div>}</div></div>}
  </>;
}

export function PremiumBalanceRow({ token, before, after, label }) {
  return <div className="live-row"><PremiumTokenMark token={token} /><span>{token.symbol}</span><span title={`${formatUnits(before, token.decimals)} → ${formatUnits(after, token.decimals)}`}>{Number(formatUnits(before, token.decimals)).toLocaleString('en-US', { maximumFractionDigits: 6 })} → <b>{Number(formatUnits(after, token.decimals)).toLocaleString('en-US', { maximumFractionDigits: 6 })}</b></span>{label && <small>{label}</small>}</div>;
}
