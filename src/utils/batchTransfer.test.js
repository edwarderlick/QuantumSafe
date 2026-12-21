import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData, encodeAbiParameters, encodeFunctionResult, getAddress, parseEther } from 'viem';
import { QuantumSafeAccountABI } from '../contracts/abis.js';
import { ERC20_ABI } from './tokens.js';
import { mergeActivity, recordActivity, loadActivity, activityTitle } from './activityLog.js';
import { setPendingUserOpStorage, writePendingUserOp, readPendingUserOp, describePendingUserOp, deserializeUserOp } from './pendingUserOp.js';
import {
  normalizeBatchRows, aggregateBatchTotals, validateBatchBalances, pqBatchSavings,
  encodeBatchTransfer, decodeBatchTransfer, batchMetadata, preflightBatchTransfer, verifyMinedBatchTokens, BATCH_ACCOUNT_ABI,
} from './batchTransfer.js';

const addr = (n) => getAddress(`0x${n.toString(16).padStart(40, '0')}`);
const account = addr(100), ep = addr(101), a = addr(201), b = addr(202), c = addr(203);
const token = { address: addr(300), decimals: 6, symbol: 'USD' };
const options = { tokens: [token], accountAddress: account, nativeSymbol: 'QMS' };
const row = (recipient = a, amount = '0.1', assetId = 'native') => ({ recipient, amount, assetId });
const normalize = (rows = [row(a), row(b)]) => normalizeBatchRows(rows, options);
const word = (n) => encodeAbiParameters([{ type: 'uint256' }], [n]);

describe('batch rows, totals and encoding', () => {
  it('accepts 2 through 10 rows and rejects empty, single and oversized batches', () => {
    assert.equal(normalize().length, 2);
    assert.equal(normalize(Array.from({ length: 10 }, (_, i) => row(addr(i + 1)))).length, 10);
    for (const rows of [[], [row()], Array.from({ length: 11 }, () => row())]) assert.throws(() => normalize(rows), /2 to 10/);
  });
  it('rejects malformed, zero and self recipient addresses', () => {
    for (const recipient of ['', 'bad', '0x123', addr(0), account]) assert.throws(() => normalize([row(recipient), row(b)]), /address/);
  });
  it('rejects zero, negative, non-finite, exponent and over-precision amounts', () => {
    for (const amount of ['0', '0.0', '-1', 'NaN', 'Infinity', '1e3', '.', '0.0000000000000000001']) assert.throws(() => normalize([row(a, amount), row(b)]));
    assert.throws(() => normalize([row(a, '0.0000001', token.address), row(b)]), /precision/);
  });
  it('rejects unknown assets and preserves exact uint256 precision', () => {
    assert.throws(() => normalize([row(a, '1', addr(500)), row(b)]), /saved token/);
    const amount = '9007199254740993';
    assert.equal(normalize([row(a, amount), row(b)])[0].amountWei, BigInt(amount) * 10n ** 18n);
    assert.throws(() => normalize([row(a, (2n ** 256n).toString()), row(b)]), /uint256/);
  });
  it('aggregates per asset, including repeated recipients and token rows', () => {
    const legs = normalize([row(a, '0.1'), row(b, '0.2'), row(a, '1.25', token.address), row(c, '2.75', token.address)]);
    const totals = aggregateBatchTotals(legs);
    assert.equal(totals.length, 2);
    assert.equal(totals[0].amountWei, parseEther('0.3'));
    assert.equal(totals[0].amount, '0.3');
    assert.equal(totals[1].amountWei, 4000000n);
    assert.equal(totals[1].amount, '4');
  });
  it('keeps two tokens with the same symbol separate', () => {
    const second = { ...token, address: addr(301) };
    const legs = normalizeBatchRows([row(a, '1', token.address), row(b, '2', second.address)], { ...options, tokens: [token, second] });
    assert.equal(aggregateBatchTotals(legs).length, 2);
  });
  it('rejects aggregate native and token amounts above balances', () => {
    const native = normalize([row(a, '0.2'), row(b, '0.2')]);
    assert.throws(() => validateBatchBalances(native, { nativeBalance: parseEther('0.3'), sponsored: true }), /combined/);
    const tokens = normalize([row(a, '6', token.address), row(b, '6', token.address)]);
    assert.throws(() => validateBatchBalances(tokens, { tokenBalances: { [token.address.toLowerCase()]: 10000000n }, sponsored: true }), /combined/);
  });
  it('reserves native gas once for the combined batch', () => {
    const legs = normalize();
    assert.equal(validateBatchBalances(legs, { nativeBalance: parseEther('0.201'), gasReserve: parseEther('0.001') }), true);
    assert.throws(() => validateBatchBalances(legs, { nativeBalance: parseEther('0.2'), gasReserve: 1n }), /gas/);
    assert.equal(validateBatchBalances(legs, { nativeBalance: parseEther('0.2'), gasReserve: 1n, sponsored: true }), true);
  });
  it('encodes mixed native and ERC-20 legs with the unchanged account ABI', () => {
    const legs = normalize([row(a, '0.1'), row(b, '2.5', token.address)]);
    const plan = encodeBatchTransfer(legs);
    const decoded = decodeFunctionData({ abi: QuantumSafeAccountABI, data: plan.callData });
    assert.equal(decoded.functionName, 'executeBatch');
    assert.deepEqual(decoded.args[0], [a, token.address]);
    assert.deepEqual(decoded.args[1], [parseEther('0.1'), 0n]);
    assert.equal(decoded.args[2][0], '0x');
    const transfer = decodeFunctionData({ abi: ERC20_ABI, data: decoded.args[2][1] });
    assert.equal(transfer.functionName, 'transfer');
    assert.deepEqual(transfer.args, [b, 2500000n]);
    assert.equal(decodeBatchTransfer(plan.callData).transfers[1].amountWei, 2500000n);
  });
  it('uses one PQ leaf for both PQ and Hybrid and saves N minus 1', () => {
    for (const mode of ['pq', 'hybrid']) assert.deepEqual(pqBatchSavings(10, mode), { leavesUsed: 1, leavesSaved: 9 });
    assert.deepEqual(pqBatchSavings(2, 'ecdsa'), { leavesUsed: 0, leavesSaved: 0 });
    assert.throws(() => pqBatchSavings(1, 'pq'));
  });
});

