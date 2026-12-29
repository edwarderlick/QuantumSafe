import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatUnits } from 'viem';
import { Icon, LogoMark, Button, FundsWaitingBanner, MigrateAccountBanner } from './ui';
import { AnimatedNumber } from '../motion';
import { SwapTokenLogo } from './SwapTokenPicker';
import PendingUserOpBanner from './PendingUserOpBanner';
import { activityTitle, relativeTime } from '../utils/activityLog';
import { getExplorerAddressUrl } from '../contracts/addresses';
import { usesWots, validatorLabel } from '../utils/hybridValidator';

const short = value => value ? `${value.slice(0, 6)}…${value.slice(-4)}` : 'Not created yet';

export default function DashboardOverview({ wallet, tokens, loading, recentActivity, usdEstimate, mustCreate, main, onReceive }) {
  const navigate = useNavigate(), [copied, setCopied] = useState(false);
  const live = wallet.isConnected && !mustCreate, pq = usesWots(wallet.activeValidator);
  const symbol = wallet.nativeSymbol || wallet.chainConfig.symbol;
  const assets = [{ address: 'native', symbol, name: symbol, decimals: 18, balance: wallet.smartAccountBalanceWei ?? 0n }, ...tokens];
  const go = path => navigate(!wallet.isConnected ? '/connect-wallet' : mustCreate ? '/create-account' : path);
  const copy = async () => {
    if (!wallet.address) return wallet.openModal();
    try { await navigator.clipboard.writeText(wallet.address); setCopied(true); } catch { setCopied(false); }
  };
  return <div className="page overview-page"><div className="container">
    <MigrateAccountBanner hideIfNothingToMove /><FundsWaitingBanner /><PendingUserOpBanner />
    <section className="overview-hero">
      <div className="overview-portfolio"><div className="overview-watermark" aria-hidden="true"><LogoMark size={340} /></div>
        <span className="overview-caption">Smart account balance <span className={'overview-live ' + (live ? 'is-live' : '')}>{wallet.isAccountStateLoading ? 'Checking' : live ? 'Live' : 'Set up'}</span></span>
        <div className="overview-total"><AnimatedNumber value={wallet.isConnected ? Number(formatUnits(wallet.smartAccountBalanceWei ?? 0n, 18)) : 0} decimals={4} startOnView={false} /><span>{symbol}</span></div>
        <p className="overview-balance-note">{wallet.isConnected ? `Owner wallet: ${wallet.balance || 'Loading…'}` : 'Your tokens and account, together in one place.'}</p>
        <div className="overview-actions"><button onClick={() => go('/send-transfer')}><Icon name="send" size={18} />Send</button><button className="overview-action-plus" aria-label="Add funds to your smart account" onClick={() => live ? onReceive() : go('/create-account')}><Icon name="plus" size={22} /></button><button onClick={() => live ? onReceive() : go('/create-account')}><Icon name="download" size={18} />Receive</button></div>
        <div className="overview-shortcuts"><button onClick={() => go('/swap')}><Icon name="swap" size={16} />Swap</button><Link to="/bridge"><Icon name="chain" size={16} />Bridge</Link><button onClick={() => go('/send-transfer?mode=batch')}><Icon name="list" size={16} />Batch send</button></div>
      </div>
      <div className="overview-account-area"><div className="overview-account-pair">
        <button className="overview-owner-card" onClick={copy} aria-label={copied ? 'Owner address copied' : wallet.isConnected ? 'Copy owner wallet address' : 'Connect wallet'}><LogoMark size={25} /><span className="overview-card-watermark" aria-hidden="true"><LogoMark size={180} /></span><strong>{copied ? 'Address copied' : 'My wallet'}</strong><small>{wallet.isConnected ? short(wallet.address) : 'Connect to begin'}</small></button>
        <div className="overview-smart-card"><Icon name="shield" size={21} /><strong>Smart account</strong><small>{live ? short(wallet.smartAccountAddress) : 'Your next step'}</small>{live ? <a href={getExplorerAddressUrl(wallet.smartAccountAddress, wallet.activeChainId)} target="_blank" rel="noreferrer" aria-label="View smart account on explorer"><Icon name="external" size={17} /></a> : <button onClick={main.onClick} aria-label={main.cta}><Icon name="arrow" size={18} /></button>}</div>
      </div><div className="overview-protection"><span className="overview-protection-icon"><Icon name={pq && live ? 'key' : 'shield'} size={18} /></span><div><small>{live ? validatorLabel(wallet.activeValidator) : 'Get your account ready'}</small><strong>{live ? pq ? `${wallet.signaturesLeft} of 16 signatures available` : 'Classic signing is active' : wallet.isConnected ? 'Create your smart account' : 'Connect your wallet'}</strong></div><button onClick={() => go('/validator-switch')} aria-label="Set up account protection"><Icon name="arrow" size={17} /></button></div>
      {!live && <button className="overview-setup-link" onClick={main.onClick}>{main.cta}<Icon name="arrow" size={14} /></button>}
      </div>
    </section>
    <div className="overview-content"><section aria-labelledby="overview-assets-title"><div className="overview-section-head"><h2 id="overview-assets-title">Your assets</h2><Link to="/dashboard?details=1">Manage tokens <Icon name="arrow" size={12} /></Link></div>
      <div className="overview-assets">{assets.map(asset => {
        const value = formatUnits(asset.balance ?? 0n, asset.decimals);
        return <article className="overview-asset" key={asset.address}><div className="overview-asset-heading"><SwapTokenLogo token={asset} /><div><strong>{asset.name || asset.symbol}</strong><small>{asset.symbol}</small></div><button aria-label={`Send ${asset.symbol}`} onClick={() => go('/send-transfer' + (asset.address === 'native' ? '' : '?token=' + asset.address))}><Icon name="arrow" size={14} /></button></div><div className="overview-asset-amount" title={value}><span>{loading && asset.address !== 'native' ? '…' : Number(value).toLocaleString('en-US', { maximumFractionDigits: asset.decimals > 6 ? 6 : asset.decimals })}</span><small>{asset.symbol}</small></div><div className="overview-asset-footer"><span>{usdEstimate(asset.balance, asset.decimals, asset.address) || (asset.address === 'native' ? wallet.chainConfig.name : 'Token balance')}</span><button onClick={() => go('/swap' + (asset.address === 'native' ? '' : '?from=' + asset.address))}>Swap<Icon name="swap" size={12} /></button></div></article>;
      })}</div>
      {!wallet.isConnected && <div className="overview-connect-note"><Icon name="wallet" size={16} /><span>Connect to see your balances.</span><Button size="sm" onClick={wallet.openModal}>Connect wallet</Button></div>}
    </section><section className="overview-activity" aria-labelledby="overview-activity-title"><div className="overview-section-head"><h2 id="overview-activity-title">Recent activity</h2><Link to="/history">All activity <Icon name="external" size={12} /></Link></div><div className="overview-activity-list">
      {recentActivity.length ? recentActivity.map((item, i) => <Link to="/history" className="overview-activity-row" key={item.id || item.txHash || i}><span className={'overview-activity-icon type-' + item.type}><Icon name={item.type === 'send' ? 'send' : item.type === 'deposit' ? 'download' : item.type === 'swap' ? 'swap' : item.type === 'batch' ? 'list' : 'shield'} size={18} /></span><div><strong>{activityTitle(item, symbol)}</strong><small>{relativeTime(item.ts)}{item.success === false ? ' · Reverted' : ''}</small></div>{item.amount && <span className="overview-activity-amount">{item.amount} {item.symbol || symbol}</span>}<Icon name="chevron" size={13} /></Link>) : <div className="overview-activity-empty"><Icon name="clock" size={25} /><h3>Your story starts here.</h3><p>{live ? 'Your sends, swaps and deposits will appear here. Open Activity to sync on-chain transactions.' : 'Create your account, add test tokens and make your first transfer.'}</p><button onClick={() => live ? navigate('/history') : main.onClick()}>{live ? 'Open activity' : main.cta}<Icon name="arrow" size={14} /></button></div>}
    </div><p className="overview-safety"><Icon name="shield" size={13} />Review the details before approving any transaction.</p></section></div>
  </div></div>;
}
