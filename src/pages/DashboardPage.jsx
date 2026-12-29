import { mustCreateFirst } from '../utils/walletGates.js';
import { usesWots, validatorLabel } from '../utils/hybridValidator.js';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import Layout from '../components/Layout';
import DashboardOverview from '../components/PrototypeDashboard';
import { useWallet } from '../context/WalletContext';
import { Alert, Badge, Button, Icon, PageHead, WalletLogo, LiveNet, FaucetLink, detectInjectedWallet, MigrateAccountBanner, FundsWaitingBanner, WotsBurnNote, WotsRotationPrompt, AddressCopy, ErrorDetails, formatBalance } from '../components/ui';
import { humanizeUserError } from '../utils/userErrors';
import { loadActivity, activityTitle, relativeTime } from '../utils/activityLog';
import { getExplorerTxUrl, getExplorerAddressUrl } from '../contracts/addresses';
import { getPublicClient } from '../contracts/accountService';
import { formatUnits } from 'viem';
import { SwapTokenLogo } from '../components/SwapTokenPicker';
import { fetchQwapUsdPrices, isQwapSupportedChain } from '../utils/qwap';
import ReceiveModal from '../components/ReceiveModal';
import PendingUserOpBanner from '../components/PendingUserOpBanner';
import ConfirmDialog from '../components/ConfirmDialog';
import { useReseedFlow } from '../components/ReseedFlow';
import {
  fetchCustomTokenBalances,
  formatTokenAmount,
  importCustomToken,
  previewCustomToken,
  removeCustomToken,
} from '../utils/tokens';
import { motion } from 'framer-motion';
import { AnimatedNumber, Stagger, StaggerItem, TiltCard, Skeleton, EASE } from '../motion';
import { PageAura } from '../components/Atmosphere';

