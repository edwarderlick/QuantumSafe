import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';
import { bytesToHex, concatHex, hexToBytes, keccak256, size } from 'viem';
import { expandPublicKey } from './vendor/zknox/utils_mldsa.js';

export const MLDSA_PUBLIC_KEY_BYTES = 1312;
export const MLDSA_SIGNATURE_BYTES = 2420;
export const MLDSA_EXPANDED_KEY_BYTES = 20544;
export const usesMlDsa = mode => mode === 'mldsa' || mode === 'hybrid-mldsa';
export const mlDsaVerificationGas = mode => mode === 'hybrid-mldsa' ? 1600000n : 1500000n;

export function generateMlDsaKey() { return ml_dsa44.keygen(); }

// Empty FIPS 204 context: the v3 account's two distinct domain tags supply
// chain/account/EntryPoint separation. Never prefix the digest with EIP-191 here.
export function signMlDsa(digest, secretKey) {
  const message = typeof digest === 'string' ? hexToBytes(digest) : digest;
  if (message.length !== 32) throw new Error('Expected a 32-byte account signing hash.');
  return bytesToHex(ml_dsa44.sign(message, secretKey));
}

export function verifyMlDsa(signature, digest, publicKey) {
  try { return ml_dsa44.verify(hexToBytes(signature), hexToBytes(digest), publicKey); }
  catch { return false; }
}

// Serialization adapter only. All public-key expansion/NTT/SHAKE mathematics
// comes unchanged from the MIT-licensed ZKNox files next to this module.
export function expandMlDsaPublicKey(publicKey) {
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== MLDSA_PUBLIC_KEY_BYTES) throw new Error('Invalid ML-DSA-44 public key.');
  const { tr, t1Hat, aHat } = expandPublicKey(publicKey);
  const words = [...t1Hat.flat(), ...aHat.flat(2)];
  const expanded = bytesToHex(tr) + words.map(word => word.toString(16).padStart(64, '0')).join('');
  if (size(expanded) !== MLDSA_EXPANDED_KEY_BYTES) throw new Error('Invalid expanded ML-DSA key.');
  return expanded;
}

export function mlDsaKeyHash(publicKey) { return keccak256(expandMlDsaPublicKey(publicKey)); }

export function encodeHybridMlDsaSignature(ownerSignature, pqSignature) {
  if (size(ownerSignature) !== 65 || size(pqSignature) !== MLDSA_SIGNATURE_BYTES) throw new Error('Invalid Hybrid ML-DSA signature length.');
  return concatHex([ownerSignature, pqSignature]);
}
