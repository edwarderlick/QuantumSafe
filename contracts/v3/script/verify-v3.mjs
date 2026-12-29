import fs from 'node:fs';import {spawn,spawnSync} from 'node:child_process';
const file='../deployments/qms-testnet-v3.json';
const exec=args=>{const r=spawnSync('cast',args,{encoding:'utf8',windowsHide:true});if(r.status!==0)throw new Error('Public constructor ABI encoding failed');return r.stdout.trim();};
function run(args){return new Promise(resolve=>{const env={...process.env};for(const k of Object.keys(env))if(/PRIVATE_KEY|ETHERSCAN_API_KEY|API_KEY/.test(k))delete env[k];const child=spawn('forge',args,{env,windowsHide:true});let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);const timer=setTimeout(()=>child.kill(),150000);child.on('close',code=>{clearTimeout(timer);resolve({code,output});});child.on('error',()=>{clearTimeout(timer);resolve({code:-1,output:'Verifier process unavailable'});});});}
const targets={EntryPoint:'src/core/EntryPoint.sol:EntryPoint',SenderCreator:'src/core/SenderCreator.sol:SenderCreator',ECDSAValidator:'src/validators/ECDSAValidator.sol:ECDSAValidator',HashBasedValidator:'src/validators/HashBasedValidator.sol:HashBasedValidator',HybridValidator:'src/validators/HybridValidator.sol:HybridValidator',AccountFactory:'src/factory/QuantumSafeAccountFactory.sol:QuantumSafeAccountFactory',BasicPaymaster:'src/paymasters/BasicPaymaster.sol:BasicPaymaster',QuantumSafeAccount:'src/core/QuantumSafeAccount.sol:QuantumSafeAccount'};
try{
 const m=JSON.parse(fs.readFileSync(file));if(m.status!=='deployed-and-smoke-tested')throw new Error('Finish smoke test before recording verification results');
 const jobs=Object.entries(targets);let cursor=0;
 async function worker(){while(cursor<jobs.length){const [name,target]=jobs[cursor++];const item=m.contracts[name];if(!item||item.verification?.status==='verified')continue; await new Promise(r=>setTimeout(r,10000));
 const args=['verify-contract',item.address,target,'--chain','19480','--verifier','blockscout','--verifier-url','https://testnet.qmsscan.io/api/','--compiler-version','v0.8.24+commit.e11b9ed9','--watch','--skip-is-verified-check','--retries','3','--delay','3'];
 let constructor;
 if(name==='AccountFactory'||name==='QuantumSafeAccount')constructor=exec(['abi-encode','constructor(address)',m.contracts.EntryPoint.address]);
 if(name==='BasicPaymaster')constructor=exec(['abi-encode','constructor(address,address,address)',m.contracts.EntryPoint.address,m.deployer,m.contracts.AccountFactory.address]);
 if(constructor)args.push('--constructor-args',constructor);
 const r=await run(args);
 // Check explorer directly as the authoritative final source status.
 let sourceVerified=false;let contractName=null;
 try{const response=await fetch(m.explorer+'/api?module=contract&action=getsourcecode&address='+item.address,{signal:AbortSignal.timeout(20000)});const j=await response.json();sourceVerified=!!j.result?.[0]?.SourceCode;contractName=j.result?.[0]?.ContractName||null;}catch{}
 const log=r.output.split(/\r?\n/).filter(x=>/success|verified|Error:|Response:|failed|Message:|GUID:/i.test(x)).slice(-8).join('\n').slice(0,1600);
 item.verification={status:sourceVerified?'verified':'failed',provider:'QMSScan Blockscout',checkedAt:new Date().toISOString(),contractName,commandExitCode:r.code,summary:log||'Explorer did not return verified source.'};
 fs.writeFileSync(file,JSON.stringify(m,null,2));console.log(JSON.stringify({contract:name,address:item.address,verification:item.verification},null,2));
 }}
 await worker();
 m.sourceVerificationSummary={verified:Object.values(m.contracts).filter(x=>x.verification?.status==='verified').length,total:Object.keys(m.contracts).length};fs.writeFileSync(file,JSON.stringify(m,null,2));
}catch(e){console.error(e.message);process.exitCode=1;}


