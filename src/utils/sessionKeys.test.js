import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { recoverAddress } from 'viem';
import { supportsSessionKeys } from './v2Account.js';
import {
  SESSION_MAGIC, ZERO_ADDRESS, MAX_SESSION_DURATION, computeSessionDigest,
  encodeSessionSignature, decodeSessionSignature, normalizeSessionKey, sessionEligibility,
  validateSessionPolicy, sessionStorageKey, setSessionKeyStorage, createLocalSessionKey,
  listLocalSessionKeys, clearLocalSessionKey, signSessionUserOp,
} from './sessionKeys.js';

const account = '0x1111111111111111111111111111111111111111';
const otherAccount = '0x2222222222222222222222222222222222222222';
const recipient = '0x3333333333333333333333333333333333333333';
const keyAddress = '0x4444444444444444444444444444444444444444';
const hash = `0x${'ab'.repeat(32)}`;
const sig = `0x${'11'.repeat(64)}1b`;
const session = { active: true, validAfter: 100, validUntil: 200, maxPerTx: 10n, maxTotal: 30n, spent: 5n, gasReserved: 2n, allowedTarget: ZERO_ADDRESS, hasPrivateKey: true };
const check = (overrides = {}, args = {}) => sessionEligibility({ session: { ...session, ...overrides }, account, recipient, value: 10n, now: 150, ...args });
function memoryStorage() {
  const map = new Map();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}
afterEach(() => setSessionKeyStorage(undefined, undefined));

describe('session signature format and domain', () => {
  it('matches QSSK + key + 65-byte ECDSA exactly', () => {
    const encoded = encodeSessionSignature(keyAddress, sig);
    assert.equal(encoded.length, 2 + 89 * 2);
    assert.equal(encoded, SESSION_MAGIC + keyAddress.slice(2) + sig.slice(2));
    assert.deepEqual(decodeSessionSignature(encoded), { keyAddress, ecdsaSignature: sig });
  });
  it('cannot collide in length with any existing primary signature format', () => {
    for (const length of [65, 2144, 2304, 2336, 2369, 2401]) {
      assert.throws(() => decodeSessionSignature(`0x${'00'.repeat(length)}`));
    }
  });
  it('rejects truncation, padding, wrong magic, odd length, and nonhex', () => {
    const encoded = encodeSessionSignature(keyAddress, sig);
    for (const bad of ['0x', encoded.slice(0, -2), encoded + '00', encoded + '0', encoded.replace(SESSION_MAGIC, '0x00000000'), '0xzz']) assert.throws(() => decodeSessionSignature(bad));
  });
  it('rejects zero keys, bad addresses and malformed ECDSA payloads', () => {
    for (const badKey of [ZERO_ADDRESS, 'bad', '0x']) assert.throws(() => encodeSessionSignature(badKey, sig));
    for (const badSig of ['0x', sig.slice(0, -2), sig + '00', sig.replace('11', 'zz')]) assert.throws(() => encodeSessionSignature(keyAddress, badSig));
  });
  it('binds chain, account and UserOperation hash independently', () => {
    const base = computeSessionDigest({ chainId: 19480, account, userOpHash: hash });
    assert.notEqual(base, computeSessionDigest({ chainId: 1, account, userOpHash: hash }));
    assert.notEqual(base, computeSessionDigest({ chainId: 19480, account: otherAccount, userOpHash: hash }));
    assert.notEqual(base, computeSessionDigest({ chainId: 19480, account, userOpHash: `0x${'cd'.repeat(32)}` }));
    assert.notEqual(base, hash);
  });
});

describe('session eligibility and policy', () => {
  it('accepts an active native transfer at the per-tx boundary', () => assert.equal(check().eligible, true));
  it('enforces both inclusive time boundaries and rejects outside them', () => {
    assert.equal(check({}, { now: 100 }).eligible, true);
    assert.equal(check({}, { now: 200 }).eligible, true);
    assert.equal(check({}, { now: 99 }).eligible, false);
    assert.equal(check({}, { now: 201 }).eligible, false);
  });
  it('rejects revoked, missing, unreadable and locally unavailable keys', () => {
    for (const override of [{ active: false }, { readError: true }, { hasPrivateKey: false }, { validUntil: 0 }]) assert.equal(check(override).eligible, false);
    assert.equal(sessionEligibility().eligible, false);
  });
  it('enforces cumulative spend and conservatively reserved gas', () => {
    assert.equal(check({ spent: 18n }).eligible, true); // 18 + 2 + 10 = 30.
    assert.equal(check({ spent: 19n }).eligible, false);
    assert.equal(check({ spent: 17n }, { gasCost: 1n }).eligible, true);
    assert.equal(check({ spent: 17n }, { gasCost: 2n }).eligible, false);
  });
  it('rejects per-tx overflow and invalid amount arithmetic', () => {
    for (const value of [11n, -1n, 'bad']) assert.equal(check({}, { value }).eligible, false);
    assert.equal(check({ spent: -1n }).eligible, false);
    assert.equal(check({ maxPerTx: 0n }).eligible, false);
    assert.equal(check({ maxPerTx: 40n }).eligible, false);
  });
  it('enforces the recipient scope and rejects self-calls and token sends', () => {
    assert.equal(check({ allowedTarget: recipient }).eligible, true);
    assert.equal(check({ allowedTarget: otherAccount }).eligible, false);
    assert.equal(check({}, { recipient: account }).eligible, false);
    assert.equal(check({}, { recipient: 'invalid' }).eligible, false);
    assert.equal(check({}, { isNative: false }).eligible, false);
  });
  it('validates max duration, positive caps and optional recipient', () => {
    const policy = { validAfter: 100, validUntil: 200, maxPerTx: 10n, maxTotal: 30n, allowedTarget: ZERO_ADDRESS };
    assert.equal(validateSessionPolicy(policy, account, 100).maxTotal, 30n);
    assert.equal(validateSessionPolicy({ ...policy, validUntil: 100 + MAX_SESSION_DURATION }, account, 100).validUntil, 100 + MAX_SESSION_DURATION);
    for (const update of [{ validUntil: 100 }, { validUntil: 99 }, { validUntil: 100 + MAX_SESSION_DURATION + 1 }, { maxPerTx: 0n }, { maxPerTx: 31n }, { maxTotal: 0n }, { maxTotal: 2n ** 256n }, { allowedTarget: account }, { allowedTarget: 'bad' }]) assert.throws(() => validateSessionPolicy({ ...policy, ...update }, account, 100));
  });
  it('normalizes the Solidity struct tuple and gas reservation without precision loss', () => {
    const result = normalizeSessionKey([true, 100n, 200n, 10n, 2n ** 200n, 5n, recipient], 3n);
    assert.equal(result.maxTotal, 2n ** 200n);
    assert.equal(result.gasReserved, 3n);
    assert.equal(result.allowedTarget, recipient);
    assert.equal(normalizeSessionKey(null).active, false);
  });
});

