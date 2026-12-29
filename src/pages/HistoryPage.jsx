import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import { ErrorDetails, formatBalance, shortHash } from '../components/ui';
import { PremiumIcon, PremiumTokenMark } from '../components/PremiumSurface';
import { formatExactAmount } from '../utils/tokens';
import { humanizeUserError } from '../utils/userErrors';
import { getExplorerTxUrl } from '../contracts/addresses';
import { fetchAccountUserOps } from '../contracts/accountService';
import {
  ACTIVITY_TYPES,
  activityTitle,
  loadActivity,
  mergeActivity,
  relativeTime,
  saveActivity,
  setActivityCursor,
} from '../utils/activityLog';

const FILTERS = [
  ['all', 'All'],
  ['send', 'Sent'],
  ['recv', 'Received'],
  ['swap', 'Swaps'],
  ['bridge', 'Bridge'],
  ['batch', 'Batch'],
];

function matchesFilter(item, filter) {
  if (filter === 'all') return true;
  if (filter === 'send') return item.type === 'send' || item.type === 'batch';
  if (filter === 'recv') return item.type === 'deposit' || item.type === 'recv' || item.type === 'paymaster';
  if (filter === 'swap') return item.type === 'swap' || item.type === 'wrap' || item.type === 'unwrap';
  if (filter === 'bridge') return item.type === 'bridge';
  if (filter === 'batch') return item.type === 'batch';
  return item.type === filter;
}

export function ActivityRow({ item, symbol, chainId, onInspect }) {
  const title = activityTitle(item, symbol);
  const failed = item.success === false && !item.unconfirmed;
  const isRecv = item.type === 'deposit' || item.type === 'recv' || item.type === 'paymaster';
  const isSend = item.type === 'send' || item.type === 'batch';
  const dirIcon = isRecv ? 'recv' : item.type === 'swap' ? 'swap' : item.type === 'bridge' ? 'bridge' : isSend ? 'send' : 'shield';
  const amtText = item.amount
    ? `${isSend ? '−' : isRecv ? '+' : ''}${item.tokenAddress ? formatExactAmount(item.amount, item.symbol || '') : formatBalance(item.amount, item.symbol || symbol)}`
    : '';

  return (
    <div
      className="act-item"
      role="button"
      tabIndex={0}
      onClick={() => onInspect?.(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onInspect?.(item);
        }
      }}
    >
      <div className="activity-assets">
        <PremiumTokenMark token={{ address: item.tokenAddress || 'native', symbol: item.symbol || symbol }} />
        <span className={'activity-direction ' + (isRecv ? 'recv' : item.type || 'send')}>
          <PremiumIcon name={dirIcon} size={10} />
        </span>
      </div>
      <div className="t">
        <b>{title}</b>
        <small>
          {ACTIVITY_TYPES[item.type]?.label || 'Transaction'} · {relativeTime(item.ts)}
          {failed ? ' · Reverted' : item.unconfirmed ? ' · Unconfirmed' : ''}
        </small>
      </div>
      {amtText && <div className={'v ' + (isRecv ? 'in' : isSend ? 'out' : '')}>{amtText}</div>}
      <span className="activity-confirmed" aria-label={failed ? 'Reverted' : 'Confirmed'}>
        {failed ? '×' : item.unconfirmed ? '·' : '✓'}
      </span>
    </div>
  );
}

