import {
  keccak256,
  concat,
  encodePacked,
  encodeAbiParameters,
  toHex,
  pad,
  hexToBytes,
} from 'viem';
import {
  copyEncryptedBatch,
  hasEncryptedSeed,
  listWotsBatches,
  MAX_WOTS_BATCH,
  readBatchMeta,
  readPlaintextSeed,
  writeBatchMeta,
} from './seedStore.js';
import { protocolParameters } from '../utils/v3Protocol.js';
import { getSessionSeed, setSessionSeed } from './seedSession.js';

export const DIGIT_COUNT = 67;
export const MAX_KEYS = 16; // 16 leaves (depth 4)

const QMS_CHAIN_ID = 19480;

export function readExistingWotsSeed(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID) {
  const session = getSessionSeed(accountAddress, batchNumber, chainId);
  if (session) return session;
  if (hasEncryptedSeed(accountAddress, batchNumber, chainId)) return null;
  return readPlaintextSeed(accountAddress, batchNumber, chainId);
}

export function requireSessionSeed(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID) {
  const session = getSessionSeed(accountAddress, batchNumber, chainId);
  if (session) return session;
  if (hasEncryptedSeed(accountAddress, batchNumber, chainId)) {
    const err = new Error('Unlock your quantum key with your passphrase to sign.');
    err.code = 'SEED_LOCKED';
    throw err;
  }
  const plain = readPlaintextSeed(accountAddress, batchNumber, chainId);
  if (plain) return plain;
  const err = new Error(
    'This browser does not have the Winternitz OTS seeds that match the key on this smart account. Restore a backup or send from the browser where you turned on Winternitz OTS.'
  );
  err.code = 'WOTS_SEED_MISSING';
  throw err;
}

/**
 * New batches must be created with createRandomEncryptedSeed. This never writes a plain-text seed.
 */
export function getOrCreateAccountSeed(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID) {
  return requireSessionSeed(accountAddress, batchNumber, chainId);
}

export function copyWotsBatch(fromId, fromBatch, toId, toBatch, chainId = QMS_CHAIN_ID) {
  const copied = copyEncryptedBatch(fromId, fromBatch, toId, toBatch, chainId);
  const seed = readExistingWotsSeed(fromId, fromBatch, chainId);
  if (seed) setSessionSeed(toId, toBatch, chainId, seed);
  return copied || !!seed;
}

export function wotsRootMismatchError() {
  const err = new Error(
    'The Winternitz OTS keys in this browser do not match the key on this smart account. Restore the backup you saved when you turned on Winternitz OTS, then try again.'
  );
  err.code = 'WOTS_ROOT_MISMATCH';
  return err;
}

function peekMerkleRoot(id, batchNumber, chainId) {
  const meta = readBatchMeta(id, batchNumber, chainId);
  if (meta?.merkleRoot) return meta.merkleRoot;
  const seed = readExistingWotsSeed(id, batchNumber, chainId);
  if (!seed) return null;
  return buildBatchFromSeed(seed, id, batchNumber, meta?.protocolVersion ?? 2).merkleRoot;
}

/** Cached Merkle proofs are only safe when they were built from this unlocked seed. */
export function cachedTreeMatchesSeed(data, seed) {
  if (!data || !seed) return false;
  if (!Array.isArray(data.otsRoots) || data.otsRoots.length !== protocolParameters(data.protocolVersion ?? 2).keyCount) return false;
  if (!Array.isArray(data.l1) || data.l1.length !== data.otsRoots.length / 2) return false;
  if (!Array.isArray(data.l2) || data.l2.length !== data.otsRoots.length / 4) return false;
  if (!Array.isArray(data.l3) || data.l3.length !== data.otsRoots.length / 8) return false;
  if (!data.merkleRoot) return false;
  try {
    if (Number(data.protocolVersion) === 3) {
      if (!Array.isArray(data.layers) || data.layers.length !== 7 || data.layers[0].length !== 64 || data.layers[6].length !== 1) return false;
      let layer=data.otsRoots;
      if (layer.some((v,i)=>v!==data.layers[0][i])) return false;
      for (let depth=1;depth<7;depth++) {
        const next=Array.from({length:layer.length/2},(_,i)=>keccak256(concat([layer[i*2],layer[i*2+1]])));
        if (next.some((v,i)=>v!==data.layers[depth]?.[i])) return false;
        layer=next;
      }
      if (layer[0]!==data.merkleRoot) return false;
    }
    return (
      String(computeOtsPkLeaf(seed, 0, data.protocolVersion ?? 2, data.publicSeed)).toLowerCase() === String(data.otsRoots[0]).toLowerCase()
    );
  } catch {
    return false;
  }
}

