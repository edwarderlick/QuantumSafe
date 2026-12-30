import test from 'node:test';import assert from 'node:assert/strict';import {encodeEventTopics,encodeAbiParameters,parseAbiItem,decodeAbiParameters} from 'viem';
import {createdAccountFromReceipt,discoverFactoryAccounts,backupAccountAddress} from './accountDiscovery.js';import {actualSwapReceived,formatChartPrice,portionOfAmount} from './premiumParity.js';import {createRpcReadScheduler,createDiscoveryLogLane,scheduledHttp,resetScheduledHttp} from './rpcReads.js';import {listWotsBatches,setSeedStorage,writeBatchMeta} from '../crypto/seedStore.js';import {getPublicClient,predictProtectionAccountAddress,deploySmartAccount,resolveSmartAccount} from '../contracts/accountService.js';import {getContractAddresses} from '../contracts/addresses.js';
const owner='0x'+'11'.repeat(20),account='0x'+'22'.repeat(20),other='0x'+'33'.repeat(20),factory='0x'+'44'.repeat(20),validator='0x'+'55'.repeat(20),token='0x'+'66'.repeat(20);
const created=parseAbiItem('event AccountCreated(address indexed account,address indexed validator,uint256 salt)');
const log={address:factory,topics:encodeEventTopics({abi:[created],eventName:'AccountCreated',args:{account,validator}}),data:encodeAbiParameters([{type:'uint256'}],[0n])};
test('v3 Hybrid prediction uses Hybrid init data and not the ECDSA owner-only address',async()=>{const client=getPublicClient(19480),original=client.readContract,contracts=getContractAddresses(19480),root='0x'+'ab'.repeat(32);try{client.readContract=async request=>{assert.equal(request.functionName,'getAddress');assert.equal(request.args[0].toLowerCase(),contracts.hybridValidator.toLowerCase());const decoded=decodeAbiParameters([{type:'address'},{type:'bytes32'}],request.args[1]);assert.equal(decoded[0].toLowerCase(),owner);assert.equal(decoded[1],root);return account;};assert.equal(await predictProtectionAccountAddress({ownerAddress:owner,protection:'hybrid',merkleRoot:root}),account);}finally{client.readContract=original;}});
test('factory receipt chooses the deployed Hybrid address and rejects foreign factory logs',()=>{assert.equal(createdAccountFromReceipt({logs:[log]},factory,validator).toLowerCase(),account);assert.equal(createdAccountFromReceipt({logs:[log]},other),null);assert.equal(createdAccountFromReceipt({logs:[log]},factory,other),null);});
test('fresh-browser factory discovery scans bounded windows and verifies the connected transaction owner',async()=>{const windows=[];const client={getBlockNumber:async()=>249n,getLogs:async args=>{windows.push([args.fromBlock,args.toBlock]);return args.toBlock===249n?[{args:{account},transactionHash:'ours'},{args:{account:other},transactionHash:'theirs'}]:[];},getTransaction:async({hash})=>({from:hash==='ours'?owner:other})};assert.deepEqual(await discoverFactoryAccounts({client,factory,owner,fromBlock:100n}),[account]);assert.deepEqual(windows,[[100n,199n],[200n,249n]]);assert.ok(windows.every(([from,to])=>to-from<100n));assert.equal(backupAccountAddress({account,chainId:19480},19480),account);assert.throws(()=>backupAccountAddress({account,chainId:1},19480),/different network/);});
test('listWotsBatches accepts a string and an array identically',()=>{const map=new Map();setSeedStorage({getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)});try{writeBatchMeta(owner,2,19480,{installed:true});assert.deepEqual(listWotsBatches(owner,3,19480),listWotsBatches([owner],3,19480));assert.equal(listWotsBatches(owner,3,19480).length,1);}finally{setSeedStorage(null);}});
test('swap receipt sums actual output transfers to this account only',()=>{const event=parseAbiItem('event Transfer(address indexed from,address indexed to,uint256 value)'),transfer=(to,value,address=token)=>({address,topics:encodeEventTopics({abi:[event],eventName:'Transfer',args:{from:other,to}}),data:encodeAbiParameters([{type:'uint256'}],[value])});assert.equal(actualSwapReceived({logs:[transfer(account,1234567n),transfer(account,1000000n),transfer(other,9000000n),transfer(account,8000000n,other)]},token,account,6),'2.234567');assert.equal(actualSwapReceived({logs:[]},token,account),null);});
test('chart dollar prices and changes at least one dollar preserve two decimal places',()=>{assert.equal(formatChartPrice(48736.3),'$48,736.30');assert.equal(formatChartPrice(754.89),'$754.89');assert.equal(formatChartPrice(1),'$1.00');assert.match(formatChartPrice(.000321),/0.000321/);});
test('Send percentages use exact decimal arithmetic and round down',()=>{assert.equal(portionOfAmount('0.019497',25),'0.004874');assert.equal(portionOfAmount('12345678.123456',50),'6172839.061728');});
test('read RPCs dedupe in flight and retry 429 with bounded backoff',async()=>{let attempts=0;const waits=[];const rpc=createRpcReadScheduler(async()=>{attempts++;if(attempts<3)throw Object.assign(Error('429'),{status:429});return '0x1';},{delay:async ms=>waits.push(ms)});const args={method:'eth_getBalance',params:[account,'latest']};assert.deepEqual(await Promise.all([rpc(args),rpc(args)]),['0x1','0x1']);assert.equal(attempts,3);assert.ok(waits.includes(250)&&waits.includes(500));});
test('discovery getLogs use a wider lane than ordinary reads and back off on 429',async()=>{
 let attempts=0,active=0,max=0;const waits=[];
 const lane=createDiscoveryLogLane(async()=>{attempts++;active++;max=Math.max(max,active);if(attempts===1){active--;throw Object.assign(Error('429'),{status:429});}await new Promise(r=>setTimeout(r,5));active--;return [];},{limit:10,delay:async ms=>waits.push(ms)});
 await Promise.all(Array.from({length:12},()=>lane({method:'eth_getLogs'})));
 assert.ok(max>=8&&max<=10);assert.ok(waits.includes(250));
 resetScheduledHttp();let readActive=0,readMax=0;
 const http=()=>()=>({request:async args=>{if(args.method==='eth_getLogs')return [];readActive++;readMax=Math.max(readMax,readActive);await new Promise(r=>setTimeout(r,10));readActive--;return '0x1';}});
 const transport=scheduledHttp(http,'http://ordinary-reads.test/')();
 await Promise.all(Array.from({length:6},()=>transport.request({method:'eth_call',params:[]})));
 assert.ok(readMax<=3);resetScheduledHttp();
});


