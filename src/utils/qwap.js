import { encodeFunctionData, formatUnits, getAddress, isAddress, parseAbi } from 'viem';
import { createReadCache } from './readCache.js';
import { QWAP, QWAP_TOKENS, isQwapSupportedChain } from './qwapConfig.js';
export { QWAP, QWAP_TOKENS, isQwapSupportedChain } from './qwapConfig.js';

export const QWAP_ROUTER_ABI = parseAbi([
  'function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)',
  'function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
  'function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
  'function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
]);
export const WQMS_ABI = parseAbi(['function deposit() payable', 'function withdraw(uint256 amount)']);
export const QWAP_APPROVAL_ABI = parseAbi([
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
]);
export const QWAP_FACTORY_ABI = parseAbi(['function getPair(address tokenA, address tokenB) view returns (address pair)']);
export const QWAP_PAIR_ABI = parseAbi(['function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)']);
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
function requireQms(chainId) { if (!isQwapSupportedChain(chainId)) throw new Error('QWAP is available on QMS Testnet only.'); }
function address(value) {
  if (!isAddress(value || '', { strict: false }) || /^0x0{40}$/i.test(value)) throw new Error('Choose a valid token or wallet address.');
  return getAddress(value);
}
function uint(value) {
  const n = BigInt(value);
  if (n <= 0n || n >= 2n ** 256n) throw new Error('Enter a positive token amount.');
  return n;
}
export function qwapToken(value, tokens = []) {
  const id = typeof value === 'object' ? value?.address : value;
  if (id === 'native') return { address: 'native', symbol: 'QMS', decimals: 18 };
  const normalized = address(id);
  return QWAP_TOKENS.find((token) => same(token.address, normalized)) || tokens.find((token) => same(token.address, normalized)) || { address: normalized, symbol: normalized.slice(0, 6) + '…' + normalized.slice(-4), decimals: null };
}
export function qwapMode(tokenIn, tokenOut) {
  const a = qwapToken(tokenIn).address, b = qwapToken(tokenOut).address;
  if (same(a, b)) throw new Error('Choose two different assets.');
  return a === 'native' && same(b, QWAP.wqms) ? 'wrap' : b === 'native' && same(a, QWAP.wqms) ? 'unwrap' : 'swap';
}
const underlying = (token) => token.address === 'native' ? QWAP.wqms : token.address;
export function qwapMinOut(amount, slippageBps = 100) {
  if (!Number.isInteger(slippageBps) || slippageBps < 10 || slippageBps > 1000) throw new Error('Choose slippage between 0.1% and 10%.');
  return uint(amount) * BigInt(10000 - slippageBps) / 10000n;
}
async function amountsOut(client, amount, path) {
  const amounts = await client.readContract({ address: QWAP.router, abi: QWAP_ROUTER_ABI, functionName: 'getAmountsOut', args: [amount, path] });
  if (!Array.isArray(amounts) || amounts.length !== path.length || amounts[0] !== amount || amounts.some((n) => typeof n !== 'bigint' || n <= 0n)) throw new Error('No liquidity for this route.');
  return amounts;
}
async function hopReserves(client, tokenA, tokenB) {
  try {
    const pair = await client.readContract({ address: QWAP.factory, abi: QWAP_FACTORY_ABI, functionName: 'getPair', args: [tokenA, tokenB] });
    if (!isAddress(pair || '', { strict: false }) || /^0x0{40}$/i.test(pair)) return null;
    const [reserve0, reserve1] = await client.readContract({ address: pair, abi: QWAP_PAIR_ABI, functionName: 'getReserves' });
    const r0 = BigInt(reserve0), r1 = BigInt(reserve1);
    if (r0 <= 0n || r1 <= 0n) return null;
    return tokenA.toLowerCase() < tokenB.toLowerCase() ? { reserveIn: r0, reserveOut: r1 } : { reserveIn: r1, reserveOut: r0 };
  } catch {
    return null;
  }
}
async function priceImpactFromPools(client, amountIn, path, amountOutWei) {
  try {
    let spot = amountIn;
    for (let i = 0; i < path.length - 1; i++) {
      const hop = await hopReserves(client, path[i], path[i + 1]);
      if (!hop) return null;
      spot = spot * hop.reserveOut / hop.reserveIn;
    }
    if (spot <= 0n) return null;
    const delta = spot > amountOutWei ? spot - amountOutWei : 0n;
    return Number(delta * 10000n / spot) / 100;
  } catch {
    return null;
  }
}
export async function quoteQwapSwap({ client, chainId = 19480, tokenIn, tokenOut, amountInWei, slippageBps = 100, tokens = [] }) {
  requireQms(chainId);
  const amount = uint(amountInWei), input = qwapToken(tokenIn, tokens), output = qwapToken(tokenOut, tokens);
  const mode = qwapMode(tokenIn, tokenOut);
  qwapMinOut(amount, slippageBps);
  let path = [], amountOutWei = amount, priceImpact = 0;
  if (mode === 'swap') {
    const a = underlying(input), b = underlying(output);
    const candidates = [[a, b]];
    if (!same(a, QWAP.wqms) && !same(b, QWAP.wqms)) candidates.push([a, QWAP.wqms, b]);
    const routes = await Promise.all(candidates.map(async (route) => {
      try { const amounts = await amountsOut(client, amount, route); return { path: route, out: amounts.at(-1) }; } catch { return null; }
    }));
    const best = routes.filter(Boolean).sort((a, b) => a.out > b.out ? -1 : a.out < b.out ? 1 : 0)[0];
    if (!best) throw new Error('No liquidity route is available. Try another pair or a smaller amount.');
    path = best.path; amountOutWei = best.out;
    priceImpact = await priceImpactFromPools(client, amount, path, amountOutWei);
  }
  const amountOutMin = mode === 'swap' ? qwapMinOut(amountOutWei, slippageBps) : amountOutWei;
  if (amountOutMin <= 0n) throw new Error('This amount is too small after slippage.');
  const rate = input.decimals != null && output.decimals != null ? Number(formatUnits(amountOutWei, output.decimals)) / Number(formatUnits(amount, input.decimals)) : null;
  return { mode, path, amountInWei: amount, amountOutWei, amountOutMin, slippageBps, rate, priceImpact, feeBps: mode === 'swap' ? 30 * (path.length - 1) : 0, quotedAt: Date.now() };
}

