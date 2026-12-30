/** Saved signed Winternitz OTS UserOp for exact-byte retry. Contains no seed. */

import { decodeFunctionData, formatEther, formatUnits } from 'viem';
import { ERC20_ABI } from './tokens.js';
import { decodeAccountCalls } from './accountCalls.js';

export const PENDING_USEROP_PREFIX = 'quantumsafe_pending_userop';

const EXECUTE_ABI = [
  {
    type: 'function',
    name: 'execute',
    inputs: [
      { name: 'target', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'data', type: 'bytes' },
    ],
    outputs: [{ name: 'result', type: 'bytes' }],
  },
];

const BIGINT_FIELDS = [
  'nonce',
  'callGasLimit',
  'verificationGasLimit',
  'preVerificationGas',
  'maxFeePerGas',
  'maxPriorityFeePerGas',
];

let storageOverride = null;

export function setPendingUserOpStorage(storage) {
  storageOverride = storage || null;
}

function store() {
  if (storageOverride) return storageOverride;
  if (typeof localStorage === 'undefined') return null;
  return localStorage;
}

export function pendingUserOpKey(chainId, account) {
  return [PENDING_USEROP_PREFIX, Number(chainId), String(account || '').toLowerCase()].join('_');
}

function toBigIntString(value) {
  if (value == null) return '0';
  if (typeof value === 'bigint') return value.toString();
  return String(value);
}

export function serializeUserOp(userOp) {
  const out = {
    sender: userOp.sender,
    initCode: userOp.initCode || '0x',
    callData: userOp.callData || '0x',
    paymasterAndData: userOp.paymasterAndData || '0x',
    signature: userOp.signature || '0x',
  };
  for (const field of BIGINT_FIELDS) {
    out[field] = toBigIntString(userOp[field]);
  }
  return out;
}

export function deserializeUserOp(raw) {
  const out = {
    sender: raw.sender,
    initCode: raw.initCode || '0x',
    callData: raw.callData || '0x',
    paymasterAndData: raw.paymasterAndData || '0x',
    signature: raw.signature || '0x',
  };
  for (const field of BIGINT_FIELDS) {
    out[field] = BigInt(raw[field] ?? 0);
  }
  return out;
}

export function writePendingUserOp({
  userOp,
  chainId,
  entryPoint,
  account,
  validator,
  epoch,
  leafIndex,
  userOpHash,
  action = '',
  batch = null,
  nextBatch = null,
  nextKeyRoot = null,
  amount = '',
  symbol = '',
  recipient = '',
  tokenAddress = '',
  tokenDecimals = null,
  signedAt = Date.now(),
} = {}) {
  const s = store();
  if (!s || !account || !userOp) return;
  const payload = {
    userOp: serializeUserOp(userOp),
    chainId: Number(chainId),
    entryPoint: String(entryPoint || '').toLowerCase(),
    account: String(account).toLowerCase(),
    validator: String(validator || '').toLowerCase(),
    epoch: epoch == null ? 0 : Number(epoch),
    leafIndex: leafIndex == null ? null : Number(leafIndex),
    userOpHash: String(userOpHash || '').toLowerCase(),
    action: String(action || ''),
    batch,
    nextBatch: nextBatch == null ? null : Number(nextBatch),
    nextKeyRoot: nextKeyRoot ? String(nextKeyRoot).toLowerCase() : null,
    amount: amount == null ? '' : String(amount),
    symbol: String(symbol || ''),
    recipient: String(recipient || '').toLowerCase(),
    tokenAddress: String(tokenAddress || '').toLowerCase(),
    tokenDecimals: tokenDecimals == null ? null : Number(tokenDecimals),
    signedAt: Number(signedAt) || Date.now(),
  };
  s.setItem(pendingUserOpKey(chainId, account), JSON.stringify(payload));
}

export function readPendingUserOp(chainId, account) {
  const s = store();
  if (!s || !account) return null;
  const raw = s.getItem(pendingUserOpKey(chainId, account));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed?.userOp) return null;
    return {
      ...parsed,
      userOp: parsed.userOp,
      chainId: Number(parsed.chainId),
      account: String(parsed.account || '').toLowerCase(),
    };
  } catch {
    return null;
  }
}

export function clearPendingUserOp(chainId, account) {
  const s = store();
  if (!s || !account) return;
  s.removeItem(pendingUserOpKey(chainId, account));
}

/** Drop the saved signed op. The WOTS leaf stays marked spent. */
export function abandonPendingUserOp(chainId, account) {
  clearPendingUserOp(chainId, account);
}

