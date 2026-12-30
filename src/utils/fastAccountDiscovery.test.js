import test from 'node:test';import assert from 'node:assert/strict';import {encodeFunctionData,encodeAbiParameters,parseAbiItem} from 'viem';
import {discoverAccountFast,factoryIndexedAccounts,readBalanceSnapshot,writeBalanceSnapshot,discoveryView,scanFactoryAccountsFast,ownerIndexedAccounts,withDiscoveryDeadline} from './fastAccountDiscovery.js';
import {discoverFactoryAccountRecords,writeDeployedAccount,factoryTransactionOwner} from './accountDiscovery.js';
const owner='0x'+'11'.repeat(20),account='0x'+'22'.repeat(20),other='0x'+'33'.repeat(20),suite={accountFactory:other,factoryDeployBlock:100,entryPoint:other,protocolVersion:3};
const store=()=>{const m=new Map();return {getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
const setup=()=>({owner,chainId:19480,storage:store(),predict:async()=>[{address:account}],indexed:async()=>null,scan:async()=>null,verify:async row=>({...row,deployed:true,suite})});
test('cache hit presents metadata synchronously and verifies without predictions or a history scan',async()=>{const o=setup();writeDeployedAccount(owner,19480,account,o.storage);o.predict=()=>assert.fail('No predictions on cache hit');o.scan=()=>assert.fail('No scan on cache hit');const found=await discoverAccountFast(o);assert.equal(found.address,account);assert.equal(found.source,'cache');assert.equal(discoveryView({isAccountDeployed:true,smartAccountAddress:account,accountVerificationPending:true}).kind,'found');});
test('batched prediction hit does not scan historical logs',async()=>{const o=setup();o.scan=()=>assert.fail('No scan on prediction hit');const found=await discoverAccountFast(o);assert.equal(found.source,'prediction');});
test('newer indexed v3 account wins over an old v2 predicted account',async()=>{const o=setup();o.indexed=async()=>[{address:other,suite}];const found=await discoverAccountFast(o);assert.equal(found.address,other);assert.equal(found.source,'owner-index');});
test('RPC log hit stops after first parallel window, from the exact deployment block',async()=>{let count=0,txCount=0,firstFrom=null;const client={getBlockNumber:async()=>299n,getLogs:async r=>{count++;if(firstFrom==null)firstFrom=r.fromBlock;assert.ok(r.fromBlock>=100n);assert.ok(r.toBlock-r.fromBlock<100n);return r.toBlock===299n?[{blockNumber:299n,logIndex:0,args:{account,salt:3n},transactionHash:'tx'}]:[]},getTransaction:async()=>{txCount++;return {from:owner};}};const found=await scanFactoryAccountsFast({client,suites:[suite],owner,verify:async row=>({...row,deployed:true})});assert.equal(found.address,account);assert.equal(firstFrom,100n);assert.equal(count,2);assert.equal(txCount,1);});
test('exhaustive not-found result is explicit and preserves a predicted creation address',async()=>{const o=setup();o.verify=async()=>null;const records=[];records.complete=true;o.indexed=async()=>records;o.scan=()=>assert.fail('Complete index does not scan again');const result=await discoverAccountFast(o);assert.equal(result.deployed,false);assert.equal(result.source,'not-found');assert.equal(result.address,account);});
test('index failure falls back to RPC logs, and RPC failure is surfaced',async()=>{const o=setup();o.verify=async()=>null;o.indexed=async()=>{throw Error('Explorer offline')};o.scan=async()=>({address:other,deployed:true});assert.equal((await discoverAccountFast(o)).source,'factory-log');o.scan=async()=>{throw Error('RPC offline')};await assert.rejects(discoverAccountFast(o),/RPC offline/);});
test('deadline cancels the lookup and returns a retryable timeout instead of an endless spinner',async()=>{await assert.rejects(withDiscoveryDeadline(()=>new Promise(()=>{}),{timeoutMs:10}),e=>e.code==='ACCOUNT_LOOKUP_TIMEOUT');const c=new AbortController();c.abort();await assert.rejects(withDiscoveryDeadline(()=>new Promise(()=>{}),{signal:c.signal}),e=>e.code==='ACCOUNT_LOOKUP_CANCELED');});
test('checking is skipped under 400ms, slow at 6s and terminal at 15s with plain errors',()=>{assert.equal(discoveryView({},399).kind,'hidden');assert.equal(discoveryView({},400).kind,'checking');assert.equal(discoveryView({},6000).kind,'slow');assert.equal(discoveryView({},15000).kind,'failed');assert.doesNotMatch(discoveryView({accountLookupError:'Request Arguments Version secret'}).reason,/Request Arguments|secret/);});
test('factory owner comes from initData, never the third-party deployer',()=>{const abi=[parseAbiItem('function createAccount(address validator,bytes initData,uint256 salt) returns(address)')],input=encodeFunctionData({abi,functionName:'createAccount',args:[other,encodeAbiParameters([{type:'address'}],[owner]),1234n]});assert.equal(factoryTransactionOwner({input,from:other,to:other},other),owner);assert.equal(factoryTransactionOwner({input,from:other,to:account},other),'');});
test('stale cached address is removed when verification finds no contract',async()=>{const o=setup();writeDeployedAccount(owner,19480,account,o.storage);o.verify=async()=>null;o.indexed=async()=>Object.assign([],{complete:true});await discoverAccountFast(o);assert.equal(o.storage.getItem('quantumsafe_deployed_account_v1:'+owner+':19480'),undefined);});

test('returning users see real last-known balances scoped to the owner and account',()=>{const storage=store();writeBalanceSnapshot(owner,19480,account,{QMS:{balanceWei:424085000000000000n,decimals:18,price:.5}},storage);assert.equal(readBalanceSnapshot(owner,19480,account,storage).tokens.QMS.balanceWei,424085000000000000n);assert.equal(readBalanceSnapshot(other,19480,account,storage),null);assert.equal(readBalanceSnapshot(owner,19480,other,storage),null);writeBalanceSnapshot(owner,19480,account,{QMS:{balanceWei:0n,decimals:18,price:.5}},storage);assert.equal(readBalanceSnapshot(owner,19480,account,storage).tokens.QMS.balanceWei,0n);});

test('factory index stops transaction reads after finding a v3 account',async()=>{const calls=[],topic='0x'+'00'.repeat(12)+account.slice(2),log={transactionHash:'v3tx',topics:['0x33310a89c32d8cc00057ad6ef6274d2f8fe22389a992cf89983e09fc84f6cfff',topic,topic],data:'0x1',blockNumber:'0x64',logIndex:'0x0'};const rows=await factoryIndexedAccounts({owner,suites:[suite,{...suite,accountFactory:account,protocolVersion:2}],explorer:'https://qa.invalid',fetcher:async url=>({ok:true,json:async()=>({items:[{...log,transaction_hash:url.includes(other)?'v3tx':'v2tx',block_number:100,index:0}],next_page_params:null})}),client:{getTransaction:async({hash})=>{calls.push(hash);return {from:owner}}}});assert.equal(rows[0].address,account);assert.deepEqual(calls,['v3tx']);});
test('an aborted in-flight owner index is never reused by the next lookup',async()=>{
 const abi=[parseAbiItem('function createAccount(address validator,bytes initData,uint256 salt) returns(address)')],raw_input=encodeFunctionData({abi,functionName:'createAccount',args:[other,encodeAbiParameters([{type:'address'}],[owner]),1n]}),controller=new AbortController();let calls=0;
 const options={owner,chainId:99991,suites:[suite],client:{readContract:async()=>account},abi,explorer:'https://cancel-qa.invalid',fetcher:async()=>{calls++;if(calls===1)return new Promise(()=>{});return {ok:true,status:200,json:async()=>({items:[{to:{hash:other},raw_input,hash:'0xtx',block_number:100}],next_page_params:null})}}};
 const first=ownerIndexedAccounts({...options,signal:controller.signal}).catch(()=>null);controller.abort();const rows=await ownerIndexedAccounts({...options,signal:new AbortController().signal});assert.equal(rows[0].address,account);assert.equal(calls,2);await first;
});
test('QMSScan 429 immediately falls back to RPC without retrying the index',async()=>{
 const o=setup();let calls=0,scans=0;o.verify=async row=>row.address===other?{...row,deployed:true,suite}:null;
 o.indexed=signal=>ownerIndexedAccounts({owner,chainId:99992,suites:[suite],client:{},abi:[],explorer:'https://rate-qa.invalid',signal,fetcher:async()=>{calls++;return{ok:false,status:429,json:async()=>({message:'Too many requests'})};}});
 o.scan=async()=>{scans++;return{address:other,deployed:true,suite}};const found=await discoverAccountFast(o);assert.equal(found.address,other);assert.equal(calls,1);assert.equal(scans,1);
});

const pqValidator='0x'+'44'.repeat(20),pqSuite={...suite,hashBasedValidator:pqValidator},createAbi=[parseAbiItem('function createAccount(address validator,bytes initData,uint256 salt) returns(address)')];
const pqInput=encodeFunctionData({abi:createAbi,functionName:'createAccount',args:[pqValidator,'0x'+'ab'.repeat(32),2n]});
test('W-OTS+ creation matches transaction sender, ECDSA and Hybrid still match initData',()=>{
 assert.equal(factoryTransactionOwner({to:other,from:owner,input:pqInput},other,pqValidator),owner);
 assert.notEqual(factoryTransactionOwner({to:other,from:owner,input:pqInput},other,account),owner);
 const input=encodeFunctionData({abi:createAbi,functionName:'createAccount',args:[account,encodeAbiParameters([{type:'address'}],[owner]),0n]});
 assert.equal(factoryTransactionOwner({to:other,from:account,input},other,pqValidator),owner);
});
test('fresh W-OTS+ owner transaction index uses sender and verifies deployed candidate before accepting',async()=>{
 let verified=false;const o=setup();o.verify=async row=>{if(row.address!==other)return null;verified=true;return{...row,deployed:true}};
 o.indexed=signal=>ownerIndexedAccounts({owner,chainId:99993,suites:[pqSuite],client:{readContract:async()=>other},abi:createAbi,explorer:'https://pq-owner.invalid',signal,fetcher:async()=>({ok:true,json:async()=>({items:[{to:{hash:other},from:{hash:owner},raw_input:pqInput,block_number:100}],next_page_params:null})})});
 const found=await discoverAccountFast(o);assert.equal(found.address,other);assert.equal(verified,true);
 o.verify=async()=>null;assert.equal((await discoverAccountFast(o)).deployed,false);
});
const pqLog={args:{account,validator:pqValidator,salt:2n},blockNumber:100n,logIndex:0,transactionHash:'0xpq'};
test('W-OTS+ RPC log scanner matches sender and verifies the account',async()=>{
 let verified=0;const client={getBlockNumber:async()=>100n,getLogs:async()=>[pqLog],getTransaction:async()=>({from:owner,to:other,input:pqInput})};
 const found=await scanFactoryAccountsFast({client,suites:[pqSuite],owner,verify:async row=>{verified++;return{...row,deployed:true}}});assert.equal(found.address,account);assert.equal(verified,1);
 const records=await discoverFactoryAccountRecords({client,factory:other,hashBasedValidator:pqValidator,owner,fromBlock:100n,storage:null});assert.equal(records[0].address,account);
});
test('W-OTS+ factory explorer log index matches transaction sender',async()=>{
 const topic=v=>'0x'+'00'.repeat(12)+v.slice(2);const rows=await factoryIndexedAccounts({owner,suites:[pqSuite],client:{getTransaction:async()=>({from:owner,to:other,input:pqInput})},explorer:'https://pq-factory.invalid',fetcher:async()=>({ok:true,json:async()=>({items:[{topics:['0x33310a89c32d8cc00057ad6ef6274d2f8fe22389a992cf89983e09fc84f6cfff',topic(account),topic(pqValidator)],data:'0x2',block_number:100,index:0,transaction_hash:'0xpq'}],next_page_params:null})})});assert.equal(rows[0].address,account);
});
test('a hung explorer cannot prevent RPC discovery',async()=>{
 const o=setup();o.predict=async()=>[];o.indexed=()=>new Promise(()=>{});o.indexTimeoutMs=10;o.scan=async()=>({address:account,deployed:true});assert.equal((await discoverAccountFast(o)).source,'factory-log');
});
test('RPC log scanner backs off on 429 then continues from the factory deploy block',async()=>{
 let calls=0;const client={getBlockNumber:async()=>100n,getLogs:async()=>{calls++;if(calls===1)throw Object.assign(Error('429 Too Many Requests'),{shortMessage:'Too many requests'});return[{blockNumber:100n,logIndex:0,args:{account,salt:1n},transactionHash:'tx'}];},getTransaction:async()=>({from:owner})};
 const found=await scanFactoryAccountsFast({client,suites:[suite],owner,verify:async row=>({...row,deployed:true})});
 assert.equal(found.address,account);assert.equal(calls,2);
});