test('Hybrid creation returns the receipt address before state refresh, even if prediction differed',async()=>{
 const client=getPublicClient(19480),contracts=getContractAddresses(19480),methods=['getBytecode','readContract','estimateContractGas','simulateContract','getBlock','waitForTransactionReceipt'],saved=Object.fromEntries(methods.map(k=>[k,client[k]])),tx='0x'+'aa'.repeat(32),store=new Map();let confirmed=false,writes=0;
 try{
  client.getBytecode=async({address})=>address.toLowerCase()===contracts.accountFactory.toLowerCase()||confirmed&&address.toLowerCase()===account?'0x6000':'0x';
  client.readContract=async({functionName,args})=>{assert.equal(functionName,'getAddress');assert.equal(args[0].toLowerCase(),contracts.hybridValidator.toLowerCase());return other;};
  client.estimateContractGas=async()=>500000n;client.simulateContract=async()=>({});client.getBlock=async()=>({baseFeePerGas:1n});
  client.waitForTransactionReceipt=async()=>{confirmed=true;return {status:'success',logs:[{...log,address:contracts.accountFactory,topics:encodeEventTopics({abi:[created],eventName:'AccountCreated',args:{account,validator:contracts.hybridValidator}})}]};};
  const walletClient={account:owner,getChainId:async()=>19480,writeContract:async()=>{writes++;return tx;}};
  const result=await deploySmartAccount({walletClient,ownerAddress:owner,protection:'hybrid',merkleRoot:'0x'+'bb'.repeat(32),storage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});
  assert.equal(result.accountAddress.toLowerCase(),account);assert.equal(writes,1);assert.equal(store.size,0);
 }finally{Object.assign(client,saved);}
});

test('cold account resolution loads a factory-discovered Hybrid account without local metadata',async()=>{
 const client=getPublicClient(19480),contracts=getContractAddresses(19480),methods=['getBytecode','readContract','getBlockNumber','getLogs','getTransaction'],saved=Object.fromEntries(methods.map(k=>[k,client[k]])),freshOwner='0x'+'77'.repeat(20);
 try{
  client.getBlockNumber=async()=>247200n;client.getLogs=async()=>[{args:{account},transactionHash:'0x'+'dd'.repeat(32)}];client.getTransaction=async()=>({from:freshOwner});
  client.getBytecode=async({address})=>address.toLowerCase()===account?'0x6000':'0x';
  client.readContract=async({functionName,address})=>functionName==='getAddress'?other:functionName==='entryPoint'&&address.toLowerCase()===account?contracts.entryPoint:assert.fail('Unexpected read '+functionName);
  const found=await resolveSmartAccount({ownerAddress:freshOwner,chainId:19480});assert.equal(found.address.toLowerCase(),account);assert.equal(found.deployed,true);assert.equal(found.source,'factory-log');
 }finally{Object.assign(client,saved);}
});
