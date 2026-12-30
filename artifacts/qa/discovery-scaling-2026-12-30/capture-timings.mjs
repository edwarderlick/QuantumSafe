import {spawn} from 'node:child_process';
import {mkdtemp, writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import net from 'node:net';

const chrome='C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const dir=path.dirname(fileURLToPath(import.meta.url));
const base='http://127.0.0.1:5188/artifacts/qa/discovery-scaling-2026-12-30/browser-time.html';

function freePort(){
 return new Promise((resolve,reject)=>{
  const server=net.createServer();
  server.listen(0,'127.0.0.1',()=>{const {port}=server.address();server.close(()=>resolve(port));});
  server.on('error',reject);
 });
}

async function waitJson(url,tries=50){
 for(let i=0;i<tries;i++){
  try{const res=await fetch(url);if(res.ok)return res.json();}catch{}
  await new Promise(r=>setTimeout(r,200));
 }
 throw new Error('devtools not ready '+url);
}

function evaluate(ws,expression){
 return new Promise((resolve,reject)=>{
  const id=Math.floor(Math.random()*1e9);
  const onmsg=event=>{
   try{
    const msg=JSON.parse(event.data);
    if(msg.id!==id)return;
    ws.removeEventListener('message',onmsg);
    if(msg.error)reject(new Error(msg.error.message));
    else resolve(msg.result?.result?.value ?? null);
   }catch(error){reject(error);}
  };
  ws.addEventListener('message',onmsg);
  ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:false}}));
 });
}

async function measure(url){
 const profile=await mkdtemp(path.join(os.tmpdir(),'qs-time-'));
 const port=await freePort();
 const child=spawn(chrome,[
  '--headless=new','--no-sandbox','--disable-gpu','--disable-extensions',
  '--user-data-dir='+profile,
  '--remote-debugging-port='+port,
  '--remote-allow-origins=*',
  url
 ],{stdio:['ignore','ignore','pipe']});
 try{
  const pages=await waitJson('http://127.0.0.1:'+port+'/json/list');
  const page=pages.find(p=>p.type==='page')||pages[0];
  if(!page?.webSocketDebuggerUrl)throw new Error('no page websocket');
  const ws=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve);ws.addEventListener('error',reject);});
  const deadline=Date.now()+120000;
  while(Date.now()<deadline){
   const value=await evaluate(ws,'window.__QS_TIMING__ || null');
   if(value){ws.close();return value;}
   await new Promise(r=>setTimeout(r,400));
  }
  throw new Error('timed out waiting for discovery results');
 }finally{
  child.kill();
 }
}

const results=[];
for(const query of ['','?blocked=1','?blocked=1&return=1']){
 console.error('running',query||'qmsscan');
 const payload=await measure(base+query);
 results.push(payload);
 console.error(JSON.stringify(payload,null,2));
}
await writeFile(path.join(dir,'browser-timings.json'),JSON.stringify(results,null,2));
console.log(JSON.stringify(results,null,2));
