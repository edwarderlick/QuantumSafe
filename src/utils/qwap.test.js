import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { decodeFunctionData, encodeAbiParameters, encodeFunctionData, encodeFunctionResult, parseEther } from 'viem';
import { QWAP, QWAP_TOKENS, QWAP_ROUTER_ABI, QWAP_APPROVAL_ABI, WQMS_ABI, isQwapSupportedChain, quoteQwapSwap, qwapMinOut, buildQwapSwapCalls, fetchQwapUsdPrices } from './qwap.js';
import { encodeAccountCalls, decodeAccountCalls, normalizeAccountCalls, preflightAccountCalls } from './accountCalls.js';
import { QuantumSafeAccountABI, EntryPointABI } from '../contracts/abis.js';
import { decodeNativeActivity, decodeUserOpActivity, enrichChainUserOps } from './chainActivity.js';
import { activityStats, ACTIVITY_TYPES } from './activityLog.js';
import { addCustomToken, listWalletTokens, listCustomTokens, setTokenStorage } from './tokens.js';
import { guardAppPath } from './walletGates.js';
import { setPendingUserOpStorage, writePendingUserOp, readPendingUserOp, deserializeUserOp } from './pendingUserOp.js';

const account = '0x1111111111111111111111111111111111111111';
const recipient = '0x2222222222222222222222222222222222222222';
const entryPoint = '0x3333333333333333333333333333333333333333';
const usdt = QWAP_TOKENS.find((token) => token.symbol === 'USDT');
const btc = QWAP_TOKENS.find((token) => token.symbol === 'WBTC');
const plan = (changes = {}) => buildQwapSwapCalls({ smartAccountAddress: account, tokenIn: QWAP.usdc, tokenOut: 'native', amountInWei: 1000000n, amountOutMin: parseEther('0.1'), path: [QWAP.usdc, QWAP.wqms], nowSeconds: 100, ...changes });
const routingClient = { readContract: async ({ args: [amount, path] }) => path.map((_, index) => index === 0 ? amount : index === path.length - 1 ? amount * (path.length === 3 ? 25n : 20n) : amount * 2n) };
class MemoryStorage {
  map = new Map();
  getItem(key) { return this.map.get(key) ?? null; }
  setItem(key, value) { this.map.set(key, String(value)); }
  removeItem(key) { this.map.delete(key); }
}

describe('QWAP quotes and routing', () => {
  it('is enabled only on QMS and blocks unsupported routes before RPC reads', async () => {
    assert.equal(isQwapSupportedChain(19480), true);
    assert.equal(isQwapSupportedChain('19480'), true);
    for (const chainId of [1, 84532, 421614]) {
      assert.equal(isQwapSupportedChain(chainId), false);
      await assert.rejects(quoteQwapSwap({ client: routingClient, chainId, tokenIn: 'native', tokenOut: QWAP.usdc, amountInWei: 1n }), /QMS Testnet only/);
      assert.throws(() => plan({ chainId }), /QMS Testnet only/);
    }
  });
  it('quotes wrapping and unwrapping at 1:1 with zero fee and no RPC', async () => {
    const client = { readContract() { throw Error('must not read RPC'); } };
    for (const [tokenIn, tokenOut, mode] of [['native', QWAP.wqms, 'wrap'], [QWAP.wqms, 'native', 'unwrap']]) {
      const quote = await quoteQwapSwap({ client, tokenIn, tokenOut, amountInWei: parseEther('2') });
      assert.equal(quote.mode, mode); assert.equal(quote.amountOutWei, parseEther('2'));
      assert.equal(quote.amountOutMin, quote.amountOutWei); assert.equal(quote.rate, 1); assert.equal(quote.feeBps, 0);
    }
  });
  it('chooses the best 2-hop quote and applies integer slippage rounding', async () => {
    const quote = await quoteQwapSwap({ client: routingClient, tokenIn: usdt.address, tokenOut: btc.address, amountInWei: 1000000n });
    assert.deepEqual(quote.path, [usdt.address, QWAP.wqms, btc.address]);
    assert.equal(quote.amountOutWei, 25000000n); assert.equal(quote.amountOutMin, 24750000n);
    assert.equal(quote.rate, 0.25); assert.equal(quote.priceImpact, 0);
    assert.equal(qwapMinOut(101n, 50), 100n);
    assert.equal(qwapMinOut(10000n, 1000), 9000n);
  });
  it('uses the direct route when it beats the bridge and survives one missing pool', async () => {
    for (const bridge of ['lower', 'missing']) {
      const client = { readContract: async ({ args: [amount, path] }) => {
        if (path.length === 3 && bridge === 'missing') throw Error('no pair');
        return path.map((_, index) => index === 0 ? amount : amount * (path.length === 2 ? 30n : 20n));
      } };
      const quote = await quoteQwapSwap({ client, tokenIn: usdt.address, tokenOut: btc.address, amountInWei: 1000000n });
      assert.equal(quote.path.length, 2); assert.equal(quote.amountOutWei, 30000000n);
    }
  });
  it('uses WQMS as the native path endpoint without redundant hops', async () => {
    const quote = await quoteQwapSwap({ client: routingClient, tokenIn: 'native', tokenOut: QWAP.usdc, amountInWei: 1000000n });
    assert.deepEqual(quote.path, [QWAP.wqms, QWAP.usdc]);
  });
  it('rejects empty liquidity, invalid slippage, equal assets, and invalid amounts', async () => {
    const args = { client: routingClient, tokenIn: usdt.address, tokenOut: btc.address, amountInWei: 1000000n };
    await assert.rejects(quoteQwapSwap({ ...args, client: { readContract: async () => { throw Error('no pair'); } } }), /No liquidity/);
    await assert.rejects(quoteQwapSwap({ ...args, client: { readContract: async () => [1n] } }), /No liquidity/);
    for (const slippageBps of [0, 9, 1001, 50.5, NaN]) await assert.rejects(quoteQwapSwap({ ...args, slippageBps }), /slippage/);
    await assert.rejects(quoteQwapSwap({ ...args, tokenOut: usdt.address }), /different/);
    for (const amountInWei of [0n, -1n, 2n ** 256n]) await assert.rejects(quoteQwapSwap({ ...args, amountInWei }), /positive/);
  });
});

