import {newAccountGate,oldAccountExitPath,shouldShowV3UpgradeNotice,markV3UpgradeNoticeSeen} from './newAccountEscape.js';
import {assetBalanceView,priceChange,chartPaths} from './qwapChart.js';
import {validateSpendingKeyForm,spendingKeySummary} from './spendingKeyForm.js';
import {spendingKeysView,securityAccountScope} from './premiumSecurityBridge.js';
import { SECURITY_ENGINES, securityProtectionAction } from './securityUi.js';
﻿import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { walletStage, homeAssetCaption, accountLookupCanRetry, activityEmptyState, securitySetupState, homeFundsHint, homeNoticeBanners, liveWalletIdentity, spendingKeysForSend, shouldShowWelcomeIntro, markWelcomeIntroSeen, swapBalanceError, sidebarFooterStatus } from './premiumWalletFlow.js';
import { pendingTransferPreview } from './pendingUserOp.js';
import { encodeFunctionData, parseEther } from 'viem';
import { ownerDepositPlan, maximumOwnerDeposit } from './premiumDeposit.js';
const code=fs.readFileSync(new URL('../wallet-flow-ui.js',import.meta.url),'utf8');
function harness(state={}) {
 const nodes=new Map();let html='';let open=false;const events={};let calls=[];
 const timeouts=[];
 const introStore=new Map();
 const introStorage={getItem:k=>introStore.get(k)??null,setItem:(k,v)=>introStore.set(k,String(v))};
 let ownerMeta=null;
 const register=html=>{for(const [,id]of String(html).matchAll(/id="([^"]+)"/g))node(id);};
 const node=id=>{
  if(nodes.has(id))return nodes.get(id);
  const attrs={};let markup='';const el={id,isConnected:true,textContent:'',disabled:false,className:'',value:'',dataset:{},remove(){nodes.delete(id);},classList:{add(){},remove(){},contains(){return false;}},setAttribute(name,value){attrs[name]=String(value);},getAttribute(name){return attrs[name]??null;},addEventListener(event,fn){if(event==='click')this.onclick=fn;},insertAdjacentHTML(_where,html){markup+=html;register(html);},querySelector(){return null;}};
  Object.defineProperty(el,'innerHTML',{get:()=>markup,set:value=>{markup=value;register(value);}});
  nodes.set(id,el);return el;
 };
 const current={ready:true,isConnected:false,...state};
 const bridge={state:current,actions:{humanizeError:e=>e.message||String(e),listInjectedWallets:()=>[{id:'metamask',name:'MetaMask',rdns:'io.metamask'}],cancelConnect:()=>{calls.push('cancel');},connectBrowser:async()=>{calls.push('connect');Object.assign(current,{isConnected:true,isCorrectChain:true,isAccountStateLoading:false,isAccountDeployed:false,mustCreate:true,address:current.address||'0x1111111111111111111111111111111111111111',factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});},connectWalletConnect:async()=>{calls.push('wc');Object.assign(current,{isConnected:true,isCorrectChain:true,isAccountStateLoading:false,isAccountDeployed:false,mustCreate:true,address:current.address||'0x1111111111111111111111111111111111111111',factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});},disconnect:async()=>{calls.push('disconnect');Object.assign(current,{isConnected:false,address:'',isAccountDeployed:false,mustCreate:false,smartAccountAddress:''});},deployAccount:async(opts)=>{opts?.onStage?.('approval');opts?.onStage?.('submitted',{txHash:'0x123'});calls.push('deploy');Object.assign(current,{isAccountDeployed:true,mustCreate:false,activeValidator:'ecdsa',smartAccountAddress:'0x2222222222222222222222222222222222222222'});opts?.onStage?.('created',{txHash:'0x123'});return {txHash:'0x123',accountAddress:'0x2222222222222222222222222222222222222222'};},restoreBackup:async()=>{calls.push('restore');return {};},refresh:()=>calls.push('refresh'),syncActivity:async()=>{},submitReview:async r=>{calls.push(r);return {txHash:'0x123'};},getExplorerTxUrl:h=>'https://example.invalid/'+h,makeQrDataUrl:async()=>'data:image/png,qr',listCustomTokens:()=>[],setSponsorSendsEnabled:()=>{},importCustomToken:async()=>({}),removeCustomToken:()=>{},clearSessionKeyLocally:async()=>{},maxAmount:()=>'1'},helpers:{assetBalanceView,priceChange,chartPaths,validateSpendingKeyForm,spendingKeySummary,spendingKeysView,securityAccountScope,walletStage,homeAssetCaption,accountLookupCanRetry,securityEngines:SECURITY_ENGINES,securityProtectionAction,ownerDepositPlan,maximumOwnerDeposit,swapBalanceError,activityEmptyState,securitySetupState,homeFundsHint,homeNoticeBanners,liveWalletIdentity,spendingKeysForSend,sidebarFooterStatus,pendingTransferPreview,shouldShowWelcomeIntro:s=>shouldShowWelcomeIntro(s,introStorage),markWelcomeIntroSeen:addr=>markWelcomeIntroSeen(addr,introStorage),persistOwnerWalletMeta:w=>{ownerMeta=w?{rdns:w.rdns||'',id:w.id||'',name:w.name||'',icon:w.icon||'',uuid:w.uuid||'',kind:w.kind||''}:null;},readOwnerWalletMeta:()=>ownerMeta}};
 const context={AbortController,console,AbortController,navigator:{clipboard:{writeText:async value=>calls.push('copy:'+value)}},previewMode:false,liveState:current,getBridge:()=>bridge,htmlEscape:s=>String(s).replaceAll('<','&lt;'),short:s=>s||'',ICON:{shield:'',bridge:'',clock:''},xBtn:'<button data-close>Close</button>',tlogo:()=>'',recipientAvatar:()=>'',contactName:()=> 'Address',quantumSuccessEmblem:()=>'<span>Confirmed</span><span class="qs-success-caption">QuantumSafe confirmed</span>',demoSettingsTab:'wallet',route:'home',go:r=>{calls.push('go:'+r);},toast:t=>calls.push('toast:'+t),origRunSigning:()=>calls.push('demo-sign'),openPreview:()=>calls.push('demo-review'),runSigning:()=>{},closeModal:()=>{open=false;html='';},openOnboardingModal:()=>{},openReceive:()=>calls.push('receive'),openContacts:()=>{},inspectActivity:()=>{},inspectAsset:()=>{},sparkline:()=>{},updateBatch:()=>{},sendState:{to:'',amt:'1.000000000000000001',sym:'QMS'},swapState:{amt:'1'},bridgeState:{},batchRows:[],pending:null,activity:[],actFilter:'all',modal:node('modal'),overlay:{classList:{contains:()=>open,add(){},remove(){}}},setTimeout:(fn)=>{timeouts.push(fn);return timeouts.length;},clearTimeout:(id)=>{if(id)timeouts[id-1]=null;},location:{reload:()=>calls.push('reload')},document:{querySelector:()=>null,querySelectorAll:()=>[]},window:{addEventListener:(event,fn)=>{events[event]=fn;},removeEventListener(){},dispatchEvent(ev){events[ev.type]?.(ev);return true;},matchMedia:()=>({matches:false})},MutationObserver:class{observe(){}disconnect(){}},$:selector=>selector.startsWith('#')?nodes.get(selector.slice(1))||null:null,$$:selector=>selector==='.two > section'?[node('engineCard'),node('keysCard'),node('backupCard'),node('approvalCard')]:[],openModal:content=>{html=content;open=true;nodes.clear();register(content);}};
 vm.createContext(context);vm.runInContext(code,context);
 return {context,nodes,node,bridge,calls,events,flushTimeouts(){timeouts.splice(0).forEach(fn=>{if(typeof fn==='function')fn();});},get html(){return html;},get open(){return open;}};
}

function inlineDiscoveryHarness(state){const h=harness(state);h.node('view');h.paint=(elapsed=500)=>{h.context.paintDiscoveryCard();vm.runInContext('discoveryUiStarted=Date.now()-'+elapsed,h.context);h.context.paintDiscoveryCard();};Object.defineProperty(h,'discoveryHtml',{get:()=>h.nodes.get('qsAccountDiscovery')?.innerHTML||''});return h;}
test('onboarding connects and finds account before asking to create',async()=>{
 const h=harness();h.context.openOnboardingModal();assert.match(h.html,/Your wallet starts here/);await h.node('qsConnBrowser').onclick();assert.match(h.html,/Welcome to QuantumSafe/);h.node('qsIntroSkip').onclick();assert.match(h.html,/Create your smart account/);assert.doesNotMatch(h.html,/pays the setup fee[\s\S]*pays the setup fee/);assert.deepEqual(h.calls,['connect']);await h.node('qsDeployBtn').onclick();assert.match(h.html,/Your account is ready/);assert.deepEqual(h.calls,['connect','deploy']);h.node('qsGoSecurity').onclick();assert.match(h.html,/24 hours/);assert.match(h.html,/W-OTS\+/);
});
test('restore entry connects the original owner before opening any backup picker',()=>{
 const h=harness();h.context.openOnboardingModal('restore');h.node('qsRestoreStart').onclick();assert.match(h.html,/Restore your QuantumSafe wallet/);assert.equal(h.calls.length,0);
});
test('returning users have Receive, Send, Swap, Restore and Disconnect without creation',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x2222222222222222222222222222222222222222',address:'0x1111111111111111111111111111111111111111',validatorLabel:'ECDSA'});
 h.context.openOnboardingModal();
 assert.match(h.html,/Your smart account/);
 assert.match(h.html,/qs-flow-wcard/);
 assert.match(h.html,/QMS Testnet · ECDSA/);
 assert.match(h.html,/0x2222222222222222222222222222222222222222/);
 assert.match(h.html,/qs-owner-chip/);
 assert.ok(h.nodes.has('qsAcctRecv'));
 assert.ok(h.nodes.has('qsAcctSend'));
 assert.ok(h.nodes.has('qsAcctSwap'));
 assert.ok(h.nodes.has('qsRestore'));
 assert.ok(h.nodes.has('qsDisconnect'));
 assert.ok(h.nodes.has('qsCopyAcct'));
 assert.ok(!h.nodes.has('qsDeployBtn'));
 h.node('qsAcctSwap').onclick();
 assert.ok(h.calls.includes('go:swap'));
});
test('a disconnected bridge initialization exits loading into Connect',()=>{const h=harness({ready:false});h.context.openOnboardingModal();assert.equal(h.open,false);h.bridge.state.ready=true;h.events['qs:bridge-update']();assert.match(h.html,/Your wallet starts here/);});

test('live review never signs before confirmation and preserves the exact input',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x2222222222222222222222222222222222222222',validatorLabel:'ECDSA'});
 h.bridge.actions.prepareReview=async input=>{assert.equal(input.exactAmount,'1.000000000000000001');return {...input,changes:[{sym:'QMS',amount:input.exactAmount,before:'2',after:'0.999999999999999999',outgoing:true}]};};
 h.node('amtInput').value='1.000000000000000001';await h.context.openPreview({kind:'send',title:'Review send',to:'0x3333333333333333333333333333333333333333'});
 assert.match(h.html,/0.999999999999999999/);assert.match(h.html,/0.999999 QMS/);assert.equal(h.calls.length,0);await h.node('signBtn').onclick();assert.equal(h.calls[0].exactAmount,'1.000000000000000001');assert.match(h.html,/Transfer confirmed/);assert.match(h.html,/View activity/);
});
test('quote errors keep the draft and never invoke signing',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});h.bridge.actions.prepareReview=async()=>{throw Error('RPC temporarily unavailable');};await h.context.openPreview({kind:'swap',title:'Review swap'});assert.match(h.html,/RPC temporarily unavailable/);assert.match(h.html,/Back to edit/);assert.equal(h.calls.length,0);
});
test('a submitted-operation error avoids falsely claiming the transaction was never sent',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});h.context.pending={kind:'send'};h.bridge.actions.submitReview=async()=>{throw Error('Receipt not available');};await h.context.runSigning();assert.match(h.html,/Check transaction status/);assert.match(h.html,/pending transaction/);assert.doesNotMatch(h.html,/Transaction not sent/);
});
test('validator changes require a separate review describing the timelock and backup',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});h.context.confirmSecurity('Switch to Hybrid','Keep the current engine for 24 hours and save an encrypted backup.','switchValidator',['hybrid'],'Prepare & propose');assert.match(h.html,/24 hours/);assert.match(h.html,/backup/);assert.equal(h.calls.length,0);
});
test('generated HTML preserves multi-element selectors and contains no script syntax errors',()=>{
 const html=fs.readFileSync(new URL('../../wallet.html',import.meta.url),'utf8');const runtime=fs.readFileSync(new URL('../wallet-runtime.generated.js',import.meta.url),'utf8');assert.ok(runtime.includes("$('[data-close]',modal).forEach"));assert.doesNotThrow(()=>new vm.Script(runtime));for(const [,code]of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))assert.doesNotThrow(()=>new vm.Script(code));
});

test('all live Settings tabs expose real controls instead of demo downloads and reset buttons',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,address:'0x1111'});h.context.route='settings';h.node('settingsContent');h.node('view');
 for(const [tab,expected]of [['wallet','Saved contacts'],['security','Vault & backup'],['demo','QuantumSafe']]){
  h.context.demoSettingsTab=tab;h.context.enhancedLiveView();const markup=h.node('settingsContent').innerHTML;assert.match(markup,new RegExp(expected));assert.doesNotMatch(markup,/demoBackup|resetDemo|bioDemo/);
 }
 h.context.demoSettingsTab='wallet';h.context.enhancedLiveView();
 assert.match(h.node('settingsContent').innerHTML,/Custom tokens/);
 assert.match(h.node('settingsContent').innerHTML,/Gas & Paymaster/);
 h.context.demoSettingsTab='security';h.context.enhancedLiveView();
 assert.match(h.node('settingsContent').innerHTML,/Temporary spending keys/);
 assert.match(h.node('settingsContent').innerHTML,/Sign a message/);
 assert.match(h.node('settingsContent').innerHTML,/Emergency recovery/);
});
test('Security shows all engines and prevents executing a timelock before it expires',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeValidator:'ecdsa',validatorLabel:'ECDSA',pendingValidatorSwitch:{executeAfter:Math.floor(Date.now()/1000)+86400,targetScheme:'hybrid'}});h.context.route='security';h.context.enhancedLiveView();
 const markup=h.node('engineCard').innerHTML;assert.match(markup,/ECDSA/);assert.match(markup,/Hybrid/);assert.match(markup,/W-OTS/);assert.equal(h.node('qsActivate').disabled,true);assert.match(h.node('backupCard').innerHTML,/external backup/);assert.doesNotMatch(h.node('approvalCard').innerHTML,/>Revoke</);
});

test('a restore without a discovered account cannot accidentally deploy one',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});h.context.openOnboardingModal('restore');assert.match(h.html,/No account found/);assert.ok(!h.nodes.has('qsDeployBtn'));assert.ok(h.nodes.has('qsChangeOwner'));assert.ok(h.nodes.has('qsCreateInstead'));assert.equal(h.calls.length,0);
});
test('a stalled lookup keeps checking with retry while the RPC is still running',()=>{const h=inlineDiscoveryHarness({isConnected:true,isCorrectChain:true,isAccountStateLoading:true,accountLookupNotFound:false,accountScanProgress:{done:4,total:10},address:'0x'+'11'.repeat(20),activeChainId:19480});h.paint(15001);assert.match(h.discoveryHtml,/Still checking QMS Testnet history/);assert.match(h.discoveryHtml,/40%/);assert.doesNotMatch(h.discoveryHtml,/No account yet/);assert.equal(typeof h.node('qsDiscoveryRetry').onclick,'function');assert.doesNotMatch(h.discoveryHtml,/could not finish/);assert.equal(h.open,false);});
test('a lookup still running never shows No account yet and offers retry backup and a warned create',()=>{const h=inlineDiscoveryHarness({isConnected:true,isCorrectChain:true,isAccountStateLoading:true,accountLookupNotFound:false,accountScanProgress:{done:2,total:8},address:'0x'+'11'.repeat(20),activeChainId:19480});h.paint(4000);assert.match(h.discoveryHtml,/Still checking QMS Testnet history/);assert.match(h.discoveryHtml,/25%/);assert.doesNotMatch(h.discoveryHtml,/No account yet|could not finish/);for(const id of ['qsDiscoveryRetry','qsDiscoveryBackup','qsDiscoveryCreate'])assert.equal(typeof h.node(id).onclick,'function');assert.equal(h.open,false);h.node('qsDiscoveryCreate').onclick();assert.match(h.discoveryHtml,/We are still checking for an existing account. Creating now may make a second account./);assert.equal(h.open,false);let setup=0;h.bridge.actions.beginAccountSetup=()=>{setup++;};h.node('qsDiscoveryCreateCancel').onclick();assert.match(h.discoveryHtml,/Create a new account/);assert.equal(setup,0);h.node('qsDiscoveryCreate').onclick();h.node('qsDiscoveryCreateAnyway').onclick();assert.equal(setup,1);});
test('a deployed prediction keeps Finding instead of flashing No account yet at 4s',()=>{const h=inlineDiscoveryHarness({isConnected:true,isCorrectChain:true,isAccountStateLoading:true,isAccountDeployed:true,smartAccountAddress:'0x'+'22'.repeat(20),accountLookupNotFound:false,address:'0x'+'11'.repeat(20),activeChainId:19480});h.paint(4000);assert.doesNotMatch(h.discoveryHtml,/No account yet|could not finish|Still checking QMS Testnet history/);});
test('finished scan with no match is No account yet with retry backup and create',()=>{const h=inlineDiscoveryHarness({isConnected:true,isCorrectChain:true,isAccountStateLoading:false,accountLookupNotFound:true,accountLookupError:'none',address:'0x'+'11'.repeat(20),activeChainId:19480});h.paint(0);assert.match(h.discoveryHtml,/No account yet/);assert.doesNotMatch(h.discoveryHtml,/could not finish|still checking for an existing account/i);for(const id of ['qsDiscoveryRetry','qsDiscoveryBackup','qsDiscoveryCreate'])assert.equal(typeof h.node(id).onclick,'function');h.node('qsDiscoveryCreate').onclick();assert.doesNotMatch(h.discoveryHtml||'',/We are still checking/);});
test('owner change disconnect and retry hide the previous Account found toast',()=>{
 const h=inlineDiscoveryHarness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x'+'22'.repeat(20),protocolVersion:3,activeValidator:'ecdsa',address:'0x'+'11'.repeat(20),activeChainId:19480});
 h.bridge.helpers.accountFoundToast=()=>'Account found · v3 ECDSA · 0x2222…2222';
 const toast=h.node('toast');toast._show=false;toast.classList={add(name){if(name==='show')toast._show=true;},remove(name){if(name==='show')toast._show=false;},contains(name){return name==='show'&&toast._show;}};
 const push=h.context.toast;h.context.toast=msg=>{push(msg);toast.textContent=msg;toast.classList.add('show');};
 h.paint(0);assert.match(toast.textContent,/Account found/);assert.equal(toast._show,true);
 Object.assign(h.bridge.state,{address:'0x'+'aa'.repeat(20),isAccountDeployed:false,smartAccountAddress:'',isAccountStateLoading:true});
 h.paint(200);assert.equal(toast.textContent,'');assert.equal(toast._show,false);
 Object.assign(h.bridge.state,{address:'0x'+'11'.repeat(20),isAccountDeployed:true,smartAccountAddress:'0x'+'22'.repeat(20)});
 h.paint(0);assert.match(toast.textContent,/Account found/);
 h.bridge.actions.retryAccountLookup=()=>{};
 h.context.retryAccountLookup();assert.equal(toast.textContent,'');assert.equal(toast._show,false);
 toast.textContent='Account found · leftover';toast.classList.add('show');
 Object.assign(h.bridge.state,{isConnected:false,isAccountDeployed:false,smartAccountAddress:''});
 h.paint(0);assert.equal(toast.textContent,'');assert.equal(toast._show,false);
});

test('finding your account stays inline across background updates',()=>{const h=inlineDiscoveryHarness({isConnected:true,isCorrectChain:true,isAccountStateLoading:true,address:'0x'+'11'.repeat(20),activeChainId:19480});h.paint();assert.match(h.discoveryHtml,/Finding your account/);assert.match(h.discoveryHtml,/Wallet connected/);h.events['qs:bridge-update']();assert.match(h.discoveryHtml,/Finding your account/);assert.equal(h.open,false);});

test('finding error gives plain copy and all recovery choices immediately',()=>{const h=inlineDiscoveryHarness({isConnected:true,isCorrectChain:true,accountLookupError:'raw Request Arguments Version 99',address:'0x'+'11'.repeat(20),activeChainId:19480});h.paint(0);assert.match(h.discoveryHtml,/could not finish/);assert.match(h.discoveryHtml,/qsDiscoveryRetry|qsDiscoveryBackup|qsDiscoveryCreate/);assert.doesNotMatch(h.discoveryHtml,/Request Arguments|Version 99/);});

