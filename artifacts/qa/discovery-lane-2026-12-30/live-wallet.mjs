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
    toast,
    stage:document.body?.innerText?.includes('No account yet')?'no-account':s.isAccountDeployed?'found':''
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
async function connectAndWatch(session,{timeoutMs=20000}={}){
 const startWait=Date.now();
 await waitUntil(session,s=>s.ready,8000);
 for(let i=0;i<8;i++){
  const snap=await snapshot(session);
  if(snap.connected&&snap.chain)break;
  await clickConnect(session);
  await new Promise(r=>setTimeout(r,400));
 }
 const connected=await waitUntil(session,s=>s.connected&&s.chain,8000);
 const t0=performance.now();
 const early=await waitUntil(session,s=>s.deployed||s.notFound||(s.error&&!s.loading)||(s.discoveryText||'').includes('No account yet')||(s.discoveryText||'').includes('could not finish'),Math.min(timeoutMs,5000));
 const earlyMs=Math.round(performance.now()-t0);
 if(early.deployed||((early.discoveryText||'').includes('could not finish')&&!early.notFound))return {ms:earlyMs,earlyMs,connectMs:Date.now()-startWait,...early};
 const later=await waitUntil(session,s=>s.deployed||((s.error||'').length>0&&!s.notFound&&!s.loading),Math.max(8000,timeoutMs-5000));
 const ms=Math.round(performance.now()-t0);
 return {ms,earlyMs,connectMs:Date.now()-startWait,...later,earlyText:early.discoveryText,earlyNotFound:early.notFound};
}
function classify(snap){
 if(snap.deployed)return 'found';
 if((snap.discoveryText||'').includes('could not finish')||(snap.error&&!snap.notFound&&!snap.deployed&&!snap.loading))return 'rpc-failed';
 if(snap.notFound||(snap.discoveryText||'').includes('No account yet'))return 'no-account';
 if(snap.loading)return 'loading';
 return 'unknown';
}

const cases=[
 {id:'ecdsa',label:'v3 ECDSA',owner:'0x8c5b5b00c09ebe8006e2474aacdb37aafdf92874'},
 {id:'hybrid',label:'v3 Hybrid',owner:'0xcA096780936f642089a02365Cd56DB3CFe541D62',account:'0xd1aec86851c774f7f82216a287c93d4fec77fa22'},
 {id:'wots',label:'v3 W-OTS+',owner:'0xA21c861D2669ce499534e3Da31C10417bd5ABbC1'},
 {id:'v2',label:'v2',owner:'0x74229fc41281344A1e200603B9f5788a9671e8c3'},
 {id:'empty',label:'no-account',owner:'0x00000000000000000000000000000000000000A1'}
];

const results=[];
async function runCase(row,mode,run,opts={}){
 const blocked=mode==='blocked';
 const {child,ws,session}=await launch({owner:row.owner,blocked,width:opts.width||1280,height:opts.height||800});
 try{
  const first=await connectAndWatch(session,{timeoutMs:opts.timeoutMs||18000});
  const kind=classify(first);
  const rec={mode,run,label:row.label,id:row.id,owner:row.owner,ms:first.ms,earlyMs:first.earlyMs,kind,source:first.step,account:first.account,protocol:first.protocol,validator:first.validator,notFound:first.notFound,earlyNotFound:first.earlyNotFound,error:first.error,discoveryText:first.discoveryText,earlyText:first.earlyText,toast:first.toast};
  results.push(rec);
  console.log([mode,run,row.label,first.ms+'ms',kind,first.account||'',first.protocol||'',(first.discoveryText||'').slice(0,80)].join('\t'));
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
for(const mode of ['qmsscan','blocked']){
 for(const row of cases){
  for(const run of [1,2]){
   const shot=run===1&&mode==='qmsscan'?row.id+'-desktop':null;
   const mobileShot=shot?row.id+'-390':null;
   try{await runCase(row,mode,run,{shot,mobileShot,returnVisit:row.id==='ecdsa'&&run===1,returnShot:row.id==='ecdsa'&&run===1&&mode==='qmsscan'?'return-desktop':null,timeoutMs:row.id==='empty'?9000:28000});}catch(error){console.log([mode,run,row.label,'FAIL',error.message].join('\t'));results.push({mode,run,label:row.label,id:row.id,owner:row.owner,ms:null,kind:'fail',error:error.message});}
  }
 }
}
await writeFile(path.join(dir,'timings.json'),JSON.stringify({hybridOwner,results,at:new Date().toISOString()},null,2));
console.log(JSON.stringify({hybridOwner,results},null,2));
