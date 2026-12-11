import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { getExplorerTxUrl } from '../contracts/addresses';
import { Alert, Badge, Button, SetupStepper, shortHash } from '../components/ui';
import { AnimatePresence, motion } from 'framer-motion';
import { Stagger, StaggerItem, TxSteps, SuccessBurst, ErrorMark, useTxStages, SPRING, EASE } from '../motion';
import { PageAura } from '../components/Atmosphere';

export default function ValidatorSwitchPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const { isConnected, openModal, activeValidator, signaturesLeft, keyBatch, isKeyLowWarning, reseedKeyAction, gasEstimates, isAccountDeployed } = wallet;

  const [scheme, setScheme] = useState(activeValidator || 'pq');
  // Paymaster sponsorship is always on (same as before: no toggle was rendered)
  const isPaymasterSponsored = true;
  const [switchState, setSwitchState] = useState({ status: 'idle' }); // idle | pending | success | error
  const [reseed, setReseed] = useState({ status: 'idle' });
  const switchStage = useTxStages(switchState.status === 'pending', 3, [1400, 3200]);
  const switchSteps = [
    { label: scheme === 'pq' ? 'Signing the UserOp' : 'Signing in your wallet', sub: 'Approve setValidator on your smart account' },
    { label: 'Submitting UserOp', sub: 'handleOps to the EntryPoint, paymaster sponsored' },
    { label: 'Confirming on QMS', sub: 'Waiting for the block' },
  ];

  useEffect(() => {
    setScheme(activeValidator || 'pq');
  }, [activeValidator]);

  const isCurrentPq = activeValidator !== 'ecdsa';

  const handleReseed = async () => {
    if (!isConnected) {
      openModal();
      return;
    }
    if (activeValidator !== 'pq') {
      setReseed({
        status: 'error',
        msg: 'Reseed only works while W-OTS+ is active. Switch to W-OTS+ first.',
      });
      return;
    }
    setReseed({ status: 'pending' });
    try {
      const res = await reseedKeyAction();
      setReseed({ status: 'success', nextBatch: res.nextBatch, txHash: res.txHash });
    } catch (err) {
      console.error('Reseed error:', err);
      setReseed({ status: 'error', msg: err?.shortMessage || err?.message });
    }
  };

  const onActivateClick = async () => {
    if (!isConnected) {
      openModal();
      return;
    }
    if (!isAccountDeployed) {
      setSwitchState({
        status: 'error',
        msg: 'Your smart account is not deployed yet. Create it first, then switch the validator. handleOps cannot run against an empty address.',
      });
      return;
    }
    if ((scheme === 'pq' && activeValidator === 'pq') || (scheme === 'ecdsa' && activeValidator === 'ecdsa')) {
      setSwitchState({
        status: 'error',
        msg: 'That validator is already active on this smart account. Pick the other scheme to switch.',
      });
      return;
    }
    setSwitchState({ status: 'pending' });
    try {
      const result = await wallet.switchValidatorAction(scheme, isPaymasterSponsored);
      setSwitchState({ status: 'success', txHash: result?.txHash, userOpHash: result?.userOpHash });
      setTimeout(() => {
        navigate('/send-transfer');
      }, 2500);
    } catch (err) {
      console.error('Validator switch error:', err);
      setSwitchState({
        status: 'error',
        msg: err?.shortMessage || err?.message || 'Validator switch failed',
        txHash: err?.txHash,
      });
    }
  };

  const showLow = isKeyLowWarning && scheme === 'pq' && reseed.status !== 'success';
  const sigBadge = reseed.status === 'success' ? '16 / 16 (Batch #' + reseed.nextBatch + ')' : signaturesLeft + ' / 16 (Batch #' + keyBatch + ')';
  const pqGas = gasEstimates?.pq;
  const ecGas = gasEstimates?.ecdsa;
  const estimate =
    scheme === 'pq'
      ? { base: '185,000', subsidy: isPaymasterSponsored ? 'Paymaster (EntryPoint deposit)' : 'None', net: 'Paid by your wallet' }
      : { base: '21,000', subsidy: 'Paymaster (EntryPoint deposit)', net: 'Paid by your wallet' };

  return (
    <Layout>
      <div className="page">
        <PageAura />
        <div className="container">
          <SetupStepper current={3} onGo={navigate} />
          <div className="page-head row between" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div>
              <div className="eyebrow">Step 3 of 4 · Security</div>
              <h1>Choose how you sign</h1>
              <p>Pick the signature method that protects your smart account. Your address and funds stay the same when you switch.</p>
            </div>
            <div className="card-flat" style={{ minWidth: 240 }}>
              <div className="label">Current protection</div>
              <div style={{ fontWeight: 600, marginTop: 4 }} id="current-protection-title">
                {isCurrentPq ? 'W-OTS+ (Winternitz OTS)' : 'ECDSA (secp256k1)'}
              </div>
              <div className="mt-8" id="current-protection-status">
                {isCurrentPq ? <Badge tone="green" dot="">Quantum resistant</Badge> : <Badge tone="amber" dot="amber">Classical EVM</Badge>}
              </div>
            </div>
          </div>

          {showLow && (
            <div style={{ marginBottom: 20 }} id="pq-low-signatures-alert">
              <Alert tone="warn" title={'Only ' + signaturesLeft + ' signatures left in batch #' + keyBatch}>
                Reseed a fresh batch of 16 quantum-safe keys before you run out.
                <div className="mt-8">
                  <Button size="sm" variant="dark" id="warning-reseed-btn" loading={reseed.status === 'pending'} onClick={handleReseed}>
                    Reseed key batch now
                  </Button>
                </div>
              </Alert>
            </div>
          )}

          <Stagger onMount stagger={0.1}>
          <StaggerItem className="card">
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
                    <h3 className="mt-8">Quantum-safe W-OTS+</h3>
                  </div>
                  <span className="radio" />
                </div>
                <p className="text-muted mb-0">
                  Hash-based signatures over keccak256, with 16 one-time signatures per batch. Resistant to Shor's quantum algorithm.
                </p>
                <div className="option-meta">
                  <Badge>Fees: sponsored UserOp</Badge>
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
                  <Badge>Fees: standard gas</Badge>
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

            <hr className="divider" />
            <div className="row-wrap between">
              <div>
                <div style={{ fontWeight: 600 }}>Need fresh quantum-safe keys?</div>
                <div className="text-muted">Reseeding creates a new batch of 16 one-time signatures.</div>
              </div>
              <Button variant="outline" icon="refresh" id="btn-card-reseed" loading={reseed.status === 'pending'} disabled={activeValidator !== 'pq'} onClick={handleReseed}>
                {reseed.status === 'pending' ? 'Reseeding…' : 'Reseed / rotate keys'}
              </Button>
            </div>
            {reseed.status === 'success' && (
              <div className="mt-16">
                <Alert tone="success" title={'Key batch #' + reseed.nextBatch + ' generated'}>
                  Signatures reset to 16 / 16.{' '}
                  <a href={getExplorerTxUrl(reseed.txHash)} target="_blank" rel="noreferrer">View transaction ↗</a>
                </Alert>
              </div>
            )}
            {reseed.status === 'error' && (
              <div className="mt-16">
                <Alert tone="error" title="Reseed failed" onClose={() => setReseed({ status: 'idle' })}>{reseed.msg}</Alert>
              </div>
            )}
          </StaggerItem>

          <StaggerItem className="grid grid-2 mt-24">
            <div className="card">
              <h3>2. Confirm the switch</h3>
              <p className="text-muted mt-0">
                You'll sign one UserOperation that calls setValidator on your smart account. No key migration needed.
              </p>
              <div className="kv">
                <div className="kv-row"><span>Switch to</span><span>{scheme === 'pq' ? 'Quantum-safe W-OTS+' : 'Standard ECDSA'}</span></div>
                <div className="kv-row"><span>Gas per signature</span><motion.span id="metric-base" key={'base' + scheme} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>{estimate.base}</motion.span></div>
                <div className="kv-row"><span>Inner UserOp fee</span><motion.span id="metric-subsidy" key={'subsidy' + scheme} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>{estimate.subsidy}</motion.span></div>
                <div className="kv-row"><span>Outer handleOps gas</span><motion.span id="metric-net" key={'net' + scheme} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>{estimate.net}</motion.span></div>
              </div>

              <div id="switch-feedback-box" className="mt-16">
                {switchState.status === 'pending' && (
                  <motion.div className="card-soft" style={{ padding: 16 }} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>
                    <TxSteps steps={switchSteps} stage={switchStage} status="pending" />
                  </motion.div>
                )}
                {switchState.status === 'success' && <div className="center" style={{ marginBottom: 8 }}><SuccessBurst size={72} /></div>}
                {switchState.status === 'success' && (
                  <Alert tone="success" title="Validator switch confirmed on QMS Testnet ✓">
                    {switchState.txHash && (
                      <div>
                        Tx:{' '}
                        <a id="switch-tx-link" href={getExplorerTxUrl(switchState.txHash)} target="_blank" rel="noreferrer" className="mono">
                          {shortHash(switchState.txHash, 14, 8)} ↗
                        </a>
                      </div>
                    )}
                    {switchState.userOpHash && (
                      <div>
                        UserOp: <span className="mono" id="switch-userop-hash">{shortHash(switchState.userOpHash, 14, 8)}</span>
                      </div>
                    )}
                    <div className="text-sm mt-8">Paymaster: sponsored UserOp (direct relay). Taking you to Send…</div>
                  </Alert>
                )}
                {switchState.status === 'error' && <div className="center" style={{ marginBottom: 8 }}><ErrorMark size={60} /></div>}
                {switchState.status === 'error' && (
                  <Alert tone="error" title="Switch failed" onClose={() => setSwitchState({ status: 'idle' })}>
                    <span id="switch-status-msg">{switchState.msg}</span>
                    {switchState.txHash && (
                      <div className="mt-8">
                        <a href={getExplorerTxUrl(switchState.txHash)} target="_blank" rel="noreferrer">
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
                  arrow={switchState.status !== 'pending' && switchState.status !== 'success'}
                  variant={switchState.status === 'success' ? 'success' : 'primary'}
                  loading={switchState.status === 'pending'}
                  disabled={switchState.status === 'success'}
                  onClick={onActivateClick}
                >
                  {!isConnected
                    ? 'Connect wallet to continue'
                    : switchState.status === 'pending'
                    ? 'Waiting for signature…'
                    : switchState.status === 'success'
                    ? 'Validator switch confirmed ✓'
                    : switchState.status === 'error'
                    ? 'Retry validator switch'
                    : 'Activate selected security'}
                </Button>
                <Button variant="secondary" block onClick={() => navigate('/dashboard')}>Keep current settings</Button>
              </div>
            </div>

            <div className="card">
              <h3>Gas comparison</h3>
              <p className="text-muted mt-0">Quantum-safe checks cost more gas because they run hash chains on-chain.</p>
              <div className="kv">
                <div className="kv-row"><span>ECDSA classic</span><span>{ecGas?.gasUnits || '21,000'} (~{ecGas?.costQms || '0.000021'} QMS)</span></div>
                <div className="kv-row"><span>W-OTS+ hash-based</span><span>{pqGas?.gasUnits || '185,000'} (~{pqGas?.costQms || '0.000185'} QMS)</span></div>
                <div className="kv-row"><span>Overhead</span><span>8.8x (67 hash chains)</span></div>
                <div className="kv-row"><span>Paymaster</span><span>Sponsored UserOp (direct relay)</span></div>
              </div>
              <p className="text-muted text-xs mb-0 mt-16">
                *Hash-based signatures execute 67 keccak256 hash chains on-chain, needing about 8.8x more gas than ECDSA. On this testnet the
                paymaster sponsors the UserOp execution.
              </p>
            </div>
          </StaggerItem>
          </Stagger>
        </div>
      </div>
    </Layout>
  );
}
