import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import { usesWots } from '../utils/hybridValidator.js';
import { getExplorerTxUrl, getExplorerAddressUrl } from '../contracts/addresses';
import {
  WalletLogo,
  WalletLogoRow,
  detectInjectedWallet,
  MigrateAccountBanner,
  FundsWaitingBanner,
  ErrorDetails,
  actionBusyLabel,
} from '../components/ui';
import { PremiumLogo } from '../components/PremiumSurface';
import SeedVaultDialog from '../components/SeedVaultDialog';
import { humanizeUserError } from '../utils/userErrors';

const short = (v) => (v ? `${v.slice(0, 6)}…${v.slice(-4)}` : '');

export default function CreateAccountPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const {
    isConnected,
    address,
    smartAccountAddress,
    factoryPredictedAddress,
    isAccountDeployed,
    isAccountStateLoading,
    needsMigration,
    isLegacyBricked,
    stuckFallback,
    isCorrectChain,
    activeChainId,
    chainConfig,
    contractAddresses,
    activeValidator,
    openModal,
    switchToChain,
    createSmartAccount,
  } = wallet;

  const otsOn = usesWots(activeValidator);
  const symbol = chainConfig.symbol || 'QMS';
  const factory = contractAddresses.factory;
  const [status, setStatus] = useState('idle');
  const [deployStage, setDeployStage] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [errorRaw, setErrorRaw] = useState(null);
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [logs, setLogs] = useState([
    { msg: 'Ready to deploy your smart account on ' + chainConfig.name + '.', tone: 'grey' },
  ]);
  const logRef = useRef(null);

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
      log('Wrong network. Switch to ' + chainConfig.name + ' first.', 'amber');
      return;
    }
    setStatus('pending');
    setDeployStage(1);
    setErrorMsg('');
    setErrorRaw(null);
    log('Connecting to account factory ' + factory + '…');
    log(`Target validator: ECDSAValidator (${contractAddresses.ecdsaValidator.slice(0, 6)}...)`);
    try {
      log(`Broadcasting createAccount to ${chainConfig.name} (chain ID ${chainConfig.chainId}). Confirm in your wallet.`, 'pink');
      const res = await createSmartAccount({ onStage: (s) => setDeployStage(s) });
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
      log('Smart account online (ECDSA): ' + res.accountAddress, 'green');
      log('Turn on Winternitz OTS on the next step. Your account address stays the same.', 'amber');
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

  const copyPredicted = async () => {
    if (!predicted) return;
    try {
      await navigator.clipboard.writeText(predicted);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const live = isAccountDeployed && !needsMigration;

  return (
    <div className="onb-wrap">
      <div className="onb-steps-bar" role="navigation" aria-label="Setup steps">
        <button type="button" className={'onb-step-pill ' + (isConnected ? 'done' : '')} onClick={() => navigate('/connect-wallet')}>
          <i>{isConnected ? '✓' : '1'}</i>Connect
        </button>
        <button type="button" className={'onb-step-pill ' + (live ? 'done' : 'active')} onClick={() => navigate('/create-account')}>
          <i>{live ? '✓' : '2'}</i>Create account
        </button>
        <button type="button" className={'onb-step-pill ' + (live ? 'active' : '')} onClick={() => navigate('/validator-switch')}>
          <i>3</i>Signing keys
        </button>
      </div>

      {!needsMigration && <FundsWaitingBanner />}
      <MigrateAccountBanner hideIfNothingToMove />

      <div className="page-head" id="create-account-form" tabIndex={-1}>
        <div>
          <h1 className="title">{live ? 'Your smart account is live' : 'Create your smart account'}</h1>
          <p className="sub">
            {live && otsOn
              ? `This account is live on ${chainConfig.name} with Winternitz OTS active.`
              : live
                ? `Deployed and verified on ${chainConfig.name}. Enable one-time signing keys next or go straight to Home.`
                : `Deploy your ERC-4337 smart account on ${chainConfig.name}. It deploys with classic ECDSA so your address stays fixed, then you can enable W-OTS+.`}
          </p>
        </div>
      </div>

      {stuckFallback && (
        <div className="proto-notice warn">
          <div className="proto-notice-copy">
            <b>{stuckFallback.amountQms} {symbol} is on an undeployed fallback address</b>
            <span>{stuckFallback.address} is not a CREATE2 smart account. Create the real account below and fund the predicted address.</span>
          </div>
        </div>
      )}

      {!isConnected && (
        <div className="proto-notice">
          <div className="proto-notice-copy">
            <b>Connect your owner wallet first</b>
            <span>Your connected wallet deploys and owns this smart account.</span>
          </div>
          <button type="button" className="proto-pill-btn primary" onClick={openModal}>Connect wallet</button>
        </div>
      )}

      {isConnected && !isCorrectChain && (
        <div className="proto-notice warn">
          <div className="proto-notice-copy">
            <b>Wrong network selected</b>
            <span>Switch your wallet to {chainConfig.name} (Chain {chainConfig.chainId}) before deploying.</span>
          </div>
          <button type="button" className="proto-pill-btn primary" onClick={() => switchToChain(activeChainId)}>
            Switch to {chainConfig.name}
          </button>
        </div>
      )}

      <div className="onb-hero-grid">
        <section className="sheet pad">
          <div className="onb-card-preview">
            <div className="ocp-top">
              <PremiumLogo size={26} />
              <span className="ocp-chip">{live ? 'Deployed · Live' : 'CREATE2 Preview'}</span>
            </div>
            <PremiumLogo className="ocp-mark" />
            <div className="ocp-bot">
              <small>Smart account address ({chainConfig.name})</small>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <b>{predicted || 'Connect wallet to preview address'}</b>
                {predicted && (
                  <button
                    type="button"
                    onClick={copyPredicted}
                    style={{ background: 'rgba(255,255,255,.2)', color: '#fff', border: 0, borderRadius: 999, padding: '4px 10px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', flex: 'none' }}
                  >
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="onb-kv" style={{ marginBottom: 18 }}>
            <div className="onb-kv-row">
              <span>Owner wallet</span>
              <b style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {isConnected && address ? (
                  <>
                    <WalletLogo id={detectInjectedWallet().id} size={15} />
                    <span className="mono">{short(address)}</span>
                  </>
                ) : (
                  'Not connected'
                )}
              </b>
            </div>
            <div className="onb-kv-row">
              <span>Factory contract</span>
              <b className="mono">
                <a href={getExplorerAddressUrl(factory, chainConfig.chainId)} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>
                  {short(factory)} ↗
                </a>
              </b>
            </div>
            <div className="onb-kv-row">
              <span>Initial validator</span>
              <b>ECDSA (upgradeable to W-OTS+ or Hybrid)</b>
            </div>
            <div className="onb-kv-row">
              <span>Deployment fee</span>
              <b>Paid by owner wallet (createAccount)</b>
            </div>
          </div>

          {errorMsg && (
            <div className="proto-notice err">
              <div className="proto-notice-copy">
                <b>Deployment failed</b>
                <span>{errorMsg}</span>
                {errorRaw && <ErrorDetails error={errorRaw} />}
              </div>
            </div>
          )}

          {status === 'success' && result?.accountAddress && (
            <div className="proto-notice ok">
              <div className="proto-notice-copy">
                <b>Smart account deployed</b>
                <span className="mono">{result.accountAddress}</span>
              </div>
              <button type="button" className="proto-pill-btn dark" onClick={() => navigate('/validator-switch')}>
                Set up signing keys →
              </button>
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {live ? (
              <>
                <button type="button" className="onb-btn-main" onClick={() => navigate(otsOn ? '/dashboard' : '/validator-switch')}>
                  {otsOn ? 'Open wallet Home →' : 'Turn on one-time signing →'}
                </button>
                <button type="button" className="onb-btn-ghost" onClick={() => navigate('/dashboard')}>
                  Go to Home
                </button>
              </>
            ) : (
              <button
                type="button"
                className="onb-btn-main"
                id="deploy-btn"
                style={{ width: '100%', justifyContent: 'center' }}
                disabled={status === 'pending' || isAccountStateLoading || (isConnected && !isCorrectChain)}
                onClick={handleDeploy}
              >
                {!isConnected
                  ? 'Connect wallet to continue'
                  : status === 'pending'
                    ? actionBusyLabel(deployStage)
                    : needsMigration
                      ? 'Create new smart account'
                      : status === 'error'
                        ? 'Try again'
                        : 'Create smart account'}
              </button>
            )}
          </div>

          {!isConnected && (
            <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 10 }}>
              <WalletLogoRow size={20} />
              <span style={{ fontSize: 12, color: 'var(--pp-muted)' }}>Supported owner wallets</span>
            </div>
          )}
        </section>

        <aside style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="sheet pad">
            <div className="h-row">
              <h3>Setup log</h3>
              <span className="tag n">Live</span>
            </div>
            <div ref={logRef} id="status-console" style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 220, overflowY: 'auto', fontSize: 12.5, color: 'var(--pp-ink-2)' }}>
              {logs.map((l, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      marginTop: 6,
                      flex: 'none',
                      background: l.tone === 'green' ? '#2da85b' : l.tone === 'red' ? '#dc2626' : l.tone === 'pink' ? '#e342ca' : l.tone === 'amber' ? '#d97706' : '#94a3b8',
                    }}
                  />
                  <span style={{ overflowWrap: 'anywhere' }}>{l.msg}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="sheet pad">
            <div className="h-row">
              <h3>Have an existing key backup?</h3>
              <span className="tag n">Optional</span>
            </div>
            <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--pp-muted)', lineHeight: 1.5 }}>
              Restore an encrypted QuantumSafe W-OTS+ seed backup on this browser so your remaining one-time signatures stay in sync.
            </p>
            <button type="button" className="proto-pill-btn" onClick={() => setRestoreOpen(true)}>
              Restore encrypted backup
            </button>
          </section>
        </aside>
      </div>

      <SeedVaultDialog open={restoreOpen} mode="restore" onClose={() => setRestoreOpen(false)} />
    </div>
  );
}