function rootFromUnlockedSeed(id, batchNumber, chainId, seed) {
  const meta = readBatchMeta(id, batchNumber, chainId);
  if (cachedTreeMatchesSeed(meta, seed)) return meta.merkleRoot;
  return buildBatchFromSeed(seed, id, batchNumber, meta?.protocolVersion ?? 2).merkleRoot;
}

/**
 * Finds a locally stored Winternitz OTS batch whose Merkle root matches the on-chain commitment.
 * Create used to seed from the owner EOA; signing used the smart-account address — those diverge.
 * An unlocked seed always wins over a stale cached merkleRoot (restore can leave old proofs).
 */
export function findWotsBatchForRoot(
  expectedRoot,
  candidateIds,
  maxBatch = MAX_WOTS_BATCH,
  chainId = QMS_CHAIN_ID
) {
  if (!expectedRoot || expectedRoot === `0x${'00'.repeat(32)}`) return null;
  const want = expectedRoot.toLowerCase();
  const listed = listWotsBatches(candidateIds, maxBatch, chainId);
  for (const item of listed) {
    const seed = readExistingWotsSeed(item.seedId, item.batchNumber, chainId);
    const root = seed
      ? rootFromUnlockedSeed(item.seedId, item.batchNumber, chainId, seed)
      : item.merkleRoot || peekMerkleRoot(item.seedId, item.batchNumber, chainId);
    if (root && root.toLowerCase() === want) {
      return { seedId: item.seedId, batchNumber: item.batchNumber, merkleRoot: root };
    }
  }
  return null;
}

/**
 * Derives tree seed: keccak256(abi.encodePacked("tree_seed", accountSeed, leafIndex, digitIndex))
 */
