import {spawn} from 'node:child_process';
import {mkdtemp, mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import {fileURLToPath} from 'node:url';

const chrome='C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const dir=path.dirname(fileURLToPath(import.meta.url));
const origin=process.env.QS_WALLET_ORIGIN||'http://127.0.0.1:4179';
const walletUrl=origin+'/wallet.html';

function freePort(){
 return new Promise((resolve,reject)=>{
  const server=net.createServer();
  server.listen(0,'127.0.0.1',()=>{const {port}=server.address();server.close(()=>resolve(port));});
  server.on('error',reject);
 });
}
async function waitJson(url,tries=60){
 for(let i=0;i<tries;i++){
  try{const res=await fetch(url);if(res.ok)return res.json();}catch{}
  await new Promise(r=>setTimeout(r,200));
 }
 throw new Error('devtools not ready '+url);
}
function cdp(ws){
 let next=1;const pending=new Map();
 ws.addEventListener('message',event=>{
  try{
   const msg=JSON.parse(event.data);
   if(msg.id&&pending.has(msg.id)){const {resolve,reject}=pending.get(msg.id);pending.delete(msg.id);msg.error?reject(new Error(msg.error.message)):resolve(msg.result);}
  }catch{}
 });
 const send=(method,params={})=>new Promise((resolve,reject)=>{
  const id=next++;
  const timer=setTimeout(()=>{pending.delete(id);reject(new Error('cdp timeout '+method));},12000);
  pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});
  ws.send(JSON.stringify({id,method,params}));
 });
 return {
  send,
  evaluate:async(expression,awaitPromise=false)=>{
   const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise});
   if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||result.exceptionDetails.exception?.description||'evaluate failed');
   return result.result?.value??null;
  }
 };
}
function injectSource(owner){
 return `(() => {
  const owner=${JSON.stringify(owner)};
  const listeners=new Map();
  const provider={
    isMetaMask:true,
    isConnected:()=>true,
    request:async({method}={})=>{
      if(method==='eth_requestAccounts'||method==='eth_accounts')return [owner];
      if(method==='eth_chainId')return '0x4c18';
      if(method==='net_version')return '19480';
      if(method==='wallet_switchEthereumChain'||method==='wallet_addEthereumChain')return null;
      if(method==='wallet_requestPermissions')return [{parentCapability:'eth_accounts'}];
      if(method==='eth_getBalance')return '0x0';
      throw new Error('unsupported '+method);
    },
    on(event,fn){const list=listeners.get(event)||[];list.push(fn);listeners.set(event,list);},
    addListener(event,fn){this.on(event,fn);},
    removeListener(event,fn){const list=(listeners.get(event)||[]).filter(x=>x!==fn);listeners.set(event,list);},
    emit(){}
  };
  window.ethereum=provider;
  const info={uuid:'11111111-1111-4111-8111-111111111111',name:'MetaMask',icon:'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>',rdns:'io.metamask'};
  const announce=()=>window.dispatchEvent(new CustomEvent('eip6963:announceProvider',{detail:Object.freeze({info,provider})}));
  window.addEventListener('eip6963:requestProvider',announce);
  announce();
 })();`;
}
async function snapshot(session){
 return session.evaluate(`(() => {
  const s=window.__QS_BRIDGE__?.state||{};
  const discovery=document.querySelector('#qsAccountDiscovery');
  const toast=[...document.querySelectorAll('.toast, .qs-toast, [class*="toast"]')].map(n=>n.textContent).join(' | ');
  return {
    ready:!!s.ready,
    connected:!!s.isConnected,
    chain:!!s.isCorrectChain,
    deployed:!!s.isAccountDeployed,
    address:s.address||'',
    account:s.smartAccountAddress||'',
    protocol:s.protocolVersion||null,
    validator:s.activeValidator||s.validatorLabel||'',
    notFound:!!s.accountLookupNotFound,
    error:s.accountLookupError||'',
    loading:!!s.isAccountStateLoading,
    step:s.accountDiscoveryStep||'',
    discoveryText:discovery?discovery.innerText.replace(/\\s+/g,' ').trim():'',
    stillChecking:/Still checking QMS Testnet history/i.test(discovery?discovery.innerText:''),
    noAccount:/No account yet/i.test(discovery?discovery.innerText:''),
    createWarn:/Creating now may make a second account/i.test(discovery?discovery.innerText:''),
    progress:discovery?.querySelector('.qs-discovery-progress')?discovery.querySelector('.qs-discovery-progress').getAttribute('aria-valuenow'):'',
    toast,
    stage:s.isAccountDeployed?'found':/No account yet/i.test(discovery?discovery.innerText:'')?'no-account':/Still checking QMS Testnet history/i.test(discovery?discovery.innerText:'')?'still-checking':''
  };
 })()`);
}
async function clickConnect(session){
 return session.evaluate(`(() => {
  const skip=document.querySelector('#qsIntroSkip');
  if(skip){skip.click();return 'intro-skip';}
  const browser=document.querySelector('#qsConnBrowser');
  if(browser){browser.click();return 'qsConnBrowser';}
  const connect=[...document.querySelectorAll('button')].find(b=>/connect/i.test(b.textContent||''));
  if(connect){connect.click();return connect.id||connect.textContent;}
  return '';
 })()`);
}
async function launch({owner,blocked,width=1280,height=800}){
 const profile=await mkdtemp(path.join(os.tmpdir(),'qs-live-'));
 const port=await freePort();
 const args=[
  '--headless=new','--no-sandbox','--disable-gpu','--disable-extensions','--disable-background-networking',
  '--user-data-dir='+profile,
  '--window-size='+width+','+height,
  '--remote-debugging-port='+port,
  '--remote-allow-origins=*',
  'about:blank'
 ];
 if(blocked)args.push('--host-resolver-rules=MAP testnet.qmsscan.io 127.0.0.1, MAP *.qmsscan.io 127.0.0.1');
 const child=spawn(chrome,args,{stdio:['ignore','ignore','pipe']});
 const pages=await waitJson('http://127.0.0.1:'+port+'/json/list');
 const page=pages.find(p=>p.type==='page')||pages[0];
 const ws=new WebSocket(page.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 const session=cdp(ws);
 await session.send('Page.enable');
 await session.send('Runtime.enable');
 await session.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=430});
 await session.send('Page.addScriptToEvaluateOnNewDocument',{source:injectSource(owner)});
 await session.send('Page.navigate',{url:walletUrl});
 const readyDeadline=Date.now()+15000;
 while(Date.now()<readyDeadline){
  try{const ready=await session.evaluate('document.readyState');if(ready==='complete')break;}catch{}
  await new Promise(r=>setTimeout(r,200));
 }
 return {child,ws,session,profile};
}
async function screenshot(session,file){
 const shot=await session.send('Page.captureScreenshot',{format:'png',fromSurface:true});
 await writeFile(file,Buffer.from(shot.data,'base64'));
 return file;
}
async function waitUntil(session,fn,timeoutMs){
 const t0=Date.now();
 while(Date.now()-t0<timeoutMs){
  const snap=await snapshot(session);
  if(fn(snap))return snap;
  await new Promise(r=>setTimeout(r,150));
 }
 return snapshot(session);
}
async function connectAndWatch(session,{timeoutMs=20000,onTick}={}){
 const startWait=Date.now();
 await waitUntil(session,s=>s.ready,8000);
 for(let i=0;i<8;i++){
  const snap=await snapshot(session);
  if(snap.connected&&snap.chain)break;
  await clickConnect(session);
  await new Promise(r=>setTimeout(r,400));
 }
 await waitUntil(session,s=>s.connected&&s.chain,8000);
 const t0=performance.now();
 let stillMs=null,noAccountMs=null,foundMs=null,last=null,earlyNotFound=false;
 while(performance.now()-t0<timeoutMs){
  last=await snapshot(session);
  const elapsed=Math.round(performance.now()-t0);
  if(stillMs==null&&last.stillChecking)stillMs=elapsed;
  if(noAccountMs==null&&(last.noAccount||(last.notFound&&!last.loading)))noAccountMs=elapsed;
  if(foundMs==null&&last.deployed)foundMs=elapsed;
  if(!earlyNotFound&&elapsed<=4500&&(last.noAccount||last.notFound)&&!last.deployed)earlyNotFound=true;
  onTick?.(last,{elapsed,stillMs,noAccountMs,foundMs});
  if(last.deployed||noAccountMs!=null)break;
  if(last.error&&!last.loading&&!last.notFound&&!last.stillChecking)break;
  await new Promise(r=>setTimeout(r,150));
 }
 const ms=foundMs??noAccountMs??Math.round(performance.now()-t0);
 return {ms,foundMs,stillMs,noAccountMs,earlyMs:stillMs??foundMs??ms,connectMs:Date.now()-startWait,earlyNotFound,...last};
}
function classify(snap){
 if(snap.deployed)return 'found';
 if((snap.discoveryText||'').includes('could not finish')||(snap.error&&!snap.notFound&&!snap.deployed&&!snap.loading&&!snap.stillChecking))return 'rpc-failed';
 if(snap.noAccount||(snap.notFound&&!snap.loading))return 'no-account';
 if(snap.stillChecking)return 'still-checking';
 if(snap.loading)return 'loading';
 return 'unknown';
}

