import {createPublicClient,http,encodeAbiParameters,getAddress,isAddress} from 'viem';
import {QuantumSafeAccountFactoryABI} from '../../../src/contracts/abis.js';
import {CHAINS_CONFIG,getContractAddresses,getPreviousGenerations,generationForEntryPoint} from '../../../src/contracts/addresses.js';
import {discoverAccountFast,ownerIndexedAccounts,scanFactoryAccountsFast} from '../../../src/utils/fastAccountDiscovery.js';

const chainId=19480;
const cfg=CHAINS_CONFIG[chainId];
const client=createPublicClient({transport:http(cfg.rpcUrl)});
const suites=[{...getContractAddresses(chainId),protocolVersion:3},...getPreviousGenerations(chainId).filter(g=>g.operational)];
const abi=QuantumSafeAccountFactoryABI;
const cases=[
 {label:'v3 ECDSA',owner:'0x8c5b5b00c09ebe8006e2474aacdb37aafdf92874'},
 {label:'v3 Hybrid',owner:'0x301326b06fade390396e6bf2a124f6b0fb225da8'},
 {label:'v3 W-OTS+',owner:'0xA21c861D2669ce499534e3Da31C10417bd5ABbC1'},
 {label:'v2',owner:'0xeb30a36f9caa610c95690ad83d19089100785b1e'}
];

function blockedFetch(url,init){
 if(String(url).includes('qmsscan'))return Promise.reject(Object.assign(new Error('blocked testnet.qmsscan.io'),{name:'TypeError'}));
 return fetch(url,init);
}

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

async function runCase(row,blocked){
 const steps=[];
 const t0=performance.now();
 const result=await discoverAccountFast({
  owner:row.owner,chainId,storage:null,verify,
  onStep:(step)=>steps.push({step,ms:Math.round(performance.now()-t0)}),
  predict:async()=>{
   const results=await Promise.all(suites.flatMap(suite=>['0'].map(async salt=>({
    address:await client.readContract({address:suite.accountFactory,abi,functionName:'getAddress',args:[suite.ecdsaValidator,encodeAbiParameters([{type:'address'}],[row.owner]),BigInt(salt)]}),
    salt,validator:suite.ecdsaValidator,suite
   }))));
   return results;
  },
  indexed:signal=>ownerIndexedAccounts({owner:row.owner,chainId,suites,client,abi,explorer:cfg.explorerUrl,signal,fetcher:blocked?blockedFetch:fetch}),
  scan:signal=>scanFactoryAccountsFast({client,suites,owner:row.owner,signal,verify})
 });
 return {label:row.label,owner:row.owner,blocked,ms:Math.round(performance.now()-t0),source:result.source,address:result.address,deployed:result.deployed,steps};
}

const out=[];
for(const blocked of [false,true]){
 for(const row of cases){
  const result=await runCase(row,blocked);
  out.push(result);
  console.log((blocked?'blocked':'qmsscan')+'\t'+row.label+'\t'+result.ms+'ms\t'+result.source+'\t'+result.address);
 }
}
await import('node:fs/promises').then(fs=>fs.writeFile(new URL('./timings.json',import.meta.url),JSON.stringify(out,null,2)));
