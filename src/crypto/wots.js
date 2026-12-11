import {
  keccak256,
  concat,
  encodePacked,
  encodeAbiParameters,
  toHex,
  pad,
  hexToBytes,
  bytesToHex,
} from 'viem';

export const DIGIT_COUNT = 67;
export const MAX_KEYS = 16; // 16 leaves (depth 4)

/**
 * [TESTNET PROTOTYPE ONLY]
 * Deterministically derives an account seed for a given account and batch.
 * WARNING: Key seeds are stored locally in browser localStorage for testnet experimentation only.
 * Production implementations must use WebCrypto password-derived keys (PBKDF2/Argon2) or a hardware enclave.
 */
function seedStorageKey(accountAddress, batchNumber) {
  return `quantumsafe_seed_${accountAddress.toLowerCase()}_b${batchNumber}`;
}

function metaStorageKey(accountAddress, batchNumber) {
  return `quantumsafe_batch_meta_${accountAddress.toLowerCase()}_b${batchNumber}`;
}

export function getOrCreateAccountSeed(accountAddress, batchNumber = 1) {
  const storageKey = seedStorageKey(accountAddress, batchNumber);
  let seed = localStorage.getItem(storageKey);
  if (!seed) {
    // Generate secure random 32-byte hex entropy
    const randomBytes = new Uint8Array(32);
    crypto.getRandomValues(randomBytes);
    seed = bytesToHex(randomBytes);
    localStorage.setItem(storageKey, seed);
  }
  return seed;
}

export function readExistingWotsSeed(accountAddress, batchNumber = 1) {
  return localStorage.getItem(seedStorageKey(accountAddress, batchNumber));
}

export function copyWotsBatch(fromId, fromBatch, toId, toBatch) {
  const seed = localStorage.getItem(seedStorageKey(fromId, fromBatch));
  if (!seed) return false;
  localStorage.setItem(seedStorageKey(toId, toBatch), seed);
  const meta = localStorage.getItem(metaStorageKey(fromId, fromBatch));
  if (meta) localStorage.setItem(metaStorageKey(toId, toBatch), meta);
  return true;
}

/**
 * Finds a locally stored W-OTS+ batch whose Merkle root matches the on-chain commitment.
 * Create used to seed from the owner EOA; signing used the smart-account address — those diverge.
 */
export function findWotsBatchForRoot(expectedRoot, candidateIds, maxBatch = 12) {
  if (!expectedRoot || expectedRoot === `0x${'00'.repeat(32)}`) return null;
  const want = expectedRoot.toLowerCase();
  const ids = [...new Set((candidateIds || []).filter(Boolean).map((id) => id.toLowerCase()))];

  for (const id of ids) {
    for (let b = 1; b <= maxBatch; b++) {
      const seed = localStorage.getItem(seedStorageKey(id, b));
      const metaRaw = localStorage.getItem(metaStorageKey(id, b));
      if (!seed && !metaRaw) continue;

      let root = null;
      if (seed) {
        root = generatePQKeyBatch(id, b).merkleRoot;
      } else if (metaRaw) {
        try {
          root = JSON.parse(metaRaw).merkleRoot;
        } catch {
          root = null;
        }
      }
      if (root && root.toLowerCase() === want) {
        return { seedId: id, batchNumber: b, merkleRoot: root };
      }
    }
  }
  return null;
}

/**
 * Derives tree seed: keccak256(abi.encodePacked("tree_seed", accountSeed, leafIndex, digitIndex))
 */
export function getTreeSeed(accountSeed, leafIndex, digitIndex) {
  return keccak256(
    encodePacked(
      ['string', 'bytes32', 'uint256', 'uint256'],
      ['tree_seed', accountSeed, BigInt(leafIndex), BigInt(digitIndex)]
    )
  );
}

/**
 * Expands a 32-byte message hash into 64 nibbles + 3 checksum nibbles (67 digits).
 * Exactly matches HashBasedValidator.sol computeDigits.
 */
export function computeDigits(messageHashHex) {
  const bytes = hexToBytes(messageHashHex);
  const digits = [];
  let checksum = 0;

  for (let i = 0; i < 32; i++) {
    const b = bytes[i];
    const high = b >> 4;
    const low = b & 0x0f;
    digits.push(high);
    digits.push(low);
    checksum += 15 - high;
    checksum += 15 - low;
  }

  digits.push((checksum >> 8) & 0x0f);
  digits.push((checksum >> 4) & 0x0f);
  digits.push(checksum & 0x0f);
  return digits;
}

/**
 * Computes a single OTS public key leaf (hash of all 67 chain ends).
 */