test('a rejected connection stays actionable and does not claim success',async()=>{
 const h=harness();h.bridge.actions.connectBrowser=async()=>{throw Error('You rejected the connection in your wallet.');};h.context.openOnboardingModal();await h.node('qsConnBrowser').onclick();assert.match(h.html,/You rejected the connection in your wallet/);assert.ok(h.nodes.has('qsConnectRetry'));assert.ok(h.open);assert.equal(h.calls.length,0);
});
test('detected wallets show their real names and connect the clicked wallet',async()=>{
 const h=harness();
 h.bridge.actions.listInjectedWallets=()=>[{id:'rabby',name:'Rabby Wallet',rdns:'io.rabby'},{id:'metamask',name:'MetaMask',rdns:'io.metamask'}];
 let chosen=null;
 h.bridge.actions.connectBrowser=async(target)=>{chosen=target;callsFor(h).push('connect');Object.assign(h.bridge.state,{isConnected:true,isCorrectChain:true,isAccountStateLoading:false,isAccountDeployed:false,mustCreate:true,address:'0x1111111111111111111111111111111111111111',factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});};
 h.context.openOnboardingModal();
 assert.match(h.html,/Rabby Wallet/);
 assert.match(h.html,/MetaMask/);
 await h.node('qsConnWallet1').onclick();
 assert.equal(chosen.rdns,'io.metamask');
 assert.match(h.html,/Welcome to QuantumSafe/);
 h.node('qsIntroSkip').onclick();
 assert.match(h.html,/Create your smart account/);
});
test('no installed browser wallet explains that and still offers WalletConnect',()=>{
 const h=harness();h.bridge.actions.listInjectedWallets=()=>[];h.context.openOnboardingModal();
 assert.match(h.html,/No browser wallet is installed/);
 assert.ok(h.nodes.has('qsConnWC'));
 assert.ok(!h.nodes.has('qsConnBrowser'));
});
test('cancelling a hanging connection returns to the wallet list',async()=>{
 const h=harness();
 let resolveConnect;
 h.bridge.actions.connectBrowser=()=>new Promise(r=>{resolveConnect=r;});
 h.context.openOnboardingModal();
 const wait=h.node('qsConnBrowser').onclick();
 await Promise.resolve();
 assert.match(h.html,/Check your wallet/);
 assert.ok(h.nodes.has('qsConnectCancel'));
 h.node('qsConnectCancel').onclick();
 assert.equal(h.open,true);
 assert.match(h.html,/Your wallet starts here/);
 assert.ok(h.nodes.has('qsConnBrowser'));
 assert.ok(h.calls.includes('cancel'));
 resolveConnect();
 await wait;
 assert.equal(h.open,true);
 assert.match(h.html,/Your wallet starts here/);
});
test('closing during connect is allowed and does not trap the dialog',async()=>{
 const h=harness();
 h.bridge.actions.connectBrowser=()=>new Promise(()=>{});
 h.context.openOnboardingModal();
 h.node('qsConnBrowser').onclick();
 await Promise.resolve();
 h.context.closeModal();
 assert.equal(h.open,false);
 assert.ok(h.calls.includes('cancel'));
 assert.ok(!h.calls.some(c=>String(c).includes('Finish or reject')));
});
test('a completed connection never stays on Check your wallet',async()=>{
 const h=harness();
 h.bridge.actions.connectBrowser=async()=>{Object.assign(h.bridge.state,{isConnected:true,isCorrectChain:true,isAccountStateLoading:false,isAccountDeployed:true,mustCreate:false,address:'0x1111111111111111111111111111111111111111',smartAccountAddress:'0x2222222222222222222222222222222222222222'});};
 h.context.openOnboardingModal();
 await h.node('qsConnBrowser').onclick();
 assert.doesNotMatch(h.html,/Check your wallet/);
 assert.ok(h.calls.includes('go:home'));
});
test('a returning user goes home after account lookup finishes',async()=>{
 const h=harness();
 h.bridge.actions.connectBrowser=async()=>{Object.assign(h.bridge.state,{isConnected:true,isCorrectChain:true,isAccountStateLoading:true,address:'0x1111111111111111111111111111111111111111'});};
 h.context.openOnboardingModal();
 await h.node('qsConnBrowser').onclick();
 assert.equal(h.open,false);
 Object.assign(h.bridge.state,{isAccountStateLoading:false,isAccountDeployed:true,mustCreate:false,smartAccountAddress:'0x2222222222222222222222222222222222222222'});
 h.events['qs:bridge-update']();
 assert.ok(h.calls.includes('go:home'));
 assert.doesNotMatch(h.html,/Your smart account/);
 assert.doesNotMatch(h.html,/Check your wallet/);
});
function callsFor(h){return h.calls;}
test('errors from a provider dialog are visible after the prototype modal closes',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,hasLocalEncryptedWots:true});h.bridge.actions.downloadBackup=async()=>{throw Error('No matching backup keys on this browser');};await h.context.backupAction('downloadBackup');assert.ok(h.open);assert.match(h.html,/No matching backup keys/);assert.match(h.html,/Request needs attention/);
});
test('Download backup without a local vault explains W-OTS+ instead of failing',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,hasLocalEncryptedWots:false,activeValidator:'ecdsa'});
 h.context.backupAction('downloadBackup');
 assert.match(h.html,/No local vault yet/);
 assert.match(h.html,/W-OTS\+/);
 assert.equal(h.calls.length,0);
 h.node('qsBackupProtect').onclick();
 assert.deepEqual(h.calls,['go:security']);
});
test('Security before connect does not offer Choose or Download backup',()=>{
 const h=harness();h.context.route='security';h.context.enhancedLiveView();
 assert.doesNotMatch(h.node('engineCard').innerHTML,/>Choose</);
 assert.doesNotMatch(h.node('backupCard').innerHTML,/id="qsBackup"/);
 assert.match(h.node('engineCard').innerHTML,/Connect wallet/);
 assert.match(h.node('backupCard').innerHTML,/Setup needed|Connect before|Connect wallet/);
 assert.match(h.node('keysCard').innerHTML,/W-OTS\+/);
 assert.doesNotMatch(h.node('keysCard').innerHTML,/of 16/);
});
test('ECDSA Security explains one-time keys instead of a spent 16-key batch',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeValidator:'ecdsa',validatorLabel:'ECDSA',isPq:false});
 const meter={innerHTML:'<div class="sh-num"><b>0</b><span>of 16 left</span></div><button id="reseedBtn">Refresh signing keys</button>'};
 const orig=h.context.$;
 h.context.$=selector=>selector==='.sh-meter'?meter:orig(selector);
 h.context.route='security';h.context.enhancedLiveView();
 assert.match(meter.innerHTML,/W-OTS\+/);
 assert.doesNotMatch(meter.innerHTML,/of 16 left/);
 assert.match(h.node('keysCard').innerHTML,/does not consume/);
});
test('Open Activity is wired after the notifications dialog opens',()=>{
 const h=harness();
 const bell={onclick:null};
 const orig=h.context.$;
 h.context.$=selector=>selector==='.top [title="Notifications"]'?bell:orig(selector);
 h.context.enhancedLiveView();
 bell.onclick();
 assert.match(h.html,/Open Activity/);
 h.node('qsUpdatesActivity').onclick();
 assert.deepEqual(h.calls,['go:activity']);
 assert.equal(h.open,false);
});
function swapTradeMock(values={}){
 const els={};
 const node=(id,extra={})=>els[id]||(els[id]={id,value:extra.value??'',placeholder:'',textContent:'',innerHTML:'',classList:{add(){},remove(){},contains(){return false;}},querySelector(){return null;},...extra});
 const trade={
  els,
  __qsQuoteBound:false,
  querySelector(sel){
   if(sel==='.chart-card')return {querySelector(inner){return inner==='h3'?node('swapPair',{textContent:'QMS / USDC'}):inner==='p.note'?node('swapNote',{dataset:{},textContent:'old'}):null;},insertAdjacentHTML(){},querySelectorAll(){return [];}};
   if(sel&&sel.startsWith('#'))return node(sel.slice(1));
   return null;
  },
  querySelectorAll(sel){
   if(sel==='.act-item')return trade.recentRows||[];
   return sel.includes('drow')||sel.includes('.d')?[
   {querySelector(k){return k==='span'?{textContent:'Slippage'}:k==='b'?node('slippageVal',{textContent:'0.5%'}):null;}},
   {querySelector(k){return k==='span'?{textContent:'Route'}:k==='b'?node('routeVal',{textContent:'QWAP'}):null;}}
  ]:[];},
  addEventListener(ev,fn){trade.listeners=trade.listeners||{};trade.listeners[ev]=(trade.listeners[ev]||0)+1;trade.handlers=trade.handlers||{};trade.handlers[ev]=fn;},
 };
 node('swapAmt',{value:values.amt??'0.1'});
 node('swapOut',{value:'',placeholder:'Live quote'});
 node('rateTxt',{textContent:'Live quote at review'});
 node('minTxt',{textContent:'Live quote at review'});
 node('impactTxt',{textContent:'Shown at review'});
 node('swapUsdOut',{textContent:'≈ $0.00'});
 node('swapUsdIn',{textContent:'≈ $0.00'});
 node('swapLive',{textContent:'Review to see live, exact balance changes.'});
 node('swapErr',{textContent:''});
 node('swapMax',{onclick:null});
 node('reviewSwap',{textContent:'Review swap',onclick:()=>{}});
 node('swapFrom',{innerHTML:'<b>QMS</b>',querySelector(sel){return sel==='b'?{textContent:String(this.innerHTML).match(/<b>([^<]*)/)?.[1]||''}:sel==='.tlogo'?{className:'tlogo'}:null;}});
 node('swapTo',{innerHTML:'<b>USDC</b>',querySelector(sel){return sel==='b'?{textContent:String(this.innerHTML).match(/<b>([^<]*)/)?.[1]||''}:sel==='.tlogo'?{className:'tlogo'}:null;}});
 node('swapPair',{textContent:'QMS / USDC'});
 return trade;
}
function liveSwapHarness(state={}){
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x2222222222222222222222222222222222222222',address:'0x1111111111111111111111111111111111111111',activeChainId:19480,...state});
 h.context.TOKENS={QMS:{sym:'QMS',bal:0.5,dec:4,price:0},USDC:{sym:'USDC',bal:0,dec:6,price:1},USDT:{sym:'USDT',bal:0,dec:6,price:1}};
 h.context.swapState={from:'QMS',to:'USDC',amt:'0.1'};
 const trade=swapTradeMock({amt:'0.1'});
 h.trade=trade;
 const orig=h.context.$;
 h.context.$=selector=>selector==='#exact-trade-root'?{shadowRoot:trade}:orig(selector);
 h.context.document={querySelector:()=>null,querySelectorAll:()=>[]};
 return h;
}
test('swap motion follows pair changes once and never invokes wallet actions',()=>{
 const h=liveSwapHarness(),attrs=new Map();
 h.trade.host={setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)};
 h.context.bindSwapPresentationMotion(h.trade);
 assert.equal(attrs.has('data-swap-motion'),false);
 h.context.swapState={from:'USDC',to:'QMS',amt:'0.1'};
 h.context.bindSwapPresentationMotion(h.trade);
 assert.equal(attrs.get('data-swap-motion'),'flip');
 h.trade.handlers.animationend({animationName:'qsSwapReceiveIn'});
 assert.equal(attrs.has('data-swap-motion'),false);
 h.context.bindSwapPresentationMotion(h.trade);
 assert.equal(attrs.has('data-swap-motion'),false);
 assert.equal(h.trade.listeners.animationend,1);
 h.context.swapState={from:'USDT',to:'QMS',amt:'0.1'};
 h.context.bindSwapPresentationMotion(h.trade);
 assert.equal(attrs.get('data-swap-motion'),'pair');
 assert.deepEqual(h.calls,[]);
});
test('swap market uses real history, preserves stable renders, and discards a late pair response',async()=>{
 const h=liveSwapHarness();h.trade.host={isConnected:true};h.context.route='swap';let resolveOld,calls=0;
 h.bridge.actions.loadAssetChart=(sym,range,{signal})=>{calls++;assert.equal(range,'1W');if(sym==='QMS')return new Promise(r=>{resolveOld=r;});return Promise.resolve({points:[{time:1000,price:1},{time:2000,price:1.1}],sampled:true,asOf:2000});};
 h.context.window.__QS_SWAP_MARKET_RANGE__='1W';h.context.bindSwapMarketHistory(h.trade);h.context.bindSwapMarketHistory(h.trade);await Promise.resolve();assert.equal(calls,1);
 h.context.swapState.from='USDT';h.context.bindSwapMarketHistory(h.trade);await new Promise(r=>setImmediate(r));
 assert.match(h.trade.els.swapChart.innerHTML,/USDT price history/);assert.match(h.trade.els.swapMarketSource.textContent,/Sampled pool history/);assert.match(h.trade.els.swapMarketPrice.textContent,/1\.1/);
 const markup=h.trade.els.swapChart.innerHTML;resolveOld({points:[{time:1000,price:99}]});await new Promise(r=>setImmediate(r));assert.equal(h.trade.els.swapChart.innerHTML,markup);assert.equal(calls,2);
 h.context.bindSwapMarketHistory(h.trade);await Promise.resolve();assert.equal(calls,2);h.context.cancelSwapMarketHistory();
});
test('swap market errors never draw a placeholder curve and retry calls the loader',async()=>{
 const h=liveSwapHarness();h.trade.host={isConnected:true};h.context.route='swap';h.context.window.__QS_SWAP_MARKET_RANGE__='1D';let calls=0;
 h.bridge.actions.loadAssetChart=async()=>{calls++;throw Error('RPC unavailable');};h.context.bindSwapMarketHistory(h.trade);await new Promise(r=>setImmediate(r));
 assert.match(h.trade.els.swapChart.innerHTML,/History unavailable/);assert.doesNotMatch(h.trade.els.swapChart.innerHTML,/<svg|<path/);assert.equal(h.trade.els.swapMarketPrice.textContent,'—');
 h.trade.els.swapChartRetry.onclick();await new Promise(r=>setImmediate(r));assert.equal(calls,2);
});
test('current reserve price appears while the historical chart is still pending',async()=>{
 const h=liveSwapHarness();h.trade.host={isConnected:true};h.context.route='swap';h.context.window.__QS_SWAP_MARKET_RANGE__='1D';let finish;
 h.bridge.actions.loadAssetChart=()=>new Promise(r=>finish=r);h.bridge.actions.loadAssetSpot=async()=>({price:.6,asOf:5000});h.context.bindSwapMarketHistory(h.trade);await new Promise(r=>setImmediate(r));
 assert.match(h.trade.els.swapMarketPrice.textContent,/0\.6/);assert.match(h.trade.els.swapMarketFreshness.textContent,/Pool reserves/);assert.match(h.trade.els.swapChart.innerHTML,/Loading on-chain history/);
 finish({points:[{time:1000,price:.4},{time:2000,price:.5}],asOf:2000});await new Promise(r=>setImmediate(r));assert.match(h.trade.els.swapMarketPrice.textContent,/0\.6/);assert.equal(h.trade.els.swapMarketChange.textContent,'+50.00%');
});
test('portfolio refresh waits for actual reads and ignores completion after an account switch',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x'+'22'.repeat(20),address:'0x'+'11'.repeat(20),activeChainId:19480});
 const b=h.node('qsRefreshPortfolio'),note=h.node('qsPortfolioEstimate');let finish,calls=0;h.bridge.actions.refreshPortfolio=()=>{calls++;return new Promise(r=>finish=r);};
 h.context.bindHomePortfolio();const pending=b.onclick();assert.equal(b.disabled,true);assert.match(note.textContent,/Refreshing/);await b.onclick();assert.equal(calls,1);finish({partial:false});await pending;assert.equal(b.disabled,false);assert.match(note.textContent,/Updated just now/);
 const next=b.onclick();h.bridge.state.smartAccountAddress='0x'+'33'.repeat(20);h.context.bindHomePortfolio();const text=note.textContent;finish({partial:false});await next;assert.equal(note.textContent,text);
});

test('background balance polling never owns the manual refresh spinner',async()=>{
 const h=harness({isConnected:true,isAccountDeployed:true,tokenBalancesLoading:true});
 const button=h.node('qsRefreshPortfolio');h.node('qsPortfolioEstimate');
 h.context.bindHomePortfolio();assert.equal(button.getAttribute('aria-busy'),'false');assert.equal(button.disabled,false);
 let finish;h.bridge.actions.refreshPortfolio=()=>new Promise(resolve=>{finish=resolve;});
 const pending=button.onclick();assert.equal(button.getAttribute('aria-busy'),'true');assert.equal(button.disabled,true);
 h.context.bindHomePortfolio();assert.equal(button.getAttribute('aria-busy'),'true');
 finish({partial:false});await pending;
 assert.equal(button.getAttribute('aria-busy'),'false');assert.equal(button.disabled,false);
 h.bridge.state.tokenBalancesLoading=false;h.context.bindHomePortfolio();
 h.bridge.state.tokenBalancesLoading=true;h.context.bindHomePortfolio();assert.equal(button.getAttribute('aria-busy'),'false');
});

