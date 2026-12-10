import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { Alert, Badge, Button, CopyButton, Icon, PageHead } from '../components/ui';
import { getExplorerTxUrl, getExplorerAddressUrl } from '../contracts/addresses';
import { motion } from 'framer-motion';
import { AnimatedNumber, Stagger, StaggerItem, TiltCard, Skeleton, EASE } from '../motion';

export default function DashboardPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    isConnected,
    shortAddress,
    address,
    balance,
    disconnect,
    smartAccountAddress,
    shortSmartAddress,
    activeValidator,
    signaturesLeft,
    keyBatch,
    isKeyLowWarning,
    reseedKeyAction,
    openModal,
    isAccountDeployed,
    smartAccountBalance,
    paymasterDeposit,
  } = wallet;

  const [reseeding, setReseeding] = useState(false);
  const [notice, setNotice] = useState(null); // { tone, title, body, txHash }
  const [copied, setCopied] = useState(false);

  const isPq = activeValidator === 'pq';
  const sigPct = Math.max(0, Math.min(100, (Number(signaturesLeft) / 16) * 100));

  const handleReseed = async () => {
    if (!isConnected) {
      openModal();
      return;
    }
    setReseeding(true);
    setNotice(null);
    try {
      const res = await reseedKeyAction();
      setNotice({
        tone: 'success',
        title: 'Key batch #' + res.nextBatch + ' is ready',
        body: 'Your quantum-safe keys were reseeded on QMS Testnet. Remaining signatures reset to 16.',
        txHash: res.txHash,
      });
    } catch (err) {
      setNotice({ tone: 'error', title: 'Reseed failed', body: err?.shortMessage || err?.message });
    } finally {
      setReseeding(false);
    }
  };

  const handleReceive = () => {
    if (!address) return;
    navigator.clipboard?.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDisconnect = () => {
    if (window.confirm('Disconnect active session (' + shortAddress + ')?')) {
      disconnect();
    }
  };

  const balanceAmt = isConnected && smartAccountBalance ? smartAccountBalance.split(' ')[0] : '0.0000';

  // One main action per state
  let main;
  if (!isConnected) {
    main = {
      title: 'Connect your wallet to get started',
      text: 'Your wallet will own your QuantumSafe smart account. It only takes a click.',
      cta: 'Connect wallet',
      onClick: openModal,
    };
  } else if (!isAccountDeployed) {
    main = {
      title: 'Next: create your smart account',
      text: 'Deploy your own quantum-safe smart account on QMS Testnet. The paymaster sponsors the setup.',
      cta: 'Create smart account',
      onClick: () => navigate('/create-account'),
    };
  } else {
    main = {
      title: 'You are all set',
      text: 'Your smart account is live. Send a transfer signed with your ' + (isPq ? 'quantum-safe W-OTS+ key.' : 'ECDSA key.'),
      cta: 'Send a transfer',
      onClick: () => navigate('/send-transfer'),
    };
  }

  return (
    <Layout>
      <div className="page">
        <div className="container">
          <PageHead eyebrow="Dashboard" title="Your wallet" right={
            isConnected ? (
              <div className="row-wrap">
                <span className="addr" title={'Smart Account: ' + smartAccountAddress + '\nEOA Signer: ' + address}>
                  <span className="dot" /> {shortAddress}
                </span>
                <Button size="sm" variant="danger" icon="power" id="dashboard-disconnect-btn" onClick={handleDisconnect}>
                  Disconnect
                </Button>
              </div>
            ) : null
          }>
            Your balance, smart account and security status in one place.
          </PageHead>

          {notice && (
            <div className="mb-16" style={{ marginBottom: 20 }}>
              <Alert tone={notice.tone} title={notice.title} onClose={() => setNotice(null)}>
                {notice.body}{' '}
                {notice.txHash && (
                  <a href={getExplorerTxUrl(notice.txHash)} target="_blank" rel="noreferrer">
                    View transaction ↗
                  </a>
                )}
              </Alert>
            </div>
          )}

          {/* Next step */}
          <Stagger onMount stagger={0.07}>
          <StaggerItem className="card card-pink row-wrap between" style={{ marginBottom: 20 }}>
            <div style={{ maxWidth: 620 }}>
              <h3 className="mb-0">{main.title}</h3>
              <p className="text-body" style={{ margin: '6px 0 0' }}>{main.text}</p>
            </div>
            <Button size="lg" arrow onClick={main.onClick}>{main.cta}</Button>
          </StaggerItem>

          <div className="grid grid-main">
            <div className="stack">
              {/* Balance */}
              <StaggerItem className="card">
                <div className="card-title">
                  <span className="label">Smart account balance</span>
                  <Badge tone={isConnected && isAccountDeployed ? 'green' : ''} dot={isConnected && isAccountDeployed ? '' : 'grey'}>
                    {isConnected ? (isAccountDeployed ? 'Account live' : 'Not deployed yet') : 'Not connected'}
                  </Badge>
                </div>
                <div className="stat-value">
                  {isConnected && balance == null ? (
                    <Skeleton w={220} h={46} />
                  ) : (
                    <AnimatedNumber value={parseFloat(balanceAmt) || 0} decimals={4} duration={1.2} startOnView={false} />
                  )}
                  <span className="stat-unit">QMS</span>
                </div>
                <p className="text-muted" style={{ margin: '10px 0 0' }}>
                  Wallet (owner) balance: <strong>{isConnected ? balance || <Skeleton w={90} h={14} /> : '—'}</strong>. Transfers are paid from the smart
                  account, so fund it first if it's empty.
                </p>
                <div className="row-wrap mt-24">
                  <Button icon="send" id="btn-send" onClick={() => navigate('/send-transfer')}>Send</Button>
                  <Button variant="secondary" icon={copied ? 'check' : 'copy'} onClick={handleReceive} disabled={!address}>
                    {copied ? 'Address copied' : 'Receive (copy address)'}
                  </Button>
                  <Button variant="secondary" icon="plus" onClick={() => navigate('/send-transfer')}>Add funds</Button>
                </div>
              </StaggerItem>

              {/* Quick actions */}
              <StaggerItem className="grid grid-4">
                <TiltCard as="button" type="button" className="action-tile" id="btn-deploy" onClick={() => navigate('/create-account')}>
                  <span className="icon-tile"><Icon name="plus" size={20} /></span>
                  <span className="t">Create account</span>
                  <span className="s">Deploy your smart account</span>
                </TiltCard>
                <TiltCard as="button" type="button" className="action-tile" id="btn-switch" onClick={() => navigate('/validator-switch')}>
                  <span className="icon-tile"><Icon name="swap" size={20} /></span>
                  <span className="t">Switch security</span>
                  <span className="s">ECDSA or W-OTS+</span>
                </TiltCard>
                <TiltCard as="button" type="button" className="action-tile" onClick={() => navigate('/send-transfer')}>
                  <span className="icon-tile"><Icon name="send" size={20} /></span>
                  <span className="t">Send</span>
                  <span className="s">Transfer QMS</span>
                </TiltCard>
                <TiltCard as="button" type="button" className="action-tile" id="btn-settings" onClick={() => navigate('/settings')}>
                  <span className="icon-tile"><Icon name="settings" size={20} /></span>
                  <span className="t">Settings</span>
                  <span className="s">Keys & paymaster</span>
                </TiltCard>
              </StaggerItem>

              {/* Account */}
              <StaggerItem className="card">
                <div className="card-title">
                  <h3>Account</h3>
                  {isConnected && smartAccountAddress && (
                    <a className="link-btn text-sm" href={getExplorerAddressUrl(smartAccountAddress)} target="_blank" rel="noreferrer">
                      View on explorer ↗
                    </a>
                  )}
                </div>
                <div className="kv">
                  <div className="kv-row">
                    <span>Smart account</span>
                    <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      <span className="mono" title={smartAccountAddress || ''}>{isConnected ? shortSmartAddress || '0x…' : '—'}</span>
                      {isConnected && smartAccountAddress && <CopyButton value={smartAccountAddress} />}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span>Owner wallet</span>
                    <span className={isConnected ? 'mono' : ''}>{isConnected ? shortAddress : 'Not connected'}</span>
                  </div>
                  <div className="kv-row">
                    <span>Network</span>
                    <span>QMS Testnet (19480)</span>
                  </div>
                  <div className="kv-row">
                    <span>Standard</span>
                    <span>ERC-4337 modular smart account</span>
                  </div>
                </div>
              </StaggerItem>
            </div>

            <div className="stack">
              {/* Security */}
              <StaggerItem className="card">
                <div className="card-title">
                  <h3>Security</h3>
                  <Badge tone={isPq ? 'green' : 'amber'} dot={isPq ? 'pulse' : 'amber'}>
                    <span id="dash-quantum-badge">{isPq ? 'Quantum-safe active' : 'Quantum-safe ready'}</span>
                  </Badge>
                </div>
                <div className="row">
                  <span className={'icon-tile ' + (isPq ? '' : 'grey')} id="dash-validator-icon">{isPq ? 'W' : 'E'}</span>
                  <div>
                    <div className="label">Active validator</div>
                    <div style={{ fontWeight: 600 }} id="dash-validator-name">
                      {isPq ? 'Post-Quantum Guard (W-OTS+)' : 'Standard EVM (ECDSA secp256k1)'}
                    </div>
                  </div>
                </div>
                <hr className="divider" />
                <div className="row between">
                  <span className="label">One-time signatures left</span>
                  <span id="dash-signatures-count" style={{ fontWeight: 600 }}>
                    {isPq ? (
                      <>
                        {signaturesLeft} / 16{' '}
                        {isKeyLowWarning ? <Badge tone="red">Low</Badge> : <Badge tone="green">Healthy</Badge>}
                      </>
                    ) : (
                      'Unlimited (Classical EVM)'
                    )}
                  </span>
                </div>
                {isPq && (
                  <div className={'progress mt-8 ' + (isKeyLowWarning ? 'low' : '')}>
                    <motion.span initial={{ scaleX: 0 }} animate={{ scaleX: sigPct / 100 }} transition={{ duration: 1.2, ease: EASE, delay: 0.3 }} />
                  </div>
                )}
                <div className="row between mt-16">
                  <span className="label">Key batch</span>
                  <span id="dash-key-batch" style={{ fontWeight: 600 }}>{isPq ? 'Batch #' + keyBatch : 'N/A'}</span>
                </div>
                {isPq && isKeyLowWarning && (
                  <div className="mt-16">
                    <Alert tone="warn" title="Running low on keys">Reseed a fresh batch so you can keep sending.</Alert>
                  </div>
                )}
                <div className="row mt-24">
                  <Button variant="secondary" block icon="swap" id="dash-quick-switch-btn" onClick={() => navigate('/validator-switch')}>
                    Switch
                  </Button>
                  <Button variant="outline" block icon="refresh" id="dash-quick-reseed-btn" loading={reseeding} onClick={handleReseed}>
                    {reseeding ? 'Reseeding…' : 'Reseed keys'}
                  </Button>
                </div>
              </StaggerItem>

              {/* Paymaster */}
              <StaggerItem className="card">
                <div className="card-title">
                  <h3>Gas paymaster</h3>
                  <Badge tone="pink">Sponsored</Badge>
                </div>
                <p className="text-body mt-0">
                  The BasicPaymaster sponsors your smart account's UserOp execution inside the EntryPoint. On this testnet direct relay, your
                  wallet still pays the small outer transaction gas.
                </p>
                <div className="kv">
                  <div className="kv-row">
                    <span>Mode</span>
                    <span>Sponsored UserOp (direct relay)</span>
                  </div>
                  <div className="kv-row">
                    <span>Paymaster deposit</span>
                    <span><AnimatedNumber value={parseFloat(paymasterDeposit || '0.017')} decimals={4} startOnView={false} /> QMS</span>
                  </div>
                </div>
                <button type="button" className="link-btn mt-16" onClick={() => navigate('/settings')}>
                  Manage in settings →
                </button>
              </StaggerItem>
            </div>
          </div>
          </Stagger>
        </div>
      </div>
    </Layout>
  );
}
