import {isAddress,decodeFunctionData,encodeAbiParameters,parseAbiItem} from 'viem';
import {readDeployedAccount,writeDeployedAccount,accountDiscoveryKey,factoryTransactionOwner,GET_LOGS_MAX_BLOCKS,clipLogRange,clipLogRangeFromEnd,logRangeSize} from './accountDiscovery.js';
export {GET_LOGS_MAX_BLOCKS,clipLogRange,clipLogRangeFromEnd,logRangeSize};
export const DISCOVERY_SLOW_MS=6000,DISCOVERY_TIMEOUT_MS=15000,DISCOVERY_EARLY_MS=4000;
export function scanProgressPercent(progress){
 const total=Number(progress?.total||0),done=Number(progress?.done||0);
 if(!total||total<0)return null;
 return Math.max(0,Math.min(99,Math.round(100*Math.max(0,done)/total)));
}
export function discoveryView(state={},elapsed=0){
 if(state.isAccountDeployed&&state.smartAccountAddress)return {kind:'found',syncing:!!state.accountVerificationPending};
 if(state.accountLookupError&&!state.accountLookupNotFound)return {kind:'failed',title:"We couldn't find an account for this wallet",reason:'QMS Testnet could not finish the lookup. Your funds and keys are unchanged.'};
 if(state.accountLookupNotFound&&!state.isAccountStateLoading)return {kind:'failed',title:"We couldn't find an account for this wallet",reason:'No account yet. Check your owner wallet, restore a backup, or create a new account.'};
 const percent=scanProgressPercent(state.accountScanProgress);
 if(elapsed>=DISCOVERY_EARLY_MS)return {kind:'still',title:'Still checking QMS Testnet history...',reason:percent==null?'Still checking QMS Testnet history...':'Still checking QMS Testnet history... '+percent+'%',percent};
 return {kind:elapsed<400?'hidden':elapsed>=DISCOVERY_SLOW_MS||state.accountLookupSlow?'slow':'checking',title:'Finding your account'};
}
export async function withDiscoveryDeadline(work,{signal,timeoutMs=0}={}){
 const controller=new AbortController();let timer;const abort=()=>controller.abort(signal?.reason);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 try{return await Promise.race([Promise.resolve().then(()=>{if(controller.signal.aborted)throw Object.assign(Error('Lookup canceled'),{code:'ACCOUNT_LOOKUP_CANCELED'});return work(controller.signal);}),new Promise((_,reject)=>{const cancel=()=>reject(Object.assign(Error('Account lookup canceled.'),{code:'ACCOUNT_LOOKUP_CANCELED'}));controller.signal.addEventListener('abort',cancel,{once:true});if(timeoutMs>0)timer=setTimeout(()=>{reject(Object.assign(Error('QMS Testnet lookup timed out. Retry or restore a backup.'),{code:'ACCOUNT_LOOKUP_TIMEOUT'}));controller.abort();},timeoutMs);})]);}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);controller.abort();}
}
export function isV3Account(row){return Number(row?.suite?.protocolVersion??row?.protocolVersion??0)>=3;}
export function preferNewestAccount(candidates=[]){
 const rows=candidates.filter(row=>row?.address&&row.deployed!==false);
 const rank=list=>list.slice().sort((a,b)=>Number(b.blockNumber||0)-Number(a.blockNumber||0)||Number(b.logIndex||0)-Number(a.logIndex||0));
 const chosen=rank(rows.filter(isV3Account))[0]||rank(rows)[0];
 if(!chosen)return null;
 const previous=rows.filter(row=>row.address.toLowerCase()!==chosen.address.toLowerCase()).map(row=>({...row,previous:true}));
 return {...chosen,previous};
}
function finishDiscovery(hit,others,source){
 const preferred=preferNewestAccount([hit,...(others||[])]);
 if(!preferred)return hit?{...hit,source,previous:hit.previous||[]}:null;
 return {...preferred,source,previous:preferred.previous||[]};
}
// A cache hit is presentation metadata only. Verification still gates signing.
export function cachedDiscovery(owner,chainId,storage){return readDeployedAccount(owner,chainId,storage);}
export async function discoverAccountFast({owner,chainId,storage,predict,indexed,scan,verify,signal,onStep,timeoutMs=0,storedAddress,indexTimeoutMs=2500,earlyMs=DISCOVERY_EARLY_MS}){
 if(!isAddress(owner,{strict:false}))throw Error('Connect an owner wallet first.');
 return withDiscoveryDeadline(async signal=>{
  onStep?.('connected');const known=storedAddress||cachedDiscovery(owner,chainId,storage)?.address;
  let cachedHit=null;
  if(known){const found=await verify({address:known},signal);if(found){const result={...found,source:'cache',previous:found.previous||[]};onStep?.('found',result);if(isV3Account(found))return result;cachedHit=result;}else writeDeployedAccount(owner,chainId,'',storage);}
  const indexController=new AbortController();
  const stopIndex=()=>indexController.abort();
  signal.addEventListener('abort',stopIndex,{once:true});
  const indexPromise=Promise.resolve().then(()=>indexed?.(indexController.signal)).catch(error=>{onStep?.('index-unavailable',{reason:error.name+': '+error.message});return null;});
  let earlyTimer;const stopEarly=()=>clearTimeout(earlyTimer);
  if(earlyMs>0)earlyTimer=setTimeout(()=>onStep?.('still-checking'),earlyMs);
  if(cachedHit)stopEarly();
  const accept=(hit,others,source)=>{stopEarly();stopIndex();const result=finishDiscovery(hit,others,source);writeDeployedAccount(owner,chainId,result.address,storage);onStep?.('found',result);return result;};
  const publish=(hit,others,source)=>{stopEarly();const result=finishDiscovery(hit,others,source);writeDeployedAccount(owner,chainId,result.address,storage);onStep?.('found',result);return result;};
  try{
   const predicted=await predict(signal);onStep?.('predictions');
   const checks=await Promise.all(predicted.map(row=>verify(row,signal)));const predictedHits=checks.filter(Boolean);
   const predictedV3=preferNewestAccount(predictedHits.filter(isV3Account));
   if(predictedHits.length)stopEarly();
   if(predictedV3)return accept(predictedV3,[...predictedHits,cachedHit].filter(Boolean),'prediction');
   let interim=cachedHit;
   if(predictedHits.length)interim=publish(preferNewestAccount([...predictedHits,cachedHit].filter(Boolean)),predictedHits,'prediction');
   let indexTimer;const records=await Promise.race([indexPromise,new Promise(resolve=>{indexTimer=setTimeout(()=>resolve(null),indexTimeoutMs);})]).finally(()=>clearTimeout(indexTimer));
   if(signal.aborted)throw Error('Account lookup canceled');
   if(records!==null&&records!==undefined){
    const indexedHits=[];
    for(const row of records){const found=await verify(row,signal);if(found)indexedHits.push(found);}
    const preferred=preferNewestAccount([...indexedHits,...predictedHits,cachedHit].filter(Boolean));
    if(preferred&&isV3Account(preferred))return accept(preferred,[...indexedHits,...predictedHits,cachedHit].filter(Boolean),'owner-index');
    if(records.complete){
     stopIndex();
     if(preferred)return accept(preferred,predictedHits,indexedHits.some(row=>row.address.toLowerCase()===preferred.address.toLowerCase())?'owner-index':'prediction');
     if(interim)return interim;
     stopEarly();onStep?.('not-found');return {address:predicted[0]?.address||'',deployed:false,source:'not-found',previous:[]};
    }
   }
   stopIndex();
   const scanned=await scan(signal,{v3Only:!!interim});
   const preferred=preferNewestAccount([scanned,...predictedHits,cachedHit].filter(Boolean));
   if(preferred)return accept(preferred,[...predictedHits,cachedHit].filter(Boolean),scanned&&preferred.address.toLowerCase()===scanned.address.toLowerCase()?'factory-log':'prediction');
   if(interim)return interim;
   stopEarly();onStep?.('not-found');return {address:predicted[0]?.address||'',deployed:false,source:'not-found',previous:[]};
  }finally{stopEarly();signal.removeEventListener('abort',stopIndex);stopIndex();}
 },{signal,timeoutMs});
}
// Explorer indexing is optional. Bound both fetch and JSON parsing, and immediately
// fall back to RPC on 429 rather than retrying a throttled service during startup.
async function explorerJson(fetcher,url,signal){
 const controller=new AbortController();const cancel=()=>controller.abort();signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();let timer;
 try{return await Promise.race([(async()=>{const response=await fetcher(url,{signal:controller.signal});if(!response.ok){const error=Error('Account index unavailable');error.status=response.status;throw error;}const data=await response.json();if(/too many requests|rate limit/i.test(String(data.message||data.error||''))){const error=Error('Account index unavailable');error.status=429;throw error;}return data;})(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();const error=Error('Account index unavailable');error.code='INDEX_TIMEOUT';reject(error);},800);})]);}finally{clearTimeout(timer);controller.abort();signal?.removeEventListener('abort',cancel);}
}
const indexReads=new Map();
function isIndexRateLimited(error){return error?.status===429||error?.statusCode===429||/too many requests|rate limit/i.test(String(error?.message||''));}
// QMS factory AccountCreated indexes account and validator, NOT owner. Use the
// public owner transaction index, then verify the resulting account over RPC.
export async function ownerIndexedAccounts({owner,chainId,suites,client,abi,explorer,signal,fetcher=fetch}){
 const key=accountDiscoveryKey(owner,chainId),cached=indexReads.get(key);if(cached&&cached.until>Date.now()&&(cached.settled||!cached.signal?.aborted))return cached.promise;
 const promise=(async()=>{let params='filter=from',rows=[],complete=false;
  try{
   for(let page=0;page<4;page++){
    const data=await explorerJson(fetcher,explorer+'/api/v2/addresses/'+owner+'/transactions?'+params,signal);if(!Array.isArray(data.items))throw Error('Account index unavailable');
    const matches=data.items.filter(tx=>suites.some(s=>s.accountFactory.toLowerCase()===String(tx.to?.hash||'').toLowerCase()));
    for(const tx of matches){try{const decoded=decodeFunctionData({abi,data:tx.raw_input});if(decoded.functionName!=='createAccount')continue;const [validator,initData,salt]=decoded.args;const suite=suites.find(s=>s.accountFactory.toLowerCase()===tx.to.hash.toLowerCase());if(factoryTransactionOwner({to:tx.to.hash,input:tx.raw_input,from:tx.from?.hash||tx.from},suite.accountFactory,suite.hashBasedValidator).toLowerCase()!==owner.toLowerCase())continue;const address=await client.readContract({address:suite.accountFactory,abi,functionName:'getAddress',args:[validator,initData,salt]});rows.push({address,salt:String(salt),validator,suite,creationHash:tx.hash,blockNumber:tx.block_number});}catch(error){if(signal?.aborted)throw error;}}
    if(rows.length)break;if(!data.next_page_params){complete=true;break;}params=new URLSearchParams({...data.next_page_params,filter:'from'}).toString();
   }
  }catch(error){if(signal?.aborted||isIndexRateLimited(error)||error?.code==='INDEX_TIMEOUT')throw error;if(rows.length){rows.sort((a,b)=>Number(b.blockNumber)-Number(a.blockNumber));return rows;}return factoryIndexedAccounts({owner,suites,client,explorer,signal,fetcher});}
  if(!rows.length)return factoryIndexedAccounts({owner,suites,client,explorer,signal,fetcher});
  rows.sort((a,b)=>Number(b.blockNumber)-Number(a.blockNumber));rows.complete=complete;return rows;
 })();const entry={promise,signal,settled:false,until:Date.now()+15000};indexReads.set(key,entry);promise.then(()=>{entry.settled=true;},()=>{});promise.catch(()=>{if(indexReads.get(key)?.promise===promise)indexReads.delete(key);});return promise;
}
export const factoryCreatedEvent=parseAbiItem('event AccountCreated(address indexed account,address indexed validator,uint256 salt)');
export const scanProgressPrefix='quantumsafe_scan_upto_v1:';
export function scanProgressKey(owner,chainId,factory){return scanProgressPrefix+accountDiscoveryKey(owner,chainId)+':'+String(factory||'').toLowerCase();}
export function mergeBlockRanges(ranges=[]){
 const rows=ranges.map(r=>({from:BigInt(r.from??r.fromBlock),to:BigInt(r.to??r.toBlock)})).filter(r=>r.to>=r.from).sort((a,b)=>a.from<b.from?-1:a.from>b.from?1:0);
 const out=[];for(const r of rows){const last=out[out.length-1];if(last&&r.from<=last.to+1n){if(r.to>last.to)last.to=r.to;}else out.push({from:r.from,to:r.to});}
 return out;
}
export function uncoveredBlockRanges(first,tip,covered){
 const merged=mergeBlockRanges(covered),holes=[];let cursor=BigInt(first);const end=BigInt(tip);
 for(const r of merged){if(r.to<cursor)continue;const from=r.from<cursor?cursor:r.from;if(from>cursor)holes.push({low:cursor,high:from-1n>end?end:from-1n});if(r.to+1n>cursor)cursor=r.to+1n;if(cursor>end)break;}
 if(cursor<=end)holes.push({low:cursor,high:end});
 return holes.filter(h=>h.low<=h.high);
}
export function contiguousScannedTo(first,covered){
 const start=BigInt(first);const hit=mergeBlockRanges(covered).find(r=>r.from<=start&&r.to>=start);
 return hit?hit.to:start-1n;
}
export function countScanChunks(first,tip,covered=[]){
 const span=GET_LOGS_MAX_BLOCKS;
 let n=0;for(const h of uncoveredBlockRanges(first,tip,covered)){if(h.high<h.low)continue;n+=Number((h.high-h.low)/span+1n);}
 return n;
}
export function discoverySuiteGroups(suites=[]){
 return {v3:suites.filter(suite=>isV3Account(suite)),legacy:suites.filter(suite=>!isV3Account(suite))};
}
export function readScanProgress(owner,chainId,factory,storage,first){
 try{const row=JSON.parse(storage?.getItem(scanProgressKey(owner,chainId,factory))||'null');if(!row||String(row.fromBlock)!==String(first)||!/^\d+$/.test(String(row.scannedTo||'')))return null;
  const ranges=Array.isArray(row.ranges)?row.ranges.filter(r=>/^\d+$/.test(String(r.from||''))&&/^\d+$/.test(String(r.to||''))).map(r=>({from:BigInt(r.from),to:BigInt(r.to)})):[];
  return {fromBlock:BigInt(row.fromBlock),scannedTo:BigInt(row.scannedTo),ranges};}catch{return null;}
}
export function writeScanProgress(owner,chainId,factory,first,scannedTo,storage,ranges){
 try{if(!storage||first==null)return;const merged=ranges?mergeBlockRanges(ranges):[];const to=scannedTo==null?contiguousScannedTo(first,merged):BigInt(scannedTo);
  if(to<BigInt(first)&&!merged.length)return;
  storage.setItem(scanProgressKey(owner,chainId,factory),JSON.stringify({fromBlock:String(first),scannedTo:String(to<0n?0n:to),ranges:merged.map(r=>({from:String(r.from),to:String(r.to)}))}));}catch{}
}
export function factoryLogQuery(suite,owner,fromBlock,toBlock){
 const event=suite.accountCreatedEvent||factoryCreatedEvent;
 const query={address:suite.accountFactory,event,fromBlock,toBlock};
 const ownerField=event?.inputs?.find(input=>input.indexed&&(input.name==='owner'||input.name==='accountOwner'));
 if(ownerField&&isAddress(owner||'',{strict:false}))query.args={[ownerField.name]:owner};
 return query;
}
async function rpcGetLogs(client,params,signal){
 const clipped=clipLogRange(params.fromBlock,params.toBlock);
 if(!clipped)return [];
 const query={...params,fromBlock:clipped.fromBlock,toBlock:clipped.toBlock};
 let delay=200;
 for(let attempt=0;attempt<4;attempt++){
  if(signal?.aborted)throw Error('Account lookup canceled');
  try{return await client.getLogs(query);}
  catch(error){
   if(signal?.aborted)throw error;
   if(!/429|too many requests|rate limit|-32005/i.test(String(error?.shortMessage||error?.message||error||''))||attempt===3)throw error;
   await new Promise(resolve=>setTimeout(resolve,delay));
   delay=Math.min(delay*2,1500);
  }
 }
}
const SCAN_RANGES=80;
export function takeScanChunks(holes,n){
 const ranges=[];
 const takeBack=()=>{const hole=holes[holes.length-1];if(!hole||hole.low>hole.high){if(hole)holes.pop();return null;}const clipped=clipLogRangeFromEnd(hole.low,hole.high);if(!clipped){holes.pop();return null;}hole.high=clipped.fromBlock-1n;if(hole.high<hole.low)holes.pop();return {fromBlock:clipped.fromBlock,toBlock:clipped.toBlock,dir:'back'};};
 const takeFwd=()=>{const hole=holes[0];if(!hole||hole.low>hole.high){if(hole)holes.shift();return null;}const clipped=clipLogRange(hole.low,hole.high);if(!clipped){holes.shift();return null;}hole.low=clipped.toBlock+1n;if(hole.low>hole.high)holes.shift();return {fromBlock:clipped.fromBlock,toBlock:clipped.toBlock,dir:'fwd'};};
 while(ranges.length<n){
  const backs=ranges.filter(r=>r.dir==='back').length,fwds=ranges.filter(r=>r.dir==='fwd').length;
  const more=(fwds<=backs*2?takeFwd():takeBack())||takeBack()||takeFwd();
  if(!more)break;ranges.push(more);
 }
 return ranges;
}
async function scanOneFactory({client,suite,owner,signal,verify,fromBlocks,onStep,storage,scope,tip,onChunk}){
 const factory=suite.accountFactory,first=BigInt(suite.factoryDeployBlock??fromBlocks[String(factory).toLowerCase()]??0);
 const cached=readScanProgress(owner,scope,factory,storage,first);
 const covered=[];
 if(cached&&cached.scannedTo>=first)covered.push({from:first,to:cached.scannedTo});
 if(cached?.ranges?.length)covered.push(...cached.ranges);
 const persist=()=>{writeScanProgress(owner,scope,factory,first,contiguousScannedTo(first,covered),storage,covered);};
 while(true){
  if(signal?.aborted)throw Error('Account lookup canceled');
  const holes=uncoveredBlockRanges(first,tip,covered);
  if(!holes.length)break;
  const ranges=takeScanChunks(holes,SCAN_RANGES);
  if(!ranges.length)break;
  const wave=new AbortController();
  const stopWave=()=>wave.abort();
  signal.addEventListener('abort',stopWave,{once:true});
  if(signal.aborted)wave.abort();
  let hits=[];
  try{
   hits=await Promise.all(ranges.map(async t=>{
    try{
     if(wave.signal.aborted)return null;
     const logs=await rpcGetLogs(client,factoryLogQuery(suite,owner,t.fromBlock,t.toBlock),wave.signal);
     const ordered=logs.slice().sort((a,b)=>Number(b.blockNumber)-Number(a.blockNumber)||Number(b.logIndex)-Number(a.logIndex));
     const txs=await Promise.all(ordered.map(async log=>{if(wave.signal.aborted)throw Error('Account lookup canceled');return client.getTransaction({hash:log.transactionHash});}));
     let found=null;
     for(let i=0;i<ordered.length;i++){
      if(wave.signal.aborted)throw Error('Account lookup canceled');
      const log=ordered[i];
      if(factoryTransactionOwner(txs[i],suite.accountFactory,suite.hashBasedValidator).toLowerCase()!==owner.toLowerCase())continue;
      found=await verify({address:log.args.account,validator:log.args.validator,salt:String(log.args.salt),suite,blockNumber:Number(log.blockNumber),logIndex:Number(log.logIndex)},signal);
      if(found)break;
     }
     if(!found){covered.push({from:t.fromBlock,to:t.toBlock});persist();}
     onChunk?.();
     if(found)wave.abort();
     return found;
    }catch(error){
     if(signal?.aborted)throw error;
     if(wave.signal.aborted)return null;
     throw error;
    }
   }));
  }finally{signal.removeEventListener('abort',stopWave);}
  const preferred=preferNewestAccount(hits.filter(Boolean));
  if(preferred)return preferred;
  onStep?.('logs');
 }
 persist();
 return null;
}
export async function scanFactoryAccountsFast({client,suites,owner,signal,verify,fromBlocks={},onStep,storage,chainId}){
 const tip=await client.getBlockNumber();const scope=Number(chainId??client?.chain?.id??0);
 const local=new AbortController();
 const stop=()=>local.abort();
 signal?.addEventListener('abort',stop,{once:true});
 if(signal?.aborted)local.abort();
 try{
  const {v3,legacy}=discoverySuiteGroups(suites);
  const groups=[v3,legacy].filter(group=>group.length);
  const factoryChunks=suite=>{
   const factory=suite.accountFactory,first=BigInt(suite.factoryDeployBlock??fromBlocks[String(factory).toLowerCase()]??0);
   const cached=readScanProgress(owner,scope,factory,storage,first);const covered=[];
   if(cached&&cached.scannedTo>=first)covered.push({from:first,to:cached.scannedTo});
   if(cached?.ranges?.length)covered.push(...cached.ranges);
   return countScanChunks(first,tip,covered);
  };
  const total=groups.reduce((n,group)=>n+group.reduce((m,suite)=>m+factoryChunks(suite),0),0);
  let done=0;
  onStep?.('progress',{done:0,total,percent:0});
  const markChunk=()=>{done++;onStep?.('progress',{done,total,percent:total?Math.min(99,Math.round(100*done/total)):0});};
  const hits=[];
  for(const group of groups){
   if(local.signal.aborted&&!signal?.aborted)break;
   await Promise.all(group.map(async suite=>{
    try{
     const found=await scanOneFactory({client,suite,owner,signal:local.signal,verify,fromBlocks,onStep,storage,scope,tip,onChunk:markChunk});
     if(found){hits.push({...found,suite:found.suite||suite});if(isV3Account(found)||isV3Account(suite))local.abort();}
    }catch(error){
     if(local.signal.aborted&&!signal?.aborted)return;
     throw error;
    }
   }));
   const preferred=preferNewestAccount(hits);
   if(preferred&&isV3Account(preferred))return preferred;
  }
  return preferNewestAccount(hits);
 }finally{signal?.removeEventListener('abort',stop);}
}

