import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { isAddress, getAddress, formatUnits, parseEther } from 'viem';
import { useWallet } from '../context/WalletContext';
import { getExplorerTxUrl } from '../contracts/addresses';
import { mustCreateFirst } from '../utils/walletGates.js';
import { usesWots, validatorLabel } from '../utils/hybridValidator.js';
import { sessionEligibility, activeSpendingKeys } from '../utils/sessionKeys';
import { humanizeUserError, isCanceledByUser } from '../utils/userErrors';
import { getPublicClient } from '../contracts/accountService';
import {
  NATIVE_ASSET_ID,
  fetchCustomTokenBalances,
  formatTokenAmount,
  parseTokenAmount,
} from '../utils/tokens';
import { fetchQwapUsdPrices } from '../utils/qwap';
import { addContact, findContactByAddress, findLookalikeContact, listContacts } from '../utils/addressBook';
import BatchTransferForm from '../components/BatchTransferForm';
import SpendingKeySelector from '../components/SpendingKeySelector';
import TxModal from '../components/TxModal';
import PendingUserOpBanner from '../components/PendingUserOpBanner';
import { useReseedFlow } from '../components/ReseedFlow';
import { ErrorDetails, MigrateAccountBanner, FundsWaitingBanner } from '../components/ui';
import { PremiumIcon, PremiumPicker, PremiumTokenMark } from '../components/PremiumSurface';
import { useTxStages } from '../motion';

const short = (v) => (v ? `${v.slice(0, 6)}…${v.slice(-4)}` : '');

