import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decodeAbiParameters, keccak256 } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { getContractAddresses, getPreviousGenerationByEntryPoint, QMS_CHAIN_ID } from '../contracts/addresses.js';
import { comparePqState } from './pqState.js';
import { normalizePendingValidatorSwitch, verifyInitDataMatchesHash } from './v2Account.js';
import { getNextSetupPath, getNextSetupIndex } from './walletGates.js';
import { serializeUserOp, deserializeUserOp } from './pendingUserOp.js';
import { markLeafSpent, readSpentMap, setSpentLeafStorage } from './spentLeaves.js';
import {
  encodeHybridSignature, decodeHybridSignature, detectValidatorMode,
  hybridAvailable, usesWots, validatorSwitchConfig, validatorLabel, signHybridOwner,
} from './hybridValidator.js';

const addresses = {
  ecdsaValidator: '0x1111111111111111111111111111111111111111',
  hashBasedValidator: '0x2222222222222222222222222222222222222222',
  hybridValidator: '0x3333333333333333333333333333333333333333',
};
const owner = '0x4444444444444444444444444444444444444444';
const root = `0x${'ab'.repeat(32)}`;
const ecdsa = `0x${'11'.repeat(64)}1b`;
const wots = `0x${'00'.repeat(31)}07${'22'.repeat(2272)}`;