const allCases=[
 {id:'ecdsa',label:'v3 ECDSA',owner:'0x8c5b5b00c09ebe8006e2474aacdb37aafdf92874'},
 {id:'hybrid',label:'v3 Hybrid',owner:'0xcA096780936f642089a02365Cd56DB3CFe541D62',account:'0xd1aec86851c774f7f82216a287c93d4fec77fa22'},
 {id:'wots',label:'v3 W-OTS+',owner:'0xA21c861D2669ce499534e3Da31C10417bd5ABbC1'},
 {id:'v2',label:'v2',owner:'0x74229fc41281344A1e200603B9f5788a9671e8c3'},
 {id:'empty',label:'no-account',owner:'0x00000000000000000000000000000000000000A1'}
];
const only=(process.env.QS_LIVE_IDS||'').split(',').map(s=>s.trim()).filter(Boolean);
const cases=only.length?allCases.filter(row=>only.includes(row.id)):allCases;

const results=[];
async function runCase(row,mode,run,opts={}){
 const blocked=mode==='blocked';
 const {child,ws,session}=await launch({owner:row.owner,blocked,width:opts.width||1280,height:opts.height||800});
 try{
  const first=await connectAndWatch(session,{timeoutMs:opts.timeoutMs||18000});
  const kind=classify(first);
  const rec={mode,run,label:row.label,id:row.id,owner:row.owner,ms:first.ms,foundMs:first.foundMs,stillMs:first.stillMs,noAccountMs:first.noAccountMs,kind,source:first.step,account:first.account,protocol:first.protocol,validator:first.validator,notFound:first.notFound,earlyNotFound:first.earlyNotFound,error:first.error,discoveryText:first.discoveryText,toast:first.toast,progress:first.progress};
  results.push(rec);
  console.log([mode,run,row.label,'found='+(first.foundMs??'-'),'still='+(first.stillMs??'-'),'none='+(first.noAccountMs??'-'),kind,first.account||'',(first.discoveryText||'').slice(0,90)].join('\t'));
  if(opts.shot){
   try{await screenshot(session,path.join(dir,opts.shot+'.png'));}catch(error){console.log('shot skipped',opts.shot,error.message);}
   if(opts.mobileShot){
    try{
     await session.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
     await new Promise(r=>setTimeout(r,400));
     await screenshot(session,path.join(dir,opts.mobileShot+'.png'));
    }catch(error){console.log('mobile shot skipped',error.message);}
   }
  }
  if(opts.returnVisit){
   const t0=performance.now();
   await session.send('Page.navigate',{url:walletUrl});
   const readyDeadline=Date.now()+10000;
   while(Date.now()<readyDeadline){
    try{const ready=await session.evaluate('document.readyState');if(ready==='complete')break;}catch{}
    await new Promise(r=>setTimeout(r,200));
   }
   const again=await waitUntil(session,s=>s.deployed||s.notFound||(s.discoveryText||'').includes('No account yet'),12000);
   const ms=Math.round(performance.now()-t0);
   const ret={mode,run:'return-'+run,label:'return visit',id:'return',owner:row.owner,ms,kind:classify(again),account:again.account,protocol:again.protocol,discoveryText:again.discoveryText};
   results.push(ret);
   console.log([mode,'return-'+run,'return visit',ms+'ms',ret.kind,again.account||''].join('\t'));
   if(opts.returnShot){try{await screenshot(session,path.join(dir,opts.returnShot+'.png'));}catch(error){console.log('return shot skipped',error.message);}}
  }
  return rec;
 }finally{
  try{ws.close();}catch{}
  try{child.kill();}catch{}
  await new Promise(r=>setTimeout(r,400));
 }
}

