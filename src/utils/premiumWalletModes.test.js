import { walletRouteUrl } from './walletRoutes.js';
﻿import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { liveViewStructureKey, liveQuietDisplayKey, liveSecurityDisplayKey, walletStage } from './premiumWalletFlow.js';
const controller=fs.readFileSync(new URL('../wallet-controller.js',import.meta.url),'utf8');
function urlFixture(){
 const location={href:'http://localhost:5178/wallet.html#home',pathname:'/wallet.html',search:'',hash:'#home'};const calls=[];
 const change=(kind,url)=>{calls.push(kind);const u=new URL(url,location.href);for(const key of ['href','pathname','search','hash'])location[key]=u[key];};
 return {location,calls,history:{replaceState:(_state,_title,url)=>change('replace',url),pushState:(_state,_title,url)=>change('push',url)}};
}
test('preview query is stripped and the wallet stays on live balances',()=>{
 const url=urlFixture();
 url.location.search='?preview=1';
 url.location.href='http://localhost:5178/wallet.html?preview=1#home';
 const context={...url,URL,URLSearchParams,flowBusy:false,previewMode:true,route:'send',TOKENS:{QMS:{sym:'QMS',bal:1000,price:1}},GLYPH:{QMS:'Q'},CONTACTS:[],activity:[],leavesLeft:12,sendState:{sym:'QMS',to:'real-recipient',amt:'2'},swapState:{from:'QMS',to:'USDC',amt:''},bridgeState:{sym:'QMS',chain:'Base',amt:''},batchRows:[{to:'',sym:'QMS',amt:''}],liveState:{tokens:{QMS:{bal:10,price:1}},contacts:[],activity:[{id:'live'}],isAccountDeployed:true,isPq:false},closeModal(){},updateChrome(){},go(){},toast(){}};
 vm.createContext(Object.assign(context,{walletRouteUrl}));
 const consume=controller.slice(controller.indexOf('  function consumePreviewQuery()'),controller.indexOf('  function resolveInitialRoute()'));
 const data=controller.slice(controller.indexOf('  function applyDataFromMode()'),controller.indexOf('  function updateChrome()'));
 const modes=controller.slice(controller.indexOf('  function captureDrafts()'),controller.indexOf('  function openOnboardingModal()'));
 vm.runInContext(consume+data+modes,context);
 context.consumePreviewQuery();
 context.applyDataFromMode();
 context.setPreviewMode(true);
 assert.equal(context.previewMode,false);
 assert.equal(context.TOKENS.QMS.bal,10);
 assert.equal(context.sendState.to,'real-recipient');
 assert.equal(context.activity[0].id,'live');
 assert.ok(!context.location.search.includes('preview'));
});
test('setup query opens onboarding for a disconnected user even with a hash, then is stripped',()=>{
 const url=urlFixture();
 url.location.search='?setup=connect';
 url.location.hash='#home';
 url.location.pathname='/wallet.html';
 url.location.href='http://localhost:5178/wallet.html?setup=connect#home';
 const context={...url,URL,URLSearchParams,liveState:{isConnected:false}};
 vm.createContext(Object.assign(context,{walletRouteUrl}));
 const start=controller.indexOf('  function consumeSetupQuery()');
 const end=controller.indexOf('  function applyDataFromMode()');
 vm.runInContext(controller.slice(start,end)+'this.init=resolveInitialRoute();',context);
 assert.equal(context.init.openOnboarding,true);
 assert.equal(context.init.onboardingStep,'connect');
 assert.equal(context.init.route,'home');
 assert.equal(context.location.search,'');
 assert.equal(context.location.hash,'#home');
 assert.deepEqual(context.calls,['replace']);
});
test('setup=create opens account creation for a connected user who still needs an account',()=>{
 const url=urlFixture();
 url.location.search='?setup=create';
 url.location.hash='#home';
 url.location.pathname='/wallet.html';
 url.location.href='http://localhost:5178/wallet.html?setup=create#home';
 const context={...url,URL,URLSearchParams,liveState:{isConnected:true,isAccountDeployed:false,mustCreate:true}};
 vm.createContext(Object.assign(context,{walletRouteUrl}));
 const start=controller.indexOf('  function consumeSetupQuery()');
 const end=controller.indexOf('  function applyDataFromMode()');
 vm.runInContext(controller.slice(start,end)+'this.init=resolveInitialRoute();',context);
 assert.equal(context.init.openOnboarding,true);
 assert.equal(context.init.onboardingStep,'create');
 assert.equal(context.init.route,'home');
 assert.equal(context.location.search,'');
});
test('setup=create is skipped when the connected user already has an account',()=>{
 const url=urlFixture();
 url.location.search='?setup=create';
 url.location.hash='#security';
 url.location.pathname='/wallet.html';
 url.location.href='http://localhost:5178/wallet.html?setup=create#security';
 const context={...url,URL,URLSearchParams,liveState:{isConnected:true,isAccountDeployed:true,mustCreate:false}};
 vm.createContext(Object.assign(context,{walletRouteUrl}));
 const start=controller.indexOf('  function consumeSetupQuery()');
 const end=controller.indexOf('  function applyDataFromMode()');
 vm.runInContext(controller.slice(start,end)+'this.init=resolveInitialRoute();',context);
 assert.equal(context.init.openOnboarding,false);
 assert.equal(context.init.route,'security');
 assert.equal(context.location.search,'');
});
test('sidebar QuantumSafe brand opens the landing page',()=>{
 const url=urlFixture();
 url.location.assign=function(next){this.href=next;};
 const listeners=[];
 const brand={dataset:{},attributes:{},setAttribute(name,value){this.attributes[name]=value;},addEventListener(type,fn,opts){listeners.push({type,fn,opts});}};
 const context={...url,document:{querySelector:sel=>sel==='.side .brand'?brand:null}};
 vm.createContext(Object.assign(context,{walletRouteUrl}));
 const start=controller.indexOf('  function bindBrandToLanding()');
 const end=controller.indexOf('  // Initial route boot');
 vm.runInContext(controller.slice(start,end)+'bindBrandToLanding();',context);
 assert.equal(brand.dataset.qsLanding,'1');
 assert.equal(brand.attributes['aria-label'],'Go to QuantumSafe landing page');
 const click={preventDefault(){},stopImmediatePropagation(){}};
 listeners.find(l=>l.type==='click').fn(click);
 assert.equal(url.location.href,'/');
});
test('applyDataFromMode adds custom tokens and removes them everywhere when dropped',()=>{
 const url=urlFixture();
 const context={...url,URL,previewMode:false,TOKENS:{QMS:{sym:'QMS',bal:1000,price:1,cls:'qms'}},GLYPH:{QMS:'Q'},CONTACTS:[],activity:[],leavesLeft:12,liveState:{tokens:{QMS:{sym:'QMS',bal:10,price:1,cls:'qms',decimals:18},SAM:{sym:'SAM',name:'Samir',address:'0x1111111111111111111111111111111111111111',decimals:18,bal:3,dec:4,cls:'custom'}},contacts:[],activity:[],isAccountDeployed:true,isPq:false}};
 vm.createContext(Object.assign(context,{walletRouteUrl}));
 const data=controller.slice(controller.indexOf('  function applyDataFromMode()'),controller.indexOf('  function updateChrome()'));
 vm.runInContext(data,context);
 context.applyDataFromMode();
 assert.equal(context.TOKENS.SAM.bal,3);
 assert.equal(context.GLYPH.SAM,'SA');
 context.liveState.tokens={QMS:{sym:'QMS',bal:10,price:1,cls:'qms',decimals:18}};
 context.applyDataFromMode();
 assert.equal(context.TOKENS.SAM,undefined);
 assert.equal(context.TOKENS.QMS.bal,10);
});
function coreTokens(extra={}){
 return {
  QMS:{address:'native',bal:1,price:0,decimals:18,balanceWei:'1',...extra.QMS},
  WQMS:{address:'0x1111111111111111111111111111111111111111',bal:0,price:0,decimals:18,balanceWei:'0'},
  USDC:{address:'0x2222222222222222222222222222222222222222',bal:0,price:0,decimals:6,balanceWei:'0'},
  USDT:{address:'0x3333333333333333333333333333333333333333',bal:0,price:0,decimals:6,balanceWei:'0'},
  WETH:{address:'0x4444444444444444444444444444444444444444',bal:0,price:0,decimals:18,balanceWei:'0'},
  WBTC:{address:'0x5555555555555555555555555555555555555555',bal:0,price:0,decimals:8,balanceWei:'0'},
 };
}
function liveHomeState(overrides={}){
 return {ready:true,isConnected:true,address:'0xabc',smartAccountAddress:'0xdef',activeChainId:19480,walletChainId:19480,isAccountDeployed:true,mustCreate:false,isCorrectChain:true,tokens:coreTokens(),activity:[],signaturesLeft:16,validatorLabel:'ECDSA',activeValidator:'ecdsa',tokenBalancesLoading:false,...overrides};
}
function wrapGoSlice(){
 return controller.slice(controller.indexOf('  const prevGo = go;'),controller.indexOf('  // Listen for live'));
}
function liveRefreshSlice(){
 const helpers=controller.slice(controller.indexOf('  function securityDisplayKey(st) {'),controller.indexOf('  function getBridge() {'));
 const listener=controller.slice(controller.indexOf("  window.addEventListener('qs:bridge-update', (ev) => {"),controller.indexOf('  function bindBrandToLanding()'));
 return 'const uiStage=()=>('+walletStage.toString()+')(liveState);let lastWalletStage=uiStage();\n'+helpers+listener;
}
test('internal navigation updates the URL and refreshes do not add history entries',()=>{
 const url=urlFixture();const context={...url,flowBusy:false,lastStructureKey:'',lastQuietKey:'',lastSecurityKey:'',pendingLiveKind:'',liveState:{},overlay:{classList:{contains:()=>false}},closeModal(){},titles:{home:'Home',send:'Send',swap:'Swap'},route:'home',go(r){context.route=r;},applyDataFromMode(){},patchLiveView(){},enhancedLiveView(){},captureLiveInputs(){},securityDisplayKey(){return 'sec';},viewStructureKey(){return '';},quietDisplayKey(){return '';},$(){return {scrollTop:0};},window:{}};
 vm.createContext(Object.assign(context,{walletRouteUrl}));vm.runInContext(wrapGoSlice(),context);
 context.go('send');assert.equal(context.location.pathname,'/send');assert.equal(context.location.hash,'');context.go('swap');assert.equal(context.location.pathname,'/swap');assert.equal(context.location.hash,'');context.go('swap');assert.deepEqual(context.calls,['replace','push']);
});
test('same-route go patches Home instead of remounting the view',()=>{
 const state={isConnected:true,address:'0xabc',smartAccountAddress:'0xdef',activeChainId:19480,tokens:{QMS:{address:'native'}}};
 let remounts=0,patches=0;
 const context={previewMode:false,route:'home',flowBusy:false,hasRendered:true,lastStructureKey:liveViewStructureKey(state,'live'),lastQuietKey:'old',lastSecurityKey:'sec',pendingLiveKind:'',overlay:{classList:{contains:()=>false}},closeModal(){},titles:{home:'Home'},liveState:state,location:{hash:'#home',pathname:'/wallet.html',search:''},history:{replaceState(){},pushState(){}},applyDataFromMode(){},patchLiveView(){patches++;},enhancedLiveView(){patches++;},patchLiveNumbers(){patches++;},viewStructureKey(st){return liveViewStructureKey(st,'live');},quietDisplayKey(){return 'quiet';},securityDisplayKey(){return 'sec';},captureLiveInputs(){},$(){return {scrollTop:0};},window:{}};
 context.go=function(r){context.route=r;remounts++;};
 vm.createContext(Object.assign(context,{walletRouteUrl}));
 vm.runInContext(wrapGoSlice(),context);
 context.go('home');
 assert.equal(remounts,1);
 context.go('home');
 assert.equal(remounts,1);
 assert.ok(patches>=1);
});
test('qs:bridge-update patches live balances without remounting Home',()=>{
 const state=liveHomeState();
 let goCount=0,patchCount=0;
 const context={previewMode:false,route:'home',flowBusy:false,overlay:{classList:{contains:()=>false}},liveState:null,lastRenderKey:'seed',lastStructureKey:liveViewStructureKey(state,'live'),lastQuietKey:liveQuietDisplayKey(state),lastSecurityKey:liveSecurityDisplayKey(state),pendingLiveKind:'',titles:{home:'Home'},JSON,document:{activeElement:{matches:()=>false},querySelector:()=>null,addEventListener(){}},getBridge:()=>({helpers:{liveViewStructureKey,liveQuietDisplayKey,liveSecurityDisplayKey}}),applyDataFromMode(){},updateChrome(){},patchLiveNumbers(){patchCount++;},go(){goCount++;},viewStructureKey(st){return liveViewStructureKey(st,'live');},quietDisplayKey(st){return liveQuietDisplayKey(st);},window:{addEventListener(ev,fn){this.fn=fn;}},setTimeout(fn){fn();}};
 vm.createContext(Object.assign(context,{walletRouteUrl}));
 vm.runInContext(liveRefreshSlice(),context);
 context.window.fn({detail:{...state,tokenBalancesLoading:true,isConnecting:true}});
 context.window.fn({detail:{...state,tokenBalancesLoading:false,tokens:{...state.tokens,QMS:{...state.tokens.QMS,bal:2,balanceWei:'2'}}}});
 assert.equal(goCount,0);
 assert.equal(patchCount,2);
 assert.equal(context.lastStructureKey,liveViewStructureKey(state,'live'));
 const keyBeforeAccountSwitch=context.lastStructureKey;
 context.go=function(){assert.equal(context.lastStructureKey,keyBeforeAccountSwitch);goCount++;};
 context.window.fn({detail:{...state,address:'0x999'}});
 assert.equal(goCount,1);
});
test('live tokens arriving after the empty first render remount Home once',()=>{
 const empty=liveHomeState({isConnected:false,address:'',smartAccountAddress:'',tokens:{},isAccountDeployed:false,mustCreate:false});
 const live=liveHomeState();
 const emptyKey=liveViewStructureKey(empty,'live');
 let goCount=0,keyAtGo='';
 const context={previewMode:false,route:'home',flowBusy:false,overlay:{classList:{contains:()=>false}},liveState:empty,lastRenderKey:'boot',lastStructureKey:emptyKey,lastQuietKey:liveQuietDisplayKey(empty),lastSecurityKey:liveSecurityDisplayKey(empty),pendingLiveKind:'',titles:{home:'Home'},JSON,document:{activeElement:{matches:()=>false},querySelector:()=>null,addEventListener(){}},getBridge:()=>({helpers:{liveViewStructureKey,liveQuietDisplayKey,liveSecurityDisplayKey}}),applyDataFromMode(){},updateChrome(){},patchLiveNumbers(){},go(){keyAtGo=context.lastStructureKey;goCount++;context.lastStructureKey=liveViewStructureKey(context.liveState,'live');context.lastQuietKey=liveQuietDisplayKey(context.liveState);},viewStructureKey(st){return liveViewStructureKey(st,'live');},quietDisplayKey(st){return liveQuietDisplayKey(st);},window:{addEventListener(ev,fn){this.fn=fn;}},setTimeout(fn){fn();}};
 vm.createContext(Object.assign(context,{walletRouteUrl}));
 vm.runInContext(liveRefreshSlice(),context);
 context.window.fn({detail:empty});
 assert.equal(goCount,0);
 context.window.fn({detail:live});
 assert.equal(goCount,1);
 assert.equal(keyAtGo,emptyKey);
 assert.equal(context.lastStructureKey,liveViewStructureKey(live,'live'));
 assert.equal(Object.keys(live.tokens).length,6);
 context.window.fn({detail:{...live,tokens:{...live.tokens,QMS:{...live.tokens.QMS,bal:9,balanceWei:'9'}}}});
 assert.equal(goCount,1);
});
test('adding and removing a custom token remounts Home',()=>{
 const base=liveHomeState();
 const withCustom=liveHomeState({tokens:{...base.tokens,SAM:{sym:'SAM',address:'0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',bal:3,decimals:18,balanceWei:'3',custom:true}}});
 let goCount=0;
 const context={previewMode:false,route:'home',flowBusy:false,overlay:{classList:{contains:()=>false}},liveState:base,lastRenderKey:'seed',lastStructureKey:liveViewStructureKey(base,'live'),lastQuietKey:liveQuietDisplayKey(base),lastSecurityKey:liveSecurityDisplayKey(base),pendingLiveKind:'',titles:{home:'Home'},JSON,document:{activeElement:{matches:()=>false},querySelector:()=>null,addEventListener(){}},getBridge:()=>({helpers:{liveViewStructureKey,liveQuietDisplayKey,liveSecurityDisplayKey}}),applyDataFromMode(){},updateChrome(){},patchLiveNumbers(){},go(){goCount++;},viewStructureKey(st){return liveViewStructureKey(st,'live');},quietDisplayKey(st){return liveQuietDisplayKey(st);},window:{addEventListener(ev,fn){this.fn=fn;}},setTimeout(fn){fn();}};
 vm.createContext(Object.assign(context,{walletRouteUrl}));
 vm.runInContext(liveRefreshSlice(),context);
 context.window.fn({detail:withCustom});
 assert.equal(goCount,1);
 context.lastStructureKey=liveViewStructureKey(withCustom,'live');
 context.lastQuietKey=liveQuietDisplayKey(withCustom);
 context.window.fn({detail:base});
 assert.equal(goCount,2);
});
test('structure updates while editing are applied after the input is free',()=>{
 const empty=liveHomeState({tokens:{}});
 const live=liveHomeState();
 let goCount=0;
 const context={previewMode:false,route:'send',flowBusy:false,overlay:{classList:{contains:()=>true}},liveState:empty,lastRenderKey:'seed',lastStructureKey:liveViewStructureKey(empty,'live'),lastQuietKey:liveQuietDisplayKey(empty),lastSecurityKey:liveSecurityDisplayKey(empty),pendingLiveKind:'',titles:{home:'Home',send:'Send'},JSON,document:{activeElement:{matches:(sel)=>sel.includes('input')},querySelector:()=>null,addEventListener(){}},getBridge:()=>({helpers:{liveViewStructureKey,liveQuietDisplayKey,liveSecurityDisplayKey}}),applyDataFromMode(){},updateChrome(){},patchLiveNumbers(){},go(){goCount++;},viewStructureKey(st){return liveViewStructureKey(st,'live');},quietDisplayKey(st){return liveQuietDisplayKey(st);},window:{addEventListener(ev,fn){this.fn=fn;}},setTimeout(fn){fn();}};
 vm.createContext(Object.assign(context,{walletRouteUrl}));
 vm.runInContext(liveRefreshSlice(),context);
 context.window.fn({detail:live});
 assert.equal(goCount,0);
 assert.equal(context.pendingLiveKind,'structure');
 assert.equal(context.lastStructureKey,liveViewStructureKey(empty,'live'));
 context.document.activeElement={matches:()=>false};
 context.applyPendingLiveView();
 assert.equal(goCount,1);
 assert.equal(context.pendingLiveKind,'');
});
test('Security updates when the validator changes without remounting',()=>{
 const state=liveHomeState({activeValidator:'ecdsa',validatorLabel:'ECDSA'});
 const switched=liveHomeState({activeValidator:'pq',validatorLabel:'W-OTS+',isPq:true});
 let goCount=0,securityPatches=0;
 const context={previewMode:false,route:'security',flowBusy:false,overlay:{classList:{contains:()=>false}},liveState:state,lastRenderKey:'seed',lastStructureKey:liveViewStructureKey(state,'live'),lastQuietKey:liveQuietDisplayKey(state),lastSecurityKey:liveSecurityDisplayKey(state),pendingLiveKind:'',titles:{home:'Home',security:'Security'},JSON,document:{activeElement:{matches:()=>false},querySelector:()=>null,addEventListener(){}},getBridge:()=>({helpers:{liveViewStructureKey,liveQuietDisplayKey,liveSecurityDisplayKey}}),applyDataFromMode(){},updateChrome(){},patchLiveNumbers(){},enhancedLiveView(){securityPatches++;},go(){goCount++;},viewStructureKey(st){return liveViewStructureKey(st,'live');},quietDisplayKey(st){return liveQuietDisplayKey(st);},window:{addEventListener(ev,fn){this.fn=fn;}},setTimeout(fn){fn();}};
 vm.createContext(Object.assign(context,{walletRouteUrl}));
 vm.runInContext(liveRefreshSlice(),context);
 context.window.fn({detail:switched});
 assert.equal(goCount,0);
 assert.equal(securityPatches,1);
 assert.equal(context.lastSecurityKey,liveSecurityDisplayKey(switched));
 const pending={...state,pendingValidatorSwitch:{targetScheme:'hybrid',executeAfter:'1700000000'}};
 context.window.fn({detail:pending});
 assert.equal(goCount,0);
 assert.equal(securityPatches,2);
});
test('patchLiveNumbers updates Swap and Bridge balances inside the trade shadow root',()=>{
 const swapBal={textContent:''},swapBalTo={textContent:''},brBal={textContent:''},brUsd={textContent:''};
 const nodes={swapBal,swapBalTo,brBal,brUsd};
 const shadow={getElementById(id){return nodes[id]||null;},querySelector(sel){return nodes[sel.replace('#','')]||null;}};
 const context={
  previewMode:false,route:'swap',liveState:{isConnected:true},
  TOKENS:{QMS:{bal:12.5,dec:4,sym:'QMS',price:2},USDC:{bal:4,dec:2,sym:'USDC',price:1}},
  swapState:{from:'QMS',to:'USDC',amt:'1'},bridgeState:{sym:'QMS',amt:'2'},
  sendState:{sym:'QMS'},activity:[],
  document:{querySelector(sel){return sel==='#exact-trade-root'?{shadowRoot:shadow}:null;},getElementById(){return null;}},
  $(){return null;},$$(){return [];},
  patchLiveView(){},fmt:(n)=>String(n),usd:(n)=>'$'+Number(n).toFixed(2),
 };
 vm.createContext(Object.assign(context,{walletRouteUrl}));
 const helpers=controller.slice(controller.indexOf('  function tradeEl(id) {'),controller.indexOf('  function isLiveEditing() {'));
 const patch=controller.slice(controller.indexOf('  function patchLiveNumbers() {'),controller.indexOf('// LIVE_FLOW_ENHANCEMENTS'));
 vm.runInContext(helpers+patch+'patchLiveNumbers();',context);
 assert.equal(swapBal.textContent,'12.5');
 assert.equal(swapBalTo.textContent,'4');
 assert.equal(brBal.textContent,'12.5');
 assert.match(brUsd.textContent,/4\.00|\$4/);
});

