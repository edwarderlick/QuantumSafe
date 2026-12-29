import { decodeFunctionData, formatUnits, parseAbiItem, parseEventLogs } from 'viem';
import { QWAP, QWAP_APPROVAL_ABI, QWAP_ROUTER_ABI, WQMS_ABI, qwapToken, isQwapSupportedChain } from './qwap.js';
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const amountText = (amount, token) => token.decimals == null ? `${amount} base units of ${token.symbol}` : `${formatUnits(amount, token.decimals)} ${token.symbol}`;
const TRANSFER_EVENT = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');
const SWAP_EVENT = parseAbiItem('event Swap(address indexed sender, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out, address indexed to)');
const WITHDRAWAL_EVENT = parseAbiItem('event Withdrawal(address indexed src, uint256 wad)');

export function decodeQwapActivity(calls, { chainId, tokens = [] } = {}) {
  if (!isQwapSupportedChain(chainId) || !calls.length) return null;
  const parsed = calls.map((call) => {
    try {
      if (same(call.to, QWAP.wqms)) {
        const { functionName, args } = decodeFunctionData({ abi: WQMS_ABI, data: call.data });
        if (functionName === 'deposit' && call.value > 0n) {
          const native = qwapToken('native');
          const wrapped = qwapToken(QWAP.wqms);
          return { type: 'wrap', title: 'Wrapped QMS -> WQMS', note: amountText(call.value, native),
            amount: native.decimals == null ? undefined : formatUnits(call.value, native.decimals), symbol: native.symbol,
            amountOut: wrapped.decimals == null ? undefined : formatUnits(call.value, wrapped.decimals), symbolOut: wrapped.symbol,
            amountOutExact: true, from: native.symbol, to: wrapped.symbol };
        }
        if (functionName === 'withdraw' && call.value === 0n) {
          const wrapped = qwapToken(QWAP.wqms);
          const native = qwapToken('native');
          return { type: 'unwrap', title: 'Unwrapped WQMS -> QMS', note: amountText(args[0], wrapped),
            amount: wrapped.decimals == null ? undefined : formatUnits(args[0], wrapped.decimals), symbol: wrapped.symbol,
            amountOut: native.decimals == null ? undefined : formatUnits(args[0], native.decimals), symbolOut: native.symbol,
            amountOutExact: true, from: wrapped.symbol, to: native.symbol };
        }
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
          inputToken: input.address, amountIn: amount, outputToken: output.address, nativeOut,
          amount: input.decimals == null ? undefined : formatUnits(amount, input.decimals), symbol: input.symbol,
          amountOutMin: output.decimals == null ? undefined : formatUnits(minimum, output.decimals), symbolOut: output.symbol,
          from: input.symbol, to: output.symbol };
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
  const clean = (metadata) => {
    if (!metadata) return null;
    const out = { type: metadata.type, title: metadata.title, note: metadata.note };
    for (const key of ['amount', 'symbol', 'amountOut', 'amountOutMin', 'symbolOut', 'from', 'to', 'outputToken']) {
      if (metadata[key] != null && metadata[key] !== '') out[key] = metadata[key];
    }
    if (metadata.amountOutExact) out.amountOutExact = true;
    if (metadata.nativeOut) out.nativeOut = true;
    return out;
  };
  if (calls.length === 1) return clean(parsed[0]);
  if (calls.length === 2 && parsed[0]?.type === 'approval' && parsed[1]?.type === 'swap' && same(parsed[0].spender, QWAP.router) && same(parsed[0].inputToken, parsed[1].inputToken) && parsed[0].approvalAmount >= parsed[1].amountIn) {
    return { ...clean(parsed[1]), note: parsed[1].note + ' · Approval batched atomically.' };
  }
  return null;
}

function formatReceived(amount, decimals) {
  if (amount == null || amount <= 0n) return null;
  if (decimals == null) return null;
  return { amountOut: formatUnits(amount, decimals), amountOutExact: true };
}

export function readQwapSwapReceived(logs, { account, outputToken, nativeOut = false, tokens = [], decimals } = {}) {
  if (!logs?.length || !account) return null;
  const native = nativeOut || outputToken === 'native';
  if (native) {
    const wqmsLogs = logs.filter((log) => same(log.address, QWAP.wqms));
    try {
      const withdrawals = parseEventLogs({ abi: [WITHDRAWAL_EVENT], eventName: 'Withdrawal', logs: wqmsLogs, strict: false });
      const last = withdrawals.at(-1);
      if (last?.args?.wad != null) return formatReceived(BigInt(last.args.wad), decimals ?? 18);
    } catch { /* Fall through to the Swap log. */ }
    try {
      const swaps = parseEventLogs({ abi: [SWAP_EVENT], eventName: 'Swap', logs, strict: false });
      const last = swaps.at(-1);
      if (last?.args) {
        const amount0 = BigInt(last.args.amount0Out || 0n);
        const amount1 = BigInt(last.args.amount1Out || 0n);
        const wad = amount0 > 0n && amount1 === 0n ? amount0 : amount1 > 0n && amount0 === 0n ? amount1 : amount0 + amount1;
        return formatReceived(wad, decimals ?? 18);
      }
    } catch { /* Native-out amount stays unknown. */ }
    return null;
  }
  if (!outputToken || outputToken === 'native') return null;
  const token = qwapToken(outputToken, tokens);
  const dec = decimals ?? token.decimals;
  const tokenLogs = logs.filter((log) => same(log.address, token.address));
  try {
    const transfers = parseEventLogs({ abi: [TRANSFER_EVENT], eventName: 'Transfer', logs: tokenLogs, strict: false });
    const incoming = transfers.filter((event) => same(event.args?.to, account) && !same(event.args?.from, account));
    const last = incoming.at(-1);
    if (last?.args?.value != null) return formatReceived(BigInt(last.args.value), dec);
  } catch { /* ERC-20 amount stays unknown. */ }
  return null;
}

export function activityReceivedLabel(item) {
  if (!item || item.success === false || item.unconfirmed) return undefined;
  const type = item.type;
  const sym = String(item.symbolOut || item.to || '').trim();
  const withSym = (prefix, amount) => {
    if (amount == null || amount === '') return undefined;
    return `${prefix}${amount}${sym ? ` ${sym}` : ''}`.trim();
  };
  if (type === 'wrap' || type === 'unwrap') return withSym('+', item.amountOut);
  if (type !== 'swap') return withSym('+', item.amountOut);
  if (item.amountOutExact && item.amountOut) return withSym('+', item.amountOut);
  const min = item.amountOutMin ?? (item.amountOutExact ? undefined : item.amountOut);
  return withSym('Min ', min);
}
