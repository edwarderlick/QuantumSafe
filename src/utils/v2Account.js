/**
 * QuantumSafe v2 helpers:
 * - Account version detection (graceful v1/v2 coexistence)
 * - 24-hour timelocked validator switch status, countdown, and local initData cache
 * - Offline PQ recovery digest, pure WOTS recovery leaf signing, state normalization, and backup JSON
 */

import { concat, encodeAbiParameters, hexToBytes, keccak256, pad, toHex } from 'viem';
import { computeDigits, DIGIT_COUNT, getMerkleProof, getTreeSeed, MAX_KEYS } from '../crypto/wots.js';

export const VALIDATOR_SWITCH_DELAY_SECONDS = 86400; // 24 hours
export const RECOVERY_DOMAIN = 'QUANTUMSAFE_RECOVERY_V2';
export const RECOVERY_BACKUP_TYPE = 'quantumsafe-pq-recovery-backup';
export const RECOVERY_BACKUP_VERSION = 1;
export const PENDING_SWITCH_PREFIX = 'quantumsafe_v2_pending_switch';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const ZERO_BYTES32 = `0x${'00'.repeat(32)}`;

let storageOverride = null;

export function setV2Storage(storage) {
  storageOverride = storage || null;
}

function store() {
  if (storageOverride) return storageOverride;
  if (typeof localStorage === 'undefined') return null;
  return localStorage;
}

function sameAddr(a, b) {
  return !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();
}

export function isV2AccountVersion(version) {
  if (!version || typeof version !== 'string') return false;
  const match = version.trim().match(/^(\d+)\./);
  if (!match) return false;
  return Number(match[1]) >= 2;
}

// Version alone is insufficient: early v2 deployments predate session keys.
export function supportsSessionKeys(version, capability) {
  return isV2AccountVersion(version) && String(capability) === '1';
}

export function normalizePendingValidatorSwitch(
  raw,
  { hashBasedValidator = '', ecdsaValidator = '', hybridValidator = '' } = {}
) {
  if (!raw) return null;
  const newValidator = Array.isArray(raw) ? raw[0] : raw.newValidator;
  const initDataHash = Array.isArray(raw) ? raw[1] : raw.initDataHash;
  const executeAfterRaw = Array.isArray(raw) ? raw[2] : raw.executeAfter;
  if (!newValidator || sameAddr(newValidator, ZERO_ADDRESS)) return null;

  let executeAfter = 0;
  try {
    executeAfter = Number(BigInt(executeAfterRaw ?? 0));
  } catch {
    executeAfter = Number(executeAfterRaw) || 0;
  }

  let targetScheme = 'unknown';
  if (hybridValidator && sameAddr(newValidator, hybridValidator)) {
    targetScheme = 'hybrid';
  } else if (hashBasedValidator && sameAddr(newValidator, hashBasedValidator)) {
    targetScheme = 'pq';
  } else if (ecdsaValidator && sameAddr(newValidator, ecdsaValidator)) {
    targetScheme = 'ecdsa';
  }

  return {
    newValidator: String(newValidator),
    initDataHash: String(initDataHash || ZERO_BYTES32).toLowerCase(),
    executeAfter,
    targetScheme,
  };
}

