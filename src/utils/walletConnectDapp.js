// Wallet-side WalletConnect. No owner-provider passthrough or automatic signing.
export const QMS_CHAIN = 'eip155:19480';
export const DAPP_METHODS = ['eth_sendTransaction', 'personal_sign'];
const address = x => typeof x === 'string' && /^0x[0-9a-f]{40}$/i.test(x);
const same = (a,b) => String(a).toLowerCase() === String(b).toLowerCase();
export const dappError = (code,message) => Object.assign(new Error(message),{code});
export function projectSetup(projectId) {
  return projectId?.trim() ? {ready:true,message:''} : {ready:false,message:'dApp Connect needs a WalletConnect project ID. Add VITE_WALLETCONNECT_PROJECT_ID to your local environment, then restart the app.'};
}
export function validateWalletConnectUri(input) {
  const uri=String(input||'').trim();
  const m=/^wc:([a-f0-9]{64})@2\?(.+)$/i.exec(uri);
  if(!m)throw dappError(-32602,'Paste a complete WalletConnect v2 URI starting with wc:.');
  const q=new URLSearchParams(m[2]);
  if(!/^[a-f0-9]{64}$/i.test(q.get('symKey')||'')||q.get('relay-protocol')!=='irn')throw dappError(-32602,'This WalletConnect URI is incomplete or uses an unsupported relay.');
  if(q.has('expiryTimestamp')&&(!/^\d+$/.test(q.get('expiryTimestamp'))||Number(q.get('expiryTimestamp'))<=Date.now()/1000))throw dappError(-32602,'This pairing link has expired. Get a new one from the dApp.');
  return uri;
}
export function buildDappNamespaces(proposal,account) {
  if(!address(account))throw dappError(4100,'Create and unlock your smart account first.');
  const required=proposal.params?.requiredNamespaces||{};
  const optional=proposal.params?.optionalNamespaces||{};
  for(const [key,ns] of Object.entries(required)) {
    const chains=ns.chains|| (key.includes(':')?[key]:[]);
    if(key!=='eip155'&&key!==QMS_CHAIN || chains.some(c=>c!==QMS_CHAIN))throw dappError(4901,'This dApp requires a network other than QMS Testnet.');
    if((ns.methods||[]).some(m=>!DAPP_METHODS.includes(m)))throw dappError(4200,'This dApp requires signing methods this smart account does not support. Typed-data signing is not available yet.');
    if((ns.events||[]).some(e=>!['accountsChanged','chainChanged'].includes(e)))throw dappError(4200,'This dApp requires unsupported wallet events.');
  }
  const all=[...Object.entries(optional),...Object.entries(required)].filter(([key,v])=>(key==='eip155'||key===QMS_CHAIN)&&(!(v.chains?.length)||v.chains.includes(QMS_CHAIN))).map(([,v])=>v);
  const requested=new Set(all.flatMap(ns=>ns.methods||[]));
  const methods=DAPP_METHODS.filter(m=>requested.has(m));
  if(!methods.length)throw dappError(4200,'This dApp did not request a supported QMS signing method.');
  return {eip155:{chains:[QMS_CHAIN],accounts:[QMS_CHAIN+':'+account],methods,events:['accountsChanged','chainChanged']}};
}
export function validateDappRequest(event,session,account) {
  const {chainId,request}=event.params||{};
  if(chainId!==QMS_CHAIN)throw dappError(4901,'Switch the dApp to QMS Testnet (19480).');
  const permissions=Object.values(session?.namespaces||{});
  if(!address(account)||!permissions.some(ns=>(ns.accounts||[]).some(a=>same(a,QMS_CHAIN+':'+account))))throw dappError(4100,'This session is not approved for the current smart account.');
  const method=request?.method;
  if(!DAPP_METHODS.includes(method))throw dappError(4200,method==='eth_signTypedData_v4'?'Typed-data signing is not supported by this smart account yet. No signature was created.':'This wallet does not support '+String(method)+'.');
  if(!permissions.some(ns=>(ns.methods||[]).includes(method)))throw dappError(4100,'This method was not approved for this session.');
  const params=request.params;
  if(!Array.isArray(params))throw dappError(-32602,'Invalid request parameters.');
  if(method==='eth_sendTransaction') {
    const tx=params[0];
    if(params.length!==1||!tx||!address(tx.from)||!same(tx.from,account)||!address(tx.to))throw dappError(-32602,'The transaction must be sent from your smart account to a valid address. Contract creation is not supported.');
    if(tx.chainId!=null&&Number(tx.chainId)!==19480)throw dappError(4901,'The transaction targets a different network.');
    const value=tx.value??'0x0',data=tx.data??tx.input??'0x';
    if(typeof value!=='string'||typeof data!=='string'||!/^0x[0-9a-f]+$/i.test(value)||!/^0x(?:[0-9a-f]{2})*$/i.test(data)||tx.data&&tx.input&&tx.data!==tx.input)throw dappError(-32602,'Invalid transaction value or calldata.');
    return {kind:'transaction',to:tx.to,value:BigInt(value),data};
  }
  const [payload,signer]=params;
  if(params.length!==2||!same(signer,account)||typeof payload!=='string'||!/^0x(?:[0-9a-f]{2})*$/i.test(payload))throw dappError(-32602,'personal_sign needs exact hex message bytes and your smart account address.');
  try {
    const bytes=Uint8Array.from(payload.slice(2).match(/../g)||[],b=>parseInt(b,16));
    const message=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    if(Array.from(new TextEncoder().encode(message)).map(b=>b.toString(16).padStart(2,'0')).join('')!==payload.slice(2).toLowerCase())throw new Error();
    return {kind:'message',message,payload};
  }catch{throw dappError(4200,'Binary message signing is not supported yet. No signature was created.');}
}
export function dappMetadata(metadata={}) {
  let domain='Unknown origin',icon='';
  try{const u=new URL(metadata.url);if(u.protocol==='https:'||u.protocol==='http:')domain=u.host;}catch{}
  // Only HTTPS peer icons are displayed; never evaluate SVG markup or peer HTML.
  try{const u=new URL(metadata.icons?.[0]);if(u.protocol==='https:'&&!u.username&&!u.password)icon=u.href;}catch{}
  return {name:String(metadata.name||'Unnamed dApp').slice(0,120),url:String(metadata.url||''),domain,icon};
}
export function createWalletConnectDapp({projectId,getAccount,getScope,getProtection=()=>null,assertReady,onChange=()=>{},execute,sign,verify,loadSdk}={}) {
  let kit,initializing,scope='',items=[],busy=false,notice='';
  const settled=new Map();
  const requestKey=e=>e.topic+':'+e.id;
  const setup=projectSetup(projectId);
  const sessions=()=>Object.values(kit?.getActiveSessions()||{}).filter(s=>Object.values(s.namespaces||{}).some(ns=>(ns.accounts||[]).some(a=>same(a,QMS_CHAIN+':'+getAccount()))));
  const snapshot=()=>({setup,sessions:sessions().map(s=>({topic:s.topic,...dappMetadata(s.peer?.metadata)})),pending:items[0]||null,busy,notice});
  const emit=()=>onChange(snapshot());
  const ready=()=>{assertReady?.();if(!getScope())throw dappError(4100,'Connect your smart account first.');if(!address(getAccount()))throw dappError(4100,'Connect and create your smart account first.');};
  const respond=(e,error,result)=>kit.respondSessionRequest({topic:e.topic,response:{id:e.id,jsonrpc:'2.0',...(error?{error:{code:error.code||-32603,message:error.message||'Request failed.'}}:{result})}});
  const syncScope=async()=>{
    const next=getScope();if(scope&&scope!==next){
      scope=next;settled.clear();const old=items;items=[];notice='Account changed. Connect the dApp again for this account.';
      for(const item of old){try{if(item.kind==='proposal')await kit.rejectSession({id:item.event.id,reason:{code:4001,message:'Wallet account changed.'}});else await respond(item.event,dappError(4100,'Wallet account changed.'));}catch{}}
      for(const s of Object.values(kit?.getActiveSessions()||{})){try{await kit.disconnectSession({topic:s.topic,reason:{code:6000,message:'Wallet account changed.'}});}catch{}}
    }scope=next;emit();
  };
  async function init(){
    if(!setup.ready){emit();throw dappError(4200,setup.message);}
    ready();if(kit)return kit;
    if(!initializing)initializing=(async()=>{
      const sdk=loadSdk?await loadSdk():await Promise.all([import('@reown/walletkit'),import('@walletconnect/core')]).then(([w,c])=>({WalletKit:w.WalletKit,Core:c.Core}));
      const initialScope=getScope();
      const core=new sdk.Core({projectId,customStoragePrefix:'quantumsafe-dapp-wallet'});
      const instance=await sdk.WalletKit.init({core,metadata:{name:'QuantumSafe',description:'QuantumSafe Smart Account on QMS Testnet',url:typeof location!=='undefined'?location.origin:'https://www.getquantumsafe.xyz',icons:[]}});
      kit=instance;scope=initialScope;
      const onProposal=async event=>{
        try{if(items.some(i=>i.event.id===event.id&&i.kind==='proposal'))return;ready();if(scope!==getScope())throw dappError(4100,'Account changed. Pair again.');buildDappNamespaces(event,getAccount());items.push({kind:'proposal',event,scope:getScope(),protection:getProtection(),metadata:dappMetadata(event.params?.proposer?.metadata)});emit();}
        catch(e){notice=e.message;await kit.rejectSession({id:event.id,reason:{code:e.code||4001,message:e.message}}).catch(()=>{});emit();}
      };
      kit.on('session_proposal',onProposal);
      const onRequest=async event=>{
        try{if(settled.has(requestKey(event))){await respond(event,null,settled.get(requestKey(event)));return;}if(items.some(i=>i.kind==='request'&&i.event.id===event.id&&i.event.topic===event.topic))return;ready();if(scope!==getScope())throw dappError(4100,'Account changed. Pair again.');const session=kit.getActiveSessions()[event.topic];const request=validateDappRequest(event,session,getAccount());items.push({kind:'request',event,scope:getScope(),protection:getProtection(),request,metadata:dappMetadata(session.peer?.metadata)});emit();}
        catch(e){notice=e.message;await respond(event,e).catch(()=>{});emit();}
      };
      kit.on('session_request',onRequest);
      kit.on('session_delete',({topic})=>{items=items.filter(i=>i.event.topic!==topic);emit();});
      kit.on('session_authenticate',async event=>{notice='One-click dApp authentication is not supported. Use a standard WalletConnect session.';await kit.rejectSessionAuthenticate({id:event.id,reason:{code:4200,message:notice}}).catch(()=>{});emit();});
      kit.on('proposal_expire',({id})=>{items=items.filter(i=>i.kind!=='proposal'||i.event.id!==id);emit();});
      kit.on('session_request_expire',({id})=>{items=items.filter(i=>i.kind!=='request'||i.event.id!==id);emit();});
      await syncScope();
      // Recover SDK-persisted prompts without executing any of them.
      for(const event of kit.getPendingSessionProposals?.()||[])await onProposal(event);
      for(const event of kit.getPendingSessionRequests?.()||[])await onRequest(event);
      emit();return kit;
    })().catch(e=>{initializing=null;notice='Could not start dApp Connect. Check your connection and project ID.';emit();throw e;});
    return initializing;
  }
  return {snapshot,syncScope,init,
    async pair(uri){ready();const pairScope=getScope();const valid=validateWalletConnectUri(uri);const k=await init();ready();if(pairScope!==getScope())throw dappError(4100,'Wallet changed. Paste a new pairing link.');notice='Waiting for the dApp connection request...';emit();try{await k.pair({uri:valid});}catch(e){notice='Could not pair. Get a fresh WalletConnect link and try again.';emit();throw dappError(-32000,notice);}},
    async disconnect(topic){await init();if(!sessions().some(s=>s.topic===topic))throw dappError(4100,'Session is not available for this account.');await kit.disconnectSession({topic,reason:{code:6000,message:'Disconnected by user.'}});items=items.filter(i=>i.event.topic!==topic);emit();},
    async reject(){if(busy)return;const item=items[0];if(!item)return;if(item.kind==='proposal')await kit.rejectSession({id:item.event.id,reason:{code:4001,message:'Connection declined by user.'}});else await respond(item.event,dappError(4001,'Request declined by user.'));items=items.filter(i=>i!==item);emit();},
    async approve(){
      if(busy)throw dappError(-32002,'A request is already being confirmed.');const item=items[0];if(!item)throw dappError(-32000,'This request has expired.');
      ready();if(item.protection!==getProtection())throw dappError(4100,'Signing protection changed. Reject this request and ask the dApp to retry.');if(item.scope!==getScope())throw dappError(4100,'Wallet changed. Review a new request.');busy=true;emit();let outcome={};
      try{
        if(item.kind==='proposal'){await kit.approveSession({id:item.event.id,namespaces:buildDappNamespaces(item.event,getAccount())});}
        else{
          const request=validateDappRequest(item.event,kit.getActiveSessions()[item.event.topic],getAccount());
          let result;
          if(request.kind==='transaction'){const tx=await execute(request,item.scope);if(!/^0x[0-9a-f]{64}$/i.test(tx?.txHash||''))throw dappError(-32603,'No confirmed transaction hash was returned. Check Activity before retrying.');result=tx.txHash;outcome={txHash:tx.txHash};}
          else{const signed=await sign(request.message,item.scope);const checked=await verify(request.message,signed.signature,item.scope);if(!checked?.valid)throw dappError(4200,'The active protection could not verify this EIP-1271 signature.');result=signed.signature;}
          settled.set(requestKey(item.event),result);
          try{await respond(item.event,null,result);}catch{const error=dappError(-32000,outcome.txHash?'Transaction confirmed, but the response could not reach the dApp. Check Activity before retrying.':'The message was signed, but the response could not reach the dApp.');error.txHash=outcome.txHash;throw error;}
        }
        notice=item.kind==='proposal'?'dApp connected. Every signing request still needs your approval.':'Request completed.';
        items=items.filter(i=>i!==item);return outcome;
      }catch(e){if(item.kind==='request'){if(!settled.has(requestKey(item.event)))await respond(item.event,e).catch(()=>{});items=items.filter(i=>i!==item);}throw e;}
      finally{busy=false;emit();}
    }
  };
}
