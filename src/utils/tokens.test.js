import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import { decodeFunctionData, parseEther, parseUnits } from 'viem';
import {
  ERC20_ABI,
  addCustomToken,
  encodeErc20Transfer,
  findCustomToken,
  formatTokenAmount,
  gasReserveWei,
  isCustomTokenTracked,
  listCustomTokens,
  parseTokenAmount,
  removeCustomToken,
  setTokenStorage,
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
}

const TOKEN_A = '0x1111111111111111111111111111111111111111';
const TOKEN_B = '0x2222222222222222222222222222222222222222';
const RECIPIENT = '0x3333333333333333333333333333333333333333';

describe('ERC-20 token helpers', () => {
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

  it('adds, dedupes, and removes custom tokens per chain', () => {
    const qms = addCustomToken(19480, { address: TOKEN_A, symbol: 'USDC', decimals: 6, name: 'USD Coin' });
    assert.equal(qms.address, '0x1111111111111111111111111111111111111111');
    addCustomToken(84532, { address: TOKEN_A, symbol: 'USDC', decimals: 6 });
    assert.equal(listCustomTokens(19480).length, 1);
    assert.equal(listCustomTokens(84532).length, 1);
    assert.equal(isCustomTokenTracked(19480, TOKEN_A.toUpperCase()), true);
    assert.throws(
      () => addCustomToken(19480, { address: TOKEN_A, symbol: 'USDC', decimals: 6 }),
      /already in your token list/
    );
    addCustomToken(19480, { address: TOKEN_B, symbol: 'DAI', decimals: 18 });
    assert.equal(listCustomTokens(19480).length, 2);
    removeCustomToken(19480, TOKEN_A);
    assert.equal(listCustomTokens(19480).length, 1);
    assert.equal(findCustomToken(19480, TOKEN_B).symbol, 'DAI');
    assert.equal(listCustomTokens(84532).length, 1);
  });

  it('rejects a bad token address', () => {
    assert.throws(() => addCustomToken(19480, { address: 'not-an-address', symbol: 'X', decimals: 18 }), /not a valid/);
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
});