test('a stalled manual refresh releases its spinner and ignores late completion',async()=>{
 const h=harness({isConnected:true,isAccountDeployed:true}),button=h.node('qsRefreshPortfolio'),note=h.node('qsPortfolioEstimate');let finish;
 h.bridge.actions.refreshPortfolio=()=>new Promise(resolve=>{finish=resolve;});h.context.bindHomePortfolio();
 const pending=button.onclick();h.flushTimeouts();await pending;
 assert.equal(button.getAttribute('aria-busy'),'false');assert.equal(button.disabled,false);assert.match(note.textContent,/Refresh failed/);
 const text=note.textContent;finish({partial:false});await new Promise(resolve=>setImmediate(resolve));assert.equal(note.textContent,text);
});
test('account preparation patches progress without replacing the spinner node',()=>{
 const h=harness(),job={controller:new AbortController()};h.context.testJob=job;vm.runInContext('newAccountPreparation=testJob',h.context);
 h.context.paintNewAccountPreparation(job,'discovery',{total:100,percent:30});const spinner=h.node('qsPreparationMark'),shell=h.html;
 h.context.paintNewAccountPreparation(job,'discovery',{total:100,percent:39});assert.equal(h.node('qsPreparationMark'),spinner);assert.equal(h.html,shell);assert.equal(h.node('qsPreparationPercent').textContent,'39% checked');
 h.context.paintNewAccountPreparation(job,'keygen');assert.equal(h.node('qsPreparationMark'),spinner);assert.equal(h.node('qsPreparationTitle').textContent,'Creating your private key batch');assert.equal(h.node('qsPreparationProgress').hidden,true);
});
test('balance projections preserve base-unit precision and refresh when live balances change',()=>{
 const h=liveSwapHarness({tokens:{QMS:{sym:'QMS',decimals:18,balanceWei:1000000000000000001n},USDC:{sym:'USDC',decimals:6,balanceWei:999999n}}});
 const q={amountInWei:1000000000000000000n,amountOutMin:123456n,outNum:.124,minOutNum:.123456,rate:.124};h.context.route='swap';h.context.swapState.amt='1';h.context.paintLiveSwapQuoteUi(h.trade,'ok',q);
 assert.match(h.trade.els.swapLive.innerHTML,/&lt;0\.000001|<0\.000001/);assert.match(h.trade.els.swapLive.innerHTML,/1\.123455/);assert.match(h.trade.els.swapLive.innerHTML,/\+0\.123456/);
 h.bridge.state.tokens.USDC.balanceWei=2000000n;h.context.refreshSwapProjection(h.trade);assert.match(h.trade.els.swapLive.innerHTML,/2\.123456/);
 h.context.swapState.amt='2';const old=h.trade.els.swapLive.innerHTML;h.context.refreshSwapProjection(h.trade);assert.equal(h.trade.els.swapLive.innerHTML,old);
});
test('invalid custom slippage never reaches the quote provider',async()=>{
 const h=liveSwapHarness();h.context.route='swap';h.context.swapState.slippageInvalid=true;let calls=0;h.bridge.actions.quoteSwap=async()=>{calls++;};await h.context.fetchLiveSwapQuote();assert.equal(calls,0);assert.match(h.trade.els.swapErr.textContent,/slippage/);
});
test('swap quote labels bind a single input listener',()=>{
 const h=liveSwapHarness();
 h.context.route='swap';
 h.context.enhancedLiveView();
 h.context.enhancedLiveView();
 assert.equal(h.trade.listeners.input,1);
 assert.equal(h.trade.listeners.change,1);
});
async function settleQuote(h){
 h.flushTimeouts();
 for(let i=0;i<12;i++)await Promise.resolve();
}
test('live swap paints a QWAP quote into receive amount, rate, min, and balance preview',async()=>{
 const h=liveSwapHarness();
 h.bridge.actions.quoteSwap=async({fromSym,toSym,amountStr,slippageBps})=>{
  assert.equal(fromSym,'QMS');assert.equal(toSym,'USDC');assert.equal(amountStr,'0.1');assert.equal(slippageBps,100);
  return {outNum:0.049,minOutNum:0.04851,rate:0.49,priceImpact:0.12,mode:'swap'};
 };
 h.context.route='swap';
 h.context.enhancedLiveView();
 assert.equal(h.trade.els.swapOut.placeholder,'…');
 assert.equal(h.trade.els.swapQuoteState.textContent,'Finding your quote');
 await settleQuote(h);
 assert.equal(h.trade.els.swapOut.value,'0.049');
 assert.match(h.trade.els.rateTxt.textContent,/1 QMS = 0\.49 USDC/);
 assert.match(h.trade.els.minTxt.textContent,/0\.04851 USDC/);
 assert.equal(h.trade.els.impactTxt.textContent,'0.12%');
 assert.match(h.trade.els.swapLive.innerHTML,/0\.04851/);
 assert.match(h.trade.els.swapLive.innerHTML,/USDC/);
 assert.equal(h.trade.els.swapErr.textContent,'');
 assert.equal(h.trade.els.swapQuoteState.textContent,'Quote ready · review before signing');
});
test('empty swap amount clears the live quote instead of calling QWAP',async()=>{
 const h=liveSwapHarness();
 h.context.swapState.amt='';
 h.trade.els.swapAmt.value='';
 let quoted=0;
 h.bridge.actions.quoteSwap=async()=>{quoted++;return {outNum:1,minOutNum:1,rate:1,mode:'swap'};};
 h.context.route='swap';
 h.context.enhancedLiveView();
 await settleQuote(h);
 assert.equal(quoted,0);
 assert.equal(h.trade.els.swapOut.value,'');
 assert.equal(h.trade.els.rateTxt.textContent,'—');
 assert.match(h.trade.els.swapLive.textContent,/Choose an amount/);
 assert.equal(h.trade.els.swapQuoteState.textContent,'Enter an amount to get a quote');
});
test('a late live swap quote is discarded after the amount changes',async()=>{
 const h=liveSwapHarness();
 let resolveFirst;
 h.bridge.actions.quoteSwap=({amountStr})=>{
  if(amountStr==='0.1')return new Promise(r=>resolveFirst=r);
  return Promise.resolve({outNum:0.098,minOutNum:0.097,rate:0.49,priceImpact:0.2,mode:'swap'});
 };
 h.context.route='swap';
 h.context.enhancedLiveView();
 h.flushTimeouts();
 await Promise.resolve();
 h.context.swapState.amt='0.2';
 h.trade.els.swapAmt.value='0.2';
 h.context.scheduleLiveSwapQuote();
 h.flushTimeouts();
 resolveFirst({outNum:9.9,minOutNum:9.8,rate:99,priceImpact:1,mode:'swap'});
 await settleQuote(h);
 assert.equal(h.trade.els.swapOut.value,'0.098');
 assert.doesNotMatch(h.trade.els.swapOut.value,/9\.9/);
});
test('live swap review ignores prototype demo balances and opens a live quote review',async()=>{
 const h=liveSwapHarness();
 h.context.TOKENS.QMS.bal=0;
 h.bridge.state.tokens={QMS:{sym:'QMS',balanceWei:500000000000000000n,decimals:18}};
 let reviewed=null;
 h.bridge.actions.prepareReview=async input=>{reviewed=input;return {kind:'swap',quote:{priceImpact:0.1,slippageBps:100},quotedOutExact:'0.049',quotedMinExact:'0.048',amtOut:0.049,to:'USDC',changes:[],createdAt:Date.now()};};
 h.context.route='swap';
 h.context.enhancedLiveView();
 await h.trade.els.reviewSwap.onclick();
 assert.equal(reviewed.kind,'swap');
 assert.equal(reviewed.from,'QMS');
 assert.equal(reviewed.to,'USDC');
 assert.match(h.html,/Minimum received|Expected output|0\.049/);
 assert.equal(h.calls.length,0);
});
test('live wrap and unwrap reviews keep their own titles',()=>{
 const h=liveSwapHarness();
 h.context.TOKENS.WQMS={sym:'WQMS',bal:0,dec:4,price:0};
 h.context.swapState={from:'QMS',to:'WQMS',amt:'0.1'};
 h.trade.els.swapAmt.value='0.1';
 h.context.route='swap';
 h.context.enhancedLiveView();
 assert.equal(h.trade.els.reviewSwap.textContent,'Wrap QMS');
 h.context.swapState={from:'WQMS',to:'QMS',amt:'0.1'};
 h.context.enhancedLiveView();
 assert.equal(h.trade.els.reviewSwap.textContent,'Unwrap WQMS');
});
test('disconnected swap review opens onboarding instead of a prototype balance error',()=>{
 const h=liveSwapHarness({isConnected:false,isAccountDeployed:false});
 h.context.openOnboardingModal=()=>h.calls.push('onboard');
 h.context.route='swap';
 h.context.enhancedLiveView();
 h.trade.els.reviewSwap.onclick();
 assert.deepEqual(h.calls,['onboard']);
 assert.match(h.trade.els.reviewSwap.textContent,/Connect wallet/);
});
test('live send review ignores prototype demo balances',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x2222222222222222222222222222222222222222',address:'0x1111111111111111111111111111111111111111',validatorLabel:'ECDSA'});
 h.context.TOKENS={QMS:{sym:'QMS',bal:0,dec:4,price:0}};
 h.context.sendState={to:'0x3333333333333333333333333333333333333333',amt:'0.1',sym:'QMS'};
 h.context.route='send';
 h.node('toInput').value='0x3333333333333333333333333333333333333333';
 h.node('amtInput').value='0.1';
 h.node('reviewSend');h.node('maxBtn');h.node('pasteBtn');h.node('amtErr');h.node('toErr');h.node('toWrap');
 let reviewed=null;
 h.bridge.actions.prepareReview=async input=>{reviewed=input;return {kind:'send',...input,changes:[{sym:'QMS',amount:input.exactAmount,before:'0.5',after:'0.4',outgoing:true}],createdAt:Date.now()};};
 h.context.enhancedLiveView();
 await h.node('reviewSend').onclick();
 assert.equal(reviewed.kind,'send');
 assert.equal(reviewed.to,'0x3333333333333333333333333333333333333333');
 assert.equal(reviewed.exactAmount,'0.1');
 assert.match(h.html,/0\.4/);
});
test('live swap Max uses the gas-reserve maximum, not the prototype demo balance',()=>{
 const h=liveSwapHarness();
 h.context.TOKENS.QMS.bal=0;
 h.bridge.actions.maxAmount=sym=>{assert.equal(sym,'QMS');return '0.4996';};
 h.context.route='swap';
 h.context.enhancedLiveView();
 h.trade.els.swapMax.onclick();
 assert.equal(h.trade.els.swapAmt.value,'0.4996');
 assert.equal(h.context.swapState.amt,'0.4996');
});
test('live swap quote errors stay on the form and never look like a filled receive amount',async()=>{
 const h=liveSwapHarness();
 h.bridge.actions.quoteSwap=async()=>{throw Error('No liquidity route is available. Try another pair or a smaller amount.');};
 h.bridge.actions.humanizeError=e=>e.message||String(e);
 h.context.route='swap';
 h.context.enhancedLiveView();
 await settleQuote(h);
 assert.equal(h.trade.els.swapOut.value,'');
 assert.equal(h.trade.els.swapOut.placeholder,'—');
 assert.match(h.trade.els.swapErr.textContent,/No liquidity/);
 assert.match(h.trade.els.rateTxt.textContent,/Quote unavailable/);
});
test('generated wallet CSS starts with .qs-next-step and has no leading BOM',()=>{
 const html=fs.readFileSync(new URL('../../wallet.html',import.meta.url),'utf8');
 const injected=html.indexOf('<style>.qs-next-step');
 assert.ok(injected>=0);
 assert.equal(html.includes('\uFEFF.qs-next-step'),false);
});
test('live Activity empty state uses a next-step button instead of a dead end',()=>{
 const h=harness();h.context.route='activity';h.node('actList');h.context.enhancedLiveView();
 assert.match(h.node('actList').innerHTML,/Connect wallet/);
 assert.doesNotMatch(h.node('actList').innerHTML,/Nothing here yet/);
});
test('home recent empty state uses the same next-step empty copy',()=>{
 const h=harness();
 const list=h.node('homeActList');
 h.context.$=selector=>selector==='.recent .act-list'?list:selector.startsWith('#')?h.nodes.get(selector.slice(1))||null:null;
 h.context.route='home';h.context.enhancedLiveView();
 assert.match(list.innerHTML,/Connect wallet/);
 assert.doesNotMatch(list.innerHTML,/Nothing here yet/);
});
test('disconnected home does not keep the demo price caption',()=>{
 const h=harness();
 const cap={textContent:'6 assets · demo prices'};
 const orig=h.context.$;
 h.context.$=selector=>selector==='.tokens>.h-row .sub'||selector==='.tokens .h-row .sub'?cap:orig(selector);
 h.context.route='home';h.context.enhancedLiveView();
 assert.match(cap.textContent,/QMS Testnet/);
 assert.doesNotMatch(cap.textContent,/demo prices/);
});
test('swap review shows minimum received, slippage, and quote expiry before signing',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x2222222222222222222222222222222222222222',validatorLabel:'ECDSA'});
 h.bridge.actions.prepareReview=async()=>({kind:'swap',quote:{priceImpact:0.4,slippageBps:100},quotedOutExact:'10',quotedMinExact:'9.9',amtOut:10,to:'USDC',changes:[{sym:'QMS',amount:'1',before:'2',after:'1',outgoing:true},{sym:'USDC',amount:'9.9',before:'0',after:'9.9',outgoing:false}],createdAt:Date.now()});
 await h.context.openPreview({kind:'swap',title:'Review swap',from:'QMS',to:'USDC'});
 assert.match(h.html,/Minimum received/);
 assert.match(h.html,/9\.9 USDC/);
 assert.match(h.html,/Max slippage/);
 assert.match(h.html,/30 seconds/);
 assert.equal(h.calls.length,0);
});
test('a late swap quote is discarded after disconnect',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'acct-a',address:'owner-a',activeChainId:19480,validatorLabel:'ECDSA'});
 let resolveQuote;
 h.bridge.actions.prepareReview=()=>new Promise(r=>resolveQuote=r);
 const first=h.context.openPreview({kind:'swap',title:'Review swap',from:'QMS',to:'USDC'});
 await Promise.resolve();
 h.events['qs:bridge-update']();
 Object.assign(h.bridge.state,{isConnected:false,smartAccountAddress:'',address:''});
 h.events['qs:bridge-update']();
 resolveQuote({kind:'swap',quote:{priceImpact:1.2,slippageBps:100},quotedOutExact:'9.9',quotedMinExact:'9.8',amtOut:9.9,to:'USDC',changes:[{sym:'QMS',amount:'1',before:'2',after:'1',outgoing:true}],createdAt:Date.now()});
 await first;
 assert.doesNotMatch(h.html,/9\.9/);
 assert.doesNotMatch(h.html,/Expected output/);
});
test('a late swap quote cannot replace the review after the wallet changes',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'acct-a',address:'owner-a',activeChainId:19480,validatorLabel:'ECDSA'});
 let resolveQuote;
 h.bridge.actions.prepareReview=()=>new Promise(r=>resolveQuote=r);
 const first=h.context.openPreview({kind:'swap',title:'Review swap',from:'QMS',to:'USDC'});
 await Promise.resolve();
 h.events['qs:bridge-update']();
 Object.assign(h.bridge.state,{smartAccountAddress:'acct-b',address:'owner-b'});
 h.events['qs:bridge-update']();
 resolveQuote({kind:'swap',quote:{priceImpact:1.2},quotedOutExact:'9.9',amtOut:9.9,changes:[{sym:'QMS',amount:'1',before:'2',after:'1',outgoing:true},{sym:'USDC',amount:'9.9',before:'0',after:'9.9',outgoing:false}],createdAt:Date.now()});
 await first;
 assert.doesNotMatch(h.html,/9\.9/);
 assert.doesNotMatch(h.html,/Expected output/);
});
test('repeated confirmation while a request is running submits only once',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});let complete,count=0;
 h.context.pending={kind:'send'};h.bridge.actions.submitReview=()=>{count++;return new Promise(resolve=>complete=resolve);};const first=h.context.runSigning();await h.context.runSigning();assert.equal(count,1);complete({txHash:'0x123'});await first;assert.match(h.html,/Transfer confirmed/);
});
test('Ethereum Mainnet is treated as the wrong network',()=>{
 const h=harness({isConnected:true,isCorrectChain:false,walletChainId:1,walletChainName:'Ethereum Mainnet'});
 h.context.openOnboardingModal();
 assert.match(h.html,/Switch to QMS Testnet/);
 assert.match(h.html,/Ethereum Mainnet/);
 assert.ok(h.nodes.has('qsSwitchQms'));
});
test('Base Sepolia and Arbitrum Sepolia stay coming soon and require QMS',()=>{
 for (const [id,name] of [[84532,'Base Sepolia'],[421614,'Arbitrum Sepolia']]) {
  const h=harness({isConnected:true,isCorrectChain:false,walletChainId:id,walletChainName:name});
  h.context.openOnboardingModal();
  assert.match(h.html,/Switch to QMS Testnet/);
  assert.match(h.html,new RegExp(name));
  assert.match(h.html,/not enabled/);
 }
});
test('WalletConnect waiting offers cancel and retry back to the list',async()=>{
 const h=harness();
 let resolveWc;
 h.bridge.actions.connectWalletConnect=()=>new Promise(r=>{resolveWc=r;});
 h.context.openOnboardingModal();
 const wait=h.node('qsConnWC').onclick();
 await Promise.resolve();
 assert.match(h.html,/WalletConnect QR/);
 assert.ok(h.nodes.has('qsConnectCancel'));
 assert.ok(h.nodes.has('qsConnectRetry'));
 h.node('qsConnectCancel').onclick();
 assert.match(h.html,/Connect a mobile wallet/);
 assert.ok(h.calls.includes('cancel'));
 resolveWc();
 await wait;
});
test('native Send lists active spending keys',()=>{
 const key={keyAddress:'0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',active:true,hasPrivateKey:true,validAfter:0,validUntil:4102444800,maxPerTx:'10000000000000000',maxTotal:'50000000000000000',spent:'0'};
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,sessionKeysSupported:true,sessionKeys:[key],nativeSymbol:'QMS'});
 h.context.route='send';
 h.node('view');h.node('pasteBtn');h.node('maxBtn');h.node('amtInput');
 h.context.enhancedLiveView();
 assert.ok(h.nodes.has('qsSessionKey'));
 assert.match(h.node('amtInput').innerHTML,/Spending key/);
});
test('paymaster settings show allowlist and sponsorship caps',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,isPaymasterSponsored:true,paymasterDeposit:'0.01 QMS',sponsorSendsEnabled:true,paymasterPolicy:{allowlisted:true,sponsorAll:false,sponsorFactoryAccounts:false,maxOpCost:'0.001',maxCostPerAccount:'0.002',maxOpsPerAccount:'10',maxSponsoredGas:'1200000',accountOps:'1',accountSpent:'0.0001',symbol:'QMS'}});
 h.context.openPaymaster();
 assert.match(h.html,/Allowlisted/);
 assert.match(h.html,/Max cost per UserOp/);
 assert.match(h.html,/Max sponsored gas/);
 assert.match(h.html,/0\.001/);
});
test('message signing is EIP-191 and verifies the returned signature',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});
 h.context.openMessageSign();
 assert.match(h.html,/EIP-191/);
 assert.match(h.html,/Signing does not send a transaction/);
 assert.ok(h.nodes.has('qsMsgSign'));
 assert.ok(h.nodes.has('qsMsgVerify'));
});
test('recovery details include root, epoch, used leaves, and overwrite protection',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,recoveryState:{supported:true,configured:true,recoveryRoot:'0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',recoveryEpoch:2,usedCount:1,remainingCount:15,usedLeaves:[true,false]}});
 h.context.openRecovery();
 assert.match(h.html,/Configured/);
 assert.match(h.html,/Epoch/);
 assert.match(h.html,/Used leaves/);
 assert.match(h.html,/never overwrites/);
});
test('home paints compact migrate and faucet notice cards',()=>{
 const migrate=harness({ready:true,isConnected:true,isCorrectChain:true,isAccountDeployed:true,needsMigration:true,legacyAccountAddress:'0xold',legacyAccountBalance:'1.25 QMS',tokens:{QMS:{bal:4}}});
 migrate.node('view');
 migrate.context.route='home';
 migrate.context.enhancedLiveView();
 const migrateHtml=migrate.node('view').innerHTML;
 assert.match(migrateHtml,/qs-notice-stack/);
 assert.match(migrateHtml,/qs-notice-ic/);
 assert.match(migrateHtml,/Funds on a previous account/);
 assert.match(migrateHtml,/1\.25 QMS/);
 assert.match(migrateHtml,/Move funds/);
 assert.doesNotMatch(migrateHtml,/factory/i);
 assert.doesNotMatch(migrateHtml,/Get testnet QMS/);
 assert.ok(migrate.nodes.has('qsMigrateOpen'));
 migrate.context.enhancedLiveView();
 assert.equal(migrate.node('view').innerHTML.split('qsMigrateBanner').length-1,1);
 migrate.node('qsNoticeStack').remove();
 migrate.context.enhancedLiveView();
 assert.match(migrate.node('view').innerHTML,/qsMigrateBanner/);
 const faucet=harness({ready:true,isConnected:true,isCorrectChain:true,isAccountDeployed:true,tokens:{QMS:{bal:0}}});
 faucet.node('view');
 faucet.context.route='home';
 faucet.context.enhancedLiveView();
 const faucetHtml=faucet.node('view').innerHTML;
 assert.match(faucetHtml,/Get testnet QMS/);
 assert.match(faucetHtml,/Open faucet/);
 assert.match(faucetHtml,/Receive address/);
 assert.doesNotMatch(faucetHtml,/factory/i);
 assert.ok(faucet.nodes.has('qsFaucet'));
 assert.ok(faucet.nodes.has('qsNextAction'));
 faucet.node('qsNextAction').onclick();
 assert.ok(faucet.calls.includes('receive'));
});
test('notice painter accepts a view without dataset',()=>{
 const h=harness({ready:true,isConnected:true,isCorrectChain:true,isAccountDeployed:true,tokens:{QMS:{bal:0}}});
 const view=h.node('view');
 delete view.dataset;
 h.context.route='home';
 assert.doesNotThrow(()=>h.context.enhancedLiveView());
 assert.match(h.node('view').innerHTML,/Get testnet QMS/);
});
test('new users can step through the intro and skip to account creation',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,address:'0x1111111111111111111111111111111111111111',factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});
 h.context.openOnboardingModal();
 assert.match(h.html,/Welcome to QuantumSafe/);
 h.node('qsIntroNext').onclick();
 assert.match(h.html,/How the wallet works/);
 h.node('qsIntroBack').onclick();
 assert.match(h.html,/Welcome to QuantumSafe/);
 h.node('qsIntroSkip').onclick();
 assert.match(h.html,/Create your smart account/);
 assert.match(h.html,/Paid by/);
 assert.doesNotMatch(h.html,/Setup fee/);
 assert.doesNotMatch(h.html,/Your owner wallet pays the setup fee/);
});
test('intro screen 3 uses one Example preview label',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,address:'0x1111111111111111111111111111111111111111',factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});
 h.context.openOnboardingModal();
 h.node('qsIntroNext').onclick();
 h.node('qsIntroNext').onclick();
 assert.match(h.html,/What you can do/);
 assert.match(h.html,/Batch send/);
 assert.match(h.html,/Example preview/);
 assert.equal((h.html.match(/Example preview/g)||[]).length,1);
 assert.doesNotMatch(h.html,/Example amount/);
 assert.doesNotMatch(h.html,/qs-ex-tag/);
});
test('account creation paints approval, submitted, then created',async()=>{
 const owner='0x1111111111111111111111111111111111111111';
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,address:owner,factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});
 h.bridge.helpers.markWelcomeIntroSeen(owner);
 let release;
 h.bridge.actions.deployAccount=async(opts)=>{
  opts?.onStage?.('approval');
  await new Promise(r=>{release=r;});
  opts?.onStage?.('submitted',{txHash:'0xabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabca'});
  Object.assign(h.bridge.state,{isAccountDeployed:true,mustCreate:false,smartAccountAddress:'0x2222222222222222222222222222222222222222'});
  opts?.onStage?.('created',{txHash:'0xabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabca'});
  h.calls.push('deploy');
  return {txHash:'0xabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabca',accountAddress:'0x2222222222222222222222222222222222222222'};
 };
 h.context.openOnboardingModal('create');
 const pending=h.node('qsDeployBtn').onclick();
 await Promise.resolve();
 assert.match(h.html,/Waiting for approval in the wallet/);
 release();
 await pending;
 assert.match(h.html,/Your account is ready/);
 assert.match(h.html,/QMS Scan/);
});
test('a pending create resumes without a second confirmation click',async()=>{
 const owner='0x1111111111111111111111111111111111111111';
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,address:owner,factoryPredictedAddress:'0x2222222222222222222222222222222222222222',pendingCreate:{hash:'0x'+'ab'.repeat(32)}});
 h.bridge.helpers.markWelcomeIntroSeen(owner);
 h.context.openOnboardingModal('create');
 await Promise.resolve();
 await Promise.resolve();
 assert.deepEqual(h.calls,['deploy']);
 assert.match(h.html,/Your account is ready/);
});
test('add funds after create can skip to Home',async()=>{
 const h=harness();
 h.context.openOnboardingModal();
 await h.node('qsConnBrowser').onclick();
 h.node('qsIntroSkip').onclick();
 await h.node('qsDeployBtn').onclick();
 assert.match(h.html,/qsSkipFunds[\s\S]*Add funds/);
 h.node('qsSkipFunds').onclick();
 assert.match(h.html,/Add funds/);
 assert.match(h.html,/qs-funds-qr/);
 h.node('qsFundsSkip').onclick();
 assert.ok(h.calls.includes('go:home'));
});
test('create Paid by shows the wallet name and labels the owner balance separately',()=>{
 const owner='0x1111111111111111111111111111111111111111';
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,address:owner,factoryPredictedAddress:'0x2222222222222222222222222222222222222222',ownerBalance:'0.0010 QMS'});
 h.bridge.helpers.markWelcomeIntroSeen(owner);
 h.bridge.helpers.readOwnerWalletMeta=()=>({id:'rabby',name:'Rabby Wallet',rdns:'io.rabby'});
 h.context.openOnboardingModal('create');
 assert.match(h.html,/<span>Paid by<\/span><b>Rabby Wallet<\/b>/);
 assert.doesNotMatch(h.html,/Rabby Wallet · 0\.0010 QMS/);
 assert.match(h.html,/<span>Wallet balance<\/span><b>0.0010 QMS<\/b>/);
});
test('remembered connected wallet is shown after reload instead of the first extension',()=>{
 const owner='0x1111111111111111111111111111111111111111';
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,address:owner,factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});
 h.bridge.actions.listInjectedWallets=()=>[{id:'metamask',name:'MetaMask',rdns:'io.metamask'},{id:'rabby',name:'Rabby Wallet',rdns:'io.rabby'}];
 h.bridge.helpers.readOwnerWalletMeta=()=>({id:'rabby',name:'Rabby Wallet',rdns:'io.rabby'});
 h.context.openOnboardingModal();
 assert.match(h.html,/Rabby Wallet/);
 assert.doesNotMatch(h.html,/MetaMask/);
 h.node('qsIntroSkip').onclick();
 assert.match(h.html,/Rabby Wallet/);
 assert.doesNotMatch(h.html,/MetaMask/);
});
test('unidentified connected wallet does not fall back to the first extension',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,address:'0x1111111111111111111111111111111111111111',factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});
 h.bridge.actions.listInjectedWallets=()=>[{id:'metamask',name:'MetaMask',rdns:'io.metamask'},{id:'rabby',name:'Rabby Wallet',rdns:'io.rabby'}];
 h.bridge.helpers.readOwnerWalletMeta=()=>null;
 h.context.openOnboardingModal();
 assert.match(h.html,/Connected wallet/);
 assert.doesNotMatch(h.html,/MetaMask/);
 assert.doesNotMatch(h.html,/Rabby Wallet/);
});
test('send confirmation uses staged progress before the success screen',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x2222222222222222222222222222222222222222'});
 h.context.pending={kind:'send'};
 let release;
 h.bridge.actions.submitReview=()=>new Promise(r=>{release=r;});
 const wait=h.context.runSigning();
 await Promise.resolve();
 assert.match(h.html,/Waiting for approval in the wallet/);
 release({txHash:'0x123'});
 await wait;
 assert.match(h.html,/Transfer confirmed/);
});
test('the same wallet updating does not reset the intro step',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,address:'0x1111111111111111111111111111111111111111',factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});
 h.context.openOnboardingModal();
 h.node('qsIntroNext').onclick();
 assert.match(h.html,/How the wallet works/);
 h.context.connectIntent=true;
 h.events['qs:bridge-update']();
 assert.match(h.html,/How the wallet works/);
 assert.doesNotMatch(h.html,/Welcome to QuantumSafe/);
});
test('Change owner wallet opens the picker and stays open after disconnect updates',async()=>{
 const owner='0x1111111111111111111111111111111111111111';
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,address:owner,factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});
 h.bridge.helpers.markWelcomeIntroSeen(owner);
 h.context.openOnboardingModal('create');
 assert.match(h.html,/Create your smart account/);
 h.events['qs:bridge-update']();
 let releaseDisconnect;
 h.bridge.actions.disconnect=()=>new Promise(r=>{releaseDisconnect=r;});
 const pending=h.node('qsChangeOwner').onclick();
 assert.match(h.html,/Your wallet starts here/);
 Object.assign(h.bridge.state,{isConnected:false});
 h.events['qs:bridge-update']();
 assert.match(h.html,/Your wallet starts here/);
 assert.equal(h.open,true);
 Object.assign(h.bridge.state,{isConnected:false,address:''});
 h.events['qs:bridge-update']();
 assert.match(h.html,/Your wallet starts here/);
 assert.equal(h.open,true);
 assert.ok(!h.calls.some(c=>String(c).includes('Wallet changed')));
 releaseDisconnect();
 await pending;
 h.events['qs:bridge-update']();
 assert.match(h.html,/Your wallet starts here/);
 assert.equal(h.open,true);
 assert.ok(h.nodes.has('qsConnBrowser'));
});
test('restore Change owner wallet also opens the picker',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});
 h.context.openOnboardingModal('restore');
 assert.match(h.html,/No account found/);
 await h.node('qsChangeOwner').onclick();
 assert.match(h.html,/Your wallet starts here/);
 assert.equal(h.open,true);
 h.events['qs:bridge-update']();
 assert.match(h.html,/Your wallet starts here/);
});
test('account Disconnect still closes the dialog and returns Home',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x2222222222222222222222222222222222222222',address:'0x1111111111111111111111111111111111111111'});
 h.context.openOnboardingModal();
 assert.match(h.html,/Your smart account/);
 await h.node('qsDisconnect').onclick();
 assert.ok(h.calls.includes('disconnect'));
 assert.ok(h.calls.includes('go:home'));
 assert.equal(h.open,false);
 h.events['qs:bridge-update']();
 assert.equal(h.open,false);
 assert.ok(!h.calls.some(c=>String(c).includes('Wallet changed')));
});
test('token logos use official local assets and letter fallbacks for custom tokens',()=>{
 const h=harness();
 h.context.TOKENS={QMS:{sym:'QMS',cls:'qms'},USDC:{sym:'USDC',cls:'usdc'},SAM:{sym:'SAM',cls:'custom',custom:true,address:'0x1111111111111111111111111111111111111111'}};
 assert.match(h.context.tlogo('QMS'),/\/tokens\/qms\.png/);
 assert.match(h.context.tlogo('QMS'),/object-fit:contain/);
 assert.match(h.context.tlogo('USDC'),/\/tokens\/usdc\.svg/);
 assert.match(h.context.tlogo('SAM'),/tlogo custom letter/);
 assert.match(h.context.tlogo('SAM'),/>S</);
 assert.doesNotMatch(h.context.tlogo('SAM'),/usdc/);
});
test('intro skip sits in the header and disappears on the last screen',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,address:'0x1111111111111111111111111111111111111111',factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});
 h.context.openOnboardingModal();
 assert.match(h.html,/qs-intro-skip/);
 assert.match(h.html,/qs-intro-nav/);
 h.node('qsIntroNext').onclick();
 h.node('qsIntroNext').onclick();
 assert.match(h.html,/What you can do/);
 assert.match(h.html,/1\.25 QMS/);
 assert.match(h.html,/Batch send/);
 assert.ok(!h.nodes.has('qsIntroSkip'));
 assert.ok(h.nodes.has('qsIntroBack'));
 assert.ok(h.nodes.has('qsIntroNext'));
});
test('faucet and previous-funds banners stay on Home',()=>{
 const state={ready:true,isConnected:true,isCorrectChain:true,isAccountDeployed:true,needsMigration:true,legacyAccountAddress:'0xold',legacyAccountBalance:'1.25 QMS',tokens:{QMS:{bal:0}}};
 const send=harness(state);
 send.node('view');send.node('pasteBtn');send.node('maxBtn');send.node('amtInput');
 send.context.route='send';
 send.context.enhancedLiveView();
 assert.doesNotMatch(send.node('view').innerHTML,/Get testnet QMS/);
 assert.doesNotMatch(send.node('view').innerHTML,/Funds on a previous account/);
 const home=harness(state);
 home.node('view');
 home.context.route='home';
 home.context.enhancedLiveView();
 assert.match(home.node('view').innerHTML,/Get testnet QMS/);
 assert.match(home.node('view').innerHTML,/Funds on a previous account/);
});
test('wrong-network banners still paint off Home',()=>{
 const h=harness({ready:true,isConnected:true,isCorrectChain:false,walletChainName:'Ethereum Mainnet'});
 h.node('view');h.node('pasteBtn');h.node('maxBtn');h.node('amtInput');
 h.context.route='send';
 h.context.enhancedLiveView();
 assert.match(h.node('view').innerHTML,/Switch to QMS Testnet/);
});
test('ECDSA already active continues to Add funds, while W-OTS+ opens Security',async()=>{
 const h=harness();
 h.context.openOnboardingModal();
 await h.node('qsConnBrowser').onclick();
 h.node('qsIntroSkip').onclick();
 await h.node('qsDeployBtn').onclick();
 h.node('qsGoSecurity').onclick();
 h.node('qsValEcdsa').onclick();
 assert.match(h.html,/Add funds/);
 h.node('qsFundsSkip').onclick();
 const choice=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x2222222222222222222222222222222222222222',activeValidator:'ecdsa'});
 choice.context.paintValidatorChoice();
 choice.node('qsValWots').onclick();
 assert.ok(choice.calls.includes('go:security'));
});
test('activity details use a square card with short hashes and copy chips',()=>{
 const tx='0x0d4b640e96b51372ae0c5f318b8b2643633fa391b4f31b2a8b7b1d4cfabcdef0';
 const userOp='0x3fc0ba2d1d6c229fc5dcb166cf928031aede20ee5676e5760b583b7abcdef012';
 const acct='0xEeF140188305adbf43Cd11C5484EbEc2C7Bfa0Be';
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:acct});
 const classes=new Set();
 h.context.modal.classList={add(...c){c.forEach(x=>classes.add(x));},remove(...c){c.forEach(x=>classes.delete(x));},contains(x){return classes.has(x);}};
 h.context.activity=[{title:'Sent 0.1 QMS',sub:'QMS Testnet · 7m ago',val:'-0.1 QMS',txHash:tx,userOpHash:userOp}];
 h.context.inspectActivity(0);
 assert.ok(classes.has('qs-square-shell'));
 assert.ok(classes.has('qs-tx-square'));
 assert.match(h.html,/qs-tx-body/);
 assert.match(h.html,/qs-hash-stack/);
 assert.match(h.html,/>0x0d4b…def0</);
 assert.match(h.html,/>0x3fc0…f012</);
 assert.match(h.html,/>0xEeF1…a0Be</);
 assert.match(h.html,/data-copy-addr="0x0d4b640e96b51372ae0c5f318b8b2643633fa391b4f31b2a8b7b1d4cfabcdef0"/);
 assert.doesNotMatch(h.html,/>0x0d4b640e96b51372ae0c5f318b8b2643633fa391b4f31b2a8b7b1d4cfabcdef0</);
 assert.doesNotMatch(h.html,/>0x3fc0ba2d1d6c229fc5dcb166cf928031aede20ee5676e5760b583b7abcdef012</);
 assert.ok(h.nodes.has('qsCopyTxHash'));
 assert.ok(h.nodes.has('qsCopyTxUserOp'));
 assert.match(h.html,/QMS Scan/);
});
test('picking USDT updates the receive chip, chart pair, and quote labels without remounting',async()=>{
 const h=liveSwapHarness();
 h.trade.querySelector('#swapFromEcho').dataset={qsSymbol:''};
 h.trade.querySelector('#swapToEcho').dataset={qsSymbol:''};
 h.bridge.actions.quoteSwap=async({toSym})=>{
  return {outNum:0.049,minOutNum:0.04851,rate:0.49,priceImpact:0.29,mode:'swap',toSym};
 };
 h.context.route='swap';
 h.context.enhancedLiveView();
 assert.match(h.trade.els.swapTo.innerHTML,/\bUSDC\b/);
 assert.match(h.trade.els.swapToEcho.innerHTML,/usdc\.svg/i);
 h.context.swapState.to='USDT';
 assert.match(h.trade.els.swapTo.innerHTML,/\bUSDT\b/);
 assert.match(h.trade.els.swapToEcho.innerHTML,/usdt\.png/i);
 assert.equal(h.trade.els.swapToEcho.dataset.qsSymbol,'USDT');
 assert.match(h.trade.els.swapFromEcho.innerHTML,/qms\.png/i);
 h.context.enhancedLiveView();
 assert.match(h.trade.els.swapTo.innerHTML,/\bUSDT\b/);
 assert.doesNotMatch(h.trade.els.swapTo.innerHTML,/\bUSDC\b/);
 assert.match(h.trade.els.swapPair.textContent,/QWAP · QMS \/ USDT/);
 await settleQuote(h);
 assert.match(h.trade.els.rateTxt.textContent,/1 QMS = 0\.49 USDT/);
 h.context.swapState.from='USDT';h.context.swapState.to='QMS';
 assert.match(h.trade.els.swapFromEcho.innerHTML,/usdt\.png/i);
 assert.match(h.trade.els.swapToEcho.innerHTML,/qms\.png/i);
});
test('recent swaps show overlapping token logos and a short pair title',()=>{
 const h=liveSwapHarness();
 const title={textContent:'Swapped QMS -> USDC on QWAP'};
 const ic={className:'a-ic swap',innerHTML:'icon'};
 h.trade.recentRows=[{
  dataset:{act:'0'},
  classList:{add(){}},
  getAttribute(name){return name==='data-act'?'0':null;},
  querySelector(sel){
   if(sel==='.a-ic, .qs-swap-logos, .activity-assets'||sel==='.a-ic, .qs-swap-logos'||sel==='.a-ic')return ic;
   if(sel==='.t b')return title;
   return null;
  }
 }];
 h.context.activity=[{type:'swap',title:'Swapped QMS -> USDC on QWAP',sub:'QMS Testnet · 33m ago',val:'-0.1 QMS'}];
 h.context.route='swap';
 h.context.enhancedLiveView();
 assert.equal(ic.className,'qs-swap-logos');
 assert.match(ic.innerHTML,/qms\.png/i);
 assert.match(ic.innerHTML,/usdc\.svg/i);
 assert.equal(title.textContent,'QMS → USDC');
});
test('swap review is a square card and shortens wrapping 18-decimal amounts',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x2222222222222222222222222222222222222222',validatorLabel:'ECDSA'});
 const classes=new Set();
 h.context.modal.classList={add(...c){c.forEach(x=>classes.add(x));},remove(...c){c.forEach(x=>classes.delete(x));},contains(x){return classes.has(x);}};
 h.context.TOKENS={QMS:{sym:'QMS',bal:0.3,dec:18},USDT:{sym:'USDT',bal:0,dec:6}};
 h.bridge.actions.prepareReview=async()=>({kind:'swap',quote:{priceImpact:0.29,slippageBps:100},quotedOutExact:'0.049638',quotedMinExact:'0.0491419',amtOut:0.049638,to:'USDT',from:'QMS',changes:[{sym:'QMS',amount:'0.1',before:'0.2999999300303102156',after:'0.1999999300303102156',outgoing:true},{sym:'USDT',amount:'0.0491419',before:'0',after:'0.0491419',outgoing:false}],createdAt:Date.now()});
 await h.context.openPreview({kind:'swap',title:'Review swap',from:'QMS',to:'USDT',amtIn:0.1});
 assert.ok(classes.has('qs-square-shell'));
 assert.ok(classes.has('qs-review-square'));
 assert.match(h.html,/id="qsFlowError"[^>]*><\/div><\/div><div class="m-actions">/);
 assert.match(h.html,/qs-review-pair/);
 assert.match(h.html,/Minimum received/);
 assert.match(h.html,/0\.049141 USDT/);
 assert.doesNotMatch(h.html,/0\.049142/);
 assert.doesNotMatch(h.html,/0\.0491419/);
 assert.match(h.html,/30 seconds/);
 assert.doesNotMatch(h.html,/qs-review-ttl/);
 assert.doesNotMatch(h.html,/0\.2999999300303102156/);
 assert.doesNotMatch(h.html,/0\.1999999300303102156/);
 assert.doesNotMatch(h.html,/0\.2999999300303102/);
 assert.match(h.html,/Now 0\.299999</);
});
test('activity details without a receipt stay on the square card',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0xEeF140188305adbf43Cd11C5484EbEc2C7Bfa0Be'});
 const classes=new Set();
 h.context.modal.classList={add(...c){c.forEach(x=>classes.add(x));},remove(...c){c.forEach(x=>classes.delete(x));},contains(x){return classes.has(x);}};
 h.context.activity=[{title:'Recorded locally',sub:'QMS Testnet',val:'-0.1 QMS'}];
 h.context.inspectActivity(0);
 assert.ok(classes.has('qs-tx-square'));
 assert.match(h.html,/No on-chain receipt/);
 assert.doesNotMatch(h.html,/QMS Scan/);
 assert.match(h.html,/data-close/);
});


