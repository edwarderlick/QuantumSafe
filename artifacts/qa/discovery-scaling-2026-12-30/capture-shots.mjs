import {spawn} from 'node:child_process';
import {mkdir, mkdtemp} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath, pathToFileURL} from 'node:url';

const chrome='C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const dir=path.dirname(fileURLToPath(import.meta.url));
await mkdir(dir,{recursive:true});
const shots=[
 ['hybrid-keys.html','hybrid-keys.png'],
 ['v2-found-toast.html','v2-found-toast.png'],
 ['no-account.html','no-account.png']
];

function run(args){
 return new Promise((resolve,reject)=>{
  const child=spawn(chrome,args,{stdio:'inherit'});
  child.on('error',reject);
  child.on('exit',code=>code===0?resolve():reject(new Error('chrome '+code+' '+args.join(' '))));
 });
}

for(const [page,file] of shots){
 const profile=await mkdtemp(path.join(os.tmpdir(),'qs-shot-'+file+'-'));
 const png=path.join(dir,file);
 await run([
  '--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars',
  '--window-size=1280,800',
  '--user-data-dir='+profile,
  '--screenshot='+png,
  pathToFileURL(path.join(dir,page)).href
 ]);
 console.log('wrote',png);
}
