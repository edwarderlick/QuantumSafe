import {decodeEventLog,decodeFunctionData,parseAbiItem,isAddress} from 'viem';
export const accountCreatedEvent=parseAbiItem('event AccountCreated(address indexed account,address indexed validator,uint256 salt)');
const same=(a,b)=>String(a||'').toLowerCase()===String(b||'').toLowerCase();
export function createdAccountFromReceipt(receipt,factory,validator){
 for(const log of receipt?.logs||[]){if(!same(log.address,factory))continue;try{const e=decodeEventLog({abi:[accountCreatedEvent],...log});if(!validator||same(e.args.validator,validator))return e.args.account;}catch{}}
 return null;
}
const createAccountFunction=parseAbiItem('function createAccount(address validator,bytes initData,uint256 salt) returns(address)');
export function factoryTransactionOwner(tx,factory,hashBasedValidator){
 if(tx?.to&&factory&&!same(tx.to,factory))return '';
 if(!tx?.input)return tx?.from||'';
 try{const decoded=decodeFunctionData({abi:[createAccountFunction],data:tx.input});const [validator,data]=decoded.args;if(hashBasedValidator&&same(validator,hashBasedValidator))return isAddress(tx.from||'',{strict:false})?tx.from:'';return data?.length>=66?'0x'+data.slice(26,66):'';}catch{return '';}
}
const discoveryCachePrefix='quantumsafe_factory_history_v3:';
function discoveryCanceled(){return Object.assign(new Error('Account preparation canceled. No account was created.'),{code:'NEW_ACCOUNT_CANCELED'});}
function checkDiscoverySignal(signal){if(signal?.aborted)throw discoveryCanceled();}
function discoveryRead(action,signal,timeoutMs){
 checkDiscoverySignal(signal);
 return new Promise((resolve,reject)=>{
  let settled=false,timer;const finish=(fn,value)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);fn(value);};
  const cancel=()=>finish(reject,discoveryCanceled());signal?.addEventListener('abort',cancel,{once:true});
  timer=setTimeout(()=>finish(reject,Object.assign(new Error('QMS Testnet is taking too long to return account records. Retry to continue from saved progress.'),{code:'ACCOUNT_DISCOVERY_TIMEOUT'})),timeoutMs);
  Promise.resolve().then(()=>{checkDiscoverySignal(signal);return action();}).then(value=>finish(resolve,value),error=>finish(reject,error));
 });
}
// The public QMS RPC permits at most 100 inclusive blocks per getLogs call
// (toBlock = fromBlock + 99). Checkpoint only contiguous successful pages.
export const GET_LOGS_MAX_BLOCKS=100n;
export function clipLogRange(fromBlock,toBlock,limit=GET_LOGS_MAX_BLOCKS){
 const from=BigInt(fromBlock),to=BigInt(toBlock);
 if(to<from)return null;
 const maxTo=from+limit-1n;
 return {fromBlock:from,toBlock:to>maxTo?maxTo:to};
}
export function clipLogRangeFromEnd(fromBlock,toBlock,limit=GET_LOGS_MAX_BLOCKS){
 const from=BigInt(fromBlock),to=BigInt(toBlock);
 if(to<from)return null;
 const minFrom=to-(limit-1n);
 return {fromBlock:minFrom>from?minFrom:from,toBlock:to};
}
export function logRangeSize(fromBlock,toBlock){return BigInt(toBlock)-BigInt(fromBlock)+1n;}
export async function discoverFactoryAccountRecords({client,factory,owner,fromBlock=0n,chainId=client.chain?.id,storage=typeof localStorage!=='undefined'?localStorage:null,onProgress,signal,hashBasedValidator,timeoutMs=15000}){
 if(!isAddress(owner,{strict:false}))return [];
 const first=BigInt(fromBlock),tip=await discoveryRead(()=>client.getBlockNumber(),signal,timeoutMs),key=chainId?discoveryCachePrefix+Number(chainId)+':'+factory.toLowerCase()+':'+owner.toLowerCase():'';
 let cached=null;try{cached=key?JSON.parse(storage?.getItem(key)||'null'):null;}catch{}
 const valid=cached?.fromBlock===String(first)&&/^\d+$/.test(cached.scannedTo||'')&&BigInt(cached.scannedTo)<=tip&&Array.isArray(cached.records)&&cached.records.every(row=>isAddress(row.address,{strict:false})&&/^\d+$/.test(row.salt||'')&&/^\d+$/.test(row.blockNumber||''));
 let records=valid?cached.records:[],next=valid?BigInt(cached.scannedTo)+1n:first;
 // Re-read a small overlap on completed scans to reconcile a recent chain reorg.
 if(valid&&cached.complete)next=BigInt(cached.scannedTo)>first+11n?BigInt(cached.scannedTo)-11n:first;
 const page=GET_LOGS_MAX_BLOCKS;
 const total=tip>=next?Number((tip-next)/page)+1:0;let checked=0;
 const notify=()=>{try{onProgress?.({checked,total,percent:total?Math.min(100,Math.floor(checked/total*100)):100});}catch{}};
 notify();const txs=new Map();
 while(next<=tip){
  checkDiscoverySignal(signal);const ranges=[];for(let i=0;i<3&&next+BigInt(i)*page<=tip;i++){const clipped=clipLogRange(next+BigInt(i)*page,tip);if(clipped)ranges.push([clipped.fromBlock,clipped.toBlock]);}
  const pages=await Promise.all(ranges.map(async([a,b])=>{
   const logs=await discoveryRead(()=>client.getLogs({address:factory,event:accountCreatedEvent,fromBlock:a,toBlock:b}),signal,timeoutMs),rows=[];
   for(const [position,log] of logs.entries()){checkDiscoverySignal(signal);if(!log.args?.account)continue;let tx=txs.get(log.transactionHash);if(!tx){tx=discoveryRead(()=>client.getTransaction({hash:log.transactionHash}),signal,timeoutMs);txs.set(log.transactionHash,tx);}if(same(factoryTransactionOwner(await tx,factory,hashBasedValidator),owner))rows.push({address:log.args.account,salt:String(log.args.salt??0),validator:log.args.validator,blockNumber:String(log.blockNumber??b),logIndex:Number(log.logIndex??position)});}
   return rows;
  }));
  checkDiscoverySignal(signal);const through=ranges.at(-1)[1];records=records.filter(row=>BigInt(row.blockNumber)<next||BigInt(row.blockNumber)>through).concat(pages.flat());records=[...new Map(records.map(row=>[row.address.toLowerCase(),row])).values()];
  try{if(key)storage?.setItem(key,JSON.stringify({fromBlock:String(first),scannedTo:String(through),complete:through===tip,records}));}catch{}
  next=through+1n;checked+=ranges.length;notify();
 }
 records.sort((a,b)=>BigInt(a.blockNumber)>BigInt(b.blockNumber)?-1:BigInt(a.blockNumber)<BigInt(b.blockNumber)?1:(b.logIndex||0)-(a.logIndex||0));
 return records;
}
export function backupAccountAddress(raw,chainId){try{const doc=typeof raw==='string'?JSON.parse(raw):raw;if(doc.chainId!=null&&Number(doc.chainId)!==Number(chainId))throw Error('This backup belongs to a different network.');const account=doc.account||doc.accountAddress;if(!isAddress(account,{strict:false}))return null;return account;}catch(error){if(/different network/.test(error.message))throw error;return null;}}