export default function SendTransferPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const wallet = useWallet();
  const {
    isConnected,
    openModal,
    activeValidator,
    signaturesLeft,
    keyBatch,
    isLastKeyReserved,
    reseedKeyAction,
    smartAccountBalance,
    smartAccountBalanceWei,
    rawSmartAccountBalance,
    depositAction,
    isAccountDeployed,
    isV2Account,
    isCorrectChain,
    chainConfig,
    nativeSymbol,
    activeChainId,
    nextSetupPath,
    needsMigration,
    isFactoryAccountDeployed,
    isAccountStateLoading,
    useSponsoredSends: isPaymasterSponsored,
  } = wallet;
  const symbol = nativeSymbol || chainConfig.symbol || 'QMS';

  const [recipient, setRecipient] = useState('');
  const [sendMode, setSendMode] = useState(searchParams.get('mode') === 'batch' ? 'batch' : 'single');
  useEffect(() => { setSendMode(searchParams.get('mode') === 'batch' ? 'batch' : 'single'); }, [searchParams]);

  const [batchBusy, setBatchBusy] = useState(false);
  const [batchRefresh, setBatchRefresh] = useState(0);
  const [useSession, setUseSession] = useState(false);
  const [sessionChoice, setSessionChoice] = useState('');
  const [sessionNow, setSessionNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = setInterval(() => setSessionNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  const [amount, setAmount] = useState('');
  const [sending, setSending] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [error, setError] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [modalError, setModalError] = useState(null);
  const [assetId, setAssetId] = useState(NATIVE_ASSET_ID);
  const [tokenRows, setTokenRows] = useState([]);
  const [usdPrices, setUsdPrices] = useState({});
  const [contacts, setContacts] = useState(() => listContacts(wallet.smartAccountAddress));
  const [showDeposit, setShowDeposit] = useState(false);
  const [customDeposit, setCustomDeposit] = useState('');
  const [depositing, setDepositing] = useState(false);
  const [depositMsg, setDepositMsg] = useState(null);
  const [saveName, setSaveName] = useState('');
  const [saveMsg, setSaveMsg] = useState('');

  useEffect(() => { setUseSession(false); setSessionChoice(''); }, [wallet.smartAccountAddress, activeChainId, assetId, sendMode]);
  useEffect(() => {
    setContacts(listContacts(wallet.smartAccountAddress));
    setSaveMsg('');
    setSaveName('');
    setAssetId(NATIVE_ASSET_ID);
  }, [wallet.smartAccountAddress, activeChainId]);

  useEffect(() => {
    setError(null);
    setReceipt(null);
    setModalError(null);
    setDepositMsg(null);
    setSaveMsg('');
    setReviewOpen(false);
  }, [activeChainId]);

  useEffect(() => {
    const t = searchParams.get('token');
    if (t && isAddress(t, { strict: false })) setAssetId(getAddress(t));
    else setAssetId(NATIVE_ASSET_ID);
  }, [searchParams, activeChainId]);

  useEffect(() => {
    let alive = true;
    if (!wallet.smartAccountAddress || !isAccountDeployed) {
      setTokenRows([]);
      return undefined;
    }
    const client = getPublicClient(activeChainId);
    Promise.all([
      fetchCustomTokenBalances(client, activeChainId, wallet.smartAccountAddress).catch(() => []),
      fetchQwapUsdPrices(client, activeChainId).catch(() => ({})),
    ]).then(([rows, prices]) => {
      if (!alive) return;
      setTokenRows(rows);
      setUsdPrices(prices || {});
    });
    return () => { alive = false; };
  }, [wallet.smartAccountAddress, activeChainId, isAccountDeployed, batchRefresh, receipt]);

  const isPq = usesWots(activeValidator) && !(sendMode === 'single' && useSession);
  const isPaymasterActive = !!isPaymasterSponsored;
  const txStage = useTxStages(sending, 3, [1300, 3000]);
  const txSteps = [
    {
      label: useSession ? 'Signing with session key' : isPq ? `Signing with ${validatorLabel(activeValidator)}` : 'Signing in your wallet',
      sub: useSession ? 'Scoped native transfer; no PQ leaf consumed' : isPq ? 'One-time hash-based key, generated on this device' : 'Approve the UserOp in your wallet',
    },
    { label: 'Submitting UserOp', sub: 'handleOps to the EntryPoint' },
    { label: `Confirming on ${chainConfig.shortName}`, sub: 'Waiting for the block to include it' },
  ];

  const currentBalance = rawSmartAccountBalance || 0;
  const allAssets = useMemo(() => [
    {
      address: NATIVE_ASSET_ID,
      symbol,
      name: chainConfig.name || symbol,
      decimals: 18,
      balance: smartAccountBalanceWei ?? 0n,
    },
    ...tokenRows,
  ], [symbol, chainConfig.name, smartAccountBalanceWei, tokenRows]);

  const selectedToken = useMemo(
    () => allAssets.find((a) => a.address.toLowerCase() === assetId.toLowerCase()) || allAssets[0],
    [allAssets, assetId]
  );

  const isErc20 = selectedToken.address !== NATIVE_ASSET_ID;
  const ticker = selectedToken.symbol || symbol;
  const tokenDecimals = selectedToken.decimals ?? 18;
  const tokenBalanceWei = selectedToken.balance ?? 0n;
  const gasReserve = isPq ? 0.0025 : 0.0005;
  const recTrim = recipient.trim();
  const recValid = recTrim === '' ? null : isAddress(recTrim, { strict: false });
  const amtNum = parseFloat(amount);
  const parsedTokenAmt = useMemo(() => {
    if (!amount || !amount.trim()) return { ok: false, wei: 0n };
    try {
      const wei = isErc20 ? parseTokenAmount(amount, tokenDecimals) : parseEther(amount);
      return { ok: wei > 0n, wei };
    } catch {
      return { ok: false, wei: 0n };
    }
  }, [amount, isErc20, tokenDecimals]);

  const amountWei = parsedTokenAmt.wei;
  const amountParsed = parsedTokenAmt.ok;
  const overBalance = isErc20
    ? amount !== '' && amountParsed && amountWei > tokenBalanceWei
    : amount !== '' && Number.isFinite(amtNum) && amtNum > currentBalance;
  const overGasReserve = isErc20
    ? !isPaymasterActive && amount !== '' && amountParsed && currentBalance < gasReserve
    : !isPaymasterActive && amount !== '' && Number.isFinite(amtNum) && amtNum + gasReserve > currentBalance;
  const amountOk = amount !== '' && (isErc20 ? amountParsed : Number.isFinite(amtNum) && amtNum > 0) && !overBalance && !overGasReserve;

  const mustCreate = mustCreateFirst({ isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed });
  const noCleanKeys = isPq && (wallet.wotsLedgerDamaged || signaturesLeft <= 0);
  const lastKeyBlocked = isPq && isLastKeyReserved;

  const activeSessions = useMemo(
    () => activeSpendingKeys(wallet.sessionKeys || [], sessionNow),
    [wallet.sessionKeys, sessionNow]
  );
  const sessionCheckFor = (key) =>
    sessionEligibility(key, {
      recipient: recValid ? recTrim : '',
      amountWei: !isErc20 && amountParsed ? amountWei : 0n,
      isErc20,
      now: sessionNow,
    });
  const eligibleSessions = activeSessions.filter((k) => sessionCheckFor(k).eligible);
  const selectedSession =
    (wallet.sessionKeys || []).find((k) => k.keyAddress.toLowerCase() === sessionChoice.toLowerCase()) ||
    (!sessionChoice ? eligibleSessions[0] : null);
  const sessionReady = !!wallet.sessionKeysSupported && !!selectedSession && amountParsed && sessionCheckFor(selectedSession).eligible;

  const canSend =
    isConnected &&
    !mustCreate &&
    recValid === true &&
    amountOk &&
    !sending &&
    !lastKeyBlocked &&
    !noCleanKeys &&
    (!useSession || sessionReady);

  const reseedFlow = useReseedFlow({
    wallet,
    reseedKeyAction,
    isConnected,
    isAccountDeployed,
    isCorrectChain,
    chainConfig,
  });

  const usdPrice = usdPrices?.[selectedToken.address.toLowerCase()];
  const usdValue = Number.isFinite(usdPrice) && Number.isFinite(amtNum) && amtNum > 0 ? amtNum * usdPrice : null;

  const matchedContact = recValid ? findContactByAddress(contacts, recTrim) : null;
  const lookalikeContact = recValid ? findLookalikeContact(contacts, recTrim) : null;

  const setMax = () => {
    if (isErc20) {
      setAmount(tokenBalanceWei > 0n ? formatUnits(tokenBalanceWei, tokenDecimals) : '0');
      return;
    }
    const maxSendable = isPaymasterActive ? Math.max(0, currentBalance) : Math.max(0, currentBalance - gasReserve);
    setAmount(maxSendable > 0 ? maxSendable.toFixed(4) : '0');
  };

  const pasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setRecipient(text.trim());
    } catch {
      // Clipboard permission denied
    }
  };

  const handleSaveContact = () => {
    if (!recValid || !saveName.trim()) return;
    try {
      addContact(wallet.smartAccountAddress, { name: saveName.trim(), address: getAddress(recTrim.toLowerCase()) });
      setContacts(listContacts(wallet.smartAccountAddress));
      setSaveName('');
      setSaveMsg('Saved to address book.');
    } catch (err) {
      setSaveMsg(err?.message || 'Could not save contact.');
    }
  };

  const handleDeposit = async (val) => {
    const n = parseFloat(val);
    if (!Number.isFinite(n) || n <= 0) return;
    setDepositing(true);
    setDepositMsg(null);
    try {
      await depositAction(String(val));
      setDepositMsg({ tone: 'ok', text: `Deposited ${val} ${symbol} to your smart account.` });
      setCustomDeposit('');
    } catch (err) {
      const info = humanizeUserError(err);
      setDepositMsg({ tone: 'err', text: info.message });
    } finally {
      setDepositing(false);
    }
  };

  const openReview = () => {
    setError(null);
    if (!isConnected) return openModal();
    if (!isCorrectChain) return wallet.switchToChain(activeChainId);
    if (mustCreate) return navigate(nextSetupPath || '/create-account');
    if (recValid !== true) {
      setError({ title: 'Enter a valid wallet address', msg: 'Recipient must be a valid 42-character 0x address.' });
      return;
    }
    if (!amountOk) {
      setError({
        title: overBalance ? 'Amount exceeds balance' : overGasReserve ? 'Leave native token for gas' : 'Enter an amount',
        msg: overBalance
          ? `Available balance is ${formatTokenAmount(tokenBalanceWei, tokenDecimals)} ${ticker}.`
          : overGasReserve
            ? `Keep at least ${gasReserve} ${symbol} in your smart account for UserOp gas.`
            : `Enter how much ${ticker} to send.`,
      });
      return;
    }
    setReviewOpen(true);
  };

  const triggerTransactionSigning = async () => {
    setReviewOpen(false);
    setError(null);
    setModalError(null);
    const normalizedRecipient = getAddress(recTrim.toLowerCase());
    const sigsBefore = signaturesLeft;

    setSending(true);
    try {
      const result = await wallet.sendTransferAction({
        recipient: normalizedRecipient,
        sessionKeyAddress: useSession ? selectedSession.keyAddress : null,
        amount,
        usePaymaster: isPaymasterActive,
        tokenAddress: isErc20 ? selectedToken.address : null,
        tokenDecimals: isErc20 ? tokenDecimals : 18,
        tokenSymbol: isErc20 ? ticker : symbol,
      });
      setReceipt({
        txHash: result.txHash,
        userOpHash: result.userOpHash,
        actualGasUsed: result.actualGasUsed,
        amount,
        recipient: normalizedRecipient,
        ticker,
        isErc20,
        token: { address: isErc20 ? selectedToken.address : 'native', symbol: ticker },
        unconfirmed: !!result.tokenBalanceUnchanged,
        expended: result.sessionKeyUsed
          ? 'Session key used — no PQ leaf consumed'
          : isPq
            ? `Leaf consumed — ${Math.max(0, sigsBefore - 1)} signatures remaining in Batch #${keyBatch}`
            : 'Classical secp256k1 signature — unlimited remaining',
        note: result.tokenBalanceUnchanged
          ? result.tokenBalanceNote || 'The UserOp mined, but the token balance did not decrease.'
          : result.previousKeyUsed
            ? 'The earlier attempt already used a one-time key.'
            : '',
      });
    } catch (err) {
      console.error('Transfer execution error:', err);
      if (isCanceledByUser(err)) return;
      const info = humanizeUserError(err);
      const errObj = {
        title: info.title,
        msg: info.message,
        next: info.next,
        raw: info.raw,
        txHash: err?.txHash,
      };
      setError(errObj);
      setModalError({ ...errObj, href: err?.txHash ? getExplorerTxUrl(err.txHash, chainConfig.chainId) : null });
    } finally {
      setSending(false);
    }
  };

  const setMode = (mode) => {
    setSendMode(mode);
    setSearchParams(mode === 'batch' ? { mode: 'batch' } : {}, { replace: true });
  };

  const beforeWei = tokenBalanceWei;
  const afterWei = amountParsed && beforeWei > amountWei ? beforeWei - amountWei : 0n;
  const portalRoot = document.querySelector('.premium-wallet-root') || document.body;

  return (
    <div className="page">
      <MigrateAccountBanner hideIfNothingToMove />
      <FundsWaitingBanner />
      <PendingUserOpBanner />

      <div className="page-head">
        <div>
          <h1 className="title">{sendMode === 'batch' ? 'Batch send' : 'Send'}</h1>
          <p className="sub">
            {sendMode === 'batch'
              ? 'Pay 2–10 wallets with one signature.'
              : `Send tokens to any ${chainConfig.name} wallet.`}
          </p>
        </div>
        <div className="seg" role="tablist" aria-label="Transfer mode">
          <button type="button" className={sendMode === 'single' ? 'on' : ''} onClick={() => setMode('single')}>Single</button>
          <button type="button" className={sendMode === 'batch' ? 'on' : ''} onClick={() => setMode('batch')}>Batch</button>
        </div>
      </div>

      {sendMode === 'batch' ? (
        <BatchTransferForm
          active
          tokens={tokenRows}
          contacts={contacts}
          onComplete={() => setBatchRefresh((n) => n + 1)}
          onBusyChange={setBatchBusy}
        />
      ) : (
        <div className="form-wrap">
          <section className="sheet">
            <div className="field" style={{ marginTop: 0 }}>
              <label>
                To <span className="hint">A {chainConfig.name} wallet</span>
              </label>
              <div className={'inp' + (recValid === false ? ' bad' : '')}>
                <input
                  className="mono"
                  id="toInput"
                  placeholder="Wallet address"
                  value={recipient}
                  spellCheck={false}
                  onChange={(e) => { setRecipient(e.target.value); setError(null); }}
                />
                <button type="button" className="mini" onClick={pasteClipboard}>Paste</button>
              </div>
              {recValid === false && <div className="err show">Enter a valid 0x wallet address.</div>}
              {lookalikeContact && (
                <div className="err show">
                  Similar to saved contact "{lookalikeContact.name}" ({short(lookalikeContact.address)}). Check the full address.
                </div>
              )}
            </div>

            {contacts.length > 0 && (
              <div className="clist" id="contacts">
                {contacts.map((contact) => {
                  const active = recTrim.toLowerCase() === contact.address.toLowerCase();
                  return (
                    <button
                      type="button"
                      key={contact.address}
                      className={'chip crow' + (active ? ' on' : '')}
                      onClick={() => setRecipient(contact.address)}
                    >
                      <span className="cav">{contact.name[0]?.toUpperCase() || '?'}</span>
                      <span className="ct"><b>{contact.name}</b></span>
                    </button>
                  );
                })}
              </div>
            )}

            {recValid && !matchedContact && isConnected && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
                <input
                  type="text"
                  placeholder="Save address as contact…"
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  style={{ flex: 1, height: 34, borderRadius: 10, border: '1px solid var(--pp-line-2)', padding: '0 10px', fontSize: 12 }}
                />
                <button type="button" className="proto-pill-btn" onClick={handleSaveContact} disabled={!saveName.trim()}>
                  Save contact
                </button>
              </div>
            )}
            {saveMsg && <p className="send-review-note" style={{ textAlign: 'left', marginTop: 6 }}>{saveMsg}</p>}

            <div className="field">
              <label>Amount</label>
              <div className="send-amount">
                <div className="amt-box">
                  <div className="r1">
                    <span>You send</span>
                    <span>
                      Balance <b>{formatTokenAmount(tokenBalanceWei, tokenDecimals)}</b>{' '}
                      <button type="button" className="max" onClick={setMax}>Max</button>
                    </span>
                  </div>
                  <div className="r2">
                    <PremiumPicker
                      token={selectedToken}
                      assets={allAssets}
                      label="Token to send"
                      onChange={(picked) => {
                        setAssetId(picked.address);
                        setAmount('');
                      }}
                    />
                    <input
                      id="amtInput"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={amount}
                      onChange={(e) => {
                        setAmount(e.target.value.replace(/[^0-9.]/g, ''));
                        setError(null);
                      }}
                    />
                  </div>
                  <div className="usd">{usdValue !== null ? `≈ $${usdValue.toFixed(2)}` : '≈ $0.00'}</div>
                </div>
              </div>
              {overBalance && <div className="err show">Amount is more than your available balance.</div>}
              {!overBalance && overGasReserve && (
                <div className="err show">Keep at least {gasReserve} {symbol} in your smart account for UserOp gas.</div>
              )}
            </div>

            {activeSessions.length > 0 && !isErc20 && (
              <div style={{ marginBottom: 14 }}>
                <SpendingKeySelector
                  enabled={useSession}
                  onToggle={setUseSession}
                  sessions={activeSessions}
                  selected={sessionChoice}
                  onSelect={setSessionChoice}
                  checkFor={sessionCheckFor}
                  symbol={symbol}
                />
              </div>
            )}

            {error && (
              <div className="proto-notice err" style={{ marginBottom: 14 }}>
                <div className="proto-notice-copy">
                  <b>{error.title}</b>
                  <span>{error.msg}</span>
                  <ErrorDetails error={error} />
                </div>
              </div>
            )}

            {(noCleanKeys || lastKeyBlocked) && (
              <div className="proto-notice warn" style={{ marginBottom: 14 }}>
                <div className="proto-notice-copy">
                  <b>{lastKeyBlocked ? 'Last signing key is reserved for rotation' : 'No clean one-time keys left'}</b>
                  <span>Start a new batch of 16 W-OTS+ keys before sending.</span>
                </div>
                <button type="button" className="proto-pill-btn primary" onClick={reseedFlow.start}>
                  Refresh keys
                </button>
              </div>
            )}

            <button
              type="button"
              className="btn primary block"
              id="reviewSend"
              disabled={sending || batchBusy || (isConnected && !mustCreate && isCorrectChain && (noCleanKeys || lastKeyBlocked))}
              onClick={openReview}
            >
              {!isConnected
                ? 'Connect wallet'
                : !isCorrectChain
                  ? `Switch to ${chainConfig.name}`
                  : mustCreate
                    ? 'Create smart account'
                    : sending
                      ? 'Sending…'
                      : 'Review send ↗'}
            </button>
            <p className="send-review-note">Check the recipient and balance changes before signing.</p>
          </section>

          <aside className="col">
            <section className="sheet pad aside-card">
              <h3>After this transfer</h3>
              <p className="note">The balance you keep is just as clear as the amount you send.</p>
              <div className="preview-mini">
                <div className="h">YOUR NEW BALANCE</div>
                {amountParsed ? (
                  <div className="m-row">
                    <div className="m-tk"><PremiumTokenMark token={selectedToken} /><b>{ticker}</b></div>
                    <div className="m-val">
                      <b className="out">−{amount} {ticker}</b>
                      <small>After: {formatTokenAmount(afterWei, tokenDecimals)} {ticker}</small>
                    </div>
                  </div>
                ) : (
                  <div className="empty">Enter an amount to see the change.</div>
                )}
              </div>

              {isConnected && !mustCreate && (
                <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--pp-line)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
                    <span style={{ color: 'var(--pp-muted)' }}>Smart account balance</span>
                    <b>{smartAccountBalance || `0 ${symbol}`}</b>
                  </div>
                  <button
                    type="button"
                    className="link"
                    style={{ marginTop: 10, padding: 0, background: 'none', border: 0, color: 'var(--pp-pink)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}
                    onClick={() => setShowDeposit((v) => !v)}
                  >
                    {showDeposit ? 'Hide deposit' : `+ Deposit ${symbol} from owner wallet`}
                  </button>
                  {showDeposit && (
                    <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {['0.05', '0.1', '0.5'].map((v) => (
                          <button key={v} type="button" className="proto-pill-btn" disabled={depositing} onClick={() => handleDeposit(v)}>
                            +{v} {symbol}
                          </button>
                        ))}
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder={`Custom ${symbol}`}
                          value={customDeposit}
                          onChange={(e) => setCustomDeposit(e.target.value.replace(/[^0-9.]/g, ''))}
                          style={{ flex: 1, height: 34, borderRadius: 10, border: '1px solid var(--pp-line-2)', padding: '0 10px', fontSize: 12.5 }}
                        />
                        <button type="button" className="proto-pill-btn dark" disabled={depositing || !customDeposit} onClick={() => handleDeposit(customDeposit)}>
                          {depositing ? '…' : 'Deposit'}
                        </button>
                      </div>
                      {depositMsg && (
                        <small style={{ color: depositMsg.tone === 'ok' ? '#16a34a' : '#dc2626' }}>{depositMsg.text}</small>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          </aside>
        </div>
      )}

      {reviewOpen && createPortal(
        <div className="overlay open" onMouseDown={(e) => e.target === e.currentTarget && setReviewOpen(false)}>
          <div className="modal wide" data-review="send" role="dialog" aria-modal="true" aria-labelledby="send-review-title">
            <div className="m-head">
              <h2 id="send-review-title">Review send</h2>
              <button type="button" className="x" onClick={() => setReviewOpen(false)} aria-label="Close">
                <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <div className="m-body">
              <p className="m-sub">Check the recipient and balance changes below. Nothing is signed yet.</p>
              <div className="to-card">
                <PremiumTokenMark token={selectedToken} />
                <div className="t">
                  <small>Recipient {matchedContact ? `(${matchedContact.name})` : ''}</small>
                  <b className="mono">{recTrim}</b>
                </div>
              </div>
              <div className="bc">
                <div className="bc-h"><b>Balance changes</b><span>Before network fees</span></div>
                <div className="bc-cols"><span>Asset</span><span>Change</span><span>After</span></div>
                <div className="bc-row">
                  <div className="tk">
                    <PremiumTokenMark token={selectedToken} />
                    <div><b>{selectedToken.name || ticker}</b><small>Now {formatTokenAmount(beforeWei, tokenDecimals)} {ticker}</small></div>
                  </div>
                  <div className="dlt out">−{amount} {ticker}</div>
                  <div className="after">{formatTokenAmount(afterWei, tokenDecimals)} {ticker}</div>
                </div>
              </div>
              <div className="fee-grid">
                <div><small>Network</small><b>{chainConfig.name}</b></div>
                <div><small>Network fee</small><b>{isPaymasterActive ? 'Sponsored' : `Paid in ${symbol}`}</b></div>
              </div>
              <div className="sign-note">
                <PremiumIcon name="shield" size={16} />
                <span>
                  Signed with {useSession ? 'Temporary spending key' : validatorLabel(activeValidator)}.
                  {isPq ? ' Uses one one-time signature.' : ''}
                </span>
              </div>
              <div className="m-actions">
                <button type="button" className="btn ghost" onClick={() => setReviewOpen(false)}>Cancel</button>
                <button type="button" className="btn primary" id="signBtn" onClick={triggerTransactionSigning}>Confirm &amp; sign</button>
              </div>
            </div>
          </div>
        </div>,
        portalRoot
      )}

      <TxModal
        open={sending || !!receipt || !!modalError}
        status={sending ? 'pending' : modalError ? 'error' : 'success'}
        stage={txStage}
        steps={txSteps}
        title={sending ? 'Sending transfer' : modalError ? modalError.title : 'Transfer sent'}
        receipt={receipt}
        error={modalError}
        chainId={activeChainId}
        onClose={() => {
          setModalError(null);
          if (receipt) {
            setReceipt(null);
            navigate('/dashboard');
          }
        }}
      />
      {reseedFlow.modal}
    </div>
  );
}