test('auto-connected new owner opens Welcome only after account lookup completes',()=>{
 const h=harness({address:'0x1111111111111111111111111111111111111111',isConnected:true,isCorrectChain:true,isAccountDeployed:false,isAccountStateLoading:true});
 h.events['qs:bridge-update']();assert.equal(h.open,false);
 h.bridge.state.isAccountStateLoading=false;h.events['qs:bridge-update']();
 assert.match(h.html,/Welcome to QuantumSafe/);
});
test('Check status invokes account discovery, not the account summary',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountStateLoading:true});
 h.bridge.actions.retryAccountLookup=()=>h.calls.push('lookup');
 const button=h.node('qsNoticePrimary0');h.context.bindNoticeAction('#qsNoticePrimary0','lookup');button.onclick();
 assert.deepEqual(h.calls,['lookup']);assert.equal(button.disabled,true);assert.match(button.textContent,/Checking account/);assert.equal(h.open,false);
});
test('lookup retry surfaces an immediate failure and enables another attempt',()=>{
 const h=harness();h.bridge.actions.retryAccountLookup=()=>{throw Error('RPC unavailable');};
 const button=h.node('retry');h.context.retryAccountLookup(button);
 assert.equal(button.disabled,false);assert.ok(h.calls.some(c=>String(c).includes('RPC unavailable')));
});
test('insufficient preview balances never display a negative remaining amount',()=>{
 const h=harness();h.context.TOKENS={QMS:{dec:2}};
 const negative=h.context.swapPreviewRow('QMS',-.005,0,-.005);
 assert.match(negative,/Insufficient QMS/);assert.match(negative,/Available 0/);assert.doesNotMatch(negative,/-&lt;|-</);
 assert.match(h.context.swapPreviewRow('QMS',-.005,.01,.005),/0.005/);
 assert.equal(h.context.displayReviewAmt('0.002489',6),'0.002489');
 assert.equal(h.context.displayReviewAmt('0.0000001',6),'<0.000001');
});
test('security confirmation uses product engine names',()=>{
 const h=harness();assert.equal(h.context.validatorEngineLabel('pq'),'W-OTS+');
 assert.equal(h.context.validatorEngineLabel('hybrid'),'Hybrid');assert.equal(h.context.validatorEngineLabel('ecdsa'),'ECDSA');
});
test('owner without QMS cannot create an account before funding gas',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,ownerBalanceRaw:0,factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});
 h.context.openOnboardingModal('create');assert.equal(h.node('qsDeployBtn').disabled,true);
 assert.match(h.node('qsFlowError').innerHTML,/owner wallet needs a little QMS/);
});
test('unfunded protection proposal offers Receive before opening a signer',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});h.bridge.actions.canFundValidatorSwitch=()=>false;
 h.context.confirmSecurity('Switch to W-OTS+','Proposal','switchValidator',['pq']);
 assert.match(h.html,/Add QMS to your smart account first/);assert.ok(h.nodes.has('qsFundProtection'));
 assert.equal(h.nodes.has('qsSecurityConfirm'),false);assert.equal(h.calls.length,0);
});
test('swap transaction details contain both paid and received amounts',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});
 h.context.activity=[{type:'swap',title:'QMS to USDT',val:'-0.005 QMS',val2:'Min 0.002489 USDT',raw:{}}];
 h.context.inspectActivity(0);assert.match(h.html,/-0.005 QMS/);assert.match(h.html,/Min 0.002489 USDT/);
});


test('wrap and unwrap reviews name the action explicitly',async()=>{
 for(const mode of ['wrap','unwrap']){
  const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});
  h.bridge.actions.prepareReview=async input=>({...input,quote:{mode},quotedMinExact:'0.005',changes:[],createdAt:Date.now()});
  await h.context.openPreview({kind:'swap',title:'Review swap',from:'QMS',to:'WQMS',amtIn:'.005'});
  assert.match(h.node('signBtn').innerHTML||h.html,new RegExp('Confirm '+mode));
 }
});
test('wrap and unwrap success uses the correct action and six-decimal amounts',async()=>{
 for(const mode of ['wrap','unwrap']){
  const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});
  const selector=h.context.$;h.context.$=(sel,...args)=>sel==='.sx-done'?h.node('swapDone'):sel==='.sx-done .ttl'?h.node('successTitle'):sel==='.sx-done .sm'?h.node('successSummary'):selector(sel,...args);
  h.context.runSwapAnim=()=>{};
  h.bridge.actions.submitReview=async()=>({txHash:'0x123',activity:{amountOutExact:true,amountOut:'0.002489'}});
  h.context.pending={kind:'swap',from:'QMS',to:'WQMS',exactAmount:'0.005',quote:{mode},quotedMinExact:'0.00248'};
  await h.context.runSigning();
  assert.equal(h.node('successTitle').textContent,(mode==='wrap'?'Wrap':'Unwrap')+' confirmed');
  assert.match(h.node('successSummary').innerHTML,/>Paid</);assert.match(h.node('successSummary').innerHTML,/0.005 QMS/);assert.match(h.node('successSummary').innerHTML,/>Received</);assert.match(h.node('successSummary').innerHTML,/0.002489 WQMS/);
 }
});


test('Send enhancements tolerate a missing bridge state on first load',()=>{
 const h=harness();h.bridge.state=null;h.context.liveState=null;h.context.route='send';h.node('view');
 assert.doesNotThrow(()=>h.context.enhancedLiveView());
 assert.equal(h.nodes.has('qsSessionKeyWrap'),false);
});
test('swap review stays disabled for an insufficient pay balance and explains the selected asset',async()=>{
 const h=liveSwapHarness();h.context.route='swap';h.context.swapState={from:'USDC',to:'QMS',amt:'1'};h.trade.els.swapAmt.value='1';
 h.bridge.actions.quoteSwap=async()=>({outNum:2,minOutNum:1.98,rate:2,mode:'swap'});
 h.context.enhancedLiveView();assert.equal(h.trade.els.reviewSwap.disabled,true);
 assert.equal(h.trade.els.swapErr.textContent,'Not enough USDC balance');
 await settleQuote(h);assert.equal(h.trade.els.reviewSwap.disabled,true);assert.equal(h.trade.els.swapErr.textContent,'Not enough USDC balance');
 let reviews=0;h.context.openPreview=()=>{reviews++;};h.trade.els.reviewSwap.onclick();assert.equal(reviews,0);
 h.context.TOKENS.USDC.bal=2;h.context.updateSwapReviewBalance(h.trade);assert.equal(h.trade.els.reviewSwap.disabled,false);
});
test('USD formatting and live quotes tolerate a token disappearing from the table',async()=>{
 const h=liveSwapHarness();h.context.route='swap';delete h.context.TOKENS.USDC;
 h.bridge.actions.quoteSwap=async()=>({outNum:2,minOutNum:1.98,rate:2,mode:'swap'});
 assert.doesNotThrow(()=>h.context.enhancedLiveView());await settleQuote(h);
 assert.equal(h.context.liveSwapUsd(1,undefined),'Price unavailable');
});


test('Send mini preview uses exact base units and matches Review truncation',()=>{
 const h=harness();h.context.TOKENS={QMS:{sym:'QMS',bal:0.019498,balanceExact:'0.019497999999999999',balanceWei:19497999999999999n,decimals:18}};
 const row=h.context.miniRow('QMS',-.001,.019498,.018498);
 assert.match(row,/0.019497/);assert.match(row,/0.018497/);assert.doesNotMatch(row,/0.019498|0.018498/);
});
test('swap guard uses current bridge balances rather than stale prototype balances',()=>{
 const h=liveSwapHarness({tokens:{QMS:{sym:'QMS',decimals:18,balanceWei:0n}}});h.context.route='swap';h.context.TOKENS.QMS.bal=50;
 h.context.enhancedLiveView();assert.equal(h.trade.els.reviewSwap.disabled,true);assert.equal(h.trade.els.swapErr.textContent,'Not enough QMS balance');
});


test('Deposit opens without signing, validates the amount and submits only on the explicit action',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,address:'0x1111111111111111111111111111111111111111',smartAccountAddress:'0x2222222222222222222222222222222222222222',activeChainId:19480,ownerBalanceWei:1000000000000000000n,tokens:{QMS:{balanceWei:0n}}});
 h.bridge.actions.depositFromWallet=async(amount,scope)=>{h.calls.push({amount,scope});return {txHash:'0xdeposit'};};
 h.context.openDepositModal();assert.match(h.html,/Deposit QMS/);assert.equal(h.calls.length,0);assert.equal(h.node('qsDepositSubmit').disabled,true);
 const amount=h.node('qsDepositAmount');amount.value='2';amount.oninput();assert.equal(h.node('qsDepositSubmit').disabled,true);assert.match(h.node('qsDepositError').textContent,/Not enough QMS/);
 amount.value='.1';amount.oninput();assert.equal(h.node('qsDepositSubmit').disabled,false);assert.equal(h.calls.length,0);
 await h.node('qsDepositSubmit').onclick();assert.equal(h.calls[0].amount,'0.1');assert.match(h.html,/Deposit confirmed/);assert.match(h.html,/View activity/);
});
test('Deposit rejection stays actionable without claiming a transfer succeeded',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,address:'0x1111111111111111111111111111111111111111',smartAccountAddress:'0x2222222222222222222222222222222222222222',ownerBalanceWei:1000000000000000000n});
 h.bridge.actions.depositFromWallet=async()=>{throw Error('Rejected in wallet');};h.context.openDepositModal();h.node('qsDepositAmount').value='.1';h.node('qsDepositAmount').oninput();await h.node('qsDepositSubmit').onclick();
 assert.match(h.html,/Deposit needs attention/);assert.match(h.html,/Rejected in wallet/);assert.match(h.html,/Back to deposit/);assert.doesNotMatch(h.html,/Deposit confirmed/);
});
test('creation, progress and success use the compact centered shell',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,address:'0x1111111111111111111111111111111111111111',factoryPredictedAddress:'0x2222222222222222222222222222222222222222'});
 const shells=[];h.context.modal.classList={add:c=>shells.push(c),remove(){},contains(){return false;}};
 h.context.openOnboardingModal('create');h.context.paintCreateProgress('approval');h.context.paintCreateSuccess({accountAddress:'0x2222222222222222222222222222222222222222'});
 assert.equal(shells.filter(c=>c==='qs-create-square').length,3);assert.ok(shells.includes('qs-square-shell'));
});

test('Home plus and the funded-owner notice open Deposit without signing',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,ownerBalanceWei:1000000000000000000n,tokens:{QMS:{bal:0}}});
 h.context.route='home';h.node('view');h.node('addFundsHome');let deposits=0;h.context.openDepositModal=()=>deposits++;
 h.context.enhancedLiveView();h.node('addFundsHome').onclick();assert.equal(deposits,1);
 assert.match(h.node('view').innerHTML,/Deposit from wallet/);h.node('qsNoticeDeposit0').onclick();assert.equal(deposits,2);assert.equal(h.calls.length,0);
});


test('Security rows show three distinct ratings and keyboard-accessible details separate from Choose',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeValidator:'ecdsa'});h.context.route='security';h.context.enhancedLiveView();
 const markup=h.node('engineCard').innerHTML;
 assert.match(markup,/Standard/);assert.match(markup,/Post-Quantum/);assert.match(markup,/Maximum/);
 for(const engine of SECURITY_ENGINES){
  assert.match(markup,new RegExp('Protection level: '+engine.strength+' of 3'));
  assert.equal(typeof h.node('qsEngineDetails_'+engine.id).onclick,'function');
 }
 assert.match(markup,/<button[^>]+id="qsEngineDetails_hybrid"[^>]*>[\s\S]*?<\/button><button[^>]+id="qsChooseEngine_hybrid"/);
 h.node('qsEngineDetails_hybrid').onclick();assert.match(h.html,/How it signs/);assert.equal(h.calls.length,0);
});
test('all protection detail dialogs explain signing, backups, timelock and the same address',()=>{
 for(const engine of SECURITY_ENGINES){
  const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeValidator:'ecdsa'});
  const classes=[];h.context.modal.classList.add=c=>classes.push(c);
  h.context.openSecurityDetails(engine.id);
  assert.ok(classes.includes('qs-security-square'));
  for(const text of ['How it signs','Quantum protection','Key &amp; backup needs','Best for']){
   // The harness escapes angle brackets only, so ampersands remain literal.
   assert.ok(h.html.includes(text.replace('&amp;','&')));
  }
  assert.match(h.html,/24 hours/);assert.match(h.html,/address stays exactly the same/);
  assert.ok(h.html.includes(engine.signing));assert.ok(h.html.includes(engine.backup));
  assert.equal(h.node('qsProtectionSwitch').disabled,['ecdsa','mldsa','hybrid-mldsa'].includes(engine.id));
  assert.equal(h.calls.length,0);assert.doesNotMatch(h.html,/\u2014/);
 }
});
test('protection details require a separate switch review and recheck pending status before proceeding',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeValidator:'ecdsa'});
 h.context.openSecurityDetails('hybrid');h.node('qsProtectionSwitch').onclick();
 assert.match(h.html,/Prepare & propose/);assert.ok(h.nodes.has('qsSecurityConfirm'));assert.equal(h.calls.length,0);
 h.context.openSecurityDetails('pq');
 h.bridge.state.pendingValidatorSwitch={newValidator:'0x1111111111111111111111111111111111111111',executeAfter:Math.floor(Date.now()/1000)+86400};
 h.node('qsProtectionSwitch').onclick();assert.match(h.html,/Switch pending/);assert.equal(h.node('qsProtectionSwitch').disabled,true);assert.equal(h.calls.length,0);
});
test('protection details stay informational before connecting and with null bridge state',()=>{
 const h=harness();h.context.openSecurityDetails('pq');assert.equal(h.node('qsProtectionSwitch').disabled,true);
 h.bridge.state=null;h.context.liveState=null;
 assert.doesNotThrow(()=>h.context.openSecurityDetails('hybrid'));assert.equal(h.node('qsProtectionSwitch').disabled,true);assert.equal(h.calls.length,0);
});

test('an open protection dialog updates its action when the bridge reports a pending proposal',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeValidator:'ecdsa'});
 h.context.openSecurityDetails('hybrid');assert.equal(h.node('qsProtectionSwitch').disabled,false);
 h.bridge.state.pendingValidatorSwitch={newValidator:'0x1111111111111111111111111111111111111111',executeAfter:Math.floor(Date.now()/1000)+86400};
 h.events['qs:bridge-update']();assert.equal(h.node('qsProtectionSwitch').disabled,true);assert.equal(h.node('qsProtectionSwitch').textContent,'Switch pending');
 assert.equal(h.calls.length,0);
});

test('network badge opens a compact branded detail card with a full-width dismiss action',()=>{
 const h=harness();const classes=[];h.context.modal.classList.add=c=>classes.push(c);
 const original=h.context.$;const network={};const dapp=h.node('qsConnectDapp');dapp.classList.toggle=()=>{};h.context.$=selector=>selector==='.top .qs-network-chip'?network:original(selector);
 h.context.enhancedLiveView();assert.equal(typeof network.onclick,'function');dapp.onclick();assert.match(h.html,/Connect a dApp/);network.onclick();
 assert.ok(classes.includes('qs-network-square'));
 assert.match(h.html,/src="\/tokens\/qms.png"/);assert.match(h.html,/Chain ID/);assert.match(h.html,/19480/);assert.match(h.html,/Gas token/);assert.match(h.html,/no monetary value/);assert.match(h.html,/Bridge routes are previews/);assert.match(h.html,/data-close>Done/);
 assert.doesNotMatch(h.html,/Your wallet is connected|Your smart account and balances belong/);
 assert.equal(h.calls.length,0);
});

test('Wallet updates offers Security without signing and only shows pending labels for real pending state',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeValidator:'ecdsa'});
 h.context.openWalletUpdates();assert.match(h.html,/transaction receipts/);assert.doesNotMatch(h.html,/Transaction pending|Protection switch pending/);
 h.node('qsUpdatesSecurity').onclick();assert.deepEqual(h.calls,['go:security']);assert.equal(h.open,false);
 h.bridge.state.pendingUserOp={userOpHash:'pending'};
 h.bridge.state.pendingValidatorSwitch={newValidator:'0x1111111111111111111111111111111111111111',executeAfter:Math.floor(Date.now()/1000)+86400};
 h.context.openWalletUpdates();assert.match(h.html,/Transaction pending/);assert.match(h.html,/Protection switch pending/);
 h.bridge.state=null;h.context.liveState=null;assert.doesNotThrow(()=>h.context.openWalletUpdates());assert.doesNotMatch(h.html,/Transaction pending|Protection switch pending/);
});

