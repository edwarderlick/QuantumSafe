import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEther } from 'viem';
import { ownerDepositPlan, maximumOwnerDeposit, submitOwnerDeposit } from './premiumDeposit.js';
import { accountDiscoveryKey, readDeployedAccount, writeDeployedAccount, scopedAccountSnapshot } from './accountDiscovery.js';
import { accountLookupIdentity, accountFoundToast, activityMatchesFilter, gasPaymasterDisplay, homeAssetCaption, accountLookupCanRetry, walletStage, requireReady, reviewScope, assertReviewCurrent, transferPlan, planBalanceChanges, activityKind, balanceScope, startBalanceRefresh, failBalanceRefresh, requireAssetBalances, liveWalletIdentity, liveViewStructureKey, liveQuietDisplayKey, liveSecurityDisplayKey, shouldRemountLiveView, activityEmptyState, securitySetupState, homeFundsHint, uniqueTokenSymbol, mergeLiveTokenTable, spendingKeysForSend, legacyFundsSummary, homeNoticeBanners, shouldShowWelcomeIntro, markWelcomeIntroSeen, swapBalanceError, sidebarFooterStatus } from './premiumWalletFlow.js';
const owner='0x1111111111111111111111111111111111111111',account='0x2222222222222222222222222222222222222222',recipient='0x3333333333333333333333333333333333333333';
const state={ready:true,isConnected:true,isCorrectChain:true,isAccountDeployed:true,address:owner,smartAccountAddress:account,activeChainId:19480,activeValidator:'ecdsa'};
const tokens={QMS:{sym:'QMS',address:'native',decimals:18,balanceWei:parseEther('10')},USDC:{sym:'USDC',symbol:'USDC',address:'0x4444444444444444444444444444444444444444',decimals:6,balanceWei:50000000n}};
test('activity content changes trigger live updates even when transaction IDs stay the same',()=>{
 const pending={id:'tx-1',type:'pending',title:'Pending transaction',raw:{value:1n}};
 const before=liveQuietDisplayKey({...state,activity:[pending]});
 assert.equal(before,liveQuietDisplayKey({...state,activity:[{...pending}]}));
 assert.notEqual(before,liveQuietDisplayKey({...state,activity:[{...pending,type:'send',title:'Sent QMS'}]}));
 assert.notEqual(before,liveQuietDisplayKey({...state,activity:[{...pending,raw:{value:1n,success:false}}]}));
});