test('balance and sync updates preserve activity nodes until their content changes',()=>{
 for(const route of ['home','activity']){
  let html='',writes=0,bindings=0;
  const list={firstChild:null,querySelectorAll:()=>[]};
  Object.defineProperty(list,'innerHTML',{get:()=>html,set:value=>{html=value;writes++;list.firstChild={html:value};}});
  const view={scrollTop:72};
  const context={route,actFilter:'all',liveState:{isConnected:true},TOKENS:{},sendState:{},swapState:{},bridgeState:{},
   activity:[{id:'tx-1',type:'pending',title:'Pending transaction'}],
   activityHTML:rows=>JSON.stringify(rows),activityMatchesLiveFilter:()=>true,
   $:selector=>selector==='.recent .act-list'||selector==='#actList'?list:selector==='#view'?view:null,$$:()=>[],
   patchLiveView(){},tradeEl:()=>null,bindActivityRows(){bindings++;},fitActivity(){},
  };
  vm.createContext(context);
  const patch=controller.slice(controller.indexOf('  function patchLiveNumbers() {'),controller.indexOf('// LIVE_FLOW_ENHANCEMENTS'));
  vm.runInContext(patch,context);
  context.patchLiveNumbers();const node=list.firstChild;
  for(let i=0;i<4;i++){
   context.liveState={isConnected:true,tokenBalancesLoading:i%2===0,ownerBalance:String(i)};
   context.patchLiveNumbers();
  }
  assert.equal(writes,1,route);assert.equal(bindings,1,route);assert.equal(list.firstChild,node,route);
  context.activity=[{id:'tx-1',type:'send',title:'Sent QMS'}];context.patchLiveNumbers();
  assert.equal(writes,2);assert.equal(bindings,2);assert.notEqual(list.firstChild,node);
  context.activity.push({id:'tx-2',type:'recv',title:'Received QMS'});context.patchLiveNumbers();
  assert.equal(writes,3);assert.equal(view.scrollTop,72);
  // A filter or empty-state renderer may have replaced the same host in between.
  list.innerHTML='No matching transactions';context.patchLiveNumbers();assert.equal(writes,5);
  context.activity=[];
  context.paintActivityEmpty=host=>{if(host.innerHTML!=='Empty activity')host.innerHTML='Empty activity';};
  context.patchLiveNumbers();context.patchLiveNumbers();
  assert.equal(list.innerHTML,'Empty activity');assert.equal(writes,6);
 }
});

