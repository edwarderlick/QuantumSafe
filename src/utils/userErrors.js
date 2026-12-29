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

  if (code === 'ACCOUNT_ENTRYPOINT_MISMATCH' || hit(/QuantumSafeAccount: only EntryPoint/)) {
    return {
      title: 'Move funds from your old account',
      message: 'This account uses the previous wallet deployment.',
      next: 'Open Create account and use Move all funds to transfer its balance to your new account.',
      raw,
    };
  }

  if (code === 'NOT_CONNECTED') {
    return { title: 'Connect your wallet', message: 'This step needs a connected wallet.', next: 'Connect, then try again.', raw };
  }
  if (code === 'NO_INJECTED' || hit(/no browser wallet|install metamask|injected connector not available/i)) {
    return {
      title: 'No browser wallet found',
      message: 'This browser does not have MetaMask, Rabby, or another injected wallet.',
      next: 'Install a browser wallet, or use Connect a mobile wallet with WalletConnect.',
      raw,
    };
  }
  if (code === 'CONNECT_PENDING' || hit(/already waiting in your wallet|already processing|request already pending/i)) {
    return {
      title: 'Wallet is already waiting',
      message: 'A connection request is already open in your browser wallet.',
      next: 'Open the extension, approve or reject that request, then try again.',
      raw,
    };
  }
  if (code === 'CONNECT_REJECTED' || hit(/you rejected the connection/i)) {
    return {
      title: 'Connection rejected',
      message: 'You rejected the connection in your wallet.',
      next: 'Choose a wallet again when you are ready to approve the request.',
      raw,
    };
  }
  if (hit(/walletconnect session rejected|connection rejected|user denied account authorization|connection request reset|proposal expired|connect.*canceled|connect.*cancelled/i)) {
    return {
      title: 'Connection canceled',
      message: 'The wallet did not connect.',
      next: 'Approve the request in your wallet, or choose a different wallet.',
      raw,
    };
  }
  if (code === 'WRONG_NETWORK') {
    return { title: 'Wrong network', message: 'Quantum Safe only runs on QMS Testnet, Base Sepolia, and Arbitrum Sepolia.', next: 'Switch network from the pill in the header, then try again.', raw };
  }
  if (code === 'ACCOUNT_NOT_DEPLOYED') {
    return { title: 'Create your account first', message: 'There is no live smart account on this network yet.', next: 'Open Create account, deploy it, then come back.', raw };
  }
  if (code === 'TOKEN_BALANCE_LOW') {
    return {
      title: 'Not enough of that token',
      message: err?.message || 'Your smart account does not hold enough of this ERC-20 token.',
      next: 'Lower the amount, or send the token to this smart account first.',
      raw,
    };
  }
  if (code === 'GAS_RESERVE_LOW') {
    return {
      title: 'Leave some native token for UserOp gas',
      message: err?.message || 'This account is not paymaster-sponsored, so the smart account needs native token for UserOp gas.',
      next: 'Deposit a little native token to the smart account, then try again.',
      raw,
    };
  }
  if (code === 'NO_BYTECODE' || code === 'NOT_ERC20') {
    return {
      title: 'That is not an ERC-20 token on this network',
      message: err?.message || 'The address has no readable ERC-20 contract on the active chain.',
      next: 'Check the network and paste the token contract address from the explorer.',
      raw,
    };
  }
  if (code === 'DUPLICATE_TOKEN') {
    return {
      title: 'Token already added',
      message: err?.message || 'That token is already in your list on this network.',
      next: 'Open it from Tokens, or remove it first to add it again.',
      raw,
    };
  }
  if (code === 'TOKEN_TRANSFER_FALSE' || code === 'TOKEN_TRANSFER_REVERT') {
    return {
      title: 'This token transfer would fail',
      message:
        err?.message ||
        'A read-only simulation of the ERC-20 transfer failed, so a one-time key was not used.',
      next: 'Check the token contract, amount, and recipient, then try again.',
      raw,
    };
  }
  if (code === 'INVALID_ADDRESS') {
    return {
      title: 'That address looks wrong',
      message: err?.message || 'Enter a valid 42-character 0x address.',
      next: 'Paste the full address and try again.',
      raw,
    };
  }
  if (code === 'TIMELOCK_NOT_READY' || hit(/validator switch timelocked/i)) {
    return {
      title: '24-hour timelock is still active',
      message: err?.message || 'This validator switch cannot be executed until the 24-hour waiting period finishes.',
      next: 'Wait for the countdown to reach Ready now, or cancel the pending switch.',
      raw,
    };
  }
  if (code === 'PENDING_SWITCH_INITDATA_MISSING') {
    return {
      title: 'Missing switch initialization data',
      message:
        err?.message ||
        'This browser does not have the exact initialization data matching the pending validator switch.',
      next: 'Execute the switch from the browser where you proposed it, or cancel and propose a new switch.',
      raw,
    };
  }
  if (code === 'RECOVERY_BACKUP_MISMATCH') {
    return {
      title: 'Recovery backup does not match',
      message:
        err?.message ||
        'The selected recovery backup file does not match the recovery root registered on-chain for this account.',
      next: 'Pick the offline recovery backup JSON you committed for this account, then try again.',
      raw,
    };
  }
  if (code === 'RECOVERY_LEAVES_EXHAUSTED') {
    return {
      title: 'All recovery leaves are used',
      message: 'Every one-time leaf (16 / 16) in the active recovery tree has already been spent.',
      next: 'Generate a new offline recovery backup and commit its root on-chain.',
      raw,
    };
  }
  if (hit(/use 24h timelocked proposeValidatorSwitch/i)) {
    return {
      title: '24-hour timelock required on v2',
      message: 'This v2 smart account disables instant setValidator switches.',
      next: 'Use proposeValidatorSwitch, wait 24 hours, and then execute the switch.',
      raw,
    };
  }
  if (code === 'PAYMASTER_DEPOSIT_LOW') {
    return {
      title: 'Gas sponsor is low',
      message: 'The paymaster does not have enough deposit to cover this UserOp.',
      next: 'Top up the paymaster in Settings, then try again.',
      raw,
    };
  }
  if (
    code === 'ACCOUNT_PREFUND_LOW' ||
    hit(/paymaster is not sponsoring this account|could not pre-fund|failed to pay missing funds|needs about .* for UserOp gas|insufficient deposit/i)
  ) {
    return {
      title: 'The smart account needs gas',
      message:
        err?.message && /pre-fund|UserOp gas|missing funds|sponsoring this account/i.test(err.message)
          ? err.message
          : 'The paymaster is allowlist-only. This UserOp is paid from the smart account, and that account does not hold enough native token.',
      next: 'Deposit native tokens to the smart account (0.05 is enough), then try again. Outer handleOps gas is still paid by your wallet.',
      raw,
    };
  }
  if (code === 'WOTS_SEED_MISSING' || hit(/WOTS_SEED_MISSING|same local one-time keys/i)) {
    return {
      title: 'This browser is missing your Winternitz OTS keys',
      message: 'Winternitz OTS signatures live in this browser. Another device or domain will not have them.',
      next: 'Use Restore backup on this screen, or open Settings and restore the JSON you downloaded when you turned on Winternitz OTS. localhost and getquantumsafe.xyz do not share those keys.',
      raw,
    };
  }
  if (
    code === 'WOTS_ROOT_MISMATCH' ||
    hit(/do not match the key on this smart account/i)
  ) {
    return {
      title: 'These one-time keys do not match this account',
      message:
        'The Winternitz OTS keys in this browser are not the ones registered on this smart account. A send signed with them is always rejected.',
      next: 'Restore the JSON backup you downloaded when you turned on Winternitz OTS for this account, then try again. Do not keep retrying the same send.',
      raw,
    };
  }
  if (code === 'WOTS_BACKUP_MISMATCH' || hit(/does not match the Winternitz OTS key on the old account/i)) {
    return {
      title: 'That backup is not the key for this old account',
      message: 'The file unlocked, but it is a different Winternitz OTS key than the one on this old account.',
      next: 'Keep using your new account. Restore the JSON you saved when you turned on Winternitz OTS on this old QMS account, or skip this leftover.',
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
  if (hit(/paymaster validation failed/i)) {
    return {
      title: 'The paymaster did not sponsor this',
      message: 'The paymaster is allowlist-only. Factory accounts are not auto-sponsored.',
      next: 'Try again. If the smart account holds enough native token, the app pays UserOp gas from the account.',
      raw,
    };
  }
  const serverStatuses = [err?.status, err?.statusCode, err?.response?.status, err?.cause?.status, err?.cause?.statusCode];
  if (err?.cause?.code === 'SERVER_ERROR' || serverStatuses.some((status) => [500, 502, 503, 504].includes(Number(status))) ||
      hit(/\bSERVER_ERROR\b|temporary internal error|internal server error|could not coalesce error|bad gateway|service unavailable|gateway timeout|\b(?:http(?:\/[\d.]+)?(?:\s+status)?|status(?:\s*code)?)\s*["']?\s*[:=]?\s*(?:500|502|503|504)\b/i)) {
    return {
      title: 'Network temporarily unavailable',
      message: 'The QMS RPC node returned a temporary error.',
      next: 'Wait a few seconds and try again.',
      raw,
    };
  }
  if (hit(/\bnonce (?:is )?too (?:low|high)\b|\binvalid nonce\b|\bnonce (?:has )?already (?:been )?used\b|\balready known\b|\breplacement transaction underpriced\b|\baa25\b|\bNONCE_EXPIRED\b|\bREPLACEMENT_UNDERPRICED\b/i)) {
    return { title: 'This request is out of date', message: 'A nonce was already used or the account changed.', next: 'Refresh the page and try once more.', raw };
  }
  if (err?.isUserOpReverted || hit(/userop inner call failed|inner call failed|execution reverted|aa13|aa21|aa23|aa24/i)) {
    return {
      title: 'This request did not go through',
      message: 'The network saw the UserOperation, but the inner call was reversed.',
      next: 'Check the details, then try again.',
      raw,
    };
  }
  if (err?.isUserOpMissing || hit(/without a useroperationevent|explorer success is not a transfer/i)) {
    return {
      title: 'This request did not land',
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

  if (hit(/signature validation failed|account validation failed|same local one-time keys/i)) {
    return {
      title: 'The Winternitz OTS signature was rejected',
      message:
        'The smart account did not accept this one-time signature. This browser is not using the Winternitz OTS key registered on-chain, or a previous attempt used a one-time key that never landed.',
      next: 'Restore the JSON backup you saved when you turned on Winternitz OTS for this account, then send again. Retrying the same request will keep failing.',
      raw,
    };
  }

  const originalFallback=err?.shortMessage||err?.message||err?.msg||'Something went wrong.';
  const fallbackMsg=/Request Arguments:|Version:|viem@|HTTP request failed|insufficient funds.*ETH/i.test(originalFallback)?'QMS Testnet could not complete this request. Check your QMS balance and connection.':originalFallback;
  return {
    title: err?.title && !/failed|reverted|userop/i.test(err.title) ? err.title : 'That did not work',
    message: /reverted|userop|handleops|aa\d+/i.test(fallbackMsg)
      ? 'The network rejected this request.'
      : fallbackMsg,
    next: 'Wait a moment, then try again. If it keeps failing, open Details and share that text.',
    raw,
  };
}