test('setup routes disconnected, wrong network, account resolution, creation and returning users',()=>{
  assert.equal(walletStage(null),'loading');assert.equal(walletStage({...state,isConnected:false}),'connect');assert.equal(walletStage({...state,isCorrectChain:false}),'network');assert.equal(walletStage({...state,isAccountStateLoading:true}),'ready');assert.equal(walletStage({...state,isAccountDeployed:false}),'create');assert.equal(walletStage(state),'ready');
});
test('the welcome intro is only for a new owner without a live account',()=>{
  const mem=new Map();
  const storage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,String(v))};
  const fresh={...state,isAccountDeployed:false,mustCreate:true};
  assert.equal(shouldShowWelcomeIntro(fresh,storage),true);
  assert.equal(shouldShowWelcomeIntro(state,storage),false);
  markWelcomeIntroSeen(fresh.address,storage);
  assert.equal(shouldShowWelcomeIntro(fresh,storage),false);
});
test('pending transactions and account loading block a new review',()=>{
  assert.throws(()=>requireReady({...state,pendingUserOp:{}}),/previous transaction/);assert.throws(()=>requireReady({...state,isAccountDeployed:false,isAccountStateLoading:true}),/loading/);
});
test('single send preserves all 18 decimals in its displayed balance changes',()=>{
  const legs=transferPlan([{to:recipient,sym:'QMS',amt:'1.000000000000000001'}],tokens,account);
  const [change]=planBalanceChanges(legs,tokens,state);
  assert.equal(legs[0].amountWei,1000000000000000001n);assert.equal(change.amount,'1.000000000000000001');assert.equal(change.after,'8.999999999999999999');
});
test('batch input is a real normalized array supporting mixed assets',()=>{
  const legs=transferPlan([{to:recipient,sym:'QMS',amt:'1'},{to:owner,sym:'USDC',amt:'2.123456'}],tokens,account,'QMS',true);
  assert.equal(legs.length,2);assert.equal(legs[1].amountWei,2123456n);assert.equal(legs[1].tokenAddress,tokens.USDC.address);assert.equal(planBalanceChanges(legs,tokens,state)[1].after,'47.876544');
});
test('combined batch amounts and gas reserve cannot exceed the balance',()=>{
  const legs=transferPlan([{to:recipient,sym:'QMS',amt:'5'},{to:owner,sym:'QMS',amt:'5'}],tokens,account,'QMS',true);
  assert.throws(()=>planBalanceChanges(legs,tokens,state),/gas/);
  const over=transferPlan([{to:recipient,sym:'QMS',amt:'6'},{to:owner,sym:'QMS',amt:'5'}],tokens,account,'QMS',true);
  assert.throws(()=>planBalanceChanges(over,tokens,state),/combined batch/);
});
test('invalid recipients, unknown tokens and excess precision never reach signing',()=>{
  for(const row of [{to:account,sym:'QMS',amt:'1'},{to:recipient,sym:'FAKE',amt:'1'},{to:recipient,sym:'USDC',amt:'1.0000001'},{to:'bad',sym:'QMS',amt:'1'}])assert.throws(()=>transferPlan([row],tokens,account));
});
test('reviews reject a changed owner, account, chain or engine',()=>{
  const review={scope:reviewScope(state),kind:'send',createdAt:1000};
  assert.doesNotThrow(()=>assertReviewCurrent(review,state,2000));
  for(const changed of [{address:recipient},{smartAccountAddress:recipient},{activeChainId:1},{activeValidator:'pq'}])assert.throws(()=>assertReviewCurrent(review,{...state,...changed},2000),/changed/);
});
test('stale swap quotes require a fresh review rather than silently repricing',()=>{
  const review={scope:reviewScope(state),kind:'swap',createdAt:1000};
  assert.doesNotThrow(()=>assertReviewCurrent(review,state,31000));assert.throws(()=>assertReviewCurrent(review,state,31001),/expired/);
});
test('security and generic UserOps never increase transfer counters',()=>{
  for(const type of ['deploy','switch','recovery','session','userop','approval','revoke'])assert.equal(activityKind(type),'security');assert.equal(activityKind('send'),'send');assert.equal(activityKind('batch'),'batch');assert.equal(activityKind('deposit'),'recv');assert.equal(activityKind('swap'),'swap');assert.equal(activityKind('wrap'),'swap');assert.equal(activityKind('unwrap'),'swap');
});

