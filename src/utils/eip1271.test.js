import assert from 'node:assert/strict';
import { beforeEach, afterEach, describe, it } from 'node:test';
import { hashMessage, recoverAddress, keccak256, toBytes } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { assertMessageSignature, hashEip1271Message, isEip1271Valid, messageSpendId, signAndSpendMessageLeaf } from './eip1271.js';
import { applySpentLeavesRecords, collectSpentLeaves, readSpentMap, selectLeafIndex, setSpentLeafStorage } from './spentLeaves.js';

class MemoryStorage {
  map = new Map();
  getItem(k) { return this.map.get(k) ?? null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}
const account = `0x${'11'.repeat(20)}`, validator = `0x${'22'.repeat(20)}`;
const spend = { account, validator, chainId: 9000, epoch: 1, leafIndex: 2, batchNumber: 1 };

describe('EIP-1271 messages', () => {
  beforeEach(() => setSpentLeafStorage(new MemoryStorage()));
  afterEach(() => setSpentLeafStorage(null));
  it('hashes text, empty messages and Unicode with EIP-191', () => {
    for (const message of ['', 'hello', 'QuantumSafe 🔐', '0xabcd']) assert.equal(hashEip1271Message(message), hashMessage(message));
    assert.notEqual(hashEip1271Message('hello'), keccak256(toBytes('hello')));
  });
  it('accepts only the exact EIP-1271 magic value', () => {
    assert.equal(isEip1271Valid('0x1626ba7e'), true);
    for (const value of ['0xffffffff', '0x1626ba7e00', '0x', null, true]) assert.equal(isEip1271Valid(value), false);
  });
  it('validates complete signature hex before an RPC call', () => {
    assert.equal(assertMessageSignature('0xaabb'), '0xaabb');
    for (const value of ['', '0x', '0xa', '0xgg', null]) assert.throws(() => assertMessageSignature(value));
  });
  it('rejects a tampered message or ECDSA signature over the displayed digest', async () => {
    const owner = privateKeyToAccount(`0x${'31'.repeat(32)}`);
    const signature = await owner.signMessage({ message: 'hello' });
    const verify = async (message, sig) => {
      try { return (await recoverAddress({ hash: hashEip1271Message(message), signature: sig })) === owner.address ? '0x1626ba7e' : '0xffffffff'; }
      catch { return '0xffffffff'; }
    };
    assert.equal(isEip1271Valid(await verify('hello', signature)), true);
    assert.equal(isEip1271Valid(await verify('hellO', signature)), false);
    const tampered = `0x${signature[2] === '0' ? '1' : '0'}${signature.slice(3)}`;
    assert.equal(isEip1271Valid(await verify('hello', tampered)), false);
  });
  for (const mode of ['pq', 'hybrid']) it(`persists ${mode} message spend before revealing a signature`, async () => {
    const hash = hashEip1271Message('hello');
    const signature = await signAndSpendMessageLeaf({ hash, spend, sign: () => {
      const record = readSpentMap(9000, account, validator, 1)['2'];
      assert.equal(record.purpose, 'eip1271');
      assert.equal(record.userOpHash, messageSpendId(hash));
      return mode === 'pq' ? '0x1234' : '0xabcd';
    } });
    assert.ok(signature.startsWith('0x'));
    assert.equal(selectLeafIndex({ onChainUsed: [], spentByIndex: readSpentMap(9000, account, validator, 1), userOpHash: messageSpendId(hash) }).reused, false);
    await assert.rejects(signAndSpendMessageLeaf({ hash, spend, sign: () => { throw new Error('must not sign'); } }), /already spent/);
  });
  it('keeps a leaf spent when signature generation fails', async () => {
    await assert.rejects(signAndSpendMessageLeaf({ hash: hashEip1271Message('hello'), spend, sign: () => { throw new Error('sign failed'); } }), /sign failed/);
    assert.equal(readSpentMap(9000, account, validator, 1)['2'].purpose, 'eip1271');
  });
  it('does not reveal a signature if ledger persistence fails', async () => {
    setSpentLeafStorage({ getItem: () => null, setItem: () => { throw new Error('storage full'); } });
    let signed = false;
    await assert.rejects(signAndSpendMessageLeaf({ hash: hashEip1271Message('hello'), spend, sign: () => { signed = true; } }));
    assert.equal(signed, false);
  });
  it('preserves message purpose across backup export and merge', async () => {
    await signAndSpendMessageLeaf({ hash: hashEip1271Message('hello'), spend, sign: () => '0x1234' });
    const records = collectSpentLeaves({ chainId: 9000, ids: [account] });
    setSpentLeafStorage(new MemoryStorage());
    applySpentLeavesRecords(records);
    const restored = readSpentMap(9000, account, validator, 1);
    assert.equal(restored['2'].purpose, 'eip1271');
    assert.notEqual(selectLeafIndex({ onChainUsed: [], spentByIndex: restored }).leafIndex, 2);
  });
});
