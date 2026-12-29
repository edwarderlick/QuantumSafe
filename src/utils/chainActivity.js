import { decodeFunctionData, formatEther } from 'viem';
import { EntryPointABI, QuantumSafeAccountABI } from '../contracts/abis.js';
import { getContractAddresses } from '../contracts/addresses.js';
import { detectValidatorMode } from './hybridValidator.js';
import { decodeAccountCalls } from './accountCalls.js';
import { decodeQwapActivity, readQwapSwapReceived } from './qwapActivity.js';

const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

function nativeRow(recipient, value, data, symbol) {
  return value > 0n && data === '0x'
    ? { recipient, amount: formatEther(value), symbol, tokenAddress: null }
    : null;
}

// Decode display metadata only; never infer transfer amounts from gas or the
// outer transaction's value. Known key-management calls are security activity;
// other unknown calls remain generic.
export function decodeNativeActivity(callData, symbol, { chainId = 19480, tokens = [] } = {}) {
  try {
    const { functionName, args } = decodeFunctionData({ abi: QuantumSafeAccountABI, data: callData });
    if (functionName === 'execute' || functionName === 'executeBatch') {
      const dex = decodeQwapActivity(decodeAccountCalls(callData), { chainId, tokens });
      if (dex) return dex;
    }
    if (functionName === 'proposeValidatorSwitch') {
      const mode = detectValidatorMode(args[0], getContractAddresses(chainId));
      const label = ({pq:'W-OTS+',hybrid:'Hybrid',ecdsa:'ECDSA'})[mode];
      return { type:'switch', title:label ? 'Proposed '+label+' protection' : 'Proposed validator protection', note:'Validator: '+args[0] };
    }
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

export function decodeUserOpActivity(item, transaction, entryPoint, symbol, tokens = []) {
  if (item.success !== true || item.unconfirmed || !same(transaction?.to, entryPoint) || item.nonce == null) return item;
  try {
    const { functionName, args } = decodeFunctionData({ abi: EntryPointABI, data: transaction.input });
    if (functionName !== 'handleOps') return item;
    if (typeof item.nonce === 'number' && !Number.isSafeInteger(item.nonce)) return item;
    const matches = args[0].filter((op) => same(op.sender, item.account) && op.nonce === BigInt(item.nonce));
    if (matches.length !== 1) return item;
    const metadata = decodeNativeActivity(matches[0].callData, symbol, { chainId: item.chainId ?? 19480, tokens });
    return metadata ? { ...item, ...metadata } : item;
  } catch { return item; }
}

export async function enrichChainUserOps({ items, client, entryPoint, symbol, tokens = [] }) {
  const hashes = [...new Set(items.filter((item) => item.userOpHash && item.txHash && item.success === true).map((item) => item.txHash.toLowerCase()))];
  const transactions = new Map();
  // One RPC read per transaction, with bounded concurrency for long histories.
  for (let index = 0; index < hashes.length; index += 8) {
    await Promise.all(hashes.slice(index, index + 8).map(async (hash) => {
      try { transactions.set(hash, await client.getTransaction({ hash })); } catch { /* Keep the event if transaction data is unavailable. */ }
    }));
  }
  const decoded = items.map((item) => item.userOpHash
    ? decodeUserOpActivity(item, transactions.get(item.txHash?.toLowerCase()), entryPoint, symbol, tokens)
    : item);
  const enriched = await applySwapReceipts(decoded, client, tokens);
  const decodedTransactions = new Set(enriched.filter((item) => item.userOpHash && ['send', 'batch', 'swap', 'wrap', 'unwrap', 'approval', 'revoke'].includes(item.type)).map((item) => item.txHash.toLowerCase()));
  const nativeReturns = new Set(enriched.filter((item) => item.userOpHash && ['swap', 'unwrap'].includes(item.type)).map((item) => item.txHash.toLowerCase()));
  // Explorer internal traces repeat these outgoing movements. The decoded
  // operation already carries all native recipients, including batch legs.
  return enriched.filter((item) => !(item.source === 'chain' && !item.userOpHash &&
    ((item.type === 'send' && decodedTransactions.has(item.txHash?.toLowerCase())) || (item.type === 'deposit' && nativeReturns.has(item.txHash?.toLowerCase())))));
}

async function applySwapReceipts(items, client, tokens) {
  if (typeof client?.getTransactionReceipt !== 'function') return items;
  const pending = items.filter((item) => item.type === 'swap' && item.success === true && !item.unconfirmed && item.txHash && !item.amountOutExact);
  const hashes = [...new Set(pending.map((item) => item.txHash.toLowerCase()))];
  if (!hashes.length) return items;
  const receipts = new Map();
  for (let index = 0; index < hashes.length; index += 8) {
    await Promise.all(hashes.slice(index, index + 8).map(async (hash) => {
      try { receipts.set(hash, await client.getTransactionReceipt({ hash })); } catch { /* Keep the swap; label the minimum. */ }
    }));
  }
  return items.map((item) => {
    if (item.type !== 'swap' || item.amountOutExact || item.success !== true || item.unconfirmed) return item;
    const receipt = receipts.get(item.txHash?.toLowerCase());
    if (!receipt?.logs?.length) return item;
    const received = readQwapSwapReceived(receipt.logs, {
      account: item.account,
      outputToken: item.outputToken,
      nativeOut: item.nativeOut || item.outputToken === 'native',
      tokens,
    });
    return received ? { ...item, ...received } : item;
  });
}
