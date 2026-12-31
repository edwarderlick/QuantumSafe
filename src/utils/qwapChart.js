import { formatUnits, getAddress, isAddress, parseAbi, parseAbiItem } from 'viem';
import { QWAP, QWAP_TOKENS } from './qwapConfig.js';

export const QWAP_CHART_RANGES = Object.freeze(['1H','1D','1W','1M','All']);
const SECONDS={ '1H':3600,'1D':86400,'1W':604800,'1M':2592000 };
const PAIR_ABI=parseAbi(['function token0() view returns (address)','function token1() view returns (address)','function getReserves() view returns (uint112 reserve0,uint112 reserve1,uint32 blockTimestampLast)']);
const FACTORY_ABI=parseAbi(['function getPair(address,address) view returns (address)']);
const SYNC=parseAbiItem('event Sync(uint112 reserve0,uint112 reserve1)');
const SWAP=parseAbiItem('event Swap(address indexed sender,uint256 amount0In,uint256 amount1In,uint256 amount0Out,uint256 amount1Out,address indexed to)');
const same=(a,b)=>String(a).toLowerCase()===String(b).toLowerCase();
const zero=a=>!a||/^0x0{40}$/i.test(a);
const cache=new Map();

/** String arithmetic preserves exact on-chain balances even above Number.MAX_SAFE_INTEGER. */
export function truncateAssetBalance(value, decimals=6){
 const text=String(value??'0').trim();
 if(!/^\d+(?:\.\d+)?$/.test(text))throw new Error('Invalid token balance.');
 const [whole,fraction='']=text.split('.');
 const tail=fraction.slice(0,decimals).replace(/0+$/,'');
 return whole.replace(/^0+(?=\d)/,'')+(tail?'.'+tail:'');
}
export function assetBalanceView(token){
 const exact=token.balanceWei!=null?formatUnits(BigInt(token.balanceWei),token.decimals??18):String(token.balanceExact??'0');
 return {exact,display:truncateAssetBalance(exact)};
}
export function priceChange(points){
 const valid=(points||[]).filter(p=>Number.isFinite(p.price)&&p.price>0);
 if(!valid.length)return {current:null,absolute:null,percent:null};
 const current=valid.at(-1).price;
 if(valid.length<2)return {current,absolute:null,percent:null};
 const first=valid[0].price,delta=current-first,absolute=Math.abs(delta)<=Number.EPSILON*Math.max(current,first)*8?0:delta;
 return {current,absolute,percent:absolute/first*100};
}
export function normalizeChartPoints(points){
 if(!Array.isArray(points))return [];
 const map=new Map();
 for(const point of points){const time=typeof point.timestamp==='string'?Date.parse(point.timestamp):Number(point.time??point.timestamp);const price=point.price==null?NaN:Number(point.price);if(Number.isFinite(time)&&time>=0&&Number.isFinite(price)&&price>0)map.set(time,{time,price});}
 return [...map.values()].sort((a,b)=>a.time-b.time);
}
export function parseQwapApiHistory(data){return normalizeChartPoints(data?.points);}
export function chartPaths(points,width=520,height=136){
 const rows=normalizeChartPoints(points);if(!rows.length)return {line:'',area:''};
 const values=rows.map(p=>p.price),min=Math.min(...values),max=Math.max(...values),span=max-min||Math.max(max*.04,.000001),start=rows[0].time,end=rows.at(-1).time;
 const coords=rows.map((p,i)=>[rows.length===1?width/2:8+(p.time-start)/(end-start||1)*(width-16),10+(max-p.price)/span*(height-20)+(min===max?(height-20)/2:0)]);
 const line=coords.reduce((s,[x,y],i)=>{if(!i)return 'M '+x.toFixed(2)+' '+y.toFixed(2);const [px,py]=coords[i-1],mid=(px+x)/2;return s+' C '+mid.toFixed(2)+' '+py.toFixed(2)+' '+mid.toFixed(2)+' '+y.toFixed(2)+' '+x.toFixed(2)+' '+y.toFixed(2);},'');
 return {line,area:coords.length<2?'':line+' L '+coords.at(-1)[0].toFixed(2)+' '+height+' L '+coords[0][0].toFixed(2)+' '+height+' Z',point:coords.length===1?coords[0]:null};
}
function reserve(state,token,decimals){return Number(formatUnits(BigInt(same(state.token0,token)?state.reserve0:state.reserve1),decimals));}
function ratio(state,base,baseDecimals,quote,quoteDecimals){if(!state||(!same(state.token0,base)&&!same(state.token0,quote)))return null;const a=reserve(state,base,baseDecimals),b=reserve(state,quote,quoteDecimals);return a>0&&b>0?b/a:null;}
function quotePriceUsd({quoteState,quoteToken,bridgeState,bridgeQuoteToken}) {
 if(same(quoteToken.address,QWAP.usdc))return 1;
 const qmsUsd=ratio(quoteState,QWAP.wqms,18,QWAP.usdc,6);
 if(same(quoteToken.address,QWAP.wqms))return qmsUsd;
 if(!bridgeState||!bridgeQuoteToken)return null;
 const bridge=ratio(bridgeState,quoteToken.address,quoteToken.decimals,bridgeQuoteToken.address,bridgeQuoteToken.decimals);
 return bridge*(same(bridgeQuoteToken.address,QWAP.usdc)?1:qmsUsd);
}
export function poolPriceUsd({baseState,quoteState,token,quoteToken,bridgeState,bridgeQuoteToken}){
 const price=ratio(baseState,token.address,token.decimals,quoteToken.address,quoteToken.decimals);
 const value=price*quotePriceUsd({quoteState,quoteToken,bridgeState,bridgeQuoteToken});
 return Number.isFinite(value)&&value>0?value:null;
}
/** Sync ordering is preserved so each observed token price uses contemporaneous quote reserves. */
export function parsePoolChartEvents({events,baseState,quoteState,token,quoteToken,bridgeState,bridgeQuoteToken}){
 let base=baseState,quote=quoteState,bridge=bridgeState;const prices=[],volumes=[];let volumeKnown=true;
 const rows=[...(events||[])].filter(e=>!e.removed).sort((a,b)=>Number(BigInt(a.blockNumber)-BigInt(b.blockNumber))||Number(a.logIndex??0)-Number(b.logIndex??0));
 for(const event of rows){
  const args=event.args||{};
  if(event.eventName==='Sync'){
   try{if(BigInt(args.reserve0)<=0n||BigInt(args.reserve1)<=0n)continue;}catch{continue;}
   if(event.pool==='base')base={...base,reserve0:args.reserve0,reserve1:args.reserve1};
   if(event.pool==='bridge')bridge={...bridge,reserve0:args.reserve0,reserve1:args.reserve1};
   if(event.pool==='quote'||event.shared)quote={...quote,reserve0:args.reserve0,reserve1:args.reserve1};
   const price=poolPriceUsd({baseState:base,quoteState:quote,token,quoteToken,bridgeState:bridge,bridgeQuoteToken});if(price!=null)prices.push({blockNumber:event.blockNumber,price});
  }else if(event.eventName==='Swap'&&event.pool==='base'&&base){
   try{const side=same(base.token0,quoteToken.address)?'0':'1';const raw=BigInt(args['amount'+side+'In'])+BigInt(args['amount'+side+'Out']);const quoteUsd=quotePriceUsd({quoteState:quote,quoteToken,bridgeState:bridge,bridgeQuoteToken});const volume=Number(formatUnits(raw,quoteToken.decimals))*quoteUsd;if(quoteUsd>0&&Number.isFinite(volume)&&volume>=0)volumes.push({blockNumber:event.blockNumber,volume});else volumeKnown=false;}catch{volumeKnown=false;/* malformed events are not chart data */}
  }
 }
 return {prices,volumes,volumeComplete:volumeKnown};
}
async function mapLimit(rows,limit,fn){const out=Array(rows.length);let i=0;await Promise.all(Array.from({length:Math.min(limit,rows.length)},async()=>{while(i<rows.length){const n=i++;out[n]=await fn(rows[n],n);}}));return out;}
function takeSamples(rows,max=100){if(rows.length<=max)return rows;return Array.from({length:max},(_,i)=>rows[Math.floor(i*(rows.length-1)/(max-1))]);}
async function resolveQwapPools({client,token,signal}){
 const abort=()=>signal?.throwIfAborted();abort();
 const pair=async(a,b)=>client.readContract({address:QWAP.factory,abi:FACTORY_ABI,functionName:'getPair',args:[a,b]});
 const quotePair=await pair(QWAP.wqms,QWAP.usdc);if(zero(quotePair))throw new Error('No QWAP price history for this token yet');
 let quoteToken={address:QWAP.usdc,decimals:6},basePair,bridgePair=null,bridgeQuoteToken=null;
 if(same(token.address,QWAP.wqms)||same(token.address,QWAP.usdc)){basePair=quotePair;if(same(token.address,QWAP.usdc))quoteToken={address:QWAP.wqms,decimals:18};}
 else{basePair=await pair(token.address,QWAP.usdc);if(zero(basePair)){basePair=await pair(token.address,QWAP.wqms);quoteToken={address:QWAP.wqms,decimals:18};}}
 if(zero(basePair)){
  for(const candidate of QWAP_TOKENS.filter(t=>!same(t.address,token.address)&&!same(t.address,QWAP.wqms)&&!same(t.address,QWAP.usdc))){
   abort();const candidatePair=await pair(token.address,candidate.address);if(zero(candidatePair))continue;
   let reference=await pair(candidate.address,QWAP.usdc),denominator={address:QWAP.usdc,decimals:6};
   if(zero(reference)){reference=await pair(candidate.address,QWAP.wqms);denominator={address:QWAP.wqms,decimals:18};}
   if(!zero(reference)){basePair=candidatePair;quoteToken=candidate;bridgePair=reference;bridgeQuoteToken=denominator;break;}
  }
 }
 if(zero(basePair))throw new Error('No QWAP price history for this token yet');
 const pairs=[...new Set([basePair,quotePair,...(bridgePair?[bridgePair]:[])])],metadata=new Map();
 await Promise.all(pairs.map(async address=>metadata.set(address,{token0:await client.readContract({address,abi:PAIR_ABI,functionName:'token0'})})));
 return {basePair,quotePair,bridgePair,quoteToken,bridgeQuoteToken,pairs,metadata};
}
async function loadHistory({client,token,range,signal}){
 if(!QWAP_CHART_RANGES.includes(range))throw new Error('Choose a chart range.');
 const abort=()=>signal?.throwIfAborted();abort();
 const head=await client.getBlock(),blocks=new Map([[head.number.toString(),head]]);
 const block=async number=>{const key=String(number);if(!blocks.has(key))blocks.set(key,await client.getBlock({blockNumber:number}));return blocks.get(key);};
 let from=179n;
 if(range!=='All'){
  const cutoff=head.timestamp-BigInt(SECONDS[range]);let lo=179n,hi=head.number;
  while(lo<hi){abort();const mid=(lo+hi)/2n;if((await block(mid)).timestamp<cutoff)lo=mid+1n;else hi=mid;}
  from=lo;
 }
 const {basePair,quotePair,bridgePair,quoteToken,bridgeQuoteToken,pairs,metadata}=await resolveQwapPools({client,token,signal});
 const snapshot=async(address,number)=>{try{const [reserve0,reserve1]=await client.readContract({address,abi:PAIR_ABI,functionName:'getReserves',blockNumber:number});return {...metadata.get(address),reserve0,reserve1};}catch{return {...metadata.get(address),reserve0:0n,reserve1:0n};}};
 // Free QMS RPC restricts getLogs to 100-block windows. Large ranges use explicitly
 // labelled samples, with fresh historical reserves at every window boundary.
 const full=head.number-from<=600n;
 const windows=full?Array.from({length:Math.ceil(Number(head.number-from+1n)/100)},(_,i)=>({start:from+BigInt(i*100),end:from+BigInt(i*100+99)>head.number?head.number:from+BigInt(i*100+99)})):
 [...new Set(Array.from({length:20},(_,i)=>String(from+(head.number-from)*BigInt(i)/19n)))].map(n=>({start:BigInt(n),end:BigInt(n)+9n>head.number?head.number:BigInt(n)+9n}));
 let volumeComplete=full;
 const loaded=await mapLimit(windows,3,async({start,end})=>{
  abort();const initial=start>179n?start-1n:start;
  const states=await Promise.all(pairs.map(p=>snapshot(p,initial)));abort();
  let base=states[pairs.indexOf(basePair)],quote=states[pairs.indexOf(quotePair)],bridge=bridgePair?states[pairs.indexOf(bridgePair)]:null;
  const price=poolPriceUsd({baseState:base,quoteState:quote,token,quoteToken,bridgeState:bridge,bridgeQuoteToken});
  let events=[];
  try{events=(await Promise.all(pairs.map(async address=>(await client.getLogs({address,events:[SYNC,SWAP],fromBlock:start,toBlock:end})).map(e=>({...e,pool:same(address,basePair)?'base':same(address,bridgePair)?'bridge':'quote',shared:same(basePair,quotePair)}))))).flat();}catch{volumeComplete=false;}
  abort();const parsed=parsePoolChartEvents({events,baseState:base,quoteState:quote,token,quoteToken,bridgeState:bridge,bridgeQuoteToken});
  if(!parsed.volumeComplete)volumeComplete=false;
  return {prices:[...(price!=null?[{blockNumber:initial,price}]:[]),...parsed.prices],volumes:parsed.volumes};
 });
 const latestStates=await Promise.all(pairs.map(p=>snapshot(p,head.number)));
 const latest=poolPriceUsd({baseState:latestStates[pairs.indexOf(basePair)],quoteState:latestStates[pairs.indexOf(quotePair)],token,quoteToken,bridgeState:bridgePair?latestStates[pairs.indexOf(bridgePair)]:null,bridgeQuoteToken});
 let observations=loaded.flatMap(x=>x.prices).sort((a,b)=>Number(a.blockNumber-b.blockNumber));
 if(latest!=null)observations.push({blockNumber:head.number,price:latest});
 const prices=await mapLimit(takeSamples(observations,100),8,async p=>{abort();return {time:Number((await block(p.blockNumber)).timestamp)*1000,price:p.price};});
 const volumeRows=loaded.flatMap(x=>x.volumes),volumes=[];
 if(volumeComplete&&volumeRows.length){const groups=new Map();for(const row of volumeRows){const bin=(row.blockNumber-from)*24n/(head.number-from+1n),key=String(bin),prev=groups.get(key)||{blockNumber:row.blockNumber,volume:0};prev.blockNumber=row.blockNumber;prev.volume+=row.volume;groups.set(key,prev);}volumes.push(...await mapLimit([...groups.values()],8,async p=>({time:Number((await block(p.blockNumber)).timestamp)*1000,volume:p.volume})));}
 abort();return {points:normalizeChartPoints(prices),volumes,volumeAvailable:volumeComplete&&volumeRows.length>0,sampled:!full||!volumeComplete,pair:basePair,source:'QWAP on-chain',asOf:Number(head.timestamp)*1000};
}
const spotCache=new Map();
const portfolioHistoryCache=new WeakMap();
function portfolioHistory(client){
 if(!portfolioHistoryCache.has(client))portfolioHistoryCache.set(client,{prices:new Map()});
 return portfolioHistoryCache.get(client);
}
async function portfolioBaseline(client,cache){
 if(cache.baseline&&Date.now()-cache.baseline.at<60000)return cache.baseline.pending;
 const entry={at:Date.now()};cache.baseline=entry;
 entry.pending=(async()=>{
  const head=await client.getBlock(),cutoff=head.timestamp-86400n;
  if(cutoff<0n)throw Error('24h history unavailable.');
  let low=await client.getBlock({blockNumber:0n}),high=head;
  if(low.timestamp>cutoff)throw Error('24h history unavailable.');
  // Timestamp interpolation normally locates yesterday in one probe. Every estimate
  // is checked against its next block; irregular block times fall back to bisection.
  for(let round=0;high.number-low.number>1n;round++){
   const span=high.number-low.number,elapsed=high.timestamp-low.timestamp;
   let offset=round<4&&elapsed>0n?(cutoff-low.timestamp)*span/elapsed:span/2n;
   if(offset<1n)offset=1n;if(offset>=span)offset=span-1n;
   const number=low.number+offset;
   const [block,next]=await Promise.all([client.getBlock({blockNumber:number}),number+1n===high.number?high:client.getBlock({blockNumber:number+1n})]);
   if(block.timestamp<=cutoff){low=block;if(next.timestamp>cutoff){high=next;break;}low=next;}
   else high=block;
  }
  if(cutoff-low.timestamp>300n)throw Error('24h history unavailable.');
  return {number:low.number,asOf:Number(head.timestamp)*1000};
 })();
 try{return await entry.pending;}catch(error){if(cache.baseline===entry)cache.baseline=null;throw error;}
}
async function portfolioHistoricalPrice(client,token,cache,storage){
 const address=token.address==='native'?QWAP.wqms:token.address;
 if(!isAddress(address||'',{strict:false}))throw Error('24h history unavailable.');
 const meta={...token,address:getAddress(address.toLowerCase()),decimals:token.decimals??18};
 // USDC is QWAP's USD quotation unit, rather than an independently priced asset.
 if(same(meta.address,QWAP.usdc))return {price:1};
 const key=meta.address.toLowerCase()+':'+meta.decimals,storedKey='qs:qwap:24h:v1:19480:'+key;
 const fresh=row=>Number.isFinite(row?.price)&&row.price>0&&Date.now()-row.at>=0&&Date.now()-row.at<60000;
 let hit=cache.prices.get(key);
 if(hit&&Date.now()-hit.at<60000)return hit.pending;
 try{const row=JSON.parse(storage?.getItem(storedKey)||'null');if(fresh(row))return row;}catch{/* Storage is optional. */}
 const entry={at:Date.now()};cache.prices.set(key,entry);
 entry.pending=(async()=>{
  const [baseline,pools]=await Promise.all([portfolioBaseline(client,cache),resolveQwapPools({client,token:meta})]);
  const states=await Promise.all(pools.pairs.map(async address=>{
   const [reserve0,reserve1]=await client.readContract({address,abi:PAIR_ABI,functionName:'getReserves',blockNumber:baseline.number});
   return {...pools.metadata.get(address),reserve0,reserve1};
  }));
  const state=address=>states[pools.pairs.indexOf(address)];
  const price=poolPriceUsd({baseState:state(pools.basePair),quoteState:state(pools.quotePair),bridgeState:pools.bridgePair?state(pools.bridgePair):null,token:meta,quoteToken:pools.quoteToken,bridgeQuoteToken:pools.bridgeQuoteToken});
  if(!(price>0))throw Error('24h history unavailable.');
  const row={price,asOf:baseline.asOf,at:Date.now()};
  try{storage?.setItem(storedKey,JSON.stringify(row));}catch{/* Storage is optional. */}
  return row;
 })();
 try{return await entry.pending;}catch(error){if(cache.prices.get(key)===entry)cache.prices.delete(key);throw error;}
}
/** Revalue today's holdings at yesterday's prices; transfers are not market returns. */
export async function readPortfolio24h({client,tokens,chainId=19480,signal,storage}){
 if(Number(chainId)!==19480)throw Error('24h prices are available on QMS Testnet only.');
 const abort=()=>signal?.throwIfAborted();abort();
 const holdings=Object.values(tokens||{}).map(token=>({...token,amount:Number(assetBalanceView(token).exact)})).filter(t=>t.amount>0);
 if(!holdings.length)return {absolute:0,percent:0};
 if(holdings.some(t=>!(Number(t.price)>0)))throw Error('Some current prices are unavailable.');
 const cache=portfolioHistory(client);
 const rows=await mapLimit(holdings,3,async token=>{
  abort();const {price}=await portfolioHistoricalPrice(client,token,cache,storage);abort();
  return {before:token.amount*price,now:token.amount*Number(token.price)};
 });abort();
 const before=rows.reduce((sum,r)=>sum+r.before,0),now=rows.reduce((sum,r)=>sum+r.now,0);
 if(!Number.isFinite(before)||!Number.isFinite(now)||!(before>0))throw Error('24h history unavailable.');
 const absolute=now-before;
 return {absolute,percent:absolute/before*100};
}
export async function readQwapSpot({client,token,chainId=19480,signal}){
 if(Number(chainId)!==19480)throw Error('QWAP prices are available on QMS Testnet only.');
 const address=token.address==='native'?QWAP.wqms:token.address;
 if(!isAddress(address||'',{strict:false}))throw Error('No QWAP price for this token yet.');
 const key=address.toLowerCase(),hit=spotCache.get(key);signal?.throwIfAborted();if(hit&&Date.now()-hit.at<15000)return hit.data;
 const meta={...token,address:getAddress(key),decimals:token.decimals??18};
 const [head,pools]=await Promise.all([client.getBlock(),resolveQwapPools({client,token:meta,signal})]);signal?.throwIfAborted();
 const states=await Promise.all(pools.pairs.map(async address=>{const [reserve0,reserve1]=await client.readContract({address,abi:PAIR_ABI,functionName:'getReserves',blockNumber:head.number});return {...pools.metadata.get(address),reserve0,reserve1};}));
 signal?.throwIfAborted();const state=address=>states[pools.pairs.indexOf(address)];
 const price=poolPriceUsd({baseState:state(pools.basePair),quoteState:state(pools.quotePair),bridgeState:pools.bridgePair?state(pools.bridgePair):null,token:meta,quoteToken:pools.quoteToken,bridgeQuoteToken:pools.bridgeQuoteToken});
 if(!(price>0))throw Error('Pool price unavailable.');
 const data={price,asOf:Number(head.timestamp)*1000,pair:pools.basePair,source:'QWAP reserves'};spotCache.set(key,{at:Date.now(),data});return data;
}
export async function readQwapChart({client,token,range='1D',chainId=19480,signal}){
 if(Number(chainId)!==19480)throw new Error('QWAP price history is available on QMS Testnet only.');
 const address=token.address==='native'?QWAP.wqms:token.address;
 if(!isAddress(address||'',{strict:false}))throw new Error('No QWAP price history for this token yet');
 const meta={...token,address:getAddress(address.toLowerCase()),decimals:token.decimals??QWAP_TOKENS.find(t=>same(t.address,address))?.decimals??18};
 const key=address.toLowerCase()+':'+range,hit=cache.get(key);if(hit&&Date.now()-hit.at<60000)return hit.data;
 const data=await loadHistory({client,token:meta,range,signal});if(!data.points.length)throw new Error('No QWAP price history for this token yet');
 cache.set(key,{at:Date.now(),data});return data;
}
