import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { concat, encodeAbiParameters, hexToBytes, keccak256 } from 'viem';
import { buildBatchFromSeed, computeDigits, DIGIT_COUNT } from '../crypto/wots.js';
import {
  clearPendingSwitchRecord,
  computeRecoveryDigest,
  createRecoveryBackupDocument,
  formatCountdown,
  getTimelockStatus,
  isV2AccountVersion,
  normalizePendingValidatorSwitch,
  normalizeRecoveryState,
  parseRecoveryBackupDocument,
  readPendingSwitchRecord,
  setV2Storage,
  signWotsDigestWithBatch,
  VALIDATOR_SWITCH_DELAY_SECONDS,
  verifyInitDataMatchesHash,
  writePendingSwitchRecord,
} from './v2Account.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function recoverMerkleRootFromSig(sigHex, digestHex) {
  const raw = hexToBytes(sigHex);
  assert.equal(raw.length, 2304);
  const leafIndex = Number(BigInt(`0x${Buffer.from(raw.slice(0, 32)).toString('hex')}`));
  const digits = computeDigits(digestHex);
  const recoveredEnds = [];
  for (let i = 0; i < DIGIT_COUNT; i++) {
    let cur = `0x${Buffer.from(raw.slice(32 + i * 32, 32 + (i + 1) * 32)).toString('hex')}`;
    const steps = 15 - digits[i];
    const digitByte = new Uint8Array([i]);
    for (let s = 0; s < steps; s++) {
      cur = keccak256(concat([hexToBytes(cur), digitByte]));
    }
    recoveredEnds.push(cur);
  }
  let node = keccak256(encodeAbiParameters([{ type: 'bytes32[67]' }], [recoveredEnds]));
  for (let i = 0; i < 4; i++) {
    const sibling = raw.slice(2176 + i * 32, 2176 + (i + 1) * 32);
    if ((leafIndex >> i) & 1) {
      node = keccak256(concat([sibling, hexToBytes(node)]));
    } else {
      node = keccak256(concat([hexToBytes(node), sibling]));
    }
  }
  return node.toLowerCase();
}

const PQ_VAL = '0x8A7f64a8f3a9D78B06f1359bf1Bc43504FFB4Ad9';
const ECDSA_VAL = '0x0f7a6FFdcb91a37bE61FE82a0915F9D9B066EBAD';
const ACCOUNT = '0x764f31dFb1fDF2e8984a121c8ffF17dE6e3C3FDb';

describe('v2Account version & timelock helpers', () => {
  it('detects v2+ versions and treats v1/empty as non-v2', () => {
    assert.equal(isV2AccountVersion('2.0.0-quantum-safe'), true);
    assert.equal(isV2AccountVersion('2.1.0'), true);
    assert.equal(isV2AccountVersion('1.0.0-quantum-safe'), false);
    assert.equal(isV2AccountVersion(''), false);
    assert.equal(isV2AccountVersion(null), false);
  });

  it('normalizes pending validator switches and detects target scheme', () => {
    const zero = ['0x0000000000000000000000000000000000000000', `0x${'00'.repeat(32)}`, 0n];
    assert.equal(normalizePendingValidatorSwitch(zero), null);

    const hash = keccak256('0x1234');
    const pending = normalizePendingValidatorSwitch([PQ_VAL, hash, 1700086400n], {
      hashBasedValidator: PQ_VAL,
      ecdsaValidator: ECDSA_VAL,
    });
    assert.equal(pending.newValidator, PQ_VAL);
    assert.equal(pending.initDataHash, hash.toLowerCase());
    assert.equal(pending.executeAfter, 1700086400);
    assert.equal(pending.targetScheme, 'pq');

    const toEcdsa = normalizePendingValidatorSwitch(
      { newValidator: ECDSA_VAL, initDataHash: hash, executeAfter: 1700086400 },
      { hashBasedValidator: PQ_VAL, ecdsaValidator: ECDSA_VAL }
    );
    assert.equal(toEcdsa.targetScheme, 'ecdsa');
  });

  it('computes countdown and ready status for the 24h timelock', () => {
    assert.equal(VALIDATOR_SWITCH_DELAY_SECONDS, 86400);
    assert.equal(formatCountdown(0), 'Ready now');
    assert.equal(formatCountdown(45), '45s');
    assert.equal(formatCountdown(125), '2m 05s');
    assert.equal(formatCountdown(3661), '1h 01m 01s');

    const pending = { newValidator: PQ_VAL, executeAfter: 2000 };
    const waiting = getTimelockStatus(pending, 1000 * 1000);
    assert.equal(waiting.active, true);
    assert.equal(waiting.ready, false);
    assert.equal(waiting.remainingSeconds, 1000);
    assert.equal(waiting.remainingLabel, '16m 40s');

    const ready = getTimelockStatus(pending, 2000 * 1000);
    assert.equal(ready.active, true);
    assert.equal(ready.ready, true);
    assert.equal(ready.remainingSeconds, 0);
    assert.equal(ready.remainingLabel, 'Ready now');

    const inactive = getTimelockStatus(null, 2000 * 1000);
    assert.equal(inactive.active, false);
  });

  it('stores, verifies initDataHash, and clears pending switch records', () => {
    setV2Storage(memoryStorage());
    const initData = encodeAbiParameters([{ type: 'bytes32' }], [`0x${'ab'.repeat(32)}`]);
    const rec = writePendingSwitchRecord({
      chainId: 19480,
      account: ACCOUNT,
      newValidator: PQ_VAL,
      initData,
      executeAfter: 1700086400,
      targetScheme: 'pq',
      batchNumber: 2,
      merkleRoot: `0x${'ab'.repeat(32)}`,
    });
    assert.equal(verifyInitDataMatchesHash(initData, rec.initDataHash), true);
    assert.equal(verifyInitDataMatchesHash('0x1234', rec.initDataHash), false);

    const read = readPendingSwitchRecord(19480, ACCOUNT);
    assert.equal(read.initData, initData);
    assert.equal(read.batchNumber, 2);
    assert.equal(readPendingSwitchRecord(84532, ACCOUNT), null);

    clearPendingSwitchRecord(19480, ACCOUNT);
    assert.equal(readPendingSwitchRecord(19480, ACCOUNT), null);
    setV2Storage(null);
  });
});

