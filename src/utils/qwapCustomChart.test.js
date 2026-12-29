import test from 'node:test';import assert from 'node:assert/strict';import{poolPriceUsd}from'./qwapChart.js';import{QWAP,QWAP_TOKENS}from'./qwapConfig.js';
test('custom pools quoted in WETH are priced through WETH/QMS and QMS/USDC without fabricated prices',()=>{
 const address='0x7777777777777777777777777777777777777777',weth=QWAP_TOKENS.find(t=>t.symbol==='WETH');
 assert.equal(poolPriceUsd({token:{address,decimals:18},quoteToken:weth,baseState:{token0:address,reserve0:10n**18n,reserve1:2n*10n**18n},quoteState:{token0:QWAP.wqms,reserve0:2n*10n**18n,reserve1:1000000n},bridgeState:{token0:weth.address,reserve0:10n**18n,reserve1:4n*10n**18n},bridgeQuoteToken:{address:QWAP.wqms,decimals:18}}),4);
});
