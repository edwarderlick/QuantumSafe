import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { getExplorerTxUrl, getExplorerAddressUrl } from '../contracts/addresses';
import { Alert, Badge, Button, CopyButton, PageHead, WalletLogo, LiveNet, FaucetLink, detectInjectedWallet, ActionReadyBanner } from '../components/ui';
import { motion } from 'framer-motion';
import { AnimatedNumber, Stagger, StaggerItem, EASE } from '../motion';
import { PageAura } from '../components/Atmosphere';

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
    isAccountDeployed,
    chainConfig,
    nativeSymbol,
    contractAddresses,
  } = wallet;
  const symbol = nativeSymbol || chainConfig.symbol;

  const [reseed, setReseed] = useState({ status: 'idle' });
  const [topUp, setTopUp] = useState({ status: 'idle' });
  const [customTopUp, setCustomTopUp] = useState('');

  const isPq = activeValidator === 'pq';
  const sigPct = Math.max(0, Math.min(100, (Number(signaturesLeft) / 16) * 100));
  const low = Number(signaturesLeft) <= 3;

  const handleReseed = async () => {
    if (!isConnected) {
      openModal();
      return;
    }
    if (!isAccountDeployed) {
      navigate('/create-account');
      return;
    }
    if (!isPq) {
      navigate('/validator-switch');
      return;
    }
    const confirmed = window.confirm(
      'Reseed W-OTS+ batch #' +
        (keyBatch + 1) +
        `?\n\nThis generates 16 new one-time keys and updates HashBasedValidator on ${chainConfig.name}. Your smart-account address stays the same.`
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

  const handleTopUp = async (amt) => {
    if (!isConnected) {
      openModal();
      return;
    }
    const value = String(amt ?? '').trim();
    const n = parseFloat(value);
    if (!value || !Number.isFinite(n) || n <= 0) {
      setTopUp({ status: 'error', msg: `Enter how much ${symbol} to add to the paymaster deposit.` });
      return;
    }
    setTopUp({ status: 'pending', amount: value });
    try {
      const res = await topUpPaymasterAction(value);
      setTopUp({ status: 'success', amount: value, txHash: res?.txHash });
      setCustomTopUp('');
    } catch (err) {
      setTopUp({ status: 'error', amount: value, msg: err?.shortMessage || err?.message });
    }
  };

  const submitCustomTopUp = (e) => {
    e.preventDefault();
    handleTopUp(customTopUp);
  };

  const buildManifest = () => ({
    owner: address || null,
    smartAccount: isConnected ? smartAccountAddress || null : null,
    standard: 'ERC-4337 Quantum Safe account',
    activeValidator: activeValidator === 'pq' ? 'HashBasedValidator (W-OTS+)' : 'ECDSAValidator',
    contracts: {
      entryPoint: contractAddresses.entryPoint,
      hashBasedValidator: contractAddresses.hashBasedValidator,
      ecdsaValidator: contractAddresses.ecdsaValidator,
      accountFactory: contractAddresses.accountFactory,
      basicPaymaster: contractAddresses.basicPaymaster,
    },
    keyBatch: isPq
      ? {
          batchNumber: keyBatch,
          signaturesRemaining: signaturesLeft,
          signaturesCapacity: 16,
          quantumSafe: true,
        }
      : { quantumSafe: false, note: 'ECDSA has unlimited signatures; W-OTS+ batches apply after you switch validator.' },
    network: `${chainConfig.name} (Chain ID: ${chainConfig.chainId})`,
    rpc: chainConfig.rpcUrl,
    notice: 'Testnet prototype. W-OTS+ private seeds are stored in this browser. No on-chain freeze exists in this release.',
    generatedAt: new Date().toISOString(),
  });

  const downloadManifest = () => {
    const manifest = buildManifest();
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'quantumsafe-manifest-' + (shortAddress || 'disconnected') + '.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const pmValue = paymasterDeposit != null ? parseFloat(paymasterDeposit) : null;

  return (
    <Layout>
      <div className="page">
        <PageAura />
        <div className="container">
          <PageHead eyebrow="Settings" title="Keys & settings">
            Check your quantum-safe key health, refresh keys, and manage the gas paymaster.
          </PageHead>
          <ActionReadyBanner needAccount={false} />

          <Stagger onMount className="grid grid-2" stagger={0.1}>
            {/* Key health */}
            <StaggerItem className="card dash-security">
              <div className="card-title">
                <h3>Key health</h3>
                {isPq ? (
                  <Badge tone={low ? 'red' : 'green'} dot={low ? 'red' : ''}>{low ? 'Low' : 'Healthy'}</Badge>
                ) : (
                  <Badge tone="amber" dot="amber">ECDSA</Badge>
                )}
              </div>
              {isPq ? (
                <>
                  <div className="stat-value" style={{ fontSize: 44 }}>
                    <AnimatedNumber value={Number(signaturesLeft) || 0} decimals={0} startOnView={false} /><span className="stat-unit">of 16 left</span>
                  </div>
                  <div className={'progress mt-16 ' + (low ? 'low' : '')}><motion.span initial={{ scaleX: 0 }} animate={{ scaleX: sigPct / 100 }} transition={{ duration: 1.2, ease: EASE, delay: 0.3 }} /></div>
                  <p className="text-muted">
                    {signaturesLeft} of 16 W-OTS+ signatures left in batch #{keyBatch}. Each key signs once. Reseed before you run out.
                  </p>
                </>
              ) : (
                <>
                  <div className="stat-value" style={{ fontSize: 32 }}>Unlimited</div>
                  <p className="text-muted">Classic ECDSA can sign as often as you like. Switch to W-OTS+ when you want one-time hash-based keys.</p>
                </>
              )}
              <div className="kv">
                <div className="kv-row"><span>Active validator</span><span>{isPq ? 'W-OTS+ (quantum-safe)' : 'ECDSA (classic)'}</span></div>
                <div className="kv-row"><span>Key batch</span><span>{isPq ? 'Batch #' + keyBatch : 'N/A until W-OTS+ is on'}</span></div>
              </div>
              <div className="mt-24">
                <Button
                  block
                  variant="primary"
                  arrow={reseed.status !== 'pending'}
                  id="reseed-canopy-btn"
                  loading={reseed.status === 'pending'}
                  onClick={
                    !isAccountDeployed
                      ? () => navigate('/create-account')
                      : isPq
                      ? handleReseed
                      : () => navigate('/validator-switch')
                  }
                >
                  {!isAccountDeployed
                    ? 'Create your smart account first'
                    : !isPq
                    ? 'Switch to W-OTS+ to use batches'
                    : reseed.status === 'pending'
                    ? `Reseeding key batch on ${chainConfig.name}…`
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
                    <a href={getExplorerTxUrl(reseed.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">View transaction ↗</a>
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
            <StaggerItem className="card dash-pay">
              <div className="card-title">
                <h3>Paymaster deposit</h3>
                <Badge tone="pink">Sponsor</Badge>
              </div>
              <p className="text-muted mt-0">The on-chain fee pool deposited in the EntryPoint for the BasicPaymaster. It pays for sponsored UserOps.</p>
              <div className="stat-value" style={{ fontSize: 44 }} id="settings-paymaster-deposit-val">
                {pmValue != null
                  ? <><AnimatedNumber value={pmValue} decimals={4} startOnView={false} /><span className="stat-unit">{symbol}</span></>
                  : <span className="stat-unit">Reading EntryPoint…</span>}
              </div>
              <div className="deposit-bar mt-24">
                <span className="label" style={{ width: '100%' }}>Top up from wallet</span>
                <button
                  type="button"
                  className="chip"
                  id="settings-topup-02-btn"
                  disabled={topUp.status === 'pending'}
                  onClick={() => handleTopUp('0.2')}
                >
                  +0.2 {symbol}
                </button>
                <button
                  type="button"
                  className="chip"
                  id="settings-topup-01-btn"
                  disabled={topUp.status === 'pending'}
                  onClick={() => handleTopUp('0.1')}
                >
                  +0.1 {symbol}
                </button>
                <button
                  type="button"
                  className="chip"
                  id="settings-topup-005-btn"
                  disabled={topUp.status === 'pending'}
                  onClick={() => handleTopUp('0.05')}
                >
                  +0.05 {symbol}
                </button>
                <form className="deposit-custom" onSubmit={submitCustomTopUp}>
                  <div className="input-wrap">
                    <input
                      id="settings-topup-custom-input"
                      className="input"
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Custom"
                      autoComplete="off"
                      value={customTopUp}
                      disabled={topUp.status === 'pending'}
                      onChange={(e) => setCustomTopUp(e.target.value)}
                    />
                    <span className="input-suffix">{symbol}</span>
                  </div>
                  <Button
                    type="submit"
                    variant="outline"
                    icon="plus"
                    id="settings-topup-paymaster-btn"
                    loading={topUp.status === 'pending'}
                    disabled={topUp.status === 'pending'}
                  >
                    {topUp.status === 'pending' ? `Depositing ${topUp.amount} ${symbol}…` : 'Top up'}
                  </Button>
                </form>
              </div>
              {topUp.status === 'success' && (
                <div className="mt-16">
                  <Alert tone="success" onClose={() => setTopUp({ status: 'idle' })}>
                    Topped up the paymaster deposit by {topUp.amount} {symbol} on the EntryPoint.
                    {topUp.txHash && (
                      <>
                        {' '}
                        <a href={getExplorerTxUrl(topUp.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">View transaction ↗</a>
                      </>
                    )}
                  </Alert>
                </div>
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
              <button type="button" className="link-btn text-sm" onClick={() => navigate(isAccountDeployed ? '/validator-switch' : '/create-account')}>Change security →</button>
            </div>
            <div className="kv">
              <div className="kv-row">
                <span>Owner wallet</span>
                <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                  <span className={'wallet-chip' + (address ? ' mono text-sm break' : '')}>
                    {address ? <WalletLogo id={detectInjectedWallet().id} size={16} /> : null}
                    {address || 'Not connected'}
                  </span>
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
              <div className="kv-row"><span>Network</span><LiveNet extra={null} /></div>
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

          <div className="card mt-24">
            <div className="card-title">
              <h3>Testnet prototype</h3>
              <Badge>Honest limits</Badge>
            </div>
            <p className="text-muted mt-0">
              This release has no on-chain freeze. W-OTS+ private seeds live in this browser. Disconnect to drop the session. For test {symbol}, use the faucet.
            </p>
            <div className="row-wrap mt-16">
              <FaucetLink className="btn btn-secondary" />
              {smartAccountAddress ? (
                <a className="btn btn-outline no-arrow" href={getExplorerAddressUrl(smartAccountAddress, chainConfig.chainId)} target="_blank" rel="noreferrer">
                  View smart account ↗
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