test('refresh keeps last-known balances on the same account and clears a different account',()=>{
 const before={scope:balanceScope(19480,account),items:{USDC:{balanceWei:99n}}};
 assert.equal(startBalanceRefresh(before,balanceScope(19480,account)).items.USDC.balanceWei,99n);
 assert.deepEqual(startBalanceRefresh(before,balanceScope(19480,owner)).items,{});
 assert.deepEqual(startBalanceRefresh(before,balanceScope(1,account)).items,{});
 assert.equal(failBalanceRefresh(before,before.scope).items.USDC.balanceWei,99n);
});
test('unknown token balances cannot masquerade as zero in a review',()=>{
 assert.throws(()=>requireAssetBalances(['USDC'],tokens,{tokenBalancesLoading:true}),/refreshing/);
 assert.throws(()=>requireAssetBalances(['QMS','USDC'],tokens,{tokenError:'RPC unavailable'}),/RPC unavailable/);
 assert.doesNotThrow(()=>requireAssetBalances(['QMS'],tokens,{tokenError:'RPC unavailable'}));
});
test('changing sponsorship requires a fresh review of fees',()=>{
 const review={scope:reviewScope(state),kind:'send',createdAt:1000};assert.throws(()=>assertReviewCurrent(review,{...state,useSponsoredSends:true},2000),/changed/);
});
test('activity empty states stay specific for disconnected, undeployed, and live users',()=>{
 assert.equal(activityEmptyState({stage:'connect'}).action,'onboard');
 assert.equal(activityEmptyState({stage:'create'}).cta,'Create account');
 assert.equal(activityEmptyState({stage:'ready'}).action,'receive');
 assert.equal(activityEmptyState({stage:'ready',filter:'swap'}).action,'filter-all');
 assert.equal(activityEmptyState({stage:'ready',syncing:true}).action,'none');
});
test('security setup copy gates Choose and backup until the account is ready',()=>{
 assert.equal(securitySetupState('ready'),null);
 assert.match(securitySetupState('connect').cta,/Connect/);
 assert.match(securitySetupState('create').cta,/Create/);
});
test('a zero-balance home points at the faucet and receive address',()=>{
 const hint=homeFundsHint({stage:'ready',nativeBalance:0});
 assert.equal(hint.action,'faucet');
 assert.equal(hint.secondaryAction,'receive');
 assert.match(hint.title,/testnet QMS/i);
 assert.equal(homeFundsHint({stage:'ready',nativeBalance:1.2}),null);
});
test('live home remounts only when the wallet identity or token set changes',()=>{
 const base={isConnected:true,address:owner,smartAccountAddress:account,activeChainId:19480,walletChainId:19480,isAccountDeployed:true,mustCreate:false,isCorrectChain:true,tokens:{QMS:{address:'native',bal:1,price:0,decimals:18,balanceWei:'1'}},activity:[{id:'a'}],signaturesLeft:16,validatorLabel:'ECDSA'};
 const loading={...base,tokenBalancesLoading:true,isConnecting:true,isAccountStateLoading:true,isActionLoading:true};
 assert.equal(liveViewStructureKey(base),liveViewStructureKey(loading));
 assert.equal(shouldRemountLiveView(liveViewStructureKey(base),liveViewStructureKey(loading)),false);
 assert.notEqual(liveQuietDisplayKey(base),liveQuietDisplayKey(loading));
 const richer={...base,tokens:{QMS:{address:'native',bal:2,price:0,decimals:18,balanceWei:'2'}}};
 assert.equal(liveViewStructureKey(base),liveViewStructureKey(richer));
 assert.notEqual(liveQuietDisplayKey(base),liveQuietDisplayKey(richer));
 assert.equal(shouldRemountLiveView(liveViewStructureKey(base),liveViewStructureKey({...base,address:'0x9999999999999999999999999999999999999999'})),true);
 assert.equal(liveViewStructureKey(base),liveViewStructureKey({...base,activeValidator:'pq',pendingValidatorSwitch:{targetScheme:'pq',executeAfter:'1'}}));
 assert.notEqual(liveSecurityDisplayKey({...base,activeValidator:'ecdsa',validatorLabel:'ECDSA'}),liveSecurityDisplayKey({...base,activeValidator:'pq',validatorLabel:'W-OTS+',isPq:true}));
 assert.notEqual(liveSecurityDisplayKey({...base,activeValidator:'ecdsa'}),liveSecurityDisplayKey({...base,activeValidator:'ecdsa',pendingValidatorSwitch:{targetScheme:'pq',executeAfter:'99'}}));
});
test('migration copy names the leftover amount without factory jargon',()=>{
 assert.equal(legacyFundsSummary({legacyAccountBalance:'1.25 QMS'}),'1.25 QMS');
 assert.equal(legacyFundsSummary({legacyAccounts:[{balance:2500000000000000000n}],nativeSymbol:'QMS'}),'2.5 QMS');
 assert.equal(legacyFundsSummary({legacyAccountBalance:'1.25 QMS',extraTokens:[{amount:'12',symbol:'USDC'}]}),'1.25 QMS · 12 USDC');
 const banners=homeNoticeBanners({
  ready:true,isConnected:true,isCorrectChain:true,isAccountDeployed:true,
  needsMigration:true,legacyAccountAddress:'0xold',legacyAccountBalance:'1.25 QMS',
  extraTokens:[{amount:'12',symbol:'USDC'}],
  tokens:{QMS:{bal:4}},
 });
 const migrate=banners.find(b=>b.id==='migrate');
 assert.equal(migrate.cta,'Move funds');
 assert.match(migrate.body,/1\.25 QMS/);
 assert.match(migrate.body,/12 USDC/);
 assert.doesNotMatch(migrate.body,/factory/i);
 assert.doesNotMatch(migrate.title,/factory/i);
 assert.equal(banners.some(b=>b.id==='faucet'),false);
});
test('wrong-network and pending banners stay visible until the issue is resolved',()=>{
 const network=homeNoticeBanners({ready:true,isConnected:true,isCorrectChain:false,walletChainName:'Ethereum Mainnet'});
 assert.equal(network[0].id,'network');
 assert.match(network[0].body,/Ethereum Mainnet/);
 const pending=homeNoticeBanners({
  ready:true,isConnected:true,isCorrectChain:true,isAccountDeployed:true,
  pendingUserOp:{userOpHash:'0x1'},tokens:{QMS:{bal:2}},
 });
 assert.equal(pending.some(b=>b.id==='pending'),true);
});
test('wallet identity changes when the account, owner, or network changes',()=>{
 const a=liveWalletIdentity(state,'live');
 assert.notEqual(a,liveWalletIdentity({...state,smartAccountAddress:owner},'live'));
 assert.notEqual(a,liveWalletIdentity({...state,isConnected:false},'live'));
 assert.notEqual(a,liveWalletIdentity(state,'demo'));
 assert.notEqual(a,liveWalletIdentity({...state,activeChainId:1},'live'));
 assert.notEqual(a,liveWalletIdentity({...state,walletChainId:1},'live'));
 assert.equal(liveWalletIdentity({...state,address:owner.toUpperCase()},'live'),a);
});
test('custom tokens merge into the live table and drop when removed',()=>{
 const taken=new Set(['USDC']);
 assert.equal(uniqueTokenSymbol('SAM','0xabc0def',taken),'SAM');
 assert.equal(uniqueTokenSymbol('USDC','0xabc0def',taken),'USDC-abc0');
 const table=mergeLiveTokenTable({QMS:{sym:'QMS',bal:2},OLD:{sym:'OLD',bal:1}},{QMS:{sym:'QMS',bal:8,decimals:18},SAM:{sym:'SAM',address:'0x1',decimals:18,bal:4,balanceWei:4n}});
 assert.equal(table.QMS.bal,8);
 assert.equal(table.SAM.sym,'SAM');
 assert.equal(table.OLD,undefined);
 const legs=transferPlan([{to:recipient,sym:'SAM',amt:'1'}],{QMS:tokens.QMS,SAM:{sym:'SAM',address:'0x5555555555555555555555555555555555555555',decimals:18,balanceWei:parseEther('3')}},account);
 assert.equal(legs[0].amountWei,parseEther('1'));
});
test('session keys are offered for native sends only',()=>{
 const key={keyAddress:recipient,active:true,hasPrivateKey:true,validAfter:0,validUntil:4102444800};
 assert.equal(spendingKeysForSend([key],{isNative:true,now:100}).keys.length,1);
 assert.equal(spendingKeysForSend([key],{isNative:false,now:100}).keys.length,0);
 assert.equal(spendingKeysForSend([key],{isNative:false}).primaryOnly,true);
});


