import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { getExplorerTxUrl } from '../contracts/addresses';
import { Alert, Badge, Button, CopyButton, Icon, SetupStepper } from '../components/ui';
import { AnimatePresence, motion } from 'framer-motion';
import { Stagger, StaggerItem, TxSteps, SuccessBurst, ErrorMark, useTxStages, SPRING, EASE } from '../motion';

export default function CreateAccountPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const { smartAccountAddress, isConnected, address, openModal, isAccountDeployed, activeValidator, isLegacyBricked } = wallet;

  const [scheme, setScheme] = useState(activeValidator === 'ecdsa' ? 'ecdsa' : 'pq');
  const [status, setStatus] = useState('idle'); // idle | pending | success | error
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState(null);
  const [logs, setLogs] = useState([
    { tone: 'grey', msg: 'Ready to deploy your QuantumSafe smart account.' },
    { tone: 'grey', msg: 'Pick your security above, then press Create smart account.' },
  ]);
  const logRef = useRef(null);
  const deployStage = useTxStages(status === 'pending', 3, [1500, 3400]);
  const deploySteps = [
    { label: 'Confirm in your wallet', sub: 'Approve the createAccount transaction' },
    { label: 'Creating account via factory', sub: 'Factory 0x95c9...244C deploys your account' },
    { label: 'Confirming on QMS', sub: 'Waiting for the block (chain 19480)' },
  ];

  const log = (msg, tone = 'grey') => setLogs((l) => [...l, { msg, tone }]);

  useEffect(() => {
    setScheme(activeValidator === 'ecdsa' ? 'ecdsa' : 'pq');
  }, [activeValidator]);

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
    log('Selected security: ' + (s === 'pq' ? 'Post-Quantum Guard (W-OTS+)' : 'Standard EVM (ECDSA secp256k1)'));
  };

  const handleDeploy = async () => {
    if (!isConnected) {
      log('Wallet not connected. Opening wallet connection…', 'amber');
      openModal();
      return;
    }
    setStatus('pending');
    setErrorMsg('');
    log('Connecting to account factory 0x95c9666200751695fDa00db6D41e22565464244C…');
    log('Target validator: ' + (scheme === 'pq' ? 'HashBasedValidator (0x454a...)' : 'ECDSAValidator (0x932D...)'));
    try {
      log('Broadcasting createAccount to QMS Testnet (chain ID 19480). Confirm in your wallet.', 'pink');
      const res = await wallet.deployAccountAction(scheme);
      setResult(res);
      setStatus('success');
      log(
        <>
          Transaction mined.{' '}
          <a href={getExplorerTxUrl(res.txHash)} target="_blank" rel="noreferrer">
            Tx {res.txHash.slice(0, 14)}… ↗
          </a>
        </>,
        'green'
      );
      log('Paymaster status: sponsored UserOp (direct relay)', 'green');
      log('Smart account online: ' + res.accountAddress, 'green');

      // Auto-advance after 2 seconds
      setTimeout(() => {
        navigate('/validator-switch');
      }, 2000);
    } catch (err) {
      console.error('Deployment error:', err);
      const msg = err?.shortMessage || err?.message || 'Deployment rejected or failed';
      setErrorMsg(msg);
      setStatus('error');
      log('Error: ' + msg, 'red');
    }
  };

  const predicted = isConnected ? smartAccountAddress || '' : '';

  return (
    <Layout>
      <div className="page">
        <div className="container container-md">
          <SetupStepper current={isConnected ? 2 : 1} onGo={navigate} />

          <div className="page-head">
            <div className="eyebrow">Step 2 of 4</div>
            <h1>Create your smart account</h1>
            <p>
              Deploy your own smart account on QMS Testnet. Your connected wallet is the owner, and you can switch between classic and
              quantum-safe security any time.
            </p>
          </div>

          {isAccountDeployed && (
            <div style={{ marginBottom: 20 }} id="already-deployed-banner">
              <Alert tone="success" title="Your smart account is already live">
                It's deployed and verified on QMS Testnet. You can change security or send a transfer.
                <div className="row-wrap mt-8">
                  <Button size="sm" variant="dark" onClick={() => navigate('/validator-switch')}>Choose security</Button>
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
                    <span className="addr" id="owner-address-display"><span className="dot" /> {address}</span>
                    <Badge tone="green" id="owner-status-badge">Connected & ready</Badge>
                  </div>
                ) : (
                  <div className="row-wrap">
                    <Badge tone="red" dot="red">Not connected</Badge>
                    <Button size="sm" icon="wallet" onClick={openModal}>Connect wallet</Button>
                  </div>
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
                        <h3 className="mt-8">Quantum-safe (W-OTS+)</h3>
                      </div>
                      <span className="radio" id="pq-check" />
                    </div>
                    <p className="text-muted mb-0">
                      Winternitz one-time signatures over keccak256 hash chains. Resistant to Shor's algorithm and future quantum computers.
                    </p>
                    <div className="option-meta">
                      <Badge>NIST level 1</Badge>
                      <Badge>~185,000 gas</Badge>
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
                      <Badge>21,000 gas</Badge>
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
                      <span className="mono text-sm break" id="target-account-address">{predicted || (isConnected ? '0x...' : 'Connect your wallet to see it')}</span>
                      <CopyButton value={predicted} disabled={!predicted || predicted.includes('...')} />
                    </span>
                  </div>
                  <div className="kv-row"><span>Factory contract</span><span className="mono">0x95c9...244C</span></div>
                  <div className="kv-row"><span>Setup fee</span><span>Sponsored by paymaster</span></div>
                  <div className="kv-row"><span>Network</span><span>QMS Testnet (19480)</span></div>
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
                      <Alert tone="error" title="Couldn't create the account">{errorMsg}</Alert>
                    </motion.div>
                  )}
                </AnimatePresence>
                {status === 'success' && result && (
                  <div className="mt-16" id="post-deploy-actions">
                    <div className="center" style={{ marginBottom: 8 }}><SuccessBurst size={76} /></div>
                    <Alert tone="success" title="Smart account created">
                      Live at <span className="mono">{result.accountAddress}</span>.{' '}
                      <a href={getExplorerTxUrl(result.txHash)} target="_blank" rel="noreferrer">View transaction ↗</a>
                      <div className="text-sm mt-8">Taking you to the security step…</div>
                      <div className="row-wrap mt-8">
                        <Button size="sm" variant="dark" onClick={() => navigate('/validator-switch')}>Continue to security</Button>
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
                    disabled={status === 'success'}
                    onClick={handleDeploy}
                  >
                    <span id="deploy-btn-text">
                      {!isConnected
                        ? 'Connect wallet to continue'
                        : status === 'pending'
                        ? 'Confirm in your wallet…'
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
