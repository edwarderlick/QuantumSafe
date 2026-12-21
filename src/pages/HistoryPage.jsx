import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import {
  Alert,
  Badge,
  Button,
  ChainLogo,
  CopyButton,
  Icon,
  PageHead,
  shortHash,
  ActionReadyBanner,
  AddressCopy,
  formatBalance,
  ErrorDetails,
} from '../components/ui';
import { formatExactAmount } from '../utils/tokens';
import { humanizeUserError } from '../utils/userErrors';
import { getExplorerTxUrl, getExplorerAddressUrl } from '../contracts/addresses';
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
import { motion } from 'framer-motion';
import { Stagger, StaggerItem, EASE } from '../motion';
import { PageAura } from '../components/Atmosphere';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'send', label: 'Sends' },
  { id: 'deposit', label: 'Deposits' },
  { id: 'security', label: 'Security' },
  { id: 'userop', label: 'UserOps' },
];

function typeMeta(type) {
  switch (type) {
    case 'batch':
    case 'send':
      return { icon: 'send', tone: 'pink', mark: 'mark-send' };
    case 'deposit':
      return { icon: 'download', tone: 'green', mark: 'mark-plus' };
    case 'deploy':
      return { icon: 'plus', tone: 'violet', mark: 'mark-plus' };
    case 'switch':
      return { icon: 'swap', tone: 'violet', mark: 'mark-layers' };
    case 'reseed':
      return { icon: 'refresh', tone: 'amber', mark: 'mark-gear' };
    case 'paymaster':
      return { icon: 'bolt', tone: 'amber', mark: 'mark-bolt' };
    default:
      return { icon: 'bolt', tone: '', mark: 'mark-bolt' };
  }
}

function matchesFilter(item, filter) {
  if (filter === 'all') return true;
  if (filter === 'security') return ['deploy', 'switch', 'reseed'].includes(item.type);
  if (filter === 'userop') return item.type === 'userop' || !!item.userOpHash;
  if (filter === 'send') return item.type === 'send' || item.type === 'batch';
  return item.type === filter;
}

