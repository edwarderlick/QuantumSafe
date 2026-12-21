import { usesWots } from '../utils/hybridValidator.js';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { getExplorerTxUrl, getExplorerAddressUrl } from '../contracts/addresses';
import { Alert, Badge, Button, SetupStepper, WalletLogo, WalletLogoRow, LiveNet, detectInjectedWallet, ActionReadyBanner, MigrateAccountBanner, FundsWaitingBanner, AddressCopy, ErrorDetails, actionBusyLabel } from '../components/ui';
import { humanizeUserError } from '../utils/userErrors';
import { AnimatePresence, motion } from 'framer-motion';
import { Stagger, StaggerItem, TxSteps, SuccessBurst, ErrorMark, useTxStages, EASE } from '../motion';
import { PageAura } from '../components/Atmosphere';

export default function CreateAccountPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const { smartAccountAddress, isConnected, address, openModal, isAccountDeployed, isCorrectChain, isLegacyBricked, stuckFallback, chainConfig, nativeSymbol, contractAddresses, needsMigration, factoryPredictedAddress, activeChainId, isAccountStateLoading, activeValidator } = wallet;
  const otsOn = usesWots(activeValidator);
  const symbol = nativeSymbol || chainConfig.symbol;
  const factory = contractAddresses.accountFactory;

  const [status, setStatus] = useState('idle'); // idle | pending | success | error
  const [errorMsg, setErrorMsg] = useState('');
  const [errorRaw, setErrorRaw] = useState(null);
  const [result, setResult] = useState(null);
  const [logs, setLogs] = useState([
    { tone: 'grey', msg: 'Ready to deploy your Quantum Safe smart account.' },
    { tone: 'grey', msg: 'The factory deploys with ECDSA so this address stays fixed. Press Create smart account.' },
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

  const handleDeploy = async () => {
    if (isAccountStateLoading) return;
    if (!isConnected) {
      log('Wallet not connected. Opening wallet connection…', 'amber');
      openModal();
      return;
    }
    if (isAccountDeployed && smartAccountAddress && !needsMigration) {
      navigate(otsOn ? '/dashboard' : '/validator-switch');
      return;
    }
    if (!isCorrectChain) {
      log('Wrong network. Switch to QMS Testnet, Base Sepolia, or Arbitrum Sepolia, then create the account.', 'amber');
      return;
    }
    setStatus('pending');
    setErrorMsg('');
    setErrorRaw(null);
    log('Connecting to account factory ' + factory + '…');
    log(`Target validator: ECDSAValidator (${contractAddresses.ecdsaValidator.slice(0, 6)}...)`);
    try {
      log(`Broadcasting createAccount to ${chainConfig.name} (chain ID ${chainConfig.chainId}). Confirm in your wallet.`, 'pink');
      const res = await wallet.deployAccountAction('ecdsa');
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
      log('Your wallet paid the factory transaction.', 'green');
      log('Smart account online (ECDSA): ' + res.accountAddress, 'green');
      log('Turn on Winternitz OTS on the next step. The account address stays the same.', 'amber');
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
          <SetupStepper current={isAccountDeployed && !needsMigration ? (otsOn ? 4 : 3) : isConnected ? 2 : 1} onGo={navigate} />
          <ActionReadyBanner needAccount={false} />
          {!needsMigration && <FundsWaitingBanner />}
          <MigrateAccountBanner hideIfNothingToMove />

          <div className="page-head" id="create-account-form" tabIndex={-1}>
            <div className="eyebrow">Step 2 of 4</div>
            <h1>Create your smart account</h1>
            <p>
              {isAccountDeployed && !needsMigration && otsOn
                ? `This smart account is already live on ${chainConfig.name} with Winternitz OTS. You can send from the dashboard.`
                : isAccountDeployed && !needsMigration
                ? `This smart account is already live on ${chainConfig.name}. Turn on Winternitz OTS when you want hash-based one-time signatures.`
                : `Deploy your own smart account on ${chainConfig.name}. It is created with classic ECDSA so the address stays fixed. You turn on Winternitz OTS in the next step. Your wallet pays the factory transaction.`}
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
              <Alert tone="success" title={otsOn ? 'Winternitz OTS is already on' : 'Your smart account is already live'}>
                {otsOn
                  ? `This account is live on ${chainConfig.name} and already signs with Winternitz OTS. There is nothing to turn on.`
                  : `It's deployed and verified on ${chainConfig.name}. You can turn on Winternitz OTS or send a transfer.`}
                <div className="row-wrap mt-8">
                  {otsOn ? (
                    <>
                      <Button size="sm" variant="dark" onClick={() => navigate('/dashboard')}>Go to dashboard</Button>
                      <Button size="sm" variant="secondary" onClick={() => navigate('/send-transfer')}>Send a transfer</Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" variant="dark" onClick={() => navigate('/validator-switch')}>Turn on Winternitz OTS</Button>
                      <Button size="sm" variant="secondary" onClick={() => navigate('/send-transfer')}>Send a transfer</Button>
                    </>
                  )}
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
                <h3>How this account is created</h3>
                <p className="text-muted mt-0" id="create-ecdsa-first-note">
                  {otsOn && isAccountDeployed
                    ? 'Winternitz OTS is already the active signer on this account.'
                    : 'Your account deploys with ECDSA first so your address stays fixed. Next step turns on Winternitz OTS.'}
                </p>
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
                      <div className="stack-sm mt-8">
                        <Button
                          size="sm"
                          variant="dark"
                          block
                          onClick={() => navigate(otsOn ? '/send-transfer' : '/validator-switch')}
                        >
                          {otsOn ? 'Send a transfer' : 'Continue to Turn on Winternitz OTS'}
                        </Button>
                        <Button size="sm" variant="secondary" block onClick={() => navigate('/dashboard')}>Go to dashboard</Button>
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
                        ? 'Create new account'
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
