import { mustCreateFirst } from '../utils/walletGates.js';
import BatchTransferForm from '../components/BatchTransferForm';
import SwapTokenPicker from '../components/SwapTokenPicker';
import TransactionTokenFlow from '../components/TransactionTokenFlow';
import { sessionEligibility, activeSpendingKeys } from '../utils/sessionKeys';
import SpendingKeySelector from '../components/SpendingKeySelector';
import { usesWots, validatorLabel } from '../utils/hybridValidator.js';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { isAddress, getAddress, formatUnits, parseEther } from 'viem';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { getExplorerTxUrl } from '../contracts/addresses';
import { Alert, Badge, Button, CopyButton, Icon, SetupStepper, FaucetLink, shortHash, ActionReadyBanner, AddressCopy, ErrorDetails, actionBusyLabel, formatBalance, MigrateAccountBanner, FundsWaitingBanner, WotsBurnNote, WotsRotationPrompt } from '../components/ui';
import { humanizeUserError, isCanceledByUser } from '../utils/userErrors';
import TxModal from '../components/TxModal';
import PendingUserOpBanner from '../components/PendingUserOpBanner';
import { useReseedFlow } from '../components/ReseedFlow';
import { AnimatedNumber, Stagger, StaggerItem, useTxStages } from '../motion';
import { PageAura } from '../components/Atmosphere';
import { AnimatePresence, motion } from 'framer-motion';
import { getPublicClient } from '../contracts/accountService';
import {
  NATIVE_ASSET_ID,
  fetchCustomTokenBalances,
  formatExactAmount,
  formatTokenAmount,
  parseTokenAmount,
} from '../utils/tokens';
import { addContact, findContactByAddress, findLookalikeContact, listContacts } from '../utils/addressBook';

