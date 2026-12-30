import '../styles/seed-vault.css';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Alert, Button, ErrorDetails, Icon } from './ui';
import { humanizeUserError } from '../utils/userErrors';
import { MAX_PASSPHRASE_HINT_LENGTH, MIN_PASSPHRASE_LENGTH, peekBackupPassphraseHint } from '../crypto/seedVault';
import { vaultValidation } from '../utils/vaultValidation.js';
import { passkeySupport } from '../crypto/passkeyVault';

const VAULT_EMOJI = { warning:'\u26a0\ufe0f', lock:'\ud83d\udd10', backup:'\ud83d\udcbe', success:'\u2705' };
function VaultEmoji({ kind = 'lock' }) {
  return <span className={'qs-vault-emoji qs-vault-emoji-' + kind} aria-hidden="true">{VAULT_EMOJI[kind] || VAULT_EMOJI.lock}</span>;
}
function VaultAlert({ tone = 'info', badge, ...props }) {
  const kind = badge || (tone === 'warn' || tone === 'error' ? 'warning' : tone === 'success' ? 'success' : 'lock');
  return <Alert {...props} tone={tone} icon={<VaultEmoji kind={kind} />} />;
}

function PassphraseInput({ visible, onToggleVisible, disabled, validationTone, ...inputProps }) {
  return (
    <div className={"input-wrap pass-field" + (validationTone ? " qs-pass-" + validationTone : "")}>
      <input className="input" disabled={disabled} {...inputProps} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        className="pass-toggle"
        onClick={onToggleVisible}
        onMouseDown={(e) => e.preventDefault()}
        aria-label={visible ? 'Hide passphrase' : 'Show passphrase'}
        aria-pressed={visible}
        disabled={disabled}
      >
        <Icon name={visible ? 'eyeOff' : 'eye'} size={18} />
      </button>
    </div>
  );
}

function InlineValidation({ id, tone = 'neutral', children, count }) {
  return <div className={'qs-vault-validation qs-validation-' + tone} id={id} role="status" aria-live="polite" aria-atomic="true">
    <span className="qs-validation-copy">{children ? <><span className="qs-validation-glyph" aria-hidden="true">{tone === 'success' ? '\u2705' : tone === 'neutral' ? '\u2139\ufe0f' : '\u26a0\ufe0f'}</span><span>{children}</span></> : null}</span>
    {count != null ? <span className="qs-validation-count">{count} / {MIN_PASSPHRASE_LENGTH}</span> : null}
  </div>;
}

const COPY = {
  setup: {
    title: 'Protect your quantum key',
    body: 'Choose a passphrase. It encrypts the one-time keys in this browser. You will need it to send and to restore a backup.',
    submit: 'Encrypt and continue',
  },
  'change-passphrase': {
    title: 'Change your passphrase',
    body: 'Enter your current passphrase, then choose a new one. Download a fresh backup after saving.',
    submit: 'Save new passphrase',
  },
  migrate: {
    title: 'Encrypt your quantum key',
    body: 'This browser still has an old unencrypted quantum key. Set a passphrase to lock it, then save a backup.',
    submit: 'Encrypt and continue',
  },
  unlock: {
    title: 'Unlock your quantum key',
    body: 'Enter the passphrase for the encrypted Winternitz OTS keys in this browser.',
    submit: 'Unlock',
  },
  'backup-confirm': {
    title: 'Back up your quantum key',
    body: 'An encrypted backup file just downloaded. Keep it somewhere safe. If you clear this site or use another browser, you will need this file and your passphrase.',
    submit: 'Continue',
  },
  restore: {
    title: 'Restore a quantum key backup',
    body: 'Choose the backup file you downloaded when you turned on Winternitz OTS for this account, and enter that passphrase. A backup from a newer account or another network will not match. New backups include the used-key record and merge it into this browser.',
    submit: 'Restore',
  },
  'restore-warn': {
    title: 'Backup restored',
    body: 'The used-key record from the backup was merged into this browser. Leaves this browser already marked used were kept.',
    submit: 'I understand',
  },
  'restore-conflict': {
    title: 'This browser already has a different key',
    body: 'A backup of the quantum key already in this browser just downloaded. Restoring will replace it. Confirm only if you mean to overwrite it.',
    submit: 'Replace anyway',
  },
  'seed-pair': {
    title: 'Two quantum keys were kept',
    body: 'Two different quantum keys were found for the same batch. Both were kept.',
    submit: 'Continue',
  },
};

