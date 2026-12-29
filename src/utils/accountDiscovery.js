import {decodeEventLog,parseAbiItem,isAddress} from 'viem';
export const accountCreatedEvent=parseAbiItem('event AccountCreated(address indexed account,address indexed validator,uint256 salt)');
const same=(a,b)=>String(a||'').toLowerCase()===String(b||'').toLowerCase();
export function createdAccountFromReceipt(receipt,factory,validator){
 for(const log of receipt?.logs||[]){if(!same(log.address,factory))continue;try{const e=decodeEventLog({abi:[accountCreatedEvent],...log});if(!validator||same(e.args.validator,validator))return e.args.account;}catch{}}
 return null;
}
export async function discoverFactoryAccountRecords({client,factory,owner,fromBlock=0n}){
 if(!isAddress(owner,{strict:false}))return [];
 const tip=await client.getBlockNumber(),out=[];
 for(let end=tip;end>=BigInt(fromBlock);){const start=end-99n>BigInt(fromBlock)?end-99n:BigInt(fromBlock);const logs=await client.getLogs({address:factory,event:accountCreatedEvent,fromBlock:start,toBlock:end});
  for(const log of [...logs].reverse()){const tx=await client.getTransaction({hash:log.transactionHash});if(same(tx.from,owner)&&log.args?.account)out.push({address:log.args.account,salt:String(log.args.salt??0),validator:log.args.validator,blockNumber:String(log.blockNumber??0)});}
  if(start===BigInt(fromBlock))break;end=start-1n;
 }
 return [...new Map(out.map(row=>[row.address.toLowerCase(),row])).values()];
}
export function backupAccountAddress(raw,chainId){try{const doc=typeof raw==='string'?JSON.parse(raw):raw;if(doc.chainId!=null&&Number(doc.chainId)!==Number(chainId))throw Error('This backup belongs to a different network.');const account=doc.account||doc.accountAddress;if(!isAddress(account,{strict:false}))return null;return account;}catch(error){if(/different network/.test(error.message))throw error;return null;}}

// Read-only startup metadata, scoped to the connected owner and chain.
export function accountDiscoveryKey(owner,chainId){const a=String(owner||'').toLowerCase(),c=Number(chainId);return /^0x[0-9a-f]{40}$/.test(a)&&Number.isSafeInteger(c)&&c>0?a+':'+c:'';}
const deployedCachePrefix='quantumsafe_deployed_account_v1:';
export function readDeployedAccount(owner,chainId,storage){const scope=accountDiscoveryKey(owner,chainId);if(!scope)return null;try{const v=JSON.parse(storage?.getItem(deployedCachePrefix+scope)||'null');return v?.deployed===true&&/^0x[0-9a-f]{40}$/i.test(v.address||'')?{address:v.address,deployed:true}:null;}catch{return null;}}
export function writeDeployedAccount(owner,chainId,address,storage){const scope=accountDiscoveryKey(owner,chainId);if(!scope)return;try{if(/^0x[0-9a-f]{40}$/i.test(address||''))storage?.setItem(deployedCachePrefix+scope,JSON.stringify({address,deployed:true}));else storage?.removeItem(deployedCachePrefix+scope);}catch{}}
export function scopedAccountSnapshot(scope,resolvedScope,resolved,cached){return scope&&scope===resolvedScope?resolved:{smartAccountAddress:cached?.address||'',isAccountDeployed:!!cached?.deployed};}

export async function discoverFactoryAccounts(options){return (await discoverFactoryAccountRecords(options)).map(row=>row.address);}
