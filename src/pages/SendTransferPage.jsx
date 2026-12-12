import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { isAddress, getAddress } from 'viem';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { getExplorerTxUrl } from '../contracts/addresses';
import { Alert, Badge, Button, CopyButton, Icon, SetupStepper, FaucetLink, shortHash, ActionReadyBanner } from '../components/ui';
import TxModal from '../components/TxModal';
import { AnimatedNumber, Stagger, StaggerItem, useTxStages } from '../motion';
import { PageAura } from '../components/Atmosphere';
import { AnimatePresence, motion } from 'framer-motion';

export default function SendTransferPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    isConnected,
    openModal,
    balance,
    shortSmartAddress,
    activeValidator,
    gasEstimates,
    signaturesLeft,
    keyBatch,
    isKeyLowWarning,
    smartAccountBalance,
    rawSmartAccountBalance,
    depositAction,
    isAccountDeployed,
    isCorrectChain,
    stuckFallback,
    chainConfig,
    nativeSymbol,
    contractAddresses,
  } = wallet;
  const symbol = nativeSymbol || chainConfig.symbol;

  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null); // { title, msg, txHash }
  const [receipt, setReceipt] = useState(null);
  const [depositing, setDepositing] = useState(false);
  const [depositingAmt, setDepositingAmt] = useState('');
  const [customDeposit, setCustomDeposit] = useState('');
  const [depositMsg, setDepositMsg] = useState(null);
  const [modalError, setModalError] = useState(null); // same error, shown in the tx modal until dismissed

  const isPq = activeValidator === 'pq';
  const currentGasInfo = isPq ? gasEstimates.pq : gasEstimates.ecdsa;
  const isPaymasterActive = true; // unchanged default: sponsored UserOp
  const ticker = symbol;
  const txStage = useTxStages(sending, 3, [1300, 3000]);
  const txSteps = [
    { label: isPq ? 'Signing with W-OTS+' : 'Signing in your wallet', sub: isPq ? 'One-time hash-based key, generated on this device' : 'Approve the UserOp in your wallet' },
    { label: 'Submitting UserOp', sub: 'handleOps to the EntryPoint' },
    { label: `Confirming on ${chainConfig.shortName}`, sub: 'Waiting for the block to include it' },
  ];
  const currentBalance = rawSmartAccountBalance || 0;

  useEffect(() => {
    if (isConnected && isCorrectChain && !isAccountDeployed) {
      navigate('/create-account', { replace: true });
    }
  }, [isConnected, isCorrectChain, isAccountDeployed, navigate]);

  const recTrim = recipient.trim();
  const recValid = recTrim ? isAddress(recTrim, { strict: false }) : null;
  const overBalance = amount !== '' && parseFloat(amount || '0') > currentBalance;

  const setQuickAmount = (fraction) => {
    setAmount((currentBalance * fraction).toFixed(3));
  };

  const handleDeposit = async (amt) => {
    if (!isCorrectChain) {
      setDepositMsg({
        tone: 'error',
        text: 'Switch to QMS Testnet or Base Sepolia first. Deposits stay on the chain your wallet is using.',
      });
      return;
    }
    if (!isAccountDeployed) {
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
        text: `Smart account funded with ${value} ${symbol}.`,
        txHash: res?.txHash,
      });
      setCustomDeposit('');
    } catch (err) {
      setDepositMsg({ tone: 'error', text: 'Deposit failed: ' + (err?.shortMessage || err?.message) });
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
        msg: 'Switch to QMS Testnet or Base Sepolia first. Sends stay on the chain your wallet is using.',
      });
      return;
    }

    if (!isAccountDeployed) {
      setError({
        title: 'Create your smart account first',
        msg: 'handleOps cannot run against an empty address. Open Create account, deploy, then send.',
      });
      return;
    }

    if (!amount || parseFloat(amount) <= 0) {
      setError({ title: 'Enter an amount', msg: `Type how much ${symbol} to send from your smart account.` });
      return;
    }
    const amt = amount;

    if (parseFloat(amt) > rawSmartAccountBalance) {
      setError({
        title: 'Not enough in your smart account',
        msg:
          'Your smart account holds ' + smartAccountBalance + ', but you want to send ' + amt + ' ' + symbol + '. Transfers come from the smart account, not ' +
          'your MetaMask wallet. Add funds first with a 0.05, 0.1, or custom deposit.',
      });
      return;
    }

    if (isPq && signaturesLeft <= 0) {
      setError({
        title: 'Out of quantum-safe signatures',
        msg: 'All 16 signatures in this W-OTS+ key batch are used. Reseed a fresh batch on the Security or Settings page.',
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
    const sigsBefore = signaturesLeft;

    setSending(true);
    try {
      const result = await wallet.sendTransferAction({
        recipient: normalizedRecipient,
        amount: amt,
        usePaymaster: isPaymasterActive,
      });
      setReceipt({
        txHash: result.txHash,
        userOpHash: result.userOpHash,
        actualGasUsed: result.actualGasUsed,
        amount: amt,
        recipient: normalizedRecipient,
        expended: isPq
          ? 'Leaf consumed — ' + Math.max(0, sigsBefore - 1) + ' signatures remaining in Batch #' + keyBatch
          : 'Classical secp256k1 signature — unlimited remaining',
      });
    } catch (err) {
      console.error('Transfer execution error:', err);
      const errMsg = err?.shortMessage || err?.message || 'Transfer failed';
      const title = err?.code === 'INFRA_MISSING' || err?.code === 'FALLBACK_ACCOUNT'
        ? 'Transfer did not execute'
        : err?.isUserOpMissing
          ? 'Explorer success is not a transfer'
          : err?.isUserOpReverted
            ? 'UserOp inner call failed'
            : 'Transaction failed';
      const errObj = {
        title,
        msg: errMsg,
        txHash: err?.txHash,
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

  return (
    <Layout>
      <div className="page">
        <PageAura />
        <div className="container">
          <SetupStepper current={4} onGo={navigate} />
          <ActionReadyBanner />
          <div className="page-head row between" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div>
              <div className="eyebrow">Step 4 of 4 · Send</div>
              <h1>Send {symbol}</h1>
              <p>Enter who to pay and how much. We'll sign it {isPq ? 'with your quantum-safe key' : 'with your wallet'} and show you the receipt.</p>
            </div>
            <div className="row-wrap">
              <Badge tone={isPq ? 'green' : 'amber'} dot={isPq ? '' : 'amber'}>{isPq ? 'Quantum-safe signing' : 'Classic signing'}</Badge>
              <Badge>{isPq ? signaturesLeft + ' signatures left' : 'Unlimited signatures'}</Badge>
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

          <Stagger onMount className="grid grid-main" stagger={0.1}>
            <StaggerItem className="stack">
              {/* Funding */}
              <div className="card dash-balance" id="smart-account-funding-card">
                <div>
                  <div className="label">Smart account balance</div>
                  <div className="stat-value" style={{ fontSize: 40 }} id="card-smart-balance-val">
                    <AnimatedNumber value={parseFloat(smartAccountBalance) || 0} decimals={4} startOnView={false} suffix={` ${symbol}`} />
                  </div>
                  <div className="text-muted mt-8">
                    Sent from your smart account ({shortSmartAddress ? <span className="mono" id="card-smart-addr-short">{shortSmartAddress}</span> : <span id="card-smart-addr-short">not created yet</span>}). Your
                    wallet has <strong id="card-eoa-balance-val">{balance || '—'}</strong>. Need gas? <FaucetLink />
                  </div>
                </div>
                {!isAccountDeployed ? (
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
                    <Alert tone={depositMsg.tone} onClose={() => setDepositMsg(null)}>
                      {depositMsg.text}
                      {depositMsg.txHash && (
                        <>
                          {' '}
                          <a href={getExplorerTxUrl(depositMsg.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">View transaction ↗</a>
                        </>
                      )}
                    </Alert>
                  </div>
                )}
              </div>

              <div className="card">
                {/* Recipient */}
                <div className="field">
                  <label className="field-label" htmlFor="recipient-input">1. Recipient address</label>
                  <input
                    id="recipient-input"
                    className={'input mono ' + (recValid === true ? 'ok' : recValid === false ? 'bad' : '')}
                    type="text"
                    placeholder="0x…"
                    autoComplete="off"
                    spellCheck={false}
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                  />
                  <span className="field-help" id="resolved-badge">
                    {recValid === null && 'Paste a 0x wallet address (42 characters).'}
                    {recValid === true && <span className="text-green">✓ Valid address</span>}
                    {recValid === false && <span className="text-red">This doesn't look like a valid 0x address yet.</span>}
                  </span>
                </div>

                <hr className="divider" />

                {/* Amount */}
                <div className="field">
                  <div className="row between">
                    <label className="field-label" htmlFor="transfer-amount-input">2. Amount</label>
                    <span className="text-muted">
                      Available: <strong id="smart-account-available-amt">{smartAccountBalance || `0.0000 ${symbol}`}</strong>
                    </span>
                  </div>
                  <div className="input-wrap">
                    <input
                      id="transfer-amount-input"
                      className={'input input-amount ' + (overBalance ? 'bad' : '')}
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
                    <button type="button" className="chip" onClick={() => setQuickAmount(1)}>Max</button>
                  </div>
                  {overBalance && (
                    <Alert tone="warn" title="Amount is more than your smart account balance">
                      Smart account holds <strong>{smartAccountBalance}</strong>, you entered <strong>{amount || '0'} {symbol}</strong>. The transfer would
                      fail, so deposit more first.
                    </Alert>
                  )}
                </div>

                <hr className="divider" />
                <p className="text-muted mt-0">
                  <Icon name="lock" size={14} className="inline" /> Testnet prototype: W-OTS+ private seeds are kept in this browser's storage.
                </p>
              </div>
            </StaggerItem>

            {/* Review */}
            <StaggerItem className="stack">
              <div className="card">
                <h3>3. Review & send</h3>
                <div className="kv">
                  <div className="kv-row"><span>You send</span><span><strong id="summary-amount">{amount || '0.00'}</strong> <span id="summary-ticker">{ticker}</span></span></div>
                  <div className="kv-row">
                    <span>To</span>
                    <span className={recTrim ? 'mono text-sm' : 'text-muted'} id="summary-recipient">
                      {recTrim ? (recTrim.length > 18 ? recTrim.slice(0, 10) + '...' + recTrim.slice(-6) : recTrim) : 'Not set'}
                    </span>
                  </div>
                  <div className="kv-row"><span>Signed with</span><span id="summary-validator">{isPq ? 'W-OTS+ (post-quantum)' : 'ECDSA (classic)'}</span></div>
                  <div className="kv-row"><span>Computation gas</span><span id="summary-gas-cost">{currentGasInfo.gasUnits} gas (paymaster-sponsored)</span></div>
                  <div className="kv-row"><span>Gas overhead</span><span id="summary-gas-overhead" className="text-sm">{currentGasInfo.overhead}</span></div>
                  <div className="kv-row"><span>Inner UserOp fee</span><span>Paymaster (EntryPoint deposit)</span></div>
                  <div className="kv-row"><span>Outer handleOps gas</span><span>Paid by your wallet</span></div>
                  <div className="kv-row">
                    <span>Signatures left</span>
                    <span id="summary-signatures-remaining">
                      {isPq ? (
                        <>
                          {signaturesLeft} / 16 (Batch #{keyBatch}) {isKeyLowWarning && <Badge tone="red">Low</Badge>}
                        </>
                      ) : (
                        'Unlimited (Classical EVM)'
                      )}
                    </span>
                  </div>
                </div>

                <AnimatePresence>
                {error && (
                  <motion.div className="mt-16" id="userop-error-banner" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                    <Alert tone="error" title={error.title} onClose={() => setError(null)}>
                      <span className="text-sm">{error.msg}</span>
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
                  <Button
                    size="lg"
                    block
                    arrow={!sending}
                    id="broadcast-cta-button"
                    loading={sending}
                    onClick={() => {
                      if (!isConnected) {
                        openModal();
                        return;
                      }
                      if (!isAccountDeployed) {
                        navigate('/create-account');
                        return;
                      }
                      triggerTransactionSigning();
                    }}
                  >
                    {!isConnected
                      ? 'Connect wallet to send'
                      : !isAccountDeployed
                      ? 'Create your smart account first'
                      : sending
                      ? isPq
                        ? 'Signing with W-OTS+ (2,304 bytes)…'
                        : 'Confirm in your wallet…'
                      : 'Confirm & send'}
                  </Button>
                  <p className="text-muted text-xs center mt-8 mb-0">
                    {isPq ? 'Your post-quantum signature is generated locally on this device.' : 'You will confirm the UserOp in your wallet.'}
                  </p>
                </div>
                <p className="text-muted text-xs mt-16 mb-0">
                  *Testnet direct relay: your wallet broadcasts handleOps (outer gas paid by the caller); the paymaster contract sponsors the inner
                  UserOp execution.
                </p>
              </div>

              <details className="disclosure">
                <summary>What happens when I press send?</summary>
                <div className="disclosure-body text-body text-sm stack-sm">
                  <div><strong>1. Sign.</strong> {isPq ? 'A one-time W-OTS+ key signs your transfer locally.' : 'Your wallet signs the UserOp with ECDSA.'}</div>
                  <div><strong>2. Submit.</strong> The signed UserOperation goes to the EntryPoint ({contractAddresses.entryPoint.slice(0, 6)}...{contractAddresses.entryPoint.slice(-4)}).</div>
                  <div><strong>3. Settle.</strong> Your smart account sends the {symbol}, and the paymaster sponsors the execution gas.</div>
                </div>
              </details>
            </StaggerItem>
          </Stagger>
        </div>
      </div>

      <TxModal
        id="tx-receipt-modal"
        labelledBy="receipt-title"
        open={sending || !!receipt || !!modalError}
        status={receipt ? 'success' : modalError ? 'error' : 'pending'}
        steps={txSteps}
        stage={txStage}
        pendingTitle={isPq ? 'Signing quantum-safe…' : 'Confirm in your wallet…'}
        pendingNote={'Sending ' + (amount || '0.001') + ' ' + ticker + ' to ' + (recTrim.length > 18 ? recTrim.slice(0, 8) + '...' + recTrim.slice(-6) : recTrim)}
        error={modalError}
        onClose={receipt ? closeReceipt : () => setModalError(null)}
      >
        {receipt && (
          <>
              <div className="center">
                <h2 id="receipt-title" style={{ fontSize: 28, margin: 0 }}>Sent!</h2>
                <div className="stat-value mt-8" style={{ fontSize: 44 }} id="modal-receipt-amount">
                  <AnimatedNumber value={parseFloat(receipt.amount) || 0} decimals={String(receipt.amount).split('.')[1]?.length || 0} duration={0.9} startOnView={false} /><span className="stat-unit">{ticker}</span>
                </div>
                <p className="text-muted mt-8">Mined on {chainConfig.name}{isPq ? ', signed with your quantum-safe key' : ''}.</p>
              </div>
              <div className="card-soft kv mt-16" style={{ padding: '6px 18px' }}>
                <div className="kv-row"><span>To</span><span className="mono text-xs break" id="modal-receipt-recipient">{receipt.recipient}</span></div>
                <div className="kv-row"><span>Network fee</span><span>Sponsored UserOp (BasicPaymaster)</span></div>
                <div className="kv-row">
                  <span>Gas used</span>
                  <span id="modal-measured-gas">
                    {receipt.actualGasUsed ? Number(receipt.actualGasUsed).toLocaleString() + ' gas (mined on-chain)' : isPq ? '~466,000 gas (~3.4×)' : '~136,000 gas'}
                  </span>
                </div>
                <div className="kv-row"><span>Key used</span><span className="text-sm" id="modal-expended-ots">{receipt.expended}</span></div>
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
                  <Button block arrow onClick={() => window.open(getExplorerTxUrl(receipt.txHash, chainConfig.chainId), '_blank')}>View on explorer</Button>
                )}
                <div className="row">
                  <Button variant="secondary" block icon="printer" onClick={() => window.print()}>Print receipt</Button>
                  <Button variant="secondary" block onClick={closeReceipt}>Done</Button>
                </div>
              </div>
          </>
        )}
      </TxModal>
    </Layout>
  );
}