export function computeOtsPkLeaf(accountSeed, leafIndex) {
  const chainEnds = [];
  for (let i = 0; i < DIGIT_COUNT; i++) {
    let cur = getTreeSeed(accountSeed, leafIndex, i);
    const digitByte = new Uint8Array([i]);
    for (let s = 0; s < 15; s++) {
      cur = keccak256(concat([hexToBytes(cur), digitByte]));
    }
    chainEnds.push(cur);
  }
  return keccak256(
    encodeAbiParameters([{ type: 'bytes32[67]' }], [chainEnds])
  );
}

/**
 * Generates the full 16-leaf Merkle Tree batch for Winternitz OTS+.
 */
export function generatePQKeyBatch(accountAddress, batchNumber = 1) {
  const accountSeed = getOrCreateAccountSeed(accountAddress, batchNumber);
  const otsRoots = [];
  for (let k = 0; k < MAX_KEYS; k++) {
    otsRoots.push(computeOtsPkLeaf(accountSeed, k));
  }

  // Level 1: 8 nodes
  const l1 = [];
  for (let i = 0; i < 8; i++) {
    l1.push(keccak256(concat([hexToBytes(otsRoots[i * 2]), hexToBytes(otsRoots[i * 2 + 1])])));
  }

  // Level 2: 4 nodes
  const l2 = [];
  for (let i = 0; i < 4; i++) {
    l2.push(keccak256(concat([hexToBytes(l1[i * 2]), hexToBytes(l1[i * 2 + 1])])));
  }

  // Level 3: 2 nodes
  const l3 = [];
  for (let i = 0; i < 2; i++) {
    l3.push(keccak256(concat([hexToBytes(l2[i * 2]), hexToBytes(l2[i * 2 + 1])])));
  }

  // Merkle Root
  const merkleRoot = keccak256(concat([hexToBytes(l3[0]), hexToBytes(l3[1])]));

  const batch = {
    accountAddress,
    batchNumber,
    accountSeed,
    otsRoots,
    l1,
    l2,
    l3,
    merkleRoot,
  };

  // Cache batch structure in localStorage
  try {
    localStorage.setItem(
      metaStorageKey(accountAddress, batchNumber),
      JSON.stringify({
        accountAddress,
        batchNumber,
        merkleRoot,
        otsRoots,
        l1,
        l2,
        l3,
      })
    );
  } catch (err) {
    console.warn('Could not cache batch metadata to localStorage:', err);
  }

  return batch;
}

/**
 * Retrieves cached batch or generates a new one.
 */
export function getStoredBatch(accountAddress, batchNumber = 1) {
  try {
    const raw = localStorage.getItem(metaStorageKey(accountAddress, batchNumber));
    if (raw) {
      const data = JSON.parse(raw);
      const seed = getOrCreateAccountSeed(accountAddress, batchNumber);
      return { ...data, accountSeed: seed };
    }
  } catch (e) {
    console.warn('Error reading stored batch:', e);
  }
  return generatePQKeyBatch(accountAddress, batchNumber);
}

/**
 * Returns the 4 Merkle sibling proofs for a specific leaf index.
 */
export function getMerkleProof(batch, leafIndex) {
  const { otsRoots, l1, l2, l3 } = batch;
  return [
    otsRoots[leafIndex ^ 1],
    l1[(leafIndex >> 1) ^ 1],
    l2[(leafIndex >> 2) ^ 1],
    l3[(leafIndex >> 3) ^ 1],
  ];
}

/**
 * Signs a 32-byte message hash using Winternitz OTS+ leaf index,
 * producing the exact 2,304-byte signature required by HashBasedValidator.sol.
 */
export function signWotsUserOp(accountAddress, batchNumber, leafIndex, messageHash) {
  const batch = getStoredBatch(accountAddress, batchNumber);
  const digits = computeDigits(messageHash);
  const sigLeaves = [];

  for (let i = 0; i < DIGIT_COUNT; i++) {
    let cur = getTreeSeed(batch.accountSeed, leafIndex, i);
    const steps = digits[i];
    const digitByte = new Uint8Array([i]);
    for (let s = 0; s < steps; s++) {
      cur = keccak256(concat([hexToBytes(cur), digitByte]));
    }
    sigLeaves.push(cur);
  }

  const proof = getMerkleProof(batch, leafIndex);

  // 32-byte leaf index
  const leafIndexHex = pad(toHex(BigInt(leafIndex)), { size: 32 });

  const allParts = [
    hexToBytes(leafIndexHex),
    ...sigLeaves.map(hexToBytes),
    ...proof.map(hexToBytes),
  ];

  return toHex(concat(allParts));
}

