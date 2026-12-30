import {createPublicClient,http,encodeAbiParameters,getAddress,isAddress} from 'viem';
import {QuantumSafeAccountFactoryABI} from '../../../src/contracts/abis.js';
import {CHAINS_CONFIG,getContractAddresses,getPreviousGenerations,generationForEntryPoint} from '../../../src/contracts/addresses.js';
import {discoverAccountFast,ownerIndexedAccounts,scanFactoryAccountsFast,resetDiscoveryIndexCache} from '../../../src/utils/fastAccountDiscovery.js';
import {writeDeployedAccount} from '../../../src/utils/accountDiscovery.js';
import {factoryCreatedEvent} from '../../../src/utils/fastAccountDiscovery.js';

const chainId=19480;
const cfg=CHAINS_CONFIG[chainId];
const client=createPublicClient({transport:http(cfg.rpcUrl)});
const suites=[{...getContractAddresses(chainId),protocolVersion:3},...getPreviousGenerations(chainId).filter(g=>g.operational)];
const abi=QuantumSafeAccountFactoryABI;
const cases=[
 {label:'v3 ECDSA',owner:'0x8c5b5b00c09ebe8006e2474aacdb37aafdf92874'},
 {label:'v3 Hybrid',owner:'0x301326b06fade390396e6bf2a124f6b0fb225da8'},
 {label:'v3 W-OTS+',owner:'0xA21c861D2669ce499534e3Da31C10417bd5ABbC1'},
 {label:'v2',owner:'0x74229fc41281344A1e200603B9f5788a9671e8c3'}
];

function blockedFetch(url,init){
 if(String(url).includes('qmsscan'))return Promise.reject(Object.assign(new Error('blocked testnet.qmsscan.io'),{name:'TypeError'}));
 return fetch(url,init);
}
function memoryStore(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};}

async function verify(row,signal){
 if(signal?.aborted)return null;
 if(!row?.address||!isAddress(row.address,{strict:false}))return null;
 const code=await client.getCode({address:row.address});
 if(!code||code==='0x')return null;
 const entryPoint=await client.readContract({address:row.address,abi:[{type:'function',name:'entryPoint',stateMutability:'view',inputs:[],outputs:[{type:'address'}]}],functionName:'entryPoint'});
 const suite=generationForEntryPoint(chainId,entryPoint);
 if(!suite?.operational)return null;
 return {...row,address:getAddress(row.address),entryPoint,suite,deployed:true};
}

async function runCase(row,blocked,storage){
 const steps=[];
 const t0=performance.now();
 const result=await discoverAccountFast({
  owner:row.owner,chainId,storage,verify,
  onStep:(step)=>steps.push({step,ms:Math.round(performance.now()-t0)}),
  predict:async()=>{
   const results=await Promise.all(suites.flatMap(suite=>['0'].map(async salt=>({
    address:await client.readContract({address:suite.accountFactory,abi,functionName:'getAddress',args:[suite.ecdsaValidator,encodeAbiParameters([{type:'address'}],[row.owner]),BigInt(salt)]}),
    salt,validator:suite.ecdsaValidator,suite
   }))));
   return results;
  },
  indexed:signal=>ownerIndexedAccounts({owner:row.owner,chainId,suites,client,abi,explorer:cfg.explorerUrl,signal,fetcher:blocked?blockedFetch:fetch}),
  scan:signal=>scanFactoryAccountsFast({client,suites,owner:row.owner,chainId,storage,signal,verify})
 });
 return {label:row.label,owner:row.owner,blocked,ms:Math.round(performance.now()-t0),source:result.source,address:result.address,deployed:result.deployed,steps};
}

const out=[];
for(const blocked of [false,true]){
 resetDiscoveryIndexCache();
 for(const row of cases){
  const result=await runCase(row,blocked,memoryStore());
  out.push(result);
  console.log((blocked?'blocked':'qmsscan')+'\t'+row.label+'\t'+result.ms+'ms\t'+result.source+'\t'+result.address);
 }
}
const v2=cases.find(c=>c.label==='v2');
const first=out.find(r=>r.label==='v2'&&r.blocked);
const store=memoryStore();
writeDeployedAccount(v2.owner,chainId,first.address,store);
const returning=await runCase(v2,true,store);
out.push({...returning,label:'v2 return visit'});
console.log('blocked\tv2 return visit\t'+returning.ms+'ms\t'+returning.source+'\t'+returning.address);

const headT0=performance.now();
const tip=await client.getBlockNumber();
const v3=suites.find(s=>s.protocolVersion===3);
await client.getLogs({address:v3.accountFactory,event:factoryCreatedEvent,fromBlock:tip>99n?tip-99n:0n,toBlock:tip});
const headMs=Math.round(performance.now()-headT0);
out.push({label:'head estimate (latest 100 blocks)',blocked:true,ms:headMs,source:'latest-logs',address:'',deployed:false,tip:String(tip)});
console.log('blocked\thead estimate\t'+headMs+'ms\tlatest-logs\t'+String(tip));

await import('node:fs/promises').then(fs=>fs.writeFile(new URL('./timings.json',import.meta.url),JSON.stringify(out,null,2)));
