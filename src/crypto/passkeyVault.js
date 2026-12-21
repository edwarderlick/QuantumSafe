import { decryptSeedHex } from './seedVault.js';
import { keccak256, toBytes } from 'viem';
import { listWotsBatches, readEncryptedBlob } from './seedStore.js';

const PREFIX = 'quantumsafe_passkey_v1_';
let storageOverride = null;
export const setPasskeyStorage = (value) => { storageOverride = value; };
const storage = () => storageOverride || globalThis.localStorage;
const scopeKey = ({ chainId, account }) => `${PREFIX}${Number(chainId)}_${String(account).toLowerCase()}`;
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const b64 = (v) => btoa(String.fromCharCode(...new Uint8Array(v)));
const bytes = (v) => Uint8Array.from(atob(v), (c) => c.charCodeAt(0));
const unsupported = () => ({ supported: false, message: 'Passkey PRF unlock is unavailable in this browser or authenticator. Use your vault passphrase.' });

export function passkeySupport() {
  return typeof globalThis.PublicKeyCredential === 'function' && !!globalThis.navigator?.credentials?.create &&
    !!globalThis.navigator?.credentials?.get && !!globalThis.crypto?.subtle && globalThis.isSecureContext !== false
    ? { supported: true, message: '' } : unsupported();
}

function binding(seedId, batchNumber, chainId) {
  const blob = readEncryptedBlob(seedId, batchNumber, chainId);
  return blob ? keccak256(toBytes(JSON.stringify(blob))) : null;
}

export function readPasskeyEntry(scope) {
  try {
    const entry = JSON.parse(storage()?.getItem(scopeKey(scope)) || 'null');
    if (!entry) return null;
    if (entry.v !== 1 || !entry.credentialId || !entry.prfSalt || !entry.hkdfSalt || !entry.iv || !entry.ct ||
        entry.binding !== binding(entry.seedId, entry.batchNumber, scope.chainId)) {
      removePasskey(scope);
      return null;
    }
    return entry;
  } catch { return null; }
}

export function removePasskey(scope) { storage()?.removeItem(scopeKey(scope)); }
export function invalidatePasskeys({ candidateIds = [], chainId }) {
  for (const account of candidateIds) removePasskey({ account, chainId });
}

// Keys are non-extractable; raw PRF output never leaves this in-memory operation.
export async function derivePasskeyKey(prf, salt, context) {
  if (new Uint8Array(prf).length !== 32) throw new Error('The authenticator did not return a 32-byte PRF result.');
  const base = await crypto.subtle.importKey('raw', prf, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: toBytes(`QuantumSafe:passkey:v1:${context}`) },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function wrapPassphrase(passphrase, prf, context) {
  const salt = random(32), iv = random(12);
  const key = await derivePasskeyKey(prf, salt, context);
  const plain = new TextEncoder().encode(passphrase);
  try {
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: toBytes(context) }, key, plain);
    return { hkdfSalt: b64(salt), iv: b64(iv), ct: b64(ct) };
  } finally { plain.fill(0); }
}

export async function unwrapPassphrase(blob, prf, context) {
  const key = await derivePasskeyKey(prf, bytes(blob.hkdfSalt), context);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(blob.iv), additionalData: toBytes(context) }, key, bytes(blob.ct)));
  try { return new TextDecoder().decode(plain); } finally { plain.fill(0); }
}

async function evaluate(credentialId, salt) {
  const credential = await navigator.credentials.get({ publicKey: {
    challenge: random(32), allowCredentials: [{ type: 'public-key', id: bytes(credentialId) }],
    userVerification: 'required', timeout: 60000, extensions: { prf: { eval: { first: salt } } },
  } });
  if (!credential || b64(credential.rawId) !== credentialId) throw new Error('The selected passkey does not match this vault.');
  // enabled is a registration-only output. Authentication must return results.
  return credential.getClientExtensionResults()?.prf?.results?.first || null;
}

export async function enrollPasskey({ account, chainId, candidateIds = [account], passphrase }) {
  if (!passkeySupport().supported) return unsupported();
  if (!passphrase) throw new Error('Unlock the vault with your master passphrase first.');
  const slot = listWotsBatches(candidateIds, undefined, chainId).find((b) => b.encrypted);
  if (!slot) throw new Error('No encrypted vault is available for this account.');
  const vaultBinding = binding(slot.seedId, slot.batchNumber, chainId);
  await decryptSeedHex(readEncryptedBlob(slot.seedId, slot.batchNumber, chainId), passphrase);
  if (vaultBinding !== binding(slot.seedId, slot.batchNumber, chainId)) throw new Error('The vault changed during enrollment. Enable passkey unlock again.');
  const scope = { account, chainId };
  const prfSalt = random(32);
  let credential;
  try { credential = await navigator.credentials.create({ publicKey: {
    challenge: random(32), rp: { name: 'QuantumSafe' },
    user: { id: random(32), name: `${account}@${chainId}`, displayName: 'QuantumSafe local vault' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    attestation: 'none', timeout: 60000, extensions: { prf: { eval: { first: prfSalt } } },
  } }); } catch (error) {
    if (error.name === 'NotSupportedError') return unsupported();
    throw error;
  }
  if (!credential || credential.getClientExtensionResults()?.prf?.enabled !== true) return unsupported();
  const credentialId = b64(credential.rawId);
  // Always authenticate once before saving, including when create returns PRF
  // bytes: enrollment must prove that later get() can recover the wrapping key.
  let output;
  try { output = await evaluate(credentialId, prfSalt); }
  catch (error) {
    if (error.name === 'NotSupportedError') return unsupported();
    throw error;
  }
  if (!output) return unsupported();
  const prf = new Uint8Array(output);
  const context = `${scopeKey(scope)}:${credentialId}:${vaultBinding}`;
  try {
    const wrapped = await wrapPassphrase(passphrase, prf, context);
    if (vaultBinding !== binding(slot.seedId, slot.batchNumber, chainId)) throw new Error('The vault changed during enrollment. Enable passkey unlock again.');
    const entry = { v: 1, credentialId, prfSalt: b64(prfSalt), seedId: slot.seedId, batchNumber: slot.batchNumber, binding: vaultBinding, ...wrapped };
    storage().setItem(scopeKey(scope), JSON.stringify(entry));
    return { supported: true, enrolled: true };
  } finally { prf.fill(0); }
}

export async function unlockWithPasskey(scope) {
  if (!passkeySupport().supported) throw new Error(unsupported().message);
  const entry = readPasskeyEntry(scope);
  if (!entry) throw new Error('No current passkey wrapper exists for this vault. Use your passphrase and enroll again.');
  const output = await evaluate(entry.credentialId, bytes(entry.prfSalt));
  if (!output) throw new Error(unsupported().message);
  const prf = new Uint8Array(output);
  try {
    const passphrase = await unwrapPassphrase(entry, prf, `${scopeKey(scope)}:${entry.credentialId}:${entry.binding}`);
    if (readPasskeyEntry(scope)?.ct !== entry.ct) throw new Error('The vault changed while unlocking. Use your passphrase.');
    return passphrase;
  } catch { throw new Error('Passkey unlock could not open this vault. Use your master passphrase.'); }
  finally { prf.fill(0); }
}
