import {isAddress,decodeFunctionData,encodeAbiParameters,parseAbiItem} from 'viem';
import {readDeployedAccount,writeDeployedAccount,accountDiscoveryKey,factoryTransactionOwner} from './accountDiscovery.js';
export const DISCOVERY_SLOW_MS=6000,DISCOVERY_TIMEOUT_MS=15000;
export function discoveryView(state={},elapsed=0){
 if(state.isAccountDeployed&&state.smartAccountAddress)return {kind:'found',syncing:!!state.accountVerificationPending};
 if(state.accountLookupNotFound)return {kind:'failed',title:"We couldn't find an account for this wallet",reason:'No account yet. Check your owner wallet, restore a backup, or create a new account.'};
 if(state.accountLookupError&&!state.accountLookupNotFound)return {kind:'failed',title:"We couldn't find an account for this wallet",reason:'QMS Testnet could not finish the lookup. Your funds and keys are unchanged.'};
 if(elapsed>=DISCOVERY_TIMEOUT_MS&&!state.isAccountStateLoading)return {kind:'failed',title:"We couldn't find an account for this wallet",reason:'QMS Testnet could not finish the lookup. Your funds and keys are unchanged.'};
 return {kind:elapsed<400?'hidden':elapsed>=DISCOVERY_SLOW_MS||state.accountLookupSlow||(elapsed>=DISCOVERY_TIMEOUT_MS&&state.isAccountStateLoading)?'slow':'checking',title:'Finding your account'};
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
  const indexController=new AbortController();
  const stopIndex=()=>indexController.abort();
  signal.addEventListener('abort',stopIndex,{once:true});
  const indexPromise=Promise.resolve().then(()=>indexed?.(indexController.signal)).catch(error=>{onStep?.('index-unavailable',{reason:error.name+': '+error.message});return null;});
  try{
   const predicted=await predict(signal);onStep?.('predictions');
   const checks=await Promise.all(predicted.map(row=>verify(row,signal)));const hit=checks.find(Boolean);
   // A deployed CREATE2 prediction (v2 or v3) is the account. Confirm on-chain, then return before any log scan.
   if(hit){stopIndex();writeDeployedAccount(owner,chainId,hit.address,storage);onStep?.('found');return {...hit,source:'prediction'};}
   let indexTimer;const records=await Promise.race([indexPromise,new Promise(resolve=>{indexTimer=setTimeout(()=>resolve(null),indexTimeoutMs);})]).finally(()=>clearTimeout(indexTimer));
   if(signal.aborted)throw Error('Account lookup canceled');
   if(records!==null&&records!==undefined){for(const row of records){const found=await verify(row,signal);if(found){stopIndex();writeDeployedAccount(owner,chainId,found.address,storage);onStep?.('found');return {...found,source:'owner-index'};}}if(records.complete){stopIndex();onStep?.('not-found');return {address:predicted[0]?.address||'',deployed:false,source:'not-found'};}}
   stopIndex();
   const found=await scan(signal);if(found){writeDeployedAccount(owner,chainId,found.address,storage);onStep?.('found');return {...found,source:'factory-log'};}
   onStep?.('not-found');return {address:predicted[0]?.address||'',deployed:false,source:'not-found'};
  }finally{signal.removeEventListener('abort',stopIndex);stopIndex();}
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
export const scanProgressPrefix='quantumsafe_scan_upto_v1:';
export function scanProgressKey(owner,chainId,factory){return scanProgressPrefix+accountDiscoveryKey(owner,chainId)+':'+String(factory||'').toLowerCase();}
export function readScanProgress(owner,chainId,factory,storage,first){
 try{const row=JSON.parse(storage?.getItem(scanProgressKey(owner,chainId,factory))||'null');if(!row||String(row.fromBlock)!==String(first)||!/^\d+$/.test(String(row.scannedTo||'')))return null;return {fromBlock:BigInt(row.fromBlock),scannedTo:BigInt(row.scannedTo)};}catch{return null;}
}
export function writeScanProgress(owner,chainId,factory,first,scannedTo,storage){
 try{if(!storage||scannedTo==null)return;storage.setItem(scanProgressKey(owner,chainId,factory),JSON.stringify({fromBlock:String(first),scannedTo:String(scannedTo)}));}catch{}
}
export function factoryLogQuery(suite,owner,fromBlock,toBlock){
 const event=suite.accountCreatedEvent||factoryCreatedEvent;
 const query={address:suite.accountFactory,event,fromBlock,toBlock};
 const ownerField=event?.inputs?.find(input=>input.indexed&&(input.name==='owner'||input.name==='accountOwner'));
 if(ownerField&&isAddress(owner||'',{strict:false}))query.args={[ownerField.name]:owner};
 return query;
}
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
const SCAN_RANGES=24;
async function scanOneFactory({client,suite,owner,signal,verify,fromBlocks,onStep,storage,scope,tip}){
 const factory=suite.accountFactory,first=BigInt(suite.factoryDeployBlock??fromBlocks[String(factory).toLowerCase()]??0);
 const cached=readScanProgress(owner,scope,factory,storage,first);
 const covered=cached&&cached.scannedTo>=first?cached.scannedTo:first-1n;
 const task={suite,factory,first,low:covered>=tip?tip+1n:covered+1n,high:tip};
 const takeBack=()=>{if(task.low>task.high)return null;const toBlock=task.high,fromBlock=toBlock>=task.low+99n?toBlock-99n:task.low;task.high=fromBlock===0n?-1n:fromBlock-1n;return {fromBlock,toBlock,dir:'back'};};
 const takeFwd=()=>{if(task.low>task.high)return null;const fromBlock=task.low,toBlock=fromBlock+99n<task.high?fromBlock+99n:task.high;task.low=toBlock+1n;return {fromBlock,toBlock,dir:'fwd'};};
 while(task.low<=task.high){
  if(signal?.aborted)throw Error('Account lookup canceled');
  const ranges=[];
  const back=takeBack();if(back)ranges.push(back);
  const fwd=takeFwd();if(fwd)ranges.push(fwd);
  while(ranges.length<SCAN_RANGES){
   const more=takeBack()||takeFwd();
   if(!more)break;
   ranges.push(more);
  }
  if(!ranges.length)break;
  const pages=await Promise.all(ranges.map(async t=>({fromBlock:t.fromBlock,logs:await rpcGetLogs(client,factoryLogQuery(suite,owner,t.fromBlock,t.toBlock),signal)})));
  const logs=pages.flatMap(p=>p.logs).sort((a,b)=>Number(b.blockNumber)-Number(a.blockNumber)||Number(b.logIndex)-Number(a.logIndex));
  const txs=await Promise.all(logs.map(async log=>{if(signal?.aborted)throw Error('Account lookup canceled');return client.getTransaction({hash:log.transactionHash});}));
  for(let i=0;i<logs.length;i++){
   if(signal?.aborted)throw Error('Account lookup canceled');
   const log=logs[i];
   if(factoryTransactionOwner(txs[i],suite.accountFactory,suite.hashBasedValidator).toLowerCase()!==owner.toLowerCase())continue;
   const found=await verify({address:log.args.account,validator:log.args.validator,salt:String(log.args.salt),suite},signal);
   if(found)return found;
  }
  onStep?.('logs');
 }
 writeScanProgress(owner,scope,factory,first,tip,storage);
 return null;
}
export async function scanFactoryAccountsFast({client,suites,owner,signal,verify,fromBlocks={},onStep,storage,chainId}){
 const tip=await client.getBlockNumber();const scope=Number(chainId??client?.chain?.id??0);
 const local=new AbortController();
 const stop=()=>local.abort();
 signal?.addEventListener('abort',stop,{once:true});
 if(signal?.aborted)local.abort();
 try{
  let winner=null;
  await Promise.all(suites.map(async suite=>{
   try{
    const found=await scanOneFactory({client,suite,owner,signal:local.signal,verify,fromBlocks,onStep,storage,scope,tip});
    if(found){if(!winner)winner=found;local.abort();}
   }catch(error){
    if(local.signal.aborted&&!signal?.aborted)return;
    throw error;
   }
  }));
  return winner;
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
