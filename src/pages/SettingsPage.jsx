import Eip1271Card from '../components/Eip1271Card';
import PasskeyVaultControls from '../components/PasskeyVaultControls';
import SessionKeysCard from '../components/SessionKeysCard';
import TokenApprovalsCard from '../components/TokenApprovalsCard';
import { usesWots, validatorLabel } from '../utils/hybridValidator.js';
import { keyHealthAction, mustCreateSecurityAccount } from '../utils/securityUi.js';
import React, { useEffect, useRef, useState } from 'react';
import { isAddress } from 'viem';
import { useNavigate, useLocation } from 'react-router-dom';
import Layout from '../components/Layout';
import { useWallet } from '../context/WalletContext';
import { getExplorerTxUrl, getExplorerAddressUrl } from '../contracts/addresses';
import { fetchPqStateSnapshot } from '../contracts/accountService';
import { Alert, Badge, Button, PageHead, WalletLogo, LiveNet, FaucetLink, detectInjectedWallet, ActionReadyBanner, MigrateAccountBanner, WotsBurnNote, WotsRotationPrompt, AddressCopy, ErrorDetails, actionBusyLabel, shortHash } from '../components/ui';
import { humanizeUserError, isCanceledByUser } from '../utils/userErrors';
import { motion } from 'framer-motion';
import { AnimatedNumber, Stagger, StaggerItem, useTxStages, EASE } from '../motion';
import { PageAura } from '../components/Atmosphere';
import { addContact, deleteContact, listContacts, renameContact } from '../utils/addressBook';
import PendingUserOpBanner from '../components/PendingUserOpBanner';
import ConfirmDialog from '../components/ConfirmDialog';
import ActionTxModal from '../components/ActionTxModal';
import { useReseedFlow } from '../components/ReseedFlow';
import { MAX_PASSPHRASE_HINT_LENGTH, MIN_PASSPHRASE_LENGTH } from '../crypto/seedVault';