const hybridOwner=cases.find(c=>c.id==='hybrid').owner;
console.log('hybrid owner',hybridOwner);

await mkdir(dir,{recursive:true});
const modes=(process.env.QS_LIVE_MODES||'qmsscan,blocked').split(',').map(s=>s.trim()).filter(Boolean);
const skipShots=process.env.QS_LIVE_SKIP_SHOTS==='1';
for(const mode of modes){
 for(const row of cases){
  for(const run of [1,2]){
   const shot=!skipShots&&run===1&&mode==='qmsscan'?row.id+'-desktop':null;
   const mobileShot=shot?row.id+'-390':null;
   try{await runCase(row,mode,run,{shot,mobileShot,returnVisit:row.id==='ecdsa'&&run===1,returnShot:row.id==='ecdsa'&&run===1&&mode==='qmsscan'?'return-desktop':null,timeoutMs:row.id==='empty'?120000:40000});}catch(error){console.log([mode,run,row.label,'FAIL',error.message].join('\t'));results.push({mode,run,label:row.label,id:row.id,owner:row.owner,ms:null,kind:'fail',error:error.message});}
  }
 }
}
const shotDir=path.resolve(dir,'..');
await mkdir(shotDir,{recursive:true});
async function captureEmptyStates(){
 const {child,ws,session}=await launch({owner:cases.find(c=>c.id==='empty').owner,blocked:true,width:1280,height:800});
 try{
  await waitUntil(session,s=>s.ready,8000);
  for(let i=0;i<8;i++){const snap=await snapshot(session);if(snap.connected&&snap.chain)break;await clickConnect(session);await new Promise(r=>setTimeout(r,400));}
  await waitUntil(session,s=>s.connected&&s.chain,8000);
  const still=await waitUntil(session,s=>s.stillChecking||s.deployed||s.noAccount,12000);
  if(still.stillChecking){
   await screenshot(session,path.join(shotDir,'still-checking-desktop.png'));
   await session.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
   await new Promise(r=>setTimeout(r,400));
   await screenshot(session,path.join(shotDir,'still-checking-390.png'));
   await session.send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
   await new Promise(r=>setTimeout(r,300));
   await session.evaluate(`document.querySelector('#qsDiscoveryCreate')?.click()`);
   await new Promise(r=>setTimeout(r,400));
   const warn=await snapshot(session);
   if(warn.createWarn||(warn.discoveryText||'').includes('second account')){
    await screenshot(session,path.join(shotDir,'create-anyway-desktop.png'));
    await session.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
    await new Promise(r=>setTimeout(r,400));
    await screenshot(session,path.join(shotDir,'create-anyway-390.png'));
    await session.send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
    await session.evaluate(`document.querySelector('#qsDiscoveryCreateCancel')?.click()`);
   }
  }
  const done=await waitUntil(session,s=>s.noAccount||s.deployed,120000);
  if(done.noAccount){
   await screenshot(session,path.join(shotDir,'no-account-desktop.png'));
   await session.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
   await new Promise(r=>setTimeout(r,400));
   await screenshot(session,path.join(shotDir,'no-account-390.png'));
  }
  console.log('empty-shots',JSON.stringify({still:still.stillChecking,progress:still.progress,warn:true,noAccount:done.noAccount,text:done.discoveryText}));
 }finally{try{ws.close();}catch{}try{child.kill();}catch{}}
}
if(!skipShots&&cases.some(row=>row.id==='empty')){try{await captureEmptyStates();}catch(error){console.log('empty-shots FAIL',error.message);}}
await writeFile(path.join(dir,'timings.json'),JSON.stringify({hybridOwner,results,at:new Date().toISOString()},null,2));
console.log(JSON.stringify({hybridOwner,results},null,2));
