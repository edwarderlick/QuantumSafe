import { decodeFunctionData, formatEther } from 'viem';
import { EntryPointABI, QuantumSafeAccountABI } from '../contracts/abis.js';

const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

function nativeRow(recipient, value, data, symbol) {
  return value > 0n && data === '0x'
    ? { recipient, amount: formatEther(value), symbol, tokenAddress: null }
    : null;
}

// Decode display metadata only; never infer transfer amounts from gas or the
// outer transaction's value. Known key-management calls are security activity;
// other unknown calls remain generic.
export function decodeNativeActivity(callData, symbol) {
  try {
    const { functionName, args } = decodeFunctionData({ abi: QuantumSafeAccountABI, data: callData });
    if (functionName === 'addSessionKey' || functionName === 'revokeSessionKey') {
      return {
        type: 'session',
        title: functionName === 'addSessionKey' ? 'Authorized spending key' : 'Revoked spending key',
        note: `Spending key: ${args[0]}`,
      };
    }
    if (functionName === 'execute') {
      const row = nativeRow(args[0], args[1], args[2], symbol);
      return row ? { type: 'send', amount: row.amount, to: row.recipient, symbol, tokenAddress: null } : null;
    }
    if (functionName !== 'executeBatch') return null;
    const [targets, values, datas] = args;
    if (!targets.length || targets.length > 20 || targets.length !== values.length || targets.length !== datas.length) return null;
    const rows = targets.map((target, index) => nativeRow(target, values[index], datas[index], symbol)).filter(Boolean);
    if (!rows.length) return null;
    const total = values.reduce((sum, value, index) => sum + (nativeRow(targets[index], value, datas[index], symbol) ? value : 0n), 0n);
    return {
      type: 'batch',
      batch: { rows, totals: [{ amount: formatEther(total), symbol, tokenAddress: null }], totalCalls: targets.length },
      ...(rows.length < targets.length ? { note: 'Native transfers shown; other batch calls are excluded from QMS totals.' } : {}),
    };
  } catch { return null; }
}

export function decodeUserOpActivity(item, transaction, entryPoint, symbol) {
  if (item.success !== true || item.unconfirmed || !same(transaction?.to, entryPoint) || item.nonce == null) return item;
  try {
    const { functionName, args } = decodeFunctionData({ abi: EntryPointABI, data: transaction.input });
    if (functionName !== 'handleOps') return item;
    if (typeof item.nonce === 'number' && !Number.isSafeInteger(item.nonce)) return item;
    const matches = args[0].filter((op) => same(op.sender, item.account) && op.nonce === BigInt(item.nonce));
    if (matches.length !== 1) return item;
    const metadata = decodeNativeActivity(matches[0].callData, symbol);
    return metadata ? { ...item, ...metadata } : item;
  } catch { return item; }
}

export async function enrichChainUserOps({ items, client, entryPoint, symbol }) {
  const hashes = [...new Set(items.filter((item) => item.userOpHash && item.txHash && item.success === true).map((item) => item.txHash.toLowerCase()))];
  const transactions = new Map();
  // One RPC read per transaction, with bounded concurrency for long histories.
  for (let index = 0; index < hashes.length; index += 8) {
    await Promise.all(hashes.slice(index, index + 8).map(async (hash) => {
      try { transactions.set(hash, await client.getTransaction({ hash })); } catch { /* Keep the event if transaction data is unavailable. */ }
    }));
  }
  const enriched = items.map((item) => item.userOpHash
    ? decodeUserOpActivity(item, transactions.get(item.txHash?.toLowerCase()), entryPoint, symbol)
    : item);
  const decodedTransactions = new Set(enriched.filter((item) => item.userOpHash && ['send', 'batch'].includes(item.type)).map((item) => item.txHash.toLowerCase()));
  // Explorer internal traces repeat these outgoing movements. The decoded
  // operation already carries all native recipients, including batch legs.
  return enriched.filter((item) => !(item.source === 'chain' && item.type === 'send' && !item.userOpHash && decodedTransactions.has(item.txHash?.toLowerCase())));
}