describe('Hybrid validator format and compatibility', () => {
  it('encodes the exact Solidity prefix and round trips a Merkle signature', () => {
    const sig = encodeHybridSignature(ecdsa, wots);
    assert.equal((sig.length - 2) / 2, 2369);
    assert.equal(sig, ecdsa + wots.slice(2));
    assert.deepEqual(decodeHybridSignature(sig), { ecdsaSig: ecdsa, wotsSig: wots });
  });
  it('round trips atomic next-root rotation without changing bytes', () => {
    const rotating = wots + root.slice(2);
    const sig = encodeHybridSignature(ecdsa, rotating);
    assert.equal((sig.length - 2) / 2, 2401);
    assert.equal(decodeHybridSignature(sig).wotsSig, rotating);
  });
  it('rejects short, long, odd-length and nonhex ECDSA signatures', () => {
    for (const bad of ['0x', ecdsa.slice(0, -2), ecdsa + '00', ecdsa + '0', ecdsa.replace('11', 'zz')]) {
      assert.throws(() => encodeHybridSignature(bad, wots));
    }
  });
  it('rejects single-key WOTS, truncation, padding and partial rotation', () => {
    for (const length of [0, 2144, 2303, 2305, 2335, 2337]) {
      assert.throws(() => encodeHybridSignature(ecdsa, `0x${'00'.repeat(length)}`));
    }
    assert.throws(() => decodeHybridSignature(encodeHybridSignature(ecdsa, wots) + '00'));
    assert.throws(() => decodeHybridSignature('0xzz'));
  });
  it('rejects leaf index 16 and overflowing uint256', () => {
    for (const index of ['00'.repeat(31) + '10', 'ff'.repeat(32)]) {
      assert.throws(() => encodeHybridSignature(ecdsa, `0x${index}${wots.slice(66)}`));
    }
  });
  it('detects all three configured modes case insensitively', () => {
    for (const [key, expected] of [['ecdsaValidator', 'ecdsa'], ['hashBasedValidator', 'pq'], ['hybridValidator', 'hybrid']]) {
      assert.equal(detectValidatorMode(addresses[key], addresses), expected);
    }
    assert.equal(detectValidatorMode(owner, addresses), 'unknown');
    assert.equal(detectValidatorMode(null, addresses), 'unknown');
  });
  it('disables null, missing, malformed and zero Hybrid addresses', () => {
    for (const value of [null, undefined, '', 'invalid', `0x${'00'.repeat(20)}`]) {
      const config = { ...addresses, hybridValidator: value };
      assert.equal(hybridAvailable(config), false);
      assert.equal(detectValidatorMode(addresses.ecdsaValidator, config), 'ecdsa');
      assert.equal(detectValidatorMode(addresses.hashBasedValidator, config), 'pq');
      assert.throws(() => validatorSwitchConfig('hybrid', config, owner, root), /v2 deploy/);
    }
  });
  it('keeps retired QMS v1 validators while enabling Hybrid on the active v2 deployment', () => {
    const retired = getPreviousGenerationByEntryPoint('0x4DC22AdFc2DCe434025218DEB14C88C01821C7a7', QMS_CHAIN_ID);
    assert.equal(retired.hybridValidator, null);
    assert.equal(retired.entryPoint, '0x4DC22AdFc2DCe434025218DEB14C88C01821C7a7');
    assert.equal(retired.ecdsaValidator, '0x0f7a6FFdcb91a37bE61FE82a0915F9D9B066EBAD');
    assert.equal(retired.hashBasedValidator, '0x8A7f64a8f3a9D78B06f1359bf1Bc43504FFB4Ad9');
    assert.equal(hybridAvailable(retired), false);
    const live = getContractAddresses(QMS_CHAIN_ID);
    assert.equal(hybridAvailable(live), true);
    assert.equal(detectValidatorMode(live.hybridValidator, live), 'hybrid');
  });
  it('encodes Hybrid init as exactly owner plus Merkle root', () => {
    const config = validatorSwitchConfig('hybrid', addresses, owner, root);
    assert.equal(config.address, addresses.hybridValidator);
    assert.equal((config.initData.length - 2) / 2, 64);
    assert.deepEqual(decodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], config.initData), [owner, root]);
    assert.equal(verifyInitDataMatchesHash(config.initData, keccak256(config.initData)), true);
  });
  it('preserves the existing ECDSA and PQ init formats', () => {
    for (const mode of ['ecdsa', 'pq']) {
      const config = validatorSwitchConfig(mode, addresses, owner, root);
      assert.equal((config.initData.length - 2) / 2, 32);
      assert.equal(config.address, mode === 'pq' ? addresses.hashBasedValidator : addresses.ecdsaValidator);
    }
    assert.throws(() => validatorSwitchConfig('invalid', addresses, owner, root));
  });
  it('identifies Hybrid in a v2 timelocked proposal', () => {
    const pending = normalizePendingValidatorSwitch([addresses.hybridValidator, root, 123n], addresses);
    assert.equal(pending.targetScheme, 'hybrid');
    assert.equal(pending.executeAfter, 123);
    assert.equal(normalizePendingValidatorSwitch([addresses.hybridValidator, root, 123n], { ...addresses, hybridValidator: null }).targetScheme, 'unknown');
  });
  it('applies WOTS ledger checks to Hybrid, and labels both factors', () => {
    assert.equal(usesWots('hybrid'), true);
    assert.equal(usesWots('pq'), true);
    assert.equal(usesWots('ecdsa'), false);
    assert.equal(validatorLabel('hybrid'), 'Hybrid (ECDSA + WOTS)');
    assert.equal(comparePqState({ onChain: { mode: 'hybrid', merkleRoot: root }, local: { ledgerDamaged: true } }).code, 'incomplete-ledger');
    assert.equal(comparePqState({ onChain: { mode: 'hybrid', merkleRoot: root }, local: {} }).code, 'missing-seed');
  });
  it('completes wallet approval and verifies EIP-191 before local WOTS signing', async () => {
    const account = privateKeyToAccount(`0x${'01'.repeat(32)}`);
    const order = [];
    const signature = await signHybridOwner({
      ownerAddress: account.address,
      registeredOwner: account.address,
      userOpHash: root,
      actionName: 'send',
      onBeforeEcdsaSign: async (action) => { assert.equal(action, 'send'); order.push('explain'); },
      walletClient: { signMessage: async (args) => { order.push('wallet'); return account.signMessage(args); } },
    });
    order.push('wots');
    assert.deepEqual(order, ['explain', 'wallet', 'wots']);
    assert.equal(decodeHybridSignature(encodeHybridSignature(signature, wots)).ecdsaSig, signature);
  });
  it('rejects a connected owner mismatch before prompting or exposing a leaf', async () => {
    let prompted = false;
    await assert.rejects(signHybridOwner({
      ownerAddress: owner, registeredOwner: addresses.ecdsaValidator, userOpHash: root,
      walletClient: { signMessage: async () => { prompted = true; } },
    }), /registered Hybrid ECDSA owner/);
    assert.equal(prompted, false);
  });
  it('propagates canceled wallet approval before any WOTS work', async () => {
    const canceled = Object.assign(new Error('User rejected'), { code: 4001 });
    let revealed = false;
    await assert.rejects(async () => {
      await signHybridOwner({
        ownerAddress: owner, registeredOwner: owner, userOpHash: root,
        walletClient: { signMessage: async () => { throw canceled; } },
      });
      revealed = true;
    }, (error) => error === canceled);
    assert.equal(revealed, false);
  });
  it('rejects a wallet returning a signature from another account', async () => {
    const wrong = privateKeyToAccount(`0x${'02'.repeat(32)}`);
    await assert.rejects(signHybridOwner({
      ownerAddress: owner, registeredOwner: owner, userOpHash: root,
      walletClient: { signMessage: (args) => wrong.signMessage(args) },
    }), /does not match the registered owner/);
  });
  it('treats Hybrid as completed security setup with sends available', () => {
    const state = { isConnected: true, isAccountDeployed: true, activeValidator: 'hybrid' };
    assert.equal(getNextSetupPath(state), '/send-transfer');
    assert.equal(getNextSetupIndex(state), 4);
    assert.equal(getNextSetupPath({ ...state, activeValidator: 'ecdsa' }), '/validator-switch');
  });
  it('preserves the entire combined signature in pending retries and the validator-scoped ledger', () => {
    const signature = encodeHybridSignature(ecdsa, wots);
    const op = { sender: owner, nonce: 9n, signature };
    assert.equal(deserializeUserOp(JSON.parse(JSON.stringify(serializeUserOp(op)))).signature, signature);
    const data = new Map();
    setSpentLeafStorage({ getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) });
    try {
      markLeafSpent({ chainId: QMS_CHAIN_ID, account: owner, validator: addresses.hybridValidator, epoch: 1, leafIndex: 7, userOpHash: root, signature });
      assert.equal(readSpentMap(QMS_CHAIN_ID, owner, addresses.hybridValidator, 1)[7].signature, signature);
      assert.deepEqual(readSpentMap(QMS_CHAIN_ID, owner, addresses.hashBasedValidator, 1), {});
      assert.deepEqual(readSpentMap(QMS_CHAIN_ID, owner, addresses.hybridValidator, 2), {});
    } finally {
      setSpentLeafStorage(null);
    }
  });
});
