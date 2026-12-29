import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatUnits } from 'viem';
import { PremiumBalanceRow, PremiumIcon, PremiumPicker, PremiumSurface } from './PremiumSurface';
import { activityTitle, loadActivity, relativeTime } from '../utils/activityLog';
import { fetchQwapUsdPrices } from '../utils/qwap';
import { getPublicClient } from '../contracts/accountService';
import { usesWots } from '../utils/hybridValidator';

const num = (amount, decimals, digits = 6) => Number(formatUnits(amount ?? 0n, decimals)).toLocaleString('en-US', { maximumFractionDigits: digits });

function QuoteChart({ quote, pair }) {
  const [range, setRange] = useState('1W'), [record, setRecord] = useState({ pair, points: [] });
  useEffect(() => {
    if (!Number.isFinite(quote?.rate) || quote.rate <= 0) return;
    setRecord(previous => {
      const points = previous.pair === pair ? previous.points : [];
      if (points.at(-1)?.time === quote.quotedAt) return previous;
      return { pair, points: [...points, { time: quote.quotedAt, rate: quote.rate }].slice(-60) };
    });
  }, [quote?.quotedAt, quote?.rate, pair]);
  const points = record.pair === pair ? record.points : [];
  const max = Math.max(...points.map(point => point.rate)), min = Math.min(...points.map(point => point.rate));
  const xy = points.map((point, index) => [points.length === 1 ? 260 : 8 + index * 504 / (points.length - 1), max === min ? 70 : 124 - (point.rate - min) / (max - min) * 96]);
  const d = xy.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return <div className="card chart-card" style={{ marginBottom: 14, boxShadow: 'none' }}><div className="h-row"><h3>{pair}</h3><div className="ranges">{['1D', '1W', '1M', '1Y'].map(value => <button key={value} className={range === value ? 'on' : ''} onClick={() => setRange(value)}>{value}</button>)}</div></div>{points.length ? <svg className="chart-svg" viewBox="0 0 520 140" preserveAspectRatio="none" role="img" aria-label="Live quotes recorded during this session"><defs><linearGradient id="live-quote-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e81899" stopOpacity=".18" /><stop offset="1" stopColor="#e81899" stopOpacity="0" /></linearGradient></defs>{points.length > 1 && <><path d={`${d} L512 140 L8 140 Z`} fill="url(#live-quote-fill)" /><path d={d} fill="none" stroke="#e81899" strokeWidth="2" /></>}<circle cx={xy.at(-1)[0]} cy={xy.at(-1)[1]} r="4" fill="#171417" stroke="#fff" strokeWidth="2" /></svg> : <div className="premium-rate-empty">Enter an amount to see a live QWAP quote.</div>}<div className="premium-rate-caption">{points.length ? 'Live quotes · this session' : 'Live rates appear after a quote. No simulated price history.'}</div></div>;
}

