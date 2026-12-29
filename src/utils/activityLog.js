/**
 * Local activity log for QuantumSafe smart-account actions.
 * Native deposits never appear in EntryPoint logs, so this store is the source
 * of truth for deploys/deposits and enriches on-chain UserOperationEvent rows.
 */

const MAX_ITEMS = 250;

export const ACTIVITY_TYPES = {
  deploy: { label: 'Create account', group: 'security' },
  deposit: { label: 'Deposit', group: 'deposit' },
  send: { label: 'Send', group: 'send' },
  batch: { label: 'Batch send', group: 'send' },
  swap: { label: 'Swap', group: 'trade' },
  wrap: { label: 'Wrap', group: 'trade' },
  unwrap: { label: 'Unwrap', group: 'trade' },
  approval: { label: 'Token approval', group: 'security' },
  revoke: { label: 'Approval revoked', group: 'security' },
  switch: { label: 'Switch validator', group: 'security' },
  recovery: { label: 'Recovery', group: 'security' },
  session: { label: 'Spending key', group: 'security' },
  reseed: { label: 'Reseed keys', group: 'security' },
  paymaster: { label: 'Paymaster top-up', group: 'protocol' },
  userop: { label: 'UserOp', group: 'userop' },
};

function norm(addr) {
  return (addr || '').toLowerCase();
}

function storeKey(owner, account, chainId) {
  return `quantumsafe_activity_${Number(chainId)}_${norm(owner)}_${norm(account)}`;
}

function cursorKey(account, chainId) {
  return `quantumsafe_activity_cursor_${Number(chainId)}_${norm(account)}`;
}

export function getActivityCursor(account, chainId) {
  if (!account) return null;
  try {
    const raw = localStorage.getItem(cursorKey(account, chainId));
    if (!raw) return null;
    const n = BigInt(raw);
    return n >= 0n ? n : null;
  } catch {
    return null;
  }
}

export function setActivityCursor(account, chainId, blockNumber) {
  if (!account || blockNumber == null) return;
  try {
    localStorage.setItem(cursorKey(account, chainId), String(blockNumber));
  } catch {
    /* quota */
  }
}

