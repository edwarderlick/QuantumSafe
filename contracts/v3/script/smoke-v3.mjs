import fs from 'node:fs';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {forge,rpc} from './deploy-guarded.mjs';
import {call,calldata} from './broadcast-v3.mjs';
const file='../deployments/qms-testnet-v3.json';
const save=m=>fs.writeFileSync(file,JSON.stringify(m,null,2));
const addressOf=x=>'0x'+x.slice(-40);
const exec=(cmd,args)=>{const r=spawnSync(cmd,args,{encoding:'utf8',windowsHide:true});if(r.status!==0)throw new Error('Public ABI helper failed');return r.stdout.trim();};
try{
 if(Number(BigInt(await rpc('eth_chainId')))!==19480)throw new Error('Wrong chain');
 const m=JSON.parse(fs.readFileSync(file));if(m.status!=='infrastructure-deployed'||m.smokeTest)throw new Error('Inspect deployment state before smoke testing');
 // Fresh signing identity stays in memory only. It is never passed in argv, returned, or persisted.
 const ephemeral=crypto.createECDH('secp256k1');ephemeral.generateKeys();
 const ownerKey='0x'+ephemeral.getPrivateKey().toString('hex');
 const salt=BigInt('0x'+crypto.randomBytes(8).toString('hex')).toString();
 const fee=BigInt(await rpc('eth_gasPrice'));
 if(fee>10000000000n)throw new Error('Gas fee above smoke safety cap');
 const extra={QS_SMOKE_PRIVATE_KEY:ownerKey,QS_SMOKE_SALT:salt,QS_SMOKE_GAS_PRICE:fee.toString(),QS_V3_ENTRYPOINT:m.contracts.EntryPoint.address,QS_V3_FACTORY:m.contracts.AccountFactory.address,QS_V3_ECDSA:m.contracts.ECDSAValidator.address,QS_V3_PQ:m.contracts.HashBasedValidator.address};
 const args=['script/SmokeV3.s.sol:SmokeV3','--rpc-url','https://rpc.testnet.qms.finance','--chain-id','19480','--offline'];
 const output=forge(args,{...extra,QS_SMOKE_PHASE:'0'});
 const owner=output.match(/PUBLIC_SMOKE_OWNER\s+(0x[a-fA-F0-9]{40})/)?.[1];
 const account=output.match(/PUBLIC_SMOKE_ACCOUNT\s+(0x[a-fA-F0-9]{40})/)?.[1];
 const cost=output.match(/Estimated amount required:\s*([\d.]+)/i)?.[1];
 const gas=output.match(/Estimated total gas used for script:\s*([\d]+)/i)?.[1];
 if(!owner||!account||!cost||!gas)throw new Error('Smoke simulation public summary unavailable');
 if(owner.toLowerCase()===m.deployer.toLowerCase()||BigInt(await rpc('eth_getTransactionCount',[owner,'latest']))!==0n||BigInt(await rpc('eth_getBalance',[owner,'latest']))!==0n)throw new Error('Smoke owner is not fresh');
 if(await rpc('eth_getCode',[account,'latest'])!=='0x')throw new Error('Smoke account already exists');
 const budget=5000000000000000n+BigInt(Math.ceil(Number(cost)*1e18))*2n;
 if(budget>=100000000000000000n)throw new Error('Smoke test budget exceeds 0.1 QMS');
 if(BigInt(await rpc('eth_getBalance',[m.deployer,'latest']))<budget)throw new Error('Insufficient balance for smoke test');
 m.smokeTest={status:'running',owner,smartAccount:account,salt,fundingQms:'0.005',nativeTransferQms:'0.000001',recipient:owner,simulation:{estimatedGas:Number(gas),estimatedGasCostQms:cost,conservativeBudgetQms:Number(budget)/1e18},transactions:[]};save(m);
 console.log(JSON.stringify({smokeSimulation:m.smokeTest},null,2));
 const opTopic=exec('cast',['keccak','UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)']);
 const labels=[null,'CreateSmokeAccount','FundSmokeAccount','TinyNativeTransfer','ProposeProtectionSwitch','CancelProtectionSwitch'];
 let spent=0n;
 for(let phase=1;phase<=5;phase++){
  if(Number(BigInt(await rpc('eth_chainId')))!==19480)throw new Error('Wrong chain');
  forge([...args,'--broadcast','--slow','--confirmations','1','--timeout','180'],{...extra,QS_SMOKE_PHASE:String(phase)});
  const artifact=JSON.parse(fs.readFileSync('broadcast/SmokeV3.s.sol/19480/run-latest.json'));
  if(artifact.receipts?.length!==1)throw new Error('Unexpected smoke receipt count');
  const receipt=await rpc('eth_getTransactionReceipt',[artifact.receipts[0].transactionHash]);
  if(!receipt||BigInt(receipt.status)!==1n)throw new Error('Smoke transaction reverted');
  const tx=await rpc('eth_getTransactionByHash',[receipt.transactionHash]);
  if(tx.from.toLowerCase()!==m.deployer.toLowerCase()||Number(BigInt(tx.chainId))!==19480)throw new Error('Unexpected smoke sender/chain');
  spent+=BigInt(receipt.gasUsed)*BigInt(receipt.effectiveGasPrice)+BigInt(tx.value);
  const item={action:labels[phase],txHash:receipt.transactionHash,blockNumber:Number(BigInt(receipt.blockNumber)),gasUsed:BigInt(receipt.gasUsed).toString(),effectiveGasPriceWei:BigInt(receipt.effectiveGasPrice).toString(),valueWei:BigInt(tx.value).toString()};
  if(phase>=3){
   const events=receipt.logs.filter(x=>x.address.toLowerCase()===extra.QS_V3_ENTRYPOINT.toLowerCase()&&x.topics[0]===opTopic&&addressOf(x.topics[2]).toLowerCase()===account.toLowerCase());
   if(events.length!==1)throw new Error('Expected one UserOperation result');
   const words=events[0].data.slice(2).match(/.{64}/g);
   if(BigInt('0x'+words[1])!==1n)throw new Error('Outer transaction mined but inner UserOp failed');
   item.userOpHash=events[0].topics[1];item.userOpNonce=BigInt('0x'+words[0]).toString();item.innerCallSucceeded=true;item.actualUserOpGasCostWei=BigInt('0x'+words[2]).toString();
  }
  m.smokeTest.transactions.push(item);m.smokeTest.conservativeTotalSpendWei=spent.toString();save(m);
  if(spent>=100000000000000000n)throw new Error('Smoke spend limit exceeded');
  if(phase===1){
   const code=await rpc('eth_getCode',[account,'latest']);if(code==='0x')throw new Error('Smoke account has no code');
   const ep=addressOf(await call(account,'entryPoint()'));const validator=addressOf(await call(account,'activeValidator()'));
   const actualOwner=addressOf(await call(extra.QS_V3_ECDSA,'owners(address)',[account]));
   if(ep.toLowerCase()!==extra.QS_V3_ENTRYPOINT.toLowerCase()||validator.toLowerCase()!==extra.QS_V3_ECDSA.toLowerCase()||actualOwner.toLowerCase()!==owner.toLowerCase())throw new Error('Smoke account wiring mismatch');
   m.contracts.QuantumSafeAccount={address:account,deployTxHash:receipt.transactionHash,blockNumber:item.blockNumber,bytecodeBytes:(code.length-2)/2,internalCreation:true,bytecodeAndWiringVerified:true,wiring:{entryPoint:ep,activeValidator:validator,owner:actualOwner},verification:{status:'pending'}};save(m);
  }
  if(phase===3){if(BigInt(await rpc('eth_getBalance',[owner,'latest']))!==1000000000000n)throw new Error('Tiny transfer balance mismatch');m.smokeTest.nativeTransferVerified=true;save(m);}
  if(phase===4){
   const data=await call(account,'pendingValidatorSwitch()');const words=data.slice(2).match(/.{64}/g);
   if(addressOf(words[0]).toLowerCase()!==extra.QS_V3_PQ.toLowerCase())throw new Error('Wrong pending protection');
   const executeAfter=BigInt('0x'+words[2]);const block=await rpc('eth_getBlockByNumber',[receipt.blockNumber,false]);
   if(executeAfter-BigInt(block.timestamp)!==86400n)throw new Error('On-chain timelock is not 24 hours');
   const root=exec('cast',['keccak',exec('cast',['abi-encode','f(string,address,address)','TIMLOCK SMOKE ONLY, NEVER ACTIVATE',owner,account])]);
   const init=exec('cast',['abi-encode','f(bytes32)',root]);
   const encoded=calldata('executeValidatorSwitch(address,bytes)',[extra.QS_V3_PQ,init]);
   const r=await fetch('https://rpc.testnet.qms.finance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_call',params:[{from:extra.QS_V3_ENTRYPOINT,to:account,data:encoded},'latest']}),signal:AbortSignal.timeout(30000)});
   const j=await r.json();const expected=calldata('Error(string)',['QuantumSafeAccount: validator switch timelocked']);
   const errorData=typeof j.error?.data==='string'?j.error.data:JSON.stringify(j.error?.data||{});
   if(!j.error||(!String(errorData).includes(expected)&&!String(j.error.message).includes('validator switch timelocked')))throw new Error('Timelock activation did not reject with expected reason');
   m.smokeTest.timelock={proposalTxHash:receipt.transactionHash,delaySeconds:86400,executeAfter:Number(executeAfter),earlyActivationRejected:true,revertReason:'QuantumSafeAccount: validator switch timelocked',checkedBy:'eth_call only; no activation transaction sent'};save(m);
  }
  console.log(JSON.stringify(item,null,2));
 }
 const pending=await call(account,'pendingValidatorSwitch()');if(BigInt('0x'+pending.slice(2,66))!==0n)throw new Error('Pending switch not cleared');
 if(BigInt(await call(extra.QS_V3_ENTRYPOINT,'getNonce(address,uint192)',[account,'0']))!==3n)throw new Error('Unexpected final smart account nonce');
 m.smokeTest.status='passed';m.smokeTest.proposalCancelled=true;m.smokeTest.conservativeTotalSpendQms=Number(spent)/1e18;m.smokeTest.smartAccountBalanceWei=BigInt(await rpc('eth_getBalance',[account,'latest'])).toString();m.smokeTest.signingKeyPersisted=false;m.smokeTest.remainingTestFundsNotRecoverable=true;
 m.status='deployed-and-smoke-tested';m.completedAt=new Date().toISOString();m.deployerBalanceAfterWei=BigInt(await rpc('eth_getBalance',[m.deployer,'latest'])).toString();save(m);
 console.log('Smoke test passed. Conservative total spend: '+m.smokeTest.conservativeTotalSpendQms+' QMS.');
}catch(e){console.error(e.message);process.exitCode=1;}