export default function SeedVaultDialog({
  open,
  mode,
  busy,
  error,
  onSubmit,
  onCancel,
  onDownloadAgain,
  onStartNewAccount,
  conflictBatch,
  messages,
  spentLedgerMissing,
  passphraseHint = '',
  passkeyEnrolled = false,
}) {
  const [passphrase, setPassphrase] = useState('');
  const [currentPassphrase, setCurrentPassphrase] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [hint, setHint] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [saved, setSaved] = useState(false);
  const [raw, setRaw] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileHint, setFileHint] = useState('');
  const [fileReading, setFileReading] = useState(false);
  const [fileError, setFileError] = useState('');
  const fileEpoch = useRef(0);

  useEffect(() => {
    fileEpoch.current += 1;
    setShowCurrentPass(false);
    setShowPass(false);
    setShowConfirm(false);
    if (!open) return;
    setPassphrase('');
    setCurrentPassphrase('');
    setFileReading(false);
    setFileError('');
    setConfirm('');
    setHint('');
    setAcknowledged(false);
    setSaved(false);
    setRaw('');
    setFileName('');
    setFileHint('');
  }, [open, mode]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  const copy = COPY[mode] || COPY.unlock;
  const passkey = passkeySupport();
  const restoreWarnBody = spentLedgerMissing
    ? 'This backup has no used-key record. Start a new key batch before sending. Keys already used on-chain still cannot sign.'
    : copy.body;
  const bodyText =
    mode === 'restore-warn'
      ? restoreWarnBody
      : mode === 'seed-pair' && messages?.length
        ? messages.join(' ')
        : copy.body;
  const modeBadge = mode === 'restore-warn' ? (spentLedgerMissing ? 'warning' : 'success')
    : ['restore-conflict','seed-pair','migrate'].includes(mode) ? 'warning'
    : ['restore','backup-confirm'].includes(mode) ? 'backup' : 'lock';
  const validation = vaultValidation({ mode, passphrase, confirm, currentPassphrase, acknowledged, saved, raw, busy, fileReading, fileError });
  const { needsPass, needsConfirm, change: isChange, mismatch: confirmMismatch } = validation;
  const submitDisabled = validation.disabled;

  const handleFile = async (e) => {
    const epoch = ++fileEpoch.current;
    const file = e.target.files?.[0];
    setRaw(''); setFileHint(''); setFileError(''); setFileName(file?.name || '');
    setFileReading(!!file);
    if (!file) return;
    try {
      const text = await file.text();
      if (epoch !== fileEpoch.current) return;
      if (!text.trim()) { setFileError('This file is empty. Choose your encrypted backup.'); return; }
      setRaw(text); setFileHint(peekBackupPassphraseHint(text));
    } catch {
      if (epoch === fileEpoch.current) setFileError('Could not read this file. Choose your encrypted backup again.');
    } finally {
      if (epoch === fileEpoch.current) setFileReading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (submitDisabled) return;
    onSubmit({ passphrase, currentPassphrase, confirm, hint, acknowledged, saved, raw });
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop modal-top qs-vault-backdrop"
          onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.2 } }}
          transition={{ duration: 0.22 }}
        >
          <motion.div
            className={'modal qs-vault-dialog' + (needsConfirm || mode === 'unlock' ? ' qs-vault-setup' : '')}
            role="dialog"
            aria-modal="true"
            aria-labelledby="seed-vault-title"
            initial={{ opacity: 0, y: 26, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98, transition: { duration: 0.16 } }}
            transition={{ type: 'spring', stiffness: 400, damping: 30, mass: 0.8 }}
          >
            <div className="modal-head">
              <div className="qs-vault-heading"><VaultEmoji kind={modeBadge} /><h2 id="seed-vault-title">{copy.title}</h2></div>
              <button type="button" className="close-btn" onClick={onCancel} aria-label="Close" disabled={busy}>
                <Icon name="close" size={16} />
              </button>
            </div>
            <div className="qs-vault-grid">
              <aside className="qs-vault-intro">
                <p className="text-muted mt-0">{bodyText}</p>
                {needsConfirm ? <VaultAlert tone="warn" title="Save this passphrase">
                  It cannot be reset. Keep your backup file safe.
                </VaultAlert> : null}
              </aside>
              <form className="qs-vault-form" onSubmit={handleSubmit} noValidate>
                <div className="qs-vault-fields">
            {error ? (
              <div className="mt-8">
                <VaultAlert tone="error" title={humanizeUserError(error).title}>
                  <ErrorDetails error={error} />
                </VaultAlert>
              </div>
            ) : null}


              {mode === 'unlock' && passphraseHint ? (
                <VaultAlert tone="info" title="Passphrase hint">
                  {passphraseHint}
                </VaultAlert>
              ) : null}

              {mode === 'restore' && (fileHint || passphraseHint) ? (
                <VaultAlert tone="info" badge="backup" title="Passphrase hint from backup">
                  {fileHint || passphraseHint}
                </VaultAlert>
              ) : null}

              {isChange ? (
                <label className="field" htmlFor="qs-vault-current">
                  <span className="field-label">Current passphrase</span>
                  <PassphraseInput id="qs-vault-current" visible={showCurrentPass} onToggleVisible={() => setShowCurrentPass(v => !v)}
                    autoComplete="current-password" autoFocus value={currentPassphrase} onChange={e => setCurrentPassphrase(e.target.value)} required disabled={busy}
                    aria-describedby="qs-vault-submit-hint" />
                </label>
              ) : null}
              {needsPass ? (
                <label className="field">
                  <span className="row-wrap between"><span className="field-label">{isChange ? 'New passphrase' : 'Passphrase'}</span>
                    {mode === 'unlock' && passkeyEnrolled && passkey.supported && <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => onSubmit({ usePasskey: true })}>Unlock with Passkey</Button>}
                  </span>
                  <PassphraseInput
                    id="qs-vault-passphrase"
                    validationTone={validation.passTone}
                    aria-invalid={needsConfirm && passphrase.length > 0 && validation.remaining > 0}
                    aria-describedby="qs-vault-pass-feedback qs-vault-submit-hint"
                    visible={showPass}
                    onToggleVisible={() => setShowPass((v) => !v)}
                    autoComplete={needsConfirm ? 'new-password' : 'current-password'}
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    minLength={needsConfirm ? MIN_PASSPHRASE_LENGTH : 1}
                    required
                    autoFocus={!isChange}
                    disabled={busy}
                  />
                  <InlineValidation id="qs-vault-pass-feedback" tone={validation.passTone} count={needsConfirm ? validation.count : null}>
                    {validation.passMessage || (needsConfirm ? 'Use at least ' + MIN_PASSPHRASE_LENGTH + ' characters.' : 'Enter the passphrase saved with your key.')}
                  </InlineValidation>
                </label>
              ) : null}

              {mode === 'unlock' && passkeyEnrolled && !passkey.supported && <VaultAlert tone="info">{passkey.message}</VaultAlert>}
              {mode === 'unlock' ? (
                <details className="pass-forgot">
                  <summary>Forgot your passphrase?</summary>
                  <div className="pass-forgot-body">
                    <p>
                      If passkey unlock is enabled in this browser, try it before clearing site data. This passphrase cannot be reset. The backup file is locked with the same passphrase, so restoring
                      it will not help if you forgot it. You can keep trying. There is no limit on attempts.
                    </p>
                    <p>
                      If Winternitz OTS is active and the passphrase is lost, this key cannot be used, and the account
                      cannot be switched back to ECDSA without it.
                    </p>
                  </div>
                </details>
              ) : null}

              {needsConfirm ? (
                <>
                  <label className="field">
                    <span className="field-label">Confirm passphrase</span>
                    <PassphraseInput
                      id="qs-vault-confirm"
                      validationTone={confirmMismatch ? 'warn' : confirm ? 'success' : 'neutral'}
                      aria-invalid={confirmMismatch}
                      aria-describedby="qs-vault-confirm-feedback qs-vault-submit-hint"
                      visible={showConfirm}
                      onToggleVisible={() => setShowConfirm((v) => !v)}
                      autoComplete="new-password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      minLength={MIN_PASSPHRASE_LENGTH}
                      required
                      disabled={busy}
                    />
                    <InlineValidation id="qs-vault-confirm-feedback" tone={confirmMismatch ? 'warn' : confirm ? 'success' : 'neutral'}>
                      {validation.confirmMessage}
                    </InlineValidation>
                  </label>

                  <label className="field qs-vault-hint-field">
                    <span className="field-label">Passphrase hint (optional)</span>
                    <input
                      className="input"
                      type="text"
                      autoComplete="off"
                      maxLength={MAX_PASSPHRASE_HINT_LENGTH}
                      placeholder="e.g. Childhood street + favorite color"
                      value={hint}
                      onChange={(e) => setHint(e.target.value)}
                      disabled={busy}
                    />
                    <span className="field-help">
                      Optional memory clue only. Never put your actual passphrase here.
                    </span>
                  </label>

                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={acknowledged}
                      onChange={(e) => setAcknowledged(e.target.checked)}
                      disabled={busy}
                    />
                    <span>I saved my passphrase somewhere safe and understand it cannot be reset.</span>
                  </label>
                </>
              ) : null}

              {mode === 'restore' ? (
                <label className="field">
                  <span className="field-label">Backup file</span>
                  <input className="input" type="file" accept="application/json,.json" onChange={handleFile} required disabled={busy}
                    aria-invalid={!!fileError} aria-describedby="qs-vault-file-feedback qs-vault-submit-hint" />
                  <InlineValidation id="qs-vault-file-feedback" tone={fileError ? 'warn' : raw ? 'success' : 'neutral'}>
                    {fileError || (fileReading ? 'Reading backup file...' : raw ? 'Backup selected. It will be checked on restore.' : 'Choose your encrypted backup file.')}
                  </InlineValidation>
                  {fileName ? <span className="field-help qs-vault-filename">{fileName}</span> : null}
                </label>
              ) : null}

              {mode === 'backup-confirm' || mode === 'restore-conflict' ? (
                <>
                  <label className="check-row">
                    <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} disabled={busy} />
                    <span>
                      {mode === 'restore-conflict'
                        ? `I saved a backup of the key already here, and I want to replace batch ${conflictBatch || ''}.`
                        : 'I saved my backup file in a safe place.'}
                    </span>
                  </label>
                  <Button type="button" variant="secondary" icon="download" disabled={busy} onClick={onDownloadAgain}>
                    Download backup again
                  </Button>
                </>
              ) : null}

                </div>
              <p className={'qs-vault-submit-hint ' + (validation.issues.length ? 'qs-hint-warn' : 'qs-hint-ready')} id="qs-vault-submit-hint" role="status" aria-live="polite" aria-atomic="true">
                <span className="qs-validation-glyph" aria-hidden="true">{busy ? '\u23f3' : validation.issues.length ? '\u26a0\ufe0f' : !needsPass && !['backup-confirm','restore-conflict'].includes(mode) ? '\u2139\ufe0f' : '\u2705'}</span><span>{validation.hint}</span>
              </p>
              {onStartNewAccount && ['setup','unlock','restore'].includes(mode) && <button type="button" className="qs-vault-new-account" onClick={onStartNewAccount} disabled={busy}>Lost your passphrase or backup? Start a new account</button>}
              <div className="row-wrap qs-vault-actions">
                <Button type="submit" variant="primary" loading={busy} disabled={submitDisabled} aria-describedby="qs-vault-submit-hint">
                  {busy ? 'Working…' : copy.submit}
                </Button>
                <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </form>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
