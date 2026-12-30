import {spawn} from 'node:child_process';
import {mkdtemp, mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import {fileURLToPath} from 'node:url';

const chrome='C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const origin=process.env.QS_WALLET_ORIGIN||'http://127.0.0.1:4179';
const walletUrl=origin+'/wallet.html';
const out=path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const ecdsa='0x8c5b5b00c09ebe8006e2474aacdb37aafdf92874';
const empty='0x00000000000000000000000000000000000000A1';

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
  const timer=setTimeout(()=>{pending.delete(id);reject(new Error('cdp timeout '+method));},20000);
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
  let current=${JSON.stringify(owner)};
  const listeners=new Map();
  const emit=(event,payload)=>{(listeners.get(event)||[]).forEach(fn=>{try{fn(payload);}catch{}});};
  const provider={
    isMetaMask:true,
    isConnected:()=>true,
    request:async({method}={})=>{
      if(method==='eth_requestAccounts'||method==='eth_accounts')return [current];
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
  window.__QS_SET_OWNER=(next)=>{current=next;emit('accountsChanged',[next]);};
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
  const toast=document.querySelector('#toast');
  return {
    ready:!!s.ready,
    connected:!!s.isConnected,
    chain:!!s.isCorrectChain,
    deployed:!!s.isAccountDeployed,
    address:s.address||'',
    account:s.smartAccountAddress||'',
    loading:!!s.isAccountStateLoading,
    notFound:!!s.accountLookupNotFound,
    discoveryText:discovery?discovery.innerText.replace(/\\s+/g,' ').trim():'',
    stillChecking:/Still checking QMS Testnet history/i.test(discovery?discovery.innerText:''),
    createWarn:/Creating now may make a second account/i.test(discovery?discovery.innerText:''),
    toast:(toast?.textContent||'').trim(),
    toastShow:!!toast?.classList.contains('show'),
    theme:document.documentElement.getAttribute('data-theme')||''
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
async function waitUntil(session,fn,timeoutMs){
 const t0=Date.now();
 while(Date.now()-t0<timeoutMs){
  const snap=await snapshot(session);
  if(fn(snap))return snap;
  await new Promise(r=>setTimeout(r,150));
 }
 return snapshot(session);
}
async function screenshot(session,file){
 const shot=await session.send('Page.captureScreenshot',{format:'png',fromSurface:true});
 await writeFile(file,Buffer.from(shot.data,'base64'));
 console.log('shot',file);
 return file;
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
 return {child,ws,session};
}
async function setTheme(session,theme){
 await session.evaluate(`document.documentElement.setAttribute('data-theme',${JSON.stringify(theme)})`);
}
async function setViewport(session,{width,height,mobile}){
 await session.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:mobile?2:1,mobile});
 await new Promise(r=>setTimeout(r,400));
}

await mkdir(out,{recursive:true});

async function captureWarning(){
 const {child,ws,session}=await launch({owner:empty,blocked:true,width:1280,height:800});
 try{
  await waitUntil(session,s=>s.ready,8000);
  for(let i=0;i<8;i++){const snap=await snapshot(session);if(snap.connected&&snap.chain)break;await clickConnect(session);await new Promise(r=>setTimeout(r,400));}
  const still=await waitUntil(session,s=>s.stillChecking||s.deployed||s.notFound,12000);
  if(!still.stillChecking)throw new Error('still-checking never appeared: '+JSON.stringify(still));
  await session.evaluate(`document.querySelector('#qsDiscoveryCreate')?.click()`);
  await new Promise(r=>setTimeout(r,400));
  let warn=await snapshot(session);
  if(!warn.createWarn)throw new Error('create warning missing: '+warn.discoveryText);
  await setTheme(session,'light');
  await new Promise(r=>setTimeout(r,300));
  await screenshot(session,path.join(out,'create-anyway-light-desktop.png'));
  await setViewport(session,{width:390,height:844,mobile:true});
  await screenshot(session,path.join(out,'create-anyway-light-390.png'));
  await setViewport(session,{width:1280,height:800,mobile:false});
  await setTheme(session,'dark');
  await new Promise(r=>setTimeout(r,300));
  await screenshot(session,path.join(out,'create-anyway-dark-desktop.png'));
  await setViewport(session,{width:390,height:844,mobile:true});
  await screenshot(session,path.join(out,'create-anyway-dark-390.png'));
  console.log('warning-ok',JSON.stringify({theme:warn.theme,text:warn.discoveryText.slice(0,120)}));
 }finally{try{ws.close();}catch{}try{child.kill();}catch{}}
}

async function captureSwitch(){
 const {child,ws,session}=await launch({owner:ecdsa,blocked:false,width:1280,height:800});
 try{
  await waitUntil(session,s=>s.ready,8000);
  for(let i=0;i<8;i++){const snap=await snapshot(session);if(snap.connected&&snap.chain)break;await clickConnect(session);await new Promise(r=>setTimeout(r,400));}
  const found=await waitUntil(session,s=>s.deployed,25000);
  if(!found.deployed)throw new Error('ecdsa account not found: '+JSON.stringify(found));
  await waitUntil(session,s=>/Account found/i.test(s.toast),4000);
  const before=await snapshot(session);
  await screenshot(session,path.join(out,'wallet-switch-before-desktop.png'));
  await session.evaluate(`window.__QS_SET_OWNER(${JSON.stringify(empty)})`);
  await new Promise(r=>setTimeout(r,700));
  const after=await snapshot(session);
  await screenshot(session,path.join(out,'wallet-switch-after-desktop.png'));
  await setViewport(session,{width:390,height:844,mobile:true});
  await screenshot(session,path.join(out,'wallet-switch-after-390.png'));
  const stale=/Account found/i.test(after.toast)&&after.toastShow;
  console.log('switch-ok',JSON.stringify({beforeToast:before.toast,beforeShow:before.toastShow,afterToast:after.toast,afterShow:after.toastShow,afterAddr:after.address,stale}));
  if(stale)throw new Error('stale Account found toast still showing after owner switch');
 }finally{try{ws.close();}catch{}try{child.kill();}catch{}}
}

await captureWarning();
await captureSwitch();
console.log('done');
