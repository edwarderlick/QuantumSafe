import fs from 'node:fs';import {spawnSync} from 'node:child_process';
import {forge,rpc} from './deploy-guarded.mjs';import {call,calldata} from './broadcast-v3.mjs';
const file='../deployments/qms-testnet-v3.json';const save=m=>fs.writeFileSync(file,JSON.stringify(m,null,2));
const exec=args=>{const r=spawnSync('cast',args,{encoding:'utf8',windowsHide:true});if(r.status!==0)throw new Error('Public ABI helper failed');return r.stdout.trim();};
const addressOf=x=>'0x'+x.slice(-40);
try{
 const m=JSON.parse(fs.readFileSync(file));const smoke=m.smokeTest;
 if(m.chainId!==19480||smoke.status!=='running'||!smoke.resumedFromPresignedOperations)throw new Error('Unexpected smoke resume state');
 if(Number(BigInt(await rpc('eth_chainId')))!==19480)throw new Error('Wrong chain');
 if(BigInt(await rpc('eth_gasPrice'))>1000000000n)throw new Error('Gas price above smoke replay budget');
 const ep=m.contracts.EntryPoint.address,account=smoke.smartAccount,owner=smoke.owner,pq=m.contracts.HashBasedValidator.address;
 const args=['script/ReplaySmokeV3.s.sol:ReplaySmokeV3','--rpc-url',m.rpc,'--chain-id','19480','--offline','--gas-estimate-multiplier','400'];
 const extra={QS_SMOKE_ACCOUNT:account,QS_V3_ENTRYPOINT:ep};
 const sim=forge(args,{...extra,QS_SMOKE_REPLAY_PHASE:'1'});
 const dry=JSON.parse(fs.readFileSync('broadcast/ReplaySmokeV3.s.sol/19480/dry-run/run-latest.json'));
 if(dry.transactions.length!==1||BigInt(dry.transactions[0].transaction.gas)<500000n)throw new Error('Explicit outer gas reserve missing');
 console.log('Replay simulation passed. Explicit outer gas limit: '+BigInt(dry.transactions[0].transaction.gas));
 const topic=exec(['keccak','UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)']);
 let spent=BigInt(smoke.conservativeTotalSpendWei);
 for(let phase=1;phase<=3;phase++){
  if(Number(BigInt(await rpc('eth_chainId')))!==19480)throw new Error('Wrong chain');
  if(spent+6000000000000000n>=100000000000000000n)throw new Error('Smoke budget guard');
  forge([...args,'--broadcast','--slow','--confirmations','1','--timeout','180'],{...extra,QS_SMOKE_REPLAY_PHASE:String(phase)});
  const artifact=JSON.parse(fs.readFileSync('broadcast/ReplaySmokeV3.s.sol/19480/run-latest.json'));
  if(artifact.receipts?.length!==1)throw new Error('Expected one replay receipt');
  const r=await rpc('eth_getTransactionReceipt',[artifact.receipts[0].transactionHash]);const tx=await rpc('eth_getTransactionByHash',[r.transactionHash]);
  if(BigInt(r.status)!==1n||tx.from.toLowerCase()!==m.deployer.toLowerCase()||Number(BigInt(tx.chainId))!==19480)throw new Error('Replay receipt mismatch');
  const events=r.logs.filter(x=>x.address.toLowerCase()===ep.toLowerCase()&&x.topics[0]===topic&&addressOf(x.topics[2]).toLowerCase()===account.toLowerCase());
  if(events.length!==1)throw new Error('Expected one UserOp event');
  const w=events[0].data.slice(2).match(/.{64}/g);if(BigInt('0x'+w[1])!==1n)throw new Error('Inner UserOp failed');
  spent+=BigInt(r.gasUsed)*BigInt(r.effectiveGasPrice)+BigInt(tx.value);
  const item={action:['','TinyNativeTransfer','ProposeProtectionSwitch','CancelProtectionSwitch'][phase],txHash:r.transactionHash,blockNumber:Number(BigInt(r.blockNumber)),gasUsed:BigInt(r.gasUsed).toString(),effectiveGasPriceWei:BigInt(r.effectiveGasPrice).toString(),outerGasLimit:BigInt(tx.gas).toString(),valueWei:BigInt(tx.value).toString(),userOpHash:events[0].topics[1],userOpNonce:BigInt('0x'+w[0]).toString(),innerCallSucceeded:true,actualUserOpGasCostWei:BigInt('0x'+w[2]).toString()};
  smoke.transactions.push(item);smoke.conservativeTotalSpendWei=spent.toString();save(m);console.log(JSON.stringify(item,null,2));
  if(phase===1){if(BigInt(await rpc('eth_getBalance',[owner,'latest']))!==1000000000000n)throw new Error('Transfer amount mismatch');smoke.nativeTransferVerified=true;save(m);}
  if(phase===2){
   const pending=(await call(account,'pendingValidatorSwitch()')).slice(2).match(/.{64}/g);
   if(addressOf(pending[0]).toLowerCase()!==pq.toLowerCase())throw new Error('Wrong proposal target');
   const executeAfter=BigInt('0x'+pending[2]);const block=await rpc('eth_getBlockByNumber',[r.blockNumber,false]);
   if(executeAfter-BigInt(block.timestamp)!==86400n)throw new Error('Incorrect timelock delay');
   const root=exec(['keccak',exec(['abi-encode','f(string,address,address)','TIMLOCK SMOKE ONLY, NEVER ACTIVATE',owner,account])]);
   const init=exec(['abi-encode','f(bytes32)',root]);const data=calldata('executeValidatorSwitch(address,bytes)',[pq,init]);
   const response=await fetch(m.rpc,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_call',params:[{from:ep,to:account,data},'latest']}),signal:AbortSignal.timeout(30000)});
   const j=await response.json();const expected=calldata('Error(string)',['QuantumSafeAccount: validator switch timelocked']);
   if(!j.error||(!JSON.stringify(j.error.data||'').includes(expected)&&!String(j.error.message).includes('validator switch timelocked')))throw new Error('Expected timelock rejection not observed');
   smoke.timelock={proposalTxHash:r.transactionHash,delaySeconds:86400,executeAfter:Number(executeAfter),earlyActivationRejected:true,revertReason:'QuantumSafeAccount: validator switch timelocked',checkedBy:'read-only eth_call; no activation transaction sent'};save(m);
  }
 }
 const pending=await call(account,'pendingValidatorSwitch()');if(BigInt('0x'+pending.slice(2,66))!==0n)throw new Error('Test proposal not cleared');
 if(BigInt(await call(ep,'getNonce(address,uint192)',[account,'0']))!==3n)throw new Error('Unexpected account nonce');
 if(spent>=100000000000000000n)throw new Error('Smoke limit exceeded');
 smoke.status='passed';smoke.proposalCancelled=true;smoke.conservativeTotalSpendQms=Number(spent)/1e18;smoke.smartAccountBalanceWei=BigInt(await rpc('eth_getBalance',[account,'latest'])).toString();smoke.remainingTestFundsNotRecoverable=true;
 m.status='deployed-and-smoke-tested';m.completedAt=new Date().toISOString();m.deployerBalanceAfterWei=BigInt(await rpc('eth_getBalance',[m.deployer,'latest'])).toString();save(m);
 console.log('Smoke test passed. Total conservative spend including failed attempt: '+smoke.conservativeTotalSpendQms+' QMS.');
}catch(e){console.error(e.message);process.exitCode=1;}