test('cold lookup completion changes structure and security keys on every direct route',()=>{
 const loading={...state,isAccountDeployed:false,smartAccountAddress:'',isAccountStateLoading:true};
 for(const route of ['home','send','swap','batch','bridge','activity','security','settings']){
  assert.notEqual(liveViewStructureKey({...loading,route}),liveViewStructureKey({...loading,route,isAccountStateLoading:false}));
  assert.notEqual(liveSecurityDisplayKey({...loading,route}),liveSecurityDisplayKey({...loading,route,isAccountStateLoading:false}));
 }
 assert.equal(homeNoticeBanners(loading)[0].action,'lookup');
 assert.equal(homeNoticeBanners(state).some(b=>b.id==='loading'),false);
});
test('lookup failure stays retryable rather than inviting account creation',()=>{
 const failed={...state,isAccountDeployed:false,accountLookupError:'RPC unavailable'};
 assert.equal(walletStage(failed),'loading');
 assert.equal(shouldShowWelcomeIntro(failed,null),false);
 assert.equal(homeNoticeBanners(failed)[0].body,'RPC unavailable');
});


test('swap balances use exact token units and asset-specific messages',()=>{
 const token={sym:'USDC',decimals:6,balanceWei:0n};
 assert.equal(swapBalanceError('1',token),'Not enough USDC balance');
 assert.equal(swapBalanceError('0.002489',{...token,balanceWei:2489n}),'');
 assert.equal(swapBalanceError('0.00249',{...token,balanceWei:2489n}),'Not enough USDC balance');
 assert.equal(swapBalanceError('0.019497999999999999',{sym:'QMS',decimals:18,balanceWei:19497999999999998n}),'Not enough QMS balance');
});
test('swap balance planning removes batch terminology without changing Batch send errors',()=>{
 const poor={...tokens,QMS:{...tokens.QMS,balanceWei:parseEther('0.01')}};
 const legs=transferPlan([{to:recipient,sym:'QMS',amt:'1'}],poor,account);
 assert.throws(()=>planBalanceChanges(legs,poor,state,'swap'),/Not enough QMS balance/);
 assert.throws(()=>planBalanceChanges(legs,poor,state),/combined batch total/);
});