test('unchanged activity empty states retain their existing action nodes',()=>{
 let html='',writes=0,bindings=0;
 const list={};Object.defineProperty(list,'innerHTML',{get:()=>html,set:value=>{html=value;writes++;}});
 let model={title:'No transactions yet',body:'Your activity will appear here.',cta:'Receive',action:'receive'};
 const context={activity:[],current:()=>({}),uiStage:()=> 'ready',helpers:()=>({activityEmptyState:()=>model}),
  ICON:{clock:'<svg></svg>'},esc:value=>value,actionButton:(id,label)=>'<button id="'+id+'">'+label+'</button>',
  $:()=>({addEventListener(){bindings++;}}),activityMatchesLiveFilter:()=>true,
 };
 vm.createContext(context);
 const flow=fs.readFileSync(new URL('../wallet-flow-ui.js',import.meta.url),'utf8');
 vm.runInContext(flow.slice(flow.indexOf('function paintActivityEmpty('),flow.indexOf('function openCustomTokens(')),context);
 context.paintActivityEmpty(list);context.paintActivityEmpty(list);context.paintActivityEmpty(list);
 assert.equal(writes,1);assert.equal(bindings,1);
 model={...model,title:'Activity unavailable',cta:'Retry',action:'sync'};context.paintActivityEmpty(list);
 assert.equal(writes,2);assert.equal(bindings,2);
});