export default function SettingsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const tabs = [{ id: 'security', label: 'Security & Backup' }, { id: 'permissions', label: 'Permissions & Recovery' }, { id: 'developer', label: 'Developer Tools' }];
  const requestedTab = new URLSearchParams(location.search).get('tab');
  const settingsTab = tabs.some((tab) => tab.id === requestedTab) ? requestedTab : 'security';
  const selectSettingsTab = (id) => {
    const params = new URLSearchParams(location.search);
    params.set('tab', id);
    navigate({ pathname: location.pathname, search: '?' + params.toString(), hash: '' }, { replace: true });
  };
  useEffect(() => {
    let frame;
    const reveal = () => {
      let id;
      try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
      if (!id) return;
      const target = document.getElementById(id);
      const panel = target?.closest('[data-settings-tab]');
      if (!panel) return;
      if (panel.dataset.settingsTab !== settingsTab) {
        const params = new URLSearchParams(location.search);
        params.set('tab', panel.dataset.settingsTab);
        navigate({ pathname: location.pathname, search: '?' + params.toString(), hash: '#' + encodeURIComponent(id) }, { replace: true });
        return;
      }
      for (let parent = target; parent && parent !== panel; parent = parent.parentElement) {
        if (parent.tagName === 'DETAILS') parent.open = true;
      }
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        target.scrollIntoView({ block: 'start' });
        if (!target.hasAttribute('tabindex') && !/^(INPUT|BUTTON|SELECT|TEXTAREA|A)$/.test(target.tagName)) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      });
    };
    reveal();
    window.addEventListener('hashchange', reveal);
    return () => { window.removeEventListener('hashchange', reveal); if (frame) cancelAnimationFrame(frame); };
  }, [location.hash, location.search, location.pathname, settingsTab, navigate]);
  const wallet = useWallet();
  const {
    isConnected,
    shortAddress,
    address,
    signaturesLeft,
    keyBatch,
    reseedKeyAction,
    backupWotsKeyAction,
    changeWotsPassphraseAction,
    hasLocalEncryptedWots,
    wotsPassphraseHint,
    restoreWotsKeyAction,
    startOverLocalAccountAction,
    showSkippedLegacyAccountsAction,
    hasHiddenLegacyAccounts,
    legacyAccountAddress,
    legacyAccounts,
    wotsUnlocked,
    openModal,
    activeValidator,
    topUpPaymasterAction,
    paymasterDeposit,
    smartAccountAddress,
    isAccountDeployed,
    chainConfig,
    nativeSymbol,
    contractAddresses,
    needsMigration,
    isFactoryAccountDeployed,
    isPaymasterSponsored,
    wotsLedgerDamaged,
    isV2Account,
    pendingValidatorSwitch,
    accountVersion,
    recoveryState,
    generateRecoveryBackupAction,
    commitRecoveryRootAction,
    recoverPqRootAction,
  } = wallet;
  const securityState = { isAccountDeployed, isV2Account, needsMigration, isFactoryAccountDeployed, activeValidator, pendingValidatorSwitch };
  const mustCreate = mustCreateSecurityAccount(securityState);
  const keyAction = keyHealthAction(securityState);
  const symbol = nativeSymbol || chainConfig.symbol;

  const [reseed, setReseed] = useState({ status: 'idle' });
  const [topUp, setTopUp] = useState({ status: 'idle' });
  const [customTopUp, setCustomTopUp] = useState('');
  const [vaultMsg, setVaultMsg] = useState({ status: 'idle' });
  const [contacts, setContacts] = useState(() => listContacts(smartAccountAddress));
  const [newContact, setNewContact] = useState({ name: '', address: '' });
  const [bookMsg, setBookMsg] = useState(null);
  const [editingId, setEditingId] = useState('');
  const [editingName, setEditingName] = useState('');

  useEffect(() => {
    setContacts(listContacts(smartAccountAddress));
    setEditingId('');
    setEditingName('');
    setBookMsg(null);
  }, [smartAccountAddress, chainConfig.chainId]);
  const [pqCheck, setPqCheck] = useState({ status: 'idle', data: null, error: null });
  const pqCheckSeqRef = useRef(0);
  const [recPass, setRecPass] = useState('');
  const [recPendingRoot, setRecPendingRoot] = useState('');
  const [recSetupMsg, setRecSetupMsg] = useState({ status: 'idle' });
  const [recFileDoc, setRecFileDoc] = useState(null);
  const [recFileName, setRecFileName] = useState('');
  const [recUnlockPass, setRecUnlockPass] = useState('');
  const [recRunMsg, setRecRunMsg] = useState({ status: 'idle' });
  const [showChangePass, setShowChangePass] = useState(false);
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmNewPass, setConfirmNewPass] = useState('');
  const [newHint, setNewHint] = useState('');
  const [changePassAck, setChangePassAck] = useState(false);
  const [changePassMsg, setChangePassMsg] = useState({ status: 'idle' });
  const [startOverOpen, setStartOverOpen] = useState(false);
  const [topUpModalOpen, setTopUpModalOpen] = useState(false);
  const [recCommitModalOpen, setRecCommitModalOpen] = useState(false);
  const [recRunModalOpen, setRecRunModalOpen] = useState(false);

  const topUpStage = useTxStages(topUpModalOpen && topUp.status === 'pending', 2, [2200]);
  const recCommitStage = useTxStages(recCommitModalOpen && recSetupMsg.status === 'committing', 3, [1400, 3200]);
  const recRunStage = useTxStages(recRunModalOpen && recRunMsg.status === 'pending', 3, [1600, 3600]);

  const runPqCheck = async () => {
    const seq = ++pqCheckSeqRef.current;
    if (!isConnected || !isAccountDeployed || !smartAccountAddress) {
      setPqCheck({ status: 'idle', data: null, error: null });
      return;
    }
    // Drop the previous scope's snapshot immediately on chain/account change.
    setPqCheck({ status: 'loading', data: null, error: null });
    try {
      const data = await fetchPqStateSnapshot({
        accountAddress: smartAccountAddress,
        ownerAddress: address,
        chainId: chainConfig.chainId,
      });
      if (seq === pqCheckSeqRef.current) setPqCheck({ status: 'ready', data, error: null });
    } catch (err) {
      if (seq === pqCheckSeqRef.current) setPqCheck({ status: 'error', data: null, error: err });
    }
  };

  useEffect(() => {
    runPqCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smartAccountAddress, chainConfig.chainId, isAccountDeployed, isConnected, wotsLedgerDamaged]);

  const isPq = usesWots(activeValidator);
  const sigPct = Math.max(0, Math.min(100, (Number(signaturesLeft) / 16) * 100));
  const low = Number(signaturesLeft) <= 2;

  const { startReseed, reseedBusy, ReseedModals } = useReseedFlow({
    onSuccess: (res) => {
      setReseed({
        status: 'success',
        nextBatch: res.nextBatch,
        txHash: res.txHash,
        note: res.previousKeyUsed ? 'The earlier attempt already used a one-time key.' : '',
      });
    },
    onError: (err) => {
      console.error('Settings reseed error:', err);
      setReseed({ status: 'error', error: err });
    },
  });

  const handleReseed = () => startReseed();

  const handleTopUp = async (amt) => {
    if (!isConnected) {
      openModal();
      return;
    }
    const value = String(amt ?? '').trim();
    const n = parseFloat(value);
    if (!value || !Number.isFinite(n) || n <= 0) {
      setTopUp({ status: 'error', error: new Error(`Enter how much ${symbol} to add to the paymaster deposit.`) });
      return;
    }
    setTopUp({ status: 'pending', amount: value });
    setTopUpModalOpen(true);
    try {
      const res = await topUpPaymasterAction(value);
      setTopUp({ status: 'success', amount: value, txHash: res?.txHash });
      setCustomTopUp('');
    } catch (err) {
      if (isCanceledByUser(err)) {
        setTopUp({ status: 'idle' });
        setTopUpModalOpen(false);
        return;
      }
      setTopUp({ status: 'error', amount: value, error: err });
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
    activeValidator: validatorLabel(activeValidator),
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
      : { quantumSafe: false, note: 'ECDSA has unlimited signatures; Winternitz OTS batches apply after you switch validator.' },
    network: `${chainConfig.name} (Chain ID: ${chainConfig.chainId})`,
    rpc: chainConfig.rpcUrl,
    notice: 'Testnet prototype. Winternitz OTS seeds are encrypted in this browser. Back up the encrypted file. No on-chain freeze exists in this release.',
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
            Keep your wallet safe and manage access in one place.
          </PageHead>
          <div className="settings-tabs" role="tablist" aria-label="Settings sections" onKeyDown={(event) => {
            const index = tabs.findIndex((tab) => tab.id === settingsTab);
            const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
            if (next < 0) return;
            event.preventDefault();
            selectSettingsTab(tabs[next].id);
            document.getElementById('settings-tab-' + tabs[next].id)?.focus();
          }}>
            {tabs.map((tab) => <button key={tab.id} type="button" id={'settings-tab-' + tab.id} role="tab" aria-selected={settingsTab === tab.id} aria-controls={'settings-panel-' + tab.id} tabIndex={settingsTab === tab.id ? 0 : -1} onClick={() => selectSettingsTab(tab.id)}>{tab.label}</button>)}
          </div>
          <MigrateAccountBanner hideIfNothingToMove />
          <ActionReadyBanner needAccount={false} />
          <PendingUserOpBanner />
          <section id="settings-panel-security" className="settings-panel" role="tabpanel" aria-labelledby="settings-tab-security" data-settings-tab="security" hidden={settingsTab !== 'security'} tabIndex={0}>
            <WotsBurnNote showMessages />
            <WotsRotationPrompt loading={reseedBusy || reseed.status === 'pending'} onReseed={handleReseed} />
          <Stagger onMount className="settings-card-grid" stagger={0.1}>
            {/* Key health */}
            <StaggerItem className={'card dash-security' + (isPq ? '' : ' is-classic')}>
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
                    {signaturesLeft} signatures left. Refresh your keys before the last one is used.
                  </p>
                </>
              ) : (
                <>
                  <div className="stat-value" style={{ fontSize: 32 }}>Unlimited</div>
                  <p className="text-muted">Standard signing has no send limit. You can enable quantum-safe signing anytime.</p>
                </>
              )}
              <div className="kv">
                <div className="kv-row"><span>Active validator</span><span>{validatorLabel(activeValidator)}</span></div>
                <div className="kv-row"><span>Key batch</span><span>{isPq ? 'Batch #' + keyBatch : 'N/A until Winternitz OTS is on'}</span></div>
              </div>
              {!isPaymasterSponsored && isPq && (
                <div className="mt-16">
                  <Alert tone="warn" title="This account pays UserOp gas">
                    Keep some native token in this wallet to pay for key refreshes.
                  </Alert>
                </div>
              )}
              <div className="mt-24">
                <Button
                  block
                  variant="primary"
                  arrow={!reseedBusy && reseed.status !== 'pending'}
                  id="reseed-canopy-btn"
                  loading={reseedBusy || reseed.status === 'pending'}
                  disabled={reseedBusy || reseed.status === 'pending'}
                  onClick={
                    keyAction === 'create'
                      ? () => navigate('/create-account')
                      : keyAction === 'pending'
                      ? () => navigate('/validator-switch')
                      : keyAction === 'reseed'
                      ? handleReseed
                      : () => navigate('/validator-switch')
                  }
                >
                  {keyAction === 'create'
                    ? 'Create your smart account first'
                    : keyAction === 'pending'
                    ? 'Pending 24h switch · View status'
                    : !isPq
                    ? 'Enable quantum-safe signing'
                    : reseed.status === 'pending'
                    ? 'Signing…'
                    : reseed.status === 'success'
                    ? 'Batch #' + reseed.nextBatch + ' online · 16 keys ready'
                    : reseed.status === 'error'
                    ? 'Reseed failed · try again'
                    : 'Refresh signing keys'}
                </Button>
              </div>
              {reseed.status === 'success' && (
                <div className="mt-16">
                  <Alert tone="success" title="Post-quantum key reseed succeeded">
                    Fresh batch #{reseed.nextBatch} active with 16 one-time signatures.{' '}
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

          <div className="card" id="wots-backup">
            <div className="card-title">
              <h3>Backup &amp; restore</h3>
              {wotsUnlocked ? <Badge tone="green" dot="">Unlocked</Badge> : <Badge tone="amber" dot="amber">Locked</Badge>}
            </div>
            <p className="text-muted mt-0">
              Save an encrypted backup so you can restore your signing keys on another device.
            </p>
            <div className="row-wrap mt-16">
              <Button
                variant="primary"
                icon="download"
                id="settings-backup-wots-btn"
                loading={vaultMsg.status === 'backup'}
                onClick={async () => {
                  if (!isConnected) {
                    openModal();
                    return;
                  }
                  setVaultMsg({ status: 'backup' });
                  try {
                    const downloaded = await backupWotsKeyAction();
                    setVaultMsg({ status: downloaded ? 'backup-ok' : 'idle' });
                  } catch (err) {
                    setVaultMsg({ status: 'error', error: err });
                  }
                }}
              >
                Back up your quantum key
              </Button>
              <Button
                variant="secondary"
                icon="key"
                id="settings-restore-wots-btn"
                loading={vaultMsg.status === 'restore'}
                onClick={async () => {
                  if (!isConnected) {
                    openModal();
                    return;
                  }
                  setVaultMsg({ status: 'restore' });
                  try {
                    const restore = await restoreWotsKeyAction();
                    setContacts(listContacts(smartAccountAddress));
                    setVaultMsg({
                      status: 'restore-ok',
                      spentLedgerMissing: !!restore?.spentLedgerMissing,
                    });
                  } catch (err) {
                    if (isCanceledByUser(err)) {
                      setVaultMsg({ status: 'idle' });
                      return;
                    }
                    setVaultMsg({ status: 'error', error: err });
                  }
                }}
              >
                Restore from backup
              </Button>
            </div>
            {vaultMsg.status === 'backup-ok' && (
              <div className="mt-16">
                <Alert tone="success" title="Backup downloaded" onClose={() => setVaultMsg({ status: 'idle' })}>
                  Keep the JSON file and your passphrase together. The used-key record is included in this encrypted backup.
                </Alert>
              </div>
            )}
            {vaultMsg.status === 'restore-ok' && (
              <div className="mt-16">
                <Alert
                  tone={vaultMsg.spentLedgerMissing ? 'warn' : 'success'}
                  title={vaultMsg.spentLedgerMissing ? 'Backup restored — used-key record missing' : 'Backup restored'}
                  onClose={() => setVaultMsg({ status: 'idle' })}
                >
                  {vaultMsg.spentLedgerMissing
                    ? 'This older backup had no used-key record. Rotate or reseed before sending. Keys already used on-chain still cannot sign.'
                    : 'Your encrypted quantum key is in this browser. The used-key record from the backup was merged. Keys already used on-chain still cannot sign.'}
                </Alert>
              </div>
            )}
            {vaultMsg.status === 'error' && (
              <div className="mt-16">
                <Alert tone="error" title={humanizeUserError(vaultMsg.error).title} onClose={() => setVaultMsg({ status: 'idle' })}>
                  <ErrorDetails error={vaultMsg.error} />
                </Alert>
              </div>
            )}

            <PasskeyVaultControls revision={changePassMsg.status} />
            {hasLocalEncryptedWots ? (
              <>
                <hr className="divider" />
                {wotsPassphraseHint ? (
                  <div className="mb-12">
                    <Alert tone="info" title="Saved passphrase hint">
                      {wotsPassphraseHint}
                    </Alert>
                  </div>
                ) : null}
                <div className="row-wrap between">
                  <div>
                    <div style={{ fontWeight: 600 }}>Change passphrase</div>
                    <div className="text-muted text-sm">
                      Choose a new passphrase for your local signing keys.
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    id="settings-toggle-change-pass-btn"
                    onClick={() => {
                      const next = !showChangePass;
                      setShowChangePass(next);
                      if (next) {
                        setNewHint(wotsPassphraseHint || '');
                        setChangePassMsg({ status: 'idle' });
                        setChangePassAck(false);
                        setCurPass('');
                        setNewPass('');
                        setConfirmNewPass('');
                      }
                    }}
                  >
                    {showChangePass ? 'Close' : 'Change passphrase'}
                  </Button>
                </div>

                {showChangePass ? (
                  <form
                    className="stack-sm mt-16"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setChangePassMsg({ status: 'pending' });
                      try {
                        const res = await changeWotsPassphraseAction({
                          currentPassphrase: curPass || undefined,
                          newPassphrase: newPass,
                          confirmPassphrase: confirmNewPass,
                          passphraseHint: newHint,
                        });
                        setCurPass('');
                        setNewPass('');
                        setConfirmNewPass('');
                        setChangePassAck(false);
                        setShowChangePass(false);
                        setChangePassMsg({ status: 'success', reencrypted: res?.reencrypted || 0 });
                      } catch (err) {
                        setChangePassMsg({ status: 'error', error: err });
                      }
                    }}
                  >
                    <Alert tone="warn" title="Save your new passphrase — it cannot be reset">
                      Changing your passphrase re-encrypts the keys stored in this browser. Your existing backup files
                      still use the old passphrase, so download a fresh backup JSON right after.
                    </Alert>
                    <label className="field">
                      <span className="field-label">
                        Current passphrase{wotsUnlocked ? ' (optional while unlocked)' : ''}
                      </span>
                      <input
                        id="settings-cur-pass-input"
                        type="password"
                        className="input"
                        autoComplete="current-password"
                        required={!wotsUnlocked}
                        value={curPass}
                        disabled={changePassMsg.status === 'pending'}
                        onChange={(e) => setCurPass(e.target.value)}
                      />
                      {wotsUnlocked ? (
                        <span className="field-help">
                          Session is unlocked — leave blank to use the unlocked session, or enter your current passphrase to confirm.
                        </span>
                      ) : null}
                    </label>
                    <label className="field">
                      <span className="field-label">New passphrase</span>
                      <input
                        id="settings-new-pass-input"
                        type="password"
                        className="input"
                        autoComplete="new-password"
                        minLength={MIN_PASSPHRASE_LENGTH}
                        required
                        value={newPass}
                        disabled={changePassMsg.status === 'pending'}
                        onChange={(e) => setNewPass(e.target.value)}
                      />
                      <span className="field-help">At least {MIN_PASSPHRASE_LENGTH} characters.</span>
                    </label>
                    <label className="field">
                      <span className="field-label">Confirm new passphrase</span>
                      <input
                        id="settings-confirm-new-pass-input"
                        type="password"
                        className="input"
                        autoComplete="new-password"
                        minLength={MIN_PASSPHRASE_LENGTH}
                        required
                        value={confirmNewPass}
                        disabled={changePassMsg.status === 'pending'}
                        onChange={(e) => setConfirmNewPass(e.target.value)}
                      />
                      {confirmNewPass && newPass !== confirmNewPass ? (
                        <span className="field-help text-red">New passphrases do not match yet.</span>
                      ) : null}
                    </label>
                    <label className="field">
                      <span className="field-label">Passphrase hint (optional)</span>
                      <input
                        id="settings-new-hint-input"
                        type="text"
                        className="input"
                        autoComplete="off"
                        maxLength={MAX_PASSPHRASE_HINT_LENGTH}
                        placeholder="e.g. Childhood street + favorite color"
                        value={newHint}
                        disabled={changePassMsg.status === 'pending'}
                        onChange={(e) => setNewHint(e.target.value)}
                      />
                      <span className="field-help">
                        Optional memory clue only. Never put your actual passphrase here.
                      </span>
                    </label>
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={changePassAck}
                        disabled={changePassMsg.status === 'pending'}
                        onChange={(e) => setChangePassAck(e.target.checked)}
                      />
                      <span>I saved my new passphrase somewhere safe and understand it cannot be reset.</span>
                    </label>
                    <div className="row-wrap">
                      <Button
                        type="submit"
                        size="sm"
                        variant="primary"
                        id="settings-submit-change-pass-btn"
                        loading={changePassMsg.status === 'pending'}
                        disabled={
                          changePassMsg.status === 'pending' ||
                          !changePassAck ||
                          newPass.length < MIN_PASSPHRASE_LENGTH ||
                          newPass !== confirmNewPass ||
                          (!wotsUnlocked && !curPass)
                        }
                      >
                        Update passphrase
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={changePassMsg.status === 'pending'}
                        onClick={() => setShowChangePass(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                    {!wotsUnlocked && !curPass ? (
                      <span className="field-help">Enter your current passphrase to verify before updating.</span>
                    ) : newPass.length < MIN_PASSPHRASE_LENGTH || newPass !== confirmNewPass ? (
                      <span className="field-help">Enter matching new passphrases of at least {MIN_PASSPHRASE_LENGTH} characters.</span>
                    ) : !changePassAck ? (
                      <span className="field-help">Check the box above to confirm you saved your new passphrase.</span>
                    ) : null}
                  </form>
                ) : null}

                {changePassMsg.status === 'success' ? (
                  <div className="mt-16">
                    <Alert
                      tone="warn"
                      title="Passphrase updated — download a fresh backup"
                      onClose={() => setChangePassMsg({ status: 'idle' })}
                    >
                      Re-encrypted {changePassMsg.reencrypted} local key{changePassMsg.reencrypted === 1 ? '' : 's'}. All
                      seeds and spent-leaf records were preserved. Older backups still use your previous passphrase.
                      <div className="row-wrap mt-12">
                        <Button
                          size="sm"
                          variant="primary"
                          icon="download"
                          id="settings-download-fresh-backup-btn"
                          onClick={async () => {
                            try {
                              const downloaded = await backupWotsKeyAction();
                              setVaultMsg({ status: downloaded ? 'backup-ok' : 'idle' });
                            } catch (err) {
                              setVaultMsg({ status: 'error', error: err });
                            }
                          }}
                        >
                          Download fresh backup JSON
                        </Button>
                      </div>
                    </Alert>
                  </div>
                ) : null}
                {changePassMsg.status === 'error' ? (
                  <div className="mt-16">
                    <Alert
                      tone="error"
                      title={humanizeUserError(changePassMsg.error).title}
                      onClose={() => setChangePassMsg({ status: 'idle' })}
                    >
                      <ErrorDetails error={changePassMsg.error} />
                    </Alert>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>

          <details className="settings-details settings-grid-wide"><summary>Saved recipients</summary>
          <div className="card">
            <div className="card-title">
              <h3>Address book</h3>
              <Badge>{contacts.length} saved</Badge>
            </div>
            <p className="text-muted mt-0">Names stay on this device. Pick them on Send instead of pasting an address every time.</p>
            <form
              className="contact-add"
              onSubmit={(e) => {
                e.preventDefault();
                setBookMsg(null);
                try {
                  addContact(newContact, smartAccountAddress);
                  setContacts(listContacts(smartAccountAddress));
                  setNewContact({ name: '', address: '' });
                  setBookMsg({ tone: 'success', text: 'Contact saved.' });
                } catch (err) {
                  setBookMsg({ tone: 'error', text: err.message });
                }
              }}
            >
              <div className="field">
                <label className="field-label" htmlFor="book-name">Name</label>
                <input
                  id="book-name"
                  className="input"
                  placeholder="Alice"
                  value={newContact.name}
                  onChange={(e) => setNewContact((c) => ({ ...c, name: e.target.value }))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="book-address">Address</label>
                <input
                  id="book-address"
                  className={'input mono ' + (newContact.address && !isAddress(newContact.address, { strict: false }) ? 'bad' : '')}
                  placeholder="0x…"
                  autoComplete="off"
                  spellCheck={false}
                  value={newContact.address}
                  onChange={(e) => setNewContact((c) => ({ ...c, address: e.target.value }))}
                />
              </div>
              <Button type="submit" icon="plus" disabled={!smartAccountAddress}>Add contact</Button>
            </form>
            {!smartAccountAddress ? (
              <p className="text-muted text-sm mt-8 mb-0">
                Create or connect a smart account first. Contacts are saved separately for each smart account.
              </p>
            ) : null}
            {bookMsg ? (
              <div className="mt-16">
                <Alert tone={bookMsg.tone === 'error' ? 'error' : 'success'} onClose={() => setBookMsg(null)}>
                  {bookMsg.text}
                </Alert>
              </div>
            ) : null}
            {contacts.length === 0 ? (
              <p className="text-muted mb-0 mt-16">No contacts yet.</p>
            ) : (
              <ul className="contact-list">
                {contacts.map((c) => (
                  <li key={c.id} className="contact-row">
                    <div className="contact-row-copy">
                      {editingId === c.id ? (
                        <form
                          className="contact-rename"
                          onSubmit={(e) => {
                            e.preventDefault();
                            try {
                              renameContact(c.id, editingName, smartAccountAddress);
                              setContacts(listContacts(smartAccountAddress));
                              setEditingId('');
                              setBookMsg({ tone: 'success', text: 'Renamed.' });
                            } catch (err) {
                              setBookMsg({ tone: 'error', text: err.message });
                            }
                          }}
                        >
                          <input
                            className="input"
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            aria-label="New contact name"
                          />
                          <Button type="submit" size="sm">Save</Button>
                          <button type="button" className="link-btn text-sm" onClick={() => setEditingId('')}>
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <>
                          <strong>{c.name}</strong>
                          <AddressCopy value={c.address} />
                        </>
                      )}
                    </div>
                    {editingId === c.id ? null : (
                      <div className="contact-row-actions">
                        <button
                          type="button"
                          className="link-btn text-sm"
                          onClick={() => {
                            setEditingId(c.id);
                            setEditingName(c.name);
                          }}
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          className="link-btn text-sm"
                          onClick={() => {
                            deleteContact(c.id, smartAccountAddress);
                            setContacts(listContacts(smartAccountAddress));
                            if (editingId === c.id) setEditingId('');
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          </details>
          <details className="settings-details settings-grid-wide"><summary>Check key records (advanced)</summary>
          <div className="card" id="pq-verify">
            <div className="card-title">
              <h3>Check key records</h3>
              {pqCheck.data?.comparison ? (
                <Badge
                  tone={pqCheck.data.comparison.tone || 'amber'}
                  dot={pqCheck.data.comparison.tone === 'green' ? 'pulse' : pqCheck.data.comparison.tone || 'amber'}
                >
                  {pqCheck.data.comparison.title}
                </Badge>
              ) : (
                <Badge tone="amber">Not checked</Badge>
              )}
            </div>
            <p className="text-muted mt-0">
              Check that your local signing records match this wallet.
            </p>
            {!isConnected || !isAccountDeployed ? (
              <Alert tone="warn" title="Create or connect first">
                This check needs a live smart account on the active network.
              </Alert>
            ) : (
              <>
                {pqCheck.status === 'error' ? (
                  <Alert tone="error" title={humanizeUserError(pqCheck.error).title}>
                    <ErrorDetails error={pqCheck.error} />
                  </Alert>
                ) : null}
                {pqCheck.data ? (
                  <>
                    <div className="grid grid-2 mt-16 pq-verify-grid">
                      <div>
                        <div className="label">On-chain</div>
                        <div className="kv">
                          <div className="kv-row">
                            <span>Validator</span>
                            <span>
                              {pqCheck.data.onChain.mode === 'hybrid' ? 'Hybrid (ECDSA + WOTS)' : pqCheck.data.onChain.mode === 'pq'
                                ? 'Winternitz OTS'
                                : pqCheck.data.onChain.mode === 'ecdsa'
                                ? 'ECDSA'
                                : 'Unknown'}
                            </span>
                          </div>
                          <div className="kv-row">
                            <span>Merkle root</span>
                            <span className="mono">
                              {pqCheck.data.onChain.merkleRoot
                                ? shortHash(pqCheck.data.onChain.merkleRoot, 10, 8)
                                : '—'}
                            </span>
                          </div>
                          <div className="kv-row">
                            <span>Epoch / batch</span>
                            <span>{pqCheck.data.onChain.epoch}</span>
                          </div>
                          <div className="kv-row">
                            <span>Used leaves</span>
                            <span>
                              {pqCheck.data.onChain.usedLeaves} / 16
                            </span>
                          </div>
                          <div className="kv-row">
                            <span>Remaining</span>
                            <span>{pqCheck.data.onChain.remainingLeaves}</span>
                          </div>
                        </div>
                      </div>
                      <div>
                        <div className="label">This browser</div>
                        <div className="kv">
                          <div className="kv-row">
                            <span>Active batch</span>
                            <span>
                              {pqCheck.data.local.batchNumber != null
                                ? `#${pqCheck.data.local.batchNumber}`
                                : '—'}
                            </span>
                          </div>
                          <div className="kv-row">
                            <span>Local root</span>
                            <span className="mono">
                              {pqCheck.data.local.merkleRoot
                                ? shortHash(pqCheck.data.local.merkleRoot, 10, 8)
                                : '—'}
                            </span>
                          </div>
                          <div className="kv-row">
                            <span>Spent leaves</span>
                            <span>{pqCheck.data.local.spentCount} / 16</span>
                          </div>
                          <div className="kv-row">
                            <span>Remaining</span>
                            <span>{pqCheck.data.local.remaining}</span>
                          </div>
                          <div className="kv-row">
                            <span>Ledger</span>
                            <span>
                              {pqCheck.data.local.ledgerDamaged
                                ? 'Damaged'
                                : pqCheck.data.local.spentLedgerMissing
                                ? 'Incomplete'
                                : 'OK'}
                            </span>
                          </div>
                          <div className="kv-row">
                            <span>Backup confirmed</span>
                            <span>{pqCheck.data.local.backupConfirmed ? 'Yes' : 'Not yet'}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                    {pqCheck.data.comparison?.message ? (
                      <div className="mt-16">
                        <Alert
                          tone={
                            pqCheck.data.comparison.tone === 'green'
                              ? 'success'
                              : pqCheck.data.comparison.tone === 'red'
                              ? 'error'
                              : pqCheck.data.comparison.tone === 'info' ? 'info' : 'warn'
                          }
                          title={pqCheck.data.comparison.title}
                        >
                          {pqCheck.data.comparison.message}
                        </Alert>
                      </div>
                    ) : null}
                    {pqCheck.data.onChain.readError ? (
                      <p className="text-muted text-sm">{pqCheck.data.onChain.readError}</p>
                    ) : null}
                  </>
                ) : null}
                <div className="row-wrap mt-16">
                  <Button
                    size="sm"
                    variant="primary"
                    loading={pqCheck.status === 'loading'}
                    onClick={runPqCheck}
                  >
                    Re-check on-chain
                  </Button>
                  {pqCheck.data?.comparison?.action === 'restore' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => document.getElementById('wots-backup')?.scrollIntoView({ behavior: 'smooth' })}
                    >
                      Restore backup
                    </Button>
                  ) : null}
                  {pqCheck.data?.comparison?.action === 'switch' ? (
                    <Button size="sm" variant="secondary" onClick={() => navigate('/validator-switch')}>
                      Switch validator
                    </Button>
                  ) : null}
                  {isPq && pqCheck.data?.comparison?.action !== 'switch' ? (
                    <Button size="sm" variant="outline" onClick={handleReseed}>
                      Reseed new batch
                    </Button>
                  ) : null}
                </div>
                {pqCheck.data?.checkedAt ? (
                  <p className="text-muted text-sm mt-8 mb-0">
                    Last check {new Date(pqCheck.data.checkedAt).toLocaleString()}
                  </p>
                ) : null}
              </>
            )}
          </div>

          </details>
          </Stagger>
          </section>
          <section id="settings-panel-permissions" className="settings-panel" role="tabpanel" aria-labelledby="settings-tab-permissions" data-settings-tab="permissions" hidden={settingsTab !== 'permissions'} tabIndex={0}>
          <div className="settings-card-grid">
            <SessionKeysCard />
            <TokenApprovalsCard />
          <div className="card" id="pq-recovery">
            <div className="card-title">
              <h3>Emergency recovery</h3>
              {!recoveryState?.supported ? (
                <Badge tone="amber">v2 only</Badge>
              ) : recoveryState.configured ? (
                <Badge tone="green" dot="">Configured</Badge>
              ) : (
                <Badge tone="amber" dot="amber">Not set</Badge>
              )}
            </div>
            <p className="text-muted mt-0">
              Keep an offline recovery backup in case you lose access to this device.
            </p>
            {!recoveryState?.supported ? (
              <Alert tone="info" title="Available on QuantumSafe v2">
                {isAccountDeployed
                  ? `This wallet uses ${accountVersion || 'v1'}. Emergency recovery is available with v2 wallets.`
                  : 'Create or connect a QuantumSafe v2 smart account to configure offline PQ recovery leaves.'}
              </Alert>
            ) : (
              <>
                <div className="kv">
                  <div className="kv-row">
                    <span>Recovery root</span>
                    <span className="mono">
                      {recoveryState.configured ? shortHash(recoveryState.recoveryRoot, 10, 8) : 'Not configured'}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span>Recovery epoch</span>
                    <span>{recoveryState.configured ? recoveryState.recoveryEpoch : '—'}</span>
                  </div>
                  <div className="kv-row">
                    <span>Recovery leaves</span>
                    <span>
                      {recoveryState.configured
                        ? `${recoveryState.remainingCount} / 16 remaining (${recoveryState.usedCount} used)`
                        : '16 available once configured'}
                    </span>
                  </div>
                </div>

                <hr className="divider" />
                <div className="label mb-8">1. Generate offline recovery backup &amp; commit root</div>
                <form
                  className="stack-sm"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!isConnected) {
                      openModal();
                      return;
                    }
                    setRecSetupMsg({ status: 'generating' });
                    try {
                      const res = await generateRecoveryBackupAction(recPass);
                      setRecPendingRoot(res.recoveryRoot);
                      setRecPass('');
                      setRecSetupMsg({ status: 'generated', recoveryRoot: res.recoveryRoot });
                    } catch (err) {
                      setRecSetupMsg({ status: 'error', error: err });
                    }
                  }}
                >
                  <div className="field">
                    <label className="field-label" htmlFor="rec-passphrase">
                      Passphrase for recovery backup (min 10 characters)
                    </label>
                    <input
                      id="rec-passphrase"
                      type="password"
                      className="input"
                      autoComplete="new-password"
                      placeholder="Choose a strong offline passphrase"
                      value={recPass}
                      onChange={(e) => setRecPass(e.target.value)}
                    />
                  </div>
                  <div className="row-wrap">
                    <Button
                      type="submit"
                      size="sm"
                      variant="outline"
                      icon="download"
                      loading={recSetupMsg.status === 'generating'}
                      disabled={recSetupMsg.status === 'generating' || recSetupMsg.status === 'committing'}
                    >
                      Generate &amp; download recovery backup
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      loading={recSetupMsg.status === 'committing'}
                      disabled={!recPendingRoot || recSetupMsg.status === 'committing'}
                      onClick={async () => {
                        setRecSetupMsg({ status: 'committing', recoveryRoot: recPendingRoot });
                        setRecCommitModalOpen(true);
                        try {
                          const res = await commitRecoveryRootAction(recPendingRoot, isPaymasterSponsored);
                          setRecSetupMsg({
                            status: 'committed',
                            recoveryRoot: recPendingRoot,
                            txHash: res?.txHash,
                            userOpHash: res?.userOpHash,
                          });
                        } catch (err) {
                          if (isCanceledByUser(err)) {
                            setRecSetupMsg({ status: 'generated', recoveryRoot: recPendingRoot });
                            setRecCommitModalOpen(false);
                            return;
                          }
                          setRecSetupMsg({ status: 'error', error: err });
                        }
                      }}
                    >
                      Commit root on-chain
                    </Button>
                  </div>
                  {!recPendingRoot ? (
                    <span className="field-help">
                      Step 1: enter a passphrase and download your recovery backup JSON first to enable committing on-chain.
                    </span>
                  ) : null}
                </form>
                {recPendingRoot ? (
                  <p className="text-muted text-sm mt-8 mb-0">
                    Pending recovery root: <span className="mono">{shortHash(recPendingRoot, 10, 8)}</span>
                  </p>
                ) : null}
                {recSetupMsg.status === 'generated' ? (
                  <div className="mt-12">
                    <Alert tone="warn" title="Recovery backup downloaded — commit root next">
                      Store the JSON file and passphrase offline. Then click &ldquo;Commit root on-chain&rdquo; to
                      activate it on HashBasedValidator.
                    </Alert>
                  </div>
                ) : null}
                {recSetupMsg.status === 'committed' ? (
                  <div className="mt-12">
                    <Alert tone="success" title="Recovery root committed on-chain">
                      Offline recovery leaves are active.{' '}
                      {recSetupMsg.txHash ? (
                        <a href={getExplorerTxUrl(recSetupMsg.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">
                          View transaction ↗
                        </a>
                      ) : null}
                    </Alert>
                  </div>
                ) : null}
                {recSetupMsg.status === 'error' ? (
                  <div className="mt-12">
                    <Alert
                      tone="error"
                      title={humanizeUserError(recSetupMsg.error).title}
                      onClose={() => setRecSetupMsg({ status: 'idle' })}
                    >
                      <ErrorDetails error={recSetupMsg.error} />
                    </Alert>
                  </div>
                ) : null}

                <hr className="divider" />
                <div className="label mb-8">2. Emergency recovery (rotate daily PQ root)</div>
                <form
                  className="stack-sm"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!isConnected) {
                      openModal();
                      return;
                    }
                    if (!recFileDoc) {
                      setRecRunMsg({ status: 'error', error: new Error('Select a recovery backup JSON file first.') });
                      return;
                    }
                    setRecRunMsg({ status: 'pending' });
                    setRecRunModalOpen(true);
                    try {
                      const res = await recoverPqRootAction({
                        backupDoc: recFileDoc,
                        passphrase: recUnlockPass,
                      });
                      setRecUnlockPass('');
                      setRecRunMsg({
                        status: 'success',
                        txHash: res?.txHash,
                        newBatch: res?.newBatch,
                        leafIndex: res?.leafIndex,
                      });
                    } catch (err) {
                      if (isCanceledByUser(err)) {
                        setRecRunMsg({ status: 'idle' });
                        setRecRunModalOpen(false);
                        return;
                      }
                      setRecRunMsg({ status: 'error', error: err });
                    }
                  }}
                >
                  <div className="field">
                    <label className="field-label" htmlFor="rec-backup-file">Recovery backup JSON</label>
                    <label className="btn btn-secondary recovery-upload" htmlFor="rec-backup-file" tabIndex={0} role="button" onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); document.getElementById("rec-backup-file")?.click(); } }}>Choose recovery backup</label>
                    <input
                      id="rec-backup-file"
                      hidden
                      type="file"
                      accept="application/json,.json"
                      className="input"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) {
                          setRecFileDoc(null);
                          setRecFileName('');
                          return;
                        }
                        try {
                          const text = await file.text();
                          setRecFileDoc(JSON.parse(text));
                          setRecFileName(file.name);
                          setRecRunMsg({ status: 'idle' });
                        } catch {
                          setRecFileDoc(null);
                          setRecFileName('');
                          setRecRunMsg({ status: 'error', error: new Error('Could not parse that JSON file.') });
                        }
                      }}
                    />
                    {recFileName ? <span className="field-help">Loaded: {recFileName}</span> : null}
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="rec-unlock-pass">Recovery backup passphrase</label>
                    <input
                      id="rec-unlock-pass"
                      type="password"
                      className="input"
                      autoComplete="off"
                      placeholder="Enter passphrase for the recovery backup"
                      value={recUnlockPass}
                      onChange={(e) => setRecUnlockPass(e.target.value)}
                    />
                  </div>
                  <div className="row-wrap">
                    <Button
                      type="submit"
                      size="sm"
                      variant="primary"
                      loading={recRunMsg.status === 'pending'}
                      disabled={!recoveryState.configured || !recFileDoc || !recUnlockPass || recRunMsg.status === 'pending'}
                    >
                      Recover daily PQ root
                    </Button>
                  </div>
                  {!recoveryState.configured ? (
                    <span className="field-help">No recovery root is configured on-chain yet. Complete step 1 first.</span>
                  ) : !recFileDoc || !recUnlockPass ? (
                    <span className="field-help">Load your offline recovery backup JSON and enter its passphrase to continue.</span>
                  ) : null}
                </form>
                {recRunMsg.status === 'success' ? (
                  <div className="mt-12">
                    <Alert tone="success" title={`Account recovered to batch #${recRunMsg.newBatch}`}>
                      Used recovery leaf #{recRunMsg.leafIndex}. Your new daily PQ batch has 16 fresh keys.{' '}
                      {recRunMsg.txHash ? (
                        <a href={getExplorerTxUrl(recRunMsg.txHash, chainConfig.chainId)} target="_blank" rel="noreferrer">
                          View transaction ↗
                        </a>
                      ) : null}
                    </Alert>
                  </div>
                ) : null}
                {recRunMsg.status === 'error' ? (
                  <div className="mt-12">
                    <Alert
                      tone="error"
                      title={humanizeUserError(recRunMsg.error).title}
                      onClose={() => setRecRunMsg({ status: 'idle' })}
                    >
                      <ErrorDetails error={recRunMsg.error} />
                    </Alert>
                  </div>
                ) : null}
              </>
            )}
          </div>

          </div>
          </section>
          <section id="settings-panel-developer" className="settings-panel" role="tabpanel" aria-labelledby="settings-tab-developer" data-settings-tab="developer" hidden={settingsTab !== 'developer'} tabIndex={0}>
          <Stagger onMount className="settings-card-grid" stagger={0.1}>
            <Eip1271Card />
            {/* Paymaster */}
            <StaggerItem className="card dash-pay">
              <div className="card-title">
                <h3>Gas sponsor / Paymaster</h3>
                <Badge tone="pink">EntryPoint deposit</Badge>
              </div>
              <p className="text-muted mt-0">Manage the shared fee pool and choose sponsored sends when available.</p>
              <label className="check-row mt-16">
                <input id="settings-sponsor-sends-toggle" type="checkbox" checked={isPaymasterSponsored && wallet.sponsorSendsEnabled}
                  disabled={!isPaymasterSponsored || !wallet.isCorrectChain || wallet.isActionLoading}
                  onChange={(event) => wallet.setSponsorSendsEnabled(event.target.checked)} />
                <span>Use the gas sponsor for new sends</span>
              </label>
              <p className="text-muted text-sm">{isPaymasterSponsored ? 'Applies to single and batch sends in this browser tab. Your connected wallet still pays the submission fee.' : 'Sponsorship is not available for this account. Sends use your wallet balance for fees.'}</p>
              <div className="stat-value" style={{ fontSize: 44 }} id="settings-paymaster-deposit-val">
                {pmValue != null
                  ? <><AnimatedNumber value={pmValue} decimals={4} startOnView={false} />{' '}<span className="stat-unit">{symbol}</span></>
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
                    {topUp.status === 'pending' ? actionBusyLabel(1) : 'Top up'}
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
                <div className="mt-16">
                  <Alert tone="error" title={humanizeUserError(topUp.error).title} onClose={() => setTopUp({ status: 'idle' })}>
                    <ErrorDetails error={topUp.error} />
                  </Alert>
                </div>
              )}
            </StaggerItem>


          {/* Account */}
          <div className="card">
            <div className="card-title">
              <h3>Account details</h3>
              <button type="button" className="link-btn text-sm" onClick={() => navigate(mustCreate ? '/create-account' : '/validator-switch')}>Change security →</button>
            </div>
            <div className="kv">
              <div className="kv-row">
                <span>Owner wallet</span>
                <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                  <span className={'wallet-chip' + (address ? ' mono text-sm break' : '')}>
                    {address ? <WalletLogo id={detectInjectedWallet().id} size={16} /> : null}
                    {address ? <AddressCopy value={address} /> : 'Not connected'}
                  </span>
                </span>
              </div>
              <div className="kv-row">
                <span>Smart account</span>
                <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                  {isConnected && smartAccountAddress ? <AddressCopy value={smartAccountAddress} /> : '—'}
                </span>
              </div>
              <div className="kv-row"><span>Network</span><LiveNet extra={null} /></div>
            </div>

            {needsMigration && (legacyAccountAddress || (Array.isArray(legacyAccounts) && legacyAccounts.length > 0)) ? (
              <div className="mt-16">
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    if (!isConnected) {
                      openModal();
                      return;
                    }
                    setStartOverOpen(true);
                  }}
                >
                  Start over in this browser
                </Button>
              </div>
            ) : null}
            {hasHiddenLegacyAccounts ? (
              <div className="mt-16">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    if (!isConnected) {
                      openModal();
                      return;
                    }
                    showSkippedLegacyAccountsAction();
                    navigate('/dashboard');
                  }}
                >
                  Show hidden old accounts
                </Button>
              </div>
            ) : null}

            <details className="disclosure mt-16">
              <summary>Advanced: key manifest (JSON)</summary>
              <div className="disclosure-body">
                <p className="text-muted mt-0">A summary of your account's validator and key batch. No private keys are included.</p>
                <pre className="code">{JSON.stringify(buildManifest(), null, 2)}</pre>
                <Button variant="secondary" icon="download" className="mt-16" onClick={downloadManifest}>Download JSON Manifest</Button>
              </div>
            </details>
          </div>

          <div className="card">
            <div className="card-title">
              <h3>Testnet prototype</h3>
              <Badge>Honest limits</Badge>
            </div>
            <p className="text-muted mt-0">
              This release has no on-chain freeze. Winternitz OTS seeds are encrypted in this browser. Disconnect or idle locks the decrypted key. For test {symbol}, use the faucet.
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
          </Stagger>
          </section>
        </div>
      </div>

      {ReseedModals}

      <ConfirmDialog
        id="settings-start-over-dialog"
        open={startOverOpen}
        tone="danger"
        title="Start over in this browser?"
        summary="This hides leftover old Quantum Safe accounts in this browser so you can focus on your new account."
        steps={[
          'Hidden old accounts disappear from your Dashboard and Settings banners here.',
          'Nothing is deleted from MetaMask, and all on-chain contracts and funds remain safe on the network.',
          'You can reveal hidden old accounts again anytime from Settings.',
        ]}
        confirmLabel="Hide old accounts"
        cancelLabel="Keep showing"
        confirmVariant="danger"
        onConfirm={() => {
          setStartOverOpen(false);
          startOverLocalAccountAction();
          navigate(isAccountDeployed ? '/dashboard' : '/create-account');
        }}
        onCancel={() => setStartOverOpen(false)}
      />

      <ActionTxModal
        id="paymaster-topup-tx-modal"
        open={topUpModalOpen}
        status={topUp.status === 'success' ? 'success' : topUp.status === 'error' ? 'error' : 'pending'}
        steps={[
          { label: 'Confirm top-up in your wallet', sub: 'Approve sending the deposit to the EntryPoint paymaster' },
          { label: `Confirming on ${chainConfig.shortName}`, sub: 'Waiting for the deposit transaction to mine' },
        ]}
        stage={topUpStage}
        pendingTitle={topUpStage === 0 ? 'Check your wallet to approve' : `Confirming on ${chainConfig.shortName}…`}
        pendingNote={`Depositing ${topUp.amount || ''} ${symbol} into the BasicPaymaster gas pool.`}
        walletCue="Check your wallet popup to approve sending the deposit to the EntryPoint paymaster."
        error={topUp.error}
        onClose={() => setTopUpModalOpen(false)}
        successTitle="Paymaster topped up"
        successSubtitle={`Added ${topUp.amount || ''} ${symbol} to the EntryPoint paymaster deposit on ${chainConfig.name}.`}
        rows={[
          { label: 'Amount deposited', value: `${topUp.amount || ''} ${symbol}` },
          { label: 'Network', value: chainConfig.name },
        ]}
        txHash={topUp.txHash || ''}
      />

      <ActionTxModal
        id="recovery-commit-tx-modal"
        open={recCommitModalOpen}
        status={
          recSetupMsg.status === 'committed'
            ? 'success'
            : recSetupMsg.status === 'error'
            ? 'error'
            : 'pending'
        }
        steps={[
          { label: 'Preparing recovery root UserOp', sub: 'Encoding setRecoveryRoot on HashBasedValidator' },
          { label: 'Confirm transaction in your wallet', sub: 'Approve the popup to save your recovery root on-chain' },
          { label: `Confirming on ${chainConfig.shortName}`, sub: 'Waiting for the network to activate recovery leaves' },
        ]}
        stage={recCommitStage}
        pendingTitle={recCommitStage <= 1 ? 'Check your wallet to approve' : `Confirming on ${chainConfig.shortName}…`}
        pendingNote="Activating your offline 16-leaf PQ recovery root on-chain."
        walletCue="Check your wallet popup to approve registering your offline recovery root."
        error={recSetupMsg.error}
        onClose={() => setRecCommitModalOpen(false)}
        successTitle="Recovery root active"
        successSubtitle="Your 16 offline PQ recovery leaves are now registered on HashBasedValidator."
        rows={[
          {
            label: 'Recovery root',
            value: recSetupMsg.recoveryRoot ? shortHash(recSetupMsg.recoveryRoot, 10, 8) : '—',
            mono: true,
          },
          { label: 'Network', value: chainConfig.name },
        ]}
        txHash={recSetupMsg.txHash || ''}
        userOpHash={recSetupMsg.userOpHash || ''}
      />

      <ActionTxModal
        id="recovery-run-tx-modal"
        open={recRunModalOpen}
        status={
          recRunMsg.status === 'success'
            ? 'success'
            : recRunMsg.status === 'error'
            ? 'error'
            : 'pending'
        }
        steps={[
          {
            label: 'Decrypting recovery backup & generating fresh batch',
            sub: 'Building 16 new daily PQ keys and signing with an unused recovery leaf',
          },
          {
            label: 'Confirm recovery transaction in your wallet',
            sub: 'Approve submitting recoverMerkleRoot on-chain',
          },
          {
            label: `Confirming new daily PQ root on ${chainConfig.shortName}`,
            sub: 'Waiting for the network to activate your recovered keys',
          },
        ]}
        stage={recRunStage}
        pendingTitle={
          recRunStage === 0
            ? 'Preparing recovered keys…'
            : recRunStage === 1
            ? 'Check your wallet to approve'
            : `Confirming on ${chainConfig.shortName}…`
        }
        pendingNote="Rotating your daily Winternitz OTS root using one offline recovery leaf."
        walletCue="Check your wallet popup to approve the recovery transaction (save the new daily backup JSON that downloads)."
        error={recRunMsg.error}
        onClose={() => setRecRunModalOpen(false)}
        successTitle={`Account recovered to batch #${recRunMsg.newBatch}`}
        successSubtitle="Your new daily PQ batch has 16 fresh one-time keys ready to use."
        rows={[
          { label: 'New daily batch', value: `Batch #${recRunMsg.newBatch}` },
          { label: 'Recovery leaf used', value: recRunMsg.leafIndex == null ? '—' : `#${recRunMsg.leafIndex}` },
          { label: 'Network', value: chainConfig.name },
        ]}
        txHash={recRunMsg.txHash || ''}
      />
    </Layout>
  );
}