describe('QWAP atomic calldata', () => {
  it('builds single-call WQMS deposit and withdraw with exact native value', () => {
    const wrap = plan({ tokenIn: 'native', tokenOut: QWAP.wqms, amountInWei: 123n });
    assert.equal(wrap.length, 1); assert.equal(wrap[0].value, 123n); assert.equal(wrap[0].to, QWAP.wqms);
    assert.equal(decodeFunctionData({ abi: WQMS_ABI, data: wrap[0].data }).functionName, 'deposit');
    const unwrap = plan({ tokenIn: QWAP.wqms, tokenOut: 'native', amountInWei: 123n });
    assert.equal(unwrap[0].value, 0n);
    assert.equal(decodeFunctionData({ abi: WQMS_ABI, data: unwrap[0].data }).args[0], 123n);
    assert.equal(decodeAccountCalls(encodeAccountCalls(wrap))[0].value, 123n);
  });
  it('builds native-to-token swaps with no approval and a pinned smart-account recipient', () => {
    const calls = plan({ tokenIn: 'native', tokenOut: QWAP.usdc, amountInWei: parseEther('1'), amountOutMin: 500000n, path: [QWAP.wqms, QWAP.usdc] });
    assert.equal(calls.length, 1); assert.equal(calls[0].value, parseEther('1'));
    const decoded = decodeFunctionData({ abi: QWAP_ROUTER_ABI, data: calls[0].data });
    assert.equal(decoded.functionName, 'swapExactETHForTokens');
    assert.equal(decoded.args[2], account); assert.equal(decoded.args[3], 1300n);
  });
  it('builds exact approve + token-to-native swap in one atomic executeBatch', () => {
    const calls = plan();
    assert.equal(calls.length, 2); assert.equal(calls[0].to, QWAP.usdc); assert.equal(calls[1].to, QWAP.router);
    const approval = decodeFunctionData({ abi: QWAP_APPROVAL_ABI, data: calls[0].data });
    assert.deepEqual(approval.args, [QWAP.router, 1000000n]);
    const swap = decodeFunctionData({ abi: QWAP_ROUTER_ABI, data: calls[1].data });
    assert.equal(swap.functionName, 'swapExactTokensForETH'); assert.equal(swap.args[3], account);
    const outer = decodeFunctionData({ abi: QuantumSafeAccountABI, data: encodeAccountCalls(calls) });
    assert.equal(outer.functionName, 'executeBatch'); assert.equal(outer.args[0].length, 2);
    assert.deepEqual(decodeAccountCalls(encodeAccountCalls(calls)), calls);
  });
  it('skips approval when allowance is sufficient and handles token-to-token routing', () => {
    const calls = plan({ currentAllowance: 1000000n, tokenOut: usdt.address, amountOutMin: 990000n, path: [QWAP.usdc, usdt.address] });
    assert.equal(calls.length, 1);
    assert.equal(decodeFunctionData({ abi: QWAP_ROUTER_ABI, data: calls[0].data }).functionName, 'swapExactTokensForTokens');
    assert.equal(decodeFunctionData({ abi: QuantumSafeAccountABI, data: encodeAccountCalls(calls) }).functionName, 'execute');
  });
  it('rejects invalid or looped paths, destinations, deadlines and malformed contract calls', () => {
    for (const path of [[], [usdt.address, QWAP.wqms], [QWAP.usdc, QWAP.usdc, QWAP.wqms]]) assert.throws(() => plan({ path }), /route/);
    assert.throws(() => plan({ smartAccountAddress: 'bad' }), /address/);
    assert.throws(() => plan({ amountOutMin: 0n }), /positive/);
    assert.throws(() => plan({ deadlineSeconds: 1 }), /deadline/);
    for (const calls of [[], Array(21).fill(plan()[0]), [{ to: account, value: -1n, data: '0x' }], [{ to: account, value: 0n, data: '0x1' }]]) assert.throws(() => normalizeAccountCalls(calls));
  });
  it('preflights ordered approve/swap together and rejects false approvals before signing', async () => {
    const calls = plan(), truth = encodeAbiParameters([{ type: 'bool' }], [true]);
    let simulated;
    const client = { call: async (args) => {
      simulated = args;
      return { data: encodeFunctionResult({ abi: QuantumSafeAccountABI, functionName: 'executeBatch', result: [truth, '0x'] }) };
    } };
    await preflightAccountCalls({ client, accountAddress: account, entryPoint, calls });
    assert.equal(simulated.account, entryPoint); assert.equal(simulated.to, account); assert.equal(simulated.data, encodeAccountCalls(calls));
    for (const result of [encodeAbiParameters([{ type: 'bool' }], [false]), '0x01']) {
      const failed = { call: async () => ({ data: encodeFunctionResult({ abi: QuantumSafeAccountABI, functionName: 'executeBatch', result: [result, '0x'] }) }) };
      await assert.rejects(preflightAccountCalls({ client: failed, accountAddress: account, entryPoint, calls }), /rejected.*approval/);
    }
    await assert.rejects(preflightAccountCalls({ client: { call: async () => { throw Error('swap reverted'); } }, accountAddress: account, entryPoint, calls }), /swap reverted/);
  });
  it('preflights single calls and accepts no-return approvals', async () => {
    const calls = [{ to: QWAP.usdc, value: 0n, data: encodeFunctionData({ abi: QWAP_APPROVAL_ABI, functionName: 'approve', args: [QWAP.router, 0n] }) }];
    const client = { call: async () => ({ data: encodeFunctionResult({ abi: QuantumSafeAccountABI, functionName: 'execute', result: '0x' }) }) };
    assert.equal((await preflightAccountCalls({ client, accountAddress: account, entryPoint, calls })).length, 1);
  });
});