test('a late QR response cannot replace the QR for another account',async()=>{
 let box,copy,close;const requests=[];
 const a={isConnected:true,smartAccountAddress:'account-a',activeChainId:19480},b={isConnected:true,smartAccountAddress:'account-b',activeChainId:19480};
 const ctx={previewMode:false,liveState:a,current:()=>ctx.liveState,openReceive(){},openOnboardingModal(){},requireFlow:()=>true,xBtn:'',modal:{classList:{add(){},remove(){},contains(){return false;}}},overlay:{classList:{add(){},remove(){},contains(){return false;}}},closeModal(){},toast(){},getBridge:()=>({actions:{makeQrDataUrl:()=>new Promise(resolve=>requests.push(resolve))}}),$:selector=>selector==='#qsRealQr'?box:selector==='#qsCopyRecv'?copy:close,openModal(){box={isConnected:true,innerHTML:'',textContent:''};copy={isConnected:true,textContent:'Copy address',classList:{add(){},remove(){}}};close={};}};
 vm.createContext(ctx);const start=controller.indexOf('  const origOpenReceive = openReceive;'),end=controller.indexOf('  // Override openContacts',start);vm.runInContext(controller.slice(start,end),ctx);
 ctx.openReceive();ctx.liveState=b;ctx.openReceive();const currentBox=box;
 requests[1]('qr-b');await Promise.resolve();assert.match(currentBox.innerHTML,/qr-b/);
 requests[0]('qr-a');await Promise.resolve();assert.match(currentBox.innerHTML,/qr-b/);assert.doesNotMatch(currentBox.innerHTML,/qr-a/);
});


