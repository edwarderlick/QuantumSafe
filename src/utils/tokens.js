/**
 * Per-chain, per-smart-account custom ERC-20 registry and transfer helpers.
 * Tokens are stored in localStorage, scoped by chainId and smart account address.
 */

import { QWAP_TOKENS, isQwapSupportedChain } from './qwapConfig.js';
import {
  encodeFunctionData,
  formatUnits,
  getAddress,
  isAddress,
  parseEther,
  parseUnits,
} from 'viem';

export const ERC20_ABI = [
  {
    type: 'function',
    name: 'name',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'string' }],
  },
  {
    type: 'function',
    name: 'symbol',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'string' }],
  },
  {
    type: 'function',
    name: 'decimals',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint8' }],
  },
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'transfer',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
];

export const TOKEN_STORE_PREFIX = 'quantumsafe_tokens';
export const NATIVE_ASSET_ID = 'native';
export const GAS_RESERVE_PQ_ETHER = '0.001';
export const GAS_RESERVE_ECDSA_ETHER = '0.0004';
export const TOKEN_SYMBOL_MAX = 24;
export const TOKEN_NAME_MAX = 48;
const META_INVISIBLE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

let storageOverride = null;

export function setTokenStorage(storage) {
  storageOverride = storage || null;
}

function store() {
  if (storageOverride) return storageOverride;
  if (typeof localStorage === 'undefined') return null;
  return localStorage;
}

function tokenError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function normalizeHexAddress(value) {
  const raw = String(value || '').trim();
  return raw.startsWith('0X') ? `0x${raw.slice(2)}` : raw;
}

export function checksumAddress(value) {
  const raw = normalizeHexAddress(value);
  if (!raw || !isAddress(raw, { strict: false })) {
    throw tokenError('INVALID_ADDRESS', `"${value || ''}" is not a valid 42-character 0x address.`);
  }
  return getAddress(raw);
}

function normAccount(account) {
  const raw = String(account || '').trim();
  if (!raw || !isAddress(raw, { strict: false })) return '';
  return raw.toLowerCase();
}

export function tokenStoreKey(chainId, account) {
  const acc = normAccount(account);
  const ch = Number(chainId);
  if (!acc || !Number.isFinite(ch)) return '';
  return `${TOKEN_STORE_PREFIX}_${ch}_${acc}`;
}

