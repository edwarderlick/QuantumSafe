import { decodeAbiParameters, decodeFunctionData, decodeFunctionResult, encodeFunctionData, formatUnits, getAddress, isAddress, parseAbi, parseUnits } from 'viem';
import { ERC20_ABI, NATIVE_ASSET_ID } from './tokens.js';
import { usesWots } from './hybridValidator.js';

export const MIN_BATCH_RECIPIENTS = 2;
export const MAX_BATCH_RECIPIENTS = 10;
export const MAX_CONTRACT_BATCH = 20;
export const BATCH_ACCOUNT_ABI = parseAbi(['function executeBatch(address[] targets, uint256[] values, bytes[] datas) returns (bytes[] results)']);
const ZERO = `0x${'00'.repeat(20)}`;
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

function fail(message) { const error = new Error(message); error.code = 'BATCH_INVALID'; throw error; }

export function normalizeBatchRow(row, { tokens = [], nativeSymbol = 'QMS', accountAddress = '' } = {}, index = 0) {
  const prefix = `Recipient ${index + 1}: `;
  const recipient = String(row?.recipient || '').trim();
  if (!isAddress(recipient, { strict: false }) || same(recipient, ZERO) || same(recipient, accountAddress)) fail(prefix + 'choose a valid, non-zero, non-self address.');
  const assetId = row.assetId || NATIVE_ASSET_ID;
  const native = assetId === NATIVE_ASSET_ID;
  const token = native ? null : tokens.find((t) => same(t.address, assetId));
  if (!native && !token) fail(prefix + 'choose a saved token on this account and network.');
  const decimals = native ? 18 : Number(token.decimals);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) fail(prefix + 'invalid asset decimals.');
  const amount = String(row.amount ?? '').trim();
  // parseUnits rounds excess decimal places; batch review must never hide rounding.
  if (!/^\d+(?:\.\d+)?$/.test(amount) || (amount.split('.')[1]?.length || 0) > decimals) fail(prefix + 'enter a positive decimal amount within the asset precision.');
  const amountWei = parseUnits(amount, decimals);
  if (amountWei <= 0n || amountWei >= 2n ** 256n) fail(prefix + 'amount must be a positive uint256 value.');
  return { recipient: getAddress(recipient), assetId: native ? NATIVE_ASSET_ID : getAddress(token.address),
    tokenAddress: native ? null : getAddress(token.address), decimals, symbol: native ? nativeSymbol : token.symbol,
    amount: formatUnits(amountWei, decimals), amountWei };
}

export function normalizeBatchRows(rows, options = {}) {
  if (!Array.isArray(rows) || rows.length < MIN_BATCH_RECIPIENTS || rows.length > MAX_BATCH_RECIPIENTS) fail('A batch needs 2 to 10 recipient rows.');
  return rows.map((row, index) => normalizeBatchRow(row, options, index));
}

export function aggregateBatchTotals(legs) {
  const totals = new Map();
  for (const leg of legs) {
    const id = leg.assetId.toLowerCase();
    const previous = totals.get(id);
    const amountWei = (previous?.amountWei || 0n) + leg.amountWei;
    if (amountWei >= 2n ** 256n) fail('The total exceeds the asset uint256 limit.');
    totals.set(id, { assetId: leg.assetId, tokenAddress: leg.tokenAddress, symbol: leg.symbol, decimals: leg.decimals, amountWei, amount: formatUnits(amountWei, leg.decimals) });
  }
  return [...totals.values()];
}

export function validateBatchBalances(legs, { nativeBalance = 0n, tokenBalances = {}, gasReserve = 0n, sponsored = false } = {}) {
  for (const total of aggregateBatchTotals(legs)) {
    const balance = total.tokenAddress ? tokenBalances[total.tokenAddress.toLowerCase()] : nativeBalance;
    if (balance == null || total.amountWei > BigInt(balance)) fail(`Not enough ${total.symbol} for the combined batch total.`);
  }
  const native = aggregateBatchTotals(legs).find((t) => t.assetId === NATIVE_ASSET_ID)?.amountWei || 0n;
  if (!sponsored && native + BigInt(gasReserve) > BigInt(nativeBalance)) fail('Keep enough native token for the entire batch and UserOp gas.');
  return true;
}

export function pqBatchSavings(rowCount, mode) {
  if (!Number.isInteger(rowCount) || rowCount < MIN_BATCH_RECIPIENTS || rowCount > MAX_BATCH_RECIPIENTS) fail('A batch needs 2 to 10 recipient rows.');
  return usesWots(mode) ? { leavesUsed: 1, leavesSaved: rowCount - 1 } : { leavesUsed: 0, leavesSaved: 0 };
}

export function encodeBatchTransfer(legs) {
  if (!Array.isArray(legs) || legs.length < MIN_BATCH_RECIPIENTS || legs.length > MAX_BATCH_RECIPIENTS) fail('A batch needs 2 to 10 recipient rows.');
  const targets = legs.map((leg) => leg.tokenAddress || leg.recipient);
  const values = legs.map((leg) => leg.tokenAddress ? 0n : leg.amountWei);
  const datas = legs.map((leg) => leg.tokenAddress ? encodeFunctionData({ abi: ERC20_ABI, functionName: 'transfer', args: [leg.recipient, leg.amountWei] }) : '0x');
  return { targets, values, datas, callData: encodeFunctionData({ abi: BATCH_ACCOUNT_ABI, functionName: 'executeBatch', args: [targets, values, datas] }) };
}