test('cold lookup completion repaints each direct route even while an input has focus',()=>{
 for(const route of ['home','send','swap','batch','bridge','activity','security','settings']){
  const loading=liveHomeState({isAccountStateLoading:true,isAccountDeployed:false,smartAccountAddress:''});let mounts=0;
  const context={route,flowBusy:false,liveState:loading,lastRenderKey:'loading',lastStructureKey:liveViewStructureKey(loading),lastQuietKey:liveQuietDisplayKey(loading),lastSecurityKey:liveSecurityDisplayKey(loading),pendingLiveKind:'',document:{activeElement:{matches:()=>true},querySelector:()=>null,addEventListener(){}},getBridge:()=>({helpers:{liveSecurityDisplayKey}}),applyDataFromMode(){},updateChrome(){},viewStructureKey:liveViewStructureKey,quietDisplayKey:liveQuietDisplayKey,patchLiveNumbers(){},go(r){mounts++;assert.equal(r,route);},window:{addEventListener(_event,fn){this.fn=fn;}},setTimeout(){}};
  vm.createContext(Object.assign(context,{walletRouteUrl}));vm.runInContext(liveRefreshSlice(),context);
  context.window.fn({detail:{...loading,isAccountStateLoading:false,isAccountDeployed:true,smartAccountAddress:'0x2222222222222222222222222222222222222222'}});
  assert.equal(mounts,1,route);
 }
});

