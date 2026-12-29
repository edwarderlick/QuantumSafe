import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatUnits } from 'viem';
import { useWallet } from '../context/WalletContext';
import { getPublicClient } from '../contracts/accountService';
import { fetchCustomTokenBalances, listWalletTokens, parseTokenAmount } from '../utils/tokens';
import { fetchQwapUsdPrices } from '../utils/qwap';
import { PremiumBalanceRow, PremiumIcon, PremiumPicker, PremiumSurface } from './PremiumSurface';

const chains = { Base: { color: '#0052ff', letter: 'B' }, Arbitrum: { color: '#12aaff', letter: 'A' }, Polygon: { color: '#7b4bd6', letter: 'P' }, Ethereum: { color: '#627eea', letter: 'E' } };
const number = (amount, decimals) => Number(formatUnits(amount ?? 0n, decimals)).toLocaleString('en-US', { maximumFractionDigits: 6 });
const NetworkMark = ({ chain }) => <div className="net-ic" style={{ width: 52, height: 52, background: chain === 'QMS' ? '#e81899' : chains[chain].color }}><b style={{ fontFamily: 'var(--display)', fontSize: 20 }}>{chain === 'QMS' ? 'Q' : chains[chain].letter}</b></div>;

function BridgeAnimation({ open, chain, onClose }) {
  const dialog = useRef(null), [stage, setStage] = useState(0);
  useEffect(() => {
    if (!open) return undefined;
    dialog.current?.showModal();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setStage(2); return undefined; }
    setStage(0);
    const first = setTimeout(() => setStage(1), 600), second = setTimeout(() => setStage(2), 1500);
    return () => { clearTimeout(first); clearTimeout(second); };
  }, [open]);
  if (!open) return null;
  return <dialog ref={dialog} className="modal bg-flight premium-demo-dialog" aria-label="Bridge animation preview" onCancel={onClose}><div className="bgf"><div className="eta">Animation preview</div><h3>{stage === 2 ? 'Route animation complete' : 'Moving between networks'}</h3><p className="fs">QMS Testnet → {chain}</p><div className="trk"><div className="ln l1" style={{ width: stage ? 'calc(50% - 18px)' : 0, transition: 'width .6s ease' }} /><div className="ln l2" style={{ width: stage === 2 ? 'calc(50% - 18px)' : 0, transition: 'width .9s ease' }} /><div className="seal s1"><span className="premium-demo-seal">✓</span></div><div className="seal s2"><span className="premium-demo-seal">{stage ? '✓' : '·'}</span></div><div className="seal s3 show"><span className="premium-demo-seal">{stage === 2 ? '✓' : '·'}</span></div></div><div className="fl-labels"><span>From QMS Testnet</span><span>To {chain}</span></div><p className="premium-demo-note">Demo animation only. No funds move, and no transaction is signed or submitted.</p><div className="foot show"><button onClick={onClose}>Back to bridge</button></div></div></dialog>;
}