function readList(chainId, account) {
  const s = store();
  const key = tokenStoreKey(chainId, account);
  if (!s || !key) return [];
  try {
    const raw = s.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeList(chainId, items, account) {
  const s = store();
  const key = tokenStoreKey(chainId, account);
  if (!s || !key) return;
  try {
    s.setItem(key, JSON.stringify(items));
  } catch {
    /* quota */
  }
}

export function listCustomTokens(chainId, account) {
  if (!tokenStoreKey(chainId, account)) return [];
  return readList(chainId, account).filter((t) => t && t.address);
}

// Keep custom-registry APIs/backups unchanged; wallet views add built-ins.
export function listWalletTokens(chainId, account) {
  const tokens = new Map(listCustomTokens(chainId, account).map((token) => [token.address.toLowerCase(), token]));
  if (isQwapSupportedChain(chainId)) for (const token of QWAP_TOKENS) tokens.set(token.address.toLowerCase(), token);
  return [...tokens.values()];
}

export function findCustomToken(chainId, address, account) {
  if (!tokenStoreKey(chainId, account)) return null;
  let checksum;
  try {
    checksum = checksumAddress(address);
  } catch {
    return null;
  }
  const key = checksum.toLowerCase();
  return listCustomTokens(chainId, account).find((t) => String(t.address).toLowerCase() === key) || null;
}

export function isCustomTokenTracked(chainId, address, account) {
  return !!findCustomToken(chainId, address, account);
}

export function addCustomToken(chainId, token, accountArg) {
  const acc = accountArg ?? token?.account;
  if (!tokenStoreKey(chainId, acc)) {
    throw tokenError('ACCOUNT_REQUIRED', 'Create or connect a smart account before adding custom tokens.');
  }
  const address = checksumAddress(token?.address);
  const symbol = asMetaString(token?.symbol, TOKEN_SYMBOL_MAX);
  const decimals = Number(token?.decimals);
  if (!symbol || !/[A-Za-z0-9]/.test(symbol)) {
    throw tokenError('NOT_ERC20', 'This contract did not return a usable token symbol.');
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw tokenError('NOT_ERC20', 'This contract did not return a valid decimals value.');
  }
  if (isCustomTokenTracked(chainId, address, acc)) {
    throw tokenError('DUPLICATE_TOKEN', `${symbol} is already in your token list on this network.`);
  }
  const name = asMetaString(token?.name, TOKEN_NAME_MAX) || symbol;
  const entry = {
    address,
    symbol,
    name,
    decimals,
    addedAt: token?.addedAt || Date.now(),
  };
  writeList(chainId, [...listCustomTokens(chainId, acc), entry], acc);
  return entry;
}

function storeKeys() {
  const s = store();
  if (!s) return [];
  if (typeof s.keys === 'function') return [...s.keys()];
  const out = [];
  if (typeof s.length === 'number' && typeof s.key === 'function') {
    for (let i = 0; i < s.length; i += 1) {
      const k = s.key(i);
      if (k) out.push(k);
    }
    return out;
  }
  try {
    return Object.keys(s);
  } catch {
    return [];
  }
}

export function exportCustomTokenRegistry(account) {
  const acc = normAccount(account);
  if (!acc) return {};
  const ids = new Set([19480, 84532, 421614]);
  const suffix = `_${acc}`;
  for (const k of storeKeys()) {
    if (typeof k === 'string' && k.startsWith(`${TOKEN_STORE_PREFIX}_`) && k.endsWith(suffix)) {
      const mid = k.slice(TOKEN_STORE_PREFIX.length + 1, k.length - suffix.length);
      const n = Number(mid);
      if (Number.isFinite(n)) ids.add(n);
    }
  }
  const out = {};
  for (const id of ids) {
    const list = listCustomTokens(id, acc);
    if (list.length) out[String(id)] = list;
  }
  return out;
}

export function mergeCustomTokensFromBackup(registry, account) {
  const acc = normAccount(account);
  if (!acc || !registry || typeof registry !== 'object' || Array.isArray(registry)) {
    return { added: 0, skipped: 0 };
  }
  let added = 0;
  let skipped = 0;
  for (const [chainKey, list] of Object.entries(registry)) {
    if (!Array.isArray(list)) continue;
    const chainId = Number(chainKey);
    if (!Number.isFinite(chainId)) continue;
    for (const token of list) {
      try {
        if (isCustomTokenTracked(chainId, token?.address, acc)) {
          skipped += 1;
          continue;
        }
        addCustomToken(chainId, token, acc);
        added += 1;
      } catch {
        skipped += 1;
      }
    }
  }
  return { added, skipped };
}

export function removeCustomToken(chainId, address, account) {
  if (!tokenStoreKey(chainId, account)) return [];
  const key = checksumAddress(address).toLowerCase();
  const next = listCustomTokens(chainId, account).filter((t) => String(t.address).toLowerCase() !== key);
  writeList(chainId, next, account);
  return next;
}

export function gasReserveEther(isPq) {
  return isPq ? GAS_RESERVE_PQ_ETHER : GAS_RESERVE_ECDSA_ETHER;
}

export function gasReserveWei(isPq) {
  return parseEther(gasReserveEther(isPq));
}

export function parseTokenAmount(value, decimals) {
  const s = String(value ?? '').trim();
  if (!s || s === '.') {
    throw tokenError('AMOUNT_INVALID', 'Enter an amount.');
  }
  const precision = Number(decimals);
  if (!Number.isInteger(precision) || precision < 0 || precision > 255 ||
      !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(s) || (s.split('.')[1]?.length || 0) > precision) {
    throw tokenError('AMOUNT_INVALID', 'Enter a positive amount within this asset’s decimal precision.');
  }
  try {
    const n = parseUnits(s, Number(decimals));
    if (n <= 0n) throw tokenError('AMOUNT_INVALID', 'Amount must be greater than zero.');
    return n;
  } catch (err) {
    if (err?.code === 'AMOUNT_INVALID') throw err;
    throw tokenError('AMOUNT_INVALID', 'That amount does not match this token’s decimals.');
  }
}

export function formatTokenAmount(amount, decimals, maxFrac) {
  const places = maxFrac == null ? Number(decimals) : Number(maxFrac);
  let raw;
  try {
    raw = formatUnits(typeof amount === 'bigint' ? amount : BigInt(amount || 0), Number(decimals));
  } catch {
    raw = '0';
  }
  if (!raw.includes('.')) return raw;
  const [whole, frac = ''] = raw.split('.');
  const trimmed = frac.slice(0, Math.max(0, places)).replace(/0+$/, '');
  return trimmed ? `${whole}.${trimmed}` : whole;
}

/** Format a stored decimal string without toFixed(4); trim trailing zeros only. */
export function formatExactAmount(value, symbol = '') {
  const s = String(value ?? '').trim().replace(/,/g, '');
  if (!s) return symbol ? `0 ${symbol}` : '0';
  let pretty = s;
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    pretty = s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
  }
  return symbol ? `${pretty} ${symbol}` : pretty;
}

export function encodeErc20Transfer(to, amountWei) {
  const recipient = checksumAddress(to);
  const amount = typeof amountWei === 'bigint' ? amountWei : BigInt(amountWei);
  if (amount <= 0n) throw tokenError('AMOUNT_INVALID', 'Amount must be greater than zero.');
  return encodeFunctionData({
    abi: ERC20_ABI,
    functionName: 'transfer',
    args: [recipient, amount],
  });
}

/** USDT-style empty return is allowed. ABI-encoded false or a revert is not. */
export function interpretErc20TransferResult(data) {
  if (data == null) return { ok: true, empty: true };
  const hex = String(data).trim().toLowerCase();
  if (!hex || hex === '0x' || hex === '0x0') return { ok: true, empty: true };
  if (!hex.startsWith('0x')) {
    return {
      ok: false,
      code: 'TOKEN_TRANSFER_REVERT',
      message: 'This token transfer did not return a readable result. A one-time key was not used.',
    };
  }
  const body = hex.slice(2).replace(/^0x/, '');
  if (!body) return { ok: true, empty: true };
  if (/^0+$/.test(body)) {
    return {
      ok: false,
      code: 'TOKEN_TRANSFER_FALSE',
      message: 'This token returned false for transfer. A one-time key was not used.',
    };
  }
  return { ok: true, empty: false };
}

export async function simulateErc20Transfer({ client, tokenAddress, from, to, amountWei }) {
  if (!client || typeof client.call !== 'function') {
    throw tokenError('TOKEN_TRANSFER_REVERT', 'Cannot simulate this token transfer before signing.');
  }
  const token = checksumAddress(tokenAddress);
  const account = checksumAddress(from);
  const data = encodeErc20Transfer(to, amountWei);
  let raw;
  try {
    const res = await client.call({
      account,
      to: token,
      data,
    });
    raw = typeof res === 'string' ? res : res?.data;
  } catch {
    throw tokenError(
      'TOKEN_TRANSFER_REVERT',
      'This token transfer would revert. The token contract rejected the call, so a one-time key was not used.'
    );
  }
  const check = interpretErc20TransferResult(raw);
  if (!check.ok) {
    throw tokenError(
      check.code,
      check.message || 'This token transfer would fail. A one-time key was not used.'
    );
  }
  return check;
}

export function validateTokenSendFunds({
  isErc20 = false,
  amountWei = 0n,
  tokenBalanceWei = 0n,
  nativeBalanceWei = 0n,
  gasReserveWei: reserve = 0n,
  sponsored = false,
  nativeSymbol = 'ETH',
  tokenSymbol = 'token',
  decimals = 18,
} = {}) {
  const amount = typeof amountWei === 'bigint' ? amountWei : BigInt(amountWei || 0);
  const tokenBal = typeof tokenBalanceWei === 'bigint' ? tokenBalanceWei : BigInt(tokenBalanceWei || 0);
  const nativeBal = typeof nativeBalanceWei === 'bigint' ? nativeBalanceWei : BigInt(nativeBalanceWei || 0);
  const gas = typeof reserve === 'bigint' ? reserve : BigInt(reserve || 0);

  if (amount <= 0n) {
    return { ok: false, code: 'AMOUNT_INVALID', message: 'Enter an amount greater than zero.' };
  }
  if (isErc20) {
    if (amount > tokenBal) {
      return {
        ok: false,
        code: 'TOKEN_BALANCE_LOW',
        message: `Your smart account holds ${formatTokenAmount(tokenBal, decimals)} ${tokenSymbol}, which is less than the amount you want to send.`,
      };
    }
    if (!sponsored && nativeBal < gas) {
      return {
        ok: false,
        code: 'GAS_RESERVE_LOW',
        message: `Keep at least ${formatUnits(gas, 18)} ${nativeSymbol} in the smart account for UserOp gas. Token sends still need native gas when the paymaster is not sponsoring this account.`,
      };
    }
    return { ok: true, code: null, message: '' };
  }
  if (amount > nativeBal) {
    return {
      ok: false,
      code: 'NATIVE_BALANCE_LOW',
      message: `Your smart account holds ${formatUnits(nativeBal, 18)} ${nativeSymbol}, which is less than the amount you want to send.`,
    };
  }
  if (!sponsored && amount + gas > nativeBal) {
    return {
      ok: false,
      code: 'GAS_RESERVE_LOW',
      message: `Keep at least ${formatUnits(gas, 18)} ${nativeSymbol} in the smart account for UserOp gas. Amount + gas reserve must stay at or below your balance.`,
    };
  }
  return { ok: true, code: null, message: '' };
}

export function asMetaString(value, maxLen) {
  if (value == null) return '';
  let s = '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^0x[0-9a-fA-F]{64}$/.test(trimmed)) {
      const hex = trimmed.slice(2).replace(/(00)+$/g, '');
      try {
        const chars = [];
        for (let i = 0; i < hex.length; i += 2) {
          const code = parseInt(hex.slice(i, i + 2), 16);
          if (code >= 32 && code < 127) chars.push(String.fromCharCode(code));
        }
        s = chars.join('');
      } catch {
        s = '';
      }
    } else {
      s = trimmed;
    }
  } else {
    s = String(value);
  }
  s = s.replace(META_INVISIBLE, '').replace(/\s+/g, ' ').trim();
  const cap = Number(maxLen);
  if (Number.isFinite(cap) && cap >= 0) s = s.slice(0, cap);
  return s;
}