test('notice status badges distinguish funding, backup, warnings and waiting without changing action wiring',()=>{
 const h=harness();
 assert.ok(h.context.noticeIcon('recv','info','faucet').includes('\ud83d\udca7'));
 assert.ok(h.context.noticeIcon('shield','warn','backup').includes('\ud83d\udcbe'));
 assert.ok(h.context.noticeIcon('clock','warn','balances').includes('\u26a0\ufe0f'));
 assert.ok(h.context.noticeIcon('clock','warn','pending').includes('\u23f3'));
 assert.match(h.context.noticeIcon('recv','info','faucet'),/aria-hidden="true"/);
 const original=h.context.ICON.shield;
 h.context.openWalletUpdates();h.node('qsUpdatesSecurity').onclick();
 assert.deepEqual(h.calls,['go:security']);assert.equal(h.context.ICON.shield,original);
});
test('protection explanations have distinct native emojis and retained timelock and gas explanations',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeValidator:'ecdsa'});
 for(const [id,glyph]of [['ecdsa','\ud83d\udd11'],['pq','\ud83d\udee1\ufe0f'],['hybrid','\ud83d\udd10']]){
  h.context.openSecurityDetails(id);assert.ok(h.html.includes(glyph));assert.ok(h.html.includes('\u23f3'));assert.match(h.html,/Switching takes 24 hours/);
  if(id!=='ecdsa'){assert.ok(h.html.includes('\u26a0\ufe0f'));assert.match(h.html,/owner wallet may still be asked to pay network gas/);}
 }
 assert.equal(h.calls.length,0);
});


test('a confirmed switch proposal describes the original active protection, wait and on-chain receipt',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,isV2Account:true,activeValidator:'ecdsa'});let proposed=0;
 h.bridge.actions.switchValidator=async scheme=>{proposed++;assert.equal(scheme,'hybrid');h.bridge.state.activeValidator='hybrid';return{txHash:'0xswitch'};};
 h.context.confirmSecurity('Switch to Hybrid','Prepare the switch.','switchValidator',['hybrid']);assert.equal(proposed,0);
 await h.node('qsSecurityConfirm').onclick();assert.equal(proposed,1);
 assert.match(h.html,/Hybrid switch proposed/);assert.match(h.html,/ECDSA stays active during the 24-hour timelock/);assert.match(h.html,/Activate it from Security after the wait/);
 assert.match(h.html,/<dt>Current protection<\/dt><dd>ECDSA<\/dd>/);assert.match(h.html,/<dt>Proposed protection<\/dt><dd>Hybrid<\/dd>/);assert.match(h.html,/<dt>Timelock<\/dt><dd>24 hours<\/dd>/);assert.match(h.html,/<dt>Status<\/dt><dd>Confirmed<\/dd>/);
 assert.doesNotMatch(h.html,/Request completed|current engine|validator proposal|activate.*anytime/i);
 assert.ok(h.html.indexOf('qs-result-explorer')>h.html.indexOf('<div class="m-actions">'));assert.doesNotMatch(h.html,/qs-scan-link/);
 h.node('qsReturnSecurity').onclick();assert.ok(h.calls.includes('go:security'));
});
test('activation, cancellation and refresh confirmations describe their specific outcome',async()=>{
 for(const [method,title]of [['executePendingSwitch','Hybrid activated'],['cancelPendingSwitch','Switch cancelled'],['reseedKeys','Signing keys refreshed']]){
  const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,isV2Account:true,activeValidator:'pq',pendingValidatorSwitch:{targetScheme:'hybrid'}});
  h.bridge.actions[method]=async()=>({txHash:'0xreceipt',targetScheme:'hybrid'});
  h.context.confirmSecurity('Confirm protection change','Review the change.',method);await h.node('qsSecurityConfirm').onclick();
  assert.ok(h.html.includes(title));assert.match(h.html,/qs-result-summary/);assert.match(h.html,/Return to Security/);assert.match(h.html,/View on QMS Scan/);assert.doesNotMatch(h.html,/Request completed|current engine|validator proposal/);
  if(method==='executePendingSwitch')assert.match(h.html,/address stays exactly the same/);
  if(method==='cancelPendingSwitch')assert.match(h.html,/W-OTS\+ stays active/);
  if(method==='reseedKeys')assert.match(h.html,/16 one-time keys/);
 }
});
test('clearing a local pending record never claims an on-chain confirmation or links to a receipt',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});h.bridge.actions.abandonPending=async()=>{};
 h.context.confirmSecurity('Clear local record','Review local change.','abandonPending');await h.node('qsSecurityConfirm').onclick();
 assert.match(h.html,/Local record cleared/);assert.match(h.html,/<dd>Local change<\/dd>/);assert.match(h.html,/does not cancel a transaction already sent/);assert.doesNotMatch(h.html,/View on QMS Scan|<dd>Confirmed<\/dd>/);
});
test('missing security receipts stay actionable without showing a confirmed result',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});h.bridge.actions.reseedKeys=async()=>({});
 h.context.confirmSecurity('Refresh signing keys','Review key refresh.','reseedKeys');await h.node('qsSecurityConfirm').onclick();
 assert.match(h.html,/No confirmed receipt was returned/);assert.match(h.html,/Check Security/);assert.doesNotMatch(h.html,/Signing keys refreshed|qs-result-summary/);
});
test('batch summaries stay compact and distinguish unverified token movements from confirmed sends',()=>{
 const h=harness();const review={kind:'batch',recipients:[{},{}],changes:Array.from({length:8},(_,i)=>({outgoing:true,amount:'1.123456789',sym:'TOKEN'+i}))};
 const result=h.context.transferCompletion(review);assert.equal(result.title,'Batch sent');assert.ok(result.rows.length<=6);assert.ok(result.rows.some(row=>row[0]==='More assets'&&row[1]==='5 in Activity'));assert.ok(result.rows.some(row=>row[1]==='1.123456 TOKEN0'));
 const receipt=h.context.transferCompletion(review,{batchUnconfirmed:true});assert.equal(receipt.title,'Batch receipt confirmed');assert.equal(receipt.status,'Receipt confirmed');assert.match(receipt.copy,/still being verified/);
});
test('reduced-motion swap receipts show the received minimum without pretending it is the final amount',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});h.context.runSwapAnim=()=>{};
 h.context.pending={kind:'swap',from:'QMS',to:'USDT',exactAmount:'0.005',quote:{mode:'swap'},quotedMinExact:'0.00248999'};
 h.bridge.actions.submitReview=async()=>({txHash:'0xswap'});await h.context.runSigning();
 assert.match(h.html,/Swap confirmed/);assert.match(h.html,/<dt>Minimum received<\/dt><dd>0.002489 USDT/);assert.match(h.html,/minimum received is shown/);assert.doesNotMatch(h.html,/Demo confirmed|<dt>Received<\/dt>/);assert.match(h.html,/View on QMS Scan/);
});
test('the result footer expands its only action when there is no explorer receipt',()=>{
 const h=harness();h.context.showCompletion({title:'Backup saved',copy:'Keep the file safe.',rows:[['Backup','Saved']],status:'Local change',primaryId:'doneButton',primaryLabel:'Done'});
 assert.equal((h.html.match(/class="btn /g)||[]).length,1);assert.match(h.html,/qs-result-summary/);assert.doesNotMatch(h.html,/qs-result-explorer/);h.node('doneButton').onclick();assert.equal(h.open,false);
});
test('creation success puts its receipt with the actions and reports the account protection',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeValidator:'hybrid',smartAccountAddress:'0x2222222222222222222222222222222222222222'});
 h.context.paintCreateSuccess({alreadyDeployed:true,txHash:'0xcreate'});assert.match(h.html,/<dt>Protection<\/dt><dd>Hybrid/);assert.ok(h.html.indexOf('qs-result-explorer')>h.html.indexOf('<div class="m-actions">'));assert.doesNotMatch(h.html,/qs-scan-link/);
});


test('background account refresh keeps the existing wallet and connected asset caption',()=>{
 const h=harness({ready:true,isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x2222222222222222222222222222222222222222',address:'0x1111111111111111111111111111111111111111',isAccountStateLoading:true});
 assert.equal(vm.runInContext('uiStage()',h.context),'ready');
 h.events['qs:bridge-update']();
 assert.equal(h.open,false);
 const caption=h.node('assetCaption'),select=h.context.$;
 h.context.$=selector=>selector==='.tokens>.h-row .sub'?caption:select(selector);
 h.context.paintHomeAssetCaption();
 assert.doesNotMatch(caption.textContent,/after you connect|Checking QMS/);
 h.context.openOnboardingModal();
 assert.match(h.html,/Your smart account/);
 assert.doesNotMatch(h.html,/Finding your account|Check status/);
});
test('cold lookup caption never asks an already connected owner to connect',()=>{
 const h=harness({ready:true,isConnected:true,isCorrectChain:true,isAccountDeployed:false,isAccountStateLoading:true});
 const caption=h.node('assetCaption'),select=h.context.$;
 h.context.$=selector=>selector==='.tokens>.h-row .sub'?caption:select(selector);
 h.context.paintHomeAssetCaption();
 assert.equal(vm.runInContext('uiStage()',h.context),'loading');
 assert.equal(caption.textContent,'Checking QMS Testnet...');
 h.context.openOnboardingModal();
 assert.equal(h.open,false);
 assert.ok(!h.nodes.has('qsRetryAccount'));
 h.bridge.state.isAccountStateLoading=false;
 h.bridge.state.isAccountDeployed=true;
 h.bridge.state.smartAccountAddress='0x2222222222222222222222222222222222222222';
 h.bridge.state.address='0x1111111111111111111111111111111111111111';
 h.events['qs:bridge-update']();
 assert.equal(vm.runInContext('uiStage()',h.context),'ready');
 assert.doesNotMatch(h.html,/Finding your account/);
});


test('pending protection names are readable and only the queued option is Pending',()=>{
 for(const [target,label] of [['pq','W-OTS+'],['hybrid','Hybrid'],['ecdsa','ECDSA']]){
  const active=target==='ecdsa'?'pq':'ecdsa';
  const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,isV2Account:true,activeValidator:active,pendingValidatorSwitch:{newValidator:'0x1111111111111111111111111111111111111111',targetScheme:target,executeAfter:Math.floor(Date.now()/1000)+86400}});
  h.context.route='security';h.context.enhancedLiveView();
  const markup=h.node('engineCard').innerHTML;
  assert.ok(markup.includes('Pending · '+label));
  assert.equal((markup.match(/>Pending<\/button>/g)||[]).length,1);
  assert.equal((markup.match(/>Locked<\/button>/g)||[]).length,1);
  assert.equal((markup.match(/>Current<\/span>/g)||[]).length,1);
  const targetButton=markup.slice(markup.indexOf('id="qsChooseEngine_'+target+'"')).split('</button>')[0];
  assert.match(targetButton,/disabled/);assert.match(targetButton,/>Pending$/);
  assert.doesNotMatch(markup,/Pending · (pq|hybrid|ecdsa)</);
 }
});
test('an unknown queued protection never marks multiple options as Pending',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,isV2Account:true,activeValidator:'ecdsa',pendingValidatorSwitch:{newValidator:'0x1111111111111111111111111111111111111111',executeAfter:Math.floor(Date.now()/1000)+86400}});
 const rows=SECURITY_ENGINES.map(engine=>h.context.securityOptionRow(engine,false)).join('');
 assert.doesNotMatch(rows,/>Pending<\/button>/);
 assert.equal((rows.match(/>Locked<\/button>/g)||[]).length,2);
});


test('swap review details use the quoted rate, route, sponsorship and active protection',()=>{
 const h=harness();
 const review={exactAmount:'2',quotedOutExact:'0.00064',quotedMinExact:'0.00063',quote:{mode:'swap'}};
 for(const [activeValidator,label]of [['ecdsa','ECDSA'],['pq','W-OTS+'],['hybrid','Hybrid']]){
  const card=h.context.swapDetailsCard(review,{activeValidator,useSponsoredSends:false},'QMS','WETH');
  assert.match(card,/Swap details/);assert.match(card,/1 QMS = 0.00032 WETH/);
  assert.match(card,/QWAP/);assert.match(card,/QMS Testnet/);
  assert.match(card,/Paid from smart account/);assert.ok(card.includes('>'+label+'</span>'));
 }
 assert.match(h.context.swapDetailsCard(review,{activeValidator:'hybrid',useSponsoredSends:true,isPaymasterSponsored:true},'QMS','WETH'),/>Sponsored</);
 assert.doesNotMatch(h.context.swapDetailsCard(review,{useSponsoredSends:true,isPaymasterSponsored:false},'QMS','WETH'),/>Sponsored</);
 assert.match(h.context.swapDetailsCard({quote:{mode:'wrap'},exactAmount:'1',quotedOutExact:'1'},{},'QMS','WQMS'),/Direct wrap/);
 assert.match(h.context.swapDetailsCard({quote:{}},{},'QMS','WETH'),/>Unavailable</);
});
test('progress uses one active ring, completed checks, upcoming numbers and a failed marker',()=>{
 const h=harness(),labels={approval:'Confirm in wallet',submitted:'Confirming on QMS Testnet',success:'Transfer confirmed'};
 const initial=h.context.progressSteps('approval',labels);
 assert.equal((initial.match(/aria-current="step"/g)||[]).length,1);
 assert.match(initial,/class="now"/);assert.match(initial,/aria-label="Upcoming">2</);
 assert.doesNotMatch(initial,/qs-progress-emoji|qs-emoji-badge/);
 const submitted=h.context.progressSteps('submitted',labels);
 assert.match(submitted,/class="done"/);assert.match(submitted,/aria-label="Completed">&#10003;</);
 assert.match(submitted,/aria-label="Upcoming">3</);
 const failed=h.context.progressSteps('error',labels,'submitted');
 assert.match(failed,/class="fail"/);assert.match(failed,/aria-label="Failed">&#215;</);
 assert.doesNotMatch(failed,/aria-current="step"/);
 const done=h.context.progressSteps('success',labels);
 assert.equal((done.match(/aria-label="Completed"/g)||[]).length,3);
});
test('send and batch reviews share the content-sized review shell and retain balance changes',async()=>{
 for(const kind of ['send','batch']){
  const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,validatorLabel:'ECDSA'}),classes=new Set();
  h.context.modal.classList={add(...c){c.forEach(v=>classes.add(v));},remove(...c){c.forEach(v=>classes.delete(v));},contains:c=>classes.has(c)};
  h.bridge.actions.prepareReview=async input=>({...input,createdAt:Date.now(),changes:[{sym:'QMS',before:'5',after:'4',amount:'1',outgoing:true}]});
  await h.context.openPreview({kind,title:'Review '+kind,to:'0x3333333333333333333333333333333333333333',recipients:[{to:'0x3333333333333333333333333333333333333333',sym:'QMS',amt:'1'}]});
  assert.ok(classes.has('qs-review-square'));assert.match(h.html,/Balance changes/);assert.ok(h.nodes.has('signBtn'));
  assert.doesNotMatch(h.html,/Swap details/);
 }
});


test('confirmation emblem removes its redundant caption while preserving the badge',()=>{
 const h=harness();
 const emblem=h.context.quantumSuccessEmblem(true);
 assert.match(emblem,/qs-brand-confirmation/);
 assert.match(emblem,/22,6 42,6 58,22 58,42 42,58 22,58 6,42 6,22/);
 assert.match(emblem,/qs-confirm-check/);
 assert.doesNotMatch(emblem,/qs-success-caption|QuantumSafe confirmed/);
});


test('results use one landing-logo confirmation without the separate green badge',()=>{
 const h=harness();
 h.context.showCompletion({title:'Deposit confirmed',copy:'Deposit received.',rows:[]});
 assert.match(h.html,/qs-brand-confirmation is-confirmed/);
 assert.doesNotMatch(h.html,/qs-result-stamp|qs-medal|qs-confirmed-emoji|qs-success-caption/);
 const first=h.context.quantumSuccessEmblem(false),second=h.context.quantumSuccessEmblem(true);
 assert.doesNotMatch(first,/is-confirmed/);assert.match(second,/is-confirmed/);
 assert.notEqual(first.match(/id="([^"]+)"/)[1],second.match(/id="([^"]+)"/)[1]);
});


test('a mined security failure recovers its receipt even if submission events were missed',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeValidator:'ecdsa'});
 const hash='0x'+'a'.repeat(64);
 h.bridge.actions.switchValidator=async()=>{const error=Error('UserOperation inner call failed');error.isUserOpReverted=true;error.txHash=hash;throw error;};
 h.context.confirmSecurity('Switch to Hybrid','Review switch.','switchValidator',['hybrid']);
 await h.node('qsSecurityConfirm').onclick();
 assert.match(h.html,/Account action failed/);assert.match(h.html,/Approved in your wallet/);assert.match(h.html,/class="done"/);assert.match(h.html,/class="fail"/);
 assert.doesNotMatch(h.html,/Waiting for approval|Protection updated|A declined request|Status.*Confirmed/);
 assert.ok(h.html.includes(hash));assert.match(h.html,/View on QMS Scan/);assert.match(h.html,/Return to Security/);
});
test('error receipt hashes survive nested causes and preflight errors never imply a mined transaction',()=>{
 const h=harness(),hash='0x'+'b'.repeat(64);
 const nested=h.context.transactionErrorContext({cause:{receipt:{transactionHash:hash,status:'reverted'}}});
 assert.equal(nested.hash,hash);assert.equal(nested.reverted,true);assert.equal(nested.submitted,true);
 const before=h.context.transactionErrorContext(Error('execution reverted during simulation'));
 assert.equal(before.hash,'');assert.equal(before.reverted,false);assert.equal(before.submitted,false);
});


test('Security approvals and spending keys stay visible with honest empty and unsupported states',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,isV2Account:true,tokenApprovalsStatus:'ready',tokenApprovals:[],sessionKeysSupported:false,recoveryState:{supported:false}});
 h.context.route='security';h.context.enhancedLiveView();
 assert.match(h.node('approvalCard').innerHTML,/No active token approvals on QMS Testnet/);
 assert.match(h.node('qsSpendingKeysCard').innerHTML,/not enabled.*v3/);
 assert.match(h.node('qsRecoveryCard').innerHTML,/Recovery/);
 assert.doesNotMatch(h.node('approvalCard').innerHTML,/does not list or revoke/);
});
test('approval Revoke opens a separate confirmation before calling the live bridge',async()=>{
 const row={token:{symbol:'USDC',address:'0x3333333333333333333333333333333333333333'},spender:'0x4444444444444444444444444444444444444444',spenderName:'QWAP Router',allowanceLabel:'Unlimited',allowanceWei:'100'};
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeChainId:19480,address:'0x1111111111111111111111111111111111111111',smartAccountAddress:'0x2222222222222222222222222222222222222222',activeValidator:'ecdsa',tokenApprovalsStatus:'ready',tokenApprovals:[row]});
 let revoked=0;h.bridge.actions.revokeTokenApproval=async args=>{revoked++;assert.equal(args.tokenAddress,row.token.address);return {txHash:'0xrevoked'};};
 const button=h.node('approvalRevoke');button.dataset.revokeApproval='0';const select=h.context.$$;h.context.$$=(selector,...args)=>selector==='[data-revoke-approval]'?[button]:select(selector,...args);
 h.context.route='security';h.context.enhancedLiveView();assert.match(h.node('approvalCard').innerHTML,/QWAP Router/);assert.match(h.node('approvalCard').innerHTML,/Unlimited/);
 button.onclick();assert.equal(revoked,0);assert.match(h.html,/Revoke USDC approval/);assert.match(h.html,/sets its allowance to zero/);
 await h.node('qsSecurityConfirm').onclick();assert.equal(revoked,1);assert.match(h.html,/Approval revoked/);
});
test('spending-key creation reviews validated limits before authorizing',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeChainId:19480,smartAccountAddress:'0x'+'11'.repeat(20),tokens:{QMS:{balanceWei:1000000000000000000n}},sessionKeysSupported:true,validatorLabel:'ECDSA'});let creates=0;
 h.bridge.actions.buildSessionPolicy=()=>({maxPerTx:10000000000000000n,maxTotal:50000000000000000n,validUntil:2000000000});h.bridge.actions.createSessionKey=()=>{creates++;};
 h.context.openSessionKeys();h.node('qsSkCreate').onclick();assert.equal(creates,0);assert.match(h.html,/Authorize spending key/);assert.match(h.html,/0.01 QMS/);assert.ok(h.nodes.has('qsSecurityConfirm'));
});


test('supported spending keys expose a read-only Refresh action',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,sessionKeysSupported:true,sessionKeys:[]});let refreshes=0;h.bridge.actions.refreshSessionKeys=async()=>{refreshes++;};
 h.context.route='security';h.context.enhancedLiveView();assert.ok(h.nodes.has('qsRefreshSpendingKeys'));await h.node('qsRefreshSpendingKeys').onclick();assert.equal(refreshes,1);assert.equal(h.node('qsRefreshSpendingKeys').disabled,false);
});

test('dApp Connect missing project ID shows setup instead of a connect action',()=>{
 const h=harness();h.bridge.actions.dappSnapshot=()=>({setup:{ready:false,message:'Add VITE_WALLETCONNECT_PROJECT_ID'},sessions:[],pending:null});h.context.openDappConnect();assert.match(h.html,/VITE_WALLETCONNECT_PROJECT_ID/);assert.doesNotMatch(h.html,/id="qsDappPair"/);
});
test('dApp URI input validates live and sessions can be managed',()=>{
 const h=harness();h.bridge.actions.dappSnapshot=()=>({setup:{ready:true},sessions:[],pending:null});h.context.openDappConnect();const input=h.node('qsDappUri'),button=h.node('qsDappPair');assert.equal(button.disabled,true);input.value='https://example.com';input.oninput();assert.equal(button.disabled,true);input.value='wc:test';input.oninput();assert.equal(button.disabled,false);assert.match(h.html,/No connected dApps yet/);
});
test('dApp transaction review shows exact target, wei, calldata and balance before approval',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x'+'11'.repeat(20),activeValidator:'ecdsa',validatorLabel:'ECDSA'});let calls=0;
 h.bridge.helpers.dappBalancePreview=()=> 'QMS balance: 1 -> 0.8 before network fees.';
 h.bridge.actions.approveDapp=async()=>{calls++;};h.bridge.actions.dappSnapshot=()=>({setup:{ready:true},sessions:[],pending:{kind:'request',event:{id:8},metadata:{name:'Example',domain:'example.com'},request:{kind:'transaction',to:'0x'+'22'.repeat(20),value:200000000000000000n,data:'0x12345678'}}});
 h.context.openDappRequest();assert.equal(calls,0);assert.match(h.html,/Review dApp transaction/);assert.match(h.html,/200000000000000000/);assert.match(h.html,/0x12345678/);assert.match(h.html,/1 -&gt; 0.8|1 -> 0.8/);assert.match(h.html,/Confirm transaction/);
});
test('post-quantum dApp message requires explicit one-time-key acknowledgement',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x'+'11'.repeat(20),activeValidator:'hybrid'});h.bridge.actions.dappSnapshot=()=>({setup:{ready:true},sessions:[],pending:{kind:'request',event:{id:9},metadata:{name:'Example',domain:'example.com'},request:{kind:'message',message:'Sign this exact message',payload:'0x1234'}}});h.context.openDappRequest();assert.match(h.html,/Sign this exact message/);assert.match(h.html,/0x1234/);assert.match(h.html,/one-time signing key/);assert.equal(h.node('qsDappApprove').disabled,true);h.node('qsDappLeafConsent').checked=true;h.node('qsDappLeafConsent').onchange();assert.equal(h.node('qsDappApprove').disabled,false);
});

test('Settings clicks and keyboard select the matching panel, active pill and mobile cards',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,address:'0x1111'});h.context.route='settings';h.node('settingsContent');h.node('view');let fits=0;h.context.fitSettings=()=>fits++;
 const tabs=['wallet','security','demo'].map(section=>{const b=h.node('tab-'+section);b.dataset.stab=section;b.classList.toggle=(name,value)=>{if(name==='on')b.active=value;};b.focus=()=>{};b.click=()=>b.onclick();return b;});
 const query=h.context.$,all=h.context.$$;
 h.context.$=selector=>selector.startsWith('.settings-tabs [data-stab=')?tabs.find(b=>selector.includes('"'+b.dataset.stab+'"')):query(selector);
 h.context.$$=selector=>selector==='.settings-tabs [data-stab]'?tabs:all(selector);
 h.context.go=()=>h.context.enhancedLiveView();h.context.enhancedLiveView();
 tabs[1].click();assert.match(h.node('settingsContent').innerHTML,/Vault & backup/);assert.doesNotMatch(h.node('settingsContent').innerHTML,/Custom tokens/);assert.equal(tabs[1].getAttribute('aria-selected'),'true');assert.deepEqual(tabs.map(b=>b.active),[false,true,false]);
 tabs[1].onkeydown({key:'End',preventDefault(){}});assert.match(h.node('settingsContent').innerHTML,/Made for your device/);assert.deepEqual(tabs.map(b=>b.active),[false,false,true]);
 tabs[2].onkeydown({key:'Home',preventDefault(){}});assert.match(h.node('settingsContent').innerHTML,/Custom tokens/);assert.deepEqual(tabs.map(b=>b.active),[true,false,false]);assert.equal(fits,4);
});