export function buildQwapSwapCalls({ smartAccountAddress, tokenIn, tokenOut, amountInWei, amountOutMin, path = [], deadlineSeconds = 1200, currentAllowance = 0n, chainId = 19480, nowSeconds = Math.floor(Date.now() / 1000) }) {
  requireQms(chainId);
  const owner = address(smartAccountAddress), amount = uint(amountInWei), mode = qwapMode(tokenIn, tokenOut);
  const input = qwapToken(tokenIn), output = qwapToken(tokenOut);
  if (mode === 'wrap') return [{ to: QWAP.wqms, value: amount, data: encodeFunctionData({ abi: WQMS_ABI, functionName: 'deposit' }) }];
  if (mode === 'unwrap') return [{ to: QWAP.wqms, value: 0n, data: encodeFunctionData({ abi: WQMS_ABI, functionName: 'withdraw', args: [amount] }) }];
  const minimum = uint(amountOutMin);
  if (!Number.isInteger(deadlineSeconds) || deadlineSeconds < 60 || deadlineSeconds > 3600 || !Number.isSafeInteger(nowSeconds) || nowSeconds < 0) throw new Error('Choose a swap deadline between 1 and 60 minutes.');
  if (![2, 3].includes(path.length) || !same(path[0], underlying(input)) || !same(path.at(-1), underlying(output)) || (path.length === 3 && !same(path[1], QWAP.wqms))) throw new Error('The swap route does not match the selected assets.');
  path = path.map(address);
  if (new Set(path.map((p) => p.toLowerCase())).size !== path.length) throw new Error('The swap route repeats a token.');
  const deadline = BigInt(nowSeconds + deadlineSeconds), calls = [];
  if (input.address !== 'native' && BigInt(currentAllowance) < amount) calls.push({ to: input.address, value: 0n, data: encodeFunctionData({ abi: QWAP_APPROVAL_ABI, functionName: 'approve', args: [QWAP.router, amount] }) });
  const nativeIn = input.address === 'native', nativeOut = output.address === 'native';
  calls.push({ to: QWAP.router, value: nativeIn ? amount : 0n, data: encodeFunctionData({ abi: QWAP_ROUTER_ABI, functionName: nativeIn ? 'swapExactETHForTokens' : nativeOut ? 'swapExactTokensForETH' : 'swapExactTokensForTokens', args: nativeIn ? [minimum, path, owner, deadline] : [amount, minimum, path, owner, deadline] }) });
  return calls;
}

const priceCaches = new WeakMap();
export async function fetchQwapUsdPrices(client, chainId) {
  if (!isQwapSupportedChain(chainId) || !client) return {};
  if (!priceCaches.has(client)) priceCaches.set(client, createReadCache());
  return priceCaches.get(client)('prices', async () => {
    const prices = {};
    await Promise.all(QWAP_TOKENS.filter((token) => !same(token.address, QWAP.usdc)).map(async (token) => {
      try {
        const quote = await quoteQwapSwap({ client, chainId, tokenIn: token.address, tokenOut: QWAP.usdc, amountInWei: 10n ** BigInt(token.decimals) });
        const price = Number(formatUnits(quote.amountOutWei, 6));
        if (Number.isFinite(price) && price > 0) prices[token.address.toLowerCase()] = price;
      } catch { /* Missing pools have no displayed price. */ }
    }));
    if (!Object.keys(prices).length) return {};
    prices[QWAP.usdc.toLowerCase()] = 1;
    if (prices[QWAP.wqms.toLowerCase()]) prices.native = prices[QWAP.wqms.toLowerCase()];
    return prices;
  });
}