test('owner deposit validates exact amounts, gas reserve and wallet readiness',()=>{
 const funded={...state,ownerBalanceWei:parseEther('1'),tokens};
 assert.equal(maximumOwnerDeposit(funded.ownerBalanceWei),'0.9999');
 const plan=ownerDepositPlan(funded,'0.050000000000000001');
 assert.equal(plan.amount,'0.050000000000000001');assert.equal(plan.destination,account);
 assert.equal(plan.ownerAfter,'0.949999999999999999');assert.equal(plan.accountAfter,'10.050000000000000001');
 for(const amount of ['', '0', '-1','NaN','1.0000000000000000001'])assert.throws(()=>ownerDepositPlan(funded,amount));
 assert.throws(()=>ownerDepositPlan(funded,'2'),/Not enough QMS/);
 assert.throws(()=>ownerDepositPlan(funded,'1'),/wallet for gas/);
 assert.throws(()=>ownerDepositPlan({...funded,isCorrectChain:false},'.1'),/QMS Testnet/);
 assert.throws(()=>ownerDepositPlan({...funded,isAccountDeployed:false},'.1'),/Create/);
 assert.throws(()=>ownerDepositPlan({...funded,ownerBalanceWei:null},'.1'),/balance is loading/);
 assert.equal(maximumOwnerDeposit(1n),'0');assert.equal(maximumOwnerDeposit(null),'0');
});
test('deposit bridge invokes the existing owner action only after scoped validation',async()=>{
 const funded={...state,ownerBalanceWei:parseEther('1'),tokens};const plan=ownerDepositPlan(funded,'0.1');const calls=[];
 const result=await submitOwnerDeposit({state:funded,amount:'0.1000',scope:plan.scope,depositAction:async amount=>{calls.push(amount);return {txHash:'0xconfirmed'};},refresh:()=>calls.push('refresh')});
 assert.equal(result.txHash,'0xconfirmed');assert.deepEqual(calls,['0.1','refresh']);
 await assert.rejects(()=>submitOwnerDeposit({state:funded,amount:'2',scope:plan.scope,depositAction:()=>calls.push('bad')}),/Not enough QMS/);
 await assert.rejects(()=>submitOwnerDeposit({state:{...funded,address:recipient},amount:'.1',scope:plan.scope,depositAction:()=>calls.push('bad')}),/Wallet changed/);
 assert.equal(calls.includes('bad'),false);
});
test('deposit cancellation and missing receipts never refresh as a success',async()=>{
 const funded={...state,ownerBalanceWei:parseEther('1'),tokens}, scope=reviewScope(funded);let refreshed=false;
 await assert.rejects(()=>submitOwnerDeposit({state:funded,amount:'.1',scope,depositAction:async()=>{throw Error('Rejected');},refresh:()=>{refreshed=true;}}),/Rejected/);
 await assert.rejects(()=>submitOwnerDeposit({state:funded,amount:'.1',scope,depositAction:async()=>null,refresh:()=>{refreshed=true;}}),/No confirmed deposit/);
 assert.equal(refreshed,false);
});
test('zero-account funding banner offers Deposit only when the owner has QMS',()=>{
 const base={...state,tokens:{QMS:{bal:0}}};
 assert.equal(homeNoticeBanners({...base,ownerBalanceWei:parseEther('1')}).find(b=>b.id==='faucet').tertiaryAction,'deposit');
 assert.equal(homeNoticeBanners({...base,ownerBalanceWei:0n}).find(b=>b.id==='faucet').tertiary,undefined);
});


