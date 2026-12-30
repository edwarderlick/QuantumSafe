// Coalesce read-only requests. Signing and transaction RPCs are never cached or retried here.
export const DISCOVERY_LOG_LIMIT=10;
const READ_METHODS=/^eth_(call|getBalance|getCode|blockNumber|getBlockByNumber|getTransactionByHash|getTransactionReceipt|chainId)$/;
function isRateLimited(error){return error?.status===429||error?.statusCode===429||/429|too many requests|rate limit/i.test(String(error?.shortMessage||error?.message||''));}
function createLane(request,{limit,delay,before}={}){
 let active=0;const queue=[];
 const run=async task=>{if(active>=limit)await new Promise(r=>queue.push(r));else active++;try{return await task();}finally{const next=queue.shift();if(next)next();else active--;}};
 return (args,options)=>run(async()=>{if(before)await before();for(let i=0;;i++){try{return await request(args,options);}catch(e){if(i>=3||!isRateLimited(e))throw e;await delay(250*2**i);}}});
}
export function createRpcReadScheduler(request,{limit=3,ttl=500,delay=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now}={}){
 const send=createLane(request,{limit,delay,before:()=>delay(40)});
 const cache=new Map();
 return (args,options)=>{
  if(!READ_METHODS.test(args.method)&&args.method!=='eth_getLogs')return request(args,options);
  if(args.method==='eth_getLogs')return send(args,options);
  const key=JSON.stringify(args),old=cache.get(key);if(old&&(!old.settled||old.until>now()))return old.promise;
  const promise=send(args,options);
  const entry={until:now()+ttl,promise,settled:false};cache.set(key,entry);promise.then(()=>{entry.settled=true;entry.until=now()+ttl;},()=>{});if(cache.size>256)cache.delete(cache.keys().next().value);promise.catch(()=>{if(cache.get(key)?.promise===promise)cache.delete(key);});return promise;
 };
}
export function createDiscoveryLogLane(request,{limit=DISCOVERY_LOG_LIMIT,delay=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const send=createLane(request,{limit,delay});
 return (args,options)=>args?.method&&args.method!=='eth_getLogs'?request(args,options):send(args,options);
}

const sharedHttpReads=new Map();
const sharedDiscoveryLogs=new Map();
export function resetScheduledHttp(){sharedHttpReads.clear();sharedDiscoveryLogs.clear();}
export function scheduledHttp(http,url){return options=>{const base=http(url,{retryCount:0,timeout:8000,batch:{wait:8,batchSize:30}})(options);let request=sharedHttpReads.get(url);if(!request){const reads=createRpcReadScheduler(base.request);const logs=createDiscoveryLogLane(base.request);request=(args,requestOptions)=>args?.method==='eth_getLogs'?logs(args,requestOptions):reads(args,requestOptions);sharedHttpReads.set(url,request);sharedDiscoveryLogs.set(url,true);}return {...base,request};};}
