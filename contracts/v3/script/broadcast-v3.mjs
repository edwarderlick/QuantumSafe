import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {forge,rpc} from './deploy-guarded.mjs';
const manifestFile=path.resolve('../deployments/qms-testnet-v3.json');
function save(m){fs.mkdirSync(path.dirname(manifestFile),{recursive:true});fs.writeFileSync(manifestFile,JSON.stringify(m,null,2));}
export function calldata(signature,args=[]){const r=spawnSync('cast',['calldata',signature,...args],{encoding:'utf8',windowsHide:true});if(r.status!==0)throw new Error('Public ABI encoding failed');return r.stdout.trim();}
export async function call(address,signature,args=[]){return await rpc('eth_call',[{to:address,data:calldata(signature,args)},'latest']);}
function addressOf(hex){return '0x'+hex.slice(-40);}
async function code(address){const hex=await rpc('eth_getCode',[address,'latest']);if(!hex||hex==='0x')throw new Error('Missing deployed bytecode: '+address);return (hex.length-2)/2;}
async function equalAddress(address,sig,expected){const actual=addressOf(await call(address,sig));if(actual.toLowerCase()!==expected.toLowerCase())throw new Error('Wiring mismatch for '+sig);return actual;}
async function equalUint(address,sig,expected){const value=BigInt(await call(address,sig));if(value!==BigInt(expected))throw new Error('Unexpected '+sig);return value.toString();}
async function verified(m,name,address,receipt,internal=false){
 const bytecodeBytes=await code(address);
 const item={address,deployTxHash:receipt.transactionHash,blockNumber:Number(BigInt(receipt.blockNumber)),bytecodeBytes,internalCreation:internal,wiring:{},verification:{status:'pending'}};
 if(name==='SenderCreator')item.wiring.entryPoint=await equalAddress(address,'entryPoint()',m.contracts.EntryPoint.address);
 if(name==='ECDSAValidator')await equalUint(address,'supportsMessageSignatures()',1);
 if(name==='HashBasedValidator'||name==='HybridValidator'){item.wiring.merkleDepth=Number(await equalUint(address,'MERKLE_DEPTH()',6));item.wiring.maxKeys=Number(await equalUint(address,'MAX_KEYS()',64));await equalUint(address,'supportsMessageSignatures()',0);}
 if(name==='AccountFactory')item.wiring.entryPoint=await equalAddress(address,'entryPoint()',m.contracts.EntryPoint.address);
 if(name==='BasicPaymaster'){
  item.wiring.entryPoint=await equalAddress(address,'entryPoint()',m.contracts.EntryPoint.address);
  item.wiring.factory=await equalAddress(address,'factory()',m.contracts.AccountFactory.address);
  item.wiring.owner=await equalAddress(address,'owner()',m.deployer);
  await equalUint(address,'sponsorAll()',0);await equalUint(address,'sponsorFactoryAccounts()',0);
  item.wiring.sponsorAll=false;item.wiring.sponsorFactoryAccounts=false;
 }
 item.bytecodeAndWiringVerified=true;m.contracts[name]=item;save(m);
 console.log(JSON.stringify({contract:name,...item},null,2));
}
if(process.argv[1]?.endsWith('broadcast-v3.mjs')){
 try{
  if(Number(BigInt(await rpc('eth_chainId')))!==19480)throw new Error('Wrong chain, no broadcast');
  const pre=JSON.parse(fs.readFileSync('preflight-public.json','utf8'));
  const sim=JSON.parse(fs.readFileSync('simulation-public.json','utf8'));
  if(!sim.sufficient)throw new Error('Insufficient simulation budget');
  if(fs.existsSync(manifestFile))throw new Error('Deployment manifest already exists; inspect it before any retry');
  const balance=BigInt(await rpc('eth_getBalance',[pre.deployer,'latest']));
  if(balance<31444701523105634n)throw new Error('Deployer balance below approved estimated requirement');
  const m={schemaVersion:1,network:'QMS Testnet',chainId:19480,rpc:'https://rpc.testnet.qms.finance',explorer:'https://testnet.qmsscan.io',deployer:pre.deployer,startedAt:new Date().toISOString(),status:'deploying',simulation:sim,contracts:{},transactions:[],paymasterFunding:null,smokeTest:null};save(m);
  const stages=[null,'EntryPoint','ECDSAValidator','HashBasedValidator','HybridValidator','AccountFactory','BasicPaymaster','PaymasterFunding'];
  for(let stage=1;stage<=7;stage++){
   if(Number(BigInt(await rpc('eth_chainId')))!==19480)throw new Error('Wrong chain');
   const extra={QS_V3_STAGE:String(stage)};
   if(stage>1)extra.QS_V3_ENTRYPOINT=m.contracts.EntryPoint.address;
   if(stage>=6)extra.QS_V3_FACTORY=m.contracts.AccountFactory.address;
   if(stage===7)extra.QS_V3_PAYMASTER=m.contracts.BasicPaymaster.address;
   forge(['script/DeployV3.s.sol:DeployV3','--rpc-url','https://rpc.testnet.qms.finance','--chain-id','19480','--offline','--broadcast','--slow','--confirmations','1','--timeout','180'],extra);
   const artifact=JSON.parse(fs.readFileSync('broadcast/DeployV3.s.sol/19480/run-latest.json','utf8'));
   if(artifact.receipts?.length!==1)throw new Error('Expected exactly one mined receipt at this stage');
   const observed=artifact.receipts[0];const receipt=await rpc('eth_getTransactionReceipt',[observed.transactionHash]);
   if(!receipt||BigInt(receipt.status)!==1n)throw new Error('Deployment transaction did not succeed');
   const tx=await rpc('eth_getTransactionByHash',[receipt.transactionHash]);
   if(tx.from.toLowerCase()!==m.deployer.toLowerCase()||Number(BigInt(tx.chainId))!==19480)throw new Error('Unexpected transaction signer or chain');
   m.transactions.push({stage:stages[stage],hash:receipt.transactionHash,blockNumber:Number(BigInt(receipt.blockNumber)),gasUsed:BigInt(receipt.gasUsed).toString(),effectiveGasPriceWei:BigInt(receipt.effectiveGasPrice).toString(),valueWei:BigInt(tx.value).toString()});save(m);
   if(stage===7){
    const pm=m.contracts.BasicPaymaster.address;
    const deposit=BigInt(await call(pm,'getDeposit()'));
    if(deposit!==20000000000000000n||BigInt(tx.value)!==deposit)throw new Error('Paymaster funding mismatch');
    m.paymasterFunding={amountQms:'0.02',txHash:receipt.transactionHash,blockNumber:Number(BigInt(receipt.blockNumber)),verified:true};save(m);console.log(JSON.stringify({paymasterFunding:m.paymasterFunding},null,2));
   }else{
    await verified(m,stages[stage],receipt.contractAddress,receipt);
    if(stage===1){const child=addressOf(await call(receipt.contractAddress,'senderCreator()'));await verified(m,'SenderCreator',child,receipt,true);}
   }
  }
  m.status='infrastructure-deployed';m.infrastructureCompletedAt=new Date().toISOString();m.deployerBalanceAfterInfrastructureWei=BigInt(await rpc('eth_getBalance',[m.deployer,'latest'])).toString();save(m);
  console.log('QMS Testnet infrastructure deployment complete. Manifest: '+manifestFile);
 }catch(e){console.error(e.message);process.exitCode=1;}
}