export async function readTokenMeta(client, address) {
  const token = checksumAddress(address);
  const code = await client.getBytecode({ address: token });
  if (!code || code === '0x') {
    throw tokenError('NO_BYTECODE', 'No contract is deployed at that address on this network.');
  }
  let symbol = '';
  let decimals = null;
  let name = '';
  try {
    symbol = asMetaString(
      await client.readContract({ address: token, abi: ERC20_ABI, functionName: 'symbol' })
    );
  } catch {
    symbol = '';
  }
  try {
    decimals = Number(
      await client.readContract({ address: token, abi: ERC20_ABI, functionName: 'decimals' })
    );
  } catch {
    decimals = null;
  }
  try {
    name = asMetaString(
      await client.readContract({ address: token, abi: ERC20_ABI, functionName: 'name' })
    );
  } catch {
    name = '';
  }
  if (!symbol || !Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw tokenError(
      'NOT_ERC20',
      'That address is not a readable ERC-20 token (symbol/decimals missing).'
    );
  }
  return { address: token, symbol, decimals, name: name || symbol };
}

export async function readTokenBalance(client, tokenAddress, accountAddress) {
  const token = checksumAddress(tokenAddress);
  const account = checksumAddress(accountAddress);
  try {
    const bal = await client.readContract({
      address: token,
      abi: ERC20_ABI,
      functionName: 'balanceOf',
      args: [account],
    });
    return typeof bal === 'bigint' ? bal : BigInt(bal || 0);
  } catch {
    return 0n;
  }
}

export async function previewCustomToken({ client, chainId, address, accountAddress }) {
  const meta = await readTokenMeta(client, address);
  const alreadyTracked = isCustomTokenTracked(chainId, meta.address, accountAddress);
  let balance = 0n;
  if (accountAddress && isAddress(accountAddress, { strict: false })) {
    balance = await readTokenBalance(client, meta.address, accountAddress);
  }
  return { ...meta, alreadyTracked, balance };
}

export async function importCustomToken({ client, chainId, address, accountAddress }) {
  const preview = await previewCustomToken({ client, chainId, address, accountAddress });
  if (preview.alreadyTracked) {
    throw tokenError('DUPLICATE_TOKEN', `${preview.symbol} is already in your token list on this network.`);
  }
  const saved = addCustomToken(chainId, preview, accountAddress);
  return { ...preview, ...saved };
}

export async function fetchCustomTokenBalances(client, chainId, accountAddress) {
  if (!accountAddress || !isAddress(accountAddress, { strict: false })) {
    return [];
  }
  const tokens = listWalletTokens(chainId, accountAddress);
  const rows = await Promise.all(
    tokens.map(async (t) => ({
      ...t,
      balance: await readTokenBalance(client, t.address, accountAddress),
    }))
  );
  return rows;
}