describe('QWAP built-ins, prices and pending-operation safety', () => {
  beforeEach(() => { setTokenStorage(new MemoryStorage()); setPendingUserOpStorage(new MemoryStorage()); });
  afterEach(() => { setTokenStorage(null); setPendingUserOpStorage(null); });
  it('merges five built-ins with custom tokens while keeping registry APIs scoped', () => {
    assert.equal(listWalletTokens(19480, account).length, 5); assert.equal(listWalletTokens(84532, account).length, 0);
    addCustomToken(19480, { address: recipient, symbol: 'TEST', decimals: 6 }, account);
    addCustomToken(19480, { address: QWAP.usdc.toLowerCase(), symbol: 'FakeUSD', decimals: 18 }, account);
    const tokens = listWalletTokens(19480, account);
    assert.equal(tokens.length, 6); assert.equal(listCustomTokens(19480, account).length, 2);
    assert.equal(tokens.find((token) => token.address.toLowerCase() === QWAP.usdc.toLowerCase()).decimals, 6);
    assert.equal(listWalletTokens(19480, recipient).length, 5);
  });
  it('reads prices on-chain, anchors USDC, and caches reads for the same client', async () => {
    let reads = 0;
    const client = { readContract: async ({ args: [amount, path] }) => {
      reads++;
      const token = QWAP_TOKENS.find((t) => t.address.toLowerCase() === path[0].toLowerCase());
      const output = amount * 2000000n / 10n ** BigInt(token.decimals);
      return path.map((_, index) => index === 0 ? amount : output);
    } };
    const prices = await fetchQwapUsdPrices(client, 19480), previous = reads;
    assert.equal(prices[QWAP.usdc.toLowerCase()], 1); assert.equal(prices.native, 2);
    assert.equal(prices[btc.address.toLowerCase()], 2);
    assert.deepEqual(await fetchQwapUsdPrices(client, 19480), prices); assert.equal(reads, previous);
    assert.deepEqual(await fetchQwapUsdPrices(client, 84532), {}); assert.equal(reads, previous);
  });
  it('fails softly on RPC errors and missing liquidity', async () => {
    assert.deepEqual(await fetchQwapUsdPrices({ readContract: async () => { throw Error('RPC down'); } }, 19480), {});
  });
  it('preserves exact contract-call bytes in a pending UserOperation', () => {
    const callData = encodeAccountCalls(plan());
    writePendingUserOp({ chainId: 19480, account, entryPoint, userOpHash: '0xabcd', action: 'contract calls', userOp: { sender: account, nonce: 1n, callData, signature: '0xabcd' } });
    const pending = readPendingUserOp(19480, account);
    assert.equal(pending.action, 'contract calls'); assert.equal(deserializeUserOp(pending.userOp).callData, callData);
    assert.equal(decodeNativeActivity(callData, 'QMS').type, 'swap');
  });
  it('gates Swap to connection and account creation, preserving deployed v2 readiness', () => {
    assert.equal(guardAppPath('/swap', { isConnected: false }), '/connect-wallet');
    assert.equal(guardAppPath('/swap', { isConnected: true, isAccountDeployed: false }), '/create-account');
    assert.equal(guardAppPath('/swap?from=native', { isConnected: true, isAccountDeployed: true, isV2Account: true, needsMigration: true }), '/swap?from=native');
  });
});