function simulationClient(legs, { falseReturn = false, malformedReturn = false, noReturn = false, noMovement = false, recipientFee = false, revert = false } = {}) {
  const actual = new Map();
  const id = (t, a) => `${t.toLowerCase()}:${a.toLowerCase()}`;
  for (const leg of legs.filter((leg) => leg.tokenAddress)) actual.set(id(leg.tokenAddress, account), 100000000000n);
  const counts = [];
  return {
    counts,
    async readContract({ address: t, args: [owner] }) { return actual.get(id(t, owner)) || 0n; },
    async call({ account: caller, to, data }) {
      assert.equal(caller, ep);
      assert.equal(to, account);
      if (revert) throw new Error('recipient reverted');
      const { args: [targets, values, datas] } = decodeFunctionData({ abi: BATCH_ACCOUNT_ABI, data });
      counts.push(targets.length);
      const state = new Map(actual); // Every eth_call starts from the same real state.
      const results = targets.map((target, i) => {
        if (datas[i] === '0x') return '0x';
        const call = decodeFunctionData({ abi: ERC20_ABI, data: datas[i] });
        if (call.functionName === 'balanceOf') return word(state.get(id(target, call.args[0])) || 0n);
        assert.equal(call.functionName, 'transfer'); assert.equal(values[i], 0n);
        const [recipient, amount] = call.args;
        if (!noMovement && !falseReturn) {
          state.set(id(target, account), (state.get(id(target, account)) || 0n) - amount);
          state.set(id(target, recipient), (state.get(id(target, recipient)) || 0n) + amount - (recipientFee ? 1n : 0n));
        }
        return falseReturn ? word(0n) : malformedReturn ? word(2n) : noReturn ? '0x' : word(1n);
      });
      return { data: encodeFunctionResult({ abi: BATCH_ACCOUNT_ABI, functionName: 'executeBatch', result: results }) };
    },
  };
}

