/**
 * Turn wallet / EntryPoint errors into a short title, what happened, and what to do next.
 * Raw text stays available for a details toggle.
 */

function rawFrom(err) {
  if (err == null) return '';
  if (typeof err === 'string') return err;
  return [err.shortMessage, err.message, err.cause?.shortMessage, err.cause?.message, err.details, err.msg]
    .filter(Boolean)
    .join('\n');
}

export function isCanceledByUser(err) {
  return err?.code === 'VAULT_CANCELED' || err?.code === 'SIGN_EXPLAIN_CANCELED';
}

export function humanizeUserError(err) {
  const code = err?.code || '';
  const raw = rawFrom(err);
  const blob = `${code} ${raw} ${err?.title || ''} ${err?.isUserOpReverted ? 'userop-reverted' : ''} ${err?.isUserOpMissing ? 'userop-missing' : ''}`;

  const hit = (re) => re.test(blob);

  if (code === 'NOT_CONNECTED') {
    return { title: 'Connect your wallet', message: 'This step needs a connected wallet.', next: 'Connect, then try again.', raw };
  }
  if (code === 'WRONG_NETWORK') {
    return { title: 'Wrong network', message: 'Quantum Safe only runs on QMS Testnet, Base Sepolia, and Arbitrum Sepolia.', next: 'Switch network from the pill in the header, then try again.', raw };
  }
  if (code === 'ACCOUNT_NOT_DEPLOYED') {
    return { title: 'Create your account first', message: 'There is no live smart account on this network yet.', next: 'Open Create account, deploy it, then come back.', raw };
  }
  if (code === 'PAYMASTER_DEPOSIT_LOW') {
    return { title: 'Gas sponsor is low', message: 'The paymaster does not have enough deposit to cover this send.', next: 'Top up the paymaster in Settings, then try again.', raw };
  }
  if (code === 'WOTS_SEED_MISSING' || hit(/WOTS_SEED_MISSING|same local one-time keys/i)) {
    return {
      title: 'This browser is missing your Winternitz OTS keys',
      message: 'Winternitz OTS signatures live in this browser. Another device or domain will not have them.',
      next: 'Send from the browser where you turned on Winternitz OTS, or restore a backup in Settings, then try again.',
      raw,
    };
  }
  if (code === 'WRONG_PASSPHRASE') {
    return {
      title: 'That passphrase does not match',
      message: 'The passphrase does not unlock this quantum key or backup.',
      next: 'Try again. Use the passphrase you set when you turned on Winternitz OTS.',
      raw,
    };
  }
  if (code === 'RESTORE_CONFLICT') {
    return {
      title: 'This browser already has a different key',
      message: err?.message || 'Restoring would replace a quantum key that is already stored here.',
      next: 'Download a backup of the key already in this browser, then confirm Replace anyway only if you mean to overwrite it.',
      raw,
    };
  }
  if (code === 'BAD_BACKUP') {
    return {
      title: 'This backup file cannot be used',
      message: 'The file is not a Quantum Safe Winternitz OTS backup, or it belongs to a different account or network.',
      next: 'Pick the backup JSON you downloaded from this app, then try again.',
      raw,
    };
  }
  if (code === 'SEED_LOCKED') {
    return {
      title: 'Unlock your quantum key',
      message: 'The Winternitz OTS seed is encrypted. Signing needs the passphrase for this browser.',
      next: 'Enter your passphrase when asked, then try again.',
      raw,
    };
  }
  if (code === 'SEED_NEEDS_MIGRATE') {
    return {
      title: 'Encrypt your quantum key first',
      message: 'This browser still has an old unencrypted quantum key.',
      next: 'Set a passphrase, save the backup, then continue.',
      raw,
    };
  }
  if (code === 'WEAK_PASSPHRASE') {
    return {
      title: 'Choose a longer passphrase',
      message: err?.message || 'The passphrase is too short.',
      next: 'Use at least 10 characters, then confirm it.',
      raw,
    };
  }
  if (code === 'VAULT_CANCELED') {
    return {
      title: 'You closed the quantum key window',
      message: 'Nothing was signed. Your passphrase was not saved.',
      next: 'Open the step again when you are ready to unlock or back up.',
      raw,
    };
  }
  if (code === 'SIGN_EXPLAIN_CANCELED') {
    return {
      title: 'You canceled',
      message: 'Nothing was signed. No transaction was sent.',
      next: 'Start the step again when you are ready.',
      raw,
    };
  }
  if (code === 'BACKUP_NOT_CONFIRMED') {
    return {
      title: 'Save your backup first',
      message: 'Winternitz OTS cannot turn on until you download the backup and confirm you saved it.',
      next: 'Download the file, store it somewhere safe, then check the box.',
      raw,
    };
  }
  if (code === 'SEED_STORE_FAILED') {
    return {
      title: 'This browser cannot store the quantum key',
      message: 'The encrypted key on this device is missing or damaged.',
      next: "Restore a backup in Settings. Do not clear this site's data if you still need the used-key log.",
      raw,
    };
  }
  if (code === 'BACKUP_LEDGER_INCOMPLETE' || hit(/backup has no used-key record/i)) {
    return {
      title: 'Start a new key batch before sending',
      message:
        'This backup has no used-key record. A key that looks free here may already have signed in another browser.',
      next: 'Press Start new key batch, then send again.',
      raw,
    };
  }
  if (code === 'PENDING_RESEED_BLOCKED') {
    return {
      title: 'An earlier one-time key is still pending',
      message:
        'An earlier attempt already used a one-time key and is still pending. Starting a new key batch now could rotate to the wrong root.',
      next: 'Retry that same action, or wait until it lands. Then start a new key batch if you still need one.',
      raw,
    };
  }
  if (code === 'PENDING_RESEED_CANNOT_RETRY') {
    return {
      title: 'This reseed cannot be submitted yet',
      message:
        'The earlier reseed already used a one-time key. It cannot be submitted right now.',
      next: 'Try the same reseed again later when the fee drops. Do not start a new key batch.',
      raw,
    };
  }
  if (code === 'PENDING_USEROP_FEE_STALE' || hit(/already used a one-time key/i)) {
    return {
      title: 'This one-time key is already used',
      message:
        'The earlier attempt already used a one-time key. The fee in that signed operation is now below the network base fee, so it cannot be submitted yet.',
      next: 'Try the same send again later when the fee drops. Do not sign a new operation for this retry.',
      raw,
    };
  }
  if (code === 'LAST_LEAF_RESERVED' || hit(/last one-time key in this batch is saved/i)) {
    return {
      title: 'This last key is saved for a new batch',
      message:
        'A batch has 16 one-time keys. The last unused key can only start a new batch, so a send cannot spend it and lock the account. This count includes keys this browser already used.',
      next: 'Press Start new key batch, then send again.',
      raw,
    };
  }
  if (code === 'BATCH_EXHAUSTED' || hit(/no unused leaves|16\/16 used/i)) {
    return { title: 'This key batch is used up', message: 'All 16 one-time signatures in this batch are spent.', next: 'Reseed a fresh batch on Security or Settings, then send again.', raw };
  }
  if (code === 'BATCH_LOCALLY_EXHAUSTED' || hit(/already signed with every W-OTS\+ key/i)) {
    return {
      title: 'This key batch is used up on this device',
      message: 'Every one-time key in this batch already signed something in this browser. Some of those sends never landed on-chain, so those keys cannot be used again.',
      next: 'Reseed a fresh batch on Security or Settings, then send again.',
      raw,
    };
  }
  if (code === 'LEAF_SPEND_RECORD_FAILED') {
    return {
      title: 'This browser cannot record a used key',
      message: 'The local one-time-key log is missing or damaged. Signing now could reuse a Winternitz OTS leaf.',
      next: "Refresh and try again. Do not clear this site's data, because that removes the used-key log.",
      raw,
    };
  }
  if (code === 'LEAF_REUSE_BLOCKED') {
    return {
      title: 'That one-time key is already used',
      message: 'A Winternitz OTS leaf can sign only one message. This send needs a different key.',
      next: 'Try again. If the batch is empty, reseed first.',
      raw,
    };
  }
  if (code === 'RESCUE_BALANCE_LOW' || hit(/too small to cover a .* gas buffer|too small for gas buffer/i)) {
    return {
      title: 'Not enough left for gas',
      message: 'The old account only has leftover dust after gas. Moving it again would fail.',
      next: 'Create your new account. We will not offer Move all funds for this leftover.',
      raw,
    };
  }
  if (hit(/user rejected|rejected the request|denied transaction|user denied|action_rejected|userop canceled|user cancelled|user canceled|request rejected/i)) {
    return {
      title: 'You canceled this',
      message: 'Nothing was sent. Your wallet closed the request.',
      next: 'Press the button again and approve in your wallet when you are ready.',
      raw,
    };
  }
  if (err?.isUserOpReverted || hit(/userop inner call failed|inner call failed|execution reverted|aa13|aa21|aa23|aa24|aa25/i)) {
    return {
      title: 'The send did not go through',
      message: 'The network saw the request, but the transfer itself was reversed.',
      next: 'Check the To address and amount, then try again.',
      raw,
    };
  }
  if (err?.isUserOpMissing || hit(/without a useroperationevent|explorer success is not a transfer/i)) {
    return {
      title: 'This transfer did not land',
      message: 'The outer transaction mined, but no UserOperation ran.',
      next: 'Refresh and try again. If it keeps happening, switch network and come back.',
      raw,
    };
  }
  if (hit(/insufficient funds|exceeds the balance|insufficient balance/i)) {
    return {
      title: 'Not enough funds',
      message: 'The wallet or smart account does not hold enough for this amount plus gas.',
      next: 'Lower the amount, use Max, or deposit more, then try again.',
      raw,
    };
  }
  if (hit(/nonce/i)) {
    return { title: 'This request is out of date', message: 'A nonce was already used or the account changed.', next: 'Refresh the page and try once more.', raw };
  }
  if (code === 'FALLBACK_ACCOUNT' || code === 'INFRA_MISSING' || hit(/guessed fallback|factory was offline/i)) {
    return {
      title: 'This address cannot send',
      message: 'Funds on a guessed address cannot be spent with a smart-account send.',
      next: 'Create the real account and deposit to the predicted address shown in the app.',
      raw,
    };
  }
  if (hit(/wrong network|switch to qms|unsupported chain/i)) {
    return { title: 'Wrong network', message: 'This wallet is on a network Quantum Safe does not use.', next: 'Switch to QMS Testnet, Base Sepolia, or Arbitrum Sepolia.', raw };
  }

  const fallbackMsg = err?.message || err?.shortMessage || err?.msg || 'Something went wrong.';
  return {
    title: err?.title && !/failed|reverted|userop/i.test(err.title) ? err.title : 'That did not work',
    message: /reverted|userop|handleops|aa\d+/i.test(fallbackMsg)
      ? 'The network rejected this request.'
      : fallbackMsg,
    next: 'Wait a moment, then try again. If it keeps failing, open Details and share that text.',
    raw,
  };
}
