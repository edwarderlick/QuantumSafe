import { MIN_PASSPHRASE_LENGTH } from '../crypto/seedVault.js';

// Creation policy applies to new secrets. Existing encrypted backups retain their own passphrase.
export function vaultValidation({ mode, passphrase = '', confirm = '', currentPassphrase = '', acknowledged = false, saved = false, raw = '', busy = false, fileReading = false, fileError = '' }) {
  const change = mode === 'change-passphrase';
  const needsConfirm = ['setup', 'migrate', 'change-passphrase'].includes(mode);
  const needsPass = needsConfirm || ['unlock', 'restore'].includes(mode);
  const count = passphrase.length;
  const remaining = Math.max(0, MIN_PASSPHRASE_LENGTH - count);
  const mismatch = needsConfirm && confirm.length > 0 && confirm !== passphrase;
  const issues = [];
  if (change && !currentPassphrase) issues.push('Enter current passphrase');
  if (needsPass && !count) issues.push(needsConfirm ? 'Use ' + MIN_PASSPHRASE_LENGTH + '+ characters' : 'Enter passphrase');
  else if (needsConfirm && remaining) issues.push('Add ' + remaining + ' character' + (remaining === 1 ? '' : 's'));
  if (needsConfirm && !confirm) issues.push('Confirm passphrase');
  else if (mismatch) issues.push('Match confirmation');
  if (needsConfirm && !acknowledged) issues.push('Check saved-passphrase box');
  if (mode === 'restore') {
    if (fileReading) issues.push('Reading backup file');
    else if (fileError) issues.push('Choose a readable backup');
    else if (!raw.trim()) issues.push('Choose backup file');
  }
  if (['backup-confirm', 'restore-conflict'].includes(mode) && !saved) issues.push('Confirm backup is saved');
  let passMessage = '';
  if (count) {
    passMessage = needsConfirm
      ? remaining ? 'Passphrase needs at least ' + MIN_PASSPHRASE_LENGTH + ' characters (' + remaining + ' more needed)' : MIN_PASSPHRASE_LENGTH + '+ characters'
      : remaining ? 'Use your saved passphrase. ' + count + ' characters entered.' : MIN_PASSPHRASE_LENGTH + '+ characters. Not yet verified.';
  }
  return {
    needsPass, needsConfirm, change, count, remaining, mismatch, issues,
    passTone: !count ? 'neutral' : remaining ? 'warn' : 'success',
    passMessage,
    confirmMessage: !confirm ? '' : mismatch ? 'Passphrases do not match' : 'Passphrases match',
    disabled: !!busy || issues.length > 0,
    hint: busy ? 'Working. Please wait.' : issues.length ? issues[0] + '.'
      : mode === 'unlock' || mode === 'restore' ? 'Ready. Your saved passphrase will be checked next.' : !needsPass && !['backup-confirm','restore-conflict'].includes(mode) ? 'Review the notice, then continue.' : 'All set. You can continue.',
  };
}