describe('batch preflight before signing', () => {
  const legs = normalize([row(a, '1', token.address), row(b, '2', token.address), row(c, '0.1')]);
  const callData = encodeBatchTransfer(legs).callData;
  const run = (client, data = callData) => preflightBatchTransfer({ client, accountAddress: account, entryPoint: ep, callData: data });
  it('simulates ordered calls and validates cumulative sender and recipient token movements', async () => {
    const client = simulationClient(legs);
    const result = await run(client);
    assert.equal(result.checks.length, 3);
    assert.deepEqual(client.counts, [6]);
    assert.equal(result.checks.find((check) => check.address === account).delta, -3000000n);
  });
  it('supports no-return tokens when their balance movements are correct', async () => {
    assert.equal((await run(simulationClient(legs, { noReturn: true }))).checks.length, 3);
  });
  it('rejects false and malformed token return values', async () => {
    for (const flags of [{ falseReturn: true }, { malformedReturn: true }]) await assert.rejects(run(simulationClient(legs, flags)), /returned false or malformed/);
  });
  it('rejects tokens returning true without moving balances and fee-on-transfer shortfalls', async () => {
    for (const flags of [{ noMovement: true }, { recipientFee: true }]) await assert.rejects(run(simulationClient(legs, flags)), /balance movements/);
  });
  it('propagates a reverting sub-call before any signature work', async () => {
    let signed = false;
    await assert.rejects(async () => { await run(simulationClient(legs, { revert: true })); signed = true; }, /recipient reverted/);
    assert.equal(signed, false);
  });
  it('checks native-only batches without appending token reads', async () => {
    const native = normalize(); const client = simulationClient(native);
    assert.equal((await run(client, encodeBatchTransfer(native).callData)).checks.length, 0);
    assert.deepEqual(client.counts, [2]);
  });
  it('chunks balance checks within the new 20-call contract limit', async () => {
    const tokens = Array.from({ length: 10 }, (_, i) => ({ ...token, address: addr(300 + i) }));
    const ten = normalizeBatchRows(tokens.map((t, i) => row(addr(200 + i), '1', t.address)), { ...options, tokens });
    const client = simulationClient(ten);
    assert.equal((await run(client, encodeBatchTransfer(ten).callData)).checks.length, 20);
    assert.deepEqual(client.counts, [20, 20]);
  });
  it('marks mined token movements unverified on mismatched balances or RPC failure', async () => {
    const checks = [{ tokenAddress: token.address, address: a, before: 1n, delta: 2n }];
    assert.equal(await verifyMinedBatchTokens({ readContract: async () => 3n }, checks, 100n), true);
    assert.equal(await verifyMinedBatchTokens({ readContract: async () => 1n }, checks, 100n), false);
    assert.equal(await verifyMinedBatchTokens({ readContract: async () => { throw new Error('offline'); } }, checks, 100n), false);
  });
});

describe('batch pending retries and History', () => {
  it('keeps JSON-safe recipients, totals and exact signed calldata in a pending UserOp', () => {
    const map = new Map(); setPendingUserOpStorage({ getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) });
    try {
      const legs = normalize(); const batch = batchMetadata(legs); const callData = encodeBatchTransfer(legs).callData;
      writePendingUserOp({ userOp: { sender: account, nonce: 1n, callData, signature: '0xabcd' }, chainId: 19480, account, entryPoint: ep, action: 'batch send', batch });
      const saved = readPendingUserOp(19480, account);
      assert.deepEqual(saved.batch, batch);
      assert.deepEqual(describePendingUserOp(saved).batch, batch);
      assert.equal(deserializeUserOp(saved.userOp).callData, callData);
      assert.equal(deserializeUserOp(saved.userOp).signature, '0xabcd');
    } finally { setPendingUserOpStorage(null); }
  });
  it('records one batch entry and retains its details when merging on-chain UserOp logs', () => {
    const previous = globalThis.localStorage; const map = new Map();
    globalThis.localStorage = { getItem: (k) => map.get(k) || null, setItem: (k, v) => map.set(k, v) };
    try {
      const batch = batchMetadata(normalize());
      const item = recordActivity({ owner: a, account, chainId: 19480, txHash: '0xabcd', type: 'batch', batch });
      assert.equal(loadActivity(a, account, 19480).length, 1);
      const merged = mergeActivity([item], [{ id: item.id, type: 'userop', source: 'chain', txHash: item.txHash, actualGasUsed: 100 }]);
      assert.equal(merged[0].type, 'batch'); assert.deepEqual(merged[0].batch, batch);
      assert.equal(activityTitle(merged[0]), 'Batch send to 2 recipients');
    } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
  });
});
