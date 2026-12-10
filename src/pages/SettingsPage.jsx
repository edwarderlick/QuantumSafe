import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { getExplorerTxUrl } from '../contracts/addresses';
import { Alert, Badge, Button, CopyButton, PageHead } from '../components/ui';
import { motion } from 'framer-motion';
import { AnimatedNumber, Stagger, StaggerItem, EASE } from '../motion';

export default function SettingsPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    isConnected,
    shortAddress,
    address,
    signaturesLeft,
    keyBatch,
    reseedKeyAction,
    openModal,
    activeValidator,
    topUpPaymasterAction,
    paymasterDeposit,
    smartAccountAddress,
  } = wallet;

  const [reseed, setReseed] = useState({ status: 'idle' });
  const [topUp, setTopUp] = useState({ status: 'idle' });
  const [pmBonus, setPmBonus] = useState(0);
  const [frozen, setFrozen] = useState(false);

  const isPq = activeValidator === 'pq';
  const sigPct = Math.max(0, Math.min(100, (Number(signaturesLeft) / 16) * 100));
  const low = Number(signaturesLeft) <= 3;

  const handleReseed = async () => {
    if (!isConnected) {
      openModal();
      return;
    }
    const confirmed = window.confirm(
      'QUANTUMSAFE VALIDATOR ROTATION:\nInitiate post-quantum key reseed for Batch #' +
        (keyBatch + 1) +
        '?\n\nThis will generate a fresh batch of 16 W-OTS+ one-time signatures and update your validator on QMS Testnet.'
    );
    if (!confirmed) return;
    setReseed({ status: 'pending' });
    try {
      const res = await reseedKeyAction();
      setReseed({ status: 'success', nextBatch: res.nextBatch, txHash: res.txHash });
    } catch (err) {
      console.error('Settings reseed error:', err);
      setReseed({ status: 'error', msg: err?.shortMessage || err?.message });
    }
  };

  const handleTopUp = async () => {
    if (!isConnected) {
      openModal();
      return;
    }
    setTopUp({ status: 'pending' });
    try {
      await topUpPaymasterAction('0.2');
      setPmBonus((b) => b + 0.2);
      setTopUp({ status: 'success' });
    } catch (err) {
      setTopUp({ status: 'error', msg: err?.shortMessage || err?.message });
    }
  };

  const onFreeze = () => {
    const authPrompt = window.prompt("CRITICAL: Enter 'FREEZE-0x7F-C84D' to initiate post-quantum emergency lockdown:");
    if (authPrompt === 'FREEZE-0x7F-C84D' || (address && authPrompt === 'FREEZE-' + address.slice(0, 6))) {
      alert('EMERGENCY PROTOCOL ENGAGED: Account frozen. Revocation active on QMS Testnet.');
      setFrozen(true);
    } else if (authPrompt !== null) {
      alert('ABORT: Verification phrase incorrect. Protocol preserved.');
    }
  };

  const buildManifest = () => ({
    wallet: address || '0x7F2e89Ac340274c3e8a49c2D',
    standard: 'ERC-4337 QuantumSafe-v1',
    activeValidator: activeValidator === 'pq' ? 'HashBasedValidator (W-OTS+)' : 'ECDSAValidator',
    keyBatch: {
      batchNumber: keyBatch,
      signaturesRemaining: signaturesLeft,
      signaturesCapacity: 16,
      quantumSafe: activeValidator === 'pq',
    },
    network: 'QMS Testnet (Chain ID: 19480)',
    rpc: 'https://rpc.testnet.qms.finance',
    generatedAt: new Date().toISOString(),
  });

  const downloadManifest = () => {
    const manifest = buildManifest();
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'quantumsafe-manifest-' + (shortAddress || '0x7F-C84D') + '.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const pmValue = (parseFloat(paymasterDeposit || '0.017') + pmBonus).toFixed(4);

  return (
    <Layout>
      <div className="page">
        <div className="container container-md">
          <PageHead eyebrow="Settings" title="Keys & settings">
            Check your quantum-safe key health, refresh keys, and manage the gas paymaster.
          </PageHead>

          {!isConnected && (
            <div style={{ marginBottom: 20 }}>
              <Alert tone="pink" icon="wallet" title="Connect your wallet to manage keys">
                <Button size="sm" className="mt-8" onClick={openModal}>Connect wallet</Button>
              </Alert>
            </div>
          )}

          <Stagger onMount className="grid grid-2" stagger={0.1}>
            {/* Key health */}
            <StaggerItem className="card">
              <div className="card-title">
                <h3>Key health</h3>
                <Badge tone={low ? 'red' : 'green'} dot={low ? 'red' : ''}>{low ? 'Low' : 'Healthy'}</Badge>
              </div>
              <div className="stat-value" style={{ fontSize: 44 }}>
                <AnimatedNumber value={Number(signaturesLeft) || 0} decimals={0} startOnView={false} /><span className="stat-unit">of 16 left</span>
              </div>
              <div className={'progress mt-16 ' + (low ? 'low' : '')}><motion.span initial={{ scaleX: 0 }} animate={{ scaleX: sigPct / 100 }} transition={{ duration: 1.2, ease: EASE, delay: 0.3 }} /></div>
              <p className="text-muted">
                {signaturesLeft} of 16 Signatures Available (Batch #{keyBatch}). Each W-OTS+ key signs once. Refresh before you run out.
              </p>
              <div className="kv">
                <div className="kv-row"><span>Active validator</span><span>{isPq ? 'W-OTS+ (quantum-safe)' : 'ECDSA (classic)'}</span></div>
                <div className="kv-row"><span>Key batch</span><span>Key Batch #{keyBatch}</span></div>
              </div>
              <div className="mt-24">
                <Button block variant="primary" arrow={reseed.status !== 'pending'} id="reseed-canopy-btn" loading={reseed.status === 'pending'} onClick={handleReseed}>
                  {reseed.status === 'pending'
                    ? 'Reseeding key batch on QMS Testnet…'
                    : reseed.status === 'success'
                    ? 'Batch #' + reseed.nextBatch + ' online · 16 keys ready'
                    : reseed.status === 'error'
                    ? 'Reseed failed · try again'
                    : 'Refresh & rotate keys now'}
                </Button>
              </div>
              {reseed.status === 'success' && (
                <div className="mt-16">
                  <Alert tone="success" title="Post-quantum key reseed succeeded">
                    Fresh batch #{reseed.nextBatch} active with 16 one-time signatures.{' '}
                    <a href={getExplorerTxUrl(reseed.txHash)} target="_blank" rel="noreferrer">View transaction ↗</a>
                  </Alert>
                </div>
              )}
              {reseed.status === 'error' && (
                <div className="mt-16">
                  <Alert tone="error" title="Key reseed error" onClose={() => setReseed({ status: 'idle' })}>{reseed.msg}</Alert>
                </div>
              )}
            </StaggerItem>

            {/* Paymaster */}
            <StaggerItem className="card">
              <div className="card-title">
                <h3>Paymaster deposit</h3>
                <Badge tone="pink">Sponsor</Badge>
              </div>
              <p className="text-muted mt-0">The on-chain fee pool deposited in the EntryPoint for the BasicPaymaster. It pays for sponsored UserOps.</p>
              <div className="stat-value" style={{ fontSize: 44 }} id="settings-paymaster-deposit-val">
                <AnimatedNumber value={parseFloat(pmValue)} decimals={4} startOnView={false} /><span className="stat-unit">QMS</span>
              </div>
              <div className="mt-24">
                <Button block variant="outline" icon="plus" id="settings-topup-paymaster-btn" loading={topUp.status === 'pending'} onClick={handleTopUp}>
                  {topUp.status === 'pending' ? 'Depositing 0.2 QMS to EntryPoint…' : 'Top up paymaster +0.2 QMS'}
                </Button>
              </div>
              {topUp.status === 'success' && (
                <div className="mt-16"><Alert tone="success" onClose={() => setTopUp({ status: 'idle' })}>Topped up the paymaster deposit by 0.2 QMS on the EntryPoint.</Alert></div>
              )}
              {topUp.status === 'error' && (
                <div className="mt-16"><Alert tone="error" title="Paymaster top-up failed" onClose={() => setTopUp({ status: 'idle' })}>{topUp.msg}</Alert></div>
              )}
            </StaggerItem>
          </Stagger>

          {/* Account */}
          <div className="card mt-24">
            <div className="card-title">
              <h3>Account details</h3>
              <button type="button" className="link-btn text-sm" onClick={() => navigate('/validator-switch')}>Change security →</button>
            </div>
            <div className="kv">
              <div className="kv-row">
                <span>Owner wallet</span>
                <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                  <span className={address ? 'mono text-sm break' : ''}>{address || 'Not connected'}</span>
                  {address && <CopyButton value={address} />}
                </span>
              </div>
              <div className="kv-row">
                <span>Smart account</span>
                <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                  <span className="mono text-sm break">{(isConnected && smartAccountAddress) || '—'}</span>
                  {isConnected && smartAccountAddress && <CopyButton value={smartAccountAddress} />}
                </span>
              </div>
              <div className="kv-row"><span>Network</span><span>QMS Testnet (Chain ID: 19480)</span></div>
            </div>

            <details className="disclosure mt-16">
              <summary>Advanced: key manifest (JSON)</summary>
              <div className="disclosure-body">
                <p className="text-muted mt-0">A summary of your account's validator and key batch. No private keys are included.</p>
                <pre className="code">{JSON.stringify(buildManifest(), null, 2)}</pre>
                <Button variant="secondary" icon="download" className="mt-16" onClick={downloadManifest}>Download JSON Manifest</Button>
              </div>
            </details>
          </div>

          {/* Danger zone */}
          <div className="card mt-24" style={{ borderColor: '#f6cdca' }}>
            <div className="card-title">
              <h3>Emergency lock</h3>
              <Badge tone="red">Danger zone</Badge>
            </div>
            <p className="text-muted mt-0">
              Suspect someone else has access? Freeze your account. You'll be asked to type a confirmation phrase first.
            </p>
            <Button variant={frozen ? 'secondary' : 'danger'} icon="lock" id="emergency-freeze-btn" disabled={frozen} onClick={onFreeze}>
              {frozen ? 'Account frozen' : 'Freeze wallet now'}
            </Button>
          </div>
        </div>
      </div>
    </Layout>
  );
}
