import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { getExplorerTxUrl, getExplorerAddressUrl } from '../contracts/addresses';
import { Alert, Badge, Button, Icon, SetupStepper, WalletLogo, WalletLogoRow, LiveNet, detectInjectedWallet, ActionReadyBanner, MigrateAccountBanner, FundsWaitingBanner, AddressCopy, ErrorDetails, actionBusyLabel } from '../components/ui';
import { humanizeUserError } from '../utils/userErrors';
import { AnimatePresence, motion } from 'framer-motion';
import { Stagger, StaggerItem, TxSteps, SuccessBurst, ErrorMark, useTxStages, SPRING, EASE } from '../motion';
import { PageAura } from '../components/Atmosphere';

export default function CreateAccountPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const { smartAccountAddress, isConnected, address, openModal, isAccountDeployed, isCorrectChain, activeValidator, isLegacyBricked, stuckFallback, chainConfig, nativeSymbol, contractAddresses, needsMigration, factoryPredictedAddress, nextSetupPath, activeChainId, isAccountStateLoading } = wallet;
  const symbol = nativeSymbol || chainConfig.symbol;
  const factory = contractAddresses.accountFactory;

  const [scheme, setScheme] = useState(activeValidator === 'ecdsa' ? 'ecdsa' : 'pq');
  const [status, setStatus] = useState('idle'); // idle | pending | success | error
  const [errorMsg, setErrorMsg] = useState('');
  const [errorRaw, setErrorRaw] = useState(null);
  const [result, setResult] = useState(null);
  const [logs, setLogs] = useState([
    { tone: 'grey', msg: 'Ready to deploy your Quantum Safe smart account.' },
    { tone: 'grey', msg: 'Pick your security above, then press Create smart account.' },
  ]);
  const logRef = useRef(null);
  const deployStage = useTxStages(status === 'pending', 3, [1500, 3400]);
  const deploySteps = [
    { label: 'Confirm in your wallet', sub: 'Approve the createAccount transaction' },
    { label: 'Creating account via factory', sub: 'The factory deploys your account at a predicted address' },
    { label: `Confirming on ${chainConfig.shortName}`, sub: `Waiting for the block (chain ${chainConfig.chainId})` },
  ];

  const log = (msg, tone = 'grey') => setLogs((l) => [...l, { msg, tone }]);

  useEffect(() => {
    setScheme(activeValidator === 'ecdsa' ? 'ecdsa' : 'pq');
  }, [activeValidator]);

  useEffect(() => {
    if (isAccountStateLoading) return undefined;
    if (isConnected && isAccountDeployed && !needsMigration && status === 'idle') {
      const t = setTimeout(() => navigate(nextSetupPath || '/validator-switch', { replace: true }), 800);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [isConnected, isAccountDeployed, needsMigration, status, navigate, nextSetupPath, isAccountStateLoading]);

  useEffect(() => {
    setStatus('idle');
    setErrorMsg('');
    setErrorRaw(null);
    setResult(null);
  }, [activeChainId]);

  useEffect(() => {
    if (isAccountDeployed && smartAccountAddress) {
      log('Smart account verified on-chain at ' + smartAccountAddress, 'green');
    } else if (isLegacyBricked && smartAccountAddress) {
      log('Legacy notice: upgraded to a clean smart account (salt #1) at ' + smartAccountAddress, 'amber');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAccountDeployed, isLegacyBricked, smartAccountAddress]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs]);

  const chooseScheme = (s) => {
    setScheme(s);
    log('Selected security: ' + (s === 'pq' ? 'Post-Quantum Guard (Winternitz OTS)' : 'Standard EVM (ECDSA secp256k1)'));
  };

  const handleDeploy = async () => {
    if (isAccountStateLoading) return;
    if (!isConnected) {
      log('Wallet not connected. Opening wallet connection…', 'amber');
      openModal();
      return;
    }
    if (isAccountDeployed && smartAccountAddress && !needsMigration) {
      navigate('/validator-switch');
      return;
    }
    if (!isCorrectChain) {
      log('Wrong network. Switch to QMS Testnet or Base Sepolia, then create the account.', 'amber');
      return;
    }
    setStatus('pending');
    setErrorMsg('');
    setErrorRaw(null);
    log('Connecting to account factory ' + factory + '…');
    log(
      'Target validator: ' +
        (scheme === 'pq'
          ? `HashBasedValidator (${contractAddresses.hashBasedValidator.slice(0, 6)}...)`
          : `ECDSAValidator (${contractAddresses.ecdsaValidator.slice(0, 6)}...)`)
    );
    try {
      log(`Broadcasting createAccount to ${chainConfig.name} (chain ID ${chainConfig.chainId}). Confirm in your wallet.`, 'pink');
      const res = await wallet.deployAccountAction(scheme);
      setResult(res);
      setStatus('success');
      if (res?.alreadyDeployed) {
        log('Smart account was already live at ' + res.accountAddress, 'green');
      } else if (res?.txHash) {
        log(
          <>
            Factory createAccount mined.{' '}
            <a href={getExplorerTxUrl(res.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">
              Tx {res.txHash.slice(0, 14)}… ↗
            </a>
          </>,
          'green'
        );
      }
      log('Your wallet paid the factory transaction. The paymaster sponsors later UserOps, not this create.', 'green');
      log('Smart account online (ECDSA): ' + res.accountAddress, 'green');
      if (scheme === 'pq') {
        log('Turn on Winternitz OTS on the next step. The account address stays the same.', 'amber');
      }

      // Auto-advance after 2 seconds
      setTimeout(() => {
        navigate('/validator-switch');
      }, 2000);
    } catch (err) {
      console.error('Deployment error:', err);
      const info = humanizeUserError(err);
      setErrorMsg(info.message);
      setStatus('error');
      setErrorRaw(err);
      log('Error: ' + info.message, 'red');
    }
  };

  const predicted = isConnected
    ? (needsMigration ? factoryPredictedAddress || '' : smartAccountAddress || '')
    : '';

  return (
    <Layout>
      <div className="page">
        <PageAura />
        <div className="container">
          <SetupStepper current={isConnected ? 2 : 1} onGo={navigate} />
          <ActionReadyBanner needAccount={false} />
          <FundsWaitingBanner />
          <MigrateAccountBanner hideIfNothingToMove />

          <div className="page-head">
            <div className="eyebrow">Step 2 of 4</div>
            <h1>Create your smart account</h1>
            <p>
              Deploy your own smart account on {chainConfig.name}. It is created with classic ECDSA so the address stays fixed. You turn on
              Winternitz OTS in the next step. Your wallet pays the factory transaction.
            </p>
          </div>

          {stuckFallback && (
            <div style={{ marginBottom: 20 }}>
              <Alert tone="warn" title={`${stuckFallback.amountQms} ${symbol} is stuck on a guessed address`}>
                {stuckFallback.amountQms} {symbol} sits at <AddressCopy value={stuckFallback.address} />, which is not a CREATE2
                smart account. UserOps cannot spend it. Create the real account below and deposit to the predicted address.
              </Alert>
            </div>
          )}

          {isAccountDeployed && !needsMigration && (
            <div style={{ marginBottom: 20 }} id="already-deployed-banner">
              <Alert tone="success" title="Your smart account is already live">
                It's deployed and verified on {chainConfig.name}. You can change security or send a transfer.
                <div className="row-wrap mt-8">
                  <Button size="sm" variant="dark" onClick={() => navigate('/validator-switch')}>Turn on Winternitz OTS</Button>
                  <Button size="sm" variant="secondary" onClick={() => navigate('/send-transfer')}>Send a transfer</Button>
                </div>
              </Alert>
            </div>
          )}

          <Stagger onMount stagger={0.1}>
          <StaggerItem className="card">
            {/* 1. Owner */}
            <div className="step-section">
              <span className="step-badge">1</span>
              <div className="grow">
                <h3>Owner wallet</h3>
                <p className="text-muted mt-0">This wallet controls your smart account and approves every change.</p>
                {isConnected && address ? (
                  <div className="row-wrap">
                    <span className="addr" id="owner-address-display"><WalletLogo id={detectInjectedWallet().id} size={16} /> <AddressCopy value={address} /></span>
                    <Badge tone="green" id="owner-status-badge">Connected & ready</Badge>
                  </div>
                ) : (
                  <>
                    <div className="row-wrap">
                      <Badge tone="red" dot="red">Not connected</Badge>
                      <Button size="sm" icon="wallet" onClick={openModal}>Connect wallet</Button>
                    </div>
                    <div className="mt-8"><WalletLogoRow size={22} /></div>
                  </>
                )}
              </div>
            </div>

            {/* 2. Security */}
            <div className="step-section">
              <span className="step-badge">2</span>
              <div className="grow">
                <h3>Choose your security</h3>
                <p className="text-muted mt-0">This picks how your transactions are signed. You can change it later.</p>
                <div className="grid grid-2">
                  <button type="button" id="card-pq" className={'option ' + (scheme === 'pq' ? 'selected' : '')} onClick={() => chooseScheme('pq')}>
                    {scheme === 'pq' && <motion.span layoutId="create-sel" className="sel-ring" transition={SPRING} />}
                    <div className="option-head">
                      <div>
                        <Badge tone="pink">Recommended</Badge>
                        <h3 className="mt-8">Quantum-safe (Winternitz OTS)</h3>
                      </div>
                      <span className="radio" id="pq-check" />
                    </div>
                    <p className="text-muted mb-0">
                      Recommended after create. The factory still deploys with ECDSA so this address stays the same; you activate Winternitz OTS on the next screen.
                    </p>
                    <div className="option-meta">
                      <Badge>Hash-based Winternitz OTS</Badge>
                      <Badge>~466,000 gas</Badge>
                    </div>
                  </button>
                  <button type="button" id="card-ecdsa" className={'option ' + (scheme === 'ecdsa' ? 'selected' : '')} onClick={() => chooseScheme('ecdsa')}>
                    {scheme === 'ecdsa' && <motion.span layoutId="create-sel" className="sel-ring" transition={SPRING} />}
                    <div className="option-head">
                      <div>
                        <Badge>Classic</Badge>
                        <h3 className="mt-8">Standard (ECDSA)</h3>
                      </div>
                      <span className="radio" id="ecdsa-check" />
                    </div>
                    <p className="text-muted mb-0">
                      Normal secp256k1 signatures, like MetaMask. Cheapest gas, but not safe against future quantum computers.
                    </p>
                    <div className="option-meta">
                      <Badge>Classical</Badge>
                      <Badge>~136,000 gas</Badge>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            {/* 3. Review */}
            <div className="step-section">
              <span className="step-badge">3</span>
              <div className="grow">
                <h3>Review & create</h3>
                <div className="kv">
                  <div className="kv-row">
                    <span>Your account address</span>
                    <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      <span id="target-account-address">{predicted ? <AddressCopy value={predicted} /> : (isConnected ? '0x...' : 'Connect your wallet to see it')}</span>
                    </span>
                  </div>
                  <div className="kv-row">
                    <span>Factory contract</span>
                    <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      {factory ? <AddressCopy value={factory} /> : '—'}
                      {factory ? (
                        <a className="text-sm" href={getExplorerAddressUrl(factory, chainConfig.chainId)} target="_blank" rel="noreferrer">↗</a>
                      ) : null}
                    </span>
                  </div>
                  <div className="kv-row"><span>Setup fee</span><span>Paid by your wallet (createAccount)</span></div>
                  <div className="kv-row"><span>Network</span><LiveNet extra={null} /></div>
                </div>
                <p className="text-muted">This address is fixed in advance, so it's safe to share before the account is deployed.</p>

                <AnimatePresence mode="wait">
                  {status === 'pending' && (
                    <motion.div key="p" className="card-soft mt-16" style={{ padding: 18 }} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.3, ease: EASE }}>
                      <TxSteps steps={deploySteps} stage={deployStage} status="pending" />
                    </motion.div>
                  )}
                  {status === 'error' && (
                    <motion.div key="e" className="mt-16" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                      <div className="center" style={{ marginBottom: 8 }}><ErrorMark size={64} /></div>
                      <Alert tone="error" title={errorRaw ? humanizeUserError(errorRaw).title : "Couldn't create the account"}>
                        {errorMsg}
                        {errorRaw ? <ErrorDetails error={errorRaw}><></></ErrorDetails> : null}
                      </Alert>
                    </motion.div>
                  )}
                </AnimatePresence>
                {status === 'success' && result && (
                  <div className="mt-16" id="post-deploy-actions">
                    <div className="center" style={{ marginBottom: 8 }}><SuccessBurst size={76} /></div>
                    <Alert tone="success" title={result.alreadyDeployed ? 'Smart account already live' : 'Smart account created'}>
                      Live at <AddressCopy value={result.accountAddress} />.{' '}
                      {result.txHash && (
                        <a href={getExplorerTxUrl(result.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">View transaction ↗</a>
                      )}
                      <div className="text-sm mt-8">Taking you to the next step…</div>
                      <div className="row-wrap mt-8">
                        <Button size="sm" variant="dark" onClick={() => navigate('/validator-switch')}>Turn on Winternitz OTS</Button>
                        <Button size="sm" variant="secondary" onClick={() => navigate('/dashboard')}>Go to dashboard</Button>
                      </div>
                    </Alert>
                  </div>
                )}

                <div className="mt-24">
                  <Button
                    size="lg"
                    block
                    arrow={status !== 'pending' && status !== 'success'}
                    variant={status === 'success' ? 'success' : 'primary'}
                    id="deploy-btn"
                    loading={status === 'pending'}
                    disabled={status === 'success' || status === 'pending' || isAccountStateLoading}
                    onClick={handleDeploy}
                  >
                    <span id="deploy-btn-text">
                      {!isConnected
                        ? 'Connect wallet to continue'
                        : isAccountDeployed && !needsMigration
                        ? 'Account already live · continue'
                        : needsMigration
                        ? 'Create a new (safe) account'
                        : status === 'pending'
                        ? actionBusyLabel(deployStage)
                        : status === 'success'
                        ? 'Smart account deployed ✓'
                        : status === 'error'
                        ? 'Try again'
                        : 'Create smart account'}
                    </span>
                  </Button>
                </div>
              </div>
            </div>
          </StaggerItem>

          <StaggerItem className="card mt-24">
            <div className="card-title">
              <h3>Activity</h3>
              <span className="text-muted text-xs">Live progress of your setup</span>
            </div>
            <div className="log" ref={logRef} id="status-console">
              {logs.map((l, i) => (
                <motion.div className="log-item" key={i} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35, ease: EASE }}>
                  <span className={'dot ' + (l.tone === 'grey' ? 'grey' : l.tone === 'green' ? '' : l.tone === 'red' ? 'red' : 'amber')} />
                  <span>{l.msg}</span>
                </motion.div>
              ))}
            </div>
          </StaggerItem>
          </Stagger>
        </div>
      </div>
    </Layout>
  );
}
