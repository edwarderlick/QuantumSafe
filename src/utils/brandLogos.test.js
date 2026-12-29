import test from 'node:test';
import assert from 'node:assert/strict';
import { QWAP, QWAP_TOKENS } from './qwapConfig.js';
import { tokenLogoSrc, tokenLogoHtml, walletLogoSrc, chainLogoSrc, brandLogoSrc } from './brandLogos.js';

test('known QMS Testnet tokens map by contract address, not by a colliding custom symbol', () => {
  assert.equal(tokenLogoSrc({ address: 'native', symbol: 'QMS' }), '/tokens/qms.png');
  assert.equal(tokenLogoSrc({ address: QWAP.wqms, symbol: 'WQMS' }), '/tokens/wqms.png');
  assert.equal(tokenLogoSrc({ address: QWAP.usdc, symbol: 'USDC' }), '/tokens/usdc.svg');
  const usdt = QWAP_TOKENS.find((t) => t.symbol === 'USDT');
  const wbtc = QWAP_TOKENS.find((t) => t.symbol === 'WBTC');
  const weth = QWAP_TOKENS.find((t) => t.symbol === 'WETH');
  assert.equal(tokenLogoSrc({ address: usdt.address, symbol: 'USDT' }), '/tokens/usdt.png');
  assert.equal(tokenLogoSrc({ address: wbtc.address, symbol: 'WBTC' }), '/tokens/wbtc.png');
  assert.equal(tokenLogoSrc({ address: weth.address, symbol: 'WETH' }), '/tokens/weth.png');
  assert.equal(tokenLogoSrc({ address: '0x1111111111111111111111111111111111111111', symbol: 'USDC' }), '');
});

test('custom tokens without an official logo use a letter fallback', () => {
  const html = tokenLogoHtml('SAM', { sym: 'SAM', address: '0x1111111111111111111111111111111111111111', cls: 'custom' });
  assert.match(html, /tlogo custom letter/);
  assert.match(html, />S</);
  assert.doesNotMatch(html, /<img/);
});

test('official token logos constrain image size so shadow DOM pickers cannot overflow', () => {
  const html = tokenLogoHtml('QMS', { sym: 'QMS', cls: 'qms', logo: '/tokens/qms.png' });
  assert.match(html, /object-fit:contain/);
  assert.match(html, /max-width:100%/);
});

test('wallet, chain and product marks use the shared local assets', () => {
  assert.equal(walletLogoSrc('metamask'), '/wallets/metamask.png');
  assert.equal(walletLogoSrc('walletconnect'), '/wallets/walletconnect.svg');
  assert.equal(chainLogoSrc(19480), '/chains/qms.png');
  assert.equal(chainLogoSrc(84532), '/chains/base.png');
  assert.equal(chainLogoSrc(421614), '/chains/arbitrum.png');
  assert.equal(chainLogoSrc(1), '/chains/ethereum.png');
  assert.equal(chainLogoSrc(137), '/chains/polygon.png');
  assert.equal(brandLogoSrc('quantumsafe'), '/brand/quantumsafe.svg');
  assert.equal(brandLogoSrc('qwap'), '/brand/qwap.svg');
});
