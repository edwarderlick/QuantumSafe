import fs from 'node:fs';
import {forge,rpc} from './deploy-guarded.mjs';
try{
 const chain=Number(BigInt(await rpc('eth_chainId')));if(chain!==19480)throw new Error('Wrong chain');
 const out=forge(['script/DeployV3.s.sol:DeployV3','--rpc-url','https://rpc.testnet.qms.finance','--chain-id','19480','--offline'],{QS_V3_STAGE:'0'});
 const lines=out.split(/\r?\n/).filter(x=>/PUBLIC_|Estimated|gas used|Gas used|SIMULATION COMPLETE|Script ran successfully|amount required|gas price/i.test(x));
 const gas=out.match(/Estimated total gas used for script:\s*([\d]+)/i)?.[1];
 const cost=out.match(/Estimated amount required:\s*([\d.]+)/i)?.[1];
 if(!gas||!cost)throw new Error('Simulation succeeded but cost estimate could not be parsed');
 const pre=JSON.parse(fs.readFileSync('preflight-public.json','utf8'));
 const required=BigInt(Math.ceil(Number(cost)*1e18)) + 20000000000000000n + 10000000000000000n;
 const balance=BigInt(await rpc('eth_getBalance',[pre.deployer,'latest']));
 const summary={chainId:19480,estimatedGas:Number(gas),estimatedGasCostQms:cost,paymasterFundingQms:'0.02',smokeReserveQms:'0.01',requiredWithReservesQms:Number(required)/1e18,balanceQms:Number(balance)/1e18,sufficient:balance>required};
 fs.writeFileSync('simulation-public.json',JSON.stringify(summary,null,2));
 fs.writeFileSync('simulation-public.txt',lines.join('\n'));
 console.log(lines.join('\n')); console.log(JSON.stringify(summary,null,2));
 if(!summary.sufficient)throw new Error('Deployer balance too low; stop before broadcasting');
}catch(e){console.error(e.message);process.exitCode=1;}