export default function SendTransferPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const wallet = useWallet();
  const {
    isConnected,
    openModal,
    balance,
    activeValidator,
    gasEstimates,
    signaturesLeft,
    keyBatch,
    isKeyLowWarning,
    isLastKeyReserved,
    reseedKeyAction,
    smartAccountBalance,
    rawSmartAccountBalance,
    depositAction,
    isAccountDeployed,
    isV2Account,
    isCorrectChain,
    stuckFallback,
    chainConfig,
    nativeSymbol,
    contractAddresses,
    activeChainId,
    nextSetupPath,
    needsMigration,
    isFactoryAccountDeployed,
    isAccountStateLoading,
    useSponsoredSends: isPaymasterSponsored,
  } = wallet;
  const symbol = nativeSymbol || chainConfig.symbol;

  const [recipient, setRecipient] = useState('');
  const [sendMode, setSendMode] = useState('single');
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchRefresh, setBatchRefresh] = useState(0);
  const [useSession, setUseSession] = useState(false);
  const [sessionChoice, setSessionChoice] = useState('');
  const [sessionNow, setSessionNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => { const timer = setInterval(() => setSessionNow(Math.floor(Date.now() / 1000)), 1000); return () => clearInterval(timer); }, []);
  const [amount, setAmount] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null); // { title, msg, txHash }
  const [receipt, setReceipt] = useState(null);
  const [depositing, setDepositing] = useState(false);
  const [depositingAmt, setDepositingAmt] = useState('');
  const [customDeposit, setCustomDeposit] = useState('');
  const [depositMsg, setDepositMsg] = useState(null);
  const [modalError, setModalError] = useState(null); // same error, shown in the tx modal until dismissed
  const [assetId, setAssetId] = useState(NATIVE_ASSET_ID);
  useEffect(() => { setUseSession(false); setSessionChoice(''); }, [wallet.smartAccountAddress, activeChainId, assetId, sendMode]);
  const [tokenRows, setTokenRows] = useState([]);
  const [tokensReady, setTokensReady] = useState(false);
  const [contacts, setContacts] = useState(() => listContacts(wallet.smartAccountAddress));
  const [saveName, setSaveName] = useState('');
  const [saveMsg, setSaveMsg] = useState(null);

  useEffect(() => {
    setContacts(listContacts(wallet.smartAccountAddress));
    setSaveMsg(null);
    setSaveName('');
    setAssetId(NATIVE_ASSET_ID);
  }, [wallet.smartAccountAddress, activeChainId]);

  const isPq = usesWots(activeValidator) && !(sendMode === 'single' && useSession);
  const currentGasInfo = isPq ? gasEstimates.pq : gasEstimates.ecdsa;
  const isPaymasterActive = !!isPaymasterSponsored;
  const innerFeeLabel = isPaymasterActive ? 'Sponsored (allowlisted)' : 'Smart account pays';
  const txStage = useTxStages(sending, 3, [1300, 3000]);
  const txSteps = [
    { label: useSession ? 'Signing with session key' : isPq ? `Signing with ${validatorLabel(activeValidator)}` : 'Signing in your wallet', sub: useSession ? 'Scoped native transfer; no PQ leaf consumed' : isPq ? 'One-time hash-based key, generated on this device' : 'Approve the UserOp in your wallet' },
    { label: 'Submitting UserOp', sub: 'handleOps to the EntryPoint' },
    { label: `Confirming on ${chainConfig.shortName}`, sub: 'Waiting for the block to include it' },
  ];
  const currentBalance = rawSmartAccountBalance || 0;

  useEffect(() => {
    if (isAccountStateLoading) return;
    if (
      isConnected &&
      isCorrectChain &&
      (mustCreateFirst({ isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed }))
    ) {
      navigate(nextSetupPath || '/create-account', { replace: true });
    }
  }, [
    isConnected,
    isCorrectChain,
    isAccountDeployed,
    isV2Account,
    needsMigration,
    isFactoryAccountDeployed,
    isAccountStateLoading,
    navigate,
    nextSetupPath,
  ]);

  useEffect(() => {
    setError(null);
    setReceipt(null);
    setModalError(null);
    setDepositMsg(null);
    setSaveMsg(null);
  }, [activeChainId]);

  useEffect(() => {
    const t = searchParams.get('token');
    if (t && isAddress(t, { strict: false })) setAssetId(getAddress(t));
    else setAssetId(NATIVE_ASSET_ID);
  }, [searchParams, activeChainId]);

  useEffect(() => {
    let alive = true;
    setTokensReady(false);
    if (!wallet.smartAccountAddress || !isAccountDeployed) {
      setTokenRows([]);
      setTokensReady(true);
      return undefined;
    }
    fetchCustomTokenBalances(getPublicClient(activeChainId), activeChainId, wallet.smartAccountAddress)
      .then((rows) => {
        if (!alive) return;
        setTokenRows(rows);
        setTokensReady(true);
      })
      .catch(() => {
        if (!alive) return;
        setTokenRows([]);
        setTokensReady(true);
      });
    return () => {
      alive = false;
    };
  }, [activeChainId, wallet.smartAccountAddress, isAccountDeployed, receipt, batchRefresh]);

  useEffect(() => {
    if (!tokensReady) return;
    if (!assetId || assetId === NATIVE_ASSET_ID) return;
    const key = String(assetId).toLowerCase();
    const found = tokenRows.some((t) => String(t.address).toLowerCase() === key);
    if (found) return;
    setAssetId(NATIVE_ASSET_ID);
    setAmount('');
    if (searchParams.get('token')) {
      setSearchParams({}, { replace: true });
    }
  }, [tokensReady, tokenRows, assetId, searchParams, setSearchParams]);

  const selectedToken = useMemo(() => {
    if (!assetId || assetId === NATIVE_ASSET_ID) return null;
    const key = String(assetId).toLowerCase();
    return tokenRows.find((t) => String(t.address).toLowerCase() === key) || null;
  }, [assetId, tokenRows]);
  const isErc20 = !!selectedToken;
  const ticker = isErc20 ? selectedToken.symbol : symbol;
  const tokenDecimals = isErc20 ? Number(selectedToken.decimals) : 18;
  const tokenBalanceWei = selectedToken?.balance || 0n;

  const recTrim = recipient.trim();
  const recValid = recTrim ? isAddress(recTrim, { strict: false }) : null;
  const savedContact = recValid ? findContactByAddress(recTrim, wallet.smartAccountAddress) : null;
  const lookalikeContact = recValid && !savedContact ? findLookalikeContact(recTrim, contacts, wallet.smartAccountAddress) : null;
  const amtNum = parseFloat(amount);
  const gasReserve = isPq ? 0.001 : 0.0004;
  let amountWei = 0n;
  let amountParsed = false;
  if (amount !== '') {
    try {
      amountWei = isErc20 ? parseTokenAmount(amount, tokenDecimals) : parseEther(String(amount));
      amountParsed = amountWei > 0n;
    } catch {
      amountParsed = false;
    }
  }
  // Fee estimates are denominated in wei; display-only gasUnits are not a fee.
  const sessionGasCost = isPaymasterActive ? 0n : (currentGasInfo?.gasCost ?? 0n);
  const sessionCheckFor = (session) => sessionEligibility({ session, account: wallet.smartAccountAddress, recipient: recTrim, value: amountWei, gasCost: sessionGasCost, now: sessionNow, isNative: !isErc20 });
  const availableSessions = wallet.sessionKeysSupported ? activeSpendingKeys(wallet.sessionKeys, sessionNow) : [];
  useEffect(() => {
    if (useSession && (!wallet.sessionKeysSupported || !activeSpendingKeys(wallet.sessionKeys, sessionNow).some((key) => key.keyAddress.toLowerCase() === sessionChoice.toLowerCase()))) {
      setUseSession(false);
      setSessionChoice('');
    }
  }, [useSession, sessionChoice, wallet.sessionKeysSupported, wallet.sessionKeys, sessionNow]);
  const eligibleSessions = amountParsed ? availableSessions.filter((key) => sessionCheckFor(key).eligible) : [];
  const selectedSession = (wallet.sessionKeys || []).find((key) => key.keyAddress.toLowerCase() === sessionChoice.toLowerCase()) || (!sessionChoice ? eligibleSessions[0] : null);
  const sessionReady = !!wallet.sessionKeysSupported && !!selectedSession && amountParsed && sessionCheckFor(selectedSession).eligible;
  const overBalance = isErc20
    ? amount !== '' && amountParsed && amountWei > tokenBalanceWei
    : amount !== '' && Number.isFinite(amtNum) && amtNum > currentBalance;
  const overGasReserve = isErc20
    ? !isPaymasterActive && amount !== '' && amountParsed && currentBalance < gasReserve
    : !isPaymasterActive &&
      amount !== '' &&
      Number.isFinite(amtNum) &&
      amtNum + gasReserve > currentBalance;
  const amountOk =
    amount !== '' &&
    (isErc20 ? amountParsed : Number.isFinite(amtNum) && amtNum > 0) &&
    !overBalance &&
    !overGasReserve;
  const mustCreate = mustCreateFirst({ isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed });
  const noCleanKeys = isPq && (wallet.wotsLedgerDamaged || signaturesLeft <= 0);
  const lastKeyBlocked = isPq && isLastKeyReserved;
  const tokenPending = assetId !== NATIVE_ASSET_ID && !selectedToken;
  const canSend =
    isConnected &&
    !mustCreate &&
    recValid === true &&
    amountOk &&
    !sending &&
    !lastKeyBlocked &&
    !noCleanKeys &&
    (!useSession || sessionReady) &&
    !tokenPending;
  const maxSendable = isPaymasterActive
    ? Math.max(0, currentBalance)
    : Math.max(0, currentBalance - gasReserve);
  const availableLabel = isErc20
    ? `${formatTokenAmount(tokenBalanceWei, tokenDecimals)} ${ticker}`
    : smartAccountBalance || formatBalance(0, symbol);

  const setQuickAmount = (fraction) => {
    if (isErc20) {
      if (tokenBalanceWei <= 0n) {
        setAmount('0');
        return;
      }
      const slice = fraction >= 1 ? tokenBalanceWei : (tokenBalanceWei * BigInt(Math.round(fraction * 1000))) / 1000n;
      setAmount(formatUnits(slice, tokenDecimals));
      return;
    }
    const raw = fraction >= 1 ? maxSendable : currentBalance * fraction;
    const capped = Math.min(Math.max(0, raw), maxSendable);
    setAmount(capped > 0 ? capped.toFixed(4) : '0.0000');
  };

  const selectAsset = (id) => {
    setAssetId(id);
    setAmount('');
    if (id === NATIVE_ASSET_ID) {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ token: id }, { replace: true });
    }
  };

  const handleDeposit = async (amt) => {
    if (!isCorrectChain) {
      setDepositMsg({
        tone: 'error',
        text: 'Switch to QMS Testnet, Base Sepolia, or Arbitrum Sepolia first. Deposits stay on the chain your wallet is using.',
      });
      return;
    }
    if (mustCreate) {
      setDepositMsg({
        tone: 'error',
        text: 'Create your smart account first. There is no live account to deposit into yet.',
      });
      return;
    }
    const value = String(amt ?? '').trim();
    const n = parseFloat(value);
    if (!value || !Number.isFinite(n) || n <= 0) {
      setDepositMsg({ tone: 'error', text: `Enter how much ${symbol} to deposit from your wallet.` });
      return;
    }
    setDepositing(true);
    setDepositingAmt(value);
    setDepositMsg(null);
    try {
      const res = await depositAction(value);
      setDepositMsg({
        tone: 'success',
        text: `Smart account funded with ${formatBalance(value, symbol)}.`,
        txHash: res?.txHash,
        amount: value,
        to: wallet.smartAccountAddress,
      });
      setCustomDeposit('');
    } catch (err) {
      const info = humanizeUserError(err);
      setDepositMsg({ tone: 'error', title: info.title, text: info.message, next: info.next, error: err });
    } finally {
      setDepositing(false);
      setDepositingAmt('');
    }
  };

  const submitCustomDeposit = (e) => {
    e.preventDefault();
    handleDeposit(customDeposit);
  };

  // ERC-4337 UserOp signing & dispatch (same checks and call as before)
  const triggerTransactionSigning = async () => {
    setError(null);
    setModalError(null);

    if (!isConnected) {
      openModal();
      return;
    }

    if (!isCorrectChain) {
      setError({
        title: 'Wrong network',
        msg: 'Switch to QMS Testnet, Base Sepolia, or Arbitrum Sepolia first. Sends stay on the chain your wallet is using.',
      });
      return;
    }

    if (mustCreate) {
      setError({
        title: 'Create your smart account first',
        msg: 'handleOps cannot run against an empty address. Open Create account, deploy, then send.',
      });
      return;
    }

    if (!amount || parseFloat(amount) <= 0) {
      setError({ title: 'Enter an amount', msg: `Type how much ${ticker} to send from your smart account.` });
      return;
    }
    const amt = amount;

    if (isErc20) {
      if (!selectedToken) {
        setError({ title: 'Pick a token', msg: 'That ERC-20 is not in your token list on this network.' });
        return;
      }
      if (!amountParsed || amountWei > tokenBalanceWei) {
        setError({
          title: 'Not enough of that token',
          msg:
            'Your smart account holds ' +
            formatTokenAmount(tokenBalanceWei, tokenDecimals) +
            ' ' +
            ticker +
            ', but you want to send ' +
            amt +
            ' ' +
            ticker +
            '.',
        });
        return;
      }
      if (!isPaymasterActive && rawSmartAccountBalance < gasReserve) {
        setError({
          title: 'Leave some native token for UserOp gas',
          msg:
            'Token sends still need ' +
            gasReserve +
            ' ' +
            symbol +
            ' in the smart account for UserOp gas when this account is not paymaster-sponsored.',
        });
        return;
      }
    } else {
      if (parseFloat(amt) > rawSmartAccountBalance) {
        setError({
          title: 'Not enough in your smart account',
          msg:
            'Your smart account holds ' + smartAccountBalance + ', but you want to send ' + amt + ' ' + symbol + '. Transfers come from the smart account, not ' +
            'your MetaMask wallet. Add funds first with a 0.05, 0.1, or custom deposit.',
        });
        return;
      }
      if (!isPaymasterActive && parseFloat(amt) + gasReserve > rawSmartAccountBalance) {
        setError({
          title: 'Leave some for UserOp gas',
          msg:
            'This account is not paymaster-sponsored. Keep at least ' +
            gasReserve +
            ' ' +
            symbol +
            ' in the smart account for gas. Amount + gas reserve must stay at or below your balance.',
        });
        return;
      }
    }

    if (isPq && wallet.wotsLedgerDamaged) {
      setError({
        title: 'The local one-time-key log is damaged; signing is paused',
        msg: "Refresh and try again. Do not clear this site's data, because that removes the used-key log.",
      });
      return;
    }

    if (isPq && signaturesLeft <= 0) {
      setError({
        title: 'No clean key is left on this device',
        msg: 'Every one-time key in this batch is used here, including canceled attempts.',
      });
      return;
    }

    if (isPq && isLastKeyReserved) {
      setError({
        title: 'This last key is saved for a new batch',
        msg: 'A send cannot use the last one-time key. Start a new key batch first.',
      });
      return;
    }

    if (!recTrim) {
      setError({ title: 'Add a recipient', msg: 'Enter the 0x address you want to send to (for example 0x1234...5678).' });
      return;
    }

    if (!isAddress(recTrim, { strict: false })) {
      setError({ title: 'That address looks wrong', msg: '"' + recTrim + '" is not a valid 42-character 0x address.' });
      return;
    }

    const normalizedRecipient = getAddress(recTrim.toLowerCase());
    if (useSession && !sessionReady) {
      setError({ title: 'Session is not eligible', msg: 'Choose a valid scoped session, or turn off session signing to use your primary validator.' });
      return;
    }
    const sigsBefore = signaturesLeft;

    setSending(true);
    try {
      const result = await wallet.sendTransferAction({
        recipient: normalizedRecipient,
        sessionKeyAddress: useSession ? selectedSession.keyAddress : null,
        amount: amt,
        usePaymaster: isPaymasterActive,
        tokenAddress: isErc20 ? selectedToken.address : null,
        tokenDecimals: isErc20 ? tokenDecimals : 18,
        tokenSymbol: isErc20 ? ticker : symbol,
      });
      setReceipt({
        txHash: result.txHash,
        userOpHash: result.userOpHash,
        actualGasUsed: result.actualGasUsed,
        amount: amt,
        recipient: normalizedRecipient,
        ticker,
        isErc20,
        token: { address: isErc20 ? selectedToken.address : 'native', symbol: ticker },
        unconfirmed: !!result.tokenBalanceUnchanged,
        expended: result.sessionKeyUsed ? 'Session key used - no PQ leaf consumed' : isPq
          ? 'Leaf consumed — ' + Math.max(0, sigsBefore - 1) + ' signatures remaining in Batch #' + keyBatch
          : 'Classical secp256k1 signature — unlimited remaining',
        note: result.tokenBalanceUnchanged
          ? result.tokenBalanceNote ||
            'The UserOp mined, but the token balance did not decrease. Treat this send as unconfirmed.'
          : result.previousKeyUsed
          ? 'The earlier attempt already used a one-time key.'
          : '',
      });
    } catch (err) {
      console.error('Transfer execution error:', err);
      if (isCanceledByUser(err)) {
        return;
      }
      const info = humanizeUserError(err);
      const errObj = {
        title: info.title,
        msg: info.message,
        next: info.next,
        raw: info.raw,
        txHash: err?.txHash,
        isUserOpReverted: err?.isUserOpReverted,
        isUserOpMissing: err?.isUserOpMissing,
        code: err?.code,
        message: err?.message,
        shortMessage: err?.shortMessage,
      };
      setError(errObj);
      setModalError({ ...errObj, href: err?.txHash ? getExplorerTxUrl(err.txHash, chainConfig.chainId) : null });
    } finally {
      setSending(false);
    }
  };

  const closeReceipt = () => {
    setReceipt(null);
    navigate('/dashboard');
  };

  const { startReseed, reseedBusy, ReseedModals } = useReseedFlow({
    onSuccess: (res) => {
      setError(null);
      setReceipt(null);
      return res;
    },
    onError: (err) => {
      const info = humanizeUserError(err);
      setError({ title: info.title, msg: info.message, next: info.next, raw: info.raw, code: err?.code });
    },
  });

  const handleReseed = () => startReseed();

  return (
    <Layout>
      <div className="page">
        <PageAura />
        <div className="container">
          <SetupStepper current={4} onGo={navigate} />
          <ActionReadyBanner />
          <FundsWaitingBanner />
          <MigrateAccountBanner hideIfNothingToMove />
          {!(sendMode === 'single' && useSession) && <WotsBurnNote showMessages={false} />}
          <WotsRotationPrompt loading={reseedBusy} onReseed={handleReseed} />
          <PendingUserOpBanner />
          <div className="page-head row between" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div>
              <div className="eyebrow">Step 4 of 4 · Send</div>
              <h1>{sendMode === 'batch' ? 'Batch send' : `Send ${ticker}`}</h1>
              <p>{sendMode === 'batch' ? 'Send to 2–10 wallets in one transaction.' : 'Choose a recipient and amount, then review your transfer.'}</p>
            </div>
            <div className="row-wrap">
              <Badge tone={isPq ? 'green' : 'amber'} dot={isPq ? '' : 'amber'}>{sendMode === 'single' && useSession ? 'Scoped session signing' : isPq ? `${validatorLabel(activeValidator)} signing` : 'Classic signing'}</Badge>
              <Badge>{sendMode === 'single' && useSession ? 'No PQ leaf consumed' : isPq ? signaturesLeft + ' signatures left' : 'Unlimited signatures'}</Badge>
            </div>
          </div>

          {stuckFallback && (
            <div style={{ marginBottom: 20 }}>
              <Alert tone="warn" title={`${stuckFallback.amountQms} ${symbol} is stuck on a guessed address`}>
                That balance is at <span className="mono">{stuckFallback.address}</span> and cannot be spent with UserOps. Deposit to
                the CREATE2 smart account shown below after you create it.
              </Alert>
            </div>
          )}

          <div className="send-mode-control" role="group" aria-label="Send mode">
            <button type="button" aria-pressed={sendMode === 'single'} disabled={sending || batchBusy || wallet.isActionLoading} onClick={() => setSendMode('single')}>Single</button>
            <button type="button" aria-pressed={sendMode === 'batch'} disabled={sending || batchBusy || wallet.isActionLoading} onClick={() => setSendMode('batch')}>Batch</button>
          </div>
          <SpendingKeySelector keys={availableSessions} value={useSession ? sessionChoice : ""} disabled={sendMode === "batch" || isErc20 || sending || batchBusy} primaryOnly={sendMode === "batch" || isErc20} symbol={symbol} onChange={(key) => { setSessionChoice(key); setUseSession(!!key); }} />
          <BatchTransferForm active={sendMode === 'batch'} tokens={tokenRows} contacts={contacts} onBusyChange={setBatchBusy} onComplete={() => setBatchRefresh((value) => value + 1)} />
          {sendMode === 'single' && <Stagger onMount className="grid grid-main" stagger={0.1}>
            <StaggerItem className="stack">
              {/* Funding */}
              <div className="card dash-balance wallet-hero" id="smart-account-funding-card">
                <div>
                  <div className="label">Smart account balance</div>
                  <div className="stat-value" style={{ fontSize: 40 }} id="card-smart-balance-val">
                    <AnimatedNumber value={parseFloat(smartAccountBalance) || 0} decimals={4} startOnView={false} suffix={` ${symbol}`} />
                  </div>
                  <div className="text-muted mt-8">
                    Sent from your smart account ({wallet.smartAccountAddress ? <AddressCopy value={wallet.smartAccountAddress} /> : <span id="card-smart-addr-short">not created yet</span>}). Your
                    wallet has <strong id="card-eoa-balance-val">{balance || `0.0000 ${symbol}`}</strong>. Need gas? <FaucetLink />
                  </div>
                </div>
                {mustCreate ? (
                  <div className="mt-16">
                    <Alert tone="warn" title="Create the smart account first">
                      This address is only a CREATE2 prediction. There is no bytecode yet, so a deposit would sit on an empty account. Deploy it, then fund it.
                    </Alert>
                    <Button className="mt-16" arrow onClick={() => navigate('/create-account')}>
                      Create smart account
                    </Button>
                  </div>
                ) : (
                <div className="deposit-bar mt-16">
                  <span className="label" style={{ width: '100%' }}>Deposit from wallet</span>
                  <button
                    type="button"
                    className="chip"
                    id="card-deposit-005-btn"
                    disabled={depositing}
                    onClick={() => handleDeposit('0.05')}
                  >
                    0.05 {symbol}
                  </button>
                  <button
                    type="button"
                    className="chip"
                    id="card-deposit-01-btn"
                    disabled={depositing}
                    onClick={() => handleDeposit('0.1')}
                  >
                    0.1 {symbol}
                  </button>
                  <form className="deposit-custom" onSubmit={submitCustomDeposit}>
                    <div className="input-wrap">
                      <input
                        id="deposit-custom-input"
                        className="input"
                        type="number"
                        min="0"
                        step="any"
                        placeholder="Custom"
                        autoComplete="off"
                        value={customDeposit}
                        disabled={depositing}
                        onChange={(e) => setCustomDeposit(e.target.value)}
                      />
                      <span className="input-suffix">{symbol}</span>
                    </div>
                    <Button
                      type="submit"
                      variant="outline"
                      icon="plus"
                      id="card-deposit-smart-btn"
                      loading={depositing}
                      disabled={depositing}
                    >
                      {depositing ? `Depositing ${depositingAmt} ${symbol}…` : 'Deposit'}
                    </Button>
                  </form>
                </div>
                )}
                {depositMsg && (
                  <div className="mt-16">
                    <Alert tone={depositMsg.tone} title={depositMsg.title} onClose={() => setDepositMsg(null)}>
                      {depositMsg.text}
                      {depositMsg.to ? (
                        <div className="mt-8">To <AddressCopy value={depositMsg.to} /></div>
                      ) : null}
                      {depositMsg.next && depositMsg.tone === 'error' ? (
                        <div className="text-sm mt-8">{depositMsg.next}</div>
                      ) : null}
                      {depositMsg.error ? <ErrorDetails error={depositMsg.error}><></></ErrorDetails> : null}
                      {depositMsg.txHash && (
                        <div className="mt-8">
                          <a href={getExplorerTxUrl(depositMsg.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">View transaction ↗</a>
                        </div>
                      )}
                    </Alert>
                  </div>
                )}
              </div>

              <div className="card">
                <div className="field">
                  <label className="field-label" htmlFor="send-asset-select">Asset</label>
                  <SwapTokenPicker
                    id="send-asset-select"
                    label="Send asset"
                    token={selectedToken || (assetId === NATIVE_ASSET_ID ? { address: 'native', symbol, decimals: 18 } : null)}
                    assets={[{ address: 'native', symbol, name: 'Native token', decimals: 18, balance: wallet.smartAccountBalanceWei ?? 0n }, ...tokenRows]}
                    disabled={sending || batchBusy}
                    onChange={selectAsset}
                  />
                  <span className="field-help">
                    {isErc20
                      ? `Balance ${formatTokenAmount(tokenBalanceWei, tokenDecimals)} ${ticker}. Ready to send.`
                      : `Balance ${smartAccountBalance || formatBalance(0, symbol)}.`}
                  </span>
                </div>

                <hr className="divider" />

                {/* Recipient */}
                <div className="field">
                  <div className="row between">
                    <label className="field-label" htmlFor="recipient-input">1. Recipient address</label>
                    {contacts.length > 0 ? <span className="text-muted">Contacts</span> : null}
                  </div>
                  {contacts.length > 0 && (
                    <div className="chips contact-chips">
                      {contacts.map((c) => (
                        <button
                          type="button"
                          key={c.id}
                          className={'chip' + (recValid && savedContact?.id === c.id ? ' is-on' : '')}
                          onClick={() => {
                            setRecipient(c.address);
                            setSaveMsg(null);
                          }}
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                  )}
                  <input
                    id="recipient-input"
                    className={'input mono ' + (recValid === true ? 'ok' : recValid === false ? 'bad' : '')}
                    type="text"
                    placeholder="0x…"
                    autoComplete="off"
                    spellCheck={false}
                    value={recipient}
                    onChange={(e) => {
                      setRecipient(e.target.value);
                      setSaveMsg(null);
                    }}
                  />
                  <span className="field-help" id="resolved-badge">
                    {recValid === null && 'Paste a 0x wallet address (42 characters), or pick a contact.'}
                    {recValid === true && savedContact && (
                      <Badge tone="green">Saved contact: {savedContact.name}</Badge>
                    )}
                    {recValid === true && !savedContact && <span className="text-green">✓ Valid address</span>}
                    {recValid === false && <span className="text-red">This doesn't look like a valid 0x address yet.</span>}
                  </span>
                  {lookalikeContact ? (
                    <Alert tone="warn" title="This address looks like a saved contact">
                      It matches the first and last four characters of <strong>{lookalikeContact.name}</strong> (
                      <AddressCopy value={lookalikeContact.address} />) but is a different address. Check the middle
                      characters before you send.
                    </Alert>
                  ) : null}
                  {recValid === true && !savedContact && (
                    <form
                      className="contact-save"
                      onSubmit={(e) => {
                        e.preventDefault();
                        try {
                          addContact({ name: saveName, address: recTrim }, wallet.smartAccountAddress);
                          setContacts(listContacts(wallet.smartAccountAddress));
                          setSaveName('');
                          setSaveMsg({ tone: 'success', text: 'Saved to contacts.' });
                        } catch (err) {
                          setSaveMsg({ tone: 'error', text: err.message });
                        }
                      }}
                    >
                      <input
                        className="input"
                        placeholder="Name"
                        value={saveName}
                        onChange={(e) => setSaveName(e.target.value)}
                        aria-label="Contact name"
                      />
                      <Button type="submit" size="sm" variant="outline" icon="book">
                        Save to contacts
                      </Button>
                    </form>
                  )}
                  {saveMsg ? <span className={'field-help ' + (saveMsg.tone === 'error' ? 'text-red' : 'text-green')}>{saveMsg.text}</span> : null}
                </div>

                <hr className="divider" />

                {/* Amount */}
                <div className="field">
                  <div className="row between">
                    <label className="field-label" htmlFor="transfer-amount-input">2. Amount</label>
                    <span className="text-muted">
                      Available: <strong id="smart-account-available-amt">{availableLabel}</strong>
                    </span>
                  </div>
                  <div className="input-wrap">
                    <input
                      id="transfer-amount-input"
                      className={'input input-amount ' + (overBalance || overGasReserve ? 'bad' : '')}
                      type="number"
                      min="0"
                      step="any"
                      placeholder="0.00"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                    <span className="input-suffix" id="active-asset-ticker">{ticker}</span>
                  </div>
                  <div className="chips">
                    {[0.25, 0.5, 0.75].map((f) => (
                      <button type="button" key={f} className="chip" onClick={() => setQuickAmount(f)}>{f * 100}%</button>
                    ))}
                    <button
                      type="button"
                      className="chip"
                      onClick={() => setQuickAmount(1)}
                      title={
                        isErc20
                          ? 'Send full token balance'
                          : isPaymasterActive
                          ? 'Send full smart account balance'
                          : `Leaves ${formatBalance(gasReserve, symbol)} for gas`
                      }
                    >
                      Max
                    </button>
                  </div>
                  <span className="field-help">
                    {isErc20
                      ? isPaymasterActive
                        ? 'Max sends your full token balance.'
                        : `Max sends the full token balance. Keep at least ${formatBalance(gasReserve, symbol)} for fees.`
                      : isPaymasterActive
                      ? 'Transfer fees are sponsored.'
                      : `Max leaves ${formatBalance(gasReserve, symbol)} for fees.`}
                  </span>
                  {overBalance && (
                    <Alert tone="warn" title={isErc20 ? 'Amount is more than your token balance' : 'Amount is more than your smart account balance'}>
                      Smart account holds <strong>{availableLabel}</strong>, you entered <strong>{amount} {ticker}</strong>. The transfer would
                      fail, so {isErc20 ? 'send less, or add this token to the smart account first' : 'deposit more first'}.
                    </Alert>
                  )}
                  {!overBalance && overGasReserve && (
                    <Alert tone="warn" title="Leave some native token for UserOp gas">
                      This account is not paymaster-sponsored. Keep at least {formatBalance(gasReserve, symbol)} in the smart account so the send does not revert for gas.
                    </Alert>
                  )}
                </div>

                <hr className="divider" />
                <p className="text-muted mt-0">
                  <Icon name="lock" size={14} className="inline" /> Testnet prototype: Winternitz OTS private seeds are kept in this browser's storage.
                </p>
              </div>
            </StaggerItem>

            {/* Review */}
            <StaggerItem className="stack">
              <div className="card">
                <h3>3. Review & send</h3>
                <div className="kv">
                  <div className="kv-row"><span>You send</span><span><strong id="summary-amount">{isErc20 ? (amountParsed ? formatTokenAmount(amountWei, tokenDecimals) : amount || '0') : amount !== '' && Number.isFinite(amtNum) ? formatBalance(amtNum) : '0.0000'}</strong> <span id="summary-ticker">{ticker}</span></span></div>
                  {isErc20 ? (
                    <div className="kv-row">
                      <span>Token</span>
                      <span className="stack-sm" style={{ alignItems: 'flex-end', textAlign: 'right' }}>
                        <Badge tone="amber">Custom token</Badge>
                        <AddressCopy value={selectedToken.address} />
                      </span>
                    </div>
                  ) : null}
                  <div className="kv-row">
                    <span>To</span>
                    <span id="summary-recipient">
                      {recTrim ? <AddressCopy value={recTrim} /> : <span className="text-muted">Not set</span>}
                      {savedContact ? (
                        <span className="mt-8" style={{ display: 'block' }}>
                          <Badge tone="green">Saved contact: {savedContact.name}</Badge>
                        </span>
                      ) : null}
                    </span>
                  </div>
                  {useSession && !sessionReady && (recTrim || amount) && <Alert tone="warn">{sessionCheckFor(selectedSession).reason || 'This spending key does not match the transfer. Check its limits and recipient, or choose Primary key.'}</Alert>}
                  <div className="kv-row"><span>Signed with</span><span id="summary-validator">{useSession ? 'Session key (scoped native)' : isPq ? validatorLabel(activeValidator) : 'ECDSA (classic)'}</span></div>
                  <details className="disclosure send-fee-details"><summary>Fee details</summary>
                  <div className="kv-row"><span>Computation gas</span><span id="summary-gas-cost">{currentGasInfo.gasUnits} gas ({innerFeeLabel})</span></div>
                  <div className="kv-row"><span>Gas overhead</span><span id="summary-gas-overhead" className="text-sm">{currentGasInfo.overhead}</span></div>
                  <div className="kv-row"><span>Inner UserOp fee</span><span>{innerFeeLabel}</span></div>
                  <div className="kv-row"><span>Outer handleOps gas</span><span>Paid by your wallet</span></div>
                  </details>
                  <div className="kv-row">
                    <span>Signatures left</span>
                    <span id="summary-signatures-remaining">
                      {isPq ? (
                        <>
                          {signaturesLeft} / 16 (Batch #{keyBatch}) {isKeyLowWarning && <Badge tone="red">Low</Badge>}
                          {wallet.locallyBurnedLeaves > (wallet.messageSpentLeaves || 0) ? ' · includes canceled attempts' : ''}
                        </>
                      ) : (
                        useSession ? 'Scoped by session expiry and budget' : 'Unlimited (Classical EVM)'
                      )}
                    </span>
                  </div>
                </div>

                <AnimatePresence>
                {error && (
                  <motion.div className="mt-16" id="userop-error-banner" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                    <Alert tone="error" title={error.title} onClose={() => setError(null)}>
                      <ErrorDetails error={error} />
                      {error.txHash && (
                        <div className="mt-8">
                          <a href={getExplorerTxUrl(error.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">View transaction on {chainConfig.explorerName} ↗</a>
                        </div>
                      )}
                    </Alert>
                  </motion.div>
                )}
                </AnimatePresence>

                <div className="mt-24">
                  {lastKeyBlocked ? (
                    <Button
                      size="lg"
                      block
                      arrow={!reseedBusy}
                      id="broadcast-cta-button"
                      loading={reseedBusy}
                      disabled={reseedBusy || mustCreate}
                      onClick={() => {
                        if (reseedBusy) return;
                        if (!isConnected) {
                          openModal();
                          return;
                        }
                        if (mustCreate) {
                          navigate('/create-account');
                          return;
                        }
                        handleReseed();
                      }}
                    >
                      {reseedBusy ? 'Rotating…' : 'Start new key batch'}
                    </Button>
                  ) : (
                  <Button
                    size="lg"
                    block
                    arrow={!sending}
                    id="broadcast-cta-button"
                    loading={sending}
                    disabled={sending || (isConnected && !mustCreate && !canSend)}
                    onClick={() => {
                      if (sending) return;
                      if (!isConnected) {
                        openModal();
                        return;
                      }
                      if (mustCreate) {
                        navigate('/create-account');
                        return;
                      }
                      if (!canSend) return;
                      triggerTransactionSigning();
                    }}
                  >
                    {!isConnected
                      ? 'Connect wallet to send'
                      : mustCreate
                      ? 'Create your smart account first'
                      : sending
                      ? actionBusyLabel(txStage)
                      : 'Confirm & send'}
                  </Button>
                  )}
                  <p className="text-muted text-xs center mt-8 mb-0">
                    {isConnected && !mustCreate && !canSend && !lastKeyBlocked && !noCleanKeys
                      ? recValid !== true
                        ? 'Enter a valid 0x recipient address to continue.'
                        : tokenPending
                        ? 'Choose a token or wait for token details to finish loading.'
                        : !amountOk
                        ? 'Enter a valid amount within your available balance.'
                        : isPq
                        ? 'Your signing key stays on this device.'
                        : 'Confirm the transfer in your connected wallet.'
                      : isPq
                      ? 'Your signing key stays on this device.'
                      : 'Confirm the transfer in your connected wallet.'}
                  </p>
                </div>

              </div>

              <details className="disclosure">
                <summary>What happens when I press send?</summary>
                <div className="disclosure-body text-body text-sm stack-sm">
                  <div><strong>1. Sign.</strong> {isPq ? (activeValidator === 'hybrid' ? 'Your owner wallet and a local one-time WOTS key both sign the transfer.' : 'A one-time Winternitz OTS key signs your transfer locally.') : 'Your wallet signs the UserOp with ECDSA.'}</div>
                  <div><strong>2. Submit.</strong> The signed UserOperation goes to the EntryPoint (<AddressCopy value={contractAddresses.entryPoint} />).</div>
                  <div><strong>3. Settle.</strong> Your smart account sends the {ticker}{isErc20 ? ' via ERC-20 transfer' : ''}. Inner UserOp gas is {isPaymasterActive ? 'sponsored (allowlisted)' : 'paid from your smart account balance'}.</div>
                </div>
              </details>
            </StaggerItem>
          </Stagger>}
        </div>
      </div>

      <TxModal
        id="tx-receipt-modal"
        labelledBy="receipt-title"
        open={sending || !!receipt || !!modalError}
        status={receipt ? 'success' : modalError ? 'error' : 'pending'}
        steps={txSteps}
        stage={txStage}
        pendingTitle={actionBusyLabel(txStage)}
        pendingNote={'Sending ' + (isErc20 ? `${amount || '0'} ${ticker}` : formatBalance(amount || 0, ticker)) + (recTrim ? ' to ' + shortHash(recTrim, 6, 4) : '')}
        walletCue="Check your wallet popup to approve the transaction (it may take a few seconds to appear)."
        error={modalError}
        onClose={receipt ? closeReceipt : () => setModalError(null)}
      >
        {receipt && (
          <>
              <div className="center">
                <TransactionTokenFlow tokens={[receipt.token]} />
                <h2 id="receipt-title" style={{ fontSize: 28, margin: 0 }}>
                  {receipt.unconfirmed ? 'Unconfirmed token send' : 'Sent!'}
                </h2>
                <div className="stat-value mt-8" style={{ fontSize: 44 }} id="modal-receipt-amount">
                  {receipt.isErc20 ? (
                    <>{formatExactAmount(receipt.amount)}{' '}<span className="stat-unit">{receipt.ticker || ticker}</span></>
                  ) : (
                    <><AnimatedNumber value={parseFloat(receipt.amount) || 0} decimals={4} duration={0.9} startOnView={false} />{' '}<span className="stat-unit">{receipt.ticker || ticker}</span></>
                  )}
                </div>
                <p className="text-muted mt-8">Mined on {chainConfig.name}{isPq ? ', signed with your quantum-safe key' : ''}.</p>
                {receipt.unconfirmed ? (
                  <div className="mt-12">
                    <Alert tone="warn" title="Token balance did not decrease">
                      {receipt.note ||
                        'The UserOp mined, but the token balance did not decrease. Treat this send as unconfirmed.'}
                    </Alert>
                  </div>
                ) : null}
              </div>
              <div className="card-soft kv mt-16" style={{ padding: '6px 18px' }}>
                <div className="kv-row"><span>To</span><span id="modal-receipt-recipient"><AddressCopy value={receipt.recipient} /></span></div>
                <div className="kv-row"><span>Network fee</span><span>{innerFeeLabel}</span></div>
                <div className="kv-row">
                  <span>Gas used</span>
                  <span id="modal-measured-gas">
                    {receipt.actualGasUsed ? Number(receipt.actualGasUsed).toLocaleString() + ' gas (mined on-chain)' : isPq ? '~466,000 gas (~3.4×)' : '~136,000 gas'}
                  </span>
                </div>
                <div className="kv-row"><span>Key used</span><span className="text-sm" id="modal-expended-ots">{receipt.expended}</span></div>
                {receipt.note ? (
                  <div className="kv-row"><span>Note</span><span className="text-sm">{receipt.note}</span></div>
                ) : null}
                {receipt.txHash && (
                  <div className="kv-row">
                    <span>Tx hash</span>
                    <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      <a className="mono text-sm text-pink" id="modal-view-tx-link" href={getExplorerTxUrl(receipt.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">
                        <span id="modal-tx-hash">{shortHash(receipt.txHash, 14, 8)}</span> ↗
                      </a>
                      <CopyButton value={receipt.txHash} />
                    </span>
                  </div>
                )}
                {receipt.userOpHash && (
                  <div className="kv-row">
                    <span>UserOp hash</span>
                    <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      <span className="mono text-sm" id="modal-userop-hash">{shortHash(receipt.userOpHash, 14, 8)}</span>
                      <CopyButton value={receipt.userOpHash} />
                    </span>
                  </div>
                )}
              </div>
              <div className="stack-sm mt-16">
                {receipt.txHash && (
                  <Button block arrow onClick={() => window.open(getExplorerTxUrl(receipt.txHash, chainConfig.chainId), '_blank', 'noopener,noreferrer')}>View on explorer</Button>
                )}
                <div className="row">
                  <Button variant="secondary" block icon="printer" onClick={() => window.print()}>Print receipt</Button>
                  <Button variant="secondary" block onClick={closeReceipt}>Done</Button>
                </div>
              </div>
          </>
        )}
      </TxModal>
      {ReseedModals}
    </Layout>
  );
}
