import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatUnits } from 'viem';
import { QWAP_TOKENS } from '../utils/qwapConfig';
import { Icon } from './ui';

// Local artwork only. Imported tokens never inherit a verified token's logo by symbol.
export function SwapTokenLogo({ token }) {
  const address = token?.address?.toLowerCase();
  const known = QWAP_TOKENS.find((item) => item.address.toLowerCase() === address);
  const symbol = address === 'native' ? 'QMS' : known?.symbol;
  return <span className={'swap-token-logo swap-token-logo--' + (symbol || 'custom').toLowerCase()} aria-hidden="true">
    {symbol === 'QMS' || symbol === 'WQMS' ? <><img src="/chains/qms.png" alt="" />{symbol === 'WQMS' && <small>W</small>}</> :
      symbol === 'WETH' ? <svg viewBox="0 0 32 32"><path fill="#fff" d="m16 3-8 13 8 5 8-5z"/><path fill="#bfc4ff" d="m16 3 8 13-8 5z"/><path fill="#fff" d="m8 18 8 11 8-11-8 5z"/></svg> :
      symbol === 'WBTC' ? <span className="swap-bitcoin-mark">₿</span> :
      symbol === 'USDT' ? <svg viewBox="0 0 32 32"><path fill="#fff" d="M7 7h18v4h-7v5h-4v-5H7z"/><ellipse cx="16" cy="16" rx="10" ry="2.5" fill="none" stroke="#fff" strokeWidth="1.5"/><path stroke="#fff" strokeWidth="4" d="M16 16v10"/></svg> :
      symbol === 'USDC' ? <svg viewBox="0 0 32 32"><path d="M10 7a11 11 0 0 0 0 18M22 7a11 11 0 0 1 0 18M19.5 11.5c-1-2-7-2-7 1s7 2 7 5-6 3-7 1M16 7.5v17" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round"/></svg> :
      <span>{token?.symbol?.slice(0, 2) || '?'}</span>}
  </span>;
}

const shortBalance = (token) => {
  const value = formatUnits(token.balance ?? 0n, token.decimals);
  const [whole, fraction] = value.split('.');
  return fraction?.length > 6 ? `${whole}.${fraction.slice(0, 6)}…` : value;
};

export default function SwapTokenPicker({ id, label, token, assets, disabled, onChange }) {
  const [open, setOpen] = useState(false), [search, setSearch] = useState('');
  const dialogRef = useRef(null), searchRef = useRef(null), triggerRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const dialog = dialogRef.current;
    dialog.showModal();
    searchRef.current?.focus();
    return () => { dialog.close(); triggerRef.current?.focus(); };
  }, [open]);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  const query = search.trim().toLowerCase();
  const filtered = assets.filter((asset) => [asset.symbol, asset.name, asset.address].some((value) => String(value || '').toLowerCase().includes(query)));
  const close = () => setOpen(false);
  return <>
    <button id={id} ref={triggerRef} type="button" className="swap-token-trigger" aria-label={`${label}: ${token?.symbol || 'Choose token'}`} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={() => { setSearch(''); setOpen(true); }}>
      <SwapTokenLogo token={token} /><span>{token?.symbol || 'Choose token'}</span><Icon name="chevron" size={16} />
    </button>
    {open && createPortal(<dialog ref={dialogRef} className="swap-token-dialog" aria-labelledby={`${id}-title`} onCancel={(event) => { event.preventDefault(); close(); }} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="swap-token-dialog-body">
        <div className="swap-picker-head"><div><span className="eyebrow">{label}</span><h2 id={`${id}-title`}>Choose a token</h2></div><button type="button" className="close-btn" aria-label="Close token picker" onClick={close}><Icon name="close" /></button></div>
        <label className="swap-token-search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg><input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search tokens" placeholder="Search name or paste address" /></label>
        <div className="swap-picker-columns"><span>Token</span><span>Your balance</span></div>
        <div className="swap-token-options">
          {filtered.map((asset) => {
            const selected = token?.address.toLowerCase() === asset.address.toLowerCase();
            const builtIn = asset.address === 'native' || QWAP_TOKENS.some((item) => item.address.toLowerCase() === asset.address.toLowerCase());
            return <button type="button" key={asset.address} className={'swap-token-option' + (selected ? ' is-selected' : '')} aria-pressed={selected} onClick={() => { onChange(asset.address); close(); }}>
              <SwapTokenLogo token={asset} /><span className="swap-token-option-copy"><strong>{asset.symbol}{selected && <Icon name="check" size={14} />}</strong><small>{asset.name || (asset.address === 'native' ? 'QMS · Native token' : 'Imported token')}{builtIn && asset.address !== 'native' ? ' · QWAP' : ''}</small>{!builtIn && <small className="mono">{asset.address.slice(0, 8)}…{asset.address.slice(-6)}</small>}</span><span className="swap-picker-balance" title={formatUnits(asset.balance ?? 0n, asset.decimals)}>{shortBalance(asset)}</span>
            </button>;
          })}
          {!filtered.length && <p className="swap-picker-empty">No matching tokens. Import custom tokens from your Dashboard.</p>}
        </div>
        <div className="swap-picker-foot"><span className="swap-live-dot" />QMS Testnet tokens · Check addresses before continuing</div>
      </div>
    </dialog>, document.body)}
  </>;
}