describe('v2Account PQ recovery helpers', () => {
  it('computes domain-separated recovery digest sensitive to every field', () => {
    const base = {
      chainId: 19480,
      validatorAddress: PQ_VAL,
      accountAddress: ACCOUNT,
      recoveryEpoch: 1,
      currentEpoch: 2,
      newMerkleRoot: `0x${'11'.repeat(32)}`,
    };
    const d0 = computeRecoveryDigest(base);
    assert.match(d0, /^0x[0-9a-f]{64}$/);
    assert.notEqual(d0, computeRecoveryDigest({ ...base, chainId: 84532 }));
    assert.notEqual(d0, computeRecoveryDigest({ ...base, recoveryEpoch: 2 }));
    assert.notEqual(d0, computeRecoveryDigest({ ...base, currentEpoch: 3 }));
    assert.notEqual(d0, computeRecoveryDigest({ ...base, newMerkleRoot: `0x${'22'.repeat(32)}` }));
  });

  it('produces a valid 2304-byte Merkle WOTS recovery signature', () => {
    const seed = `0x${'5a'.repeat(32)}`;
    const batch = buildBatchFromSeed(seed, ACCOUNT, 1);
    const digest = computeRecoveryDigest({
      chainId: 19480,
      validatorAddress: PQ_VAL,
      accountAddress: ACCOUNT,
      recoveryEpoch: 1,
      currentEpoch: 1,
      newMerkleRoot: `0x${'77'.repeat(32)}`,
    });
    const sig = signWotsDigestWithBatch(batch, 3, digest);
    const recoveredRoot = recoverMerkleRootFromSig(sig, digest);
    assert.equal(recoveredRoot, batch.merkleRoot.toLowerCase());

    const wrongDigest = keccak256('0xdeadbeef');
    assert.notEqual(recoverMerkleRootFromSig(sig, wrongDigest), batch.merkleRoot.toLowerCase());
  });

  it('normalizes on-chain recovery state and round-trips recovery backup documents', () => {
    const empty = normalizeRecoveryState([`0x${'00'.repeat(32)}`, 0n, 0n]);
    assert.equal(empty.configured, false);
    assert.equal(empty.remainingCount, 16);

    const root = `0x${'cd'.repeat(32)}`;
    const active = normalizeRecoveryState([root, 2n, 5n]);
    assert.equal(active.configured, true);
    assert.equal(active.recoveryRoot, root);
    assert.equal(active.recoveryEpoch, 2);
    assert.equal(active.usedCount, 5);
    assert.equal(active.remainingCount, 11);

    const doc = createRecoveryBackupDocument({
      chainId: 19480,
      account: ACCOUNT,
      validator: PQ_VAL,
      recoveryRoot: root,
      encryptedSeed: { alg: 'AES-GCM', ciphertext: 'abc' },
    });
    const parsed = parseRecoveryBackupDocument(JSON.stringify(doc));
    assert.equal(parsed.recoveryRoot, root);
    assert.equal(parsed.chainId, 19480);
    assert.equal(parsed.account, ACCOUNT.toLowerCase());

    assert.throws(() => parseRecoveryBackupDocument('{}'), /not a valid QuantumSafe v2 PQ recovery backup/);
  });
});