export function ActivityRow({ item, symbol, chainId, explorerName }) {
  const meta = typeMeta(item.type);
  const typeLabel = ACTIVITY_TYPES[item.type]?.label || 'UserOp';
  const title = activityTitle(item, symbol);
  const unconfirmed = !!item.unconfirmed;
  const failed = item.success === false && !unconfirmed;
  return (
    <article className={'activity-item' + (failed || unconfirmed ? ' is-fail' : '')}>
      <span className={'activity-mark mega-mark ' + meta.mark} aria-hidden="true">
        <Icon name={meta.icon} size={16} />
      </span>
      <div className="activity-body">
        <div className="activity-top">
          <div className="activity-title-row">
            <h3>{title}</h3>
            <Badge
              tone={failed ? 'red' : unconfirmed ? 'amber' : 'green'}
              dot={failed ? 'red' : unconfirmed ? 'amber' : 'pulse'}
            >
              {failed ? 'Reverted' : unconfirmed ? 'Unconfirmed' : 'Confirmed'}
            </Badge>
          </div>
          <span className="activity-time">{relativeTime(item.ts)}</span>
        </div>
        <div className="activity-meta">
          <Badge>{typeLabel}</Badge>
          {item.amount ? (
            <span className="activity-amt">
              {item.type === 'send' ? '−' : item.type === 'deposit' || item.type === 'paymaster' ? '+' : ''}
              {item.tokenAddress
                ? formatExactAmount(item.amount, item.symbol || '')
                : formatBalance(item.amount, item.symbol || symbol)}
            </span>
          ) : null}
          {item.to ? (
            <span className="text-muted">
              To <AddressCopy value={item.to} />
            </span>
          ) : null}
          {item.tokenAddress ? (
            <span className="text-muted">
              Token <AddressCopy value={item.tokenAddress} />
            </span>
          ) : null}
          {item.nonce != null ? <span className="text-muted">Nonce {item.nonce}</span> : null}
          {item.note ? <span className="text-muted">{item.note}</span> : null}
        </div>
        {Array.isArray(item.batch?.rows) && item.batch.rows.length > 0 && <details className="mt-8"><summary>{item.batch.rows.length} recipients in one UserOp</summary>
          <div className="stack-sm mt-8">
            {item.batch.rows.map((row, i) => <div className="row-wrap" key={i}><span>{i + 1}. {formatExactAmount(row.amount, row.symbol)}</span><AddressCopy value={row.recipient} />{row.tokenAddress && <span className="text-muted">Token <AddressCopy value={row.tokenAddress} /></span>}</div>)}
            <strong>Total: {(item.batch.totals || []).map((total) => formatExactAmount(total.amount, total.symbol)).join(' + ')}</strong>
          </div>
        </details>}
        <div className="activity-foot">
          {item.txHash ? (
            <span className="row" style={{ gap: 6 }}>
              <a
                className="mono text-sm text-pink"
                href={getExplorerTxUrl(item.txHash, chainId)}
                target="_blank"
                rel="noreferrer"
              >
                {shortHash(item.txHash, 12, 8)} ↗
              </a>
              <CopyButton value={item.txHash} />
            </span>
          ) : (
            <span className="text-muted text-sm">No hash yet</span>
          )}
          <span className="activity-chain">
            <ChainLogo chainId={chainId} size={14} />
            {explorerName}
          </span>
        </div>
      </div>
    </article>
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
  const symbol = nativeSymbol || chainConfig.symbol;
  const chainId = chainConfig.chainId;

  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [scanned, setScanned] = useState(null);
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
      const { items: chainItems, scannedFrom, scannedTo, source } = await fetchAccountUserOps({
        accountAddress: account,
        chainId: cid,
      });
      if (gen !== fetchGen.current) return;
      const local = loadActivity(owner, account, cid);
      const merged = mergeActivity(local, chainItems);
      saveActivity(owner, account, cid, merged);
      if (scannedTo != null) setActivityCursor(account, cid, scannedTo);
      setItems(merged);
      setScanned({ from: scannedFrom, to: scannedTo, added: chainItems.length, source });
    } catch (err) {
      if (gen !== fetchGen.current) return;
      setError(err);
      hydrateLocal();
    } finally {
      if (gen === fetchGen.current) setLoading(false);
    }
  }, [address, smartAccountAddress, isAccountDeployed, chainId, hydrateLocal]);

  useEffect(() => {
    setScanned(null);
    setError(null);
    hydrateLocal();
    if (isConnected && isAccountDeployed && smartAccountAddress) {
      refreshChain();
    } else {
      setLoading(false);
    }
    return () => {
      fetchGen.current += 1;
    };
  }, [hydrateLocal, isConnected, isAccountDeployed, smartAccountAddress, refreshChain]);

  const visible = useMemo(() => items.filter((it) => matchesFilter(it, filter)), [items, filter]);

  const stats = useMemo(() => {
    const sends = items.filter((i) => i.type === 'send' && i.success !== false);
    const nativeSends = sends.filter((i) => !i.tokenAddress);
    const volume = nativeSends.reduce((acc, i) => acc + (parseFloat(i.amount) || 0), 0);
    const confirmed = items.filter((i) => i.success !== false).length;
    return {
      total: items.length,
      sends: sends.length,
      volume,
      confirmed,
      last: items[0]?.ts,
    };
  }, [items]);

  return (
    <Layout>
      <div className="page">
        <PageAura />
        <div className="container">
          <PageHead
            eyebrow="Activity"
            title="Smart wallet history"
            right={
              isConnected && isAccountDeployed ? (
                <div className="row-wrap">
                  <Button variant="secondary" icon="refresh" loading={loading} onClick={() => refreshChain(false)}>
                    {loading ? 'Syncing…' : 'Sync from chain'}
                  </Button>
                  <Button icon="send" onClick={() => navigate('/send-transfer')}>
                    Send
                  </Button>
                </div>
              ) : null
            }
          >
            Sends, deposits, validator changes, and EntryPoint UserOps for this smart account on {chainConfig.name}.
          </PageHead>

          {isConnected ? <ActionReadyBanner needAccount={false} /> : null}

          {isConnected && !isAccountDeployed && (
            <div style={{ marginBottom: 20 }}>
              <Alert tone="pink" title="Create your smart account first">
                History is tied to a live ERC-4337 account. Deploy it, then sends and UserOps show up here.
                <div className="mt-8">
                  <Button size="sm" onClick={() => navigate('/create-account')}>
                    Create account
                  </Button>
                </div>
              </Alert>
            </div>
          )}

          {!isConnected && (
            <div className="card activity-empty" style={{ marginBottom: 20 }}>
              <span className="mega-mark mark-clock">
                <Icon name="clock" size={22} />
              </span>
              <h3 className="mb-0">Connect to see your activity</h3>
              <p className="text-body">
                This feed lists the real sends, deposits, and UserOps from your Quantum Safe smart account.
              </p>
              <Button onClick={openModal}>Connect wallet</Button>
            </div>
          )}

          {isConnected && (
            <>
              <Stagger onMount stagger={0.06}>
                <div className="grid grid-4 activity-stats">
                  <StaggerItem className="card activity-stat">
                    <span className="label">Events</span>
                    <div className="stat-value">
                      {stats.total}
                      <span className="stat-unit">txs</span>
                    </div>
                  </StaggerItem>
                  <StaggerItem className="card activity-stat">
                    <span className="label">Sends</span>
                    <div className="stat-value">
                      {stats.sends}
                    </div>
                  </StaggerItem>
                  <StaggerItem className="card activity-stat">
                    <span className="label">Sent volume</span>
                    <div className="stat-value">
                      {stats.volume.toFixed(4)}
                      <span className="stat-unit">{symbol}</span>
                    </div>
                  </StaggerItem>
                  <StaggerItem className="card activity-stat">
                    <span className="label">Account</span>
                    <div className="activity-stat-addr">
                      <ChainLogo chainId={chainId} size={18} />
                      {smartAccountAddress ? <AddressCopy value={smartAccountAddress} /> : <span className="mono">—</span>}
                    </div>
                    {smartAccountAddress ? (
                      <a
                        className="link-btn text-sm"
                        href={getExplorerAddressUrl(smartAccountAddress, chainId)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Explorer ↗
                      </a>
                    ) : null}
                  </StaggerItem>
                </div>
              </Stagger>

              <div className="activity-toolbar">
                <div className="activity-filters" role="tablist" aria-label="Filter activity">
                  {FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      role="tab"
                      aria-selected={filter === f.id}
                      className={'activity-chip' + (filter === f.id ? ' active' : '')}
                      onClick={() => setFilter(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <p className="text-muted text-sm mb-0">
                  {loading
                    ? 'Reading EntryPoint UserOperationEvent logs…'
                    : scanned?.source === 'explorer'
                    ? `Full history from ${chainConfig.explorerName}.`
                    : scanned
                    ? `Synced blocks ${scanned.from?.toString?.() || scanned.from}–${scanned.to?.toString?.() || scanned.to}.`
                    : stats.last
                    ? `Last activity ${relativeTime(stats.last)}`
                    : 'No events yet'}
                </p>
              </div>

              {error && (
                <div style={{ marginBottom: 16 }}>
                  <Alert tone="warn" title={humanizeUserError(error).title} onClose={() => setError(null)}>
                    <ErrorDetails error={error} />
                    <div className="text-sm mt-8">Local sends and deposits still show. Explorer logs are the primary source; RPC is a fallback.</div>
                  </Alert>
                </div>
              )}

              {loading && visible.length === 0 ? (
                <div className="card activity-empty">
                  <span className="spinner" />
                  <h3 className="mb-0">Loading activity</h3>
                  <p className="text-body">
                    Reading EntryPoint UserOperationEvent logs and native deposits for this smart account.
                  </p>
                </div>
              ) : visible.length === 0 ? (
                <div className="card activity-empty">
                  <span className="mega-mark mark-send">
                    <Icon name="send" size={22} />
                  </span>
                  <h3 className="mb-0">{isAccountDeployed ? 'No activity in this filter' : 'Nothing recorded yet'}</h3>
                  <p className="text-body">
                    Send, deposit, switch validator, or reseed and the receipt lands here. UserOps come from EntryPoint
                    logs; native deposits and sends are pulled from the explorer.
                  </p>
                  {isAccountDeployed ? (
                    <div className="row-wrap">
                      <Button icon="send" onClick={() => navigate('/send-transfer')}>
                        Send {symbol}
                      </Button>
                      <Button variant="secondary" onClick={() => navigate('/send-transfer')}>
                        Deposit
                      </Button>
                    </div>
                  ) : (
                    <Button onClick={() => navigate('/create-account')}>Create account</Button>
                  )}
                </div>
              ) : (
                <div className="activity-rail">
                  {visible.map((item, i) => (
                    <motion.div
                      key={item.id || item.txHash || i}
                      initial={{ y: 10 }}
                      animate={{ y: 0 }}
                      transition={{ duration: 0.35, ease: EASE, delay: Math.min(i, 8) * 0.03 }}
                    >
                      <ActivityRow item={item} symbol={symbol} chainId={chainId} explorerName={chainConfig.explorerName} />
                    </motion.div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Layout>
  );
}