// Metadata is display-only and JSON-safe. Signing always uses encoded callData.
export function batchMetadata(legs) {
  return { rows: legs.map(({ amountWei, ...row }) => row), totals: aggregateBatchTotals(legs).map(({ amountWei, ...total }) => total) };
}

export function decodeBatchTransfer(callData) {
  const { functionName, args } = decodeFunctionData({ abi: BATCH_ACCOUNT_ABI, data: callData });
  if (functionName !== 'executeBatch') fail('This is not a batch transfer.');
  const [targets, values, datas] = args;
  if (targets.length < 2 || targets.length > 10 || targets.length !== values.length || values.length !== datas.length) fail('Invalid batch arrays.');
  const transfers = targets.map((target, i) => {
    if (datas[i] === '0x') return { recipient: target, tokenAddress: null, amountWei: values[i] };
    if (values[i] !== 0n) fail('Token transfers cannot include native value.');
    const tokenCall = decodeFunctionData({ abi: ERC20_ABI, data: datas[i] });
    if (tokenCall.functionName !== 'transfer' || datas[i].length !== 138) fail('Only token transfers are supported in batch sends.');
    return { recipient: tokenCall.args[0], tokenAddress: target, amountWei: tokenCall.args[1] };
  });
  return { targets, values, datas, transfers, callData };
}

function checkTokenReturn(data) {
  if (data === '0x') return;
  if (!/^0x[0-9a-f]{64}$/i.test(data || '') || BigInt(data) !== 1n) fail('An ERC-20 transfer returned false or malformed data. No new PQ leaf was signed.');
}

// Simulate all ordered transfers together from the trusted EntryPoint caller.
// Append read-only balanceOf calls in chunks, keeping every simulation <= 20
// calls. This catches silent no-op/fee tokens and cumulative balance failures.
export async function preflightBatchTransfer({ client, accountAddress, entryPoint, callData }) {
  const plan = decodeBatchTransfer(callData);
  const endpoints = new Map();
  for (const leg of plan.transfers) {
    if (!leg.tokenAddress) continue;
    for (const [address, delta] of [[accountAddress, -leg.amountWei], [leg.recipient, leg.amountWei]]) {
      const id = `${leg.tokenAddress.toLowerCase()}:${address.toLowerCase()}`;
      const prev = endpoints.get(id);
      endpoints.set(id, { tokenAddress: leg.tokenAddress, address, delta: (prev?.delta || 0n) + delta });
    }
  }
  const checks = await Promise.all([...endpoints.values()].map(async (check) => ({ ...check,
    before: await client.readContract({ address: check.tokenAddress, abi: ERC20_ABI, functionName: 'balanceOf', args: [check.address] }),
  })));
  const chunkSize = MAX_CONTRACT_BATCH - plan.targets.length;
  const chunks = checks.length ? Array.from({ length: Math.ceil(checks.length / chunkSize) }, (_, i) => checks.slice(i * chunkSize, (i + 1) * chunkSize)) : [[]];
  for (const chunk of chunks) {
    const args = [
      [...plan.targets, ...chunk.map((c) => c.tokenAddress)], [...plan.values, ...chunk.map(() => 0n)],
      [...plan.datas, ...chunk.map((c) => encodeFunctionData({ abi: ERC20_ABI, functionName: 'balanceOf', args: [c.address] }))],
    ];
    const response = await client.call({ account: entryPoint, to: accountAddress, data: encodeFunctionData({ abi: BATCH_ACCOUNT_ABI, functionName: 'executeBatch', args }) });
    const raw = typeof response === 'string' ? response : response?.data;
    const results = decodeFunctionResult({ abi: BATCH_ACCOUNT_ABI, functionName: 'executeBatch', data: raw });
    if (results.length !== args[0].length) fail('The batch simulation returned an incomplete result.');
    plan.transfers.forEach((leg, i) => { if (leg.tokenAddress) checkTokenReturn(results[i]); });
    chunk.forEach((check, i) => {
      const data = results[plan.targets.length + i];
      if (!/^0x[0-9a-f]{64}$/i.test(data || '') || decodeAbiParameters([{ type: 'uint256' }], data)[0] !== check.before + check.delta) fail('The token balance movements do not match the batch. No new PQ leaf was signed.');
    });
  }
  return { ...plan, checks };
}

export async function verifyMinedBatchTokens(client, checks, blockNumber) {
  try {
    const results = await Promise.all(checks.map(async (check) => {
      const after = await client.readContract({ address: check.tokenAddress, abi: ERC20_ABI, functionName: 'balanceOf', args: [check.address], blockNumber });
      return after === check.before + check.delta;
    }));
    return results.every(Boolean);
  } catch { return false; }
}
