/**
 * Per-chain custom ERC-20 registry and transfer helpers.
 * Tokens are stored in localStorage, scoped by chainId.
 */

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

function storeKey(chainId) {
  return `${TOKEN_STORE_PREFIX}_${Number(chainId)}`;
}

function readList(chainId) {
  const s = store();
  if (!s) return [];
  try {
    const raw = s.getItem(storeKey(chainId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeList(chainId, items) {
  const s = store();
  if (!s) return;
  try {
    s.setItem(storeKey(chainId), JSON.stringify(items));
  } catch {
    /* quota */
  }
}

export function listCustomTokens(chainId) {
  return readList(chainId).filter((t) => t && t.address);
}

export function findCustomToken(chainId, address) {
  let checksum;
  try {
    checksum = checksumAddress(address);
  } catch {
    return null;
  }
  const key = checksum.toLowerCase();
  return listCustomTokens(chainId).find((t) => String(t.address).toLowerCase() === key) || null;
}

export function isCustomTokenTracked(chainId, address) {
  return !!findCustomToken(chainId, address);
}

export function addCustomToken(chainId, token) {
  const address = checksumAddress(token?.address);
  const symbol = String(token?.symbol || '').trim();
  const decimals = Number(token?.decimals);
  if (!symbol) throw tokenError('NOT_ERC20', 'This contract did not return a token symbol.');
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw tokenError('NOT_ERC20', 'This contract did not return a valid decimals value.');
  }
  if (isCustomTokenTracked(chainId, address)) {
    throw tokenError('DUPLICATE_TOKEN', `${symbol} is already in your token list on this network.`);
  }
  const entry = {
    address,
    symbol,
    name: String(token?.name || symbol).trim() || symbol,
    decimals,
    addedAt: token?.addedAt || Date.now(),
  };
  writeList(chainId, [...listCustomTokens(chainId), entry]);
  return entry;
}

export function removeCustomToken(chainId, address) {
  const key = checksumAddress(address).toLowerCase();
  const next = listCustomTokens(chainId).filter((t) => String(t.address).toLowerCase() !== key);
  writeList(chainId, next);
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

function asMetaString(value) {
  if (value == null) return '';
  if (typeof value === 'string') {
    const s = value.trim();
    if (/^0x[0-9a-fA-F]{64}$/.test(s)) {
      const hex = s.slice(2).replace(/(00)+$/g, '');
      try {
        const chars = [];
        for (let i = 0; i < hex.length; i += 2) {
          const code = parseInt(hex.slice(i, i + 2), 16);
          if (code >= 32 && code < 127) chars.push(String.fromCharCode(code));
        }
        return chars.join('').trim();
      } catch {
        return '';
      }
    }
    return s;
  }
  return String(value).trim();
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
  const alreadyTracked = isCustomTokenTracked(chainId, meta.address);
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
  const saved = addCustomToken(chainId, preview);
  return { ...preview, ...saved };
}

export async function fetchCustomTokenBalances(client, chainId, accountAddress) {
  const tokens = listCustomTokens(chainId);
  if (!accountAddress || !isAddress(accountAddress, { strict: false })) {
    return tokens.map((t) => ({ ...t, balance: 0n }));
  }
  const rows = await Promise.all(
    tokens.map(async (t) => ({
      ...t,
      balance: await readTokenBalance(client, t.address, accountAddress),
    }))
  );
  return rows;
}
