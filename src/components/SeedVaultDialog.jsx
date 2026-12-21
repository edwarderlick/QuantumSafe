import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Alert, Button, ErrorDetails, Icon } from './ui';
import { humanizeUserError } from '../utils/userErrors';
import { MAX_PASSPHRASE_HINT_LENGTH, MIN_PASSPHRASE_LENGTH, peekBackupPassphraseHint } from '../crypto/seedVault';
import { passkeySupport } from '../crypto/passkeyVault';

function PassphraseInput({ visible, onToggleVisible, disabled, ...inputProps }) {
  return (
    <div className="input-wrap pass-field">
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

const COPY = {
  setup: {
    title: 'Protect your quantum key',
    body: 'Choose a passphrase. It encrypts the one-time keys in this browser. You will need it to send and to restore a backup.',
    submit: 'Encrypt and continue',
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
  conflictBatch,
  messages,
  spentLedgerMissing,
  passphraseHint = '',
  passkeyEnrolled = false,
}) {
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [hint, setHint] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [saved, setSaved] = useState(false);
  const [raw, setRaw] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileHint, setFileHint] = useState('');

  useEffect(() => {
    setShowPass(false);
    setShowConfirm(false);
    if (!open) return;
    setPassphrase('');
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
  const needsPass = mode === 'setup' || mode === 'migrate' || mode === 'unlock' || mode === 'restore';
  const needsConfirm = mode === 'setup' || mode === 'migrate';

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) {
      setFileName('');
      setRaw('');
      setFileHint('');
      return;
    }
    const text = await file.text();
    setFileName(file.name);
    setRaw(text);
    setFileHint(peekBackupPassphraseHint(text));
  };

  const confirmMismatch = needsConfirm && confirm.length > 0 && passphrase !== confirm;
  const submitDisabled =
    busy ||
    (needsConfirm && (!acknowledged || passphrase.length < MIN_PASSPHRASE_LENGTH || passphrase !== confirm));

  const handleSubmit = (e) => {
    e.preventDefault();
    onSubmit({ passphrase, confirm, hint, acknowledged, saved, raw });
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop modal-top"
          onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.2 } }}
          transition={{ duration: 0.22 }}
        >
          <motion.div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="seed-vault-title"
            initial={{ opacity: 0, y: 26, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98, transition: { duration: 0.16 } }}
            transition={{ type: 'spring', stiffness: 400, damping: 30, mass: 0.8 }}
          >
            <div className="modal-head">
              <h2 id="seed-vault-title">{copy.title}</h2>
              <button type="button" className="close-btn" onClick={onCancel} aria-label="Close" disabled={busy}>
                <Icon name="close" size={16} />
              </button>
            </div>
            <p className="text-muted mt-0">{bodyText}</p>

            {error ? (
              <div className="mt-8">
                <Alert tone="error" title={humanizeUserError(error).title}>
                  <ErrorDetails error={error} />
                </Alert>
              </div>
            ) : null}

            <form className="stack-sm mt-16" onSubmit={handleSubmit}>
              {needsConfirm ? (
                <Alert tone="warn" title="Save this passphrase — it cannot be reset">
                  Your passphrase encrypts the vault locally. There is no &ldquo;Forgot passphrase&rdquo; reset.
                  Losing both your passphrase and backup file locks this browser&rsquo;s Winternitz OTS keys.
                </Alert>
              ) : null}

              {mode === 'unlock' && passphraseHint ? (
                <Alert tone="info" title="Passphrase hint">
                  {passphraseHint}
                </Alert>
              ) : null}

              {mode === 'restore' && (fileHint || passphraseHint) ? (
                <Alert tone="info" title="Passphrase hint from backup">
                  {fileHint || passphraseHint}
                </Alert>
              ) : null}

              {needsPass ? (
                <label className="field">
                  <span className="row-wrap between"><span className="field-label">Passphrase</span>
                    {mode === 'unlock' && passkeyEnrolled && passkey.supported && <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => onSubmit({ usePasskey: true })}>Unlock with Passkey</Button>}
                  </span>
                  <PassphraseInput
                    visible={showPass}
                    onToggleVisible={() => setShowPass((v) => !v)}
                    autoComplete={needsConfirm ? 'new-password' : 'current-password'}
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    minLength={needsConfirm ? MIN_PASSPHRASE_LENGTH : 1}
                    required
                    autoFocus
                    disabled={busy}
                  />
                  {needsConfirm ? (
                    <span className="field-help">At least {MIN_PASSPHRASE_LENGTH} characters.</span>
                  ) : null}
                </label>
              ) : null}

              {mode === 'unlock' && passkeyEnrolled && !passkey.supported && <Alert tone="info">{passkey.message}</Alert>}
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
                      visible={showConfirm}
                      onToggleVisible={() => setShowConfirm((v) => !v)}
                      autoComplete="new-password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      minLength={MIN_PASSPHRASE_LENGTH}
                      required
                      disabled={busy}
                    />
                    {confirmMismatch ? (
                      <span className="field-help text-red">Passphrases do not match yet.</span>
                    ) : null}
                  </label>

                  <label className="field">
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
                  <input className="input" type="file" accept="application/json,.json" onChange={handleFile} required />
                  {fileName ? <span className="field-help">{fileName}</span> : null}
                </label>
              ) : null}

              {mode === 'backup-confirm' || mode === 'restore-conflict' ? (
                <>
                  <label className="check-row">
                    <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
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

              <div className="row-wrap mt-8">
                <Button type="submit" variant="primary" loading={busy} disabled={submitDisabled}>
                  {busy ? 'Working…' : copy.submit}
                </Button>
                <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
