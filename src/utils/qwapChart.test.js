import test from 'node:test';import assert from 'node:assert/strict';
import {truncateAssetBalance,assetBalanceView,priceChange,normalizeChartPoints,parseQwapApiHistory,chartPaths,poolPriceUsd,parsePoolChartEvents,readQwapChart,readQwapSpot,readPortfolio24h} from './qwapChart.js';
import {QWAP,QWAP_TOKENS} from './qwapConfig.js';
const token={address:QWAP.wqms,decimals:18},quoteToken={address:QWAP.usdc,decimals:6};
const state={token0:QWAP.wqms,reserve0:2n*10n**18n,reserve1:1000000n};
test('24h change revalues current holdings at the historical cutoff, without scanning logs',async()=>{
 const pair='0x'+'66'.repeat(20),reads=[];let blocks=0;
 const client={getBlock:async({blockNumber=10000n}={})=>{blocks++;return {number:blockNumber,timestamp:blockNumber*10n};},getLogs:()=>assert.fail('No log scanning'),readContract:async args=>{
  if(args.functionName==='getPair')return pair;
  if(args.functionName==='token0')return QWAP.wqms;
  reads.push(args.blockNumber);return [2n*10n**18n,1000000n,0];
 }};
 const holding={...token,balanceWei:2n*10n**18n,price:.75};
 let result=await readPortfolio24h({client,tokens:{QMS:holding}});
 assert.equal(result.absolute,.5);assert.equal(result.percent,50);assert.deepEqual(reads,[1360n]);
 assert.ok(blocks<=4,'Regular block times should need at most four block reads');const firstBlocks=blocks;
 // More tokens increase the dollar movement, but do not change the market return.
 result=await readPortfolio24h({client,tokens:{QMS:{...holding,balanceWei:4n*10n**18n}}});
 assert.equal(result.absolute,1);assert.equal(result.percent,50);
 assert.equal(blocks,firstBlocks);assert.equal(reads.length,1,'Balance changes reuse historical prices');
 result=await readPortfolio24h({client,tokens:{QMS:{...holding,price:.25}}});assert.equal(result.absolute,-.5);assert.equal(result.percent,-50);
 result=await readPortfolio24h({client,tokens:{QMS:{...holding,price:.5}}});assert.equal(result.absolute,0);assert.equal(result.percent,0);
 await assert.rejects(readPortfolio24h({client,tokens:{QMS:{...holding,price:0}}}),/current prices/);
 await assert.rejects(readPortfolio24h({client:{...client,readContract:async a=>a.functionName==='getReserves'?Promise.reject(Error('Archive unavailable')):client.readContract(a)},tokens:{QMS:holding}}),/Archive unavailable/);
 await assert.rejects(readPortfolio24h({client:{...client,getBlock:async()=>({number:100n,timestamp:1000n})},tokens:{QMS:holding}}),/24h history unavailable/);
 const controller=new AbortController();controller.abort();await assert.rejects(readPortfolio24h({client,tokens:{QMS:holding},signal:controller.signal}),{name:'AbortError'});
 assert.deepEqual(await readPortfolio24h({client,tokens:{}}),{absolute:0,percent:0});
});
test('current QWAP price reads current reserves without scanning logs or old blocks',async()=>{
 const calls=[],pair='0x'+'55'.repeat(20),client={getBlock:async args=>{assert.equal(args,undefined);calls.push('head');return {number:500n,timestamp:5000n};},getLogs:()=>assert.fail('Spot prices never need logs'),readContract:async args=>{calls.push(args.functionName);if(args.functionName==='getPair')return pair;if(args.functionName==='token0')return QWAP.wqms;assert.equal(args.blockNumber,500n);return [2n*10n**18n,1000000n,0];}};
 const result=await readQwapSpot({client,token});assert.equal(result.price,.5);assert.equal(result.asOf,5000000);assert.equal(result.source,'QWAP reserves');assert.deepEqual(calls.sort(),['getPair','getReserves','head','token0'].sort());
 const aborted=new AbortController();aborted.abort();await assert.rejects(readQwapSpot({client,token,signal:aborted.signal}),{name:'AbortError'});
});

