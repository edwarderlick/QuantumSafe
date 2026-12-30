// Coalesce read-only requests. Signing and transaction RPCs are never cached or retried here.
export function createRpcReadScheduler(request,{limit=3,ttl=500,delay=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now}={}){
 let active=0;const queue=[],cache=new Map();const run=async task=>{if(active>=limit)await new Promise(r=>queue.push(r));else active++;try{return await task();}finally{const next=queue.shift();if(next)next();else active--;}};
 return (args,options)=>{
  if(!/^eth_(call|getBalance|getCode|blockNumber|getBlockByNumber|getTransactionByHash|getTransactionReceipt|getLogs|chainId)$/.test(args.method))return request(args,options);
  const key=JSON.stringify(args),old=cache.get(key);if(old&&(!old.settled||old.until>now()))return old.promise;
  const promise=run(async()=>{await delay(40);for(let i=0;;i++){try{return await request(args,options);}catch(e){if(i>=3||!(e.status===429||e.statusCode===429||/429|too many requests/i.test(e.message||'')))throw e;await delay(250*2**i);}}});
  const entry={until:now()+ttl,promise,settled:false};cache.set(key,entry);promise.then(()=>{entry.settled=true;entry.until=now()+ttl;},()=>{});if(cache.size>256)cache.delete(cache.keys().next().value);promise.catch(()=>{if(cache.get(key)?.promise===promise)cache.delete(key);});return promise;
 };
}

const sharedHttpReads=new Map();
export function scheduledHttp(http,url){return options=>{const base=http(url,{retryCount:0,timeout:8000,batch:{wait:8,batchSize:30}})(options);let request=sharedHttpReads.get(url);if(!request){request=createRpcReadScheduler(base.request);sharedHttpReads.set(url,request);}return {...base,request};};}
