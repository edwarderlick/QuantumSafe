/** AES-GCM seed encryption. Passphrase → PBKDF2-SHA-256 → AES-256-GCM. */

export const BACKUP_TYPE = 'quantumsafe-wots-backup';
export const BACKUP_VERSION = 2;
const CIPHER_VERSION = 1;
export const DEFAULT_PBKDF2_ITERATIONS = 600000;
export const MIN_PBKDF2_ITERATIONS = 100000;
export const MAX_PBKDF2_ITERATIONS = 2000000;
export const MIN_PASSPHRASE_LENGTH = 10;
export const MAX_PASSPHRASE_HINT_LENGTH = 120;

export function sanitizePassphraseHint(value) {
  if (value == null) return '';
  return String(value)
    .replace(/[\r\n\t]+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, MAX_PASSPHRASE_HINT_LENGTH);
}

export function peekBackupPassphraseHint(raw) {
  if (!raw) return '';
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return '';
    }
  }
  if (!parsed || typeof parsed !== 'object') return '';
  return sanitizePassphraseHint(parsed.passphraseHint || '');
}

function bytesToB64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s);
}

function b64ToBytes(b64) {
  const s = atob(String(b64 || ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function getSubtle() {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    const err = new Error('This browser cannot encrypt keys (Web Crypto is missing).');
    err.code = 'NO_WEB_CRYPTO';
    throw err;
  }
  return subtle;
}

export function assertPassphrase(passphrase) {
  const p = String(passphrase || '');
  if (p.length < MIN_PASSPHRASE_LENGTH) {
    const err = new Error(
      `Choose a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters. You will need it to send and to restore a backup.`
    );
    err.code = 'WEAK_PASSPHRASE';
    throw err;
  }
  return p;
}

export async function deriveAesKey(passphrase, saltBytes, iterations = DEFAULT_PBKDF2_ITERATIONS) {
  const subtle = getSubtle();
  const base = await subtle.importKey(
    'raw',
    new TextEncoder().encode(String(passphrase)),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: Number(iterations) || DEFAULT_PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptBytes(plainBytes, passphrase, { iterations = DEFAULT_PBKDF2_ITERATIONS } = {}) {
  const p = assertPassphrase(passphrase);
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(p, salt, iterations);
  const ct = await getSubtle().encrypt({ name: 'AES-GCM', iv }, key, plainBytes);
  return {
    v: CIPHER_VERSION,
    kdf: 'pbkdf2',
    hash: 'SHA-256',
    iter: Number(iterations) || DEFAULT_PBKDF2_ITERATIONS,
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    ct: bytesToB64(ct),
  };
}

export async function decryptBytes(blob, passphrase) {
  if (!blob || typeof blob !== 'object' || !blob.ct || !blob.salt || !blob.iv) {
    const err = new Error('This backup file is not a Quantum Safe key backup.');
    err.code = 'BAD_BACKUP';
    throw err;
  }
  const iterations = blob.iter ?? DEFAULT_PBKDF2_ITERATIONS;
  if (!Number.isSafeInteger(iterations) || iterations < MIN_PBKDF2_ITERATIONS || iterations > MAX_PBKDF2_ITERATIONS) {
    const err = new Error('This backup uses an unsupported encryption work factor.');
    err.code = 'BAD_BACKUP';
    throw err;
  }
  try {
    const key = await deriveAesKey(passphrase, b64ToBytes(blob.salt), iterations);
    const pt = await getSubtle().decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(blob.iv) },
      key,
      b64ToBytes(blob.ct)
    );
    return new Uint8Array(pt);
  } catch (cause) {
    if (cause?.code === 'BAD_BACKUP' || cause?.code === 'WEAK_PASSPHRASE') throw cause;
    const err = new Error('That passphrase does not match this key backup.');
    err.code = 'WRONG_PASSPHRASE';
    err.cause = cause;
    throw err;
  }
}

export function seedHexToBytes(seedHex) {
  const h = String(seedHex || '').replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(h)) {
    const err = new Error('Winternitz OTS seed is not 32 bytes.');
    err.code = 'BAD_SEED';
    throw err;
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function seedBytesToHex(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (arr.length !== 32) {
    const err = new Error('Winternitz OTS seed is not 32 bytes.');
    err.code = 'BAD_SEED';
    throw err;
  }
  let h = '0x';
  for (let i = 0; i < 32; i++) h += arr[i].toString(16).padStart(2, '0');
  return h;
}

export function randomSeedHex() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return seedBytesToHex(bytes);
}

export async function encryptSeedHex(seedHex, passphrase, opts) {
  return encryptBytes(seedHexToBytes(seedHex), passphrase, opts);
}

export async function decryptSeedHex(blob, passphrase) {
  return seedBytesToHex(await decryptBytes(blob, passphrase));
}

export function makeBackupDocument({
  account,
  chainId,
  batches,
  spentLeaves = [],
  addressBook,
  customTokens,
  walletExtrasEnc,
  passphraseHint,
  mlDsaKeys = [],
} = {}) {
  const doc = {
    type: BACKUP_TYPE,
    v: BACKUP_VERSION,
    account: String(account || '').toLowerCase(),
    chainId: Number(chainId),
    createdAt: Date.now(),
    batches: batches || [],
    spentLeaves: Array.isArray(spentLeaves) ? spentLeaves : [],
  };
  const hint = sanitizePassphraseHint(passphraseHint);
  if (mlDsaKeys.length) doc.mlDsaKeys = mlDsaKeys;
  if (hint) doc.passphraseHint = hint;
  if (walletExtrasEnc) doc.walletExtrasEnc = walletExtrasEnc;
  if (Array.isArray(addressBook)) doc.addressBook = addressBook;
  if (customTokens && typeof customTokens === 'object') doc.customTokens = customTokens;
  return doc;
}

export function parseBackupDocument(raw) {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch (cause) {
      const err = new Error('This file is not a valid Quantum Safe backup.');
      err.code = 'BAD_BACKUP';
      err.cause = cause;
      throw err;
    }
  }
  if (!parsed || parsed.type !== BACKUP_TYPE || !Array.isArray(parsed.batches) || (parsed.mlDsaKeys != null && (!Array.isArray(parsed.mlDsaKeys) || parsed.mlDsaKeys.length>256)) || (!parsed.batches.length && !parsed.mlDsaKeys?.length)) {
    const err = new Error('This file is not a Quantum Safe Winternitz OTS backup.');
    err.code = 'BAD_BACKUP';
    throw err;
  }
  return parsed;
}

export async function verifyBackupPassphrase(doc, passphrase) {
  if (!doc.batches?.length && doc.mlDsaKeys?.length) {
    const {validateMlDsaRecord} = await import('./mlDsaVault.js');
    for (const record of doc.mlDsaKeys) await validateMlDsaRecord(record,passphrase);
    return true;
  }
  const first = doc.batches.find((b) => b?.enc);
  if (!first?.enc) {
    const err = new Error('This backup has no encrypted key inside.');
    err.code = 'BAD_BACKUP';
    throw err;
  }
  await decryptSeedHex(first.enc, passphrase);
  return true;
}