export function getTreeSeed(accountSeed, leafIndex, digitIndex, protocolVersion = 2) {
  return keccak256(
    encodePacked(
      ['string', 'bytes32', 'uint256', 'uint256'],
      [Number(protocolVersion) === 3 ? 'QUANTUMSAFE_WOTS_SECRET_V3' : 'tree_seed', accountSeed, BigInt(leafIndex), BigInt(digitIndex)]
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
export function computeOtsPkLeaf(accountSeed, leafIndex, protocolVersion = 2, publicSeed = null) {
  const chainEnds = [];
  for (let i = 0; i < DIGIT_COUNT; i++) {
    let cur = getTreeSeed(accountSeed, leafIndex, i, protocolVersion);
    const digitByte = new Uint8Array([i]);
    for (let s = 0; s < 15; s++) {
      cur = Number(protocolVersion) === 3 ? saltedWotsChain(cur, publicSeed, leafIndex, i, s, 1) : keccak256(concat([hexToBytes(cur), digitByte]));
    }
    chainEnds.push(cur);
  }
  return keccak256(
    Number(protocolVersion) === 3 ? encodeAbiParameters([{type:'bytes32'},{type:'uint256'},{type:'bytes32[67]'}],[publicSeed,BigInt(leafIndex),chainEnds]) : encodeAbiParameters([{ type: 'bytes32[67]' }], [chainEnds])
  );
}

export function buildBatchFromSeed(accountSeed, accountAddress, batchNumber = 1, protocolVersion = 2) {
  const {keyCount, depth} = protocolParameters(protocolVersion);
  const publicSeed = Number(protocolVersion) === 3 ? keccak256(encodeAbiParameters([{type:'string'},{type:'bytes32'}],['QUANTUMSAFE_WOTS_PUBLIC_SEED_V3',accountSeed])) : null;
  const otsRoots = Array.from({length:keyCount}, (_,i) => computeOtsPkLeaf(accountSeed,i,protocolVersion,publicSeed));
  const layers = [otsRoots];
  while (layers.at(-1).length > 1) { const prev=layers.at(-1); layers.push(Array.from({length:prev.length/2},(_,i)=>keccak256(concat([prev[i*2],prev[i*2+1]])))); }
  return { accountAddress,batchNumber,accountSeed,protocolVersion:Number(protocolVersion),publicSeed,keyCount,depth,otsRoots,layers,l1:layers[1],l2:layers[2],l3:layers[3],merkleRoot:layers.at(-1)[0] };
}

/**
 * Generates the full 16-leaf Merkle Tree batch for Winternitz OTS.
 * Uses the unlocked (or leftover plaintext) seed. Never writes a plain-text seed.
 */
export function generatePQKeyBatch(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID, protocolVersion = 2) {
  const accountSeed = requireSessionSeed(accountAddress, batchNumber, chainId);
  const batch = buildBatchFromSeed(accountSeed, accountAddress, batchNumber, protocolVersion);
  try {
    const prev = readBatchMeta(accountAddress, batchNumber, chainId) || {};
    writeBatchMeta(accountAddress, batchNumber, chainId, {
      ...prev,
      accountAddress,
      batchNumber,
      protocolVersion: batch.protocolVersion, publicSeed: batch.publicSeed, keyCount: batch.keyCount, depth: batch.depth, layers: batch.layers,
      merkleRoot: batch.merkleRoot,
      otsRoots: batch.otsRoots,
      l1: batch.l1,
      l2: batch.l2,
      l3: batch.l3,
    });
  } catch (err) {
    console.warn('Could not cache batch metadata to localStorage:', err);
  }
  return batch;
}

/**
 * Retrieves cached batch or generates a new one from the unlocked seed.
 * Never signs with cached otsRoots/proofs that belong to a different seed.
 */
export function getStoredBatch(accountAddress, batchNumber = 1, chainId = QMS_CHAIN_ID, protocolVersion) {
  const seed = requireSessionSeed(accountAddress, batchNumber, chainId);
  const meta=readBatchMeta(accountAddress,batchNumber,chainId);
  if (protocolVersion != null && Number(meta?.protocolVersion ?? 2) !== Number(protocolVersion)) throw new Error('The saved key batch belongs to another account generation.');
  try {
    const data = readBatchMeta(accountAddress, batchNumber, chainId);
    if (protocolVersion != null && data?.protocolVersion && Number(data.protocolVersion) !== Number(protocolVersion)) throw new Error('The saved key batch belongs to another account generation.');
    if (cachedTreeMatchesSeed(data, seed)) {
      return { ...data, accountSeed: seed, accountAddress, batchNumber };
    }
  } catch (e) {
    console.warn('Error reading stored batch:', e);
  }
  return generatePQKeyBatch(accountAddress, batchNumber, chainId, protocolVersion ?? readBatchMeta(accountAddress,batchNumber,chainId)?.protocolVersion ?? 2);
}

/**
 * Returns the 4 Merkle sibling proofs for a specific leaf index.
 */
export function getMerkleProof(batch, leafIndex) {
  if (batch.layers) {
    if (!Number.isInteger(leafIndex) || leafIndex < 0 || leafIndex >= batch.otsRoots.length) throw new Error('Invalid one-time key index.');
    return batch.layers.slice(0,-1).map((layer,i) => layer[(leafIndex >> i)^1]);
  }
  const { otsRoots, l1, l2, l3 } = batch;
  return [
    otsRoots[leafIndex ^ 1],
    l1[(leafIndex >> 1) ^ 1],
    l2[(leafIndex >> 2) ^ 1],
    l3[(leafIndex >> 3) ^ 1],
  ];
}

/**
 * HashBasedValidator binds nextKeyCommitment as keccak256(abi.encode(userOpHash, nextCommitment)).
 */
export function bindRotationDigest(userOpHash, nextKeyCommitment) {
  if (!nextKeyCommitment) return userOpHash;
  const zero = `0x${'00'.repeat(32)}`;
  if (String(nextKeyCommitment).toLowerCase() === zero) return userOpHash;
  return keccak256(
    encodeAbiParameters(
      [{ type: 'bytes32' }, { type: 'bytes32' }],
      [userOpHash, nextKeyCommitment]
    )
  );
}

/**
 * Signs a 32-byte message hash using Winternitz OTS leaf index,
 * producing the 2,304-byte Merkle signature (plus 32 bytes when rotating).
 */
export function signWotsUserOp(
  accountAddress,
  batchNumber,
  leafIndex,
  messageHash,
  chainId = QMS_CHAIN_ID,
  { nextKeyCommitment } = {}
) {
  const digest = bindRotationDigest(messageHash, nextKeyCommitment);
  const batch = getStoredBatch(accountAddress, batchNumber, chainId);
  return signWotsBatchDigest(batch,leafIndex,digest,nextKeyCommitment);
}

export function signWotsBatchDigest(batch, leafIndex, digest, nextKeyCommitment) {
  const protocolVersion = batch.protocolVersion ?? 2;
  const publicSeed = batch.publicSeed;
  if (!Number.isInteger(leafIndex) || leafIndex < 0 || leafIndex >= batch.otsRoots.length) throw new Error('Invalid one-time key index.');
  const digits = computeDigits(digest);
  const sigLeaves = [];

  for (let i = 0; i < DIGIT_COUNT; i++) {
    let cur = getTreeSeed(batch.accountSeed, leafIndex, i, protocolVersion);
    const steps = digits[i];
    const digitByte = new Uint8Array([i]);
    for (let s = 0; s < steps; s++) {
      cur = Number(protocolVersion) === 3 ? saltedWotsChain(cur, publicSeed, leafIndex, i, s, 1) : keccak256(concat([hexToBytes(cur), digitByte]));
    }
    sigLeaves.push(cur);
  }

  const proof = getMerkleProof(batch, leafIndex);

  // 32-byte leaf index
  const leafIndexHex = pad(toHex(BigInt(leafIndex)), { size: 32 });

  const allParts = [
    hexToBytes(leafIndexHex),
    ...(Number(protocolVersion) === 3 ? [hexToBytes(publicSeed)] : []),
    ...sigLeaves.map(hexToBytes),
    ...proof.map(hexToBytes),
  ];
  if (nextKeyCommitment && String(nextKeyCommitment).toLowerCase() !== `0x${'00'.repeat(32)}`) {
    allParts.push(hexToBytes(pad(nextKeyCommitment, { size: 32 })));
  }

  return toHex(concat(allParts));
}


/** Addressed, independently masked Keccak W-OTS+ chains used by the deployed v3 validators. */
export function saltedWotsChain(input, publicSeed, leafIndex, chainIndex, start, count) {
  if (![leafIndex,chainIndex,start,count].every(Number.isInteger) || leafIndex < 0 || leafIndex >= 64 || chainIndex < 0 || chainIndex >= 67 || start < 0 || count < 0 || start + count > 15) throw new Error('Invalid W-OTS+ chain address.');
  if (!/^0x[0-9a-f]{64}$/i.test(publicSeed || '') || /^0x0+$/.test(publicSeed)) throw new Error('Invalid W-OTS+ public seed.');
  let value = input;
  for (let step=start;step<start+count;step++) {
    const address=(BigInt(leafIndex)<<96n)|(BigInt(chainIndex)<<64n)|(BigInt(step)<<32n);
    const prf = mask => keccak256(encodeAbiParameters([{type:'uint256'},{type:'bytes32'},{type:'bytes32'}],[3n,publicSeed,toHex(address|BigInt(mask),{size:32})]));
    const key=prf(0), mask=prf(1);
    value=keccak256(encodeAbiParameters([{type:'uint256'},{type:'bytes32'},{type:'bytes32'}],[0n,key,toHex(BigInt(value)^BigInt(mask),{size:32})]));
  }
  return value;
}