test('Settings navigation remounts a changed section but preserves same-section refreshes',()=>{
 const state=liveHomeState();let mounts=0,rendered='';
 const context={route:'settings',demoSettingsTab:'wallet',flowBusy:false,lastStructureKey:liveViewStructureKey(state,'live'),lastQuietKey:'',lastSecurityKey:'',pendingLiveKind:'',overlay:{classList:{contains:()=>false}},closeModal(){},titles:{settings:'Settings'},liveState:state,location:{hash:'#settings',pathname:'/wallet.html',search:''},history:{replaceState(){},pushState(){}},applyDataFromMode(){},patchLiveView(){},enhancedLiveView(){},patchLiveNumbers(){},viewStructureKey:s=>liveViewStructureKey(s,'live'),quietDisplayKey:()=>'',securityDisplayKey:()=>'',captureLiveInputs(){},$:()=>({scrollTop:0}),window:{}};
 context.go=r=>{context.route=r;mounts++;rendered=context.demoSettingsTab;};
 vm.createContext(Object.assign(context,{walletRouteUrl}));vm.runInContext(wrapGoSlice(),context);
 context.go('settings');context.go('settings');assert.equal(mounts,1);
 for(const [index,section]of ['security','demo','wallet'].entries()){context.demoSettingsTab=section;context.go('settings');assert.equal(rendered,section);assert.equal(mounts,index+2);context.go('settings');assert.equal(mounts,index+2);}
});