const factoryIndexReads=new Map();
export function resetDiscoveryIndexCache(){indexReads.clear();factoryIndexReads.clear();}
export async function factoryIndexedAccounts({owner,suites,client,explorer,signal,fetcher=fetch}){
 const pages=suites.map(suite=>{
  const key=explorer+':'+suite.accountFactory.toLowerCase(),cache=factoryIndexReads.get(key);
  let promise=cache&&cache.until>Date.now()&&(cache.settled||!cache.signal?.aborted)?cache.promise:null;
  if(!promise){promise=(async()=>{
   const logs=[];let query='';
   for(let page=0;page<4;page++){
    const data=await explorerJson(fetcher,explorer+'/api/v2/addresses/'+suite.accountFactory+'/logs'+(query?'?'+query:''),signal);
    if(!Array.isArray(data.items))throw Error('Factory index unavailable');
    for(const row of data.items){if(row.topics?.[0]!=='0x33310a89c32d8cc00057ad6ef6274d2f8fe22389a992cf89983e09fc84f6cfff'||Number(row.block_number)<Number(suite.factoryDeployBlock||0))continue;logs.push({...row,transactionHash:row.transaction_hash,blockNumber:row.block_number,logIndex:row.index});}
    if(!data.next_page_params)return logs;query=new URLSearchParams(data.next_page_params).toString();
   }
   throw Error('Factory index incomplete');
  })();const entry={promise,signal,settled:false,until:Date.now()+15000};factoryIndexReads.set(key,entry);promise.then(()=>{entry.settled=true;},()=>{});promise.catch(()=>{if(factoryIndexReads.get(key)?.promise===promise)factoryIndexReads.delete(key);});}
  promise.catch(()=>{});return {suite,promise};
 });
 for(const {suite,promise}of pages){
  const logs=await promise;if(signal?.aborted)throw Error('Account lookup canceled');
  const txs=await Promise.all(logs.map(log=>client.getTransaction({hash:log.transactionHash})));
  const rows=logs.flatMap((log,i)=>factoryTransactionOwner(txs[i],suite.accountFactory,suite.hashBasedValidator).toLowerCase()===owner.toLowerCase()?[{address:'0x'+log.topics[1].slice(-40),validator:'0x'+log.topics[2].slice(-40),salt:String(BigInt(log.data)),suite,blockNumber:Number(BigInt(log.blockNumber)),logIndex:Number(BigInt(log.logIndex))}]:[]).sort((a,b)=>b.blockNumber-a.blockNumber||b.logIndex-a.logIndex);
  if(rows.length){rows.complete=false;return rows;}
 }
 return Object.assign([],{complete:true});
}
export function balanceSnapshotKey(owner,chainId,account){return 'quantumsafe_public_balances_v1:'+accountDiscoveryKey(owner,chainId)+':'+String(account||'').toLowerCase();}
export function readBalanceSnapshot(owner,chainId,account,storage){if(!isAddress(account||'',{strict:false}))return null;try{const row=JSON.parse(storage?.getItem(balanceSnapshotKey(owner,chainId,account))||'null');if(!row||Date.now()-row.at>86400000||typeof row.tokens!=='object')return null;const tokens={};for(const [sym,t]of Object.entries(row.tokens)){if(!/^\d+$/.test(t.balanceWei)||!Number.isInteger(t.decimals)||t.decimals<0||t.decimals>36)continue;tokens[sym]={balanceWei:BigInt(t.balanceWei),decimals:t.decimals,price:Number.isFinite(t.price)&&t.price>=0?t.price:0};}return {at:row.at,tokens};}catch{return null;}}
export function writeBalanceSnapshot(owner,chainId,account,tokens,storage){if(!isAddress(account||'',{strict:false}))return;try{const rows=Object.fromEntries(Object.entries(tokens).map(([sym,t])=>[sym,{balanceWei:String(t.balanceWei),decimals:Number(t.decimals),price:Number(t.price)||0}]));storage?.setItem(balanceSnapshotKey(owner,chainId,account),JSON.stringify({at:Date.now(),tokens:rows}));}catch{}}