test('resolved account refreshes never replace a ready wallet with discovery',()=>{
 const refreshing={...state,isAccountStateLoading:true};
 assert.equal(walletStage(refreshing),'ready');
 assert.equal(liveViewStructureKey(refreshing),liveViewStructureKey(state));
 assert.equal(homeNoticeBanners(refreshing).some(b=>b.id==='loading'),false);
 assert.equal(homeAssetCaption(refreshing,6),'6 assets · QMS Testnet');
 assert.doesNotThrow(()=>requireReady(refreshing));
 assert.equal(walletStage({...refreshing,accountLookupError:'RPC offline'}),'ready');
 assert.match(homeNoticeBanners({...refreshing,accountLookupError:'RPC offline'})[0].title,/sync paused/);
});
test('cold connected discovery has connected copy and retry only on error or delay',()=>{
 const cold={...state,isAccountDeployed:false,smartAccountAddress:'',isAccountStateLoading:true};
 assert.equal(walletStage(cold),'loading');
 assert.equal(homeAssetCaption(cold),'Checking QMS Testnet...');
 assert.equal(homeAssetCaption({...cold,isConnected:false}),'QMS Testnet balances after you connect');
 assert.equal(homeNoticeBanners(cold)[0].cta,'');
 assert.equal(activityEmptyState({stage:'loading'}).cta,'');
 assert.equal(securitySetupState('loading',cold).cta,'');
 for(const condition of [{accountLookupSlow:true},{accountLookupError:'RPC offline'}]){
  assert.equal(accountLookupCanRetry({...cold,...condition}),true);
  assert.equal(homeNoticeBanners({...cold,...condition})[0].cta,'Retry');
  assert.equal(activityEmptyState({stage:'loading',...condition}).cta,'Retry');
  assert.equal(securitySetupState('loading',{...cold,...condition}).cta,'Retry');
 }
 assert.equal(walletStage({...cold,isAccountStateLoading:false}),'create');
 assert.equal(walletStage({...cold,isAccountStateLoading:false,isAccountDeployed:true,smartAccountAddress:account}),'ready');
});
test('returning account cache stores only public metadata and is isolated by owner and chain',()=>{
 const values=new Map();const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 writeDeployedAccount(owner,19480,account,storage);
 assert.deepEqual(readDeployedAccount(owner.toUpperCase().replace('0X','0x'),19480,storage),{address:account,deployed:true});
 assert.equal(readDeployedAccount(recipient,19480,storage),null);
 assert.equal(readDeployedAccount(owner,1,storage),null);
 assert.deepEqual(JSON.parse([...values.values()][0]),{address:account,deployed:true});
 const scope=accountDiscoveryKey(owner,19480), other=accountDiscoveryKey(recipient,19480);
 const resolved={smartAccountAddress:account,isAccountDeployed:true};
 assert.deepEqual(scopedAccountSnapshot(scope,scope,resolved,null),resolved);
 assert.deepEqual(scopedAccountSnapshot(other,scope,resolved,null),{smartAccountAddress:'',isAccountDeployed:false});
 const cached=readDeployedAccount(owner,19480,storage);
 const warm=scopedAccountSnapshot(scope,'',{},cached);
 assert.equal(walletStage({...state,...warm,isAccountStateLoading:true,accountVerificationPending:true}),'ready');
 assert.throws(()=>requireReady({...state,...warm,accountVerificationPending:true}),/verification/);
 // A failed check or a confirmed non-deployment invalidates the cache.
 writeDeployedAccount(owner,19480,'',storage);
 assert.equal(readDeployedAccount(owner,19480,storage),null);
 assert.equal(values.size,0);
});
test('unavailable or corrupt account cache never prevents cold discovery',()=>{
 assert.equal(readDeployedAccount(owner,19480,{getItem(){throw Error('denied');}}),null);
 assert.equal(readDeployedAccount(owner,19480,{getItem:()=>'{broken'}),null);
 assert.equal(readDeployedAccount(owner,19480,{getItem:()=>JSON.stringify({address:'not an address',deployed:true})}),null);
 assert.equal(accountDiscoveryKey('',19480),'');
 assert.doesNotThrow(()=>writeDeployedAccount(owner,19480,account,{setItem(){throw Error('full');}}));
});

