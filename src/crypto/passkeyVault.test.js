import assert from 'node:assert/strict';
import { beforeEach, afterEach, describe, it } from 'node:test';
import { enrollPasskey, unlockWithPasskey, passkeySupport, readPasskeyEntry, removePasskey, setPasskeyStorage, wrapPassphrase, unwrapPassphrase, derivePasskeyKey } from './passkeyVault.js';
import { setSeedStorage, readEncryptedBlob, writeEncryptedBlob } from './seedStore.js';
import { changeWotsPassphrase, createRandomEncryptedSeed, lockWotsSession, unlockWotsSession } from './seedSession.js';

class MemoryStorage {
  map = new Map();
  getItem(k) { return this.map.get(k) ?? null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
const scope = { account: `0x${'11'.repeat(20)}`, chainId: 9000 };
const PASS = 'correct horse battery';
const PRF = new Uint8Array(32).fill(71);
const credentialId = new Uint8Array([1, 2, 3]).buffer;
const original = Object.fromEntries(['navigator', 'PublicKeyCredential'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
let store, createOptions, getOptions;
function mockBrowser({ enabled = true, results = true, onGet } = {}) {
  Object.defineProperty(globalThis, 'PublicKeyCredential', { configurable: true, value: class {} });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { credentials: {
    create: async (options) => { createOptions = options; return { rawId: credentialId, getClientExtensionResults: () => ({ prf: { enabled } }) }; },
    get: async (options) => {
      getOptions = options;
      await onGet?.();
      return { rawId: credentialId, getClientExtensionResults: () => ({ prf: results ? { results: { first: new Uint8Array(PRF).buffer } } : {} }) };
    },
  } } });
}
async function seed() {
  await createRandomEncryptedSeed({ accountAddress: scope.account, chainId: scope.chainId, batchNumber: 1, passphrase: PASS, iterations: 100000 });
}
const enroll = () => enrollPasskey({ ...scope, passphrase: PASS });

describe('passkey PRF vault wrapping', () => {
  beforeEach(() => { store = new MemoryStorage(); setPasskeyStorage(store); setSeedStorage(store); lockWotsSession(); mockBrowser(); });
  afterEach(() => {
    lockWotsSession(); setPasskeyStorage(null); setSeedStorage(null);
    for (const [key, descriptor] of Object.entries(original)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  });
  it('round-trips a passphrase through HKDF-SHA256 and AES-256-GCM', async () => {
    const blob = await wrapPassphrase(PASS, PRF, 'vault-context');
    assert.equal(await unwrapPassphrase(blob, PRF, 'vault-context'), PASS);
    const key = await derivePasskeyKey(PRF, new Uint8Array(32), 'vault-context');
    assert.equal(key.extractable, false);
    assert.equal(key.algorithm.length, 256);
  });
  it('generates fresh HKDF salt and AES-GCM IV for each wrapper', async () => {
    const first = await wrapPassphrase(PASS, PRF, 'vault');
    const second = await wrapPassphrase(PASS, PRF, 'vault');
    assert.notEqual(first.hkdfSalt, second.hkdfSalt); assert.notEqual(first.iv, second.iv); assert.notEqual(first.ct, second.ct);
  });
  it('rejects a wrong PRF key, modified ciphertext and wrong vault context', async () => {
    const blob = await wrapPassphrase(PASS, PRF, 'vault');
    await assert.rejects(unwrapPassphrase(blob, new Uint8Array(32).fill(72), 'vault'));
    await assert.rejects(unwrapPassphrase(blob, PRF, 'other vault'));
    await assert.rejects(unwrapPassphrase({ ...blob, ct: btoa('tampered') }, PRF, 'vault'));
    await assert.rejects(derivePasskeyKey(new Uint8Array(16), new Uint8Array(32), 'vault'));
  });
  it('returns an inline fallback for unsupported browsers without writing storage', async () => {
    Object.defineProperty(globalThis, 'PublicKeyCredential', { configurable: true, value: undefined });
    assert.equal(passkeySupport().supported, false);
    const result = await enroll();
    assert.equal(result.supported, false); assert.match(result.message, /passphrase/);
    assert.equal(store.length, 0);
  });
  it('does not enroll an authenticator without prf.enabled', async () => {
    await seed(); mockBrowser({ enabled: false });
    assert.equal((await enroll()).supported, false);
    assert.equal(readPasskeyEntry(scope), null);
  });
  it('returns a clean fallback when credential creation reports NotSupportedError', async () => {
    await seed();
    navigator.credentials.create = async () => { throw new DOMException('PRF unavailable', 'NotSupportedError'); };
    const result = await enroll();
    assert.equal(result.supported, false);
    assert.match(result.message, /passphrase/);
    assert.equal(readPasskeyEntry(scope), null);
  });
  it('does not enroll when authentication cannot return PRF results', async () => {
    await seed(); mockBrowser({ results: false });
    assert.equal((await enroll()).supported, false);
    assert.equal(readPasskeyEntry(scope), null);
  });
  it('enrolls and unlocks using a tested credential without persisting plaintext or PRF bytes', async () => {
    await seed();
    assert.equal((await enroll()).enrolled, true);
    const entry = readPasskeyEntry(scope);
    assert.ok(entry.ct); assert.ok(entry.credentialId); assert.ok(entry.prfSalt);
    const stored = JSON.stringify([...store.map.values()]);
    assert.equal(stored.includes(PASS), false);
    assert.equal(stored.includes(btoa(String.fromCharCode(...PRF))), false);
    assert.equal(await unlockWithPasskey(scope), PASS);
    assert.equal(createOptions.publicKey.authenticatorSelection.userVerification, 'required');
    assert.equal(getOptions.publicKey.userVerification, 'required');
    assert.equal(getOptions.publicKey.allowCredentials.length, 1);
    assert.equal(getOptions.publicKey.extensions.prf.eval.first.length, 32);
    assert.equal(createOptions.publicKey.challenge.length, 32);
  });
  it('checks the master passphrase before creating a credential', async () => {
    await seed(); createOptions = null;
    await assert.rejects(enrollPasskey({ ...scope, passphrase: 'wrong passphrase' }), /passphrase/);
    assert.equal(createOptions, null); assert.equal(readPasskeyEntry(scope), null);
  });
  it('keeps account and network wrappers separate', async () => {
    await seed(); await enroll();
    assert.equal(readPasskeyEntry({ ...scope, chainId: 9001 }), null);
    assert.equal(readPasskeyEntry({ ...scope, account: `0x${'22'.repeat(20)}` }), null);
  });
  it('removes only the local wrapper and retains the encrypted seed', async () => {
    await seed(); await enroll(); removePasskey(scope);
    assert.equal(readPasskeyEntry(scope), null);
    assert.ok(readEncryptedBlob(scope.account, 1, scope.chainId));
  });
  it('invalidates enrolled wrappers automatically on changeWotsPassphrase', async () => {
    await seed(); await enroll();
    await changeWotsPassphrase({ candidateIds: [scope.account], chainId: scope.chainId, currentPassphrase: PASS, newPassphrase: 'a new master passphrase', iterations: 100000 });
    assert.equal(readPasskeyEntry(scope), null);
    assert.equal([...store.map.keys()].some((k) => k.startsWith('quantumsafe_passkey_')), false);
    lockWotsSession();
    await unlockWotsSession({ candidateIds: [scope.account], chainId: scope.chainId, passphrase: 'a new master passphrase' });
  });
  it('retains the passkey when an incorrect current passphrase prevents a change', async () => {
    await seed(); await enroll();
    await assert.rejects(changeWotsPassphrase({ candidateIds: [scope.account], chainId: scope.chainId, currentPassphrase: 'wrong passphrase', newPassphrase: 'a new master passphrase', iterations: 100000 }));
    assert.equal(await unlockWithPasskey(scope), PASS);
  });
  it('invalidates a wrapper when the bound encrypted vault changes', async () => {
    await seed(); await enroll();
    writeEncryptedBlob(scope.account, 1, scope.chainId, { ...readEncryptedBlob(scope.account, 1, scope.chainId), ct: 'changed' });
    assert.equal(readPasskeyEntry(scope), null);
  });
  it('refuses to save an enrollment if the vault changes during its prompts', async () => {
    await seed(); mockBrowser({ onGet: () => writeEncryptedBlob(scope.account, 1, scope.chainId, { ...readEncryptedBlob(scope.account, 1, scope.chainId), ct: 'changed' }) });
    await assert.rejects(enroll(), /vault changed/);
    assert.equal(readPasskeyEntry(scope), null);
  });
  it('rejects a vault change while checking the master passphrase', async () => {
    await seed(); createOptions = null;
    const decrypt = crypto.subtle.decrypt;
    crypto.subtle.decrypt = async function (...args) {
      const plain = await decrypt.apply(this, args);
      writeEncryptedBlob(scope.account, 1, scope.chainId, { ...readEncryptedBlob(scope.account, 1, scope.chainId), ct: 'changed' });
      return plain;
    };
    try { await assert.rejects(enroll(), /vault changed/); }
    finally { crypto.subtle.decrypt = decrypt; }
    assert.equal(createOptions, null);
    assert.equal(readPasskeyEntry(scope), null);
  });
  it('requires actual PRF results during unlock while keeping passphrase fallback', async () => {
    await seed(); await enroll(); mockBrowser({ results: false });
    await assert.rejects(unlockWithPasskey(scope), /passphrase/);
    assert.ok(readPasskeyEntry(scope));
  });
});