export function formatCountdown(totalSeconds) {
  const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (secs <= 0) return 'Ready now';
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function getTimelockStatus(pending, nowMs = Date.now()) {
  if (!pending || !pending.newValidator || sameAddr(pending.newValidator, ZERO_ADDRESS)) {
    return {
      active: false,
      ready: false,
      remainingSeconds: 0,
      remainingLabel: '',
      executeAfterMs: 0,
    };
  }
  const executeAfterSec = Number(pending.executeAfter) || 0;
  const executeAfterMs = executeAfterSec * 1000;
  const remainingSeconds = Math.max(0, Math.ceil((executeAfterMs - nowMs) / 1000));
  const ready = remainingSeconds === 0;
  return {
    active: true,
    ready,
    remainingSeconds,
    remainingLabel: formatCountdown(remainingSeconds),
    executeAfterMs,
  };
}

export function pendingSwitchKey(chainId, account) {
  return [PENDING_SWITCH_PREFIX, Number(chainId), String(account || '').toLowerCase()].join('_');
}

export function verifyInitDataMatchesHash(initData, expectedHash) {
  if (!initData || !expectedHash) return false;
  try {
    const h = keccak256(initData).toLowerCase();
    return h === String(expectedHash).toLowerCase();
  } catch {
    return false;
  }
}

export function writePendingSwitchRecord({
  chainId,
  account,
  newValidator,
  initData,
  initDataHash,
  executeAfter = 0,
  targetScheme = '',
  batchNumber = null,
  merkleRoot = null,
  proposedAt = Date.now(),
} = {}) {
  const s = store();
  if (!s || !account || !newValidator) return null;
  const computedHash =
    initDataHash || (initData ? keccak256(initData) : ZERO_BYTES32);
  const record = {
    chainId: Number(chainId),
    account: String(account).toLowerCase(),
    newValidator: String(newValidator),
    initData: initData ? String(initData) : '',
    initDataHash: String(computedHash).toLowerCase(),
    executeAfter: Number(executeAfter) || 0,
    targetScheme: String(targetScheme || ''),
    batchNumber: batchNumber == null ? null : Number(batchNumber),
    merkleRoot: merkleRoot ? String(merkleRoot).toLowerCase() : null,
    proposedAt: Number(proposedAt) || Date.now(),
  };
  s.setItem(pendingSwitchKey(chainId, account), JSON.stringify(record));
  return record;
}

export function readPendingSwitchRecord(chainId, account) {
  const s = store();
  if (!s || !account) return null;
  const raw = s.getItem(pendingSwitchKey(chainId, account));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed?.newValidator) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingSwitchRecord(chainId, account) {
  const s = store();
  if (!s || !account) return;
  s.removeItem(pendingSwitchKey(chainId, account));
}

/**
 * Matches HashBasedValidator.sol recoverMerkleRoot:
 * keccak256(abi.encode("QUANTUMSAFE_RECOVERY_V2", chainId, validator, account, recoveryEpoch, currentEpoch, newMerkleRoot))
 */
export function computeRecoveryDigest({
  chainId,
  validatorAddress,
  accountAddress,
  recoveryEpoch,
  currentEpoch,
  newMerkleRoot,
} = {}) {
  return keccak256(
    encodeAbiParameters(
      [
        { type: 'string' },
        { type: 'uint256' },
        { type: 'address' },
        { type: 'address' },
        { type: 'uint256' },
        { type: 'uint256' },
        { type: 'bytes32' },
      ],
      [
        RECOVERY_DOMAIN,
        BigInt(chainId),
        validatorAddress,
        accountAddress,
        BigInt(recoveryEpoch),
        BigInt(currentEpoch),
        newMerkleRoot,
      ]
    )
  );
}

/**
 * Pure 2304-byte Merkle WOTS signature over an arbitrary digest using an in-memory batch.
 * Never reads or mutates localStorage.
 */
export function signWotsDigestWithBatch(batch, leafIndex, digestHex) {
  const idx = Number(leafIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= MAX_KEYS) {
    throw new Error(`Invalid WOTS leaf index: ${leafIndex}`);
  }
  if (!batch?.accountSeed || !Array.isArray(batch?.otsRoots)) {
    throw new Error('Recovery WOTS batch is missing seed or Merkle tree.');
  }
  const digits = computeDigits(digestHex);
  const sigLeaves = [];
  for (let i = 0; i < DIGIT_COUNT; i++) {
    let cur = getTreeSeed(batch.accountSeed, idx, i);
    const steps = digits[i];
    const digitByte = new Uint8Array([i]);
    for (let s = 0; s < steps; s++) {
      cur = keccak256(concat([hexToBytes(cur), digitByte]));
    }
    sigLeaves.push(cur);
  }
  const proof = getMerkleProof(batch, idx);
  const leafIndexHex = pad(toHex(BigInt(idx)), { size: 32 });
  return toHex(
    concat([hexToBytes(leafIndexHex), ...sigLeaves.map(hexToBytes), ...proof.map(hexToBytes)])
  );
}

export function normalizeRecoveryState(raw) {
  if (!raw) {
    return {
      configured: false,
      recoveryRoot: '',
      recoveryEpoch: 0,
      usedCount: 0,
      remainingCount: MAX_KEYS,
    };
  }
  const recoveryRootRaw = Array.isArray(raw) ? raw[0] : raw.recoveryRoot;
  const recoveryEpochRaw = Array.isArray(raw) ? raw[1] : raw.recoveryEpoch;
  const usedCountRaw = Array.isArray(raw) ? raw[2] : raw.usedCount;
  const rootStr = String(recoveryRootRaw || '').toLowerCase();
  const configured = !!rootStr && rootStr !== '0x' && !/^0x0+$/.test(rootStr);
  const recoveryEpoch = Number(BigInt(recoveryEpochRaw ?? 0));
  const usedCount = Number(BigInt(usedCountRaw ?? 0));
  return {
    configured,
    recoveryRoot: configured ? rootStr : '',
    recoveryEpoch,
    usedCount,
    remainingCount: Math.max(0, MAX_KEYS - usedCount),
  };
}

export function createRecoveryBackupDocument({
  chainId,
  account,
  validator,
  recoveryRoot,
  encryptedSeed,
  createdAt = Date.now(),
} = {}) {
  return {
    type: RECOVERY_BACKUP_TYPE,
    version: RECOVERY_BACKUP_VERSION,
    chainId: Number(chainId),
    account: String(account || '').toLowerCase(),
    validator: String(validator || '').toLowerCase(),
    recoveryRoot: String(recoveryRoot || '').toLowerCase(),
    encryptedSeed,
    leaves: MAX_KEYS,
    createdAt: Number(createdAt) || Date.now(),
  };
}

export function parseRecoveryBackupDocument(raw) {
  const doc = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (
    !doc ||
    doc.type !== RECOVERY_BACKUP_TYPE ||
    Number(doc.version) !== RECOVERY_BACKUP_VERSION ||
    !doc.recoveryRoot ||
    !doc.encryptedSeed
  ) {
    const err = new Error('This file is not a valid QuantumSafe v2 PQ recovery backup.');
    err.code = 'BAD_BACKUP';
    throw err;
  }
  return {
    ...doc,
    chainId: Number(doc.chainId),
    account: String(doc.account || '').toLowerCase(),
    validator: String(doc.validator || '').toLowerCase(),
    recoveryRoot: String(doc.recoveryRoot).toLowerCase(),
  };
}