export default function DashboardPage() {
  const showDetails = new URLSearchParams(useLocation().search).get('details') === '1';
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    isConnected,
    address,
    balance,
    disconnect,
    smartAccountAddress,
    activeValidator,
    signaturesLeft,
    keyBatch,
    isKeyLowWarning,
    reseedKeyAction,
    openModal,
    isAccountDeployed,
    isV2Account,
    smartAccountBalance,
    paymasterDeposit,
    stuckFallback,
    chainConfig,
    nativeSymbol,
    lastTxHash,
    waitingFunds,
    needsMigration,
    isFactoryAccountDeployed,
    isPaymasterSponsored,
  } = wallet;
  const symbol = nativeSymbol || chainConfig.symbol;
  const chainName = chainConfig.name;

  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [notice, setNotice] = useState(null); // { tone, title, body, txHash }
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [tokenRows, setTokenRows] = useState([]);
  const [tokenLoading, setTokenLoading] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addAddress, setAddAddress] = useState('');
  const [addPreview, setAddPreview] = useState(null);
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState(null);
  const [tokenTick, setTokenTick] = useState(0);
  const [usdPrices, setUsdPrices] = useState({});
  useEffect(() => {
    let alive = true;
    setUsdPrices({});
    const refresh = () => fetchQwapUsdPrices(getPublicClient(chainConfig.chainId), chainConfig.chainId).then((prices) => { if (alive) setUsdPrices(prices); });
    refresh();
    const timer = setInterval(refresh, 60000);
    return () => { alive = false; clearInterval(timer); };
  }, [chainConfig.chainId]);
  const usdEstimate = (amount, decimals, address) => {
    const price = usdPrices[address.toLowerCase()];
    const value = Number(formatUnits(amount ?? 0n, decimals)) * price;
    return price != null && Number.isFinite(value) ? `~$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null;
  };

  const isPq = usesWots(activeValidator);
  const sigPct = Math.max(0, Math.min(100, (Number(signaturesLeft) / 16) * 100));
  const mustCreate = mustCreateFirst({ isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed });

  const { startReseed, reseedBusy, ReseedModals } = useReseedFlow({
    onSuccess: (res) => {
      setNotice({
        tone: 'success',
        title: 'Key batch #' + res.nextBatch + ' is ready',
        body: `Your quantum-safe keys were reseeded on ${chainName}. Remaining signatures reset to 16.`,
        txHash: res.txHash,
      });
    },
    onError: (err) => {
      const info = humanizeUserError(err);
      setNotice({ tone: 'error', title: info.title, body: info.message, next: info.next, error: err });
    },
  });

  const handleReseed = () => startReseed();

  const openReceive = () => {
    if (!isAccountDeployed || !smartAccountAddress) {
      navigate('/create-account');
      return;
    }
    setReceiveOpen(true);
  };

  useEffect(() => {
    setAddOpen(false);
    setAddAddress('');
    setAddPreview(null);
    setAddError(null);
  }, [smartAccountAddress, chainConfig.chainId]);

  useEffect(() => {
    let alive = true;
    if (!isAccountDeployed || !smartAccountAddress) {
      setTokenRows([]);
      return undefined;
    }
    setTokenLoading(true);
    fetchCustomTokenBalances(getPublicClient(chainConfig.chainId), chainConfig.chainId, smartAccountAddress)
      .then((rows) => {
        if (alive) setTokenRows(rows);
      })
      .catch(() => {
        if (alive) setTokenRows([]);
      })
      .finally(() => {
        if (alive) setTokenLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [isAccountDeployed, smartAccountAddress, chainConfig.chainId, tokenTick, lastTxHash]);

  const handleDisconnect = () => {
    setDisconnectOpen(true);
  };

  const balanceAmt = isConnected && smartAccountBalance ? smartAccountBalance.split(' ')[0] : '0.0000';
  const recentActivity = useMemo(() => {
    if (!address || !smartAccountAddress) return [];
    return loadActivity(address, smartAccountAddress, chainConfig.chainId).slice(0, 4);
  }, [address, smartAccountAddress, chainConfig.chainId, lastTxHash, notice]);

  // One main action per state
  let main;
  if (!isConnected) {
    main = {
      title: 'Connect your wallet to get started',
      text: 'Your wallet will own your Quantum Safe smart account. It only takes a click.',
      cta: 'Connect wallet',
      onClick: openModal,
    };
  } else if (mustCreate) {
    main = {
      title: waitingFunds
        ? 'Your funds are waiting here, create your account to use them'
        : 'Next: create your smart account',
      text: waitingFunds
        ? `${waitingFunds.amount} is already at your new address. Create the account to start using it.`
        : `Create your wallet on ${chainName}. Your connected wallet pays the setup fee.`,
      cta: 'Create smart account',
      onClick: () => navigate('/create-account'),
    };
  } else if (!isPq) {
    main = {
      title: 'Next: turn on Winternitz OTS',
      text: 'Add quantum-safe signing while keeping the same wallet address.',
      cta: 'Turn on Winternitz OTS',
      onClick: () => navigate('/validator-switch'),
    };
  } else {
    main = {
      title: 'Next: send',
      text: 'Your wallet is ready. Choose a recipient to make your first transfer.',
      cta: 'Send',
      onClick: () => navigate('/send-transfer'),
    };
  }

  if (!showDetails) return <><DashboardOverview wallet={wallet} tokens={tokenRows} loading={tokenLoading} recentActivity={recentActivity} usdEstimate={usdEstimate} usdPrices={usdPrices} mustCreate={mustCreate} main={main} onReceive={openReceive} /><ReceiveModal open={receiveOpen} onClose={() => setReceiveOpen(false)} address={smartAccountAddress} chainConfig={chainConfig} /></>;

  return (
    <Layout>
      <div className="page">
        <PageAura />
        <div className="container">
          <PageHead eyebrow="Dashboard" title="Your wallet" right={
            isConnected ? (
              <div className="row-wrap">
                <span className="addr" title={'Smart Account: ' + smartAccountAddress + '\nEOA Signer: ' + address}>
                  <WalletLogo id={detectInjectedWallet().id} size={16} /> <AddressCopy value={address} />
                </span>
                <Button size="sm" variant="secondary" icon="power" id="dashboard-disconnect-btn" onClick={handleDisconnect}>
                  Disconnect
                </Button>
              </div>
            ) : null
          }>
            Your balance, smart account and security status in one place.
          </PageHead>
          <MigrateAccountBanner hideIfNothingToMove />
          <FundsWaitingBanner />
          <PendingUserOpBanner />

          {stuckFallback && (
            <div className="mb-16" style={{ marginBottom: 20 }}>
              <Alert tone="warn" title={`${stuckFallback.amountQms} ${symbol} is stuck on a guessed address`}>
                {stuckFallback.amountQms} {symbol} is at <AddressCopy value={stuckFallback.address} />. That address is not an
                ERC-4337 account, so sends cannot spend it. Create the real smart account and deposit to the CREATE2 address shown here.
              </Alert>
            </div>
          )}

          {notice && (
            <div className="mb-16" style={{ marginBottom: 20 }}>
              <Alert tone={notice.tone} title={notice.title} onClose={() => setNotice(null)}>
                {notice.body}{' '}
                {notice.next ? <span>{notice.next} </span> : null}
                {notice.error ? <ErrorDetails error={notice.error}><></></ErrorDetails> : null}
                {notice.txHash && (
                  <a href={getExplorerTxUrl(notice.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">
                    View transaction ↗
                  </a>
                )}
              </Alert>
            </div>
          )}

          {/* Next step */}
          <Stagger onMount stagger={0.07}>
          <StaggerItem className="card dash-banner row-wrap between" style={{ marginBottom: 20 }}>
            <div style={{ maxWidth: 620, minWidth: 0, width: '100%' }}>
              <h3 className="mb-0">{main.title}</h3>
              <p className="text-body" style={{ margin: '6px 0 0' }}>{main.text}</p>
            </div>
            <Button size="lg" arrow onClick={main.onClick}>{main.cta}</Button>
          </StaggerItem>

          <div className="grid grid-main">
            <div className="stack">
              {/* Balance */}
              <StaggerItem className="card dash-balance wallet-hero">
                <div className="card-title">
                  <span className="label">Smart account balance</span>
                  <Badge tone={isConnected && !mustCreate ? 'green' : ''} dot={isConnected && !mustCreate ? '' : 'grey'}>
                    {isConnected ? (!mustCreate ? 'Account live' : 'Not deployed yet') : 'Not connected'}
                  </Badge>
                </div>
                <div className="stat-value">
                  {isConnected && balance == null ? (
                    <Skeleton w={220} h={46} />
                  ) : (
                    <AnimatedNumber value={parseFloat(balanceAmt) || 0} decimals={4} duration={1.2} startOnView={false} />
                  )}
                  {' '}<span className="stat-unit">{symbol}</span>
                </div>
                <p className="text-muted" style={{ margin: '10px 0 0' }}>
                  Wallet (owner) balance: <strong>{isConnected ? balance || <Skeleton w={90} h={14} /> : '—'}</strong>. Transfers are paid from the smart
                  account, so fund it first if it's empty.
                </p>
                <div className="row-wrap wallet-action-row mt-24">
                  <Button icon="send" id="btn-send" onClick={() => (isConnected ? navigate(mustCreate ? '/create-account' : '/send-transfer') : openModal())}>Send</Button>
                  <Button variant="secondary" icon="swap" id="btn-swap" disabled={!isQwapSupportedChain(chainConfig.chainId)} onClick={() => isConnected ? navigate(mustCreate ? '/create-account' : '/swap') : openModal()}>Swap</Button>
                  <Button
                    variant="secondary"
                    icon="qr"
                    onClick={openReceive}
                    disabled={isAccountDeployed && !smartAccountAddress}
                    title={
                      isAccountDeployed && smartAccountAddress
                        ? `Receive ${symbol} or ERC-20 tokens on ${chainName}`
                        : 'Create your smart account first'
                    }
                  >
                    {isAccountDeployed ? 'Receive' : 'Create account to receive'}
                  </Button>
                  <Button variant="secondary" icon="plus" onClick={() => (isConnected ? navigate(mustCreate ? '/create-account' : '/send-transfer') : openModal())}>Add funds</Button>
                </div>
                <p className="text-muted text-xs mt-8 mb-0">
                  Need test tokens for wallet gas? <FaucetLink />
                </p>
              </StaggerItem>

              <StaggerItem className="card dash-tokens">
                <div className="card-title">
                  <h3>Tokens</h3>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="plus"
                    disabled={!isAccountDeployed}
                    onClick={() => {
                      if (!isAccountDeployed) {
                        navigate('/create-account');
                        return;
                      }
                      setAddOpen((v) => !v);
                      setAddError(null);
                    }}
                  >
                    Add token
                  </Button>
                </div>
                <ul className="token-list">
                  <li className="token-row">
                    <div className="asset-row-identity">
                      <SwapTokenLogo token={{ address: 'native', symbol }} />
                      <div className="token-row-copy"><strong>{symbol}</strong>
                      <span className="text-muted">Native · {chainName}</span></div>
                    </div>
                    <div className="token-row-meta">
                      <span className="token-bal">{formatBalance(balanceAmt, symbol)}</span>
                      {usdEstimate(wallet.smartAccountBalanceWei, 18, 'native') && <span className="token-usd">{usdEstimate(wallet.smartAccountBalanceWei, 18, 'native')}</span>}
                      {isQwapSupportedChain(chainConfig.chainId) && <Button size="sm" variant="secondary" onClick={() => navigate(mustCreate ? '/create-account' : '/swap?from=native')}>Swap</Button>}
                      <Button
                        size="sm"
                        variant="outline"
                        icon="send"
                        onClick={() => (isConnected ? navigate(mustCreate ? '/create-account' : '/send-transfer') : openModal())}
                      >
                        Send
                      </Button>
                    </div>
                  </li>
                  {tokenRows.map((t) => (
                    <li key={t.address} className="token-row">
                      <div className="asset-row-identity">
                        <SwapTokenLogo token={t} />
                        <div className="token-row-copy"><strong>{t.symbol}</strong>{' '}
                        <Badge tone={t.builtIn ? 'violet' : 'amber'}>{t.builtIn ? 'QWAP test token' : 'Custom token'}</Badge>
                        <span className="text-muted">{t.name || 'ERC-20'} · <AddressCopy value={t.address} /></span></div>
                      </div>
                      <div className="token-row-meta">
                        <span className="token-bal">{formatTokenAmount(t.balance, t.decimals)} {t.symbol}</span>
                        {usdEstimate(t.balance, t.decimals, t.address) && <span className="token-usd">{usdEstimate(t.balance, t.decimals, t.address)}</span>}
                        <Button
                          size="sm"
                          variant="outline"
                          icon="send"
                          onClick={() => navigate(`/send-transfer?token=${t.address}`)}
                        >
                          Send
                        </Button>
                        {isQwapSupportedChain(chainConfig.chainId) && <Button size="sm" variant="secondary" onClick={() => navigate(`/swap?from=${t.address}`)}>Swap</Button>}
                        {!t.builtIn && <button
                          type="button"
                          className="link-btn text-sm"
                          onClick={() => {
                            removeCustomToken(chainConfig.chainId, t.address, smartAccountAddress);
                            setTokenTick((n) => n + 1);
                          }}
                        >
                          Remove
                        </button>}
                      </div>
                    </li>
                  ))}
                </ul>
                {tokenLoading ? <p className="text-muted text-sm mb-0">Reading token balances…</p> : null}
                {!tokenLoading && tokenRows.length === 0 ? (
                  <p className="text-muted text-sm mb-0">No custom ERC-20 tokens yet. Paste a contract address to track one on {chainName}.</p>
                ) : null}
                {addOpen && (
                  <form
                    className="token-add-form mt-16"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setAddBusy(true);
                      setAddError(null);
                      try {
                        const saved = await importCustomToken({
                          client: getPublicClient(chainConfig.chainId),
                          chainId: chainConfig.chainId,
                          address: addAddress,
                          accountAddress: smartAccountAddress,
                        });
                        setAddPreview(saved);
                        setAddAddress('');
                        setAddOpen(false);
                        setTokenTick((n) => n + 1);
                      } catch (err) {
                        setAddError(err);
                      } finally {
                        setAddBusy(false);
                      }
                    }}
                  >
                    <label className="field-label" htmlFor="add-token-address">ERC-20 contract</label>
                    <div className="token-add-row">
                      <input
                        id="add-token-address"
                        className="input mono"
                        placeholder="0x…"
                        autoComplete="off"
                        spellCheck={false}
                        value={addAddress}
                        onChange={(e) => {
                          setAddAddress(e.target.value);
                          setAddPreview(null);
                          setAddError(null);
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        loading={addBusy}
                        disabled={addBusy || !addAddress.trim()}
                        onClick={async () => {
                          setAddBusy(true);
                          setAddError(null);
                          try {
                            const preview = await previewCustomToken({
                              client: getPublicClient(chainConfig.chainId),
                              chainId: chainConfig.chainId,
                              address: addAddress,
                              accountAddress: smartAccountAddress,
                            });
                            setAddPreview(preview);
                          } catch (err) {
                            setAddPreview(null);
                            setAddError(err);
                          } finally {
                            setAddBusy(false);
                          }
                        }}
                      >
                        Preview
                      </Button>
                      <Button type="submit" loading={addBusy} disabled={addBusy || !addAddress.trim()}>
                        Add
                      </Button>
                    </div>
                    {addPreview ? (
                      <p className="text-muted text-sm mb-0">
                        {addPreview.symbol}
                        {addPreview.name && addPreview.name !== addPreview.symbol ? ` · ${addPreview.name}` : ''}
                        {' · '}{addPreview.decimals} decimals
                        {addPreview.alreadyTracked ? ' · already tracked' : ''}
                        {smartAccountAddress
                          ? ` · balance ${formatTokenAmount(addPreview.balance, addPreview.decimals)} ${addPreview.symbol}`
                          : ''}
                      </p>
                    ) : null}
                    {addError ? (
                      <Alert tone="error" title={humanizeUserError(addError).title} onClose={() => setAddError(null)}>
                        <ErrorDetails error={addError} />
                      </Alert>
                    ) : null}
                  </form>
                )}
              </StaggerItem>

              {/* Quick actions */}
              <StaggerItem className="grid grid-5 dashboard-quick-actions">
                <TiltCard as="button" type="button" className="action-tile" id="btn-deploy" onClick={() => isAccountDeployed ? openReceive() : navigate('/create-account')}>
                  <span className="mega-mark mark-plus"><Icon name="plus" size={18} /></span>
                  <span className="t">{isAccountDeployed ? "Receive" : "Create account"}</span>
                  <span className="s">{isAccountDeployed ? "Your address & QR code" : "Deploy your smart account"}</span>
                </TiltCard>
                <TiltCard as="button" type="button" className="action-tile" id="btn-switch" onClick={() => navigate(mustCreate ? '/create-account' : '/validator-switch')}>
                  <span className="mega-mark mark-layers"><Icon name="swap" size={18} /></span>
                  <span className="t">Switch security</span>
                  <span className="s">ECDSA or Winternitz OTS</span>
                </TiltCard>
                <TiltCard as="button" type="button" className="action-tile" onClick={() => navigate(mustCreate ? '/create-account' : '/send-transfer')}>
                  <span className="mega-mark mark-send"><Icon name="send" size={18} /></span>
                  <span className="t">Send</span>
                  <span className="s">Transfer {symbol}</span>
                </TiltCard>
                <TiltCard as="button" type="button" className="action-tile" id="btn-history" onClick={() => navigate('/history')}>
                  <span className="mega-mark mark-clock"><Icon name="clock" size={18} /></span>
                  <span className="t">Activity</span>
                  <span className="s">Recent transfers</span>
                </TiltCard>
                <TiltCard as="button" type="button" className="action-tile" id="btn-settings" onClick={() => navigate('/settings')}>
                  <span className="mega-mark mark-gear"><Icon name="settings" size={18} /></span>
                  <span className="t">Settings</span>
                  <span className="s">Keys & paymaster</span>
                </TiltCard>
              </StaggerItem>

              <StaggerItem className="card dash-activity">
                <div className="card-title">
                  <h3>Recent activity</h3>
                  <button type="button" className="link-btn text-sm" onClick={() => navigate('/history')}>
                    View all →
                  </button>
                </div>
                {recentActivity.length === 0 ? (
                  <p className="text-muted mb-0">
                    {isAccountDeployed
                      ? 'No sends or deposits recorded yet. After you transfer, they show up here and on the activity page.'
                      : 'Create your wallet to see transfers here.'}
                  </p>
                ) : (
                  <ul className="dash-activity-list">
                    {recentActivity.map((item) => (
                      <li key={item.id || item.txHash}>
                        <span className={'mega-mark mark-' + (item.type === 'send' ? 'send' : item.type === 'deposit' ? 'plus' : 'bolt')}>
                          <Icon name={item.type === 'send' ? 'send' : item.type === 'deposit' ? 'download' : 'bolt'} size={14} />
                        </span>
                        <span className="dash-activity-copy">
                          <strong>{activityTitle(item, symbol)}</strong>
                          <span className="text-muted">{relativeTime(item.ts)}</span>
                        </span>
                        {item.txHash ? (
                          <a
                            className="mono text-sm text-pink"
                            href={getExplorerTxUrl(item.txHash, chainConfig.chainId)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {item.txHash.slice(0, 6)}…{item.txHash.slice(-4)} ↗
                          </a>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </StaggerItem>


            </div>

            <div className="stack">
              {/* Security */}
              <StaggerItem className={'card dash-security' + (isPq ? '' : ' is-classic')}>
                <div className="card-title">
                  <h3>Security</h3>
                  <Badge tone={isPq ? 'green' : 'amber'} dot={isPq ? 'pulse' : 'amber'}>
                    <span id="dash-quantum-badge">{isPq ? `${validatorLabel(activeValidator)} Active` : 'Classic ECDSA (quantum-vulnerable)'}</span>
                  </Badge>
                </div>
                <div className="row">
                  <span className={'icon-tile ' + (isPq ? '' : 'grey')} id="dash-validator-icon">{isPq ? 'W' : 'E'}</span>
                  <div>
                    <div className="label">Active validator</div>
                    <div style={{ fontWeight: 600 }} id="dash-validator-name">
                      {isPq ? validatorLabel(activeValidator) : 'Standard EVM (ECDSA secp256k1)'}
                    </div>
                  </div>
                </div>
                <hr className="divider" />
                <div className="row between">
                  <span className="label">One-time signatures left</span>
                  <span id="dash-signatures-count" style={{ fontWeight: 600 }}>
                    {isPq ? (
                      <>
                        {signaturesLeft} / 16{' '}
                        {isKeyLowWarning ? <Badge tone="red">Low</Badge> : <Badge tone="green">Healthy</Badge>}
                      </>
                    ) : (
                      'Unlimited (Classical EVM)'
                    )}
                  </span>
                </div>
                {isPq && <div className="mt-16"><WotsBurnNote /></div>}
                {isPq && <WotsRotationPrompt loading={reseedBusy} onReseed={handleReseed} />}
                {isPq && (
                  <div className={'progress mt-8 ' + (isKeyLowWarning ? 'low' : '')}>
                    <motion.span initial={{ scaleX: 0 }} animate={{ scaleX: sigPct / 100 }} transition={{ duration: 1.2, ease: EASE, delay: 0.3 }} />
                  </div>
                )}
                <div className="row between mt-16">
                  <span className="label">Key batch</span>
                  <span id="dash-key-batch" style={{ fontWeight: 600 }}>{isPq ? 'Batch #' + keyBatch : 'N/A'}</span>
                </div>
                <div className="row mt-24">
                  <Button
                    variant="secondary"
                    block
                    icon="swap"
                    id="dash-quick-switch-btn"
                    onClick={() => navigate(mustCreate ? '/create-account' : '/validator-switch')}
                  >
                    Switch
                  </Button>
                  {isPq && <Button
                    variant="outline"
                    block
                    icon="refresh"
                    id="dash-quick-reseed-btn"
                    loading={reseedBusy}
                    disabled={reseedBusy}
                    onClick={
                      mustCreate
                        ? () => navigate('/create-account')
                        : isPq
                        ? handleReseed
                        : () => navigate('/validator-switch')
                    }
                  >
                    {mustCreate ? 'Create account first' : (reseedBusy ? 'Rotating…' : 'Reseed keys')}
                  </Button>}
                </div>
              </StaggerItem>

              {/* Paymaster */}
              <StaggerItem className="card dash-pay">
                <div className="card-title">
                  <h3>Gas paymaster</h3>
                  <Badge tone={isPaymasterSponsored ? 'pink' : 'amber'}>
                    {isPaymasterSponsored ? 'Sponsored (allowlisted)' : 'Paid from your smart account'}
                  </Badge>
                </div>
                <p className="text-body mt-0">
                  {isPaymasterSponsored
                    ? 'Sponsorship is available. Your connected wallet still pays the submission fee.'
                    : 'Keep some native token in this wallet and your connected wallet for fees.'}
                </p>
                <div className="kv">
                  <div className="kv-row">
                    <span>Mode</span>
                    <span>{isPaymasterSponsored ? 'Sponsored (allowlisted)' : 'Paid from your smart account balance'}</span>
                  </div>
                  <div className="kv-row">
                    <span>Paymaster deposit</span>
                    <span>
                      {paymasterDeposit != null
                        ? <><AnimatedNumber value={parseFloat(paymasterDeposit) || 0} decimals={4} startOnView={false} /> {symbol}</>
                        : '—'}
                    </span>
                  </div>
                </div>
                <button type="button" className="link-btn mt-16" onClick={() => navigate('/settings')}>
                  Manage in settings →
                </button>
              </StaggerItem>
              {/* Account */}
              <StaggerItem className="card dash-account">
                <div className="card-title">
                  <h3>Account</h3>
                  {isConnected && smartAccountAddress && (
                    <a className="link-btn text-sm" href={getExplorerAddressUrl(smartAccountAddress, chainConfig.chainId)} target="_blank" rel="noreferrer">
                      View on explorer ↗
                    </a>
                  )}
                </div>
                <div className="kv">
                  <div className="kv-row">
                    <span>Smart account</span>
                    <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      {isConnected && smartAccountAddress ? <AddressCopy value={smartAccountAddress} /> : <span className="mono">{isConnected ? '0x…' : '—'}</span>}
                      {isAccountDeployed && smartAccountAddress ? (
                        <Button size="sm" variant="secondary" icon="qr" onClick={openReceive}>
                          Receive
                        </Button>
                      ) : null}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span>Owner wallet</span>
                    <span className={'wallet-chip' + (isConnected ? ' mono' : '')}>
                      {isConnected ? <><WalletLogo id={detectInjectedWallet().id} size={16} /> <AddressCopy value={address} /></> : 'Not connected'}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span>Network</span>
                    <LiveNet extra={null} />
                  </div>
                  <div className="kv-row">
                    <span>Standard</span>
                    <span>ERC-4337 modular smart account</span>
                  </div>
                </div>
              </StaggerItem>
            </div>
          </div>
          </Stagger>
        </div>
      </div>
      <ReceiveModal
        open={receiveOpen}
        onClose={() => setReceiveOpen(false)}
        address={smartAccountAddress}
        chainConfig={chainConfig}
      />
      <ConfirmDialog
        id="dashboard-disconnect-dialog"
        open={disconnectOpen}
        tone="warn"
        title="Disconnect your wallet?"
        summary={`This ends the active session for ${address ? `${address.slice(0, 6)}…${address.slice(-4)}` : 'your wallet'} in this tab.`}
        steps={[
          'Decrypted Winternitz OTS keys are locked in memory for safety.',
          'Your on-chain smart account and funds are completely unaffected.',
          'Reconnect anytime — you will only need your passphrase when sending again.',
        ]}
        confirmLabel="Disconnect"
        cancelLabel="Stay connected"
        onConfirm={() => {
          setDisconnectOpen(false);
          disconnect();
        }}
        onCancel={() => setDisconnectOpen(false)}
      />
      {ReseedModals}
    </Layout>
  );
}