export default function PrototypeBridgePanel() {
  const wallet = useWallet(), navigate = useNavigate();
  const [chain, setChain] = useState('Base'), [tokenId, setTokenId] = useState('native'), [amount, setAmount] = useState('');
  const [tokens, setTokens] = useState([]), [prices, setPrices] = useState({}), [error, setError] = useState(''), [percent, setPercent] = useState(null), [showNetworks, setShowNetworks] = useState(false), [animation, setAnimation] = useState(false);
  const destination = useRef(null), choices = useRef(null);
  useEffect(() => {
    let alive = true;
    setAmount(''); setError(''); setTokenId('native'); setTokens(listWalletTokens(wallet.activeChainId, wallet.smartAccountAddress).map(token => ({ ...token, balance: 0n }))); setPrices({});
    const client = getPublicClient(wallet.activeChainId);
    fetchQwapUsdPrices(client, wallet.activeChainId).then(values => { if (alive) setPrices(values); }).catch(() => {});
    if (wallet.isAccountDeployed && wallet.smartAccountAddress) fetchCustomTokenBalances(client, wallet.activeChainId, wallet.smartAccountAddress).then(rows => { if (alive) setTokens(rows); }).catch(() => { if (alive) setError('Token balances could not be loaded. Refresh to try again.'); });
    return () => { alive = false; };
  }, [wallet.activeChainId, wallet.smartAccountAddress, wallet.isAccountDeployed, wallet.lastTxHash]);
  useEffect(() => { if (showNetworks) choices.current?.querySelector('button')?.focus(); }, [showNetworks]);
  const assets = [{ address: 'native', symbol: wallet.nativeSymbol || 'QMS', name: wallet.nativeSymbol || 'QMS', decimals: 18, balance: wallet.smartAccountBalanceWei ?? 0n }, ...tokens];
  const token = assets.find(asset => asset.address.toLowerCase() === tokenId.toLowerCase()) || assets[0];
  let amountWei = 0n, invalidAmount = false;
  try { if (amount) amountWei = parseTokenAmount(amount, token.decimals); } catch { invalidAmount = true; }
  const validPreview = !invalidAmount && amountWei > 0n && amountWei <= token.balance;
  const usd = Number(formatUnits(amountWei, token.decimals)) * prices[token.address.toLowerCase()];
  const closeNetworks = () => { setShowNetworks(false); destination.current?.focus(); };
  const review = () => {
    if (!wallet.isConnected) { wallet.openModal(); return; }
    if (!wallet.isAccountDeployed) { navigate('/create-account'); return; }
    if (invalidAmount || amountWei <= 0n) { setError('Enter an amount greater than zero.'); return; }
    if (amountWei > token.balance) { setError('Amount is more than your balance.'); return; }
    setError(`A live bridge route to ${chain} is not configured yet. Nothing was signed or sent.`);
  };
  return <PremiumSurface><div className="page"><div className="page-head"><div><h1 className="title">Bridge</h1><p className="sub">Move tokens from QMS Testnet to another network.</p></div><div className="seg"><button onClick={() => navigate('/swap')}>Swap</button><button className="on">Bridge</button></div></div><div className="form-grid"><section className="card pad bridge-stage">
    <div className="route"><button className="net" type="button" disabled><NetworkMark chain="QMS" /><div><small>From</small><b>{wallet.chainConfig.name}</b><small>Chain {wallet.activeChainId}</small></div></button><div className="flight" aria-hidden="true"><svg viewBox="0 0 200 108" preserveAspectRatio="none"><path d="M10 70 C 60 18, 140 18, 190 70" fill="none" stroke="#e4d6ca" strokeWidth="3" /><path d="M10 70 C 60 18, 140 18, 190 70" fill="none" stroke="#e81899" strokeWidth="2.6" strokeDasharray="7 9"><animate attributeName="stroke-dashoffset" from="64" to="0" dur="1.6s" repeatCount="indefinite" /></path><circle r="8" fill="#e81899" stroke="#fff" strokeWidth="2"><animateMotion dur="2s" repeatCount="indefinite" path="M10 70 C 60 18, 140 18, 190 70" /></circle></svg></div><button ref={destination} className="net on" type="button" aria-haspopup="dialog" aria-expanded={showNetworks} onClick={() => setShowNetworks(true)}><NetworkMark chain={chain} /><div><small>To</small><b>{chain}</b><small>Choose network</small></div></button></div>
    <div className="amt"><div className="r1"><span>You send</span><span>Balance <b>{number(token.balance, token.decimals)}</b> <button className="max" onClick={() => { setAmount(formatUnits(token.balance, token.decimals)); setPercent(100); setError(''); }}>Max</button></span></div><div className="r2"><PremiumPicker token={token} assets={assets} label="Bridge token" onChange={id => { setTokenId(id); setAmount(''); setPercent(null); setError(''); }} /><input inputMode="decimal" aria-label="Amount to bridge" placeholder="0.00" value={amount} onChange={event => { setAmount(event.target.value); setPercent(null); setError(''); }} /></div><div className="usd">{Number.isFinite(usd) ? `≈ $${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ' '}</div></div><div className="qchips">{[25, 50, 75, 100].map(value => <button key={value} className={percent === value ? 'on' : ''} aria-pressed={percent === value} onClick={() => { setPercent(value); setAmount(formatUnits(token.balance * BigInt(value) / 100n, token.decimals)); setError(''); }}>{value === 100 ? 'Max' : `${value}%`}</button>)}</div>
    <div className="recv-line"><span className="sub">You receive on {chain}</span><strong>{amountWei > 0n ? '—' : '0.00'} {token.symbol}</strong></div><div className="br-meta"><div><small>Bridge fee</small><b>—</b></div><div><small>Estimated time</small><b>—</b></div><div><small>Keys after this</small><b>—</b></div></div>{error && <div className="premium-error" role="alert">{error}</div>}<button className="btn primary block" onClick={review}>Review bridge</button><p className="note" style={{ marginTop: 10 }}>Bridge routes are not live yet. No transfer can be submitted from this screen.</p><details className="premium-preview-disclosure"><summary>Preview the bridge animation</summary><button onClick={() => setAnimation(true)}>Play animation · demo</button></details>
    </section><aside><section className="card pad"><h3>Balance after</h3><p className="note">What leaves this wallet on QMS Testnet.</p><div className="preview" aria-live="polite">{validPreview ? <><PremiumBalanceRow token={token} before={token.balance} after={token.balance - amountWei} /><div className="live-row"><span>Arriving on {chain}</span><b>Quote unavailable</b></div><p className="premium-form-note">Amount preview only · a live route and fees are still required.</p></> : 'Enter an amount to preview.'}</div></section><section className="card pad" style={{ marginTop: 14 }}><div className="h-row"><h3>Recent bridges</h3></div><div className="empty-state"><div className="blob"><PremiumIcon name="bridge" size={26} /></div>No bridges yet. Your first one will land here.</div></section></aside></div></div>
    {showNetworks && <div className="picker show premium-network-sheet" role="dialog" aria-modal="true" aria-label="Destination network" onClick={event => event.target === event.currentTarget && closeNetworks()} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); closeNetworks(); } if (event.key === 'Tab') { const buttons = [...choices.current.querySelectorAll('button')]; if (event.shiftKey && event.target === buttons[0]) { event.preventDefault(); buttons.at(-1)?.focus(); } else if (!event.shiftKey && event.target === buttons.at(-1)) { event.preventDefault(); buttons[0]?.focus(); } } }}><div className="sheet" ref={choices}><div className="premium-picker-heading"><div className="ph">Destination network</div><button aria-label="Close network picker" onClick={closeNetworks}>×</button></div><div className="net-pop">{Object.keys(chains).map(name => <button key={name} className={chain === name ? 'on' : ''} onClick={() => { setChain(name); setError(''); closeNetworks(); }}><NetworkMark chain={name} /><div><b>{name}</b><small>Coming soon</small></div></button>)}</div></div></div>}
    <BridgeAnimation open={animation} chain={chain} onClose={() => setAnimation(false)} />
  </PremiumSurface>;
}
