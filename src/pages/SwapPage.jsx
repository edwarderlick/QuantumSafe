import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { formatUnits } from 'viem';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { ActionReadyBanner, Alert, WotsBurnNote } from '../components/ui';
import TransactionTokenFlow from '../components/TransactionTokenFlow';
import ActionTxModal from '../components/ActionTxModal';
import PremiumSwapReview from '../components/PremiumSwapReview';
import PrototypeSwapPanel from '../components/PrototypeSwapPanel';
import PendingUserOpBanner from '../components/PendingUserOpBanner';
import { getPublicClient } from '../contracts/accountService';
import { fetchCustomTokenBalances, gasReserveWei, listWalletTokens, parseTokenAmount } from '../utils/tokens';
import { QWAP, QWAP_APPROVAL_ABI, isQwapSupportedChain, quoteQwapSwap, buildQwapSwapCalls, qwapToken } from '../utils/qwap';
import { mustCreateFirst } from '../utils/walletGates';
import { usesWots } from '../utils/hybridValidator';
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
  return <Layout>
    <PendingUserOpBanner />{!supported && <div className="proto-notice warn"><div className="proto-notice-copy"><b>Swaps are available on QMS Testnet only</b><span>Switch to QMS Testnet to trade on QWAP.</span></div></div>}
    <PrototypeSwapPanel wallet={wallet} assets={assets} input={input} output={output} from={from} to={to} amount={amount} amountWei={amountWei} max={max} quote={quote} quoting={quoting} quoteError={quoteError} validation={validation} ready={ready} busy={busy} balancesLoading={balancesLoading} blockedKeys={blockedKeys} slippage={slippage} customSlippage={customSlippage} setCustomSlippage={setCustomSlippage} setSlippage={setSlippage} onFrom={setFrom} onTo={setTo} onAmount={setAmount} onFlip={() => { setFrom(to); setTo(from); setAmount(''); }} onRefresh={() => setTick(value => value + 1)} onReview={() => setConfirmation({ scope, quote, from, to, inputSymbol: input.symbol, outputSymbol: output.symbol, minimum })} title={title} />
    <PremiumSwapReview open={!!confirmation} wallet={wallet} saved={confirmation} input={input} output={output} title={title} onConfirm={run} onCancel={() => setConfirmation(null)} />
    <ActionTxModal open={modal.open} id="swap-transaction" status={modal.status} stage={stage} error={modal.error} onClose={() => setModal({ open: false, status: 'idle' })} pendingTitle="Confirming your swap" successTitle={modal.result?.activity?.title || 'Swap confirmed'} successVisual={<TransactionTokenFlow tokens={modal.tokens} direction />} txHash={modal.result?.txHash} userOpHash={modal.result?.userOpHash} steps={[{ label: 'Primary signature', sub: 'One signature for all calls' }, { label: 'Submitting', sub: 'Sending to QMS Testnet' }, { label: 'Confirming', sub: 'Waiting for the receipt' }]} />
  </Layout>;
}
