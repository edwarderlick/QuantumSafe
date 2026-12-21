import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import { decodeFunctionData, parseEther, parseUnits } from 'viem';
import {
  ERC20_ABI,
  addCustomToken,
  asMetaString,
  encodeErc20Transfer,
  exportCustomTokenRegistry,
  findCustomToken,
  formatTokenAmount,
  gasReserveWei,
  interpretErc20TransferResult,
  isCustomTokenTracked,
  listCustomTokens,
  mergeCustomTokensFromBackup,
  parseTokenAmount,
  removeCustomToken,
  setTokenStorage,
  simulateErc20Transfer,
  validateTokenSendFunds,
} from './tokens.js';

class MemoryStorage {
  constructor() {
    this.m = new Map();
  }
  getItem(k) {
    return this.m.has(k) ? this.m.get(k) : null;
  }
  setItem(k, v) {
    this.m.set(k, String(v));
  }
  removeItem(k) {
    this.m.delete(k);
  }
  keys() {
    return [...this.m.keys()];
  }
  get length() {
    return this.m.size;
  }
  key(i) {
    return [...this.m.keys()][i] ?? null;
  }
}

const TOKEN_A = '0x1111111111111111111111111111111111111111';
const TOKEN_B = '0x2222222222222222222222222222222222222222';
const RECIPIENT = '0x3333333333333333333333333333333333333333';
const ACCOUNT_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const ACCOUNT_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