test('Security Activity filter includes the eight security actions, including reverted entries',()=>{
 for(const type of ['deploy','switch','reseed','recovery','session','approval','revoke'])assert.equal(activityMatchesFilter({type:'failed',raw:{type}},'security'),true);
 for(const type of ['send','receive','deposit','swap','bridge','batch','userop'])assert.equal(activityMatchesFilter({type:'security',raw:{type}},'security'),false);
 assert.equal(activityMatchesFilter({type:'batch',raw:{type:'batch'}},'batch'),true);
});
test('low-key rotation notices cover three or fewer keys and the reserved final key',()=>{
 const base={...state,isPq:true,hasLocalEncryptedWots:true,tokens:{QMS:{bal:1}}};
 for(const signaturesLeft of [0,1,2,3]){const notice=homeNoticeBanners({...base,signaturesLeft}).find(b=>b.id==='reseed');assert.equal(notice.tone,'warn');assert.equal(notice.action,'reseed');assert.equal(notice.cta,'Refresh signing keys');}
 assert.ok(homeNoticeBanners({...base,signaturesLeft:7,isLastKeyReserved:true}).some(b=>b.id==='reseed'));
 assert.equal(homeNoticeBanners({...base,signaturesLeft:4}).some(b=>b.id==='reseed'),false);
 assert.equal(homeNoticeBanners({...base,isPq:false,signaturesLeft:0,isLastKeyReserved:true}).some(b=>b.id==='reseed'),false);
});
test('gas status reflects allowlist, sponsorship preference and truncated QMS deposit',()=>{
 const s={isPaymasterSponsored:true,sponsorSendsEnabled:true,paymasterPolicy:{allowlisted:true},paymasterDeposit:'0.123456999'};
 assert.deepEqual(gasPaymasterDisplay(s),{status:'Sponsored (allowlisted)',deposit:'0.123456 QMS'});
 assert.equal(gasPaymasterDisplay({...s,sponsorSendsEnabled:false}).status,'Paid from your smart account');
 assert.equal(gasPaymasterDisplay({...s,isPaymasterSponsored:false}).status,'Paid from your smart account');
 assert.equal(gasPaymasterDisplay({...s,paymasterDeposit:'0'}).deposit,'0 QMS');
 assert.equal(gasPaymasterDisplay({...s,paymasterDeposit:null}).deposit,'Not available');
});
test('paymaster balance and contact edits trigger quiet refresh without remounting',()=>{
 assert.notEqual(liveQuietDisplayKey({...state,paymasterDeposit:'1'}),liveQuietDisplayKey({...state,paymasterDeposit:'2'}));
 assert.notEqual(liveQuietDisplayKey({...state,contacts:[{id:'a',name:'Alex',addr:recipient}]}),liveQuietDisplayKey({...state,contacts:[{id:'a',name:'Sam',addr:recipient}]}));
});