describe('QWAP Activity decoding', () => {
  it('summarizes exact approve + swap as one swap and resolves known symbols', () => {
    const decoded = decodeNativeActivity(encodeAccountCalls(plan()), 'QMS');
    assert.equal(decoded.type, 'swap'); assert.equal(decoded.title, 'Swapped USDC -> QMS on QWAP');
    assert.match(decoded.note, /Approval batched atomically/); assert.match(decoded.note, /Minimum output: 0.1 QMS/);
    assert.equal(activityStats([{ ...decoded, success: true }]).sends, 0);
  });
  it('decodes all Router swap entrypoints, wrap and unwrap', () => {
    const native = plan({ tokenIn: 'native', tokenOut: QWAP.usdc, path: [QWAP.wqms, QWAP.usdc], amountInWei: parseEther('1'), amountOutMin: 1n });
    assert.equal(decodeNativeActivity(encodeAccountCalls(native), 'QMS').title, 'Swapped QMS -> USDC on QWAP');
    const token = plan({ tokenOut: usdt.address, path: [QWAP.usdc, usdt.address], currentAllowance: 1000000n, amountOutMin: 1n });
    assert.equal(decodeNativeActivity(encodeAccountCalls(token), 'QMS').title, 'Swapped USDC -> USDT on QWAP');
    const wrap = plan({ tokenIn: 'native', tokenOut: QWAP.wqms });
    assert.equal(decodeNativeActivity(encodeAccountCalls(wrap), 'QMS').type, 'wrap');
    const unwrap = plan({ tokenIn: QWAP.wqms, tokenOut: 'native' });
    assert.equal(decodeNativeActivity(encodeAccountCalls(unwrap), 'QMS').type, 'unwrap');
  });
  it('labels approval revokes under Security and resolves custom token metadata', () => {
    for (const amount of [0n, 500000n]) {
      const calls = [{ to: recipient, value: 0n, data: encodeFunctionData({ abi: QWAP_APPROVAL_ABI, functionName: 'approve', args: [QWAP.router, amount] }) }];
      const decoded = decodeNativeActivity(encodeAccountCalls(calls), 'QMS', { tokens: [{ address: recipient, symbol: 'MYUSD', decimals: 6 }] });
      assert.equal(decoded.type, amount === 0n ? 'revoke' : 'approval'); assert.match(decoded.title, /MYUSD/);
      assert.equal(ACTIVITY_TYPES[decoded.type].group, 'security');
      assert.equal(activityStats([{ ...decoded, success: true }]).volume, 0);
    }
  });
  it('decodes a matched handleOps swap and suppresses duplicate native-return traces', async () => {
    const calls = plan({ tokenIn: QWAP.wqms, tokenOut: 'native' }), callData = encodeAccountCalls(calls);
    const op = { sender: account, nonce: 1n, initCode: '0x', callData, callGasLimit: 100000n, verificationGasLimit: 100000n, preVerificationGas: 10000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n, paymasterAndData: '0x', signature: '0x' };
    const transaction = { to: entryPoint, input: encodeFunctionData({ abi: EntryPointABI, functionName: 'handleOps', args: [[op], account] }) };
    const item = { type: 'userop', success: true, source: 'chain', account, chainId: 19480, nonce: '1', userOpHash: '0xabc', txHash: '0xdef' };
    assert.equal(decodeUserOpActivity(item, transaction, entryPoint, 'QMS').type, 'unwrap');
    assert.equal(decodeUserOpActivity({ ...item, chainId: 84532 }, transaction, entryPoint, 'ETH').type, 'userop');
    const enriched = await enrichChainUserOps({ items: [item, { type: 'deposit', source: 'chain', txHash: '0xdef', amount: '1' }], client: { getTransaction: async () => transaction }, entryPoint, symbol: 'QMS' });
    assert.equal(enriched.length, 1); assert.equal(enriched[0].type, 'unwrap');
  });
});
