import { decodeFunctionData, formatUnits } from 'viem';
import { QWAP, QWAP_APPROVAL_ABI, QWAP_ROUTER_ABI, WQMS_ABI, qwapToken, isQwapSupportedChain } from './qwap.js';
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const amountText = (amount, token) => token.decimals == null ? `${amount} base units of ${token.symbol}` : `${formatUnits(amount, token.decimals)} ${token.symbol}`;

export function decodeQwapActivity(calls, { chainId, tokens = [] } = {}) {
  if (!isQwapSupportedChain(chainId) || !calls.length) return null;
  const parsed = calls.map((call) => {
    try {
      if (same(call.to, QWAP.wqms)) {
        const { functionName, args } = decodeFunctionData({ abi: WQMS_ABI, data: call.data });
        if (functionName === 'deposit' && call.value > 0n) return { type: 'wrap', title: 'Wrapped QMS -> WQMS', note: amountText(call.value, qwapToken('native')) };
        if (functionName === 'withdraw' && call.value === 0n) return { type: 'unwrap', title: 'Unwrapped WQMS -> QMS', note: amountText(args[0], qwapToken(QWAP.wqms)) };
      }
      if (same(call.to, QWAP.router)) {
        const { functionName, args } = decodeFunctionData({ abi: QWAP_ROUTER_ABI, data: call.data });
        if (!functionName.startsWith('swapExact')) return null;
        const nativeIn = functionName === 'swapExactETHForTokens', nativeOut = functionName === 'swapExactTokensForETH';
        const path = args[nativeIn ? 1 : 2];
        if (path.length < 2 || path.length > 3 || (nativeIn && !same(path[0], QWAP.wqms)) || (nativeOut && !same(path.at(-1), QWAP.wqms)) || (!nativeIn && call.value !== 0n)) return null;
        const input = qwapToken(nativeIn ? 'native' : path[0], tokens), output = qwapToken(nativeOut ? 'native' : path.at(-1), tokens);
        const amount = nativeIn ? call.value : args[0], minimum = args[nativeIn ? 0 : 1];
        return { type: 'swap', title: `Swapped ${input.symbol} -> ${output.symbol} on QWAP`,
          note: `Input: ${amountText(amount, input)} · Minimum output: ${amountText(minimum, output)}`,
          inputToken: input.address, amountIn: amount };
      }
      const { functionName, args } = decodeFunctionData({ abi: QWAP_APPROVAL_ABI, data: call.data });
      if (functionName === 'approve' && call.value === 0n) {
        const token = qwapToken(call.to, tokens), spender = same(args[0], QWAP.router) ? 'QWAP Router' : args[0];
        return { type: args[1] === 0n ? 'revoke' : 'approval', title: args[1] === 0n ? `Revoked ${token.symbol} approval` : `Approved ${token.symbol} for ${spender}`,
          note: `Spender: ${spender} · ${amountText(args[1], token)}`, inputToken: token.address, spender: args[0], approvalAmount: args[1] };
      }
    } catch { /* Unknown selectors are not trades or approvals. */ }
    return null;
  });
  const clean = (metadata) => metadata ? { type: metadata.type, title: metadata.title, note: metadata.note } : null;
  if (calls.length === 1) return clean(parsed[0]);
  if (calls.length === 2 && parsed[0]?.type === 'approval' && parsed[1]?.type === 'swap' && same(parsed[0].spender, QWAP.router) && same(parsed[0].inputToken, parsed[1].inputToken) && parsed[0].approvalAmount >= parsed[1].amountIn) {
    return { ...clean(parsed[1]), note: parsed[1].note + ' · Approval batched atomically.' };
  }
  return null;
}
