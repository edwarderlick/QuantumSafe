import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const root=process.cwd();
function signerEnv(){
  const env={...process.env};
  if(!env.DEPLOYER_PRIVATE_KEY && !env.PRIVATE_KEY){
    for(const file of [path.join(root,'.env'),'D:/QuantumSafe/contracts/.env']){
      if(!fs.existsSync(file))continue;
      const content=fs.readFileSync(file,'utf8');
      for(const name of ['DEPLOYER_PRIVATE_KEY','PRIVATE_KEY']){
        const m=content.match(new RegExp('^\\s*(?:export\\s+)?'+name+'\\s*=\\s*(.*?)\\s*$','m'));
        if(m){let val=m[1].trim(); if(val.startsWith('"')||val.startsWith("'"))val=val.slice(1,val.indexOf(val[0],1));else val=val.replace(/\s+#.*$/,''); if(val)env[name]=val;}
      }
      if(env.DEPLOYER_PRIVATE_KEY||env.PRIVATE_KEY)break;
    }
  }
  if(!env.DEPLOYER_PRIVATE_KEY&&!env.PRIVATE_KEY)throw new Error('Deployment signer not found in existing environment or .env');
  return env;
}
export async function rpc(method,params=[]){
 const r=await fetch('https://rpc.testnet.qms.finance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw new Error('QMS RPC HTTP '+r.status);
 const j=await r.json();if(j.error)throw new Error('QMS RPC error '+j.error.code);return j.result;
}
export function forge(args,extra={}){
 const r=spawnSync('forge',['script',...args],{env:{...signerEnv(),...extra},encoding:'utf8',maxBuffer:32*1024*1024,windowsHide:true});
 // Never emit raw child traces. Scrub signer values before any diagnostic leaves memory.
 let output=(r.stdout||'')+'\n'+(r.stderr||'');
 for(const [name,value] of Object.entries({...signerEnv(),...extra}))if(/PRIVATE_KEY/.test(name)&&value){output=output.split(value).join('[REDACTED]'); output=output.split(value.replace(/^0x/, '')).join('[REDACTED]');}
 if(r.status!==0){
  const safe=output.split(/\r?\n/).filter(x=>/Error:|revert:|insufficient funds|timed out|HTTP|failed|No associated wallet/.test(x)).slice(-8).map(x=>x.replace(/0x[a-fA-F0-9]{64}/g,'[HASH REDACTED]'));
  throw new Error('Forge script failed (exit '+r.status+'): '+safe.join(' | '));
 }
 return output;
}
if(process.argv[2]==='preflight'){
 try{
  const chain=Number(BigInt(await rpc('eth_chainId')));if(chain!==19480)throw new Error('Wrong network; expected chain 19480, got '+chain);
  const out=forge(['script/DeploymentPreflight.s.sol:DeploymentPreflight','--offline']);
  const address=out.match(/PUBLIC_DEPLOYER\s+(0x[a-fA-F0-9]{40})/)?.[1];if(!address)throw new Error('Public deployer address unavailable');
  const balance=BigInt(await rpc('eth_getBalance',[address,'latest']));
  const gasPrice=BigInt(await rpc('eth_gasPrice'));
  const result={chainId:chain,rpc:'https://rpc.testnet.qms.finance',deployer:address,balanceWei:balance.toString(),balanceQms:Number(balance)/1e18,gasPriceWei:gasPrice.toString(),nonce:Number(BigInt(await rpc('eth_getTransactionCount',[address,'pending'])))};
  fs.writeFileSync('preflight-public.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
 }catch(e){console.error(e.message);process.exitCode=1;}
}