test('Batch Activity receipt lists every recipient, amount and token',()=>{
 const h=harness({isConnected:true,smartAccountAddress:'0x'+'11'.repeat(20)});
 h.context.activity.push({type:'batch',title:'Batch sent',txHash:'0xabc',raw:{type:'batch',batch:{rows:[{recipient:'0x'+'22'.repeat(20),amount:'1.123456999',symbol:'QMS'},{recipient:'0x'+'33'.repeat(20),amount:'2',symbol:'USDC'}]}}});
 h.context.inspectActivity(0);assert.match(h.html,/Recipients/);assert.match(h.html,/1.123456/);assert.doesNotMatch(h.html,/1.123456999/);assert.match(h.html,/USDC/);assert.match(h.html,/2222/);assert.match(h.html,/3333/);
});
test('Saved contacts can be added, renamed and deleted in compact dialogs',()=>{
 const account='0x'+'11'.repeat(20),addr='0x'+'22'.repeat(20);const h=harness({isConnected:true,smartAccountAddress:account});let rows=[];
 h.bridge.actions.listContacts=()=>rows;h.bridge.actions.addContact=({name,address,expectedAccount})=>{assert.equal(expectedAccount,account);if(!name)throw Error('Enter a name');rows.push({id:'a',name,addr:address});};
 h.bridge.actions.renameContact=(id,name,scope)=>{assert.equal(scope,account);rows=rows.map(c=>c.id===id?{...c,name}:c);};h.bridge.actions.deleteContact=(id,scope)=>{assert.equal(scope,account);rows=rows.filter(c=>c.id!==id);};
 const all=h.context.$$,del=h.node('delete-contact');del.dataset.delContact='0';h.context.$$=(selector,...args)=>selector==='[data-del-contact]'&&rows.length?[del]:all(selector,...args);
 h.context.openSavedContacts();h.node('qsContactName').value='Alex';h.node('qsContactAddr').value=addr;h.node('qsSaveContact').onclick();assert.match(h.html,/Alex/);
 h.context.openRenameContact(rows[0],account);h.node('qsRenameContactName').value='Sam';h.node('qsRenameContactSave').onclick();assert.match(h.html,/Sam/);
 del.onclick();assert.equal(rows.length,0);assert.match(h.html,/No saved contacts yet/);
});
test('low-key notice opens explicit key-refresh confirmation without submitting',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x'+'11'.repeat(20),activeValidator:'pq',isPq:true});let submitted=0;h.bridge.actions.reseedKeys=async()=>{submitted++;};const button=h.node('rotate-key');h.context.bindNoticeAction('#rotate-key','reseed');button.onclick();assert.match(h.html,/qsSecurityConfirm/);assert.match(h.html,/16 one-time keys/);assert.equal(submitted,0);
});
test('Settings gas status updates live and displays the QMS paymaster deposit',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,isPaymasterSponsored:true,sponsorSendsEnabled:true,paymasterPolicy:{allowlisted:true},paymasterDeposit:'0.123456999'});h.context.route='settings';h.node('settingsContent');h.context.enhancedLiveView();assert.equal(h.node('qsSettingsGasStatus').textContent,'Sponsored (allowlisted)');assert.equal(h.node('qsSettingsGasDeposit').textContent,'Paymaster deposit: 0.123456 QMS');
 h.bridge.state.sponsorSendsEnabled=false;h.bridge.state.paymasterDeposit='2';h.context.paintSettingsGasStatus();assert.equal(h.node('qsSettingsGasStatus').textContent,'Paid from your smart account');assert.equal(h.node('qsSettingsGasDeposit').textContent,'Paymaster deposit: 2 QMS');
 h.context.openPaymaster();assert.match(h.html,/Paid from your smart account/);assert.match(h.html,/2 QMS/);
});

test('Token approvals Refresh always resets after a rejected or synchronously failing read',async()=>{
 for(const action of [async()=>{throw Error('offline');},()=>{throw Error('missing client');}]){
  const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});h.bridge.actions.refreshTokenApprovals=action;const button=h.node('qsApprovalsRefresh');const work=h.context.refreshSecurityApprovals();if(action.constructor.name==='AsyncFunction')assert.equal(button.disabled,true);await work;assert.equal(button.disabled,false);assert.equal(button.textContent,'Refresh');
 }
});
test('Recovery separates setup and restore, validates passphrases, and commits only a generated root',async()=>{
 const owner='0x'+'11'.repeat(20),account='0x'+'22'.repeat(20),root='0x'+'aa'.repeat(32);const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,address:owner,smartAccountAddress:account,activeChainId:19480,recoveryState:{supported:true,configured:false}});const calls=[];
 h.bridge.actions.generateRecoveryBackup=async pass=>{calls.push('generate');assert.equal(pass,'abcdefghij');return {recoveryRoot:root};};h.bridge.actions.commitRecoveryRoot=async value=>{calls.push('commit');assert.equal(value,root);return {txHash:'0xconfirmed'};};
 h.context.openRecovery();assert.match(h.html,/qs-recovery-summary/);assert.match(h.html,/Set up recovery/);assert.doesNotMatch(h.html,/id="qsRecFile"/);assert.equal(h.node('qsRecCommit').disabled,true);assert.equal(h.node('qsRecGen').disabled,true);
 const pass=h.node('qsRecPass');pass.value='abcdefghi';pass.oninput();assert.equal(h.node('qsRecGen').disabled,true);pass.value='abcdefghij';pass.oninput();assert.equal(h.node('qsRecGen').disabled,false);h.node('qsRecPassReveal').onclick();assert.equal(pass.type,'text');h.node('qsRecPassReveal').onclick();assert.equal(pass.type,'password');
 await h.node('qsRecGen').onclick();assert.deepEqual(calls,['generate']);assert.equal(h.node('qsRecCommit').disabled,false);assert.match(h.html,/Backup downloaded/);await h.node('qsRecCommit').onclick();assert.deepEqual(calls,['generate','commit']);
 h.node('qsRecRestoreTab').onclick();assert.match(h.html,/id="qsRecFile"[^>]*hidden/);assert.doesNotMatch(h.html,/id="qsRecGen"/);assert.equal(h.node('qsRecRun').disabled,true);
});
test('Recovery custom picker shows filename, requires a passphrase and passes exact JSON to the existing recovery action',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,recoveryState:{supported:true,configured:true}});let recovered=0;h.bridge.actions.recoverPqRoot=async(doc,pass)=>{assert.equal(doc.version,1);assert.equal(pass,'backup-pass');recovered++;return {};};
 h.context.openRecovery('restore');const file={name:'recovery-backup.json',size:120,text:async()=>JSON.stringify({version:1})};h.node('qsRecFile').files=[file];h.node('qsRecFile').onchange();assert.equal(h.node('qsRecFilename').textContent,file.name);assert.equal(h.node('qsRecRun').disabled,true);h.node('qsRecUnlock').value='backup-pass';h.node('qsRecUnlock').oninput();assert.equal(h.node('qsRecRun').disabled,false);assert.equal(recovered,0);await h.node('qsRecRun').onclick();assert.equal(recovered,1);
});
test('Recovery rejects invalid backup files without invoking recovery',()=>{
 const h=harness({recoveryState:{supported:true}});h.context.openRecovery('restore');h.node('qsRecFile').files=[{name:'image.png',size:100}];h.node('qsRecFile').onchange();assert.equal(h.node('qsRecRun').disabled,true);assert.match(h.node('qsRecRestoreHint').textContent,/JSON/);
});
test('Closing a pending send minimizes it without cancelling, reopening, or resubmitting',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,address:'0x'+'11'.repeat(20),smartAccountAddress:'0x'+'22'.repeat(20)});let resolve,calls=0;h.bridge.actions.submitReview=()=>{calls++;return new Promise(r=>resolve=r);};h.context.pending={kind:'send',sym:'QMS',exactAmount:'0.2',to:'0x'+'33'.repeat(20),changes:[]};
 const work=h.context.runSigning();const dock=h.node('qsOperationDock');h.context.closeModal();assert.equal(h.open,false);assert.equal(dock.hidden,false);assert.match(dock.innerHTML,/Confirm or reject in your wallet/);const hash='0x'+'aa'.repeat(32);h.events['qs:tx-stage']({detail:{stage:'submitted',txHash:hash}});assert.match(dock.innerHTML,/Waiting for QMS Testnet/);assert.equal(h.open,false);resolve({txHash:hash});await work;assert.equal(calls,1);assert.equal(h.open,false);assert.match(dock.innerHTML,/Transfer confirmed/);h.node('qsOpenOperation').onclick();assert.match(h.html,/Transfer confirmed/);assert.equal(calls,1);
});
test('A minimized rejected send stays dismissed and reports declined instead of confirmed',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x'+'22'.repeat(20)});let reject;h.bridge.actions.submitReview=()=>new Promise((_,r)=>reject=r);h.context.pending={kind:'send',sym:'QMS',exactAmount:'0.2',changes:[]};const work=h.context.runSigning();const dock=h.node('qsOperationDock');h.context.closeModal();reject(Object.assign(Error('Rejected in wallet'),{code:4001}));await work;assert.equal(h.open,false);assert.match(dock.innerHTML,/Request declined/);assert.doesNotMatch(dock.innerHTML,/Transaction confirmed/);
});

test('Deposit continues in the status card after closing, and confirms only when its promise resolves',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,address:'0x'+'11'.repeat(20),smartAccountAddress:'0x'+'22'.repeat(20),activeChainId:19480,ownerBalanceWei:1000000000000000000n,tokens:{QMS:{balanceWei:0n}}});let resolve,calls=0;h.bridge.actions.depositFromWallet=()=>{calls++;return new Promise(r=>resolve=r);};h.context.openDepositModal();h.node('qsDepositAmount').value='.1';h.node('qsDepositAmount').oninput();const work=h.node('qsDepositSubmit').onclick();const dock=h.node('qsOperationDock');h.context.closeModal();assert.equal(h.open,false);assert.match(dock.innerHTML,/Depositing QMS/);assert.doesNotMatch(dock.innerHTML,/Deposit confirmed/);h.events['qs:tx-stage']({detail:{kind:'deposit',stage:'submitted',txHash:'0xdeposit'}});assert.equal(h.open,false);assert.match(dock.innerHTML,/Waiting for QMS Testnet confirmation/);resolve({txHash:'0xdeposit'});await work;assert.equal(calls,1);assert.equal(h.open,false);assert.match(dock.innerHTML,/Deposit confirmed/);
});


test('Light wallet dialogs pair light surfaces with readable semantic text, including Receive actions',()=>{
 const css=fs.readFileSync(new URL('../wallet-flow.css',import.meta.url),'utf8');
 assert.match(css,/\[data-theme="light"\] \.modal:is\(\.qs-flow-shell,\.qs-square-shell,\.qs-intro-shell\)\{\s*background:var\(--qs-light-surface\);color:var\(--ink\)/);
 assert.match(css,/\[data-theme="light"\] \.modal\.qs-square-shell \.m-actions\{background:var\(--qs-light-surface\)/);
 assert.match(css,/\.modal\.qs-recv-square \.qs-recv-addr\{\s*background:var\(--qs-light-inset\);color:var\(--ink\)/);
 assert.match(css,/\[data-theme="light"\] \.modal \.btn\.ghost\{background:var\(--qs-light-inset\);color:var\(--ink-2\)/);
 assert.match(css,/\.qs-discovery-warn p\{[^}]*color:var\(--ink,#eee\)/);
 assert.match(css,/\[data-theme="light"\] \.qs-discovery-warn p\{color:var\(--ink,#282a26\)/);
 assert.match(css,/\.qs-discovery-warn \.btn\.primary\{background:#315d4b;color:#f5f8f2/);
 assert.match(css,/\[data-theme="light"\] \.qs-discovery-warn \.btn\.primary\{background:#315d4b;color:#f5f8f2/);
 assert.match(css,/\[data-theme="dark"\] \.qs-discovery-warn \.btn\.primary\{background:#efeee9;color:#161616/);
});
test('Light wallet text palette meets WCAG AA contrast on both dialog surfaces',()=>{
 const css=fs.readFileSync(new URL('../wallet-flow.css',import.meta.url),'utf8');
 const palette=css.slice(css.indexOf('/* Light mode uses one readable surface'));
 const token=name=>{const value=palette.match(new RegExp('--'+name+':(#[0-9a-f]{6})[;}]'));assert.ok(value,name);return value[1];};
 const luminance=hex=>hex.slice(1).match(/../g).map(c=>parseInt(c,16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((v,c,i)=>v+c*[.2126,.7152,.0722][i],0);
 const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
 for(const surface of ['qs-light-surface','qs-light-inset'])for(const text of ['ink','ink-2','muted','faint','pink','green','red','amber'])assert.ok(contrast(token(text),token(surface))>=4.5,text+' on '+surface);
 assert.ok(contrast('#ffffff',token('pink'))>=4.5,'white primary button label');
});


test('spending-key form validates amounts and rechecks the live smart-account balance',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeChainId:19480,smartAccountAddress:'0x'+'11'.repeat(20),sessionKeysSupported:true,tokens:{QMS:{balanceWei:1000000000000000000n}}});h.context.openSessionKeys();
 const per=h.node('qsSkPer'),total=h.node('qsSkTotal'),button=h.node('qsSkCreate');assert.equal(button.disabled,false);assert.match(h.node('qsSkSummary').textContent,/0.01 QMS per transfer/);
 per.value='0';per.oninput();assert.equal(button.disabled,true);assert.match(h.node('qsSkPerError').textContent,/greater than zero/);assert.ok(h.node('qsSkReason').textContent);
 per.value='0.1';per.oninput();assert.equal(button.disabled,true);assert.match(h.node('qsSkPerError').textContent,/bigger than/);
 total.value='0.5';total.oninput();assert.equal(button.disabled,false);assert.match(h.node('qsSkSummary').textContent,/0.5 QMS total/);
 h.bridge.state.tokens.QMS.balanceWei=100000000000000000n;h.events['qs:bridge-update']();assert.equal(button.disabled,true);assert.match(h.node('qsSkTotalError').textContent,/smart account/);
});
test('spending-key recipient toggle validates addresses and picks saved contacts without signing',()=>{
 const address='0x'+'22'.repeat(20),h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeChainId:19480,smartAccountAddress:'0x'+'11'.repeat(20),sessionKeysSupported:true,tokens:{QMS:{balanceWei:1000000000000000000n}},contacts:[{name:'Alex',addr:address}]});h.context.openSessionKeys();
 h.node('qsSkOnly').onclick();assert.equal(h.node('qsSkToWrap').hidden,false);assert.equal(h.node('qsSkCreate').disabled,true);assert.match(h.node('qsSkToError').textContent,/valid 0x/);
 h.node('qsSkContact').value=address;h.node('qsSkContact').onchange();assert.equal(h.node('qsSkTo').value,address);assert.equal(h.node('qsSkCreate').disabled,false);assert.match(h.node('qsSkSummary').textContent,/only to 0x2222/);
 h.node('qsSkTo').value='broken';h.node('qsSkTo').oninput();assert.equal(h.node('qsSkCreate').disabled,true);h.node('qsSkAny').onclick();assert.equal(h.node('qsSkToWrap').hidden,true);assert.equal(h.node('qsSkCreate').disabled,false);assert.match(h.node('qsSkSummary').textContent,/to any recipient/);
});
test('spending-key presets update limits and Custom reveals the hours field',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeChainId:19480,smartAccountAddress:'0x'+'11'.repeat(20),sessionKeysSupported:true,tokens:{QMS:{balanceWei:1000000000000000000n}}});
 const duration=['1','6','24','168','custom'].map((value,i)=>{const b=h.node('testDuration'+i);b.dataset.skDuration=value;return b;});
 const amounts=[['per','0.1'],['total','0.5']].map(([kind,value],i)=>{const b=h.node('testAmount'+i);b.dataset.skAmount=kind;b.dataset.value=value;return b;});
 const previous=h.context.$$;h.context.$$=(selector,...args)=>selector==='[data-sk-duration]'?duration:selector.includes('[data-sk-amount]')?amounts:previous(selector,...args);
 h.context.openSessionKeys();duration[3].onclick();assert.equal(h.node('qsSkHours').value,'168');assert.equal(h.node('qsSkCustom').hidden,true);assert.match(h.node('qsSkSummary').textContent,/7 days/);
 duration[4].onclick();assert.equal(h.node('qsSkCustom').hidden,false);h.node('qsSkHours').value='0';h.node('qsSkHours').oninput();assert.equal(h.node('qsSkCreate').disabled,true);
 duration[1].onclick();assert.equal(h.node('qsSkCustom').hidden,true);assert.equal(h.node('qsSkCreate').disabled,false);
 amounts[0].onclick();assert.equal(h.node('qsSkCreate').disabled,true);amounts[1].onclick();assert.equal(h.node('qsSkCreate').disabled,false);assert.match(h.node('qsSkSummary').textContent,/0.1 QMS per transfer, 0.5 QMS total/);
});

test('token detail truncates balance, copies the exact value, and renders real chart data',async()=>{
 const h=harness({tokens:{QMS:{sym:'QMS',name:'QMS',decimals:18,balanceWei:2299998999999999999n,balanceExact:'2.299998999999999999',price:.5}}});
 h.bridge.actions.loadAssetChart=async()=>({points:[{time:1000,price:.5},{time:2000,price:.6}],volumes:[],volumeAvailable:false,sampled:false});
 h.context.inspectAsset('QMS');await new Promise(resolve=>setImmediate(resolve));
 assert.ok(h.html.includes('2.299998</span>'));assert.match(h.html,/2.299998999999999999 QMS/);assert.ok(h.node('qsAssetReceive').onclick);assert.match(h.node('qsAssetChart').innerHTML,/<svg/);assert.equal(h.node('qsAssetMetricToggle').hidden,true);
 await h.node('qsAssetCopyBalance').onclick();assert.ok(h.calls.includes('copy:2.299998999999999999'));
});
test('token detail shows an honest no-history state and hides unavailable volume',async()=>{
 const h=harness({tokens:{CUSTOM:{name:'Custom',decimals:18,balanceWei:0n}}});h.bridge.actions.loadAssetChart=async()=>{throw Error('No pool');};h.context.inspectAsset('CUSTOM');await new Promise(resolve=>setImmediate(resolve));assert.match(h.node('qsAssetChart').innerHTML,/No QWAP price history/);assert.equal(h.node('qsAssetMetricToggle').hidden,true);
});

test('asset spot price appears while history is pending and survives a history error',async()=>{
 const h=harness({tokens:{QMS:{name:'QMS',decimals:18,balanceWei:1000000000000000000n,price:.5}}});let failHistory;
 h.bridge.actions.loadAssetChart=()=>new Promise((_,reject)=>{failHistory=reject;});
 h.bridge.actions.loadAssetSpot=async()=>({price:.6,asOf:3000});
 h.context.inspectAsset('QMS');await new Promise(resolve=>setImmediate(resolve));
 assert.match(h.node('qsAssetPrice').textContent,/0\.6/);assert.match(h.node('qsAssetFreshness').textContent,/Current reserves/);
 assert.match(h.node('qsAssetChart').innerHTML,/Loading pool history/);assert.doesNotMatch(h.node('qsAssetChart').innerHTML,/<path|linearGradient/);
 failHistory(Error('Network busy'));await new Promise(resolve=>setImmediate(resolve));
 assert.match(h.node('qsAssetPrice').textContent,/0\.6/);assert.equal(typeof h.node('qsAssetHistoryRetry').onclick,'function');assert.equal(h.node('qsAssetMarketRefresh').disabled,false);
});

test('asset history refresh ignores an older request and actions keep the selected token',async()=>{
 const h=harness({tokens:{USDC:{name:'USD Coin',decimals:6,balanceWei:1000000n,price:1}}}),requests=[];
 h.bridge.actions.loadAssetChart=(_sym,range,options)=>new Promise(resolve=>requests.push({range,options,resolve}));
 h.context.inspectAsset('USDC');h.node('qsAssetMarketRefresh').onclick();assert.equal(requests.length,2);assert.equal(requests[0].options.signal.aborted,true);
 requests[1].resolve({points:[{time:1000,price:1},{time:2000,price:1.1}],volumes:[],volumeAvailable:false});await new Promise(resolve=>setImmediate(resolve));
 requests[0].resolve({points:[{time:1000,price:1},{time:2000,price:4}],volumes:[],volumeAvailable:false});await new Promise(resolve=>setImmediate(resolve));
 assert.match(h.node('qsAssetPrice').textContent,/1\.1/);h.node('qsAssetSend').onclick();assert.equal(h.context.sendState.sym,'USDC');assert.ok(h.calls.includes('go:send'));
});

test('receipt visual states distinguish a pending or reverted record from confirmation',()=>{
 const h=harness({smartAccountAddress:'0x'+'11'.repeat(20)});
 for(const [raw,status]of [[{status:'pending'},'pending'],[{success:false},'reverted'],[{},'confirmed']]){
  h.context.activity=[{title:'Sent QMS',val:'-0.5 QMS',txHash:'0x'+'22'.repeat(32),raw}];h.context.inspectActivity(0);
  assert.ok(h.html.includes('data-status="'+status+'"'));assert.match(h.html,/Balance change/);assert.match(h.html,/aria-label="Copy receipt"/);
 }
});
test('signup selection passes each initial protection to the create bridge only after confirmation',async()=>{
 for(const mode of ['ecdsa','pq','hybrid']){
  const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:false,mustCreate:true,address:'0x'+'11'.repeat(20),factoryPredictedAddress:'0x'+'22'.repeat(20),ownerBalanceRaw:1});let picked=null;
  h.bridge.actions.deployAccount=async opts=>{picked=opts.protection;Object.assign(h.bridge.state,{isAccountDeployed:true,mustCreate:false,activeValidator:mode});return {accountAddress:'0x'+'22'.repeat(20)};};
  h.context.openOnboardingModal('create');h.node('qsSignup_'+mode).onclick();assert.equal(picked,null);assert.match(h.html,/Recommended/);if(mode!=='ecdsa')assert.match(h.html,/64 one-time keys/);await h.node('qsDeployBtn').onclick();assert.equal(picked,mode);
 }
});


test('v2 upgrade binds every protection choice and creates only after explicit confirmation',async()=>{
 for(const mode of ['ecdsa','pq','hybrid']){
  const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x'+'22'.repeat(20),protocolVersion:2});
  const previous=h.context.$$;
  h.context.$$=(selector,...args)=>selector==='[data-signup-mode]'?['ecdsa','pq','hybrid'].map(id=>{const b=h.node('qsSignup_'+id);b.dataset.signupMode=id;return b;}):previous(selector,...args);
  const created=[];h.bridge.actions.deployAccount=async options=>{created.push({...options});return {accountAddress:'0x'+'33'.repeat(20)};};
  assert.doesNotThrow(()=>h.context.openV3Upgrade());
  assert.equal(typeof h.node('qsUpgradeCreate').onclick,'function');
  h.node('qsSignup_'+mode).onclick();assert.equal(created.length,0);
  assert.ok(h.html.includes('data-signup-mode="'+mode+'" class="qs-signup-option is-selected"'));
  await h.node('qsUpgradeCreate').onclick();assert.equal(created.length,1);assert.equal(created[0].protection,mode);assert.equal(created[0].upgradeToV3,true);
  assert.match(h.html,/Your v2 funds have not moved/);assert.equal(typeof h.node('qsUpgradeMove').onclick,'function');
 }
});

test('v2 upgrade cancellation closes without creating or moving funds',()=>{
 const h=harness({isConnected:true,isAccountDeployed:true,smartAccountAddress:'0x'+'22'.repeat(20)});
 h.context.openV3Upgrade();h.node('qsUpgradeCancel').onclick();assert.equal(h.open,false);assert.deepEqual(h.calls,[]);
});


test('QMS move review clearly identifies both accounts and shows balance changes before explicit confirmation',async()=>{
 const from='0x'+'11'.repeat(20),to='0x'+'22'.repeat(20),h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,protocolVersion:3,smartAccountAddress:to,legacyAccountAddress:from,tokens:{QMS:{balanceWei:1000000000000000000n}}});
 const plan={from,to,balanceWei:'2500000000000000000',reserveWei:'100000000000000000',amountWei:'2400000000000000000'};let moves=0;
 h.bridge.actions.previewLegacyMove=async destination=>{assert.equal(destination,to);return plan;};h.bridge.actions.rescueLegacyFunds=async(destination,review)=>{moves++;assert.equal(destination,to);assert.equal(review,plan);return {txHash:'0xmove'};};
 h.context.openMigrateFunds();assert.match(h.html,/From your previous account/);assert.match(h.html,/To your new account/);assert.ok(h.html.includes(from));assert.ok(h.html.includes(to));assert.equal(moves,0);
 h.node('qsMigDest').value=to;await h.node('qsMigGo').onclick();assert.match(h.html,/2.4 QMS/);assert.match(h.html,/0.1 QMS/);assert.match(h.html,/3.4 QMS/);assert.match(h.html,/Other tokens and pending switches stay/);assert.equal(moves,0);
 await h.node('qsMigConfirm').onclick();assert.equal(moves,1);assert.match(h.html,/QMS move confirmed/);assert.match(h.html,/View Activity/);
});

test('QMS move identifies a custom destination honestly and requires a missing backup to be restored',async()=>{
 const from='0x'+'11'.repeat(20),to='0x'+'22'.repeat(20),custom='0x'+'33'.repeat(20),h=harness({isConnected:true,isAccountDeployed:true,protocolVersion:3,smartAccountAddress:to,legacyAccountAddress:from,legacyWotsSeedMissing:true});
 h.context.openMigrateFunds();assert.equal(h.node('qsMigGo').disabled,true);assert.match(h.html,/Restore the matching W-OTS/);
 assert.match(h.context.migrationRoute(from,custom),/To selected address/);assert.doesNotMatch(h.context.migrationRoute(from,custom),/>v3</);
});


test('stale migration reviews offer Activity or a new review without implying an on-chain failure',async()=>{
 const from='0x'+'11'.repeat(20),to='0x'+'22'.repeat(20),h=harness({isConnected:true,isAccountDeployed:true,protocolVersion:3,smartAccountAddress:to,legacyAccountAddress:from});
 h.bridge.actions.previewLegacyMove=async()=>({from,to,balanceWei:'100',amountWei:'90',reserveWei:'10'});h.bridge.actions.rescueLegacyFunds=async()=>{throw Object.assign(Error('This review expired after two minutes.'),{code:'MOVE_REVIEW_EXPIRED'});};
 h.context.openMigrateFunds();h.node('qsMigDest').value=to;await h.node('qsMigGo').onclick();await h.node('qsMigConfirm').onclick();assert.match(h.html,/Review needs updating/);assert.match(h.html,/did not request a signature or send a transaction/);assert.doesNotMatch(h.html,/Wait a moment/);assert.equal(typeof h.node('qsMigReviewAgain').onclick,'function');h.node('qsMigActivity').onclick();assert.ok(h.calls.includes('go:activity'));
});


test('Home renders exact truncated balances and sizes long numbers without changing their value',()=>{
 const source=fs.readFileSync(new URL('../wallet-controller.js',import.meta.url),'utf8'),start=source.indexOf('  function patchLiveNumbers()'),end=source.indexOf('// LIVE_FLOW_ENHANCEMENTS',start);
 for(const [raw,expected]of [[2299998999999999999n,'2.299998'],[12345678123456000000000000n,'12345678.123456']]){
  const properties={},balance={style:{setProperty:(key,value)=>{properties[key]=value;}},innerHTML:''},card={},token={sym:'QMS',bal:Number(raw)/1e18,balanceWei:raw,decimals:18,price:0};
  const context={liveState:{isConnected:true},TOKENS:{QMS:token},route:'home',activity:[],patchLiveView(){},getBridge:()=>({helpers:{assetBalanceView}}),tradeEl:()=>null,htmlEscape:value=>value,$:(selector,node)=>selector==='.nm small'?{textContent:'QMS'}:selector==='.bal b'?balance:null,$$:()=>[card]};
  vm.createContext(context);vm.runInContext(source.slice(start,end)+';patchLiveNumbers();',context);
  assert.ok(balance.innerHTML.includes('>'+expected+'</span>'));assert.equal(properties['--qs-number-length'],String(expected.length));assert.match(balance.innerHTML,/qs-balance-unit/);
 }
});

test('Home dollar prefix appears only with an available connected USD estimate',()=>{
 const source=fs.readFileSync(new URL('../wallet-controller.js',import.meta.url),'utf8'),start=source.indexOf('  function patchLiveNumbers()'),end=source.indexOf('// LIVE_FLOW_ENHANCEMENTS',start);
 const currency={hidden:true},unit={},total={textContent:'',style:{setProperty(){}},parentElement:{querySelector:()=>unit}},state={isConnected:true};
 const context={liveState:state,TOKENS:{QMS:{price:.5}},route:'home',activity:[],patchLiveView(){},getBridge:()=>({}),tradeEl:()=>null,totalUsd:()=>.21,fmt:n=>n.toFixed(2),$:selector=>selector==='#totalBig'?total:selector==='#qsPortfolioCurrency'?currency:null,$$:()=>[]};
 vm.createContext(context);vm.runInContext(source.slice(start,end)+';patchLiveNumbers();',context);
 assert.equal(total.textContent,'0.21');assert.equal(currency.hidden,false);assert.equal(unit.textContent,'USD');
 state.isConnected=false;vm.runInContext('patchLiveNumbers()',context);assert.equal(currency.hidden,true);assert.equal(total.textContent,'\u2014');
 state.isConnected=true;context.TOKENS.QMS.price=0;vm.runInContext('patchLiveNumbers()',context);assert.equal(currency.hidden,true);assert.equal(unit.textContent,'USD unavailable');
});


test('recovery commit refreshes configured state and replaces the waiting button',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,protocolVersion:3,address:'0x'+'11'.repeat(20),smartAccountAddress:'0x'+'22'.repeat(20),activeChainId:19480,recoveryState:{supported:true,configured:false}}),root='0x'+'ab'.repeat(32);
 h.bridge.actions.generateRecoveryBackup=async()=>({recoveryRoot:root});h.bridge.actions.commitRecoveryRoot=async()=>({txHash:'0xconfirmed',recoveryState:{supported:true,configured:true,recoveryRoot:root,recoveryEpoch:2,remainingCount:64}});
 h.context.openRecovery();h.node('qsRecPass').value='abcdefghij';h.node('qsRecPass').oninput();await h.node('qsRecGen').onclick();await h.node('qsRecCommit').onclick();assert.match(h.html,/Configured/);assert.match(h.html,/Clear recovery/);assert.ok(h.html.includes(root));assert.doesNotMatch(h.html,/Waiting for your wallet/);
});

test('direct wrap review has no exchange slippage or 30-second quote language',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,activeValidator:'ecdsa'});h.bridge.actions.prepareReview=async()=>({kind:'swap',from:'QMS',to:'WQMS',exactAmount:'1',quotedOutExact:'1',quotedMinExact:'1',createdAt:Date.now(),quote:{mode:'wrap'},changes:[]});await h.context.openPreview({kind:'swap',from:'QMS',to:'WQMS',title:'Review swap',amtIn:'1'});assert.match(h.html,/Review wrap/);assert.doesNotMatch(h.html,/Max slippage|Quote lasts 30 seconds|1% slippage|<h3>Swap details/);
});