export default function HistoryPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    isConnected,
    isAccountDeployed,
    smartAccountAddress,
    address,
    chainConfig,
    nativeSymbol,
    openModal,
  } = wallet;

  const symbol = nativeSymbol || chainConfig.symbol || 'QMS';
  const chainId = chainConfig.chainId;

  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const fetchGen = useRef(0);

  const hydrateLocal = useCallback(() => {
    if (!address || !smartAccountAddress) {
      setItems([]);
      return [];
    }
    const local = loadActivity(address, smartAccountAddress, chainId);
    setItems(local);
    return local;
  }, [address, smartAccountAddress, chainId]);

  const refreshChain = useCallback(async () => {
    if (!address || !smartAccountAddress || !isAccountDeployed) return;
    const gen = ++fetchGen.current;
    const owner = address;
    const account = smartAccountAddress;
    const cid = chainId;
    setLoading(true);
    setError(null);
    try {
      const { items: chainItems, scannedTo } = await fetchAccountUserOps({
        accountAddress: account,
        chainId: cid,
      });
      if (gen !== fetchGen.current) return;
      const local = loadActivity(owner, account, cid);
      const merged = mergeActivity(local, chainItems);
      saveActivity(owner, account, cid, merged);
      if (scannedTo != null) setActivityCursor(account, cid, scannedTo);
      setItems(merged);
    } catch (err) {
      if (gen !== fetchGen.current) return;
      setError(err);
      hydrateLocal();
    } finally {
      if (gen === fetchGen.current) setLoading(false);
    }
  }, [address, smartAccountAddress, isAccountDeployed, chainId, hydrateLocal]);

  useEffect(() => {
    setError(null);
    hydrateLocal();
    if (isConnected && isAccountDeployed && smartAccountAddress) {
      refreshChain();
    } else {
      setLoading(false);
    }
    return () => { fetchGen.current += 1; };
  }, [hydrateLocal, isConnected, isAccountDeployed, smartAccountAddress, refreshChain]);

  const visible = useMemo(() => items.filter((it) => matchesFilter(it, filter)), [items, filter]);
  const recvCount = useMemo(() => items.filter((a) => matchesFilter(a, 'recv')).length, [items]);
  const sentCount = useMemo(() => items.filter((a) => matchesFilter(a, 'send')).length, [items]);
  const swapCount = useMemo(() => items.filter((a) => matchesFilter(a, 'swap')).length, [items]);
  const portalRoot = document.querySelector('.premium-wallet-root') || document.body;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="title">Activity</h1>
          <p className="sub">Review your transfers, swaps and bridges.</p>
        </div>
        <div className="filters" id="filters" role="tablist" aria-label="Activity filters">
          {FILTERS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={filter === key ? 'on' : ''}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="stat-row">
        <div className="stat dark">
          <small>Transactions</small>
          <b>{items.length}</b>
          <span>All time</span>
        </div>
        <div className="stat pink">
          <small>Received</small>
          <b>{recvCount}</b>
          <span>Incoming transfers</span>
        </div>
        <div className="stat">
          <small>Sent</small>
          <b>{sentCount}</b>
          <span>Single and batch</span>
        </div>
        <div className="stat">
          <small>Swaps</small>
          <b>{swapCount}</b>
          <span>On QWAP</span>
        </div>
      </div>

      {error && (
        <div className="proto-notice err">
          <div className="proto-notice-copy">
            <b>Could not sync on-chain history</b>
            <span>{humanizeUserError(error).message}</span>
            <ErrorDetails error={error} />
          </div>
          <button type="button" className="proto-pill-btn" onClick={refreshChain}>Retry</button>
        </div>
      )}

      <section className="sheet pad act-sheet">
        <div className="h-row">
          <h3>History</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {isConnected && isAccountDeployed && (
              <button type="button" className="proto-pill-btn" disabled={loading} onClick={refreshChain}>
                {loading ? 'Syncing…' : 'Sync'}
              </button>
            )}
            <span className="sub" style={{ margin: 0 }}>Newest first</span>
          </div>
        </div>

        <div id="actList" className="act-list">
          {visible.length > 0 ? (
            visible.map((item, idx) => (
              <ActivityRow
                key={item.id || item.txHash || item.userOpHash || idx}
                item={item}
                symbol={symbol}
                chainId={chainId}
                onInspect={setSelected}
              />
            ))
          ) : (
            <div className="prototype-empty" style={{ padding: '42px 16px', textAlign: 'center' }}>
              <PremiumIcon name="clock" size={24} />
              <h3 style={{ margin: '10px 0 6px' }}>
                {!isConnected ? 'Connect to see your activity' : 'No matching transactions yet'}
              </h3>
              <p style={{ margin: '0 0 14px', color: 'var(--pp-muted)', fontSize: 13 }}>
                {!isConnected
                  ? `This feed lists real sends, deposits, swaps, and UserOps from your ${chainConfig.name} smart account.`
                  : 'Your transfers, swaps, and security actions will appear here.'}
              </p>
              {!isConnected ? (
                <button type="button" className="proto-pill-btn primary" onClick={openModal}>
                  Connect wallet
                </button>
              ) : !isAccountDeployed ? (
                <button type="button" className="proto-pill-btn primary" onClick={() => navigate('/create-account')}>
                  Create smart account
                </button>
              ) : (
                <button type="button" className="proto-pill-btn dark" onClick={() => navigate('/send-transfer')}>
                  Send tokens →
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {selected && createPortal(
        <div className="overlay open" onMouseDown={(e) => e.target === e.currentTarget && setSelected(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="act-detail-title">
            <div className="m-head">
              <h2 id="act-detail-title">{activityTitle(selected, symbol)}</h2>
              <button type="button" className="x" onClick={() => setSelected(null)} aria-label="Close">
                <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <div className="m-body">
              <div className="onb-kv" style={{ marginBottom: 16 }}>
                <div className="onb-kv-row"><span>Status</span><b>{selected.success === false ? 'Reverted' : selected.unconfirmed ? 'Unconfirmed' : 'Confirmed'}</b></div>
                <div className="onb-kv-row"><span>Type</span><b>{ACTIVITY_TYPES[selected.type]?.label || selected.type || 'UserOp'}</b></div>
                <div className="onb-kv-row"><span>Time</span><b>{relativeTime(selected.ts)}</b></div>
                {selected.amount && <div className="onb-kv-row"><span>Amount</span><b>{selected.amount} {selected.symbol || symbol}</b></div>}
                {selected.to && <div className="onb-kv-row"><span>Recipient</span><b className="mono">{selected.to}</b></div>}
                {selected.txHash && (
                  <div className="onb-kv-row">
                    <span>Transaction</span>
                    <b className="mono">
                      <a href={getExplorerTxUrl(selected.txHash, chainId)} target="_blank" rel="noreferrer" style={{ color: 'var(--pp-pink)' }}>
                        {shortHash(selected.txHash, 10, 8)} ↗
                      </a>
                    </b>
                  </div>
                )}
                {selected.note && <div className="onb-kv-row"><span>Note</span><b>{selected.note}</b></div>}
              </div>
              <button type="button" className="btn primary block" onClick={() => setSelected(null)}>Done</button>
            </div>
          </div>
        </div>,
        portalRoot
      )}
    </div>
  );
}