export function describePendingUserOp(pending, nativeSymbol = 'ETH') {
  if (!pending?.userOp) return null;
  let recipient = pending.recipient || '';
  let amount = pending.amount || '';
  let symbol = pending.symbol || nativeSymbol;
  let tokenAddress = pending.tokenAddress || '';
  try {
    const decoded = decodeFunctionData({ abi: EXECUTE_ABI, data: pending.userOp.callData });
    if (decoded.functionName === 'execute') {
      const [target, value, data] = decoded.args;
      const inner = String(data || '0x');
      if (!inner || inner === '0x') {
        if (value > 0n) {
          if (!recipient) recipient = String(target || '');
          if (!amount) amount = formatEther(value);
          if (!pending.symbol) symbol = nativeSymbol;
        }
      } else if (inner.slice(0, 10).toLowerCase() === '0xa9059cbb') {
        const transfer = decodeFunctionData({ abi: ERC20_ABI, data: inner });
        if (!recipient) recipient = String(transfer.args[0] || '');
        tokenAddress = tokenAddress || String(target || '');
        const decimals = pending.tokenDecimals == null ? 18 : Number(pending.tokenDecimals);
        if (!amount) amount = formatUnits(transfer.args[1] || 0n, decimals);
        if (!pending.symbol) symbol = 'token';
      } else if (!recipient) {
        recipient = String(target || '');
      }
    }
  } catch {
    /* keep stored fields */
  }
  let nonce = pending.userOp.nonce;
  try {
    nonce = BigInt(pending.userOp.nonce).toString();
  } catch {
    nonce = String(pending.userOp.nonce ?? '');
  }
  return {
    action: String(pending.action || 'send'),
    batch: pending.batch || null,
    recipient,
    amount,
    symbol,
    tokenAddress,
    nonce,
    leafIndex: pending.leafIndex == null ? null : Number(pending.leafIndex),
    signedAt: pending.signedAt || null,
    userOpHash: pending.userOpHash || '',
    chainId: Number(pending.chainId),
    account: pending.account,
  };
}

function positiveAmount(value) {
  if (value == null || value === '') return false;
  try { return BigInt(value) > 0n; } catch {}
  const n = Number(value);
  return Number.isFinite(n) && n > 0;
}

export function pendingTransferPreview(pending, nativeSymbol = 'QMS') {
  if (!pending?.userOp?.callData) return { hasTransfer: false };
  const described = describePendingUserOp(pending, nativeSymbol) || {};
  try {
    const calls = decodeAccountCalls(pending.userOp.callData);
    const transfers = [];
    for (const call of calls) {
      const data = String(call.data || '0x');
      if ((!data || data === '0x') && call.value > 0n) {
        transfers.push({
          amount: formatEther(call.value),
          symbol: nativeSymbol,
          recipient: call.to,
          tokenAddress: null,
        });
        continue;
      }
      if (data.slice(0, 10).toLowerCase() === '0xa9059cbb') {
        const transfer = decodeFunctionData({ abi: ERC20_ABI, data });
        if (!positiveAmount(transfer.args[1])) continue;
        const decimals = pending.tokenDecimals == null ? 18 : Number(pending.tokenDecimals);
        transfers.push({
          amount: formatUnits(transfer.args[1] || 0n, decimals),
          symbol: described.symbol && described.symbol !== nativeSymbol ? described.symbol : (pending.symbol || 'token'),
          recipient: String(transfer.args[0] || ''),
          tokenAddress: call.to,
        });
      }
    }
    if (transfers.length === 1) return { hasTransfer: true, ...transfers[0] };
    if (transfers.length > 1) {
      return {
        hasTransfer: true,
        amount: transfers.map((row) => row.amount).join(', '),
        symbol: transfers.map((row) => row.symbol).join(', '),
        recipient: transfers.map((row) => row.recipient).join(', '),
        tokenAddress: transfers[0].tokenAddress,
      };
    }
  } catch {
    /* fall through to stored send metadata */
  }
  if (described.recipient && positiveAmount(described.amount)) {
    return {
      hasTransfer: true,
      amount: described.amount,
      symbol: described.symbol || nativeSymbol,
      recipient: described.recipient,
      tokenAddress: described.tokenAddress || '',
    };
  }
  return { hasTransfer: false };
}

const EXECUTE_SELECTOR = 'b61d27f6';

export function executeCallTarget(callData) {
  const h = String(callData || '').replace(/^0x/i, '').toLowerCase();
  if (!h.startsWith(EXECUTE_SELECTOR) || h.length < 8 + 64) return null;
  return `0x${h.slice(8 + 24, 8 + 64)}`;
}

export function pendingIsMoveFundsTo(pending, dest) {
  if (!pending || String(pending.action || '').toLowerCase() !== 'move funds') return false;
  const target = executeCallTarget(pending.userOp?.callData);
  if (!target) return false;
  return target === String(dest || '').toLowerCase();
}

export function planReseedAttempt(pending, currentNonce) {
  if (pending && pendingNonceUsed(pending.userOp?.nonce, currentNonce)) {
    return { kind: 'prepare-new', clearPending: true };
  }
  if (pending && String(pending.action || '') === 'reseed') {
    return { kind: 'resubmit', pending };
  }
  if (pending) {
    return { kind: 'blocked', pending };
  }
  return { kind: 'prepare-new', clearPending: false };
}

/** True when a new reseed batch should be prepared and backed up. */
export function shouldPrepareAndBackupReseed(pending, currentNonce) {
  return planReseedAttempt(pending, currentNonce).kind === 'prepare-new';
}