test('low-key alerts wait for loaded counts and validator data',()=>{
 const base={...state,isPq:true,activeValidator:'hybrid',signaturesLeft:0};
 for(const patch of [{keyDataLoading:true},{validatorLoading:true},{accountGenerationLoading:true},{signaturesLeft:null},{signaturesLeft:undefined}])assert.equal(homeNoticeBanners({...base,...patch}).some(b=>b.id==='reseed'),false);
 assert.equal(homeNoticeBanners(base).some(b=>b.id==='reseed'),true);
});
test('not found and failed identities use owner address with a neutral label',()=>{
 for(const patch of [{accountLookupNotFound:true},{accountLookupError:'RPC down'}]){const result=accountLookupIdentity({...state,isAccountDeployed:false,...patch});assert.equal(result.label,'No account yet');assert.equal(result.address,owner);}
});
test('a pending UserOp changes the security display key so Resend can paint',()=>{
 assert.notEqual(liveSecurityDisplayKey(state),liveSecurityDisplayKey({...state,pendingUserOp:{action:'send',userOp:{callData:'0xabc'}}}));
});
test('sidebar footer never stays on Loading after discovery settles',()=>{
 assert.match(sidebarFooterStatus({...state,tokenBalancesLoading:true,keyDataLoading:true}),/Account ready/);
 assert.match(sidebarFooterStatus({...state,protocolVersion:2}),/v2 account/);
 assert.match(sidebarFooterStatus({...state,isAccountDeployed:false,accountLookupNotFound:true,isAccountStateLoading:false}),/No account/);
 assert.match(sidebarFooterStatus({...state,isAccountDeployed:false,isAccountStateLoading:true,accountLookupSlow:true}),/Still checking/);
 assert.match(sidebarFooterStatus({...state,isAccountDeployed:false,accountLookupError:'RPC down'}),/Lookup failed/);
 for(const label of [
  sidebarFooterStatus({...state,tokenBalancesLoading:true}),
  sidebarFooterStatus({...state,protocolVersion:2}),
  sidebarFooterStatus({...state,isAccountDeployed:false,accountLookupNotFound:true}),
  sidebarFooterStatus({...state,isAccountDeployed:false,isAccountStateLoading:true,accountScanProgress:{done:3,total:10}}),
 ])assert.doesNotMatch(label,/Loading/);
});
test('account found toast waits for protection and identifies all generations and modes',()=>{
 for(const protocolVersion of [2,3])for(const [activeValidator,label]of [['ecdsa','ECDSA'],['pq','W-OTS+'],['hybrid','Hybrid']]){const s={...state,activeValidator,protocolVersion};assert.ok(accountFoundToast(s).includes('v'+protocolVersion+' '+label));assert.equal(accountFoundToast({...s,validatorLoading:true}),'');assert.equal(accountFoundToast({...s,accountVerificationPending:true}),'');}
 assert.equal(accountFoundToast({...state,protocolVersion:3,activeValidator:'unknown'}),'');
});