describe('ERC-20 token helpers', () => {
  it('rejects excess precision rather than rounding single-send amounts', () => {
    assert.throws(() => parseTokenAmount('1.0000001', 6), /precision/);
    assert.throws(() => parseTokenAmount('0.0000000000000000001', 18), /precision/);
    assert.throws(() => parseTokenAmount('1.1', 0), /precision/);
    assert.throws(() => parseTokenAmount('1e2', 18), /precision/);
    assert.equal(parseTokenAmount(' .5 ', 6), 500000n);
  });
  beforeEach(() => {
    setTokenStorage(new MemoryStorage());
  });

  it('encodes IERC20.transfer(to, amount) calldata', () => {
    const amount = parseUnits('12.5', 6);
    const data = encodeErc20Transfer(RECIPIENT, amount);
    assert.equal(data.slice(0, 10).toLowerCase(), '0xa9059cbb');
    const decoded = decodeFunctionData({ abi: ERC20_ABI, data });
    assert.equal(decoded.functionName, 'transfer');
    assert.equal(decoded.args[0], RECIPIENT);
    assert.equal(decoded.args[1], amount);
  });

  it('formats and parses token amounts by decimals', () => {
    const wei = parseTokenAmount('1.5', 6);
    assert.equal(wei, 1_500_000n);
    assert.equal(formatTokenAmount(wei, 6), '1.5');
    assert.equal(parseTokenAmount('1', 18), parseUnits('1', 18));
    assert.equal(formatTokenAmount(1_000_000n, 6), '1');
  });

  it('rejects empty or zero amounts', () => {
    assert.throws(() => parseTokenAmount('', 18), /Enter an amount/);
    assert.throws(() => parseTokenAmount('0', 18), /greater than zero/);
  });

  it('adds, dedupes, and removes custom tokens per chain and account', () => {
    const qms = addCustomToken(19480, { address: TOKEN_A, symbol: 'USDC', decimals: 6, name: 'USD Coin' }, ACCOUNT_A);
    assert.equal(qms.address, '0x1111111111111111111111111111111111111111');
    addCustomToken(84532, { address: TOKEN_A, symbol: 'USDC', decimals: 6 }, ACCOUNT_A);
    assert.equal(listCustomTokens(19480, ACCOUNT_A).length, 1);
    assert.equal(listCustomTokens(84532, ACCOUNT_A).length, 1);
    assert.equal(isCustomTokenTracked(19480, TOKEN_A.toUpperCase(), ACCOUNT_A), true);
    assert.throws(
      () => addCustomToken(19480, { address: TOKEN_A, symbol: 'USDC', decimals: 6 }, ACCOUNT_A),
      /already in your token list/
    );
    addCustomToken(19480, { address: TOKEN_B, symbol: 'DAI', decimals: 18 }, ACCOUNT_A);
    assert.equal(listCustomTokens(19480, ACCOUNT_A).length, 2);
    removeCustomToken(19480, TOKEN_A, ACCOUNT_A);
    assert.equal(listCustomTokens(19480, ACCOUNT_A).length, 1);
    assert.equal(findCustomToken(19480, TOKEN_B, ACCOUNT_A).symbol, 'DAI');
    assert.equal(listCustomTokens(84532, ACCOUNT_A).length, 1);
  });

  it('rejects a bad token address', () => {
    assert.throws(() => addCustomToken(19480, { address: 'not-an-address', symbol: 'X', decimals: 18 }, ACCOUNT_A), /not a valid/);
  });

  it('requires token balance and a native gas reserve for unsponsored ERC-20 sends', () => {
    const gas = gasReserveWei(true);
    const tokenAmt = parseUnits('2', 6);
    const lowToken = validateTokenSendFunds({
      isErc20: true,
      amountWei: tokenAmt,
      tokenBalanceWei: parseUnits('1.5', 6),
      nativeBalanceWei: parseEther('1'),
      gasReserveWei: gas,
      sponsored: false,
      tokenSymbol: 'USDC',
      decimals: 6,
    });
    assert.equal(lowToken.ok, false);
    assert.equal(lowToken.code, 'TOKEN_BALANCE_LOW');
    assert.match(lowToken.message, /1\.5 USDC/);
    assert.doesNotMatch(lowToken.message, /0\.000001/);

    const lowGas = validateTokenSendFunds({
      isErc20: true,
      amountWei: tokenAmt,
      tokenBalanceWei: parseUnits('5', 6),
      nativeBalanceWei: parseEther('0.0001'),
      gasReserveWei: gas,
      sponsored: false,
      nativeSymbol: 'QMS',
      tokenSymbol: 'USDC',
    });
    assert.equal(lowGas.ok, false);
    assert.equal(lowGas.code, 'GAS_RESERVE_LOW');
    assert.match(lowGas.message, /native gas/i);

    const okUnsponsored = validateTokenSendFunds({
      isErc20: true,
      amountWei: tokenAmt,
      tokenBalanceWei: parseUnits('5', 6),
      nativeBalanceWei: parseEther('0.002'),
      gasReserveWei: gas,
      sponsored: false,
    });
    assert.equal(okUnsponsored.ok, true);

    const okSponsoredNoNative = validateTokenSendFunds({
      isErc20: true,
      amountWei: tokenAmt,
      tokenBalanceWei: parseUnits('5', 6),
      nativeBalanceWei: 0n,
      gasReserveWei: gas,
      sponsored: true,
    });
    assert.equal(okSponsoredNoNative.ok, true);
  });

  it('keeps native amount + gas-reserve checks for unsponsored native sends', () => {
    const gas = gasReserveWei(false);
    const over = validateTokenSendFunds({
      isErc20: false,
      amountWei: parseEther('1'),
      nativeBalanceWei: parseEther('1.0002'),
      gasReserveWei: gas,
      sponsored: false,
      nativeSymbol: 'QMS',
    });
    assert.equal(over.ok, false);
    assert.equal(over.code, 'GAS_RESERVE_LOW');

    const ok = validateTokenSendFunds({
      isErc20: false,
      amountWei: parseEther('0.5'),
      nativeBalanceWei: parseEther('1'),
      gasReserveWei: gas,
      sponsored: false,
    });
    assert.equal(ok.ok, true);
  });

  it('strips control and bidi characters and caps token metadata', () => {
    const dirty = addCustomToken(
      19480,
      {
        address: TOKEN_A,
        symbol: '\u202eUSDC\u0000 extra-long-symbol-name-here',
        name: '\u200bFake USD Coin name that is definitely longer than forty eight characters total',
        decimals: 6,
      },
      ACCOUNT_A
    );
    assert.ok(dirty.symbol.startsWith('USDC'));
    assert.ok(dirty.symbol.length <= 24);
    assert.ok(dirty.name.length <= 48);
    assert.equal(dirty.symbol.includes('\u202e'), false);
    assert.equal(dirty.symbol.includes('\u0000'), false);
    assert.equal(asMetaString('  \u0007DAI\u202a  ', 24), 'DAI');
    assert.throws(
      () => addCustomToken(84532, { address: TOKEN_B, symbol: '\u200b\u200e', decimals: 18 }, ACCOUNT_A),
      /usable token symbol/
    );
  });

  it('rejects ABI-encoded false and allows empty USDT-style transfer returns', async () => {
    const empty = interpretErc20TransferResult('0x');
    assert.equal(empty.ok, true);
    assert.equal(empty.empty, true);
    const falsy = interpretErc20TransferResult(`0x${'0'.repeat(64)}`);
    assert.equal(falsy.ok, false);
    assert.equal(falsy.code, 'TOKEN_TRANSFER_FALSE');
    const truthy = interpretErc20TransferResult(`0x${'0'.repeat(63)}1`);
    assert.equal(truthy.ok, true);

    await assert.rejects(
      () =>
        simulateErc20Transfer({
          client: {
            call: async () => ({ data: `0x${'0'.repeat(64)}` }),
          },
          tokenAddress: TOKEN_A,
          from: RECIPIENT,
          to: TOKEN_B,
          amountWei: 1n,
        }),
      (err) => err.code === 'TOKEN_TRANSFER_FALSE'
    );
    await assert.rejects(
      () =>
        simulateErc20Transfer({
          client: {
            call: async () => {
              throw new Error('execution reverted');
            },
          },
          tokenAddress: TOKEN_A,
          from: RECIPIENT,
          to: TOKEN_B,
          amountWei: 1n,
        }),
      (err) => err.code === 'TOKEN_TRANSFER_REVERT'
    );
    const usdt = await simulateErc20Transfer({
      client: { call: async () => ({ data: '0x' }) },
      tokenAddress: TOKEN_A,
      from: RECIPIENT,
      to: TOKEN_B,
      amountWei: 1n,
    });
    assert.equal(usdt.ok, true);
    assert.equal(usdt.empty, true);
  });

  it('merges custom tokens from a backup without overwriting local entries', () => {
    addCustomToken(19480, { address: TOKEN_A, symbol: 'USDC', decimals: 6, name: 'USD Coin' }, ACCOUNT_A);
    const stats = mergeCustomTokensFromBackup(
      {
        19480: [
          { address: TOKEN_A, symbol: 'FAKE', decimals: 6, name: 'Should skip' },
          { address: TOKEN_B, symbol: 'DAI', decimals: 18, name: 'Dai' },
        ],
        84532: [{ address: TOKEN_A, symbol: 'USDC', decimals: 6 }],
      },
      ACCOUNT_A
    );
    assert.equal(stats.added, 2);
    assert.equal(stats.skipped, 1);
    assert.equal(findCustomToken(19480, TOKEN_A, ACCOUNT_A).symbol, 'USDC');
    assert.equal(findCustomToken(19480, TOKEN_B, ACCOUNT_A).symbol, 'DAI');
    assert.equal(listCustomTokens(84532, ACCOUNT_A).length, 1);
    const exported = exportCustomTokenRegistry(ACCOUNT_A);
    assert.equal(exported['19480'].length, 2);
  });

  it('scopes custom tokens strictly by chainId and smart account', () => {
    assert.deepEqual(listCustomTokens(19480), []);
    assert.equal(findCustomToken(19480, TOKEN_A), null);
    assert.equal(isCustomTokenTracked(19480, TOKEN_A), false);
    assert.deepEqual(exportCustomTokenRegistry(), {});
    assert.throws(
      () => addCustomToken(19480, { address: TOKEN_A, symbol: 'USDC', decimals: 6 }),
      /smart account/i
    );

    addCustomToken(19480, { address: TOKEN_A, symbol: 'USDC', decimals: 6 }, ACCOUNT_A);
    assert.equal(listCustomTokens(19480, ACCOUNT_A).length, 1);
    assert.deepEqual(listCustomTokens(19480, ACCOUNT_B), []);
    assert.equal(isCustomTokenTracked(19480, TOKEN_A, ACCOUNT_B), false);
    assert.deepEqual(exportCustomTokenRegistry(ACCOUNT_B), {});

    addCustomToken(19480, { address: TOKEN_B, symbol: 'DAI', decimals: 18 }, ACCOUNT_B);
    assert.equal(exportCustomTokenRegistry(ACCOUNT_A)['19480'].length, 1);
    assert.equal(exportCustomTokenRegistry(ACCOUNT_A)['19480'][0].symbol, 'USDC');
    assert.equal(exportCustomTokenRegistry(ACCOUNT_B)['19480'].length, 1);
    assert.equal(exportCustomTokenRegistry(ACCOUNT_B)['19480'][0].symbol, 'DAI');

    removeCustomToken(19480, TOKEN_A, ACCOUNT_A);
    assert.equal(listCustomTokens(19480, ACCOUNT_A).length, 0);
    assert.equal(listCustomTokens(19480, ACCOUNT_B).length, 1);
  });
});