test('24h history coalesces native/wrapped reads and persists only reusable prices',async()=>{
 const rows=new Map(),storage={getItem:key=>rows.get(key)||null,setItem:(key,value)=>rows.set(key,value)};
 const pair='0x'+'77'.repeat(20);let reserves=0,blocks=0;
 const client={getBlock:async({blockNumber=10000n}={})=>{blocks++;return {number:blockNumber,timestamp:blockNumber*10n};},readContract:async args=>{
  if(args.functionName==='getPair')return pair;if(args.functionName==='token0')return QWAP.wqms;reserves++;return [2n*10n**18n,1000000n,0];
 }};
 const holdings={QMS:{...token,address:'native',balanceExact:'2',price:.75},WQMS:{...token,balanceExact:'2',price:.75}};
 const [first,second]=await Promise.all([readPortfolio24h({client,tokens:holdings,storage}),readPortfolio24h({client,tokens:holdings,storage})]);
 assert.equal(first.absolute,1);assert.deepEqual(first,second);assert.equal(reserves,1);assert.ok(blocks<=4);assert.equal(rows.size,1);
 const coldClient={getBlock:()=>assert.fail('Fresh persisted prices avoid another block search'),readContract:()=>assert.fail('Fresh persisted prices avoid reserve reads')};
 const restored=await readPortfolio24h({client:coldClient,tokens:{QMS:{...holdings.QMS,balanceExact:'4',price:1}},storage});
 assert.equal(restored.absolute,2);assert.equal(restored.percent,100);
 const serialized=[...rows.values()][0];assert.doesNotMatch(serialized,/balance|amount|owner/);
 const expired=JSON.parse(serialized);expired.at=Date.now()-61000;rows.set([...rows.keys()][0],JSON.stringify(expired));
 const freshClient={...client};await readPortfolio24h({client:freshClient,tokens:holdings,storage});assert.equal(reserves,2);
});

