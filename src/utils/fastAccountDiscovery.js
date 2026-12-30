import {isAddress,decodeFunctionData,encodeAbiParameters,parseAbiItem} from 'viem';
import {readDeployedAccount,writeDeployedAccount,accountDiscoveryKey,factoryTransactionOwner} from './accountDiscovery.js';
export const DISCOVERY_SLOW_MS=6000,DISCOVERY_TIMEOUT_MS=15000;
export function discoveryView(state={},elapsed=0){
 if(state.isAccountDeployed&&state.smartAccountAddress)return {kind:'found',syncing:!!state.accountVerificationPending};
 if(state.accountLookupError||state.accountLookupNotFound||elapsed>=DISCOVERY_TIMEOUT_MS)return {kind:'failed',title:"We couldn't find an account for this wallet",reason:state.accountLookupNotFound?'No matching account was found. Check your owner wallet or restore a backup.':'QMS Testnet could not finish the lookup. Your funds and keys are unchanged.'};
 return {kind:elapsed<400?'hidden':elapsed>=DISCOVERY_SLOW_MS||state.accountLookupSlow?'slow':'checking',title:'Finding your account'};
}
export async function withDiscoveryDeadline(work,{signal,timeoutMs=DISCOVERY_TIMEOUT_MS}={}){
 const controller=new AbortController();let timer;const abort=()=>controller.abort(signal?.reason);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 try{return await Promise.race([Promise.resolve().then(()=>{if(controller.signal.aborted)throw Object.assign(Error('Lookup canceled'),{code:'ACCOUNT_LOOKUP_CANCELED'});return work(controller.signal);}),new Promise((_,reject)=>{const cancel=()=>reject(Object.assign(Error('Account lookup canceled.'),{code:'ACCOUNT_LOOKUP_CANCELED'}));controller.signal.addEventListener('abort',cancel,{once:true});timer=setTimeout(()=>{reject(Object.assign(Error('QMS Testnet lookup timed out. Retry or restore a backup.'),{code:'ACCOUNT_LOOKUP_TIMEOUT'}));controller.abort();},timeoutMs);})]);}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);controller.abort();}
}
// A cache hit is presentation metadata only. Verification still gates signing.
export function cachedDiscovery(owner,chainId,storage){return readDeployedAccount(owner,chainId,storage);}
export async function discoverAccountFast({owner,chainId,storage,predict,indexed,scan,verify,signal,onStep,timeoutMs=DISCOVERY_TIMEOUT_MS,storedAddress,indexTimeoutMs=900}){
 if(!isAddress(owner,{strict:false}))throw Error('Connect an owner wallet first.');
 return withDiscoveryDeadline(async signal=>{
  onStep?.('connected');const known=storedAddress||cachedDiscovery(owner,chainId,storage)?.address;
  if(known){const found=await verify({address:known},signal);if(found){onStep?.('found');return {...found,source:'cache'};}writeDeployedAccount(owner,chainId,'',storage);}
  let predicted=[];const indexPromise=Promise.resolve().then(()=>indexed?.(signal)).catch(error=>{onStep?.('index-unavailable',{reason:error.name+': '+error.message});return null;});
  predicted=await predict(signal);onStep?.('predictions');
  const checks=await Promise.all(predicted.map(row=>verify(row,signal)));const hit=checks.find(Boolean);
  // Prefer the newest indexed creation, including a v3 account over a v2 prediction.
  let indexTimer;const records=await Promise.race([indexPromise,new Promise(resolve=>{indexTimer=setTimeout(()=>resolve(null),indexTimeoutMs);})]).finally(()=>clearTimeout(indexTimer));
  if(signal.aborted)throw Error('Account lookup canceled');
  if(records!==null&&records!==undefined){for(const row of records){const found=await verify(row,signal);if(found){writeDeployedAccount(owner,chainId,found.address,storage);onStep?.('found');return {...found,source:'owner-index'};}}if(hit){writeDeployedAccount(owner,chainId,hit.address,storage);onStep?.('found');return {...hit,source:'prediction'};}if(records.complete){onStep?.('not-found');return {address:predicted[0]?.address||'',deployed:false,source:'not-found'};}}
  if(hit?.suite?.protocolVersion===3){writeDeployedAccount(owner,chainId,hit.address,storage);onStep?.('found');return {...hit,source:'prediction'};}
  const found=await scan(signal);if(found){writeDeployedAccount(owner,chainId,found.address,storage);onStep?.('found');return {...found,source:'factory-log'};}
  if(hit){writeDeployedAccount(owner,chainId,hit.address,storage);onStep?.('found');return {...hit,source:'prediction'};}
  onStep?.('not-found');return {address:predicted[0]?.address||'',deployed:false,source:'not-found'};
 },{signal,timeoutMs});
}
// Explorer indexing is optional. Bound both fetch and JSON parsing, and immediately
// fall back to RPC on 429 rather than retrying a throttled service during startup.
async function explorerJson(fetcher,url,signal){
 const controller=new AbortController();const cancel=()=>controller.abort();signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();let timer;
 try{return await Promise.race([(async()=>{const response=await fetcher(url,{signal:controller.signal});if(!response.ok)throw Error('Account index unavailable');const data=await response.json();if(/too many requests|rate limit/i.test(String(data.message||data.error||'')))throw Error('Account index unavailable');return data;})(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Account index unavailable'));},750);})]);}finally{clearTimeout(timer);controller.abort();signal?.removeEventListener('abort',cancel);}
}
const indexReads=new Map();
// QMS factory AccountCreated indexes account and validator, NOT owner. Use the
// public owner transaction index, then verify the resulting account over RPC.
export async function ownerIndexedAccounts({owner,chainId,suites,client,abi,explorer,signal,fetcher=fetch}){
 const key=accountDiscoveryKey(owner,chainId),cached=indexReads.get(key);if(cached&&cached.until>Date.now()&&(cached.settled||!cached.signal?.aborted))return cached.promise;
 const promise=(async()=>{let params='filter=from',rows=[],complete=false;
  for(let page=0;page<4;page++){
   const data=await explorerJson(fetcher,explorer+'/api/v2/addresses/'+owner+'/transactions?'+params,signal);if(!Array.isArray(data.items))throw Error('Account index unavailable');
   const matches=data.items.filter(tx=>suites.some(s=>s.accountFactory.toLowerCase()===String(tx.to?.hash||'').toLowerCase()));
   for(const tx of matches){try{const decoded=decodeFunctionData({abi,data:tx.raw_input});if(decoded.functionName!=='createAccount')continue;const [validator,initData,salt]=decoded.args;const suite=suites.find(s=>s.accountFactory.toLowerCase()===tx.to.hash.toLowerCase());if(factoryTransactionOwner({to:tx.to.hash,input:tx.raw_input,from:tx.from?.hash||tx.from},suite.accountFactory,suite.hashBasedValidator).toLowerCase()!==owner.toLowerCase())continue;const address=await client.readContract({address:suite.accountFactory,abi,functionName:'getAddress',args:[validator,initData,salt]});rows.push({address,salt:String(salt),validator,suite,creationHash:tx.hash,blockNumber:tx.block_number});}catch(error){if(signal?.aborted)throw error;}}
   if(rows.length)break;if(!data.next_page_params){complete=true;break;}params=new URLSearchParams({...data.next_page_params,filter:'from'}).toString();
  }
  if(!rows.length)return factoryIndexedAccounts({owner,suites,client,explorer,signal,fetcher});
  rows.sort((a,b)=>Number(b.blockNumber)-Number(a.blockNumber));rows.complete=complete;return rows;
 })();const entry={promise,signal,settled:false,until:Date.now()+15000};indexReads.set(key,entry);promise.then(()=>{entry.settled=true;},()=>{});promise.catch(()=>{if(indexReads.get(key)?.promise===promise)indexReads.delete(key);});return promise;
}
export const factoryCreatedEvent=parseAbiItem('event AccountCreated(address indexed account,address indexed validator,uint256 salt)');
async function rpcGetLogs(client,params,signal){
 let delay=200;
 for(let attempt=0;attempt<4;attempt++){
  if(signal?.aborted)throw Error('Account lookup canceled');
  try{return await client.getLogs(params);}
  catch(error){
   if(signal?.aborted)throw error;
   if(!/429|too many requests|rate limit|-32005/i.test(String(error?.shortMessage||error?.message||error||''))||attempt===3)throw error;
   await new Promise(resolve=>setTimeout(resolve,delay));
   delay=Math.min(delay*2,1500);
  }
 }
}
export async function scanFactoryAccountsFast({client,suites,owner,signal,verify,fromBlocks={},onStep}){
 const tip=await client.getBlockNumber();let tasks=suites.map(s=>({suite:s,next:BigInt(s.factoryDeployBlock??fromBlocks[s.accountFactory.toLowerCase()]??0),first:BigInt(s.factoryDeployBlock??fromBlocks[s.accountFactory.toLowerCase()]??0)}));
 while(tasks.some(t=>t.next<=tip)){
  if(signal?.aborted)throw Error('Account lookup canceled');const ranges=[];
  for(const task of tasks)for(let n=0;n<6&&task.next<=tip;n++){const fromBlock=task.next,toBlock=fromBlock+99n<tip?fromBlock+99n:tip;task.next=toBlock+1n;ranges.push({...task,fromBlock,toBlock});}
  const pages=await Promise.all(ranges.map(async t=>({suite:t.suite,logs:await rpcGetLogs(client,{address:t.suite.accountFactory,event:factoryCreatedEvent,fromBlock:t.fromBlock,toBlock:t.toBlock},signal)})));
  const logs=pages.flatMap(p=>p.logs.map(l=>({...l,suite:p.suite}))).sort((a,b)=>Number(a.blockNumber)-Number(b.blockNumber)||Number(a.logIndex)-Number(b.logIndex));
  for(const log of logs){if(signal?.aborted)throw Error('Account lookup canceled');const tx=await client.getTransaction({hash:log.transactionHash});if(factoryTransactionOwner(tx,log.suite.accountFactory,log.suite.hashBasedValidator).toLowerCase()!==owner.toLowerCase())continue;const found=await verify({address:log.args.account,validator:log.args.validator,salt:String(log.args.salt),suite:log.suite},signal);if(found)return found;}
  onStep?.('logs');
 }
 return null;
}

const factoryIndexReads=new Map();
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
