import fs from 'node:fs';import {encodeAbiParameters} from 'viem';
const file='deployments/qms-testnet-mldsa.json',base='https://testnet.qmsscan.io';
const m=JSON.parse(fs.readFileSync(file));
for(const name of ['MLDSA44Verifier','MLDSAValidator','HybridMLDSAValidator']){
 const a=JSON.parse(fs.readFileSync('contracts/v3/out/'+name+'.sol/'+name+'.json'));const meta=typeof a.metadata==='string'?JSON.parse(a.metadata):a.metadata;
 const sources=Object.fromEntries(Object.keys(meta.sources).map(p=>[p,{content:fs.readFileSync('contracts/v3/'+p,'utf8')}]));
 const target=Object.keys(meta.settings.compilationTarget)[0];const {compilationTarget,...settings}=meta.settings;
 const input={language:'Solidity',sources,settings:{...settings,outputSelection:{'*':{'*':['abi','evm.bytecode','evm.deployedBytecode']}}}};
 const arg=name==='MLDSA44Verifier'?m.contracts.FireblocksHelper.address:m.contracts.MLDSA44Verifier.address;
 const body=new URLSearchParams({module:'contract',action:'verifysourcecode',contractaddress:m.contracts[name].address,sourceCode:JSON.stringify(input),codeformat:'solidity-standard-json-input',contractname:target+':'+name,compilerversion:'v'+meta.compiler.version,optimizationUsed:'1',runs:String(settings.optimizer.runs),constructorArguements:encodeAbiParameters([{type:'address'}],[arg]).slice(2),licenseType:'3'});
 try{const r=await fetch(base+'/api',{method:'POST',body,signal:AbortSignal.timeout(60000)});const response=await r.json();m.contracts[name].verification={status:'submitted',response,url:base+'/address/'+m.contracts[name].address+'?tab=contract'};console.log(JSON.stringify({name,response}));}catch{m.contracts[name].verification={status:'submission-failed',url:base+'/address/'+m.contracts[name].address+'?tab=contract'};console.log(name+': verification submission failed');}
 fs.writeFileSync(file,JSON.stringify(m,null,2));
}