// Read-only startup metadata, scoped to the connected owner and chain.
export function accountDiscoveryKey(owner,chainId){const a=String(owner||'').toLowerCase(),c=Number(chainId);return /^0x[0-9a-f]{40}$/.test(a)&&Number.isSafeInteger(c)&&c>0?a+':'+c:'';}
const deployedCachePrefix='quantumsafe_deployed_account_v1:';
export function readDeployedAccount(owner,chainId,storage){const scope=accountDiscoveryKey(owner,chainId);if(!scope)return null;try{const v=JSON.parse(storage?.getItem(deployedCachePrefix+scope)||'null');return v?.deployed===true&&/^0x[0-9a-f]{40}$/i.test(v.address||'')?{address:v.address,deployed:true}:null;}catch{return null;}}
export function writeDeployedAccount(owner,chainId,address,storage){const scope=accountDiscoveryKey(owner,chainId);if(!scope)return;try{if(/^0x[0-9a-f]{40}$/i.test(address||''))storage?.setItem(deployedCachePrefix+scope,JSON.stringify({address,deployed:true}));else storage?.removeItem(deployedCachePrefix+scope);}catch{}}
export function scopedAccountSnapshot(scope,resolvedScope,resolved,cached){return scope&&scope===resolvedScope?resolved:{smartAccountAddress:cached?.address||'',isAccountDeployed:!!cached?.deployed};}

export async function discoverFactoryAccounts(options){return (await discoverFactoryAccountRecords(options)).map(row=>row.address);}