test('Security reload restores the complete Hybrid meter after unknown generation and stale ECDSA markup',()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,protocolVersion:2,accountGenerationLoading:true,validatorLoading:true,keyDataLoading:true,activeValidator:'ecdsa',isPq:false,signaturesLeft:16});const meter={innerHTML:'old ECDSA explanation'},orig=h.context.$;h.context.$=selector=>selector==='.sh-meter'?meter:orig(selector);h.context.route='security';h.context.enhancedLiveView();assert.match(meter.innerHTML,/Syncing keys/);assert.doesNotMatch(meter.innerHTML,/of 16|ECDSA does not/);assert.doesNotMatch(h.node('engineCard').innerHTML,/Move to v3/);
 Object.assign(h.bridge.state,{protocolVersion:3,keysPerBatch:64,accountGenerationLoading:false,validatorLoading:false,keyDataLoading:false,activeValidator:'hybrid',validatorLabel:'Hybrid',isPq:true,signaturesLeft:62});h.node('reseedBtn').style={};h.context.enhancedLiveView();assert.match(meter.innerHTML,/>62</);assert.match(meter.innerHTML,/of 64 left/);assert.equal((meter.innerHTML.match(/<i class=/g)||[]).length,64);assert.equal(h.node('reseedBtn').disabled,false);assert.match(h.node('keysCard').innerHTML,/64 keys per batch/);
});

test('recovery commit stays configured across a stale bridge repaint and releases its modal lock',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,protocolVersion:3,address:'0x'+'11'.repeat(20),smartAccountAddress:'0x'+'22'.repeat(20),activeChainId:19480,recoveryState:{supported:true,configured:false}}),root='0x'+'ab'.repeat(32);let resolve;h.bridge.actions.generateRecoveryBackup=async()=>({recoveryRoot:root});h.bridge.actions.commitRecoveryRoot=()=>new Promise(r=>resolve=r);h.context.openRecovery();h.node('qsRecPass').value='abcdefghij';h.node('qsRecPass').oninput();await h.node('qsRecGen').onclick();const pending=h.node('qsRecCommit').onclick();resolve({txHash:'0xconfirmed',recoveryState:{supported:true,configured:true,recoveryRoot:root,recoveryEpoch:3,remainingCount:64}});await pending;h.bridge.state.recoveryState={supported:true,configured:false};h.context.openRecovery();assert.match(h.html,/Configured/);assert.match(h.html,/Clear recovery/);assert.match(h.html,/64 \/ 64/);h.context.closeModal();h.flushTimeouts();assert.equal(h.open,false);
});

for(const kind of ['send','security'])test(kind+' success receipt settles progress before slow refresh finishes and Escape stays dismissed',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,address:'0x'+'11'.repeat(20),smartAccountAddress:'0x'+'22'.repeat(20),activeValidator:'hybrid',protocolVersion:2});let resolve,work;
 if(kind==='send'){h.bridge.actions.submitReview=()=>new Promise(r=>resolve=r);h.context.pending={kind:'send',sym:'QMS',exactAmount:'0.1',to:'0x'+'33'.repeat(20),changes:[]};work=h.context.runSigning();}else{h.bridge.actions.executePendingSwitch=()=>new Promise(r=>resolve=r);h.context.confirmSecurity('Activate protection','Activate','executePendingSwitch');work=h.node('qsSecurityConfirm').onclick();}
 const hash='0x'+'ab'.repeat(32);h.events['qs:tx-stage']({detail:{stage:'submitted',txHash:hash}});h.events['qs:tx-stage']({detail:{stage:'success',txHash:hash}});assert.doesNotMatch(h.html,/Transaction submitted, confirming/);assert.match(h.html,/Confirmed on QMS Testnet/);h.events.keydown({key:'Escape'});h.flushTimeouts();assert.equal(h.open,false);resolve({txHash:hash});await work;assert.equal(h.open,false);
});

test('topbar and sidebar never show a guessed 16-key batch while a cached v3 wallet loads',()=>{
 const source=fs.readFileSync(new URL('../wallet-controller.js',import.meta.url),'utf8'),start=source.indexOf('  function updateChrome()'),end=source.indexOf('  function captureDrafts()',start),button={innerHTML:''},pq={},title={},caption={};const st={isConnected:true,isAccountDeployed:true,accountGenerationLoading:true,keyDataLoading:true,activeValidator:'ecdsa',signaturesLeft:16,keysPerBatch:null};
 const context={getBridge:()=>({}),liveState:st,activity:[],renderLeaves:()=>{},emojiBadge:()=>'',go(){},$:selector=>selector==='#leafChip'?{closest:()=>button}:selector==='.pq-card'?pq:selector==='.v'?title:selector==='small'?caption:null};vm.createContext(context);vm.runInContext(source.slice(start,end)+';updateChrome();',context);assert.match(button.innerHTML,/Syncing protection/);assert.equal(title.textContent,'Syncing protection');assert.doesNotMatch(button.innerHTML,/16|64/);
});

test('failed lookup chrome shows No account yet with the owner address',()=>{
 const source=fs.readFileSync(new URL('../wallet-controller.js',import.meta.url),'utf8'),start=source.indexOf('  function updateChrome()'),end=source.indexOf('  function captureDrafts()',start);
 const owner='0x'+'11'.repeat(20),predicted='0x'+'22'.repeat(20),acctBtn={querySelector:()=>null},leafChip={closest:()=>leafChip,innerHTML:''},pq={querySelector:()=>null},title={},caption={},metaB={},metaSmall={};
 const st={isConnected:true,isAccountDeployed:false,accountLookupNotFound:true,address:owner,smartAccountAddress:predicted,isAccountStateLoading:false};
 const context={getBridge:()=>({helpers:{accountLookupIdentity:s=>({missing:true,label:'No account yet',address:s.address})}}),liveState:st,activity:[],renderLeaves:()=>{},emojiBadge:()=>'',short:v=>v.slice(0,6)+'…'+v.slice(-4),go(){},$:selector=>selector==='#acctBtn'?acctBtn:selector==='#leafChip'?leafChip:selector==='.pq-card'?pq:selector==='.v'?title:selector==='small'?caption:selector==='.meta b'?metaB:selector==='.meta small'?metaSmall:null};
 vm.createContext(context);vm.runInContext(source.slice(start,end)+';updateChrome();',context);
 assert.equal(metaB.textContent,'No account yet');
 assert.match(metaSmall.textContent,/0x1111/);
 assert.doesNotMatch(metaSmall.textContent,/0x2222|Checking account/);
 assert.match(leafChip.innerHTML,/No account yet/);
 assert.equal(title.textContent,'No account yet');
});


test('keys card never prints a null count and patchLiveView defines lookup identity',()=>{
 const source=fs.readFileSync(new URL('../wallet-controller.js',import.meta.url),'utf8'),start=source.indexOf('  function patchLiveView()'),end=source.indexOf('  function patchLiveNumbers()');
 const el=()=>({textContent:'',innerHTML:'',style:{},onclick:null,parentElement:null,querySelector:()=>null});
 const kn=el();kn.innerHTML='<b>null</b><span>of 16 available</span>';const kl=el();const keysCard=el();
 const st={isConnected:true,isAccountDeployed:true,isPq:true,activeValidator:'hybrid',signaturesLeft:null,keysPerBatch:64,keyDataLoading:false,accountGenerationLoading:false,validatorLoading:false};
 const context={liveState:st,route:'home',TOKENS:{},updateChrome(){},getBridge:()=>({helpers:{accountLookupIdentity:()=>({missing:false})}}),$:sel=>sel==='.keys'?keysCard:sel==='.keys-l'?kl:sel==='.keys-n'?kn:sel==='#totalBig'?null:el(),$$:()=>[],short:v=>v,emojiBadge:()=>'',openOnboardingModal(){}};
 context.htmlEscape=value=>String(value);
 vm.createContext(context);vm.runInContext(source.slice(start,end)+';patchLiveView();',context);
 assert.match(kn.innerHTML,/Syncing keys/);assert.doesNotMatch(kn.innerHTML,/null/);
 st.signaturesLeft=62;st.keyDataLoading=false;vm.runInContext('patchLiveView()',context);
 assert.match(kn.innerHTML,/>62</);assert.match(kn.innerHTML,/of 64 available/);
});
test('live leaf renderer survives missing loading labels and restores all 64 sidebar bars',()=>{
 const source=fs.readFileSync(new URL('../wallet-controller.js',import.meta.url),'utf8'),start=source.indexOf('  renderLeaves=function(){'),end=source.indexOf('\n  };',start)+5,leaves={},chip={};const context={getBridge:()=>({}),liveState:{isPq:true,keysPerBatch:64,signaturesLeft:63},$:selector=>selector==='#leaves'?leaves:selector==='#leafChip'?chip:null};vm.createContext(context);vm.runInContext(source.slice(start,end)+';renderLeaves();',context);assert.equal((leaves.innerHTML.match(/<i /g)||[]).length,64);assert.equal(chip.textContent,'63/64');
});


test('sidebar footer shows account status after discovery and never stays on Loading',()=>{
 const source=fs.readFileSync(new URL('../wallet-controller.js',import.meta.url),'utf8'),start=source.indexOf('  function updateChrome()'),end=source.indexOf('  function captureDrafts()',start),footer={innerHTML:''};
 const account='0x'+'22'.repeat(20);
 const state={ready:true,isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:account,isActionLoading:true,tokenBalancesLoading:true,keyDataLoading:true};
 const context={getBridge:()=>({helpers:{sidebarFooterStatus}}),liveState:state,activity:[],renderLeaves(){},$:selector=>selector==='.demo-note'?footer:null};vm.createContext(context);vm.runInContext(source.slice(start,end),context);
 const paint=()=>vm.runInContext('updateChrome()',context);
 paint();assert.match(footer.innerHTML,/Account ready/);assert.doesNotMatch(footer.innerHTML,/Loading/);
 state.protocolVersion=2;paint();assert.match(footer.innerHTML,/v2 account/);assert.doesNotMatch(footer.innerHTML,/Loading/);
 Object.assign(state,{isAccountDeployed:false,smartAccountAddress:'',protocolVersion:undefined,accountLookupNotFound:true,isAccountStateLoading:false});paint();assert.match(footer.innerHTML,/No account/);assert.doesNotMatch(footer.innerHTML,/Loading/);
 Object.assign(state,{accountLookupNotFound:false,isAccountStateLoading:true,accountLookupSlow:true});paint();assert.match(footer.innerHTML,/Still checking/);assert.doesNotMatch(footer.innerHTML,/Loading/);
 Object.assign(state,{accountLookupSlow:false,accountLookupError:'RPC down'});paint();assert.match(footer.innerHTML,/Lookup failed/);assert.doesNotMatch(footer.innerHTML,/Loading/);
});

const executeAbi=[{type:'function',name:'execute',inputs:[{name:'target',type:'address'},{name:'value',type:'uint256'},{name:'data',type:'bytes'}],outputs:[{name:'result',type:'bytes'}]}];
const erc20TransferAbi=[{type:'function',name:'transfer',inputs:[{name:'to',type:'address'},{name:'amount',type:'uint256'}],outputs:[{type:'bool'}]}];
test('Security paints Resend same operation whenever a pending UserOp is present',()=>{
 const nativeCall=encodeFunctionData({abi:executeAbi,functionName:'execute',args:['0x'+'33'.repeat(20),parseEther('0.1'),'0x']});
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,nativeSymbol:'QMS',pendingUserOp:{action:'send',symbol:'QMS',userOp:{callData:nativeCall}}});
 h.context.route='security';h.context.enhancedLiveView();
 assert.ok(h.nodes.has('qsResend'));assert.ok(h.nodes.has('qsPendingOpCard'));
 assert.match(h.node('engineCard').innerHTML,/Resend same operation/);
 h.node('qsResend').onclick();
 assert.match(h.html,/0\.1 QMS/);assert.doesNotMatch(h.html,/No transfer/);
});
test('resend confirmation shows native QMS and ERC-20 amounts instead of No transfer',async()=>{
 const recipient='0x'+'33'.repeat(20),token='0x'+'44'.repeat(20);
 const nativeCall=encodeFunctionData({abi:executeAbi,functionName:'execute',args:[recipient,parseEther('0.1'),'0x']});
 const inner=encodeFunctionData({abi:erc20TransferAbi,functionName:'transfer',args:[recipient,1_500_000n]});
 const tokenCall=encodeFunctionData({abi:executeAbi,functionName:'execute',args:[token,0n,inner]});
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,nativeSymbol:'QMS',pendingUserOp:{action:'send',symbol:'QMS',userOp:{callData:nativeCall}}});
 h.context.confirmSecurity('Resend pending transaction','Resend the same signed operation.','resendPending',[],'Resend');
 assert.match(h.html,/0\.1 QMS/);
 assert.match(h.html,/>Amount</);
 assert.doesNotMatch(h.html,/Token balances/);
 assert.match(h.html,/0x3333…3333/i);
 assert.doesNotMatch(h.html,/>0x3333333333333333333333333333333333333333</i);
 const nativeCopy=h.html.match(/data-copy-addr="(0x[0-9a-fA-F]+)"/)?.[1]||'';
 assert.equal(nativeCopy.toLowerCase(),recipient.toLowerCase());
 assert.ok(h.nodes.has('qsCopyResendRecipient'));
 assert.doesNotMatch(h.html,/No transfer/);
 h.node('qsCopyResendRecipient').setAttribute('data-copy-addr',nativeCopy);
 await h.node('qsCopyResendRecipient').onclick();
 assert.ok(h.calls.some(c=>String(c).toLowerCase()==='copy:'+recipient.toLowerCase()));
 const tokenHarness=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,nativeSymbol:'QMS',pendingUserOp:{action:'send',symbol:'USDC',tokenDecimals:6,userOp:{callData:tokenCall}}});
 tokenHarness.context.confirmSecurity('Resend pending transaction','Resend the same signed operation.','resendPending',[],'Resend');
 assert.match(tokenHarness.html,/1\.5 USDC/);
 assert.match(tokenHarness.html,/>Amount</);
 const tokenCopy=tokenHarness.html.match(/data-copy-addr="(0x[0-9a-fA-F]+)"/)?.[1]||'';
 assert.equal(tokenCopy.toLowerCase(),recipient.toLowerCase());
 assert.doesNotMatch(tokenHarness.html,/No transfer/);
 const reseed=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,pendingUserOp:{action:'reseed',userOp:{callData:'0xdeadbeef'}}});
 reseed.context.confirmSecurity('Resend pending transaction','Resend the same signed operation.','resendPending',[],'Resend');
 assert.match(reseed.html,/No transfer/);
 assert.match(reseed.html,/>Amount</);
 assert.doesNotMatch(reseed.html,/Token balances/);
});


test('lost-backup escape shows balances, gates creation with a reason, then opens protection choices',async()=>{
 const owner='0x'+'11'.repeat(20),old='0x'+'22'.repeat(20),h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,address:owner,activeChainId:19480,smartAccountAddress:old,protocolVersion:3,activeValidator:'hybrid'});
 h.bridge.actions.accountEscapeDetails=async()=>({address:old,protocolVersion:3,activeValidator:'hybrid',balances:[{sym:'QMS',exact:'2.299998999'}],recoveryState:{configured:false}});h.bridge.actions.oldAccountExitPath=oldAccountExitPath;h.bridge.actions.newAccountGate=options=>newAccountGate(options,h.bridge.state);
 await h.context.openNewAccountEscape();assert.match(h.html,/2.299998/);assert.match(h.html,/funds may stay locked/);assert.equal(h.node('qsNewCreate').disabled,false);h.node('qsNewCreate').onclick();assert.match(h.node('qsNewReason').textContent,/Confirm/);assert.doesNotMatch(h.html,/Choose your new protection/);h.node('qsNewAcknowledge').checked=true;h.node('qsNewCreate').onclick();assert.match(h.html,/Choose your new protection/);assert.match(h.html,/qsSignup_hybrid/);assert.equal(h.calls.length,0);
});
test('recovery alternative takes precedence over the ECDSA move path in the escape modal',async()=>{
 const old='0x'+'22'.repeat(20),h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:old});h.bridge.actions.accountEscapeDetails=async()=>({address:old,protocolVersion:2,activeValidator:'ecdsa',balances:[{sym:'QMS',exact:'1'}],recoveryState:{configured:true}});h.bridge.actions.oldAccountExitPath=oldAccountExitPath;await h.context.openNewAccountEscape();assert.match(h.html,/Use emergency recovery/);assert.doesNotMatch(h.html,/qsNewMove/);
});