test('24h cutoff remains correct when block intervals change',async()=>{
 const stamp=n=>n<=1000n?n*4n:4000n+(n-1000n)*10n;
 const pair='0x'+'88'.repeat(20);let historicalBlock;
 const client={getBlock:async({blockNumber=10000n}={})=>({number:blockNumber,timestamp:stamp(blockNumber)}),readContract:async args=>{
  if(args.functionName==='getPair')return pair;if(args.functionName==='token0')return QWAP.wqms;historicalBlock=args.blockNumber;return [2n*10n**18n,1000000n,0];
 }};
 await readPortfolio24h({client,tokens:{QMS:{...token,balanceExact:'2',price:.75}}});
 const cutoff=stamp(10000n)-86400n;assert.ok(stamp(historicalBlock)<=cutoff);assert.ok(stamp(historicalBlock+1n)>cutoff);
});
test('token balance truncation never rounds up and preserves an exact bigint tooltip',()=>{
 for(const [a,b]of [['2.299998999999999999','2.299998'],['0.000000999','0'],['1.999999999','1.999999'],['10000000000000000000.123456789','10000000000000000000.123456'],['0.1','0.1'],['15.000000','15']])assert.equal(truncateAssetBalance(a),b);
 const b=assetBalanceView({balanceWei:2299998999999999999n,decimals:18});assert.equal(b.display,'2.299998');assert.equal(b.exact,'2.299998999999999999');assert.throws(()=>truncateAssetBalance('NaN'));
 assert.equal(assetBalanceView({balanceWei:12345678n,decimals:8}).display,'0.123456');
});
test('price change uses first and last valid observations and never invents a missing comparison',()=>{
 assert.deepEqual(priceChange([{price:2},{price:3}]),{current:3,absolute:1,percent:50});assert.deepEqual(priceChange([{price:4},{price:3}]),{current:3,absolute:-1,percent:-25});assert.equal(priceChange([{price:0},{price:2}]).percent,null);assert.equal(priceChange([]).current,null);assert.equal(priceChange([{price:1},{price:1+Number.EPSILON}]).absolute,0);
});
test('chart parser sorts and deduplicates real QWAP observations and rejects malformed data',()=>{
 const points=parseQwapApiHistory({points:[{timestamp:'2026-12-29T02:00:00Z',price:'2.5'},{timestamp:'2026-12-29T01:00:00Z',price:'2'},{timestamp:'invalid',price:'5'},{timestamp:'2026-12-29T03:00:00Z',price:null},{timestamp:'2026-12-29T02:00:00Z',price:'3'}]});assert.equal(points.length,2);assert.equal(points[0].price,2);assert.equal(points[1].price,3);assert.deepEqual(normalizeChartPoints(null),[]);const path=chartPaths(points);assert.match(path.line,/^M .* C /);assert.match(path.area,/ Z$/);assert.doesNotMatch(path.line,/NaN|Infinity/);assert.equal(chartPaths([points[0]]).area,'');assert.ok(chartPaths([points[0]]).point);
});
test('Sync reserve ordering handles decimals, inverse token order, and QMS-to-USDC quotation',()=>{
 assert.equal(poolPriceUsd({baseState:state,quoteState:state,token,quoteToken}),.5);
 assert.equal(poolPriceUsd({baseState:{token0:QWAP.usdc,reserve0:state.reserve1,reserve1:state.reserve0},quoteState:state,token,quoteToken}),.5);
 const weth=QWAP_TOKENS.find(t=>t.symbol==='WETH');assert.equal(poolPriceUsd({baseState:{token0:weth.address,reserve0:10n**18n,reserve1:4n*10n**18n},quoteState:state,token:weth,quoteToken:{address:QWAP.wqms,decimals:18}}),2);
 assert.equal(poolPriceUsd({baseState:{...state,reserve0:0n},quoteState:state,token,quoteToken}),null);
});
test('Sync and Swap parsing uses contemporaneous reserves and actual quote volume',()=>{
 const events=[{eventName:'Sync',pool:'base',shared:true,blockNumber:200n,logIndex:1,args:{reserve0:2n*10n**18n,reserve1:2000000n}},{eventName:'Swap',pool:'base',blockNumber:200n,logIndex:2,args:{amount0In:0n,amount1In:1000000n,amount0Out:10n,amount1Out:0n}},{eventName:'Sync',pool:'base',blockNumber:201n,removed:true,args:{reserve0:1n,reserve1:1n}}];
 const result=parsePoolChartEvents({events,baseState:state,quoteState:state,token,quoteToken});assert.equal(result.prices.length,1);assert.equal(result.prices[0].price,1);assert.equal(result.volumes[0].volume,1);
});
test('read-only history loader enforces 100-block RPC limits, emits only real points, and handles no pool',async()=>{
 const requests=[];const pair='0x3333333333333333333333333333333333333333';
 const client={getBlock:async({blockNumber=200n}={})=>({number:blockNumber,timestamp:blockNumber*10n}),readContract:async({functionName,blockNumber})=>functionName==='getPair'?pair:functionName==='token0'?QWAP.wqms:[2n*10n**18n,blockNumber===200n?2000000n:1000000n,0],getLogs:async args=>{requests.push(args);assert.ok(args.toBlock-args.fromBlock<100n);return [{eventName:'Sync',blockNumber:195n,logIndex:1,args:{reserve0:2n*10n**18n,reserve1:1500000n}}];}};
 const result=await readQwapChart({client,token,range:'1H'});assert.ok(requests.length);assert.equal(result.points.at(-1).price,1);assert.equal(result.volumeAvailable,false);assert.equal(result.source,'QWAP on-chain');
 await assert.rejects(readQwapChart({client:{...client,readContract:async()=>('0x'+'00'.repeat(20))},token,range:'All'}),/No QWAP/);
 await assert.rejects(readQwapChart({client,token,chainId:1}),/QMS Testnet only/);
});
