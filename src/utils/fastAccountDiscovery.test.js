import test from 'node:test';import assert from 'node:assert/strict';import {encodeFunctionData,encodeAbiParameters,parseAbiItem} from 'viem';
import {discoverAccountFast,factoryIndexedAccounts,readBalanceSnapshot,writeBalanceSnapshot,discoveryView,scanFactoryAccountsFast,ownerIndexedAccounts,withDiscoveryDeadline,factoryLogQuery,readScanProgress,writeScanProgress,resetDiscoveryIndexCache,preferNewestAccount,discoverySuiteGroups,countScanChunks,takeScanChunks,uncoveredBlockRanges,GET_LOGS_MAX_BLOCKS,clipLogRange,clipLogRangeFromEnd,logRangeSize,DISCOVERY_EARLY_MS} from './fastAccountDiscovery.js';
import {createDiscoveryLogLane,createRpcReadScheduler,scheduledHttp,resetScheduledHttp,DISCOVERY_LOG_LIMIT} from './rpcReads.js';
import {discoverFactoryAccountRecords,writeDeployedAccount,factoryTransactionOwner} from './accountDiscovery.js';
const owner='0x'+'11'.repeat(20),account='0x'+'22'.repeat(20),other='0x'+'33'.repeat(20),suite={accountFactory:other,factoryDeployBlock:100,entryPoint:other,protocolVersion:3};
const store=()=>{const m=new Map();return {getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
const setup=()=>({owner,chainId:19480,storage:store(),predict:async()=>[{address:account}],indexed:async()=>null,scan:async()=>null,verify:async row=>({...row,deployed:true,suite})});
test('cache hit presents metadata synchronously and verifies without predictions or a history scan',async()=>{const o=setup();writeDeployedAccount(owner,19480,account,o.storage);o.predict=()=>assert.fail('No predictions on cache hit');o.scan=()=>assert.fail('No scan on cache hit');const found=await discoverAccountFast(o);assert.equal(found.address,account);assert.equal(found.source,'cache');assert.equal(discoveryView({isAccountDeployed:true,smartAccountAddress:account,accountVerificationPending:true}).kind,'found');});
test('batched prediction hit does not scan historical logs',async()=>{const o=setup();o.scan=()=>assert.fail('No scan on prediction hit');const found=await discoverAccountFast(o);assert.equal(found.source,'prediction');});
test('predicted v2 is kept only after a complete v3 miss, and is listed as previous when a newer v3 exists',async()=>{
 const v2={address:account,suite:{...suite,protocolVersion:2},deployed:true},v3={address:other,suite:{...suite,protocolVersion:3},blockNumber:200,deployed:true};
 const chosen=preferNewestAccount([v2,v3]);assert.equal(chosen.address,other);assert.equal(chosen.previous[0].address,account);
 const o=setup();o.predict=async()=>[{address:account,suite:{...suite,protocolVersion:2}}];o.verify=async row=>row.address===account||row.address===other?{...row,deployed:true,suite:row.suite||suite}:null;
 o.indexed=async()=>Object.assign([],{complete:true});o.scan=()=>assert.fail('Complete index does not scan');
 const onlyV2=await discoverAccountFast(o);assert.equal(onlyV2.address,account);assert.equal(onlyV2.source,'prediction');
 const newerOpts=setup();newerOpts.predict=o.predict;newerOpts.verify=o.verify;newerOpts.scan=()=>assert.fail('v3 index should win');
 newerOpts.indexed=async()=>[{address:other,suite:{...suite,protocolVersion:3},blockNumber:200}];
 const newer=await discoverAccountFast(newerOpts);assert.equal(newer.address,other);assert.equal(newer.source,'owner-index');assert.equal(newer.previous[0].address,account);
});
test('a deployed v2 prediction does not hide a newer v3 account from the scan',async()=>{
 const o=setup();o.predict=async()=>[{address:account,suite:{...suite,protocolVersion:2}}];
 o.verify=async row=>row.address===account||row.address===other?{...row,deployed:true,suite:row.suite||suite}:null;
 o.indexed=async()=>null;o.scan=async()=>({address:other,deployed:true,suite:{...suite,protocolVersion:3},blockNumber:9});
 const found=await discoverAccountFast(o);assert.equal(found.address,other);assert.equal(found.source,'factory-log');assert.equal(found.previous[0].address,account);
});
test('indexed account is used when the predicted address is not deployed',async()=>{const o=setup();o.verify=async row=>row.address===other?{...row,deployed:true,suite}:null;o.indexed=async()=>[{address:other,suite}];o.scan=()=>assert.fail('No scan on index hit');const found=await discoverAccountFast(o);assert.equal(found.address,other);assert.equal(found.source,'owner-index');});
test('no discovery getLogs request spans more than 100 inclusive blocks',()=>{
 assert.equal(GET_LOGS_MAX_BLOCKS,100n);
 assert.deepEqual(clipLogRange(0n,100n),{fromBlock:0n,toBlock:99n});
 assert.deepEqual(clipLogRangeFromEnd(0n,100n),{fromBlock:1n,toBlock:100n});
 const cases=[[0n,0n],[0n,99n],[0n,100n],[1n,100n],[100n,199n],[100n,200n],[100n,299n],[247157n,247256n],[247162n,247162n],[247162n,247261n],[247162n,247262n],[247162n,300000n]];
 const coveredSets=[[],[{from:100n,to:199n}],[{from:247162n,to:247261n}],[{from:247162n,to:247162n}]];
 for(const [first,tip] of cases){
  for(const covered of coveredSets){
   const holes=uncoveredBlockRanges(first,tip,covered).map(h=>({low:h.low,high:h.high}));
   const ranges=takeScanChunks(holes,500);
   for(const r of ranges){
    assert.ok(r.toBlock>=r.fromBlock);
    assert.ok(logRangeSize(r.fromBlock,r.toBlock)<=100n,String(first)+'..'+String(tip)+' '+String(r.fromBlock)+'..'+String(r.toBlock));
   }
  }
 }
});
test('RPC log scanner searches the tip and the factory deploy block in the first wave',async()=>{let count=0,firstBack=null,firstFwd=null;const client={getBlockNumber:async()=>299n,getLogs:async r=>{count++;assert.ok(logRangeSize(r.fromBlock,r.toBlock)<=100n);if(r.fromBlock>=200n&&firstBack==null)firstBack=r.fromBlock;if(r.fromBlock<=100n&&firstFwd==null)firstFwd=r.fromBlock;return r.toBlock===299n?[{blockNumber:299n,logIndex:0,args:{account,salt:3n},transactionHash:'tx'}]:[];},getTransaction:async()=>({from:owner})};const found=await scanFactoryAccountsFast({client,suites:[suite],owner,verify:async row=>({...row,deployed:true})});assert.equal(found.address,account);assert.equal(firstFwd,100n);assert.ok(firstBack>=200n);assert.ok(count>=2&&count<=80);});
test('an account near the factory deploy is found without walking the whole chain',async()=>{let count=0;const client={getBlockNumber:async()=>10099n,getLogs:async r=>{count++;assert.ok(logRangeSize(r.fromBlock,r.toBlock)<=100n);return r.fromBlock===100n?[{blockNumber:100n,logIndex:0,args:{account,salt:1n},transactionHash:'tx'}]:[];},getTransaction:async()=>({from:owner})};const found=await scanFactoryAccountsFast({client,suites:[suite],owner,verify:async row=>({...row,deployed:true})});assert.equal(found.address,account);assert.ok(count<=80);});
test('exhaustive not-found result is explicit and preserves a predicted creation address',async()=>{const o=setup();o.verify=async()=>null;const records=[];records.complete=true;o.indexed=async()=>records;o.scan=()=>assert.fail('Complete index does not scan again');const result=await discoverAccountFast(o);assert.equal(result.deployed,false);assert.equal(result.source,'not-found');assert.equal(result.address,account);});
test('index failure falls back to RPC logs, and RPC failure is surfaced',async()=>{const o=setup();o.verify=async()=>null;o.indexed=async()=>{throw Error('Explorer offline')};o.scan=async()=>({address:other,deployed:true});assert.equal((await discoverAccountFast(o)).source,'factory-log');o.scan=async()=>{throw Error('RPC offline')};await assert.rejects(discoverAccountFast(o),/RPC offline/);});
test('deadline cancels the lookup and returns a retryable timeout instead of an endless spinner',async()=>{await assert.rejects(withDiscoveryDeadline(()=>new Promise(()=>{}),{timeoutMs:10}),e=>e.code==='ACCOUNT_LOOKUP_TIMEOUT');const c=new AbortController();c.abort();await assert.rejects(withDiscoveryDeadline(()=>new Promise(()=>{}),{signal:c.signal}),e=>e.code==='ACCOUNT_LOOKUP_CANCELED');});
test('checking is skipped under 400ms, still-checking after 4s, and No account yet only after a finished miss',()=>{assert.equal(discoveryView({},399).kind,'hidden');assert.equal(discoveryView({},400).kind,'checking');assert.equal(discoveryView({},DISCOVERY_EARLY_MS).kind,'still');assert.match(discoveryView({},DISCOVERY_EARLY_MS).reason,/Still checking QMS Testnet history/);assert.match(discoveryView({accountScanProgress:{done:3,total:10}},DISCOVERY_EARLY_MS).reason,/30%/);assert.match(discoveryView({accountLookupNotFound:true}).reason,/No account yet/);assert.equal(discoveryView({accountLookupNotFound:true,isAccountStateLoading:true},DISCOVERY_EARLY_MS).kind,'still');assert.match(discoveryView({accountLookupError:'RPC down'}).reason,/could not finish/);assert.match(discoveryView({isAccountStateLoading:true},15000).reason,/Still checking QMS Testnet history/);assert.doesNotMatch(discoveryView({accountLookupError:'Request Arguments Version secret'}).reason,/Request Arguments|secret/);});
test('factory owner comes from initData, never the third-party deployer',()=>{const abi=[parseAbiItem('function createAccount(address validator,bytes initData,uint256 salt) returns(address)')],input=encodeFunctionData({abi,functionName:'createAccount',args:[other,encodeAbiParameters([{type:'address'}],[owner]),1234n]});assert.equal(factoryTransactionOwner({input,from:other,to:other},other),owner);assert.equal(factoryTransactionOwner({input,from:other,to:account},other),'');});
test('stale cached address is removed when verification finds no contract',async()=>{const o=setup();writeDeployedAccount(owner,19480,account,o.storage);o.verify=async()=>null;o.indexed=async()=>Object.assign([],{complete:true});await discoverAccountFast(o);assert.equal(o.storage.getItem('quantumsafe_deployed_account_v1:'+owner+':19480'),undefined);});

test('returning users see real last-known balances scoped to the owner and account',()=>{const storage=store();writeBalanceSnapshot(owner,19480,account,{QMS:{balanceWei:424085000000000000n,decimals:18,price:.5}},storage);assert.equal(readBalanceSnapshot(owner,19480,account,storage).tokens.QMS.balanceWei,424085000000000000n);assert.equal(readBalanceSnapshot(other,19480,account,storage),null);assert.equal(readBalanceSnapshot(owner,19480,other,storage),null);writeBalanceSnapshot(owner,19480,account,{QMS:{balanceWei:0n,decimals:18,price:.5}},storage);assert.equal(readBalanceSnapshot(owner,19480,account,storage).tokens.QMS.balanceWei,0n);});

test('factory index stops transaction reads after finding a v3 account',async()=>{const calls=[],topic='0x'+'00'.repeat(12)+account.slice(2),log={transactionHash:'v3tx',topics:['0x33310a89c32d8cc00057ad6ef6274d2f8fe22389a992cf89983e09fc84f6cfff',topic,topic],data:'0x1',blockNumber:'0x64',logIndex:'0x0'};const rows=await factoryIndexedAccounts({owner,suites:[suite,{...suite,accountFactory:account,protocolVersion:2}],explorer:'https://qa.invalid',fetcher:async url=>({ok:true,json:async()=>({items:[{...log,transaction_hash:url.includes(other)?'v3tx':'v2tx',block_number:100,index:0}],next_page_params:null})}),client:{getTransaction:async({hash})=>{calls.push(hash);return {from:owner}}}});assert.equal(rows[0].address,account);assert.deepEqual(calls,['v3tx']);});
test('an aborted in-flight owner index is never reused by the next lookup',async()=>{
 const abi=[parseAbiItem('function createAccount(address validator,bytes initData,uint256 salt) returns(address)')],raw_input=encodeFunctionData({abi,functionName:'createAccount',args:[other,encodeAbiParameters([{type:'address'}],[owner]),1n]}),controller=new AbortController();let calls=0;
 const options={owner,chainId:99991,suites:[suite],client:{readContract:async()=>account},abi,explorer:'https://cancel-qa.invalid',fetcher:async()=>{calls++;if(calls===1)return new Promise(()=>{});return {ok:true,status:200,json:async()=>({items:[{to:{hash:other},raw_input,hash:'0xtx',block_number:100}],next_page_params:null})}}};
 const first=ownerIndexedAccounts({...options,signal:controller.signal}).catch(()=>null);controller.abort();const rows=await ownerIndexedAccounts({...options,signal:new AbortController().signal});assert.equal(rows[0].address,account);assert.equal(calls,2);await first;
});
test('a timed-out owner transaction index still uses factory explorer logs',async()=>{
 resetDiscoveryIndexCache();
 const topic=v=>'0x'+'00'.repeat(12)+v.slice(2);
 const rows=await ownerIndexedAccounts({owner,chainId:99994,suites:[suite],client:{getTransaction:async()=>({from:owner})},abi:[],explorer:'https://timeout-then-factory.invalid',signal:new AbortController().signal,fetcher:async url=>{
  if(url.includes('/transactions'))throw Error('Account index unavailable');
  return {ok:true,json:async()=>({items:[{topics:['0x33310a89c32d8cc00057ad6ef6274d2f8fe22389a992cf89983e09fc84f6cfff',topic(account),topic(other)],data:'0x1',block_number:100,index:0,transaction_hash:'0xfact'}],next_page_params:null})};
 }});
 assert.equal(rows[0].address,account);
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
test('the first RPC wave covers about 40 chunks from the tip and the factory deploy block',async()=>{
 let firstWave=0;const client={getBlockNumber:async()=>10099n,getLogs:async r=>{if(firstWave<90)firstWave++;return r.fromBlock===3700n?[{blockNumber:3700n,logIndex:0,args:{account,salt:1n},transactionHash:'tx'}]:[];},getTransaction:async()=>({from:owner})};
 const found=await scanFactoryAccountsFast({client,suites:[{...suite,factoryDeployBlock:100}],owner,verify:async row=>({...row,deployed:true})});
 assert.equal(found.address,account);assert.ok(firstWave>=40&&firstWave<=80);
});
test('RPC log scanner backs off on 429 then continues from the factory deploy block',async()=>{
 let calls=0;const client={getBlockNumber:async()=>100n,getLogs:async()=>{calls++;if(calls===1)throw Object.assign(Error('429 Too Many Requests'),{shortMessage:'Too many requests'});return[{blockNumber:100n,logIndex:0,args:{account,salt:1n},transactionHash:'tx'}];},getTransaction:async()=>({from:owner})};
 const found=await scanFactoryAccountsFast({client,suites:[suite],owner,verify:async row=>({...row,deployed:true})});
 assert.equal(found.address,account);assert.equal(calls,2);
});
test('later lookups only scan blocks above the saved scanned-up-to checkpoint',async()=>{
 const storage=store();writeScanProgress(owner,19480,other,100n,199n,storage);const froms=[];
 const client={getBlockNumber:async()=>299n,getLogs:async r=>{froms.push(r.fromBlock);return r.toBlock===299n?[{blockNumber:299n,logIndex:0,args:{account,salt:1n},transactionHash:'tx'}]:[];},getTransaction:async()=>({from:owner})};
 await scanFactoryAccountsFast({client,suites:[suite],owner,chainId:19480,storage,verify:async row=>({...row,deployed:true})});
 assert.ok(froms.length);assert.ok(froms.every(from=>from>=200n));
});
test('an exhaustive miss records scanned-up-to so the next lookup skips history',async()=>{
 const storage=store();const client={getBlockNumber:async()=>100n,getLogs:async()=>[],getTransaction:async()=>({from:owner})};
 assert.equal(await scanFactoryAccountsFast({client,suites:[suite],owner,chainId:19480,storage,verify:async()=>null}),null);
 assert.equal(readScanProgress(owner,19480,other,storage,100n).scannedTo,100n);
});
test('factory log query uses an indexed owner topic when the event has one',()=>{
 const event=parseAbiItem('event AccountCreated(address indexed account,address indexed owner,uint256 salt)');
 assert.equal(factoryLogQuery({accountFactory:other,accountCreatedEvent:event},owner,1n,2n).args.owner,owner);
 assert.equal(factoryLogQuery({accountFactory:other},owner,1n,2n).args,undefined);
});
test('discovery log lane runs about 16 getLogs at a time without raising normal reads',async()=>{
 let logs=0,maxLogs=0,calls=0,maxCalls=0;
 const lane=createDiscoveryLogLane(async()=>{logs++;maxLogs=Math.max(maxLogs,logs);await new Promise(r=>setTimeout(r,20));logs--;return [];},{limit:16});
 const reads=createRpcReadScheduler(async()=>{calls++;maxCalls=Math.max(maxCalls,calls);await new Promise(r=>setTimeout(r,20));calls--;return '0x1';},{delay:async()=>{}});
 await Promise.all([...Array.from({length:32},()=>lane({method:'eth_getLogs'})),...Array.from({length:9},()=>reads({method:'eth_call',params:[{to:account},'latest']}))]);
 assert.equal(maxLogs,16);assert.equal(DISCOVERY_LOG_LIMIT,16);assert.ok(maxCalls<=3&&maxCalls>=1);
 resetScheduledHttp();
 const live={logs:0,maxLogs:0,calls:0,maxCalls:0};
 const http=()=>()=>({request:async args=>{if(args.method==='eth_getLogs'){live.logs++;live.maxLogs=Math.max(live.maxLogs,live.logs);await new Promise(r=>setTimeout(r,15));live.logs--;return [];}live.calls++;live.maxCalls=Math.max(live.maxCalls,live.calls);await new Promise(r=>setTimeout(r,15));live.calls--;return '0x1';}});
 const transport=scheduledHttp(http,'http://discovery-lane.test/')();
 await Promise.all([...Array.from({length:32},()=>transport.request({method:'eth_getLogs',params:[]})),...Array.from({length:9},()=>transport.request({method:'eth_call',params:[]}))]);
 assert.ok(live.maxLogs>=12&&live.maxLogs<=18);assert.ok(live.maxCalls<=3);resetScheduledHttp();
});
test('checkpoint is saved after each finished chunk so an abort keeps progress',async()=>{
 const storage=store();let calls=0;
 const client={getBlockNumber:async()=>2699n,getLogs:async()=>{calls++;if(calls>24)throw Error('Account lookup canceled');return [];},getTransaction:async()=>({from:owner})};
 await assert.rejects(scanFactoryAccountsFast({client,suites:[suite],owner,chainId:19480,storage,verify:async()=>null}),/canceled/);
 const progress=readScanProgress(owner,19480,other,storage,100n);assert.ok(progress);assert.ok(progress.scannedTo>=199n||(progress.ranges||[]).length>=1);
 const froms=[];const client2={getBlockNumber:async()=>2699n,getLogs:async r=>{froms.push(r.fromBlock);return [];},getTransaction:async()=>({from:owner})};
 await scanFactoryAccountsFast({client:client2,suites:[suite],owner,chainId:19480,storage,verify:async()=>null});
 assert.ok(froms.length>=1&&froms.length<=80);
});
test('still-checking is signaled while the background scan continues, without a not-found step',async()=>{
 const steps=[];let releaseScan;const o=setup();o.verify=async()=>null;o.indexed=async()=>null;
 o.scan=()=>new Promise(resolve=>{releaseScan=resolve;});
 const pending=discoverAccountFast({...o,earlyMs:20,onStep:step=>steps.push(step)});
 await new Promise(resolve=>setTimeout(resolve,50));
 assert.ok(steps.includes('predictions'));assert.ok(steps.includes('still-checking'));assert.ok(!steps.includes('not-found'));assert.ok(!steps.includes('early-not-found'));
 releaseScan({address:other,deployed:true,suite});
 const found=await pending;assert.equal(found.address,other);assert.equal(found.source,'factory-log');assert.ok(steps.includes('found'));
});
test('cached v2 is shown immediately and still runs a one-shot v3 scan',async()=>{
 const steps=[];let releaseScan;const o=setup();writeDeployedAccount(owner,19480,account,o.storage);
 o.verify=async row=>row.address===account||row.address===other?{...row,deployed:true,suite:row.address===other?suite:{...suite,protocolVersion:2}}:null;
 o.indexed=async()=>null;
 o.scan=(signal,opts)=>{assert.equal(opts.v3Only,true);return new Promise(resolve=>{releaseScan=resolve;});};
 const pending=discoverAccountFast({...o,onStep:(step,extra)=>steps.push({step,extra})});
 await new Promise(resolve=>setTimeout(resolve,30));
 const published=steps.find(row=>row.step==='found');
 assert.equal(published?.extra?.address,account);assert.equal(published.extra.source,'cache');assert.equal(published.extra.suite.protocolVersion,2);
 releaseScan({address:other,deployed:true,suite,blockNumber:9});
 const found=await pending;assert.equal(found.address,other);assert.equal(found.source,'factory-log');assert.equal(found.previous[0].address,account);
});
test('a deployed v2 prediction is shown immediately while a newer v3 is scanned in the background',async()=>{
 const steps=[];let releaseScan;const o=setup();
 o.predict=async()=>[{address:account,suite:{...suite,protocolVersion:2}}];
 o.verify=async row=>row.address===account||row.address===other?{...row,deployed:true,suite:row.suite||suite}:null;
 o.indexed=async()=>null;
 o.scan=(signal,opts)=>{assert.equal(opts.v3Only,true);return new Promise(resolve=>{releaseScan=resolve;});};
 const pending=discoverAccountFast({...o,onStep:(step,extra)=>steps.push({step,extra})});
 await new Promise(resolve=>setTimeout(resolve,30));
 const published=steps.find(row=>row.step==='found');
 assert.equal(published?.extra?.address,account);assert.equal(published.extra.suite.protocolVersion,2);assert.ok(!steps.some(row=>row.step==='not-found'));
 releaseScan({address:other,deployed:true,suite:{...suite,protocolVersion:3},blockNumber:9});
 const found=await pending;assert.equal(found.address,other);assert.equal(found.source,'factory-log');assert.equal(found.previous[0].address,account);
});
test('RPC scan finishes the v3 factory before starting v2',async()=>{
 const order=[];
 const v2Suite={...suite,accountFactory:account,protocolVersion:2,factoryDeployBlock:100};
 const v3Suite={...suite,protocolVersion:3,factoryDeployBlock:100};
 const client={getBlockNumber:async()=>299n,getLogs:async r=>{order.push(String(r.address).toLowerCase());await new Promise(resolve=>setTimeout(resolve,5));return [];},getTransaction:async()=>({from:owner})};
 await scanFactoryAccountsFast({client,suites:[v2Suite,v3Suite],owner,verify:async()=>null});
 const lastV3=order.lastIndexOf(other.toLowerCase()),firstV2=order.indexOf(account.toLowerCase());
 assert.ok(lastV3>=0&&firstV2>=0&&lastV3<firstV2);
 assert.deepEqual(discoverySuiteGroups([v2Suite,v3Suite]).v3.map(s=>s.protocolVersion),[3]);
 assert.equal(countScanChunks(100n,299n),2);
});
test('scan prefers a newer v3 factory hit over an older v2 factory hit',async()=>{
 const v2Suite={...suite,accountFactory:account,protocolVersion:2,factoryDeployBlock:100};
 const v3Suite={...suite,protocolVersion:3,factoryDeployBlock:100};
 const client={getBlockNumber:async()=>100n,getLogs:async r=>r.address===account?[{blockNumber:80n,logIndex:0,args:{account},transactionHash:'v2tx'}]:[{blockNumber:100n,logIndex:1,args:{account:other},transactionHash:'v3tx'}],getTransaction:async()=>({from:owner})};
 const found=await scanFactoryAccountsFast({client,suites:[v2Suite,v3Suite],owner,verify:async row=>({...row,deployed:true})});
 assert.equal(found.address,other);
});