function readList(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeList(key, items) {
  try {
    localStorage.setItem(key, JSON.stringify(items.slice(0, MAX_ITEMS)));
  } catch {
    /* quota */
  }
}

function itemId(entry) {
  const hash = (entry.userOpHash || entry.txHash || '').toLowerCase();
  if (hash) return hash;
  return `${entry.type || 'item'}_${entry.ts || Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export function loadActivity(owner, account, chainId) {
  if (!owner || !account) return [];
  return readList(storeKey(owner, account, chainId)).map(normalizeActivity);
}

export function normalizeActivity(item) {
  return item?.title === 'Updated PQ recovery root' ? { ...item, type: 'recovery' } : item;
}

export function activityStats(items) {
  const confirmedItems = items.filter((item) => item.success !== false && !item.unconfirmed);
  const sends = confirmedItems.filter((item) => item.type === 'send' || item.type === 'batch');
  const volume = sends.reduce((sum, item) => {
    const rows = item.type === 'batch' ? (item.batch?.rows || []) : [item];
    return sum + rows.filter((row) => !row.tokenAddress).reduce((total, row) => {
      const amount = Number(row.amount);
      return total + (Number.isFinite(amount) && amount > 0 ? amount : 0);
    }, 0);
  }, 0);
  return { total: items.length, sends: sends.length, volume, confirmed: confirmedItems.length, last: items[0]?.ts };
}

export function saveActivity(owner, account, chainId, items) {
  if (!owner || !account) return;
  writeList(storeKey(owner, account, chainId), items);
}

export function mergeActivity(existing, incoming) {
  const byId = new Map();
  const mergeId = item => item.type === 'deploy' && item.txHash
    ? ['deploy', norm(item.txHash)].join(':')
    : item.userOpHash ? itemId(item) : item.id || itemId(item);
  for (const item of [...(existing || []), ...(incoming || [])]) {
    if (!item) continue;
    const id = mergeId(item);
    const prev = byId.get(id) || {};
    const localWins = prev.source === 'local' || item.source !== 'local';
    const preferred = item.source === 'local' ? item : localWins && prev.source === 'local' ? prev : item;
    const other = preferred === item ? prev : item;
    byId.set(id, {
      ...other,
      ...preferred,
      id,
      type: preferred.type && preferred.type !== 'userop' ? preferred.type : other.type || preferred.type || 'userop',
      amount: preferred.amount || other.amount,
      amountOut: preferred.amountOutExact ? preferred.amountOut : other.amountOutExact ? other.amountOut : preferred.amountOut || other.amountOut,
      amountOutMin: preferred.amountOutMin || other.amountOutMin,
      amountOutExact: preferred.amountOutExact || other.amountOutExact || undefined,
      symbolOut: preferred.symbolOut || other.symbolOut,
      from: preferred.from || other.from,
      outputToken: preferred.outputToken || other.outputToken,
      nativeOut: preferred.nativeOut || other.nativeOut || undefined,
      to: preferred.to || other.to,
      symbol: preferred.symbol || other.symbol,
      tokenAddress: preferred.tokenAddress || other.tokenAddress,
      title: preferred.title || other.title,
      batch: preferred.batch || other.batch,
      success: preferred.success ?? other.success,
      unconfirmed: preferred.unconfirmed ?? other.unconfirmed,
      note: preferred.note || other.note,
      actualGasUsed: preferred.actualGasUsed ?? other.actualGasUsed,
      actualGasCost: preferred.actualGasCost ?? other.actualGasCost,
      nonce: preferred.nonce ?? other.nonce,
      blockNumber: preferred.blockNumber ?? other.blockNumber,
      ts: preferred.ts || other.ts,
      userOpHash: preferred.userOpHash || other.userOpHash,
      txHash: preferred.txHash || other.txHash,
    });
  }
  return Array.from(byId.values()).sort((a, b) => (b.ts || 0) - (a.ts || 0) || Number(b.blockNumber || 0) - Number(a.blockNumber || 0));
}

export function recordActivity(entry) {
  if (!entry?.txHash && !entry?.userOpHash) return null;
  const owner = entry.owner;
  const account = entry.account;
  const chainId = entry.chainId;
  if (!owner || !account || chainId == null) return null;
  const item = {
    id: itemId(entry),
    type: entry.type || 'userop',
    source: entry.source || 'local',
    txHash: entry.txHash || '',
    userOpHash: entry.userOpHash || '',
    owner,
    account,
    chainId: Number(chainId),
    amount: entry.amount != null ? String(entry.amount) : '',
    to: entry.to || '',
    symbol: entry.symbol || '',
    tokenAddress: entry.tokenAddress || '',
    title: entry.title || '',
    batch: entry.batch || null,
    success: entry.success !== false,
    unconfirmed: !!entry.unconfirmed,
    note: entry.note || '',
    nonce: entry.nonce,
    actualGasUsed: entry.actualGasUsed,
    actualGasCost: entry.actualGasCost,
    blockNumber: entry.blockNumber,
    ts: entry.ts || Date.now(),
  };
  const next = mergeActivity(loadActivity(owner, account, chainId), [item]);
  saveActivity(owner, account, chainId, next);
  return item;
}

export function relativeTime(ts) {
  if (!ts) return '';
  const diff = Date.now() - Number(ts);
  if (diff < 20_000) return 'Just now';
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 14) return `${days}d ago`;
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '';
  }
}

export function activityTitle(item, symbol = '') {
  if (item?.title) return item.title;
  const sym = item?.symbol || symbol;
  switch (item?.type) {
    case 'batch':
      return item.batch?.rows?.length ? `Batch send to ${item.batch.rows.length} recipients` : 'Batch send';
    case 'send':
      return item.amount ? `Sent ${item.amount} ${sym}` : 'Sent from smart account';
    case 'deposit':
      return item.amount ? `Deposited ${item.amount} ${sym}` : 'Deposited to smart account';
    case 'deploy':
      return 'Created smart account';
    case 'switch':
      return item.title || 'Switched validator';
    case 'reseed':
      return item.title || 'Reseeded Winternitz OTS keys';
    case 'paymaster':
      return item.amount ? `Paymaster +${item.amount} ${sym}` : 'Paymaster deposit';
    default:
      return item?.success === false ? 'UserOp reverted' : 'Smart-account UserOp';
  }
}
