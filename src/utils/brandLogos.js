import { QWAP, QWAP_TOKENS } from './qwapConfig.js';

const lower = (value) => String(value || '').toLowerCase();

export const BRAND_LOGOS = Object.freeze({
  quantumsafe: '/brand/quantumsafe.svg',
  qwap: '/brand/qwap.svg',
});

export const CHAIN_LOGOS = Object.freeze({
  19480: '/chains/qms.png',
  84532: '/chains/base.png',
  421614: '/chains/arbitrum.png',
  1: '/chains/ethereum.png',
  137: '/chains/polygon.png',
});

export const WALLET_LOGOS = Object.freeze({
  metamask: '/wallets/metamask.png',
  rabby: '/wallets/rabby.png',
  coinbase: '/wallets/coinbase.png',
  walletconnect: '/wallets/walletconnect.svg',
  brave: '/wallets/brave.svg',
  trust: '/wallets/trust.svg',
  rainbow: '/wallets/rainbow.png',
});

export const TOKEN_LOGOS_BY_SYMBOL = Object.freeze({
  QMS: '/tokens/qms.png',
  WQMS: '/tokens/wqms.png',
  USDC: '/tokens/usdc.svg',
  USDT: '/tokens/usdt.png',
  WBTC: '/tokens/wbtc.png',
  WETH: '/tokens/weth.png',
});

const TOKEN_LOGOS_BY_ADDRESS = {
  native: TOKEN_LOGOS_BY_SYMBOL.QMS,
  [lower(QWAP.wqms)]: TOKEN_LOGOS_BY_SYMBOL.WQMS,
  [lower(QWAP.usdc)]: TOKEN_LOGOS_BY_SYMBOL.USDC,
};

for (const token of QWAP_TOKENS) {
  const key = lower(token.address);
  if (TOKEN_LOGOS_BY_ADDRESS[key]) continue;
  const bySym = TOKEN_LOGOS_BY_SYMBOL[String(token.symbol || '').toUpperCase()];
  if (bySym) TOKEN_LOGOS_BY_ADDRESS[key] = bySym;
}

export { TOKEN_LOGOS_BY_ADDRESS };

export function tokenLogoSrc({ chainId, address, symbol } = {}) {
  const addr = !address || address === 'native' ? 'native' : lower(address);
  if (TOKEN_LOGOS_BY_ADDRESS[addr]) return TOKEN_LOGOS_BY_ADDRESS[addr];
  const bySym = TOKEN_LOGOS_BY_SYMBOL[String(symbol || '').toUpperCase()];
  if (bySym && (addr === 'native' || Number(chainId) === 19480)) return bySym;
  return '';
}

export function chainLogoSrc(chainId) {
  return CHAIN_LOGOS[Number(chainId)] || CHAIN_LOGOS[19480];
}

export function walletLogoSrc(id) {
  return WALLET_LOGOS[String(id || '').toLowerCase()] || '';
}

export function brandLogoSrc(id) {
  return BRAND_LOGOS[String(id || '').toLowerCase()] || BRAND_LOGOS.quantumsafe;
}

function escapeAttr(value) {
  return String(value || '').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}

export function tokenLogoHtml(sym, token = {}, extra = '') {
  const meta = token || {};
  const src = meta.logo || tokenLogoSrc({ address: meta.address, symbol: meta.sym || sym, chainId: meta.chainId });
  const cls = meta.cls || String(sym || 'custom').toLowerCase();
  const extraCls = extra ? ` ${extra}` : '';
  if (src) {
    return `<div class="tlogo ${cls} has-img${extraCls}" style="overflow:hidden"><img src="${escapeAttr(src)}" alt="" draggable="false" width="32" height="32" style="width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;display:block"></div>`;
  }
  const letter = String(meta.sym || sym || '?').replace(/^0x/i, '').replace(/[^A-Za-z0-9]/g, '').slice(0, 1).toUpperCase() || '?';
  return `<div class="tlogo custom letter${extraCls}" aria-hidden="true"><span>${letter}</span></div>`;
}
