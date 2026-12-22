import { getAddress } from 'viem';
export const QWAP_CHAIN_ID = 19480;
export const QWAP = Object.freeze(Object.fromEntries(Object.entries({
  router: '0x59Ca63b6C1e0B42377edB27d93AA9c1a211f1cb1',
  factory: '0x2654735749D263ae355565a448d75c7D4184646b',
  wqms: '0x9AA510295aC664A3d5A3182a3eFe959DE2B12c34',
  usdc: '0xDd4D61DF875cc613E1372c78827a5f4c2741bf11',
}).map(([key, value]) => [key, getAddress(value.toLowerCase())])));
export const QWAP_TOKENS = Object.freeze([
  { address: QWAP.wqms, decimals: 18, symbol: 'WQMS', name: 'Wrapped QMS' },
  { address: QWAP.usdc, decimals: 6, symbol: 'USDC', name: 'USD Coin' },
  { address: '0x5d1386fc130143f92511bc2d18124d3e414ed429', decimals: 6, symbol: 'USDT', name: 'Tether USD' },
  { address: '0x5ebfe302200a5b22e182a5c0d10444fe44b2a678', decimals: 8, symbol: 'WBTC', name: 'Wrapped BTC' },
  { address: '0x43d7c8434a5290a32c8725224870ad6f85132a31', decimals: 18, symbol: 'WETH', name: 'Wrapped ETH' },
].map((token) => Object.freeze({ ...token, address: getAddress(token.address.toLowerCase()), builtIn: true })));
export const isQwapSupportedChain = (chainId) => Number(chainId) === QWAP_CHAIN_ID;
