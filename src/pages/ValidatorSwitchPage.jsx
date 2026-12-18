import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { getExplorerTxUrl } from '../contracts/addresses';
import { Alert, Badge, Button, SetupStepper, ActionReadyBanner, AddressCopy, ErrorDetails, actionBusyLabel, WotsBurnNote, WotsRotationPrompt, FaucetLink, formatBalance } from '../components/ui';
import { humanizeUserError, isCanceledByUser } from '../utils/userErrors';
import { AnimatePresence, motion } from 'framer-motion';
import { Stagger, StaggerItem, TxSteps, SuccessBurst, ErrorMark, useTxStages, SPRING, EASE } from '../motion';
import { PageAura } from '../components/Atmosphere';

export default function ValidatorSwitchPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    isConnected,
    openModal,
    activeValidator,
    signaturesLeft,
    keyBatch,
    isKeyLowWarning,
    isLastKeyReserved,
    reseedKeyAction,
    gasEstimates,
    isAccountDeployed,
    isCorrectChain,
    chainConfig,
    nextSetupPath,
    needsMigration,
    isFactoryAccountDeployed,
    isAccountStateLoading,
    isPaymasterSponsored,
    smartAccountBalance,
    rawSmartAccountBalance,
    depositAction,
    nativeSymbol,
  } = wallet;
  const symbol = nativeSymbol || chainConfig.symbol;

  const [scheme, setScheme] = useState('pq');
  const [showEngineSwitcher, setShowEngineSwitcher] = useState(false);
  const innerFeeLabel = isPaymasterSponsored ? 'Sponsored (allowlisted)' : 'Paid from your smart account balance';
  const innerFeeBadge = isPaymasterSponsored ? 'Fees: sponsored (allowlisted)' : 'Fees: paid from your smart account';
  const [switchState, setSwitchState] = useState({ status: 'idle' }); // idle | pending | success | error
  const [reseed, setReseed] = useState({ status: 'idle' });
  const [depositing, setDepositing] = useState(false);
  const [customDeposit, setCustomDeposit] = useState('');
  const [depositMsg, setDepositMsg] = useState(null);
  const needsAccountGas = !isPaymasterSponsored;
  const accountGasBal = Number.isFinite(rawSmartAccountBalance) ? rawSmartAccountBalance : 0;
  const accountNeedsDeposit = needsAccountGas && accountGasBal < 0.001;
  const switchStage = useTxStages(switchState.status === 'pending', 3, [1400, 3200]);
  const switchSteps = [
    { label: scheme === 'pq' ? 'Signing the UserOp' : 'Signing in your wallet', sub: 'Approve setValidator on your smart account' },
    { label: 'Submitting UserOp', sub: 'handleOps to the EntryPoint' },
    { label: `Confirming on ${chainConfig.shortName}`, sub: 'Waiting for the block' },
  ];

  useEffect(() => {
    if (isAccountStateLoading) return;
    if (
      isConnected &&
      isCorrectChain &&
      (!isAccountDeployed || (needsMigration && !isFactoryAccountDeployed))
    ) {
      navigate(nextSetupPath || '/create-account', { replace: true });
    }
  }, [
    isConnected,
    isCorrectChain,
    isAccountDeployed,
    needsMigration,
    isFactoryAccountDeployed,
    isAccountStateLoading,
    navigate,
    nextSetupPath,
  ]);

  useEffect(() => {
    setSwitchState((s) => (s.status === 'error' || s.status === 'info' ? { status: 'idle' } : s));
  }, [scheme]);

  const isCurrentPq = activeValidator === 'pq';
  const sameScheme = scheme === (isCurrentPq ? 'pq' : 'ecdsa');
  const mustCreate = !isAccountDeployed || (needsMigration && !isFactoryAccountDeployed);
  const showSwitcher = isCurrentPq || showEngineSwitcher;

  useEffect(() => {
    if (!isCurrentPq && !showEngineSwitcher) setScheme('pq');
  }, [isCurrentPq, showEngineSwitcher]);

  const handleDeposit = async (amt) => {
    if (!isCorrectChain) {
      setDepositMsg({
        tone: 'error',
        title: 'Wrong network',
        text: 'Switch to QMS Testnet, Base Sepolia, or Arbitrum Sepolia first.',
      });
      return;
    }
    if (mustCreate) {
      setDepositMsg({
        tone: 'error',
        title: 'Create your account first',
        text: 'There is no live smart account to deposit into yet.',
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
    setDepositMsg(null);
    try {
      const res = await depositAction(value);
      setDepositMsg({
        tone: 'success',
        title: 'Smart account funded',
        text: `Deposited ${formatBalance(value, symbol)}. You can turn on Winternitz OTS now.`,
        txHash: res?.txHash,
      });
      setCustomDeposit('');
    } catch (err) {
      const info = humanizeUserError(err);
      setDepositMsg({ tone: 'error', title: info.title, text: info.message, next: info.next, error: err });
    } finally {
      setDepositing(false);
    }
  };

  const handleReseed = async () => {
    if (!isConnected) {
      openModal();
      return;
    }
    if (mustCreate) {
      navigate('/create-account');
      return;
    }
    if (accountNeedsDeposit) {
      setReseed({
        status: 'error',
        error: Object.assign(new Error('Deposit native tokens to the smart account first. This UserOp is paid from the smart account.'), {
          code: 'ACCOUNT_PREFUND_LOW',
        }),
      });
      return;
    }
    if (activeValidator !== 'pq') {
      setReseed({
        status: 'error',
        error: new Error('Reseed only works while Winternitz OTS is active. Switch to Winternitz OTS first.'),
      });
      return;
    }
    setReseed({ status: 'pending' });
    try {
      const res = await reseedKeyAction();
      setReseed({
        status: 'success',
        nextBatch: res.nextBatch,
        txHash: res.txHash,
        note: res.previousKeyUsed ? 'The earlier attempt already used a one-time key.' : '',
      });
    } catch (err) {
      console.error('Reseed error:', err);
      if (isCanceledByUser(err)) {
        setReseed({ status: 'idle' });
        return;
      }
      setReseed({ status: 'error', error: err });
    }
  };

  const onActivateClick = async () => {
    if (!isConnected) {
      openModal();
      return;
    }
    if (mustCreate) {
      navigate('/create-account');
      return;
    }
    if (sameScheme) {
      setSwitchState({
        status: 'info',
        msg: isCurrentPq
          ? 'Winternitz OTS is already active. Select Standard ECDSA if you want to switch.'
          : 'ECDSA is already active. Select Quantum-safe Winternitz OTS if you want to switch.',
      });
      return;
    }
    if (isCurrentPq && scheme === 'ecdsa' && isLastKeyReserved) {
      setSwitchState({
        status: 'info',
        msg: 'The last one-time key is saved to start a new batch. Start a new key batch, then switch to ECDSA.',
      });
      return;
    }
    if (accountNeedsDeposit) {
      setSwitchState({
        status: 'error',
        error: Object.assign(
          new Error(
            `The paymaster is not sponsoring this account, and the smart account needs native token for UserOp gas. Deposit about 0.05 ${symbol} to the smart account, then try again.`
          ),
          { code: 'ACCOUNT_PREFUND_LOW' }
        ),
      });
      return;
    }
    setSwitchState({ status: 'pending' });
    try {
      const result = await wallet.switchValidatorAction(scheme, isPaymasterSponsored);
      setSwitchState({
        status: 'success',
        txHash: result?.txHash,
        userOpHash: result?.userOpHash,
        note: result?.previousKeyUsed ? 'The earlier attempt already used a one-time key.' : '',
      });
    } catch (err) {
      console.error('Validator switch error:', err);
      if (isCanceledByUser(err)) {
        setSwitchState({ status: 'idle' });
        return;
      }
      if (err?.code === 'ALREADY_ACTIVE') {
        setSwitchState({
          status: 'info',
          msg: err.message,
        });
        return;
      }
      setSwitchState({
        status: 'error',
        error: err,
        txHash: err?.txHash,
      });
    }
  };

  const ecdsaBlockedByLastKey = isCurrentPq && scheme === 'ecdsa' && isLastKeyReserved && reseed.status !== 'success';
  const sigBadge = !isCurrentPq && reseed.status !== 'success'
    ? 'Not active yet'
    : reseed.status === 'success'
      ? '16 / 16 (Batch #' + reseed.nextBatch + ')'
      : signaturesLeft + ' / 16 (Batch #' + keyBatch + ')';
  const pqGas = gasEstimates?.pq;
  const ecGas = gasEstimates?.ecdsa;
  const estimate =
    scheme === 'pq'
      ? { base: '~466,000', subsidy: innerFeeLabel, net: 'Paid by your wallet' }
      : { base: '~136,000', subsidy: innerFeeLabel, net: 'Paid by your wallet' };

  return (
    <Layout>
      <div className="page">
        <PageAura />
        <div className="container">
          <SetupStepper current={3} onGo={navigate} />
          <ActionReadyBanner />
          <WotsBurnNote />
          <WotsRotationPrompt loading={reseed.status === 'pending'} onReseed={handleReseed} />
          <div className="page-head row between" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div>
              <div className="eyebrow">{isCurrentPq ? 'Step 3 of 4 · Winternitz OTS' : 'Step 3 of 4 · Turn on Winternitz OTS'}</div>
              <h1>{isCurrentPq ? 'Winternitz OTS is on' : 'Turn on Winternitz OTS'}</h1>
              <p>
                {isCurrentPq
                  ? 'This account already signs with Winternitz OTS. You can keep it, reseed a new key batch, or switch back to ECDSA.'
                  : 'Turn on hash-based one-time signatures for this account. Your address and funds stay the same.'}
              </p>
            </div>
            <div className="card-flat" style={{ minWidth: 240 }}>
              <div className="label">Current protection</div>
              <div style={{ fontWeight: 600, marginTop: 4 }} id="current-protection-title">
                {isCurrentPq ? 'Winternitz OTS' : 'ECDSA (secp256k1)'}
              </div>
              <div className="mt-8" id="current-protection-status">
                {isCurrentPq ? <Badge tone="green" dot="">Quantum resistant</Badge> : <Badge tone="amber" dot="amber">Classical EVM</Badge>}
              </div>
            </div>
          </div>



          <Stagger onMount stagger={0.1}>
          <StaggerItem className="card">
            {!showSwitcher ? (
              <>
                <h3>1. Turn on Winternitz OTS</h3>
                <p className="text-muted mt-0">Your account is live on ECDSA. Activate hash-based one-time signatures on this same address.</p>
                <div className="card-soft" style={{ padding: 16 }}>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <Badge tone="pink">Recommended</Badge>
                    <Badge tone="amber">ECDSA active now</Badge>
                  </div>
                  <h3 className="mt-8">Quantum-safe Winternitz OTS</h3>
                  <p className="text-muted mb-0">
                    Hash-based signatures over keccak256, with 16 one-time signatures per batch. You will set a passphrase, download one encrypted backup, then sign one transaction.
                  </p>
                  <div className="option-meta mt-8">
                    <Badge>{innerFeeBadge}</Badge>
                    <Badge>Protection: quantum-resistant</Badge>
                    <Badge>
                      <span id="card-pq-signatures-badge">Signatures left: {sigBadge}</span>
                    </Badge>
                  </div>
                </div>
                <button
                  type="button"
                  className="link-btn mt-16"
                  id="btn-advanced-engine"
                  onClick={() => setShowEngineSwitcher(true)}
                >
                  Advanced / Switch engine
                </button>
              </>
            ) : (
              <>
            <h3>1. Select a security engine</h3>
            <p className="text-muted mt-0">You can switch at any time, with no downtime.</p>
            <div className="stack-sm">
              <button type="button" id="card-mldsa" className={'option ' + (scheme === 'pq' ? 'selected' : '')} onClick={() => setScheme('pq')}>
                {scheme === 'pq' && <motion.span layoutId="validator-sel" className="sel-ring" transition={SPRING} />}
                <div className="option-head">
                  <div>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <Badge tone="pink">Recommended</Badge>
                      {isCurrentPq && <Badge tone="green">Active</Badge>}
                    </div>
                    <h3 className="mt-8">Quantum-safe Winternitz OTS</h3>
                  </div>
                  <span className="radio" />
                </div>
                <p className="text-muted mb-0">
                  Hash-based signatures over keccak256, with 16 one-time signatures per batch. Resistant to Shor's quantum algorithm.
                </p>
                <div className="option-meta">
                  <Badge>{innerFeeBadge}</Badge>
                  <Badge>Protection: quantum-resistant</Badge>
                  <Badge tone={isKeyLowWarning && reseed.status !== 'success' ? 'red' : ''}>
                    <span id="card-pq-signatures-badge">Signatures left: {sigBadge}</span>
                  </Badge>
                </div>
              </button>

              <button type="button" id="card-ecdsa" className={'option ' + (scheme === 'ecdsa' ? 'selected' : '')} onClick={() => setScheme('ecdsa')}>
                {scheme === 'ecdsa' && <motion.span layoutId="validator-sel" className="sel-ring" transition={SPRING} />}
                <div className="option-head">
                  <div>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <Badge>Classic</Badge>
                      {!isCurrentPq && <Badge tone="green">Active</Badge>}
                    </div>
                    <h3 className="mt-8">Standard ECDSA</h3>
                  </div>
                  <span className="radio" />
                </div>
                <p className="text-muted mb-0">The classic Ethereum-style key. Familiar and cheap, but vulnerable to future quantum computers.</p>
                <div className="option-meta">
                  <Badge>{innerFeeBadge}</Badge>
                  <Badge tone="amber">Protection: vulnerable to Shor's</Badge>
                </div>
              </button>

              <button type="button" id="card-sphincs" className="option" disabled title="Coming soon">
                <div className="option-head">
                  <div>
                    <Badge>Coming soon</Badge>
                    <h3 className="mt-8">SLH-DSA / SPHINCS+ (stateless)</h3>
                  </div>
                  <span className="radio" />
                </div>
                <p className="text-muted mb-0">Stateless hash signatures for long-term cold storage. On the roadmap.</p>
              </button>
            </div>
              </>
            )}

            <hr className="divider" />
            <div className="row-wrap between">
              <div>
                <div style={{ fontWeight: 600 }}>Need fresh quantum-safe keys?</div>
                <div className="text-muted">Reseeding creates a new batch of 16 one-time signatures.</div>
              </div>
              <Button variant="outline" icon="refresh" id="btn-card-reseed" loading={reseed.status === 'pending'} disabled={mustCreate || activeValidator !== 'pq' || reseed.status === 'pending'} onClick={handleReseed}>
                {reseed.status === 'pending' ? 'Signing…' : 'Reseed / rotate keys'}
              </Button>
            </div>
            {reseed.status === 'success' && (
              <div className="mt-16">
                <Alert tone="success" title={'Key batch #' + reseed.nextBatch + ' generated'}>
                  Signatures reset to 16 / 16.{' '}
                  {reseed.note ? <>{reseed.note} </> : null}
                  <a href={getExplorerTxUrl(reseed.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">View transaction ↗</a>
                </Alert>
              </div>
            )}
            {reseed.status === 'error' && (
              <div className="mt-16">
                <Alert tone="error" title={humanizeUserError(reseed.error).title} onClose={() => setReseed({ status: 'idle' })}>
                  <ErrorDetails error={reseed.error} />
                </Alert>
              </div>
            )}
          </StaggerItem>

          <StaggerItem className="grid grid-2 mt-24">
            <div className="card">
              <h3>2. Confirm the switch</h3>
              <p className="text-muted mt-0">
                {sameScheme
                  ? 'This scheme is already active. Pick the other one to switch. No transaction is needed.'
                  : scheme === 'pq'
                    ? "You'll set a passphrase, save an encrypted backup, then sign one UserOperation that calls setValidator. Your address stays the same."
                    : isLastKeyReserved
                    ? 'The last one-time key is saved to start a new batch. Start a new key batch first, then switch to ECDSA.'
                    : "You'll sign one UserOperation that calls setValidator on your smart account. Your address stays the same."}
              </p>
              <div className="kv">
                <div className="kv-row"><span>Switch to</span><span>{scheme === 'pq' ? 'Quantum-safe Winternitz OTS' : 'Standard ECDSA'}</span></div>
                <div className="kv-row"><span>Gas per signature</span><motion.span id="metric-base" key={'base' + scheme} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>{estimate.base}</motion.span></div>
                <div className="kv-row"><span>Inner UserOp fee</span><motion.span id="metric-subsidy" key={'subsidy' + scheme} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>{estimate.subsidy}</motion.span></div>
                <div className="kv-row"><span>Outer handleOps gas</span><motion.span id="metric-net" key={'net' + scheme} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>{estimate.net}</motion.span></div>
                {needsAccountGas ? (
                  <div className="kv-row">
                    <span>Smart account</span>
                    <span>{smartAccountBalance || formatBalance(0, symbol)}</span>
                  </div>
                ) : null}
              </div>

              {needsAccountGas && isAccountDeployed && (
                <div className="mt-16">
                  <Alert tone={accountNeedsDeposit ? 'warn' : 'pink'} title={accountNeedsDeposit ? 'Deposit before this switch' : 'This account pays UserOp gas'}>
                    The paymaster is allowlist-only. Inner UserOp gas comes from the smart account. Need test tokens? <FaucetLink />
                  </Alert>
                  <div className="deposit-bar mt-16">
                    <span className="label" style={{ width: '100%' }}>Deposit from wallet</span>
                    <button type="button" className="chip" disabled={depositing} onClick={() => handleDeposit('0.05')}>
                      0.05 {symbol}
                    </button>
                    <button type="button" className="chip" disabled={depositing} onClick={() => handleDeposit('0.1')}>
                      0.1 {symbol}
                    </button>
                    <form
                      className="deposit-custom"
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleDeposit(customDeposit);
                      }}
                    >
                      <div className="input-wrap">
                        <input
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
                      <Button type="submit" variant="outline" icon="plus" loading={depositing} disabled={depositing}>
                        {depositing ? 'Depositing…' : 'Deposit'}
                      </Button>
                    </form>
                  </div>
                  {depositMsg && (
                    <div className="mt-16">
                      <Alert tone={depositMsg.tone} title={depositMsg.title} onClose={() => setDepositMsg(null)}>
                        {depositMsg.text}
                        {depositMsg.next ? <div className="text-sm mt-8">{depositMsg.next}</div> : null}
                        {depositMsg.error ? <ErrorDetails error={depositMsg.error}><></></ErrorDetails> : null}
                        {depositMsg.txHash && (
                          <div className="mt-8">
                            <a href={getExplorerTxUrl(depositMsg.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">
                              View transaction ↗
                            </a>
                          </div>
                        )}
                      </Alert>
                    </div>
                  )}
                </div>
              )}

              <div id="switch-feedback-box" className="mt-16">
                {switchState.status === 'pending' && (
                  <motion.div className="card-soft" style={{ padding: 16 }} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>
                    <TxSteps steps={switchSteps} stage={switchStage} status="pending" />
                  </motion.div>
                )}
                {switchState.status === 'success' && <div className="center" style={{ marginBottom: 8 }}><SuccessBurst size={72} /></div>}
                {switchState.status === 'success' && (
                  <Alert tone="success" title={`Validator switch confirmed on ${chainConfig.name} ✓`}>
                    {switchState.txHash && (
                      <div className="row-wrap" style={{ gap: 6 }}>
                        Tx: <AddressCopy value={switchState.txHash} chars={10} tail={8} />
                        <a id="switch-tx-link" href={getExplorerTxUrl(switchState.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">↗</a>
                      </div>
                    )}
                    {switchState.userOpHash && (
                      <div>
                        UserOp: <span id="switch-userop-hash"><AddressCopy value={switchState.userOpHash} chars={10} tail={8} /></span>
                      </div>
                    )}
                    <div className="text-sm mt-8">Inner UserOp fee: {innerFeeLabel}.</div>
                    {switchState.note ? <div className="text-sm mt-8">{switchState.note}</div> : null}
                    <div className="stack-sm mt-8">
                      {scheme === 'pq' ? (
                        <Button size="sm" variant="dark" block onClick={() => navigate('/send-transfer')}>
                          Continue to Send
                        </Button>
                      ) : null}
                      <Button size="sm" variant="secondary" block onClick={() => navigate('/dashboard')}>
                        Go to dashboard
                      </Button>
                    </div>
                  </Alert>
                )}
                {switchState.status === 'info' && (
                  <Alert tone="pink" title="Already active" onClose={() => setSwitchState({ status: 'idle' })}>
                    <span id="switch-status-msg">{switchState.msg}</span>
                  </Alert>
                )}
                {switchState.status === 'error' && <div className="center" style={{ marginBottom: 8 }}><ErrorMark size={60} /></div>}
                {switchState.status === 'error' && (
                  <Alert tone="error" title={humanizeUserError(switchState.error).title} onClose={() => setSwitchState({ status: 'idle' })}>
                    <span id="switch-status-msg"><ErrorDetails error={switchState.error} /></span>
                    {switchState.txHash && (
                      <div className="mt-8">
                        <a href={getExplorerTxUrl(switchState.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">
                          View failed transaction ↗
                        </a>
                      </div>
                    )}
                  </Alert>
                )}
              </div>

              <div className="stack-sm mt-16">
                <Button
                  size="lg"
                  block
                  arrow={
                    isConnected &&
                    !mustCreate &&
                    !sameScheme &&
                    !ecdsaBlockedByLastKey &&
                    switchState.status !== 'pending' &&
                    switchState.status !== 'success'
                  }
                  variant={switchState.status === 'success' ? 'success' : mustCreate || sameScheme || ecdsaBlockedByLastKey ? 'secondary' : 'primary'}
                  loading={switchState.status === 'pending'}
                  disabled={switchState.status === 'success' || switchState.status === 'pending' || (isConnected && !mustCreate && sameScheme) || ecdsaBlockedByLastKey || (isConnected && !mustCreate && !sameScheme && accountNeedsDeposit)}
                  onClick={onActivateClick}
                >
                  {!isConnected
                    ? 'Connect wallet to continue'
                    : mustCreate
                    ? 'Create your smart account first'
                    : switchState.status === 'pending'
                    ? actionBusyLabel(switchStage)
                    : switchState.status === 'success'
                    ? scheme === 'pq'
                      ? 'Winternitz OTS is on ✓'
                      : 'Switched to Standard ECDSA ✓'
                    : accountNeedsDeposit && !sameScheme
                    ? 'Deposit to the smart account first'
                    : switchState.status === 'error'
                    ? 'Try again'
                    : sameScheme
                    ? isCurrentPq
                      ? 'Already using Winternitz OTS'
                      : 'Already using ECDSA'
                    : ecdsaBlockedByLastKey
                    ? 'Start a new key batch first'
                    : scheme === 'pq'
                    ? 'Turn on Winternitz OTS'
                    : 'Switch to ECDSA'}
                </Button>
                <Button variant="secondary" block onClick={() => navigate('/dashboard')}>Keep current settings</Button>
              </div>
            </div>

            <div className="card">
              <h3>Gas comparison</h3>
              <p className="text-muted mt-0">Quantum-safe checks cost more gas because they run hash chains on-chain.</p>
              <div className="kv">
                <div className="kv-row"><span>ECDSA classic</span><span>{ecGas?.gasUnits || '~136,000'} ({innerFeeLabel})</span></div>
                <div className="kv-row"><span>Winternitz OTS hash-based</span><span>{pqGas?.gasUnits || '~466,000'} ({innerFeeLabel})</span></div>
                <div className="kv-row"><span>Overhead</span><span>~3.4× (67 hash chains)</span></div>
                <div className="kv-row"><span>Inner UserOp fee</span><span>{innerFeeLabel}</span></div>
              </div>
              <p className="text-muted text-xs mb-0 mt-16">
                *Hash-based signatures execute 67 keccak256 hash chains on-chain, needing about 3.4× more gas than an ECDSA UserOp.
                Inner UserOp gas is {isPaymasterSponsored ? 'sponsored because this account is allowlisted' : 'paid from your smart account balance'}.
                Outer handleOps gas is paid by your wallet.
              </p>
            </div>
          </StaggerItem>
          </Stagger>
        </div>
      </div>
    </Layout>
  );
}