export default function PrototypeSwapPanel({ wallet, assets, input, output, from, to, amount, amountWei, max, quote, quoting, quoteError, validation, ready, busy, balancesLoading, blockedKeys, slippage, customSlippage, setCustomSlippage, setSlippage, onFrom, onTo, onAmount, onFlip, onRefresh, onReview, title }) {
  const navigate = useNavigate();
  const [prices, setPrices] = useState({});
  useEffect(() => {
    let alive = true;
    fetchQwapUsdPrices(getPublicClient(wallet.activeChainId), wallet.activeChainId).then(values => { if (alive) setPrices(values); }).catch(() => { if (alive) setPrices({}); });
    return () => { alive = false; };
  }, [wallet.activeChainId]);
  const recent = useMemo(() => loadActivity(wallet.address, wallet.smartAccountAddress, wallet.activeChainId).filter(item => ['swap', 'wrap', 'unwrap'].includes(item.type)).slice(0, 3), [wallet.address, wallet.smartAccountAddress, wallet.activeChainId, wallet.lastTxHash]);
  const dollars = (value, token) => {
    if (!token || value == null || !Number.isFinite(prices[token.address.toLowerCase()])) return ' ';
    const usd = Number(formatUnits(value, token.decimals)) * prices[token.address.toLowerCase()];
    return Number.isFinite(usd) ? `≈ $${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ' ';
  };
  const hasPreview = !!(quote && input && output && amountWei > 0n && amountWei <= (input.balance ?? 0n));
  return <PremiumSurface><div className="page"><div className="page-head"><div><h1 className="title">Swap</h1><p className="sub">Trade tokens in one signature on QMS Testnet.</p></div><div className="seg"><button className="on">Swap</button><button onClick={() => navigate('/bridge')}>Bridge</button></div></div>
    <div className="form-grid"><section className="card pad">
      <QuoteChart quote={quote} pair={`${input?.symbol || 'QMS'} / ${output?.symbol || 'USDC'}`} />
      <div className="swap-eq"><div className="amt"><div className="r1"><span>You pay</span><span>Balance <b>{input ? num(input.balance, input.decimals) : '—'}</b> <button className="max" disabled={!input || busy || balancesLoading} onClick={() => onAmount(formatUnits(max, input.decimals))}>Max</button></span></div><div className="r2"><PremiumPicker token={input} assets={assets} label="You pay" exclude={to} disabled={busy} onChange={onFrom} /><input aria-label="Amount to swap" inputMode="decimal" placeholder="0.00" value={amount} disabled={busy} onChange={event => onAmount(event.target.value)} /></div><div className="usd">{dollars(amountWei, input)}</div></div>
        <button className="flip" aria-label="Switch tokens" title="Switch tokens" disabled={busy} onClick={onFlip}><PremiumIcon name="swap" /></button>
        <div className="amt"><div className="r1"><span>You receive</span><span>Balance <b>{output ? num(output.balance, output.decimals) : '—'}</b></span></div><div className="r2"><PremiumPicker token={output} assets={assets} label="You receive" exclude={from} disabled={busy} onChange={onTo} /><input readOnly aria-label="Estimated amount received" placeholder="0.00" value={quoting ? 'Quoting…' : quote && output ? num(quote.amountOutWei, output.decimals) : ''} title={quote && output ? formatUnits(quote.amountOutWei, output.decimals) : undefined} /></div><div className="usd">{dollars(quote?.amountOutWei, output)}</div></div></div>
      <div className="rate"><span>Exchange rate</span><b>{quote && Number.isFinite(quote.rate) ? `1 ${input.symbol} = ${quote.rate.toPrecision(6)} ${output.symbol}` : '—'}</b></div>
      <details className="quote"><summary>Fee and slippage</summary><div className="drow"><span>Route</span><b>{quote?.mode === 'wrap' ? 'Wrap QMS · 1:1' : quote?.mode === 'unwrap' ? 'Unwrap WQMS · 1:1' : 'QWAP'}</b></div><div className="drow"><span>Price impact</span><b>{quote?.priceImpact == null ? '—' : `${quote.priceImpact.toFixed(2)}%`}</b></div><div className="drow"><span>Minimum received</span><b title={quote && output ? formatUnits(quote.amountOutMin, output.decimals) : ''}>{quote && output ? `${num(quote.amountOutMin, output.decimals)} ${output.symbol}` : '—'}</b></div><div className="premium-slippage"><span>Slippage</span>{[['50', '0.5%'], ['100', '1%'], ['200', '2%'], ['custom', 'Custom']].map(([value, label]) => <button key={value} className={slippage === value ? 'on' : ''} aria-pressed={slippage === value} disabled={busy} onClick={() => setSlippage(value)}>{label}</button>)}{slippage === 'custom' && <input aria-label="Custom slippage percent" type="number" min="0.1" max="10" step="0.1" disabled={busy} value={customSlippage} onChange={event => setCustomSlippage(event.target.value)} />}</div><button className="premium-status" disabled={quoting || busy} onClick={onRefresh}>↻ Refresh quote</button></details>
      {(quoteError || (amount && validation)) && <div className="premium-error" role="alert">{quoteError || validation}</div>}
      {blockedKeys && <div className="premium-error" role="alert">Open Security to repair your signing ledger or start a new key batch before swapping.</div>}
      <button className="btn primary block" style={{ marginTop: 12 }} disabled={!ready} onClick={onReview}>{quoting ? 'Getting quote…' : title}</button><p className="premium-form-note">{usesWots(wallet.activeValidator) ? 'Uses one PQ signature. ' : ''}{quote && from !== 'native' && quote.allowance < amountWei ? 'Exact approval and swap execute together. ' : ''}Network fees apply. <button onClick={() => navigate('/settings')}>Account settings ↗</button></p>
    </section><aside><section className="card pad"><h3>Balance after</h3><p className="note">Outgoing and incoming tokens in one preview.</p><div className="preview" aria-live="polite">{hasPreview ? <><PremiumBalanceRow token={input} before={input.balance ?? 0n} after={(input.balance ?? 0n) - amountWei} /><PremiumBalanceRow token={output} before={output.balance ?? 0n} after={(output.balance ?? 0n) + quote.amountOutMin} label="Minimum received · before network fees" /></> : 'Choose an amount to preview your new balances.'}</div></section><section className="card pad" style={{ marginTop: 14 }}><div className="h-row premium-recent-link"><h3>Recent swaps</h3><Link to="/history">View all ↗</Link></div>{recent.length ? recent.map((item, index) => <Link className="act-item" key={item.id || index} to="/history"><span className="a-ic swap"><PremiumIcon name="swap" /></span><span className="t"><b>{activityTitle(item, wallet.nativeSymbol)}</b><small>QWAP · {relativeTime(item.ts)}</small></span><span className="v">{item.amount ? `${item.amount} ${item.symbol || ''}` : '↗'}</span></Link>) : <div className="premium-recent-empty">No swaps yet.</div>}</section></aside></div>
  </div></PremiumSurface>;
}