test('ECDSA escape explains that owner signing works and does not claim funds are locked',async()=>{
 const old='0x'+'22'.repeat(20),h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:old});h.bridge.actions.accountEscapeDetails=async()=>({address:old,protocolVersion:2,activeValidator:'ecdsa',balances:[{sym:'QMS',exact:'0.424085'}],recoveryState:{configured:false}});h.bridge.actions.oldAccountExitPath=oldAccountExitPath;await h.context.openNewAccountEscape();assert.match(h.html,/owner wallet can still sign/);assert.match(h.html,/does not transfer my funds/);assert.doesNotMatch(h.html,/funds may stay locked|one-time keys cannot sign/);
});
test('preparation shows progress, can be canceled, and does not ask for wallet approval',async()=>{
 const owner='0x'+'11'.repeat(20),old='0x'+'22'.repeat(20),h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,address:owner,activeChainId:19480,smartAccountAddress:old}),options={owner,chainId:19480,oldAccount:old,acknowledged:true};let requests=0;h.bridge.actions.newAccountGate=o=>newAccountGate(o,h.bridge.state);h.bridge.actions.deployAccount=opts=>{requests++;opts.onStage('discovery',{checked:3,total:10,percent:30});return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(Object.assign(Error('Canceled before signing'),{code:'NEW_ACCOUNT_CANCELED'})),{once:true}));};h.context.openNewAccountSignup(options,{activeValidator:'hybrid'},false);const work=h.node('qsNewPrepare').onclick();assert.equal(requests,1);assert.equal(h.node('qsPreparationPercent').textContent,'30% checked');assert.match(h.html,/No wallet approval or transaction has been requested/);assert.doesNotMatch(h.html,/Continue in background|Confirm in your wallet/);h.node('qsNewPreparationCancel').onclick();await work;assert.equal(h.open,false);assert.equal(vm.runInContext('flowBusy',h.context),false);assert.equal(vm.runInContext('walletOperation',h.context),null);
});
test('starting fresh from a local vault cancel clears the false wallet-declined notification',async()=>{
 const old='0x'+'22'.repeat(20),h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:old});h.bridge.actions.accountEscapeDetails=async()=>({address:old,protocolVersion:2,activeValidator:'ecdsa',balances:[],recoveryState:{configured:false}});h.bridge.actions.oldAccountExitPath=oldAccountExitPath;h.context.beginWalletOperation('create');h.context.updateWalletOperation('error',null,Object.assign(Error('Vault canceled'),{code:'VAULT_CANCELED'}));h.events['qs:start-new-account']();await Promise.resolve();assert.equal(vm.runInContext('walletOperation',h.context),null);assert.doesNotMatch(h.html,/Request declined/);
});
test('returning v2 popup appears once and navigates to Security without invoking migration',()=>{
 const owner='0x'+'11'.repeat(20),old='0x'+'22'.repeat(20),h=harness({ready:true,isConnected:true,isCorrectChain:true,isAccountDeployed:true,address:owner,activeChainId:19480,smartAccountAddress:old,protocolVersion:2});h.bridge.helpers.shouldShowV3UpgradeNotice=shouldShowV3UpgradeNotice;h.bridge.helpers.markV3UpgradeNoticeSeen=markV3UpgradeNoticeSeen;assert.equal(h.context.showV3UpgradeNotice(),true);assert.match(h.html,/Your v2 account is ready/);assert.match(h.html,/no funds move automatically/);h.node('qsV3NoticeSecurity').onclick();assert.ok(h.calls.includes('go:security'));assert.equal(h.context.showV3UpgradeNotice(),false);assert.ok(!h.calls.includes('deploy'));
});
test('closing a local vault during a utility action never becomes a wallet rejection',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true});h.context.beginWalletOperation('create');await h.context.flowAction(null,async()=>{throw Object.assign(Error('Local vault closed'),{code:'VAULT_CANCELED'});});h.flushTimeouts();assert.equal(h.open,false);assert.equal(vm.runInContext('walletOperation',h.context),null);assert.doesNotMatch(h.html,/Request declined|Request needs attention/);
});

test('inline discovery has no title flicker under 400ms and offers a real retry when slow',()=>{const h=inlineDiscoveryHarness({isConnected:true,isCorrectChain:true,isAccountStateLoading:true,address:'0x'+'11'.repeat(20),activeChainId:19480});h.paint(0);assert.doesNotMatch(h.discoveryHtml,/Finding your account|Setup account/);h.paint(4000);assert.match(h.discoveryHtml,/Still checking QMS Testnet history/);assert.doesNotMatch(h.discoveryHtml,/No account yet/);assert.equal(typeof h.node('qsDiscoveryRetry').onclick,'function');assert.equal(h.open,false);h.bridge.state.accountLookupNotFound=true;h.bridge.state.isAccountStateLoading=false;h.paint(8000);assert.match(h.discoveryHtml,/No account yet/);});
test('failed discovery opens creation only after the explicit Create a new account choice',()=>{const h=inlineDiscoveryHarness({isConnected:true,isCorrectChain:true,isAccountStateLoading:false,accountLookupNotFound:true,accountLookupError:'none',address:'0x'+'11'.repeat(20),activeChainId:19480,factoryPredictedAddress:'0x'+'22'.repeat(20)});let setup=0;h.bridge.actions.beginAccountSetup=()=>{setup++;Object.assign(h.bridge.state,{accountLookupNotFound:false,accountLookupError:'',mustCreate:true})};h.paint();assert.equal(h.open,false);h.node('qsDiscoveryCreate').onclick();assert.equal(setup,1);assert.match(h.html,/Create your smart account/);assert.ok(!h.calls.includes('deploy'));});
test('found accounts keep first-read balance skeletons until real balances arrive, without hiding cached amounts',()=>{const h=inlineDiscoveryHarness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,smartAccountAddress:'0x'+'22'.repeat(20),address:'0x'+'11'.repeat(20),activeChainId:19480,tokenBalancesLoading:true});const classes=new Set();h.node('view').classList={add:v=>classes.add(v),remove:v=>classes.delete(v)};h.paint();assert.ok(classes.has('qs-balances-pending'));h.bridge.state.balancesFromCache=true;h.paint();assert.ok(!classes.has('qs-balances-pending'));h.bridge.state.balancesFromCache=false;h.bridge.state.tokenBalancesLoading=false;h.paint();assert.ok(!classes.has('qs-balances-pending'));assert.equal(h.open,false);});


test('Home 24h change shows signed real returns and deduplicates reads',async()=>{
 for(const [absolute,percent,text,tone] of [[.35,.09,'+$0.35 (+0.09%) \u00b7 24h','gain'],[-.35,-.09,'\u2212$0.35 (\u22120.09%) \u00b7 24h','loss'],[0,0,'$0.00 (0.00%) \u00b7 24h','neutral']]){
  const h=harness({isConnected:true,isAccountDeployed:true}),line=h.node('qsPortfolio24h');let calls=0;
  h.bridge.actions.loadPortfolio24h=async()=>{calls++;return {absolute,percent};};
  h.context.bindHomePriceChange();h.context.bindHomePriceChange();assert.match(line.textContent,/Loading/);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(line.textContent,text);assert.equal(line.dataset.tone,tone);assert.equal(calls,1);
  h.context.bindHomePriceChange();assert.equal(calls,1);
 }
});
test('Home 24h change handles missing history, disconnects and obsolete account results',async()=>{
 const h=harness({isConnected:true,isAccountDeployed:true,address:'0x1111'}),line=h.node('qsPortfolio24h');let finish;
 h.bridge.actions.loadPortfolio24h=()=>new Promise(resolve=>{finish=resolve;});
 h.context.bindHomePriceChange();await Promise.resolve();
 h.bridge.state.address='0x2222';finish({absolute:100,percent:50});await new Promise(resolve=>setImmediate(resolve));
 assert.doesNotMatch(line.textContent,/100/);
 h.bridge.actions.loadPortfolio24h=async()=>{throw Error('Archive missing');};h.context.bindHomePriceChange();
 await new Promise(resolve=>setImmediate(resolve));assert.equal(line.textContent,'24h price change unavailable');assert.equal(line.dataset.tone,'neutral');
 h.bridge.state.isConnected=false;h.context.bindHomePriceChange();assert.equal(line.hidden,true);
});

test('background polling preserves the 24h result and in-flight lookup',async()=>{
 const h=harness({isConnected:true,isAccountDeployed:true}),line=h.node('qsPortfolio24h');let finish,calls=0;
 h.bridge.actions.loadPortfolio24h=()=>{calls++;return new Promise(resolve=>{finish=resolve;});};
 h.context.bindHomePriceChange();await Promise.resolve();
 h.bridge.state.tokenBalancesLoading=true;h.context.bindHomePriceChange();
 h.bridge.state.tokenBalancesLoading=false;h.context.bindHomePriceChange();assert.equal(calls,1);
 finish({absolute:.35,percent:.09});await new Promise(resolve=>setImmediate(resolve));const text=line.textContent;
 h.bridge.state.tokenBalancesLoading=true;h.context.bindHomePriceChange();assert.equal(line.textContent,text);assert.equal(line.dataset.tone,'gain');
});

test('all supported coin receipts keep their amounts and show the matching local logo',()=>{
 const h=harness();
 for(const [sym,ext]of [['QMS','png'],['WQMS','png'],['USDC','svg'],['USDT','png'],['WETH','png'],['WBTC','png']]){
  const html=h.context.resultSummary([['Deposited','0.1 '+sym],['Destination','0x1234']]);
  assert.ok(html.includes('<dd>0.1 '+sym));
  assert.ok(html.includes('/tokens/'+sym.toLowerCase()+'.'+ext));
  assert.match(html,/<dd>Confirmed<\/dd>/);
  assert.match(html,/<dd>0x1234<\/dd>/);
 }
});
test('deposit approval and confirmation use QMS identity and the actual planned amount',()=>{
 const h=harness();
 h.context.paintDepositProgress('submitted',{amount:'0.123456'},'0x123');
 assert.match(h.html,/qs-flow-assets/);assert.match(h.html,/\/tokens\/qms.png/);
 assert.match(h.html,/0.123456 QMS/);assert.match(h.html,/Confirming deposit on QMS Testnet/);
 h.context.showCompletion({title:'Deposit confirmed',copy:'Funds received',rows:[['Deposited','0.123456 QMS']]});
 assert.match(h.html,/<dd>0.123456 QMS<span class="qs-value-coins"/);
});
test('swap progress identifies both selected assets without inventing an output amount',()=>{
 const h=harness();h.context.pending={kind:'swap',from:'USDT',to:'WBTC',amtIn:'0.05'};
 h.context.paintActionProgress('swap','submitted','0x123');
 assert.match(h.html,/\/tokens\/usdt.png/);assert.match(h.html,/\/tokens\/wbtc.png/);
 assert.match(h.html,/0.05 USDT/);assert.match(h.html,/<b>WBTC<\/b>/);
 assert.doesNotMatch(h.html,/undefined|NaN/);
});
test('custom coin receipt badges use their registered identity and leave non-token values alone',()=>{
 const h=harness();h.context.TOKENS={CUSTOM:{sym:'CUSTOM',custom:true},USDC:{sym:'USDC',custom:true}};
 assert.match(h.context.tokenValueIcons('2 CUSTOM'),/<span>C<\/span>/);
 assert.doesNotMatch(h.context.tokenValueIcons('2 USDC'),/\/tokens\/usdc/);
 assert.equal(h.context.tokenValueIcons('0xabcdef Confirmed Hybrid'),'');
});

test('completed migration checks do not reopen a restore-and-move form from stale UI state',()=>{
 const h=harness({isConnected:true,isAccountDeployed:true,protocolVersion:3,legacyAccountAddress:'0xold',legacyWotsSeedMissing:true});
 h.context.openMigrateFunds({migrationChecked:true,legacyAccountAddress:'',legacyAccounts:[],legacyDustOnly:true,needsMigration:false});
 assert.match(h.html,/No QMS is waiting to be moved/);assert.doesNotMatch(h.html,/qsMigGo|Restore the matching/);
 h.node('qsMigCheckedDone').onclick();assert.equal(h.open,false);
});
test('a confirmed migration with delayed refresh keeps its receipt and actual moved amount',async()=>{
 const from='0x'+'11'.repeat(20),to='0x'+'22'.repeat(20),h=harness({isConnected:true,isAccountDeployed:true,protocolVersion:3,legacyAccountAddress:from,smartAccountAddress:to});
 h.bridge.actions.previewLegacyMove=async()=>({from,to,balanceWei:'100',amountWei:'90',reserveWei:'10'});
 h.bridge.actions.rescueLegacyFunds=async()=>({txHash:'0xconfirmed',amountQms:'0.123',refreshPending:true});
 h.context.openMigrateFunds();h.node('qsMigDest').value=to;await h.node('qsMigGo').onclick();await h.node('qsMigConfirm').onclick();
 assert.match(h.html,/QMS move confirmed/);assert.match(h.html,/Balances could not refresh yet/);assert.match(h.html,/0.123 QMS/);
 assert.doesNotMatch(h.html,/qsMigConfirm|Restore the matching/);
});

test('opening a dashboard move prompt rechecks balances before asking for a previous backup',async()=>{
 const h=harness({isConnected:true,isAccountDeployed:true,protocolVersion:3,legacyAccountAddress:'0xold',legacyWotsSeedMissing:true});let scans=0;
 h.bridge.actions.refreshPreviousFunds=async()=>{scans++;return{migrationChecked:true,legacyAccountAddress:'',legacyAccounts:[],legacyDustOnly:true,needsMigration:false};};
 await h.context.openMigrateFunds();assert.equal(scans,1);assert.match(h.html,/No QMS is waiting to be moved/);assert.doesNotMatch(h.html,/Restore the matching|qsMigGo/);
});

test('balance warnings use coin identity, exact available amounts and a clear next step',()=>{
 const h=harness({tokens:{USDC:{sym:'USDC',balanceWei:'99317',decimals:6}}});
 const html=h.context.validationMessageHtml('Not enough USDC balance');
 assert.match(html,/\/tokens\/usdc.svg/);assert.match(html,/<b>Not enough USDC<\/b>/);
 assert.match(html,/Available: 0.099317 USDC/);assert.match(html,/Lower the amount or add USDC to your smart account/);
 assert.doesNotMatch(html,/\u26a0|NaN|undefined/);
 const batch=h.context.validationMessageHtml('Not enough USDC for the combined batch total.');assert.match(batch,/qs-balance-notice/);
});
test('deposit warnings name the connected wallet and other validation errors keep their meaning',()=>{
 const h=harness({ownerBalanceWei:'100000000000000000'});
 const html=h.context.validationMessageHtml('Deposit exceeds your owner wallet balance.',{owner:true});
 assert.match(html,/\/tokens\/qms.png/);assert.match(html,/Available in your connected wallet: 0.1 QMS/);
 assert.match(html,/add QMS to your connected wallet/);
 assert.equal(h.context.validationMessageHtml('Enter a valid address.'),'Enter a valid address.');
 assert.equal(h.context.validationMessageHtml('Quote expired. Review again.'),'Quote expired. Review again.');
 assert.doesNotMatch(h.context.validationMessageHtml('Insufficient funds'),/\/tokens\//);
});

test('asset Receive replaces the dialog without a delayed close and cancels the old chart request',async()=>{
 const h=harness({isConnected:true,isCorrectChain:true,isAccountDeployed:true,protocolVersion:3,smartAccountAddress:'0x'+'22'.repeat(20),tokens:{WBTC:{sym:'WBTC',name:'Wrapped Bitcoin',balanceWei:'0',decimals:8}}});
 let finishChart,chartSignal,receives=0;
 h.bridge.actions.loadAssetChart=(_sym,_range,options)=>{chartSignal=options.signal;return new Promise(resolve=>{finishChart=resolve;});};
 h.context.modal.classList.contains=name=>name==='qs-square-shell';
 h.context.openReceive=()=>{receives++;h.context.openModal('<div class="m-head"><h2>Receive tokens</h2></div><div id="qsRealQr">QR destination</div>');};
 h.context.inspectAsset('WBTC');h.node('qsAssetReceive').onclick();
 assert.equal(receives,1);assert.equal(chartSignal.aborted,true);assert.match(h.html,/Receive tokens/);
 finishChart({points:[{time:1000,price:1},{time:2000,price:2}]});await new Promise(resolve=>setImmediate(resolve));h.flushTimeouts();
 assert.equal(h.open,true);assert.match(h.html,/Receive tokens/);assert.match(h.html,/qsRealQr/);
});

const recoveryState={isConnected:true,isCorrectChain:true,isAccountDeployed:true,protocolVersion:3,activeChainId:19480,activeValidator:'mldsa',smartAccountAddress:'0x2222222222222222222222222222222222222222',address:'0x1111111111111111111111111111111111111111'};
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
test('ML-DSA recovery waits for chain read and requires explicit signed confirmation',async()=>{
 const h=harness(recoveryState);h.node('qsOwnerRecovery');
 h.bridge.actions.loadMlDsaOwnerRecovery=async()=>({enabled:true,validator:'0x4001'});
 h.context.bindMlDsaRecovery('ready');assert.equal(h.node('qsRecoveryToggle').disabled,true);
 await settle();assert.equal(h.node('qsRecoveryToggle').getAttribute('aria-checked'),'true');
 assert.match(h.node('qsOwnerRecovery').innerHTML,/Allow wallet to recover this key after 24 hours/);
 assert.match(h.node('qsOwnerRecovery').innerHTML,/nobody can recover it/);
 h.node('qsRecoveryToggle').onclick();assert.match(h.html,/pending key recovery will be cancelled/);assert.equal(h.calls.length,0);
 h.bridge.actions.setMlDsaOwnerRecovery=async(...args)=>{h.calls.push(args);return {txHash:'0x123'};};
 await h.node('qsSecurityConfirm').onclick();assert.equal(h.calls[0][0],false);assert.equal(h.calls[0][1],'0x4001');assert.equal(h.calls[0][2],securityAccountScope(recoveryState));assert.match(h.html,/Wallet recovery disabled/);
});
test('disabled recovery can only be re-enabled after a fresh account confirmation',async()=>{
 const h=harness({...recoveryState,activeValidator:'hybrid-mldsa'});h.node('qsOwnerRecovery');
 h.bridge.actions.loadMlDsaOwnerRecovery=async()=>({enabled:false,validator:'0x4002'});
 h.context.bindMlDsaRecovery('ready');await settle();assert.equal(h.node('qsRecoveryToggle').getAttribute('aria-checked'),'false');
 h.node('qsRecoveryToggle').onclick();assert.match(h.html,/Enable wallet recovery/);
 h.bridge.actions.setMlDsaOwnerRecovery=async(enabled)=>{assert.equal(enabled,true);throw Error('Signature rejected');};
 await h.node('qsSecurityConfirm').onclick();assert.doesNotMatch(h.html,/Wallet recovery enabled/);assert.match(h.html,/Signature rejected/);
});
test('recovery read failures disable toggle and support retry without defaulting on',async()=>{
 const h=harness(recoveryState);h.node('qsOwnerRecovery');
 h.bridge.actions.loadMlDsaOwnerRecovery=async()=>{throw Error('RPC unavailable');};
 h.context.bindMlDsaRecovery('ready');await settle();assert.equal(h.node('qsRecoveryToggle').disabled,true);assert.match(h.node('qsOwnerRecovery').innerHTML,/RPC unavailable/);
 h.bridge.actions.loadMlDsaOwnerRecovery=async()=>({enabled:false,validator:'0x4001'});h.node('qsRetryRecovery').onclick();await settle();assert.equal(h.node('qsRecoveryToggle').disabled,false);
});
test('recovery confirmation cannot send after account changes',async()=>{
 const h=harness(recoveryState);h.node('qsOwnerRecovery');h.bridge.actions.loadMlDsaOwnerRecovery=async()=>({enabled:true,validator:'0x4001'});
 h.context.bindMlDsaRecovery('ready');await settle();h.node('qsRecoveryToggle').onclick();h.bridge.state.smartAccountAddress='0x3333';
 h.bridge.actions.setMlDsaOwnerRecovery=async()=>{throw Error('must not send');};await h.node('qsSecurityConfirm').onclick();assert.ok(h.calls.some(v=>String(v).includes('wallet changed')));
});
for(const engine of ['mldsa','hybrid-mldsa'])test(engine+' switch lists active keys and supports one-tap confirmed revocation',async()=>{
 const h=harness({...recoveryState,activeValidator:'ecdsa'}),key='0x3333333333333333333333333333333333333333';
 h.bridge.actions.loadSwitchSpendingKeys=async()=>({supported:true,keys:[{keyAddress:key,active:true,validUntil:9999999999,maxPerTx:1n,maxTotal:2n},{keyAddress:'0x4444',active:false,validUntil:9999999999}]});
 h.context.confirmSecurity('Switch protection','Keep your backup.','switchValidator',[engine]);assert.equal(h.node('qsSecurityConfirm').disabled,true);await settle();
 assert.match(h.node('qsSwitchKeys').innerHTML,/Spending keys stay active/);assert.match(h.node('qsSwitchKeys').innerHTML,new RegExp(key));assert.doesNotMatch(h.node('qsSwitchKeys').innerHTML,/0x4444/);
 h.bridge.actions.revokeSessionKey=async(address,scope)=>{assert.equal(address,key);assert.equal(scope,securityAccountScope(recoveryState));h.calls.push('revoke');return {txHash:'0x123'};};
 await h.node('qsSwitchRevoke0').onclick();assert.match(h.node('qsSwitchKeys').innerHTML,/No active spending keys/);assert.equal(h.node('qsSecurityConfirm').disabled,false);assert.deepEqual(h.calls,['revoke']);
});
test('spending-key discovery failures block switch and revoke failure keeps key visible',async()=>{
 const h=harness(recoveryState),key='0x3333333333333333333333333333333333333333';
 h.bridge.actions.loadSwitchSpendingKeys=async()=>{throw Error('History unavailable');};
 h.context.confirmSecurity('Switch protection','','switchValidator',['mldsa']);await settle();assert.equal(h.node('qsSecurityConfirm').disabled,true);assert.match(h.node('qsSwitchKeys').innerHTML,/History unavailable/);
 h.bridge.actions.loadSwitchSpendingKeys=async()=>({supported:true,keys:[{keyAddress:key,active:true,validUntil:9999999999}]});await h.node('qsSwitchKeysRefresh').onclick();
 h.bridge.actions.revokeSessionKey=async()=>{throw Error('Signature rejected');};await h.node('qsSwitchRevoke0').onclick();assert.match(h.node('qsSwitchKeys').innerHTML,new RegExp(key));assert.match(h.node('qsSwitchKeys').innerHTML,/Signature rejected/);
});
test('spending-key reminder paginates without hiding additional active keys',async()=>{
 const h=harness(recoveryState);h.bridge.actions.loadSwitchSpendingKeys=async()=>({supported:true,keys:Array.from({length:7},(_,i)=>({keyAddress:'0x'+String(i+1).padStart(40,'0'),active:true,validUntil:9999999999}))});
 h.context.confirmSecurity('Switch protection','','switchValidator',['mldsa']);await settle();assert.match(h.node('qsSwitchKeys').innerHTML,/Page 1 of 3/);assert.equal((h.node('qsSwitchKeys').innerHTML.match(/>Revoke</g)||[]).length,3);h.node('qsKeysNext').onclick();assert.match(h.node('qsSwitchKeys').innerHTML,/Page 2 of 3/);
});

test('activating a pending ML-DSA switch checks spending keys again after the timelock',async()=>{
 const h=harness({...recoveryState,pendingValidatorSwitch:{targetScheme:'hybrid-mldsa'}});let reads=0;
 h.bridge.actions.loadSwitchSpendingKeys=async()=>{reads++;return {supported:true,keys:[]};};
 h.context.confirmSecurity('Activate protection switch','','executePendingSwitch',[],'Activate');await settle();
 assert.equal(reads,1);assert.match(h.node('qsSwitchKeys').innerHTML,/Spending keys stay active/);assert.equal(h.node('qsSecurityConfirm').disabled,false);
});
test('switch review ignores late key history when the wallet account changes',async()=>{
 const h=harness(recoveryState);let finish;
 h.bridge.actions.loadSwitchSpendingKeys=()=>new Promise(resolve=>{finish=resolve;});
 h.context.confirmSecurity('Switch protection','','switchValidator',['mldsa']);
 h.bridge.state.smartAccountAddress='0x3333333333333333333333333333333333333333';finish({supported:true,keys:[]});await settle();
 assert.equal(h.node('qsSecurityConfirm').disabled,true);assert.doesNotMatch(h.node('qsSwitchKeys').innerHTML,/No active spending keys/);
});
