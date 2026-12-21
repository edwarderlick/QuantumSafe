import { concatHex, encodeAbiParameters, getAddress, isAddress, keccak256, size, sliceHex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

export const SESSION_MAGIC = '0x5153534b';
export const SESSION_DOMAIN = 'QUANTUMSAFE_SESSION_V1';
export const MAX_SESSION_DURATION = 30 * 86400;
export const ZERO_ADDRESS = `0x${'00'.repeat(20)}`;
const PREFIX = 'quantumsafe_session_keys_v1';
let metadataOverride;
let secretsOverride;

export function setSessionKeyStorage(metadata, secrets) {
  metadataOverride = metadata;
  secretsOverride = secrets;
}
const metadataStore = () => metadataOverride ?? (typeof localStorage === 'undefined' ? null : localStorage);
const secretStore = () => secretsOverride ?? (typeof sessionStorage === 'undefined' ? null : sessionStorage);
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export function sessionStorageKey(chainId, account) {
  if (!Number.isSafeInteger(Number(chainId)) || Number(chainId) <= 0 || !isAddress(account || '', { strict: false })) return '';
  return `${PREFIX}_${Number(chainId)}_${account.toLowerCase()}`;
}

function secretKey(chainId, account, key) {
  const scope = sessionStorageKey(chainId, account);
  if (!scope || !isAddress(key || '', { strict: false })) throw new Error('Session key scope is invalid.');
  return `${scope}_${key.toLowerCase()}`;
}

export function listLocalSessionKeys(chainId, account) {
  const scope = sessionStorageKey(chainId, account);
  if (!scope) return [];
  try {
    const rows = JSON.parse(metadataStore()?.getItem(scope) || '[]');
    if (!Array.isArray(rows)) return [];
    return rows.filter((r) => isAddress(r?.keyAddress || '', { strict: false })).map((r) => ({
      keyAddress: getAddress(r.keyAddress), createdAt: Number(r.createdAt) || 0,
      hasPrivateKey: !!secretStore()?.getItem(secretKey(chainId, account, r.keyAddress)),
    }));
  } catch { return []; }
}

// Only public metadata is durable. The spending secret lives in this tab's
// sessionStorage, disappears on tab close, and is never part of the PQ backup.
export function createLocalSessionKey(chainId, account) {
  const scope = sessionStorageKey(chainId, account);
  const metadata = metadataStore();
  const secrets = secretStore();
  if (!scope || !metadata || !secrets) throw new Error('Browser session storage is unavailable.');
  const privateKey = generatePrivateKey();
  const keyAddress = privateKeyToAccount(privateKey).address;
  const entry = { keyAddress, createdAt: Date.now() };
  const key = secretKey(chainId, account, keyAddress);
  try {
    secrets.setItem(key, privateKey);
    if (secrets.getItem(key) !== privateKey) throw new Error('Session secret could not be saved.');
    const rows = listLocalSessionKeys(chainId, account).map(({ keyAddress, createdAt }) => ({ keyAddress, createdAt }));
    metadata.setItem(scope, JSON.stringify([...rows, entry]));
  } catch (error) {
    secrets.removeItem(key);
    throw error;
  }
  return { ...entry, hasPrivateKey: true };
}

export function clearLocalSessionKey(chainId, account, keyAddress) {
  const scope = sessionStorageKey(chainId, account);
  if (!scope) throw new Error('Session key scope is invalid.');
  secretStore()?.removeItem(secretKey(chainId, account, keyAddress));
  // Retain public metadata so an active on-chain grant can still be revoked.
}

export function normalizeSessionKey(raw, gasReserved = 0n) {
  const names = ['active', 'validAfter', 'validUntil', 'maxPerTx', 'maxTotal', 'spent', 'allowedTarget'];
  const value = (name) => Array.isArray(raw) ? raw[names.indexOf(name)] : raw?.[name];
  return {
    active: value('active') === true,
    validAfter: Number(value('validAfter') || 0), validUntil: Number(value('validUntil') || 0),
    maxPerTx: BigInt(value('maxPerTx') || 0), maxTotal: BigInt(value('maxTotal') || 0),
    spent: BigInt(value('spent') || 0), allowedTarget: value('allowedTarget') || ZERO_ADDRESS,
    gasReserved: BigInt(gasReserved || 0),
  };
}

export function sessionEligibility({ session, account, recipient, value, now = Math.floor(Date.now() / 1000), isNative = true, gasCost = 0n } = {}) {
  const no = (reason) => ({ eligible: false, reason });
  if (!isNative) return no('Session keys support native transfers only.');
  if (!session?.active || session.readError) return no('This session is inactive or unavailable.');
  if (session.hasPrivateKey === false) return no('The session secret is not present in this tab.');
  if (!Number.isSafeInteger(Number(session.validAfter)) || !Number.isSafeInteger(Number(session.validUntil)) || Number(session.validUntil) <= Number(session.validAfter)) return no('Invalid session time window.');
  if (now < session.validAfter) return no('This session has not started yet.');
  if (now > session.validUntil) return no('This session has expired.');
  if (!isAddress(recipient || '', { strict: false }) || same(account, recipient)) return no('Choose a non-self recipient.');
  if (!same(session.allowedTarget || ZERO_ADDRESS, ZERO_ADDRESS) && !same(recipient, session.allowedTarget)) return no('This recipient is outside the session scope.');
  try {
    const amount = BigInt(value);
    const fees = BigInt(gasCost);
    const maxPerTx = BigInt(session.maxPerTx), total = BigInt(session.maxTotal), spent = BigInt(session.spent);
    const reserved = BigInt(session.gasReserved || 0);
    if (amount < 0n || fees < 0n || spent < 0n || reserved < 0n || maxPerTx <= 0n || maxPerTx > total || total <= 0n) return no('Invalid session limits or transfer amount.');
    if (amount > maxPerTx) return no('The transfer exceeds the per-transaction limit.');
    if (spent + reserved + amount + fees > total) return no('The transfer and reserved fees exceed the remaining total limit.');
  } catch { return no('Invalid session amount.'); }
  return { eligible: true, reason: '' };
}

// Visibility is independent of the amount/recipient entered in the Send form.
export function activeSpendingKeys(keys = [], now = Math.floor(Date.now() / 1000)) {
  return keys.filter((key) => key.active && key.hasPrivateKey && !key.readError &&
    Number.isSafeInteger(key.validAfter) && Number.isSafeInteger(key.validUntil) &&
    key.validUntil > key.validAfter && now >= key.validAfter && now <= key.validUntil);
}

export function validateSessionPolicy({ validAfter, validUntil, maxPerTx, maxTotal, allowedTarget = ZERO_ADDRESS }, account, now = Math.floor(Date.now() / 1000)) {
  const after = Number(validAfter), until = Number(validUntil);
  if (!Number.isSafeInteger(after) || after < 0 || !Number.isSafeInteger(until) || until <= after || until <= now || until - after > MAX_SESSION_DURATION || until > now + MAX_SESSION_DURATION) throw new Error('Choose a session duration of up to 30 days.');
  const perTx = BigInt(maxPerTx), total = BigInt(maxTotal);
  if (perTx <= 0n || total <= 0n || perTx > total || total >= 2n ** 256n) throw new Error('Limits must be positive uint256 amounts; per-transfer limit cannot exceed the total.');
  if (!isAddress(allowedTarget, { strict: false }) || same(account, allowedTarget)) throw new Error('Choose a non-self recipient, or leave it empty for any recipient.');
  return { validAfter: after, validUntil: until, maxPerTx: perTx, maxTotal: total, allowedTarget: getAddress(allowedTarget) };
}

export function computeSessionDigest({ chainId, account, userOpHash }) {
  return keccak256(encodeAbiParameters([{ type: 'string' }, { type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }], [SESSION_DOMAIN, BigInt(chainId), account, userOpHash]));
}

export function encodeSessionSignature(keyAddress, ecdsaSignature) {
  if (!isAddress(keyAddress || '', { strict: false }) || same(keyAddress, ZERO_ADDRESS)) throw new Error('Invalid session key address.');
  if (typeof ecdsaSignature !== 'string' || !/^0x[0-9a-f]{130}$/i.test(ecdsaSignature)) throw new Error('Expected a 65-byte session ECDSA signature.');
  return concatHex([SESSION_MAGIC, keyAddress, ecdsaSignature]);
}

export function decodeSessionSignature(signature) {
  if (typeof signature !== 'string' || !/^0x(?:[0-9a-f]{2})*$/i.test(signature) || size(signature) !== 89 || sliceHex(signature, 0, 4).toLowerCase() !== SESSION_MAGIC) throw new Error('Invalid session signature format.');
  const keyAddress = getAddress(sliceHex(signature, 4, 24));
  const ecdsaSignature = sliceHex(signature, 24);
  encodeSessionSignature(keyAddress, ecdsaSignature);
  return { keyAddress, ecdsaSignature };
}

export async function signSessionUserOp({ chainId, account, keyAddress, userOpHash }) {
  const secret = secretStore()?.getItem(secretKey(chainId, account, keyAddress));
  if (!secret) throw new Error('This tab no longer has the session secret. Create a new session or use your primary validator.');
  const signer = privateKeyToAccount(secret);
  if (!same(signer.address, keyAddress)) throw new Error('The local session secret does not match this key.');
  const signature = await signer.sign({ hash: computeSessionDigest({ chainId, account, userOpHash }) });
  return encodeSessionSignature(keyAddress, signature);
}