describe('session storage and v1 coexistence', () => {
  it('scopes public metadata and tab secrets to both chain and account', () => {
    const metadata = memoryStorage(), secrets = memoryStorage();
    setSessionKeyStorage(metadata, secrets);
    const created = createLocalSessionKey(19480, account);
    assert.equal(listLocalSessionKeys(19480, account)[0].keyAddress, created.keyAddress);
    assert.equal(listLocalSessionKeys(1, account).length, 0);
    assert.equal(listLocalSessionKeys(19480, otherAccount).length, 0);
    assert.equal(sessionStorageKey(19480, account.toUpperCase().replace('0X', '0x')), sessionStorageKey(19480, account));
    const durable = JSON.parse(metadata.getItem(sessionStorageKey(19480, account)))[0];
    assert.deepEqual(Object.keys(durable).sort(), ['createdAt', 'keyAddress']);
    assert.equal(Object.keys(created).includes('privateKey'), false);
  });
  it('signs with the local session key over the contract domain', async () => {
    setSessionKeyStorage(memoryStorage(), memoryStorage());
    const key = createLocalSessionKey(19480, account);
    const encoded = await signSessionUserOp({ chainId: 19480, account, keyAddress: key.keyAddress, userOpHash: hash });
    const { ecdsaSignature } = decodeSessionSignature(encoded);
    assert.equal(await recoverAddress({ hash: computeSessionDigest({ chainId: 19480, account, userOpHash: hash }), signature: ecdsaSignature }), key.keyAddress);
    await assert.rejects(signSessionUserOp({ chainId: 1, account, keyAddress: key.keyAddress, userOpHash: hash }), /no longer has/);
    await assert.rejects(signSessionUserOp({ chainId: 19480, account: otherAccount, keyAddress: key.keyAddress, userOpHash: hash }), /no longer has/);
  });
  it('clears only the scoped secret and retains a public entry for on-chain revocation', async () => {
    setSessionKeyStorage(memoryStorage(), memoryStorage());
    const a = createLocalSessionKey(19480, account), b = createLocalSessionKey(1, account);
    clearLocalSessionKey(19480, account, a.keyAddress);
    assert.equal(listLocalSessionKeys(19480, account)[0].hasPrivateKey, false);
    assert.equal(listLocalSessionKeys(1, account)[0].keyAddress, b.keyAddress);
    assert.equal(listLocalSessionKeys(1, account)[0].hasPrivateKey, true);
    await assert.rejects(signSessionUserOp({ chainId: 19480, account, keyAddress: a.keyAddress, userOpHash: hash }), /no longer has/);
  });
  it('treats a closed tab as unavailable while retaining public metadata', () => {
    const metadata = memoryStorage();
    setSessionKeyStorage(metadata, memoryStorage());
    createLocalSessionKey(19480, account);
    setSessionKeyStorage(metadata, memoryStorage());
    assert.equal(listLocalSessionKeys(19480, account)[0].hasPrivateKey, false);
  });
  it('fails closed for unavailable storage, corrupt metadata and invalid scope', () => {
    const metadata = memoryStorage();
    setSessionKeyStorage(metadata, memoryStorage());
    metadata.setItem(sessionStorageKey(19480, account), '{broken');
    assert.deepEqual(listLocalSessionKeys(19480, account), []);
    assert.equal(sessionStorageKey(-1, account), '');
    assert.equal(sessionStorageKey(19480, 'bad'), '');
    setSessionKeyStorage({ getItem: () => null, setItem: () => { throw new Error('quota'); } }, memoryStorage());
    assert.throws(() => createLocalSessionKey(19480, account), /quota/);
  });
  it('requires both v2 version and the explicit session capability', () => {
    for (const version of ['', null, '1.0.0', '1.9.9']) assert.equal(supportsSessionKeys(version, 1), false);
    assert.equal(supportsSessionKeys('2.0.0-quantum-safe', undefined), false);
    assert.equal(supportsSessionKeys('2.0.0-quantum-safe', 0), false);
    assert.equal(supportsSessionKeys('2.0.0-quantum-safe', 1n), true);
  });
});
