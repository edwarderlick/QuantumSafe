// QMS Testnet only. Secret material is loaded inside this process, never emitted.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createPublicClient,http,defineChain,encodeDeployData,getContractAddress,keccak256,formatEther} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
const ROOT=path.resolve(import.meta.dirname,'../../..');
const RPC='https://rpc.testnet.qms.finance';
const DEPLOYER='0xc3cF7A6fbbf39cb04353fb4ba2F13A76854e1bdf';
const CHAIN=defineChain({id:19480,name:'QMS Testnet',nativeCurrency:{name:'QMS',symbol:'QMS',decimals:18},rpcUrls:{default:{http:[RPC]}}});
const manifestPath=path.join(ROOT,'deployments/qms-testnet-mldsa.json');
const helperHash='0x4afb4435879cdf8e50474c7aab2bc3a679caed432550ad6dba64f509309a817b';
const client=createPublicClient({chain:CHAIN,transport:http(RPC,{timeout:30000,retryCount:2})});
const save=m=>fs.writeFileSync(manifestPath,JSON.stringify(m,null,2)+'\n');
export function signer(){
  // Same gitignored source locations as the existing v3 deploy process.
  let key=process.env.QMS_DEPLOYER_PRIVATE_KEY||process.env.DEPLOYER_PRIVATE_KEY||process.env.PRIVATE_KEY;
  if(!key){
    for(const file of [path.join(ROOT,'.env'),path.join(ROOT,'contracts/.env')]){
      if(!fs.existsSync(file))continue;
      const contents=fs.readFileSync(file,'utf8');
      for(const name of ['QMS_DEPLOYER_PRIVATE_KEY','DEPLOYER_PRIVATE_KEY','PRIVATE_KEY']){
        const match=contents.match(new RegExp('^\\s*(?:export\\s+)?'+name+'\\s*=\\s*(.*?)\\s*$','m'));
        if(!match)continue;
        let value=match[1].trim();
        if(value.startsWith('"')||value.startsWith("'"))value=value.slice(1,value.indexOf(value[0],1));
        else value=value.replace(/\s+#.*$/,'');
        if(value){key=value;break;}
      }
      if(key)break;
    }
  }
  if(!key)throw Error('Set QMS_DEPLOYER_PRIVATE_KEY in the deploy-process environment.');
  process.env.QMS_DEPLOYER_PRIVATE_KEY=key;
  let account;
  try{account=privateKeyToAccount(key.startsWith('0x')?key:'0x'+key);}catch{throw Error('QMS_DEPLOYER_PRIVATE_KEY is not a valid deployer key. No secret was emitted.');}
  delete process.env.QMS_DEPLOYER_PRIVATE_KEY;
  if(account.address.toLowerCase()!==DEPLOYER.toLowerCase())throw Error('Signer does not match the authorized public deployer.');
  return account;
}
function artifact(name){
 const a=JSON.parse(fs.readFileSync(path.join(ROOT,'contracts/v3/out',name+'.sol',name+'.json')));
 const m=typeof a.metadata==='string'?JSON.parse(a.metadata):a.metadata;
 const verifier=name==='MLDSA44Verifier';
 if(!m.compiler.version.startsWith(verifier?'0.8.30+':'0.8.24+')||m.settings.optimizer.runs!==(verifier?10000:200)||!m.settings.optimizer.enabled||!m.settings.viaIR||m.settings.evmVersion!=='shanghai')throw Error('Pinned compiler settings mismatch.');
 return a;
}
export function linkedRuntime(a,address){
 let bytes=a.deployedBytecode.object.slice(2);
 for(const refs of Object.values(a.deployedBytecode.immutableReferences||{}))for(const r of refs)bytes=bytes.slice(0,r.start*2)+address.slice(2).toLowerCase().padStart(r.length*2,'0')+bytes.slice((r.start+r.length)*2);
 return '0x'+bytes;
}
let phase='initialization';
async function main(){
 phase='branch check';
 const branch=execFileSync('git',['-c','safe.directory=D:/QuantumSafe','branch','--show-current'],{cwd:ROOT,encoding:'utf8'}).trim();
 if(branch!=='ui-redesign-taiko')throw Error('Wrong branch. No deployment.');
 phase='RPC chain check';
 if(await client.getChainId()!==19480)throw Error('Wrong RPC chain.');
 phase='signer loading';const account=signer();
 phase='public balance and nonce';
 const balance=await client.getBalance({address:account.address});
 const nonce=await client.getTransactionCount({address:account.address,blockTag:'pending'});
 const gasPrice=await client.getGasPrice();
 phase='artifact preparation';
 const helper='0x'+fs.readFileSync(path.join(ROOT,'contracts/v3/src/vendor/fireblocks/f1600_170.hex'),'utf8').trim().replace(/^0x/,'');
 if(keccak256(helper)!==helperHash)throw Error('Helper runtime hash mismatch.');
 const length=((helper.length-2)/2).toString(16).padStart(4,'0');
 const helperInit='0x61'+length+'600e60003961'+length+'6000f3'+helper.slice(2);
 const names=['FireblocksHelper','MLDSA44Verifier','MLDSAValidator','HybridMLDSAValidator'];
 const addresses=names.map((_,i)=>getContractAddress({from:account.address,nonce:BigInt(nonce+i)}));
 const artifacts=names.map((name,i)=>i?artifact(name):null);
 const runtimes=[helper,...artifacts.slice(1).map((a,i)=>linkedRuntime(a,addresses[i===0?0:1]))];
 if((runtimes[1].length-2)/2>=24576)throw Error('Verifier exceeds EIP-170.');
 const overrides=Object.fromEntries(addresses.map((address,i)=>[address,{code:runtimes[i]}]));
 const data=[helperInit,...artifacts.slice(1).map((a,i)=>encodeDeployData({abi:a.abi,bytecode:a.bytecode.object,args:[addresses[i===0?0:1]]}))];
 const estimates=[];
 for(let i=0;i<4;i++){
  phase='estimate '+names[i];
  const raw=await client.request({method:'eth_estimateGas',params:[{from:account.address,nonce:'0x'+(nonce+i).toString(16),data:data[i]},'latest',{...Object.fromEntries(Object.entries(overrides).slice(0,i)),[account.address]:{nonce:'0x'+(nonce+i).toString(16)}}]});
  estimates.push(BigInt(raw));
 }
 const required=estimates.reduce((a,b)=>a+b*13n/10n,0n)*gasPrice*2n;
 const plan={chainId:19480,deployer:account.address,balanceQms:formatEther(balance),pendingNonce:nonce,gasPriceWei:String(gasPrice),maximumDeploymentFeeQms:formatEther(required),contracts:names.map((name,i)=>({name,address:addresses[i],estimatedGas:String(estimates[i]),runtimeBytes:(runtimes[i].length-2)/2,runtimeHash:keccak256(runtimes[i])}))};
 fs.writeFileSync(path.join(ROOT,'scratch/mldsa-deployer-plan.json'),JSON.stringify(plan,null,2));
 console.log(JSON.stringify(plan,null,2));
 if(balance<required||required>10000000000000000n)throw Error('Deployment balance/budget check failed.');
 if(!process.argv.includes('--deploy'))return;
 if(fs.existsSync(manifestPath))throw Error('Deployment manifest already exists. Inspect/resume explicitly; never redeploy automatically.');
 const m={chainId:19480,deployer:account.address,rpc:RPC,explorer:'https://testnet.qmsscan.io',status:'deploying',startedAt:new Date().toISOString(),plan,contracts:{},tests:[]};save(m);
 for(let i=0;i<4;i++){
  if(await client.getChainId()!==19480||await client.getTransactionCount({address:account.address,blockTag:'pending'})!==nonce+i)throw Error('Chain or pending nonce changed. Stop.');
  const gas=estimates[i]*13n/10n;
  const serialized=await account.signTransaction({chainId:19480,nonce:nonce+i,gas,gasPrice:gasPrice*2n,data:data[i],type:'legacy'});
  const txHash=keccak256(serialized);
  m.contracts[names[i]]={address:addresses[i],deployTxHash:txHash,status:'signed-not-yet-confirmed',runtimeHash:keccak256(runtimes[i]),runtimeBytes:(runtimes[i].length-2)/2};save(m);
  const sent=await client.sendRawTransaction({serializedTransaction:serialized});
  if(sent!==txHash)throw Error('Transaction hash mismatch.');
  const receipt=await client.waitForTransactionReceipt({hash:txHash,confirmations:1,timeout:180000});
  if(receipt.status!=='success'||receipt.contractAddress?.toLowerCase()!==addresses[i].toLowerCase())throw Error('Deployment receipt mismatch.');
  const code=await client.getCode({address:addresses[i]});
  if(code?.toLowerCase()!==runtimes[i].toLowerCase())throw Error('On-chain runtime does not match the pinned artifact.');
  Object.assign(m.contracts[names[i]],{status:'runtime-verified',blockNumber:Number(receipt.blockNumber),gasUsed:String(receipt.gasUsed),effectiveGasPriceWei:String(receipt.effectiveGasPrice),verification:{status:i?'pending':'raw-runtime-only'}});save(m);
  console.log(JSON.stringify({contract:names[i],...m.contracts[names[i]]}));
 }
 m.status='infrastructure-deployed';m.completedAt=new Date().toISOString();save(m);
}
if(path.resolve(process.argv[1]||'')===import.meta.filename)main().catch(error=>{const allowed=['Set QMS_DEPLOYER_PRIVATE_KEY','QMS_DEPLOYER_PRIVATE_KEY is not','Signer does not match','Wrong branch','Wrong RPC','Pinned compiler','Helper runtime','Verifier exceeds','Deployment balance','Deployment manifest already','Chain or pending','Transaction hash mismatch','Deployment receipt mismatch','On-chain runtime'];console.error(allowed.some(x=>error.message.startsWith(x))?error.message:'Deployment process stopped. Phase: '+phase+'. No secret or raw exception was emitted. Inspect the public manifest/receipts before retrying.');process.exitCode=1;});