export function pendingReseedBlockedError() {
  const err = new Error(
    'An earlier attempt already used a one-time key and is still pending. Retry that same action, or wait until it lands. Do not start a new key batch yet.'
  );
  err.code = 'PENDING_RESEED_BLOCKED';
  return err;
}

export function pendingReseedCannotRetryError() {
  const err = new Error(
    'The earlier reseed already used a one-time key. It cannot be submitted right now. Try the same reseed again later when the fee drops. Do not start a new key batch.'
  );
  err.code = 'PENDING_RESEED_CANNOT_RETRY';
  return err;
}

export function previousKeyUsedMessage() {
  return 'The earlier attempt already used a one-time key.';
}

export function previousKeyUsedNote(result) {
  return result?.previousKeyUsed ? previousKeyUsedMessage() : '';
}

/** Early returns that hide MigrateAccountBanner. A this-session success stays visible. */
export function shouldHideMigrateBanner({
  isAccountStateLoading = false,
  phase = 'edit',
  newAccountCreated = false,
  settled = false,
  hideIfNothingToMove = false,
  hasFundsToMove = false,
  needsMigration = false,
} = {}) {
  if (isAccountStateLoading) return true;
  if (phase !== 'success') {
    // Old account is empty / dust. Do not wait for the factory-live flag.
    if (settled) return true;
    if (newAccountCreated && !hasFundsToMove) return true;
    if (hideIfNothingToMove && !hasFundsToMove) return true;
  }
  if (!hasFundsToMove && !settled && !needsMigration) return true;
  return false;
}

/** After a sweep, resume the move form when another funded old account remains. */
export function shouldResumeNextLegacySweep({
  phase = 'edit',
  remainingLegacyCount = 0,
  nextLegacyAddress = '',
} = {}) {
  if (phase !== 'success') return false;
  return remainingLegacyCount > 0 || !!String(nextLegacyAddress || '').trim();
}

export function moveFundsSuccessNote({
  phase = 'edit',
  success = null,
  settled = false,
  hasFundsToMove = false,
  ...hideArgs
} = {}) {
  if (
    shouldHideMigrateBanner({
      phase,
      settled,
      hasFundsToMove,
      ...hideArgs,
    })
  ) {
    return '';
  }
  if (phase === 'success' || (settled && !hasFundsToMove)) {
    return previousKeyUsedNote(success);
  }
  return '';
}

export function pendingFeeStaleError() {
  const err = new Error(
    'The earlier attempt already used a one-time key. This network’s fee is now higher than that signed operation, so it cannot be submitted. Try the same send again later when the fee drops.'
  );
  err.code = 'PENDING_USEROP_FEE_STALE';
  return err;
}

export function pendingNonceUsed(pendingNonce, currentNonce) {
  try {
    return BigInt(currentNonce) > BigInt(pendingNonce);
  } catch {
    return false;
  }
}

export function pendingFeeBelowBase(pending, baseFee) {
  if (!pending?.userOp || baseFee == null) return false;
  try {
    return BigInt(pending.userOp.maxFeePerGas) < BigInt(baseFee);
  } catch {
    return false;
  }
}

export function samePendingAction(pending, { nonce, callData, entryPoint } = {}) {
  if (!pending?.userOp) return false;
  const sameNonce = BigInt(pending.userOp.nonce) === BigInt(nonce);
  const sameCall = String(pending.userOp.callData || '').toLowerCase() === String(callData || '').toLowerCase();
  if (!sameNonce || !sameCall) return false;
  if (entryPoint && pending.entryPoint) {
    return String(pending.entryPoint).toLowerCase() === String(entryPoint).toLowerCase();
  }
  return true;
}

export function resolvePendingUserOp({
  pending,
  chainId,
  account,
  nonce,
  callData,
  currentNonce,
  baseFee,
  entryPoint,
  minVerificationGasLimit,
} = {}) {
  if (
    pending &&
    (Number(pending.chainId) !== Number(chainId) ||
      String(pending.account || '').toLowerCase() !== String(account || '').toLowerCase())
  ) {
    pending = null;
  }
  if (pending && pendingNonceUsed(pending.userOp.nonce, currentNonce ?? nonce)) {
    return { action: 'clear-and-sign', previousKeyUsed: false };
  }
  if (pending && samePendingAction(pending, { nonce, callData, entryPoint })) {
    if (minVerificationGasLimit != null) {
      let pendingVgl = 0n;
      try {
        pendingVgl = BigInt(pending.userOp?.verificationGasLimit ?? 0);
      } catch {
        pendingVgl = 0n;
      }
      if (pendingVgl < BigInt(minVerificationGasLimit)) {
        return { action: 'clear-and-sign', previousKeyUsed: true };
      }
    }
    if (pendingFeeBelowBase(pending, baseFee)) {
      return { action: 'fee-stale', pending, previousKeyUsed: true };
    }
    return { action: 'resubmit', pending, previousKeyUsed: false };
  }
  if (pending) {
    return { action: 'sign-new', pending, previousKeyUsed: true };
  }
  return { action: 'sign-new', previousKeyUsed: false };
}
