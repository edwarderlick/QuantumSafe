import { decodeFunctionData, decodeFunctionResult, encodeFunctionData, getAddress, isAddress } from 'viem';
import { QuantumSafeAccountABI } from '../contracts/abis.js';

export function normalizeAccountCalls(calls) {
  if (!Array.isArray(calls) || calls.length < 1 || calls.length > 20) throw new Error('Choose between 1 and 20 contract calls.');
  return calls.map((call) => {
    if (!isAddress(call.to || '', { strict: false }) || /^0x0{40}$/i.test(call.to)) throw new Error('Invalid contract destination.');
    const value = BigInt(call.value ?? 0);
    if (value < 0n || value >= 2n ** 256n || !/^0x(?:[a-f\d]{2})*$/i.test(call.data || '')) throw new Error('Invalid contract call.');
    return { to: getAddress(call.to), value, data: call.data };
  });
}
export function encodeAccountCalls(calls) {
  const plan = normalizeAccountCalls(calls);
  return encodeFunctionData({ abi: QuantumSafeAccountABI, functionName: plan.length === 1 ? 'execute' : 'executeBatch', args: plan.length === 1 ? [plan[0].to, plan[0].value, plan[0].data] : [plan.map((c) => c.to), plan.map((c) => c.value), plan.map((c) => c.data)] });
}
export function decodeAccountCalls(callData) {
  const decoded = decodeFunctionData({ abi: QuantumSafeAccountABI, data: callData });
  if (decoded.functionName === 'execute') return normalizeAccountCalls([{ to: decoded.args[0], value: decoded.args[1], data: decoded.args[2] }]);
  if (decoded.functionName !== 'executeBatch') throw new Error('Only account execution calls are supported.');
  const [to, value, data] = decoded.args;
  if (to.length !== value.length || to.length !== data.length) throw new Error('Mismatched contract call arrays.');
  return normalizeAccountCalls(to.map((target, i) => ({ to: target, value: value[i], data: data[i] })));
}
export async function preflightAccountCalls({ client, accountAddress, entryPoint, calls }) {
  const plan = normalizeAccountCalls(calls), callData = encodeAccountCalls(plan);
  const response = await client.call({ account: entryPoint, to: accountAddress, data: callData });
  const raw = typeof response === 'string' ? response : response?.data;
  const result = decodeFunctionResult({ abi: QuantumSafeAccountABI, functionName: plan.length === 1 ? 'execute' : 'executeBatch', data: raw });
  const results = plan.length === 1 ? [result] : result;
  if (results.length !== plan.length) throw new Error('The contract simulation returned incomplete results.');
  plan.forEach((call, i) => {
    // approve has the same optional-bool return rules as ERC-20 transfer.
    const returned = results[i];
    if (call.data.slice(0, 10).toLowerCase() === '0x095ea7b3' && returned !== '0x' && (!/^0x[0-9a-f]{64}$/i.test(returned || '') || BigInt(returned) !== 1n)) throw new Error('The token rejected its approval. No one-time signature was used.');
  });
  return plan;
}
