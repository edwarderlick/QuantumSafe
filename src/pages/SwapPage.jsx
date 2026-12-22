import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { formatUnits } from 'viem';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { ActionReadyBanner, Alert, Badge, Button, Icon, PageHead, WotsBurnNote } from '../components/ui';
import SwapTokenPicker from '../components/SwapTokenPicker';
import TransactionTokenFlow from '../components/TransactionTokenFlow';
import ActionTxModal from '../components/ActionTxModal';
import ConfirmDialog from '../components/ConfirmDialog';
import PendingUserOpBanner from '../components/PendingUserOpBanner';
import { getPublicClient } from '../contracts/accountService';
import { fetchCustomTokenBalances, gasReserveWei, listWalletTokens, parseTokenAmount } from '../utils/tokens';
import { QWAP, QWAP_APPROVAL_ABI, isQwapSupportedChain, quoteQwapSwap, buildQwapSwapCalls, qwapToken } from '../utils/qwap';
import { mustCreateFirst } from '../utils/walletGates';
import { usesWots, validatorLabel } from '../utils/hybridValidator';
import { isCanceledByUser } from '../utils/userErrors';
import { useTxStages } from '../motion';

export default function SwapPage() {
  const wallet = useWallet(), navigate = useNavigate(), [params] = useSearchParams();
  const { activeChainId, smartAccountAddress, activeValidator, isAccountDeployed, isCorrectChain, isConnected, isActionLoading } = wallet;
  const supported = isQwapSupportedChain(activeChainId), scope = `${activeChainId}:${smartAccountAddress}`;
  const scopeRef = useRef(scope); scopeRef.current = scope;
  const [from, setFrom] = useState(params.get('from') || 'native'), [to, setTo] = useState(() => params.get('from')?.toLowerCase() === QWAP.usdc.toLowerCase() ? 'native' : QWAP.usdc);
  const [amount, setAmount] = useState(''), [slippage, setSlippage] = useState('100'), [customSlippage, setCustomSlippage] = useState('1');
  const [tokens, setTokens] = useState([]), [balancesLoading, setBalancesLoading] = useState(true), [tick, setTick] = useState(0);
  const [quoteState, setQuoteState] = useState(null), [quoteError, setQuoteError] = useState(''), [quoting, setQuoting] = useState(false);
  const [confirmation, setConfirmation] = useState(null), [modal, setModal] = useState({ open: false, status: 'idle' });
  const busy = modal.status === 'pending', stage = useTxStages(busy, 3, [1500, 4000]);
  const bps = slippage === 'custom' ? Math.round(Number(customSlippage) * 100) : Number(slippage);
  const assets = [{ address: 'native', symbol: 'QMS', decimals: 18, balance: wallet.smartAccountBalanceWei ?? 0n }, ...tokens];
  const input = assets.find((token) => token.address.toLowerCase() === from.toLowerCase());
  const output = assets.find((token) => token.address.toLowerCase() === to.toLowerCase());
  let amountWei = 0n;
  try { if (input && amount) amountWei = parseTokenAmount(amount, input.decimals); } catch { /* Invalid decimal input. */ }
  const reserve = wallet.useSponsoredSends ? 0n : gasReserveWei(usesWots(activeValidator));
  const balance = input?.balance ?? 0n;
  const max = from === 'native' ? (balance > reserve ? balance - reserve : 0n) : balance;
  const quoteKey = `${scope}:${from.toLowerCase()}:${to.toLowerCase()}:${amountWei}:${bps}`;
  const quote = quoteState?.key === quoteKey ? quoteState : null;
  const blockedKeys = usesWots(activeValidator) && (wallet.wotsLedgerDamaged || wallet.isLastKeyReserved || wallet.signaturesLeft <= 0);
  const validation = !supported ? 'Swaps are available on QMS Testnet only.' : !input || !output ? 'Choose two available assets.' : from.toLowerCase() === to.toLowerCase() ? 'Choose two different assets.' : amountWei <= 0n ? 'Enter an amount greater than zero.' : amountWei > max ? (from === 'native' ? 'Not enough balance. Leave some QMS for fees.' : `Not enough ${input.symbol} balance.`) : (wallet.smartAccountBalanceWei ?? 0n) < reserve ? 'Add some QMS to your smart account for fees.' : '';
  const ready = !validation && quote && !quoting && !quoteError && !blockedKeys && !wallet.pendingUserOp && isConnected && isCorrectChain && isAccountDeployed && !isActionLoading && !busy && !balancesLoading;

  useEffect(() => {
    if (!wallet.isAccountStateLoading && isConnected && mustCreateFirst(wallet)) navigate('/create-account', { replace: true });
  }, [wallet.isAccountStateLoading, isConnected, isAccountDeployed, wallet.isV2Account, wallet.needsMigration, wallet.isFactoryAccountDeployed, navigate]);
  useEffect(() => { setFrom(params.get('from') || 'native'); }, [params]);
  useEffect(() => { setConfirmation(null); setQuoteState(null); setModal({ open: false, status: 'idle' }); setAmount(''); }, [scope]);
  useEffect(() => {
    let alive = true;
    setBalancesLoading(true);
    setTokens(listWalletTokens(activeChainId, smartAccountAddress).map((token) => ({ ...token, balance: 0n })));
    if (!supported || !smartAccountAddress || !isAccountDeployed) { setBalancesLoading(false); return undefined; }
    fetchCustomTokenBalances(getPublicClient(activeChainId), activeChainId, smartAccountAddress).then((rows) => { if (alive) setTokens(rows); }).catch(() => { if (alive) setQuoteError('Balances could not be loaded. Refresh to try again.'); }).finally(() => { if (alive) setBalancesLoading(false); });
    return () => { alive = false; };
  }, [scope, supported, isAccountDeployed, wallet.lastTxHash]);
  useEffect(() => { const timer = setInterval(() => setTick((value) => value + 1), 20000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    let alive = true;
    setQuoteState(null); setQuoteError('');
    if (!supported || amountWei <= 0n || !input || !output || from.toLowerCase() === to.toLowerCase()) { setQuoting(false); return undefined; }
    setQuoting(true);
    const timer = setTimeout(async () => {
      try {
        const client = getPublicClient(activeChainId);
        const data = await quoteQwapSwap({ client, chainId: activeChainId, tokenIn: from, tokenOut: to, amountInWei: amountWei, slippageBps: bps, tokens });
        const allowance = from === 'native' || data.mode !== 'swap' || !smartAccountAddress ? 0n : await client.readContract({ address: input.address, abi: QWAP_APPROVAL_ABI, functionName: 'allowance', args: [smartAccountAddress, QWAP.router] });
        if (alive) setQuoteState({ ...data, allowance, key: quoteKey });
      } catch (error) { if (alive) setQuoteError(error.shortMessage || error.message); }
      finally { if (alive) setQuoting(false); }
    }, 350);
    return () => { alive = false; clearTimeout(timer); };
  }, [quoteKey, tick, supported, input?.address, output?.address]);

  const run = async () => {
    const saved = confirmation;
    if (!saved) return;
    setConfirmation(null);
    const actionScope = scopeRef.current;
    setModal({ open: true, status: 'pending' });
    try {
      if (saved.scope !== actionScope || saved.quote.key !== quoteKey || Date.now() - saved.quote.quotedAt > 30000) throw new Error('This quote has expired. Refresh the quote and review it again.');
      const calls = buildQwapSwapCalls({ smartAccountAddress, tokenIn: saved.from, tokenOut: saved.to, amountInWei: saved.quote.amountInWei,
        amountOutMin: saved.quote.amountOutMin, path: saved.quote.path, currentAllowance: saved.quote.allowance, chainId: activeChainId });
      const result = await wallet.executeAccountCallsAction({ calls });
      if (scopeRef.current === actionScope) { setModal({ open: true, status: 'success', result, tokens: [{ address: saved.from, symbol: saved.inputSymbol }, { address: saved.to, symbol: saved.outputSymbol }] }); setAmount(''); setTick((value) => value + 1); }
    } catch (error) {
      if (scopeRef.current === actionScope) setModal(isCanceledByUser(error) ? { open: false, status: 'idle' } : { open: true, status: 'error', error });
    }
  };
  const outputAmount = quote && output ? formatUnits(quote.amountOutWei, output.decimals) : '—';
  const minimum = quote && output ? `${formatUnits(quote.amountOutMin, output.decimals)} ${output.symbol}` : '—';
  const title = quote?.mode === 'wrap' ? 'Wrap QMS' : quote?.mode === 'unwrap' ? 'Unwrap WQMS' : 'Review swap';
  return <Layout><div className="page swap-page"><div className="container swap-container">
    <PageHead eyebrow="YOUR WALLET, MORE POSSIBILITIES" title="Swap" right={<span className="swap-network"><span className="swap-live-dot" />QMS Testnet</span>} /><ActionReadyBanner /><PendingUserOpBanner /><WotsBurnNote showMessages={false} />
    {!supported && <Alert tone="info">Swaps are available on QMS Testnet only.</Alert>}
    <section className="card swap-card">
      <div className="swap-card-heading"><div><h2>A fresh pair. A simple swap.</h2><p>Trade tokens or wrap QMS, all from your wallet.</p></div><Badge tone="violet"><Icon name="shield" size={14} />{validatorLabel(activeValidator)}</Badge></div>
      <div className="swap-pair">
        <div className="swap-asset swap-asset-pay">
          <div className="swap-asset-top"><label htmlFor="swap-from">You pay</label><span className="swap-asset-caption">From your wallet</span></div>
          <div className="swap-asset-main"><input className="swap-amount" aria-label="Swap amount" inputMode="decimal" value={amount} placeholder="0.00" disabled={busy} onChange={(event) => setAmount(event.target.value)} /><SwapTokenPicker id="swap-from" label="You pay" token={input} assets={assets} disabled={busy} onChange={setFrom} /></div>
          <div className="swap-asset-bottom"><span className="swap-balance" title={input ? formatUnits(balance, input.decimals) : ''}>Balance: {input ? formatUnits(balance, input.decimals) : '—'} {input?.symbol}</span><button type="button" className="swap-max" disabled={!input || busy || balancesLoading} onClick={() => setAmount(formatUnits(max, input.decimals))}>Max</button></div>
        </div>
        <button type="button" className="swap-flip" disabled={busy} aria-label="Flip swap direction" onClick={() => { setFrom(to); setTo(from); setAmount(''); }}><Icon name="swap" size={22} /></button>
        <div className={'swap-asset swap-asset-receive' + (quoting ? ' is-quoting' : '')}>
          <div className="swap-asset-top"><label htmlFor="swap-to">You receive</label><span className="swap-asset-caption">Estimated amount</span></div>
          <div className="swap-asset-main"><output className="swap-output" aria-live="polite" title={quote ? outputAmount : undefined}>{quoting ? <span className="swap-quote-loading">Quoting<span>…</span></span> : quote ? outputAmount : '0.00'}</output><SwapTokenPicker id="swap-to" label="You receive" token={output} assets={assets} disabled={busy} onChange={setTo} /></div>
          <div className="swap-asset-bottom"><span className="swap-balance" title={output ? formatUnits(output.balance ?? 0n, output.decimals) : ''}>Balance: {output ? formatUnits(output.balance ?? 0n, output.decimals) : '—'} {output?.symbol}</span><span className="swap-receive-label"><Icon name="wallet" size={14} />Your wallet</span></div>
        </div>
      </div>
      <div className="swap-preferences">
        <fieldset className="swap-slippage"><legend>Slippage tolerance</legend><div className="swap-slippage-options">{[['50', '0.5%'], ['100', '1%'], ['200', '2%'], ['custom', 'Custom']].map(([value, label]) => <button type="button" aria-pressed={slippage === value} key={value} onClick={() => setSlippage(value)} disabled={busy}>{label}</button>)}</div>{slippage === 'custom' && <label className="swap-custom-slippage">Custom % (0.1–10)<input className="input" type="number" min="0.1" max="10" step="0.1" value={customSlippage} disabled={busy} onChange={(event) => setCustomSlippage(event.target.value)} /></label>}</fieldset>
        <button type="button" className="swap-refresh" onClick={() => setTick((value) => value + 1)} disabled={quoting || busy}><Icon name="refresh" size={15} />Refresh quote</button>
      </div>
      {quote && <div className="swap-quote-summary">
        <div><span>Minimum received</span><strong>{minimum}</strong></div>
        <details className="swap-quote-details"><summary>Swap details<Icon name="chevron" size={14} /></summary><div className="swap-quote-expanded"><p><span>Rate</span><strong>{Number.isFinite(quote.rate) ? `1 ${input.symbol} ≈ ${quote.rate.toPrecision(6)} ${output.symbol}` : '—'}</strong></p><p><span>Route</span><strong>{quote.mode === 'swap' ? quote.path.map((address) => qwapToken(address, tokens).symbol).join(' → ') : `${input.symbol} → ${output.symbol}`}</strong></p><p><span>Rough price impact</span><strong>{quote.priceImpact == null ? 'Unavailable' : `${quote.priceImpact.toFixed(2)}%`}</strong></p></div></details>
      </div>}
      <div className="swap-signing-note"><Icon name="lock" size={15} /><span>{quote?.mode === 'wrap' || quote?.mode === 'unwrap' ? '1:1 Wrap / Unwrap · 0% fee' : quote && from !== 'native' && quote.allowance < amountWei ? 'Atomic approve + swap · 1 signature via QWAP Router' : '1 signature via QWAP Router'}{usesWots(activeValidator) ? ' · Uses 1 PQ leaf' : ''}</span></div>
      {(quoteError || (amount && validation)) && <Alert tone="warn">{quoteError || validation}</Alert>}
      <Button block size="lg" arrow className="swap-submit" disabled={!ready} onClick={() => setConfirmation({ scope, quote, from, to, inputSymbol: input.symbol, outputSymbol: output.symbol, minimum })}>{title}</Button>
      <footer className="swap-attribution"><span>Powered by <strong>QWAP</strong> · QMS Testnet</span><a className="link-btn" href="https://testnet.qwap.xyz/explore/pools" target="_blank" rel="noreferrer">Provide liquidity on QWAP <Icon name="external" size={13} /></a></footer>
    </section>
    <ConfirmDialog open={!!confirmation} id="swap-confirm" title={title} summary={confirmation ? `Pay ${formatUnits(confirmation.quote.amountInWei, input?.decimals ?? 18)} ${confirmation.inputSymbol}. Minimum received: ${confirmation.minimum}.` : ''} note="All calls execute atomically. If an approval is needed, it is for this exact input amount. Network fees still apply." confirmLabel="Confirm swap" onConfirm={run} onCancel={() => setConfirmation(null)} />
    <ActionTxModal open={modal.open} id="swap-transaction" status={modal.status} stage={stage} error={modal.error} onClose={() => setModal({ open: false, status: 'idle' })} pendingTitle="Confirming your swap" successTitle={modal.result?.activity?.title || 'Swap confirmed'} successVisual={<TransactionTokenFlow tokens={modal.tokens} direction />} txHash={modal.result?.txHash} userOpHash={modal.result?.userOpHash} steps={[{ label: 'Primary signature', sub: 'One signature for all calls' }, { label: 'Submitting', sub: 'Sending to QMS Testnet' }, { label: 'Confirming', sub: 'Waiting for the receipt' }]} />
  </div></div></Layout>;
}
