let signupMode = 'hybrid';
let createPredictedAddress='';
function keyBatchSize(s=current()){return Number(s?.keysPerBatch || (s?.protocolVersion===3?64:16));}
function signupProtectionCards(){return '<div class="qs-signup-protection" role="group" aria-label="Initial signing protection">'+(helpers().securityEngines||[]).map(e=>'<button type="button" id="qsSignup_'+e.id+'" data-signup-mode="'+e.id+'" '+(['mldsa','hybrid-mldsa'].includes(e.id)&&!current()?.mlDsaAvailable?'disabled title="Awaiting testnet deployment" ':'')+'class="qs-signup-option'+(signupMode===e.id?' is-selected':'')+'" aria-pressed="'+String(signupMode===e.id)+'">'+emojiBadge(e.id,'qs-emoji-small')+'<span><b>'+esc(e.label)+'</b><small>'+esc(e.summary)+'</small></span>'+securityRating(e)+'</button>').join('')+'</div>';}
// Shared live-flow UI. Injected inside initLiveWalletBridge by the wallet builder.
const esc = htmlEscape;
// The landing mark rotates into place, then its core resolves into one check.
let confirmationLogoSerial=0;
quantumSuccessEmblem = function(active=true){
  const id='qs-confirm-logo-'+(++confirmationLogoSerial);
  return '<div class="qs-success qs-brand-confirmation'+(active?' is-confirmed':'')+'" role="img" aria-label="QuantumSafe confirmation">'+
    '<svg viewBox="0 0 64 64" width="72" height="72" fill="none" aria-hidden="true">'+
    '<defs><linearGradient id="'+id+'" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff4fb8"/><stop offset="1" stop-color="#c9127f"/></linearGradient></defs>'+
    '<g class="qs-confirm-logo"><polygon points="22,6 42,6 58,22 58,42 42,58 22,58 6,42 6,22" stroke="url(#'+id+')" stroke-width="7" stroke-linejoin="round"/>'+
    '<polygon class="qs-confirm-core" points="32,22 42,32 32,42 22,32" fill="currentColor"/>'+
    '<path d="M40 40L54 54" stroke="url(#'+id+')" stroke-width="7" stroke-linecap="round"/></g>'+
    '<path class="qs-confirm-check" d="M20 33L28 41L44 24" pathLength="100" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>'+
    '</svg></div>';
};
let flowBusy = false, connectIntent = false, changingOwner = false, restoreIntent = false, reviewing = 0, lastLiveBalance;
let connectWaiting = false, connectEpochUi = 0, lastConnectTarget = null, recPendingRoot = '';
let introStep = 0, introActive = false, introOwner = '', onboardingTail = '', connectedWalletMeta = null, lastTxHashUi = '', securityPrefill = '';
let findingActive = false, findingRetryTimer = 0, squareCloseTimer = 0;
let liveSwapQuoteTimer = 0, liveSwapQuoteSeq = 0;
const FINDING_RETRY_MS = 5000;
const SQUARE_CLOSE_MS = 180;
const LIVE_SWAP_QUOTE_MS = 280;
const current = () => getBridge()?.state || liveState;
const helpers = () => getBridge()?.helpers || {};
const STATUS_EMOJI = Object.freeze({warning:'\u26a0\ufe0f',ecdsa:'\ud83d\udd11',pq:'\ud83d\udee1\ufe0f',hybrid:'\ud83d\udd10',timelock:'\u23f3',backup:'\ud83d\udcbe',success:'\u2705',funds:'\ud83d\udca7',info:'\u2139\ufe0f'});
function emojiBadge(kind,extra=''){
  if(kind==='mldsa')kind='pq';if(kind==='hybrid-mldsa')kind='hybrid';
  const name=Object.hasOwn(STATUS_EMOJI,kind)?kind:'info';
  return '<span class="qs-emoji-badge qs-emoji-'+name+(extra?' '+extra:'')+'" data-emoji="'+name+'" aria-hidden="true">'+STATUS_EMOJI[name]+'</span>';
}
function officialTlogo(sym, extra){
  const t = (typeof TOKENS === 'object' && TOKENS && TOKENS[sym]) || {sym, cls:'custom'};
  const extraCls = extra ? ' '+extra : '';
  if (t.custom) {
    const letter = String(t.sym || sym || '?').replace(/^0x/i,'').replace(/[^A-Za-z0-9]/g,'').slice(0,1).toUpperCase() || '?';
    return '<div class="tlogo custom letter'+extraCls+'" aria-hidden="true"><span>'+esc(letter)+'</span></div>';
  }
  const src = t.logo || ({QMS:'/tokens/qms.png',WQMS:'/tokens/wqms.png',USDC:'/tokens/usdc.svg',USDT:'/tokens/usdt.png',WBTC:'/tokens/wbtc.png',WETH:'/tokens/weth.png'}[String(sym || '').toUpperCase()]);
  if (src) return '<div class="tlogo '+(t.cls || String(sym || 'custom').toLowerCase())+' has-img'+extraCls+'" style="overflow:hidden"><img src="'+esc(src)+'" alt="" draggable="false" width="32" height="32" style="width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;display:block"></div>';
  const letter = String(t.sym || sym || '?').replace(/^0x/i,'').replace(/[^A-Za-z0-9]/g,'').slice(0,1).toUpperCase() || '?';
  return '<div class="tlogo custom letter'+extraCls+'" aria-hidden="true"><span>'+esc(letter)+'</span></div>';
}
// Token identity stays attached to amounts, including receipts and background flows.
function tokenValueIcons(value){
  const symbols=String(value??'').split(/[^A-Za-z0-9_]+/).filter(Boolean);
  const known=typeof TOKENS==='object'&&TOKENS?TOKENS:{};
  const keys=[...new Set(symbols.filter(sym=>Object.hasOwn(known,sym)||['QMS','WQMS','USDC','USDT','WBTC','WETH'].includes(sym)))];
  return keys.length?'<span class="qs-value-coins" aria-hidden="true">'+keys.map(sym=>officialTlogo(sym,'qs-inline-coin')).join('')+'</span>':'';
}
function flowAssetStrip(review){
  if(!review)return '';
  const amounts=review.kind==='swap'
    ? [{sym:review.from,amount:review.amtIn},{sym:review.to,amount:review.amtOut}]
    : review.kind==='batch'
      ? (review.changes||[]).filter(c=>c.outgoing).map(c=>({sym:c.sym,amount:c.amount}))
      : [{sym:review.sym,amount:review.exactAmount??review.amtIn}];
  const assets=amounts.filter(a=>a.sym);
  if(!assets.length)return '';
  return '<div class="qs-flow-assets" aria-label="Transaction assets">'+assets.map(a=>'<div class="qs-flow-asset">'+officialTlogo(a.sym)+'<span><b>'+esc(a.amount!=null?displayReviewAmt(a.amount,6)+' '+a.sym:a.sym)+'</b><small>QMS Testnet</small></span></div>').join('<span class="qs-flow-asset-arrow" aria-hidden="true">&#8594;</span>')+'</div>';
}
try { tlogo = officialTlogo; } catch {}
try { window.tlogo = officialTlogo; } catch {}
const uiStage = () => {
  const s=current();
  if(typeof helpers().walletStage==='function')return helpers().walletStage(s);
  return !s?.ready ? 'loading' : !s.isConnected ? 'connect' : !s.isCorrectChain ? 'network' : (!(s.isAccountDeployed&&s.smartAccountAddress)&&(s.isAccountStateLoading || s.accountLookupError)) ? 'loading' : s.mustCreate || !s.isAccountDeployed ? 'create' : 'ready';
};
const liveError = e => getBridge()?.actions.humanizeError(e) || (typeof e === 'string' ? e : e?.message) || 'Something went wrong. Try again.';
function walletIdentity() {
  const s=current();
  const id=helpers().liveWalletIdentity;
  if(typeof id==='function')return id(s, 'live');
  return ['live', Number(s?.activeChainId||0), String(s?.address||'').toLowerCase(), String(s?.smartAccountAddress||'').toLowerCase(), !!s?.isConnected].join(':');
}
function invalidateStaleWork() {
  reviewing++;
  pending=null;
  lastLiveBalance=undefined;
  clearTimeout(reviewExpiryTimer);
}
function applyModalShell(shell) {
  try{
    modal.classList.remove('qs-detail-shell','qs-token-detail');
    modal.classList.remove('qs-intro-shell','qs-flow-shell','qs-square-shell','qs-acct-square','qs-recv-square','qs-tx-square','qs-asset-square','qs-review-square','qs-create-square','qs-funds-shell','qs-deposit-square','qs-security-square','qs-network-square','qs-updates-square','qs-compact-shell','qs-utility-shell','qs-recovery-square','qs-result-square','qs-swap-result','qs-square-out');
    overlay.classList.remove('qs-square-closing');
    String(shell||'').split(/\s+/).forEach(c=>{if(c)modal.classList.add(c);});
  }catch{}
}
function prefersReducedMotion(){
  try{return !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;}catch{return false;}
}
let walletOperation=null,walletOperationSerial=0;
function operationScope(){const s=current();return [String(s?.address||'').toLowerCase(),Number(s?.activeChainId||0)].join(':');}
function beginWalletOperation(kind,label){
  walletOperation={id:++walletOperationSerial,kind,label:label||({send:'Sending tokens',batch:'Sending batch',swap:'Swapping tokens',deposit:'Depositing QMS',security:'Updating protection',create:'Creating account',dapp:'dApp request'}[kind]||'Wallet request'),stage:'approval',running:true,hidden:false,scope:operationScope(),account:current()?.smartAccountAddress||current()?.factoryPredictedAddress||'',hash:'',error:null,view:null};
  renderWalletOperation();return walletOperation.id;
}
function operationMatchesCurrent(op=walletOperation){return !!op&&op.scope===operationScope()&&(op.kind==='create'||!op.account||String(op.account).toLowerCase()===String(current()?.smartAccountAddress||'').toLowerCase());}
function updateWalletOperation(stage,hash,error,view){
  const op=walletOperation;if(!op)return;
  if(hash)op.hash=hash;
  if(view)op.view=view;
  if(error)op.error=error;
  if(stage==='error'){
    const info=transactionErrorContext(error,op.hash);op.hash=info.hash||op.hash;
    op.stage=info.submitted&&!info.reverted&&!info.missing?'attention':Number(error?.code)===4001||/reject|denied|declined|cancelled|canceled/i.test(String(error?.message||error||''))?'declined':'error';op.running=false;
  }else if(stage==='complete'||stage==='success'){op.stage='success';op.running=false;}
  else if(op.running)op.stage=stage==='success'||stage==='created'?'submitted':stage;
  renderWalletOperation();
}
function renderWalletOperation(){
  const dock=$('#qsOperationDock'),op=walletOperation;if(!dock)return;
  dock.hidden=!op||!op.hidden;
  if(!op||!op.hidden)return;
  const pending=op.running;
  const title=op.stage==='success'?(op.resultTitle||'Transaction confirmed'):op.stage==='declined'?'Request declined':op.stage==='attention'?'Check transaction status':op.stage==='error'?'Request needs attention':op.label;
  const copy=op.stage==='approval'?'Confirm or reject in your wallet':op.stage==='submitted'?'Waiting for QMS Testnet confirmation':op.stage==='success'?'Confirmed. Your balances are refreshing.':op.stage==='declined'?'The request was declined in your wallet.':op.stage==='attention'?'Not yet verified. Check the receipt before retrying.':liveError(op.error||'Open details to see what happened.');
  const mark=pending?'<span class="qs-operation-spinner"></span><svg viewBox="0 0 64 64" fill="none"><polygon points="22,6 42,6 58,22 58,42 42,58 22,58 6,42 6,22" stroke="currentColor" stroke-width="5"/><path d="M40 40L54 54" stroke="currentColor" stroke-width="5"/><circle cx="32" cy="32" r="4" fill="currentColor"/></svg>':op.stage==='success'?'&#10003;':op.stage==='declined'?'&#215;':'!';
  dock.innerHTML='<div class="qs-operation-card" data-stage="'+esc(op.stage)+'"><span class="qs-operation-mark" aria-hidden="true">'+mark+'</span><div class="qs-operation-copy"><b>'+esc(title)+'</b><p>'+esc(copy)+'</p><small>'+esc(op.account?shortAddr(op.account)+' / QMS Testnet':'QMS Testnet')+'</small></div>'+(!pending?'<button type="button" class="qs-operation-dismiss" id="qsDismissOperation" aria-label="Dismiss transaction status">&#215;</button>':'')+'<div class="qs-operation-footer"><span>'+esc(pending?'Still running in the background':op.stage==='success'?'Confirmed':op.stage==='declined'?'Declined':'Needs attention')+'</span><button type="button" id="qsOpenOperation">View details <span aria-hidden="true">&#8599;</span></button></div>'+(pending?'<div class="qs-operation-track" aria-hidden="true"><i></i></div>':'')+'</div>';
  $('#qsOpenOperation').onclick=reopenWalletOperation;
  $('#qsDismissOperation')?.addEventListener('click',()=>{if(walletOperation&&!walletOperation.running){walletOperation=null;renderWalletOperation();}});
}
function minimizeWalletOperation(){
  if(!walletOperation?.running)return false;
  walletOperation.hidden=true;finishFlowModal();renderWalletOperation();return true;
}
function reopenWalletOperation(){
  const op=walletOperation;if(!op)return;
  op.hidden=false;renderWalletOperation();
  if(!operationMatchesCurrent(op)){
    showFlow(op.running?op.label:(op.resultTitle||'Transaction details'),'<p class="m-sub">This request belongs to '+esc(op.account||'your previous account')+'. Your current account is unchanged.</p>'+resultSummary([['Network','QMS Testnet']],op.running?'Pending':op.stage==='success'?'Confirmed':'Needs attention'),resultExplorerButton(op.hash)+'<button class="btn ghost" data-close>Done</button>');return;
  }
  if(op.view)op.view();
}

function showFlow(title,body,buttons='',shell='') {
  clearTimeout(reviewExpiryTimer);
  clearTimeout(squareCloseTimer);
  const minimizable=!!(flowBusy&&walletOperation?.running&&!walletOperation.hidden);
  if(minimizable)buttons+=actionButton('qsMinimizeOperation','Continue in background',false);
  openModal('<div class="m-head"><h2>'+esc(title)+'</h2>'+xBtn+'</div><div class="m-body">'+body+'<div id="qsFlowError" role="alert"></div></div>'+(buttons?'<div class="m-actions">'+buttons+'</div>':''));
  applyModalShell(shell||'qs-square-shell qs-compact-shell');
  if(/^(Create spending key|Custom tokens|Gas & Paymaster|Sign a message|Saved contacts|Rename contact|Connect a dApp|Emergency recovery)$/.test(title))modal.classList.add('qs-utility-shell');
  if(title==='Sign a message')modal.classList.add('qs-message-shell');
  $$('[data-close]',modal).forEach(b=>b.onclick=closeModal);
  if(minimizable)$('#qsMinimizeOperation').onclick=minimizeWalletOperation;
}
function resultSummary(rows,status='Confirmed'){
  return '<dl class="qs-result-summary">'+rows.concat([['Status',status]]).map(([label,value,full])=>'<div><dt>'+esc(label)+'</dt><dd'+(full?' title="'+esc(full)+'"':'')+'>'+esc(value??'Not available')+tokenValueIcons(value)+'</dd></div>').join('')+'</dl>';
}
function resultExplorerButton(hash){
  if(!hash)return '';
  const url=getBridge()?.actions.getExplorerTxUrl?.(hash)||('https://testnet.qmsscan.io/tx/'+hash);
  return '<a class="btn ghost qs-result-explorer" href="'+esc(url)+'" target="_blank" rel="noreferrer">View on QMS Scan <span aria-hidden="true">&#8599;</span></a>';
}
function leaveCompletion(destination){
  if(destination==='activity'){actFilter='all';if(typeof activityPageIndex!=='undefined')activityPageIndex=0;}
  closeModal();if(destination)go(destination);
}
function showCompletion({title,copy,rows=[],txHash,primaryId='qsResultDone',primaryLabel='Done',destination,status='Confirmed'}){
  flowBusy=false;
  if(walletOperation&&!walletOperation.running){const model={title,copy,rows,txHash,primaryId,primaryLabel,destination,status};walletOperation.resultTitle=title;walletOperation.view=()=>showCompletion(model);renderWalletOperation();if(walletOperation.dismissed||walletOperation.hidden)return;}
  if(walletOperation?.running){
    const model={title,copy,rows,txHash,primaryId,primaryLabel,destination,status};
    walletOperation.resultTitle=title;
    updateWalletOperation('complete',txHash,null,()=>showCompletion(model));
    if(walletOperation.hidden)return;
  }
  showFlow(title,
    '<div class="qs-result-brand" aria-hidden="true">'+quantumSuccessEmblem(true)+'</div>'+
    '<p class="qs-result-copy">'+esc(copy)+'</p>'+resultSummary(rows,status),
    resultExplorerButton(txHash)+actionButton(primaryId,primaryLabel),
    'qs-square-shell qs-result-square');
  $('#'+primaryId).onclick=()=>leaveCompletion(destination);
}
function securityCompletion(method,args,before,result){
  const names={ecdsa:'ECDSA',pq:'W-OTS+',hybrid:'Hybrid',mldsa:'ML-DSA','hybrid-mldsa':'Hybrid ML-DSA + wallet'};
  const previous=names[before?.activeValidator]||'Previous protection';
  const selected=names[args[0]||result?.targetScheme||before?.pendingValidatorSwitch?.targetScheme]||'Selected protection';
  if(method==='abandonPending')return{title:'Local record cleared',copy:'The saved transaction record was removed from this browser. This does not cancel a transaction already sent to the network.',rows:[['Saved record','Cleared'],['On-chain transaction','Unchanged']],status:'Local change'};
  if(method==='switchValidator' && before?.isV2Account!==false)return{title:selected+' switch proposed',copy:'Your switch to '+selected+' is queued on-chain. '+previous+' stays active during the 24-hour timelock. Activate it from Security after the wait, or cancel it before activation.',rows:[['Current protection',previous],['Proposed protection',selected],['Timelock','24 hours']]};
  if(method==='switchValidator'||method==='executePendingSwitch')return{title:selected+' activated',copy:selected+' now protects your account. Your smart account address stays exactly the same.',rows:[['Previous protection',previous],['Active protection',selected],['Smart account','Same address']]};
  if(method==='cancelPendingSwitch')return{title:'Switch cancelled',copy:'Your pending protection switch was cancelled. '+previous+' stays active and your smart account address is unchanged.',rows:[['Active protection',previous],['Pending switch','Cancelled']]};
  if(method==='clearRecoveryRoot')return{title:'Recovery backup cleared',copy:'The previous recovery backup can no longer recover this account. You can set up a new independent backup in Security.',rows:[['Recovery','Cleared'],['Daily protection',previous]]};
  if(method==='setMlDsaOwnerRecovery')return{title:args[0]?'Wallet recovery enabled':'Wallet recovery disabled',copy:args[0]?'Your wallet can propose key recovery after a 24-hour wait.':'Only your current signing key can authorize a new key. Keep its encrypted backup safe.',rows:[['Owner recovery',args[0]?'24-hour delay':'Disabled']]};
  if(method==='rotateMlDsaKey')return{title:'ML-DSA key rotated',copy:'Your new key is active. Keep the encrypted backup you just saved. Previous keys can no longer sign for this account.',rows:[['Protection',previous],['Key','Reusable ML-DSA-44'],['Address','Unchanged']]};
  if(method==='reseedKeys')return{title:'Signing keys refreshed',copy:'Your new batch of '+keyBatchSize(before)+' one-time keys is ready. Save a fresh encrypted backup before your next send.',rows:[['Protection',previous],['New key batch',keyBatchSize(before)+' one-time keys'],['Next step','Save your backup']]};
  if(method==='revokeTokenApproval')return {title:'Approval revoked',copy:'The contract can no longer spend this token from your smart account. The approvals list is refreshing.',rows:[['Spender',shortAddr(args[0]?.spender||'')],['Allowance','0']]};
  if(method==='createSessionKey')return {title:'Spending key created',copy:result?.sessionRefreshFailed?'The key was authorized. Refresh Security to load its latest status.':'The limited spending key is authorized. Its secret stays in this tab.',rows:[['Per transfer',displayReviewAmt(tokenUnitsText(args[0]?.maxPerTx||0n,18),6)+' QMS'],['Budget',displayReviewAmt(tokenUnitsText(args[0]?.maxTotal||0n,18),6)+' QMS']]};
  if(method==='revokeSessionKey')return {title:'Spending key revoked',copy:'This spending key is disabled on-chain.',rows:[['Key',shortAddr(args[0]||'')]]};
  if(method==='resendPending'&&result?.batchUnconfirmed)return{title:'Batch receipt confirmed',copy:'The network confirmed your retried receipt. Check Activity while token movements are verified.',rows:[['Token movements','Not yet verified'],['Network','QMS Testnet']],status:'Receipt confirmed'};
  if(method==='resendPending')return{title:'Transaction confirmed',copy:'Your saved transaction is confirmed on QMS Testnet. Check Activity for the transfer details.',rows:[['Transaction','Retried and confirmed'],['Network','QMS Testnet']]};
  return{title:'Protection updated',copy:'Your protection change is confirmed. Review the details in Security.',rows:[['Network','QMS Testnet']]};
}
function transferCompletion(review,result={}){
  const outgoing=(review.changes||[]).filter(c=>c.outgoing);
  const rows=review.kind==='batch'
    ? [['Recipients',String(review.recipients?.length||review.rows?.length||0)],...outgoing.slice(0,3).map(c=>['Total sent',displayReviewAmt(c.amount,6)+' '+c.sym]),...(outgoing.length>3?[['More assets',String(outgoing.length-3)+' in Activity']]:[])]
    : [['Amount',displayReviewAmt(review.exactAmount||review.amtIn||'0',6)+' '+(review.sym||'QMS')],...(review.to?[['To',shortAddr(review.to),review.to]]:[])];
  if(result.batchUnconfirmed)return{title:'Batch receipt confirmed',copy:'The network confirmed the receipt. Token movements are still being verified. Check Activity for the latest details.',rows:[['Recipients',String(review.recipients?.length||review.rows?.length||0)],['Token movements','Not yet verified'],['Network','QMS Testnet']],status:'Receipt confirmed'};
  return{title:review.kind==='batch'?'Batch sent':'Transfer confirmed',copy:review.kind==='batch'?'Your batch send is confirmed on QMS Testnet. Check Activity for each recipient.':'Your transfer is confirmed on QMS Testnet. Your balances are refreshing.',rows:[...rows,['Network','QMS Testnet']]};
}
function finishSwapResult(review,result,motion,actual,receivedExact){
  const mode=review.quote?.mode||'swap';
  const title=({wrap:'Wrap confirmed',unwrap:'Unwrap confirmed',swap:'Swap confirmed'})[mode]||'Swap confirmed';
  const copy=actual?'Your '+mode+' is confirmed on QMS Testnet.':'Your '+mode+' is confirmed. The minimum received is shown while the final amount syncs.';
  const rows=[['Paid',displayReviewAmt(motion.amtIn,6)+' '+review.from],[actual?'Received':'Minimum received',displayReviewAmt(receivedExact,6)+' '+review.to],['Network','QMS Testnet']];
  const success=walletOperation?.hidden?null:$('.sx-done',modal);
  if(!success){showCompletion({title,copy,rows,txHash:result.txHash,primaryId:'qsViewActivity',primaryLabel:'View activity',destination:'activity'});return;}
  if(walletOperation?.running){walletOperation.resultTitle=title;updateWalletOperation('complete',result.txHash,null,()=>showCompletion({title,copy,rows,txHash:result.txHash,primaryLabel:'View activity',destination:'activity'}));}
  applyModalShell('qs-swap-result');
  const heading=$('.sx-done .ttl',modal);if(heading)heading.textContent=title;
  const summary=$('.sx-done .sm',modal);if(summary)summary.innerHTML='<p class="qs-result-copy">'+esc(copy)+'</p>'+resultSummary(rows);
  $('.sx-done .bk',modal)?.remove();$('#sxAct')?.remove();
  success.insertAdjacentHTML('beforeend','<div class="qs-result-actions">'+resultExplorerButton(result.txHash)+actionButton('sxAct','View activity')+'</div>');
  $('#sxAct').onclick=()=>{pending=null;leaveCompletion('activity');};
  // The original morph and QuantumSafe emblem remain; only the completion layout changes.
}
function qsLogoMark(size){
  const s=size||36;
  return '<img class="qs-logo-mark" src="/brand/quantumsafe.svg" width="'+s+'" height="'+s+'" alt="" draggable="false">';
}
function shortAddr(value){
  const a=String(value||'');
  if(a.length<12)return a;
  return a.slice(0,6)+'…'+a.slice(-4);
}
function rememberOwnerWallet(w){
  if(!w||!(w.name||w.icon||w.id||w.rdns))return;
  connectedWalletMeta=w;
  try{helpers().persistOwnerWalletMeta?.(w);}catch{}
  try{getBridge()?.actions.persistOwnerWalletMeta?.(w);}catch{}
}
function ownerWalletMeta(){
  const remembered=connectedWalletMeta||lastConnectTarget||helpers().readOwnerWalletMeta?.()||getBridge()?.actions.lastInjectedWallet?.()||null;
  const wallets=getBridge()?.actions.listInjectedWallets?.()||[];
  const key=v=>String(v||'').toLowerCase();
  const match=remembered?wallets.find(w=>
    (remembered.rdns&&w.rdns&&key(w.rdns)===key(remembered.rdns))||
    (remembered.id&&w.id&&key(w.id)===key(remembered.id))||
    (remembered.uuid&&w.uuid&&key(w.uuid)===key(remembered.uuid))
  ):null;
  const name=match?.name||remembered?.name;
  const icon=match?.icon||remembered?.icon;
  const id=match?.id||remembered?.id;
  if(name||icon||id)return Object.assign({},remembered||{},match||{},{name:name||'Connected wallet',icon:icon||'',id:id||''});
  return {name:'Connected wallet'};
}
function qsQmark(){
  return '<svg viewBox="0 0 64 64" class="qm" aria-hidden="true"><polygon points="22,6 42,6 58,22 58,42 42,58 22,58 6,42 6,22" fill="none" stroke="currentColor" stroke-width="7" stroke-linejoin="round"/><polygon points="32,22 42,32 32,42 22,32" fill="currentColor"/><line x1="40" y1="40" x2="54" y2="54" stroke="currentColor" stroke-width="7" stroke-linecap="round"/></svg>';
}
function qsCardTraces(){
  return '<svg class="traces" viewBox="0 0 220 160" preserveAspectRatio="none" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M0 34 H70 L92 56 H220"/><path d="M0 62 H40 L62 84 H150 L172 106 H220"/><path d="M120 0 V22 L142 44"/><path d="M0 128 H96 L118 150"/></svg>';
}
function pinkWalletCard({title,address,copyId,compact,meta}){
  const addr=address?shortAddr(address):'';
  const copy=address&&copyId?copyAddressButton(copyId,address):'';
  const line=meta
    ? '<small>'+esc(meta)+'</small>'
    : '<span class="qs-wcard-row"><small class="mono">'+(addr?esc(addr):'Calculating address…')+'</small>'+copy+'</span>';
  return '<div class="wcard wc-pink qs-flow-wcard'+(compact?' is-compact':'')+'"><span class="wc-top"><span class="wc-ic">'+qsQmark()+'</span></span>'+qsCardTraces()+'<span class="wc-bot"><b>'+esc(title||'QuantumSafe')+'</b>'+line+'</span></div>';
}
function ownerChip(){
  const s=current();
  const w=ownerWalletMeta();
  return '<div class="qs-owner-chip">'+walletMark(w)+'<div><b>'+esc(w.name||'Connected wallet')+'</b><small class="mono">'+esc(shortAddr(s.address||''))+'</small></div></div>';
}
function setupFeeRow(){
  const s=current();
  const w=ownerWalletMeta();
  const estimate=s.setupFeeEstimate||s.estimatedSetupFee||'';
  const paid='<div class="d"><span>Paid by</span><b>'+esc(w.name||'Connected wallet')+'</b></div>';
  const fee=estimate?'<div class="d"><span>Setup fee</span><b>'+esc(estimate)+'</b></div>':'';
  const bal=s.ownerBalance?'<div class="d"><span>Wallet balance</span><b>'+esc(s.ownerBalance)+'</b></div>':'';
  return '<div class="details qs-fee-row">'+paid+fee+bal+'</div>';
}
function showIntroShell(html){
  clearTimeout(reviewExpiryTimer);
  openModal(html);
  applyModalShell('qs-intro-shell');
  $$('[data-close]',modal).forEach(b=>b.onclick=closeModal);
}
function copyAddressButton(id,value,label='address'){
  return '<button type="button" class="qs-copy" id="'+id+'" data-copy-addr="'+esc(value)+'" aria-label="Copy '+esc(label.toLowerCase())+'">Copy</button>';
}
function bindCopy(id){
  const b=$(id.startsWith('#')?id:'#'+id);if(!b)return;
  b.onclick=async()=>{
    const value=b.getAttribute('data-copy-addr')||b.dataset.copyAddr||'';
    if(!value)return;
    try{await navigator.clipboard.writeText(value);b.textContent='Copied';b.classList.add('copied');toast('Copied');setTimeout(()=>{if(b.isConnected){b.textContent='Copy';b.classList.remove('copied');}},1400);}
    catch{toast('Copy unavailable. Select the address to copy it.');}
  };
}
function hashChip(label,value,copyId,href){
  if(!value)return '';
  const open=href?'<a class="qs-hash-open" href="'+esc(href)+'" target="_blank" rel="noreferrer" aria-label="Open in explorer">↗</a>':'';
  return '<div class="qs-hash-row"><div class="qs-hash-copy"><small>'+esc(label)+'</small><b class="mono" title="'+esc(value)+'">'+esc(shortAddr(value))+'</b></div><div class="qs-hash-ops">'+copyAddressButton(copyId,value,label)+open+'</div></div>';
}
function explorerLink(hash){
  if(!hash)return '';
  const url=getBridge()?.actions.getExplorerTxUrl?.(hash)||('https://testnet.qmsscan.io/tx/'+hash);
  return '<a class="qs-scan-link" href="'+esc(url)+'" target="_blank" rel="noreferrer">View on QMS Scan ↗</a>';
}
function progressSteps(stage,labels,failedStep='approval'){
  const order=Object.keys(labels);
  const idx=Math.max(0,order.indexOf(stage==='error'?failedStep:stage));
  return '<ol class="qs-progress" aria-live="polite">'+order.map((key,i)=>{
    const state=stage==='error'&&i===idx?'fail':i<idx||stage==='created'||stage==='success'?'done':i===idx?'now':'wait';
    const marker=state==='done'?'&#10003;':state==='fail'?'&#215;':state==='now'?'':String(i+1);
    const status={done:'Completed',fail:'Failed',now:'In progress',wait:'Upcoming'}[state];
    return '<li class="'+state+'"'+(state==='now'?' aria-current="step"':'')+'><span class="qs-step-marker" role="img" aria-label="'+status+'">'+marker+'</span><span class="qs-step-label">'+esc(labels[key])+'</span></li>';
  }).join('')+'</ol>';
}
function swapDetailsCard(review,state,from,to,amountIn){
  const input=Number(review.exactAmount||review.amtIn||amountIn);
  const output=Number(review.quotedOutExact||review.amtOut);
  const rate=input>0&&output>0?output/input:NaN;
  const rateText=Number.isFinite(rate)?'1 '+from+' = '+rate.toLocaleString('en-US',{maximumSignificantDigits:6,useGrouping:false})+' '+to:'Unavailable';
  const mode=review.quote?.mode;
  const route=(mode==='wrap'?'Direct wrap':mode==='unwrap'?'Direct unwrap':'QWAP')+' · QMS Testnet';
  const sponsored=!!state?.useSponsoredSends&&state?.isPaymasterSponsored!==false;
  const protection=validatorEngineLabel(state?.activeValidator||'ecdsa');
  return '<section class="qs-swap-details" aria-label="Swap details"><h3>'+(['wrap','unwrap'].includes(mode)?'Conversion details':'Swap details')+'</h3><dl>'+[
    ['Rate',rateText],['Route',route],['Network fee',sponsored?'Sponsored':'Paid from smart account']
  ].map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+esc(value)+'</dd></div>').join('')+
    '<div><dt>Signing with</dt><dd><span class="qs-protection-badge">'+esc(protection)+'</span></dd></div></dl></section>';
}
function actionButton(id,label,primary=true){return '<button type="button" class="btn '+(primary?'primary':'ghost')+'" id="'+id+'">'+label+'</button>';}
async function flowAction(button,work,done,onError) {
  if(flowBusy)return;
  flowBusy=true;
  const label=button?.textContent;
  if(button){button.disabled=true;button.textContent='Waiting for your wallet…';}
  try {
    const result=await work();
    flowBusy=false;
    if(done)await done(result);
  } catch(e) {
    if(['VAULT_CANCELED','NEW_ACCOUNT_CANCELED'].includes(e?.code)){clearUnsubmittedWalletOperation();closeModal();return;}
    if(onError && await onError(e))return;
    if(!changingOwner)connectIntent=false;
    const box=$('#qsFlowError',modal);
    if(overlay.classList.contains('open')&&box){box.className='qs-err-box';paintValidationMessage(box,liveError(e));}
    else showFlow('Request needs attention','<div class="qs-err-box" role="alert">'+validationMessageHtml(liveError(e))+'</div><p class="m-sub">Your wallet is still available. Check Security or Activity before retrying a submitted request.</p>','<button class="btn primary" data-close>Back to wallet</button>');
  } finally {
    flowBusy=false;
    if(button?.isConnected){button.disabled=false;button.textContent=label;}
    if(typeof applyPendingLiveView==='function')applyPendingLiveView();
  }
}
function requireFlow() {
  if(flowBusy&&walletOperation?.running){reopenWalletOperation();toast('Finish the pending request before starting another.');return false;}
  if(uiStage()!=='ready'){openOnboardingModal();return false;}
  return true;
}
function walletMark(w){
  const src=w?.icon||({metamask:'/wallets/metamask.png',rabby:'/wallets/rabby.png',coinbase:'/wallets/coinbase.png',brave:'/wallets/brave.svg',trust:'/wallets/trust.svg',rainbow:'/wallets/rainbow.png',walletconnect:'/wallets/walletconnect.svg'}[String(w?.id||'').toLowerCase()]);
  if(src)return '<img class="qs-wallet-mark" alt="" src="'+esc(src)+'" width="38" height="38">';
  return '<span class="oi">'+ICON.shield+'</span>';
}
function cancelInAppConnect(){
  connectWaiting=false;
  connectIntent=false;
  connectEpochUi++;
  try{getBridge()?.actions.cancelConnect?.();}catch{}
}
function paintConnectWaiting(name,err){
  const mark=walletMark(lastConnectTarget||{name:name});
  showFlow('Check your wallet',
    '<div class="qs-connect-anim" aria-hidden="true">'+mark+'<span class="qs-connect-beam"></span>'+qsLogoMark(38)+'</div>'+
    '<p class="m-sub">Approve the connection in '+esc(name||'your wallet')+'. Connecting does not move funds.</p>'+
    (err?'<div class="qs-err-box" role="alert" id="qsFlowError">'+esc(err)+'</div>':'')+
    '<p class="m-sub">You can cancel and try again. Closing this window cancels the in-app wait. If a request is still open in the extension, reject it there.</p>',
    actionButton('qsConnectCancel','Cancel',false)+actionButton('qsConnectRetry','Try again'));
  $('#qsConnectCancel').onclick=()=>{cancelInAppConnect();openOnboardingModal();};
  $('#qsConnectRetry').onclick=()=>lastConnectTarget?.kind==='wc'?startWalletConnect():startBrowserConnect(lastConnectTarget);
}
function advanceAfterConnect(){
  const s=current();
  if(!s?.isConnected)return false;
  connectWaiting=false;
  if(uiStage()==='ready'){connectIntent=false;previousCloseFlow();go('home');return true;}
  openOnboardingModal();
  return true;
}
function showConnectFailure(e){
  connectWaiting=false;
  if(e?.code==='CONNECT_CANCELLED')return;
  connectIntent=false;
  showFlow('Could not connect',
    '<div class="qs-err-box" role="alert" id="qsFlowError">'+validationMessageHtml(liveError(e))+'</div>'+
    '<p class="m-sub">Your wallet is still available. Approve or reject any leftover request in the extension, then try again.</p>',
    actionButton('qsConnectRetry','Try again')+actionButton('qsConnectBack','Choose another wallet',false));
  $('#qsConnectRetry').onclick=()=>lastConnectTarget?.kind==='wc'?startWalletConnect():startBrowserConnect(lastConnectTarget);
  $('#qsConnectBack').onclick=()=>openOnboardingModal();
}
async function startBrowserConnect(target){
  const epoch=++connectEpochUi;
  lastConnectTarget=target||null;
  rememberOwnerWallet(target);
  changingOwner=false;
  connectWaiting=true;
  connectIntent=true;
  const name=target?.name||'your wallet';
  paintConnectWaiting(name);
  try{
    const b=getBridge();
    if(!b)throw Error('Wallet is still loading. Try again in a moment.');
    await b.actions.connectBrowser(target||undefined);
    if(epoch!==connectEpochUi)return;
    if(!advanceAfterConnect())paintConnectWaiting(name);
  }catch(e){
    if(epoch!==connectEpochUi)return;
    showConnectFailure(e);
  }
}
async function startWalletConnect(){
  const epoch=++connectEpochUi;
  lastConnectTarget={name:'WalletConnect',id:'walletconnect',kind:'wc'};
  rememberOwnerWallet(lastConnectTarget);
  changingOwner=false;
  connectWaiting=true;
  connectIntent=true;
  showFlow('Scan the WalletConnect QR',
    '<p class="m-sub">A WalletConnect window should appear with a QR code. Scan it with your mobile wallet. Cancel here if you close that window.</p>',
    actionButton('qsConnectCancel','Cancel',false)+actionButton('qsConnectRetry','Try again'));
  $('#qsConnectCancel').onclick=()=>{cancelInAppConnect();openOnboardingModal();};
  $('#qsConnectRetry').onclick=()=>startWalletConnect();
  try{
    const b=getBridge();
    if(!b)throw Error('Wallet is still loading. Try again in a moment.');
    await b.actions.connectWalletConnect();
    if(epoch!==connectEpochUi)return;
    if(!advanceAfterConnect())paintConnectWaiting('WalletConnect');
  }catch(e){
    if(epoch!==connectEpochUi)return;
    showConnectFailure(e);
  }
}
const previousCloseFlow=closeModal;
function finishFlowModal(){
  clearTimeout(reviewExpiryTimer);
  clearTimeout(findingRetryTimer);
  findingRetryTimer=0;
  findingActive=false;
  const square=(()=>{try{return modal.classList.contains('qs-square-shell')&&overlay.classList.contains('open');}catch{return false;}})();
  if(square&&!prefersReducedMotion()){
    try{modal.classList.add('qs-square-out');overlay.classList.add('qs-square-closing');}catch{}
    clearTimeout(squareCloseTimer);
    squareCloseTimer=setTimeout(()=>{
      previousCloseFlow();
      applyModalShell('');
    },SQUARE_CLOSE_MS);
    return;
  }
  previousCloseFlow();
  applyModalShell('');
}
closeModal=function(){
  if(document.querySelector('.modal-backdrop [role="dialog"]'))return;
  if(flowBusy){if(minimizeWalletOperation())return;toast('Finish or reject the request in your wallet.');return;}
  if(dappModalKind==='request'&&$('#qsDappApprove')&&dappSnapshot().pending){dappModalKind='';getBridge()?.actions.rejectDapp?.().catch(e=>toast(liveError(e)));}
  if(walletOperation&&!walletOperation.running)walletOperation.dismissed=true;
  if(connectWaiting)cancelInAppConnect();
  reviewing++;
  bridgePreviewObserver?.disconnect();
  connectIntent=false;
  changingOwner=false;
  restoreIntent=false;
  introActive=false;
  onboardingTail='';
  finishFlowModal();
};
function changeOwnerWallet(button){
  changingOwner=true;
  connectIntent=true;
  restoreIntent=false;
  introActive=false;
  openOnboardingModal();
  return flowAction(button,()=>getBridge().actions.disconnect(),()=>{
    if(connectWaiting||!changingOwner)return;
    connectIntent=true;
    restoreIntent=false;
    openOnboardingModal();
  });
}
function finishIntro(){
  const s=current();
  introActive=false;
  try{helpers().markWelcomeIntroSeen?.(s?.address);}catch{}
  openOnboardingModal('create');
}
function paintWelcomeIntro(){
  const s=current();
  const w=ownerWalletMeta();
  introActive=true;
  introOwner=String(s.address||'').toLowerCase();
  const predicted=s.factoryPredictedAddress||s.smartAccountAddress||'';
  const screens=[
    {
      title:'Welcome to QuantumSafe',
      lead:'Your owner wallet is connected. It owns the QuantumSafe smart account you are about to create.',
      art:'<div class="qs-intro-panel"><div class="qs-intro-link" aria-hidden="true"><div class="qs-wallet-visual">'+walletMark(w)+'<b>'+esc(w.name||'Connected wallet')+'</b><small class="mono">'+esc(shortAddr(s.address||''))+'</small></div><span class="qs-intro-beam"></span>'+pinkWalletCard({title:'QuantumSafe',address:predicted})+'</div></div>'
    },
    {
      title:'How the wallet works',
      lead:'One smart-account address. Switch between everyday signing and post-quantum signing whenever you want. The address stays the same.',
      art:'<div class="qs-intro-panel"><div class="qs-sign-stage" aria-hidden="true"><div class="qs-intro-link">'+'<div class="qs-wallet-visual">'+walletMark(w)+'<b>'+esc(w.name||'Owner wallet')+'</b><small class="mono">'+esc(shortAddr(s.address||''))+'</small></div><span class="qs-intro-beam"></span>'+pinkWalletCard({title:'QuantumSafe',address:predicted})+'</div><div class="qs-sign-flip"><span>ECDSA · standard</span><span>W-OTS+ · post-quantum</span></div><p class="qs-sign-note">The address stays the same</p></div></div>'
    },
    {
      title:'What you can do',
      lead:'Send, batch send, and swap from this account.',
      art:'<div class="qs-intro-panel"><div class="qs-preview-stack" aria-hidden="true">'+
        '<p class="qs-preview-label">Example preview</p>'+
        '<article class="qs-preview-card"><header><b>Send</b></header><div class="qs-preview-row"><div class="tk">'+tlogo('QMS')+'</div><div><b>Pay one address</b><small>0x7E4E…9253</small></div><div class="qs-preview-amt"><span class="amt">− 1.25 QMS</span></div></div></article>'+
        '<article class="qs-preview-card"><header><b>Batch send</b></header><div class="qs-preview-legs"><div class="qs-preview-row"><div class="tk">'+tlogo('QMS')+'</div><div><b>Recipient 1</b><small>0xC908…8bBB</small></div><div class="qs-preview-amt"><span class="amt">− 0.25 QMS</span></div></div><div class="qs-preview-row"><div class="tk">'+tlogo('USDC')+'</div><div><b>Recipient 2</b><small>0x31e1…0a05</small></div><div class="qs-preview-amt"><span class="amt">− 12.00 USDC</span></div></div></div></article>'+
        '<article class="qs-preview-card"><header><b>Swap</b></header><div class="qs-preview-row"><div class="tk">'+tlogo('QMS')+tlogo('USDC')+'</div><div><b>QMS → USDC</b><small>Quoted before you sign</small></div><div class="qs-preview-amt"><span class="amt in">+ 12.00 USDC</span></div></div></article>'+
      '</div></div>'
    }
  ];
  const last=screens.length-1;
  const step=Math.max(0,Math.min(introStep,last));
  const screen=screens[step];
  const dots='<div class="qs-intro-dots" role="tablist" aria-label="Intro steps">'+screens.map((_,i)=>'<button type="button" class="'+(i===step?'on':'')+'" data-intro-dot="'+i+'" aria-label="Step '+(i+1)+'"></button>').join('')+'</div>';
  showIntroShell(
    '<div class="qs-intro-top">'+(step===last?'':'<button type="button" class="qs-intro-skip" id="qsIntroSkip">Skip</button>')+xBtn+'</div>'+
    '<div class="qs-intro-grid" data-step="'+step+'">'+
      '<div class="qs-intro-copy"><h2>'+esc(screen.title)+'</h2><p class="qs-intro-lead">'+esc(screen.lead)+'</p>'+dots+
        '<div class="m-actions qs-intro-nav">'+(step>0?actionButton('qsIntroBack','Back',false):'')+actionButton('qsIntroNext',step===last?'Create account':'Next')+'</div>'+
      '</div>'+
      '<div class="qs-intro-art">'+screen.art+'</div>'+
    '</div>'
  );
  $$('[data-intro-dot]',modal).forEach(btn=>btn.onclick=()=>{introStep=Number(btn.getAttribute('data-intro-dot'))||0;paintWelcomeIntro();});
  const skip=$('#qsIntroSkip');if(skip)skip.onclick=finishIntro;
  $('#qsIntroNext').onclick=()=>{if(introStep>=last)return finishIntro();introStep+=1;paintWelcomeIntro();};
  const back=$('#qsIntroBack');if(back)back.onclick=()=>{introStep=Math.max(0,introStep-1);paintWelcomeIntro();};
}
function paintCreateProgress(stage,txHash,error){
  updateWalletOperation(stage,txHash,error,()=>paintCreateProgress(stage,txHash,error));
  if(walletOperation?.hidden)return;
  lastTxHashUi=txHash||lastTxHashUi||'';
  const s=current();
  const addr=createPredictedAddress||(signupMode==='ecdsa'?s.factoryPredictedAddress:'')||'';
  const labels={approval:'Waiting for approval in the wallet',submitted:'Transaction submitted, confirming on QMS Testnet',created:'Account created'};
  const title=stage==='error'?'Account creation needs attention':stage==='created'?'Your account is ready':'Creating your smart account';
  showFlow(title,
    pinkWalletCard({title:'QuantumSafe',address:addr,copyId:addr?'qsCopyProgress':''})+ownerChip()+
    (stage==='error'?'<div class="qs-err-box" role="alert">'+esc(error||'The request did not complete.')+'</div>':'')+
    progressSteps(stage,labels,lastTxHashUi?'submitted':'approval')+
    (lastTxHashUi&&stage!=='approval'?'<p class="m-sub">'+explorerLink(lastTxHashUi)+'</p>':'')+
    (stage==='approval'||stage==='submitted'?'<p class="m-sub">Approve in your wallet, then wait here for confirmation. A submitted transaction can be checked again after reloading.</p>':''),
    stage==='error'?actionButton('qsDeployRetry','Try again')+actionButton('qsChangeOwner','Change owner wallet',false):'',
    'qs-square-shell qs-create-square');
  bindCopy('qsCopyProgress');
  $('#qsDeployRetry')?.addEventListener('click',()=>startDeploy());
  $('#qsChangeOwner')?.addEventListener('click',()=>changeOwnerWallet($('#qsChangeOwner')));
}
function paintCreateSuccess(result){
  if(walletOperation?.running){walletOperation.resultTitle=result?.alreadyDeployed?'Welcome back':'Your account is ready';updateWalletOperation('complete',result?.txHash,null,()=>paintCreateSuccess(result));if(walletOperation.hidden)return;}
  connectIntent=false;restoreIntent=false;onboardingTail='success';
  const s=current();
  const addr=result?.accountAddress||s.smartAccountAddress||s.factoryPredictedAddress||'';
  showFlow(result?.alreadyDeployed?'Welcome back':'Your account is ready',
    '<div class="qs-ready-intro"><div class="qs-success-burst" aria-hidden="true">'+quantumSuccessEmblem(true)+'</div>'+
    '<p class="m-sub">'+(result?.alreadyDeployed?'Your smart account is ready. Add QMS to send or swap.':'Your smart account is live. Add QMS to make your first transfer.')+'</p></div>'+
    '<section class="qs-ready-wallet" aria-label="Your smart account"><div class="qs-ready-wallet-head"><span class="qs-ready-mark" aria-hidden="true">'+qsQmark()+'</span><div class="qs-ready-wallet-name"><b>QuantumSafe</b><span>Smart account</span></div>'+copyAddressButton('qsCopyCreated',addr,'smart account address')+'</div><div class="qs-ready-address"><span>Account address</span><code>'+esc(addr||'Address unavailable')+'</code></div></section>'+ownerChip()+
    resultSummary([['Protection',validatorEngineLabel(s.activeValidator||'ecdsa')],['Network','QMS Testnet']],result?.alreadyDeployed?'Already active':'Confirmed'),
    '<div class="qs-success-actions">'+actionButton('qsSkipFunds','Add funds')+actionButton('qsGoHome','Go to Home',false)+actionButton('qsGoSecurity','Manage protection',false)+resultExplorerButton(result?.txHash)+'</div>',
    'qs-square-shell qs-create-square qs-result-square');
  bindCopy('qsCopyCreated');
  $('#qsGoSecurity').onclick=()=>paintValidatorChoice();
  $('#qsSkipFunds').onclick=()=>paintAddFunds();
  $('#qsGoHome').onclick=()=>{closeModal();go('home');};
}
function openSecurityEngine(id){
  securityPrefill=id;
  closeModal();
  go('security');
}
function paintValidatorChoice(){
  onboardingTail='validator';
  const s=current();
  showFlow('Choose how you sign',
    pinkWalletCard({title:'QuantumSafe',address:s.smartAccountAddress||s.factoryPredictedAddress||'',copyId:(s.smartAccountAddress||s.factoryPredictedAddress)?'qsCopyProtect':''})+ownerChip()+
    '<p class="m-sub">You can change this later. Switching to W-OTS+ or Hybrid waits 24 hours and needs an encrypted backup before it activates.</p>'+
    '<div class="qs-val-grid">'+
      '<button type="button" class="qs-val-card" id="qsValEcdsa"><b>ECDSA</b><small>Everyday signing with your owner wallet. Fast to start. You can add post-quantum keys later without changing address.</small></button>'+
      '<button type="button" class="qs-val-card" id="qsValWots"><b>W-OTS+</b><small>One-time hash-based keys. Save an encrypted backup first. The switch becomes available after 24 hours.</small></button>'+
      '<button type="button" class="qs-val-card" id="qsValHybrid"><b>Hybrid</b><small>Owner wallet plus one-time keys together. Requires a backup. The 24-hour wait still applies.</small></button>'+
    '</div>',
    actionButton('qsValLater','Skip for now',false),
    'qs-flow-shell');
  bindCopy('qsCopyProtect');
  $('#qsValEcdsa').onclick=()=>{
    const active=current()?.activeValidator;
    if(!active||active==='ecdsa')return paintAddFunds();
    openSecurityEngine('ecdsa');
  };
  $('#qsValWots').onclick=()=>openSecurityEngine('pq');
  $('#qsValHybrid').onclick=()=>openSecurityEngine('hybrid');
  $('#qsValLater').onclick=()=>paintAddFunds();
}
function paintAddFunds(){
  onboardingTail='funds';
  const s=current();
  const addr=s.smartAccountAddress||s.factoryPredictedAddress||'';
  showFlow('Add funds',
    '<p class="m-sub">Scan or copy your smart account address to receive QMS.</p>'+
    '<div class="qs-funds-layout"><div class="qs-funds-code"><div class="qr-box qs-funds-qr" id="qsOnbQr"><small>Preparing QR…</small></div></div>'+
    '<section class="qs-funds-destination" aria-label="Receive destination"><span class="qs-funds-network">'+officialTlogo('QMS','qs-inline-coin')+'QMS Testnet</span><b>Your smart account</b><code>'+esc(addr||'Address unavailable')+'</code>'+copyAddressButton('qsCopyFunds',addr,'smart account address')+'</section></div>'+
    '<p class="qs-funds-network-note">Use QMS Testnet only. Funds sent on another network may be lost.</p>',
    actionButton('qsFundsHome','Go to Home')+actionButton('qsFundsSkip','Skip',false),
    'qs-square-shell qs-funds-shell');
  bindCopy('qsCopyFunds');
  const done=()=>{closeModal();go('home');};
  $('#qsFundsHome').onclick=done;$('#qsFundsSkip').onclick=done;
  const box=$('#qsOnbQr');
  getBridge()?.actions.makeQrDataUrl?.(addr)?.then(url=>{if(box?.isConnected)box.innerHTML='<img src="'+esc(url)+'" alt="Receive QR" width="168" height="168">';}).catch(()=>{if(box?.isConnected)box.textContent='QR unavailable. Copy the address instead.';});
}
async function startDeploy(){
  if(flowBusy)return;
  const s=current();
  const addr=s.factoryPredictedAddress||s.smartAccountAddress;
  if(!addr)return;
  flowBusy=true;
  beginWalletOperation('create');
  lastTxHashUi=s.pendingCreate?.hash||'';
  createPredictedAddress=signupMode==='ecdsa'?addr:'';
  if(signupMode==='ecdsa'||lastTxHashUi)paintCreateProgress(lastTxHashUi?'submitted':'approval',lastTxHashUi);else showFlow('Prepare your protection','<p class="m-sub">Save your encrypted backup before approving account creation. The account address is calculated from your protection and key root.</p>');
  try{
    const result=await getBridge().actions.deployAccount({protection:signupMode,onStage:(stage,extra)=>{
      const name=typeof stage==='string'?stage:stage?.stage;
      const hash=extra?.txHash||stage?.txHash;
      if(name==='backup'){overlay.classList.remove('open');return;}
      if(name==='prepared'){createPredictedAddress=extra?.accountAddress||'';return;}
      if(name==='approval'||name==='submitted'||name==='created')paintCreateProgress(name,hash);
    }});
    flowBusy=false;
    if(!result)throw Error('Account creation was canceled. Review again when you are ready.');
    paintCreateSuccess(result);
  }catch(e){
    flowBusy=false;
    if(['VAULT_CANCELED','NEW_ACCOUNT_CANCELED'].includes(e?.code)){clearUnsubmittedWalletOperation();closeModal();return;}
    paintCreateProgress('error',lastTxHashUi,liveError(e));
  }finally{
    flowBusy=false;
    if(typeof applyPendingLiveView==='function')applyPendingLiveView();
  }
}
function findingVisual(){
  const s=current();
  const w=ownerWalletMeta();
  const predicted=s.factoryPredictedAddress||s.smartAccountAddress||'';
  return '<div class="qs-finding-anim" role="status" aria-live="polite">'+
    '<div class="qs-intro-link qs-finding-link" aria-hidden="true">'+
      '<div class="qs-wallet-visual">'+walletMark(w)+'<b>'+esc(w.name||'Owner wallet')+'</b><small class="mono">'+esc(shortAddr(s.address||'')||'Waiting…')+'</small></div>'+
      '<span class="qs-intro-beam"></span>'+
      pinkWalletCard({title:'QuantumSafe',address:predicted,compact:true})+
    '</div>'+
    '<p class="m-sub">Checking your wallet and existing smart account on QMS Testnet. Your balances and keys stay untouched.</p>'+
    '<div id="qsFindingRetry"></div>'+
  '</div>';
}
function paintFindingRetry(err){
  const box=$('#qsFindingRetry');if(!box)return;
  if(!box.dataset.ready){
    box.innerHTML=(err?'<div class="qs-err-box" role="alert" id="qsFindingErr">'+esc(liveError(err))+'</div>':'')+
      '<p class="m-sub">Taking longer than expected? Try again, or reload the page.</p>'+
      '<div class="m-actions qs-finding-actions">'+actionButton('qsRetryAccount','Retry')+actionButton('qsReloadAccount','Reload page',false)+'</div>';
    try{box.dataset.ready='1';}catch{}
    const retry=$('#qsRetryAccount');if(retry)retry.onclick=()=>retryAccountLookup(retry);
    const reload=$('#qsReloadAccount');if(reload)reload.onclick=()=>location.reload();
  }else if(err){
    const existing=$('#qsFindingErr');
    if(existing)existing.textContent=liveError(err);
    else box.insertAdjacentHTML('afterbegin','<div class="qs-err-box" role="alert" id="qsFindingErr">'+esc(liveError(err))+'</div>');
  }
}
function scheduleFindingRetry(err){
  clearTimeout(findingRetryTimer);
  findingRetryTimer=0;
  if(err){paintFindingRetry(err);return;}
  findingRetryTimer=setTimeout(()=>{
    findingRetryTimer=0;
    if(findingActive&&uiStage()==='loading')paintFindingRetry();
  },FINDING_RETRY_MS);
}
openOnboardingModal=function(preferred) {
  const s=current();
  let stage=uiStage();
  if(discoverySetupIntent===securityScope(s)&&preferred==='create')stage='create';
  if(changingOwner&&stage!=='loading')stage='connect';
  if(preferred==='restore')restoreIntent=true;
  if(preferred==='create'){introActive=false;try{helpers().markWelcomeIntroSeen?.(s?.address);}catch{}}
  if(stage!=='loading'){findingActive=false;clearTimeout(findingRetryTimer);findingRetryTimer=0;}
  if(stage==='loading') {
    connectIntent=true;findingActive=false;
    if(overlay.classList.contains('open')&&!flowBusy)closeModal();
    connectIntent=true;paintDiscoveryCard();return;
  }
  if(stage==='connect') {
    const wallets=getBridge()?.actions.listInjectedWallets?.()||[];
    const injected=wallets.length?wallets.map((w,i)=>'<button class="qs-onb-opt" id="'+(i===0?'qsConnBrowser':'qsConnWallet'+i)+'" type="button">'+walletMark(w)+'<div><b>'+esc(w.name)+'</b><small>Installed in this browser</small></div><span>↗</span></button>').join(''):
      '<div class="qs-err-box" role="status" id="qsNoInjected">No browser wallet is installed in this browser. Install MetaMask, Rabby, or another extension, or connect a mobile wallet.</div>';
    showFlow(restoreIntent?'Restore your QuantumSafe wallet':'Your wallet starts here',
      '<p class="m-sub">Connect the owner wallet you use with QuantumSafe. We’ll find your existing account, or help you create one. Connecting does not move funds.</p>'+
      '<div class="qs-onb-opts">'+injected+
      '<button class="qs-onb-opt" id="qsConnWC" type="button">'+walletMark({id:'walletconnect'})+'<div><b>Connect a mobile wallet</b><small>Scan a WalletConnect QR code</small></div><span>↗</span></button></div>'+
      '<p class="m-sub">Have an encrypted backup? Connect its original owner wallet first, then restore your signing keys.</p>',
      actionButton('qsRestoreStart','I have a backup',false));
    wallets.forEach((w,i)=>{const id=i===0?'qsConnBrowser':'qsConnWallet'+i;$('#'+id).onclick=()=>{rememberOwnerWallet(w);return startBrowserConnect(w);};});
    $('#qsConnWC').onclick=()=>startWalletConnect();
    $('#qsRestoreStart').onclick=()=>{restoreIntent=true;openOnboardingModal();};
    return;
  }
  if(stage==='network') {
    const chainName=s.walletChainName||('chain '+(s.walletChainId||s.chainId||'unknown'));
    const coming=Number(s.walletChainId)===84532||Number(s.walletChainId)===421614;
    showFlow('Switch to QMS Testnet',
      '<p class="m-sub">Your owner wallet is on '+esc(chainName)+'. '+(coming?'Base Sepolia and Arbitrum Sepolia are not enabled in this wallet yet. ':'')+'Switch to QMS Testnet (19480) to load this account.</p>',
      actionButton('qsSwitchQms','Switch network'));
    $('#qsSwitchQms').onclick=()=>flowAction($('#qsSwitchQms'),()=>getBridge().actions.switchToQms(),()=>{connectIntent=true;openOnboardingModal();});
    return;
  }
  if(stage==='create') {
    if(restoreIntent && preferred!=='create') {
      const addr=s.factoryPredictedAddress||s.smartAccountAddress;
      showFlow('No account found for this owner',
        '<p class="m-sub">A backup restores signing keys; it does not replace your owner wallet. Check that you connected the owner used for your original account.</p>'+
        pinkWalletCard({title:'Expected account',address:addr||''})+ownerChip(),
        actionButton('qsChangeOwner','Change owner wallet',false)+actionButton('qsCreateInstead','Create a new account instead',false)+actionButton('qsRestoreUndiscovered','Restore encrypted backup'),
        'qs-flow-shell');
      $('#qsRestoreUndiscovered')?.addEventListener('click',()=>flowAction($('#qsRestoreUndiscovered'),async()=>{previousCloseFlow();return getBridge().actions.restoreBackup();},()=>{toast('Backup restored');go('home');}));
      $('#qsCreateInstead')?.addEventListener('click',()=>{restoreIntent=false;openOnboardingModal('create');});
      $('#qsChangeOwner').onclick=()=>changeOwnerWallet($('#qsChangeOwner'));
      return;
    }
    const ownerKey=String(s.address||'').toLowerCase();
    if(introActive && introOwner===ownerKey && preferred!=='create'){
      return;
    }
    if(preferred!=='create' && helpers().shouldShowWelcomeIntro?.(s)){
      if(!(introActive && introOwner===ownerKey))introStep=0;
      paintWelcomeIntro();return;
    }
    const addr=s.factoryPredictedAddress||s.smartAccountAddress;
    if(s.pendingCreate?.hash && !flowBusy){startDeploy();return;}
    showFlow('Create your smart account',
      '<p class="m-sub">Choose protection for your new v3 account. It is active immediately. Future switches take 24 hours.</p>'+signupProtectionCards()+
      ownerChip()+setupFeeRow()+'<p class="qs-field-hint">'+(signupMode==='ecdsa'?'Your owner wallet signs. No additional key vault is needed.':['mldsa','hybrid-mldsa'].includes(signupMode)?'Save your encrypted ML-DSA backup first. This key is reusable.':'Save a passphrase and encrypted backup first. Your account starts with 64 one-time keys.')+'</p>',
      actionButton('qsChangeOwner','Change owner wallet',false)+actionButton('qsDeployBtn',signupMode==='ecdsa'?'Create account':'Save keys and create'),
      'qs-square-shell qs-create-square');
    (helpers().securityEngines||[]).forEach(e=>{const b=$('#qsSignup_'+e.id);if(b)b.onclick=()=>{signupMode=e.id;openOnboardingModal('create');};});
    bindCopy('qsCopyCreate');
    const deploy=$('#qsDeployBtn');if(deploy)deploy.disabled=!addr || (s.ownerBalanceRaw===0 || (s.ownerBalanceRaw==null && /^0(?:\.0+)?(?:\s+QMS)?$/.test(String(s.ownerBalance||''))));
    if(s.ownerBalanceRaw===0 || (s.ownerBalanceRaw==null && /^0(?:\.0+)?(?:\s+QMS)?$/.test(String(s.ownerBalance||''))))$('#qsFlowError').innerHTML='<div class="qs-err-box" role="alert">Your owner wallet needs a little QMS for the setup transaction gas. Add testnet QMS to your owner wallet, then check again.</div>';
    $('#qsChangeOwner').onclick=()=>changeOwnerWallet($('#qsChangeOwner'));
    if(deploy)deploy.onclick=()=>startDeploy();
    return;
  }
  if(restoreIntent || preferred==='restore') {
    restoreIntent=false;
    showFlow('Restore signing keys','<p class="m-sub">Choose the encrypted QuantumSafe backup for this account. You’ll unlock it in the secure vault dialog. This restores local keys and their spent-leaf record; it does not transfer funds.</p>'+pinkWalletCard({title:'Restore into',address:s.smartAccountAddress||'',copyId:s.smartAccountAddress?'qsCopyRestore':''})+ownerChip(),actionButton('qsRestoreConfirm','Choose encrypted backup')+newAccountEscapeLink(),'qs-flow-shell');
    bindCopy('qsCopyRestore');bindNewAccountEscape();
    $('#qsRestoreConfirm').onclick=()=>flowAction($('#qsRestoreConfirm'),async()=>{
      previousCloseFlow();return getBridge().actions.restoreBackup();
    },result=>{if(result){toast('Backup restored. Your on-chain account is unchanged.');go('security');}});
    return;
  }
  if(connectIntent){connectIntent=false;previousCloseFlow();go('home');return;}
  const acctName=s.accountName||s.walletName||'My wallet';
  const validator=s.validatorLabel||'ECDSA';
  showFlow('Your smart account',
    pinkWalletCard({title:acctName,meta:'QMS Testnet · '+validator})+
    '<div class="qs-acct-card"><small>Smart account</small>'+copyAddressButton('qsCopyAcct',s.smartAccountAddress||'')+'<b class="mono">'+esc(s.smartAccountAddress||'')+'</b></div>'+
    ownerChip()+'<button type="button" class="link" id="qsPreviousAccounts">Previous accounts</button>',
    actionButton('qsAcctRecv','Receive')+actionButton('qsAcctSend','Send',false)+actionButton('qsAcctSwap','Swap',false)+actionButton('qsRestore','Restore backup',false)+actionButton('qsDisconnect','Disconnect',false),
    'qs-square-shell qs-acct-square');
  bindCopy('qsCopyAcct');
  $('#qsPreviousAccounts')?.addEventListener('click',openPreviousAccounts);
  $('#qsAcctRecv').onclick=openReceive;
  $('#qsAcctSend').onclick=()=>{finishFlowModal();go('send');};
  $('#qsAcctSwap').onclick=()=>{finishFlowModal();go('swap');};
  $('#qsRestore').onclick=()=>openOnboardingModal('restore');
  $('#qsDisconnect').onclick=()=>flowAction($('#qsDisconnect'),()=>getBridge().actions.disconnect(),()=>{finishFlowModal();go('home');});
};

// Always review exact amounts and a live quote before the confirmation button.
let reviewExpiryTimer;
openPreview=async function(input){
  if(input.kind==='bridge'){
    showFlow('Bridge preview','<p class="m-sub">No verified live bridge is configured in this wallet. Explore the route animation with sample data; no signature, funds, or signing keys are used.</p>',actionButton('qsBridgePreview','Play route preview'));
    $('#qsBridgePreview').onclick=()=>{const preview={...input,onDone:()=>{}};pending=preview;runBridgeFlight(preview);bridgePreviewObserver?.disconnect();bridgePreviewObserver=new MutationObserver(labelBridgePreview);bridgePreviewObserver.observe(modal,{childList:true,subtree:true,characterData:true});labelBridgePreview();modal.insertAdjacentHTML('afterbegin','<div class="qs-live-preview-note">Bridge preview - no transaction submitted</div>');const h=$('h3',modal);if(h)h.textContent='Bridge · visual preview';$$('.eta,.fs',modal).forEach(e=>e.textContent='Preview only · no transfer submitted');};
    return;
  }
  if(!requireFlow())return;
  if(input.kind==='swap'&&swapState?.slippageInvalid){toast('Choose slippage from 0.1% to 10%.');return;}
  const b=getBridge(),request=++reviewing;
  const trade=document.querySelector('#exact-trade-root')?.shadowRoot;
  const exact=input.kind==='send'?($('#amtInput')?.value||sendState.amt):input.kind==='swap'?(trade?.querySelector('#swapAmt')?.value||swapState.amt):'';
  const sessionKeyAddress=input.kind==='send'?($('#qsSessionKey')?.value||sendState.sessionKeyAddress||''):'';
  const draft={...input,slippageBps:Number(swapState?.slippageBps??100),exactAmount:exact,sym:input.kind==='send'?sendState.sym:undefined,sessionKeyAddress:sessionKeyAddress||undefined};
  showFlow('Preparing your review','<div class="qs-flow-loading" role="status">'+(input.kind==='swap'?'Getting a live QWAP quote…':'Checking recipients and exact balances…')+'</div><p class="m-sub">Nothing is signed yet.</p>');
  try {
    const review=await b.actions.prepareReview(draft);
    if(request!==reviewing)return;
    const s=current();
    const recipient=input.kind==='send'?'<div class="to-card">'+recipientAvatar(input.to)+'<div><b>'+esc(contactName(input.to))+'</b><small class="mono qs-flow-address">'+esc(input.to)+'</small></div></div>':input.kind==='batch'?'<div class="qs-review-recipients">'+input.recipients.map(r=>'<div class="sec-row">'+recipientAvatar(r.to,'avatar-small')+'<div class="t"><b>'+esc(contactName(r.to))+'</b><small class="mono">'+esc(r.to)+'</small></div><b>'+esc(r.amt)+' '+esc(r.sym)+'</b></div>').join('')+'</div>':'';
    const isSwap=input.kind==='swap';
    const quoteSym=esc(review.to||input.to||'');
    const tokenDec=sym=>{
      try{
        if(typeof TOKENS==='object'&&TOKENS&&TOKENS[sym]!=null){
          const d=Number(TOKENS[sym].dec??TOKENS[sym].decimals);
          if(Number.isFinite(d)&&d>0)return d;
        }
      }catch{}
      return 6;
    };
    const direct=!!review.quote&&['wrap','unwrap'].includes(review.quote.mode);
    const showAmt=(value,sym)=>Number(value)<0?'Not enough balance':displayReviewAmt(value,6);
    const fromSym=input.from||review.from||swapState?.from||'';
    const toSym=input.to||review.to||swapState?.to||'';
    const quoteInfo=review.quote&&!direct?'<div class="details qs-review-quote"><div class="d"><span>Minimum received</span><b>'+esc(showAmt(review.quotedMinExact||review.quotedOutExact||'',toSym))+' '+quoteSym+'</b></div><div class="d"><span>Max slippage</span><b>'+esc(review.quote.slippageBps!=null?(Number(review.quote.slippageBps)/100)+'%':'1%')+'</b></div><div class="d"><span>Price impact</span><b>'+(Number.isFinite(review.quote.priceImpact)?review.quote.priceImpact.toFixed(2)+'%':'Unavailable')+'</b></div></div>':'';
    const changes='<div class="bc"><div class="bc-h"><b>Balance changes</b><span>'+(direct?'Direct 1:1 conversion':isSwap?'Minimum received, '+(Number(review.quote?.slippageBps??100)/100)+'% slippage':'Before network fee')+'</span></div><div class="bc-cols"><span>Asset</span><span>Change</span><span>After</span></div>'+(review.changes||[]).map(c=>'<div class="bc-row"><div class="tk">'+tlogo(c.sym)+'<div><b>'+esc(c.sym)+'</b><small>Now '+esc(showAmt(c.before,c.sym))+'</small></div></div><div class="dlt '+(c.outgoing?'out':'in')+'">'+(c.outgoing?'−':'+')+esc(showAmt(c.amount,c.sym))+'</div><div class="after" title="'+esc(isSwap?showAmt(c.after,c.sym):c.after)+'">'+esc(showAmt(c.after,c.sym))+' '+esc(c.sym)+'</div></div>').join('')+'</div>';
    const fromAmt=showAmt(review.exactAmount||review.amtIn||input.amtIn,fromSym);
    const toAmt=showAmt(review.quotedMinExact||review.quotedOutExact||review.amtOut,toSym);
    const fromChange=(review.changes||[]).find(c=>c.sym===fromSym);
    const toChange=(review.changes||[]).find(c=>c.sym===toSym);
    const pairHead=isSwap?'<div class="qs-review-pair">'+tlogo(fromSym)+'<div><small>You pay</small><b>'+esc(fromAmt)+' '+esc(fromSym)+'</b>'+(fromChange?'<small>Now '+esc(showAmt(fromChange.before,fromSym))+' → '+esc(showAmt(fromChange.after,fromSym))+'</small>':'')+'</div><span class="qs-review-arrow" aria-hidden="true">→</span>'+tlogo(toSym)+'<div class="qs-review-in"><small>You receive ≥</small><b>'+esc(toAmt)+' '+quoteSym+'</b>'+(toChange?'<small>Now '+esc(showAmt(toChange.before,toSym))+' → '+esc(showAmt(toChange.after,toSym))+'</small>':'')+'</div></div>':'';
    const gasNote=isSwap?'':'<p class="m-sub">Gas is additional and finalized during preflight. Your owner wallet pays the outer relay fee; the smart account pays inner UserOp gas unless sponsored.</p>';
    showFlow(direct?'Review '+review.quote.mode:input.title,'<p class="m-sub">'+(isSwap?(direct?'Direct 1:1 conversion. No exchange slippage.':'Check the pair. Quote lasts 30 seconds.'):'Check the recipient and changes. You approve the transaction next.')+'</p>'+pairHead+recipient+changes+quoteInfo+(isSwap?swapDetailsCard(review,s,fromSym,toSym,input.amtIn):'')+
      (isSwap?'':'<div class="fee-grid"><div><small>Inner UserOp gas</small><b>'+(s.useSponsoredSends?'Sponsored when eligible':'Smart account pays QMS')+'</b></div><div><small>Protection</small><b>'+esc(s.validatorLabel)+'</b></div></div>')+
      gasNote+
      (s.isPq?'<div class="sign-note">'+emojiBadge(s.activeValidator==='hybrid'?'hybrid':'pq')+'<span>Uses one one-time signature. '+s.signaturesLeft+' available. A failed submission may still consume a signed leaf.</span></div>':''),
      '<button class="btn ghost" data-close>Keep editing</button>'+actionButton('signBtn','Confirm '+(review.quote?.mode==='wrap'?'wrap':review.quote?.mode==='unwrap'?'unwrap':input.kind)),
      'qs-square-shell qs-review-square');
    pending=review;
    $('#signBtn').onclick=runSigning;
    const lifetime=review.kind==='swap'&&!direct?30000:120000;
    reviewExpiryTimer=setTimeout(()=>{
      if(pending!==review||!overlay.classList.contains('open')||flowBusy)return;
      const button=$('#signBtn');if(!button)return;
      button.textContent=review.kind==='swap'?'Refresh quote':'Refresh review';
      button.onclick=()=>openPreview(input);
      const box=$('#qsFlowError');if(box){box.className='qs-err-box';box.textContent='This review has expired. Refresh it to check current balances and pricing.';}
    },Math.max(0,review.createdAt+lifetime-Date.now()));
  } catch(e) {
    if(request!==reviewing)return;
    showFlow('Review needs attention','<div class="qs-err-box" role="alert">'+esc(liveError(e))+'</div><p class="m-sub">Nothing was signed. Your entries are kept so you can correct them.</p>','<button class="btn primary" data-close>Back to edit</button>');
  }
};
function transactionErrorContext(error,fallbackHash=''){
  let hash=fallbackHash||'',reverted=false,missing=false;
  const seen=new Set();
  for(let value=error;value&&typeof value==='object'&&!seen.has(value);value=value.cause){
    seen.add(value);
    hash=value.txHash||value.receipt?.transactionHash||hash;
    reverted=reverted||!!value.isUserOpReverted||['reverted',0,0n,'0x0'].includes(value.receipt?.status);
    missing=missing||!!value.isUserOpMissing;
  }
  if(!hash){const match=String(error?.message||error||'').match(/(?:Tx:|transaction hash:)\s*(0x[0-9a-f]{64})/i);if(match)hash=match[1];}
  return {hash,reverted,missing,submitted:!!hash||reverted||missing};
}
function paintActionProgress(kind,stage,txHash,error){
  if(walletOperation?.stage==='success'&&stage!=='success')return;
  if(stage==='success')flowBusy=false;
  updateWalletOperation(stage,txHash,error,()=>paintActionProgress(kind,stage,txHash,error));
  if(walletOperation?.hidden)return;
  if(stage==='success'){showCompletion({title:kind==='security'?'Protection updated':kind==='swap'?'Swap confirmed':kind==='batch'?'Batch confirmed':'Tokens sent',copy:'Confirmed on QMS Testnet. Your wallet details are refreshing.',txHash,primaryLabel:kind==='security'?'Return to Security':'View activity',destination:kind==='security'?'security':'activity'});return;}
  const failed=stage==='error';
  const info=transactionErrorContext(error,txHash||lastTxHashUi);
  lastTxHashUi=info.hash||'';
  const settledFailure=failed&&(info.reverted||info.missing);
  const labels=settledFailure?{
    approval:'Approved in your wallet',submitted:info.missing?'Account action was not executed':'Account action reverted on QMS Testnet'
  }:{approval:'Waiting for approval in the wallet',submitted:'Transaction submitted, confirming on QMS Testnet',success:({send:'Tokens sent',batch:'Batch sent',swap:'Swap confirmed',security:'Protection updated'}[kind]||'Confirmed')};
  const title=settledFailure?(info.missing?'Account action not executed':'Account action failed'):failed?'Check transaction status':stage==='success'?labels.success:'Confirm in your wallet';
  const message=settledFailure?(info.missing?'The transaction was mined, but the smart-account action did not run. Network fees may still apply.':'The transaction reached QMS Testnet, but the smart-account action failed. It was not confirmed as successful. Network fees may still apply.'):liveError(error||'The request did not complete.');
  const next=settledFailure?(kind==='security'?'Check the receipt and your current protection in Security before proposing another change.':'Check the receipt and your balances in Activity before trying again.'):'A declined request can be edited and reviewed again. If it was submitted, check Activity or the pending transaction in Security before retrying.';
  showFlow(title,
    (failed?'<div class="qs-err-box" role="alert">'+esc(message)+'</div>':'')+
    flowAssetStrip(kind==='security'?null:pending)+
    progressSteps(stage==='created'?'success':stage,labels,info.submitted?'submitted':'approval')+
    '<p class="m-sub">'+esc(failed?next:'You can continue in the background. Closing this panel does not cancel the request.')+'</p>',
    failed?(lastTxHashUi?resultExplorerButton(lastTxHashUi):'<button class="btn ghost" data-close>Back to draft</button>')+actionButton('qsCheckPending',settledFailure?'Return to '+(kind==='security'?'Security':'Activity'):'Check Security'):lastTxHashUi?resultExplorerButton(lastTxHashUi):'');
  $('#qsCheckPending')?.addEventListener('click',()=>{closeModal();go(settledFailure&&kind!=='security'?'activity':'security');});
}
runSigning=async function(){
  const review=pending;if(!review||flowBusy)return;
  flowBusy=true;
  const operationId=beginWalletOperation(review.kind);
  lastTxHashUi='';
  paintActionProgress(review.kind,'approval');
  const onStage=ev=>{
    if(typeof operationId!=='undefined'&&walletOperation?.id!==operationId)return;
    const stage=ev?.detail?.stage||ev?.stage;
    const hash=ev?.detail?.txHash||ev?.txHash;
    if(stage==='approval'||stage==='submitted'||stage==='success')paintActionProgress(review.kind,stage,hash);
  };
  window.addEventListener?.('qs:tx-stage',onStage);
  try {
    const result=await getBridge().actions.submitReview(review);
    if(walletOperation?.id!==operationId)return;
    if(!result?.txHash)throw Error('No confirmed receipt was returned. Check Activity before trying again.');
    flowBusy=false;
    if(operationMatchesCurrent()&&review.kind==='send'){sendState.amt='';sendState.to='';}
    if(operationMatchesCurrent()&&review.kind==='swap')swapState.amt='';
    if(operationMatchesCurrent()&&review.kind==='batch')batchRows=[{to:'',sym:'QMS',amt:''},{to:'',sym:'QMS',amt:''}];
    if(review.kind==='swap'){
      if(walletOperation?.dismissed){pending=null;getBridge().actions.refresh();return;}
      pending=review;
      const received=result.activity||{};
      const actual=received.amountOutExact&&received.amountOut!=null;
      const receivedExact=actual?received.amountOut:review.quotedMinExact;
      const motion={...review,amtIn:review.exactAmount||review.amtIn,amtOut:receivedExact,onDone:()=>{}};pending=motion;if(walletOperation?.hidden){pending=null;finishSwapResult(review,result,motion,actual,receivedExact);getBridge().actions.refresh();getBridge().actions.syncActivity().catch(()=>{});return;}runSwapAnim(motion);
      const verb=review.quote.mode==='wrap'?'Wrap':review.quote.mode==='unwrap'?'Unwrap':'Swap';
      const title=$('.sx-done .ttl',modal);if(title)title.textContent=verb+' confirmed';
      const pay=$('.sx-form .box .n',modal);if(pay)pay.textContent=displayReviewAmt(motion.amtIn,6);
      const recv=$$('.sx-form .box .n',modal)[1];if(recv)recv.textContent=(actual?'':'Min ')+displayReviewAmt(receivedExact,6);
      const detail=$('.sx .dl',modal);if(detail)detail.innerHTML='<div><span>Status</span><b>Confirmed</b></div><div><span>Network</span><b>QMS Testnet</b></div>';
      finishSwapResult(review,result,motion,actual,receivedExact);
      getBridge().actions.refresh();getBridge().actions.syncActivity().catch(()=>{});
      return;
    }
    pending=null;
    paintActionProgress(review.kind,'success',result.txHash);
    showCompletion({...transferCompletion(review,result),txHash:result.txHash,primaryId:'qsViewActivity',primaryLabel:'View activity',destination:'activity'});
    getBridge().actions.refresh();getBridge().actions.syncActivity().catch(()=>{});
  } catch(e) {
    flowBusy=false;
    paintActionProgress(review.kind,'error',lastTxHashUi,e);
  } finally {
    window.removeEventListener?.('qs:tx-stage',onStage);
    if(walletOperation?.id===operationId)flowBusy=false;
    if(typeof applyPendingLiveView==='function')applyPendingLiveView();
  }
};

function confirmSecurity(title,copy,method,args=[],buttonLabel='Continue') {
  if(!requireFlow())return;
  const before={...current(),pendingValidatorSwitch:current()?.pendingValidatorSwitch?{...current().pendingValidatorSwitch}:null};
  if(method==='switchValidator' && ['pq','hybrid'].includes(args[0]) && getBridge()?.actions.canFundValidatorSwitch && !getBridge().actions.canFundValidatorSwitch()){
    showFlow('Add QMS to your smart account first','<p class="m-sub">Your smart account pays the network fee for this protection proposal. Receive QMS, then return to Security.</p>',actionButton('qsFundProtection','Receive QMS'));
    $('#qsFundProtection').onclick=()=>openReceive();return;
  }
  const switchKeys=['mldsa','hybrid-mldsa'].includes(method==='switchValidator'?args[0]:method==='executePendingSwitch'?before.pendingValidatorSwitch?.targetScheme:null);
  const native=current()?.nativeSymbol||'QMS';
  const preview=method==='resendPending'?helpers().pendingTransferPreview?.(current()?.pendingUserOp,native):null;
  const recipient=preview?.hasTransfer?String(preview.recipient||''):'';
  const transferGrid=preview?.hasTransfer
    ?'<div class="fee-grid"><div><small>Amount</small><b>'+esc(preview.amount)+' '+esc(preview.symbol||native)+'</b></div><div class="qs-resend-recipient"><small>Recipient</small><span class="qs-resend-recipient-row"><b class="mono" title="'+esc(recipient)+'">'+esc(shortAddr(recipient))+'</b>'+copyAddressButton('qsCopyResendRecipient',recipient)+'</span></div></div>'
    :'<div class="fee-grid"><div><small>Amount</small><b>No transfer</b></div><div><small>Network fee</small><b>Additional QMS</b></div></div>';
  showFlow(title,'<p class="m-sub">'+esc(copy)+'</p>'+(switchKeys?'<section id="qsSwitchKeys" class="qs-switch-keys" aria-label="Spending keys"></section>':transferGrid),
    '<button class="btn ghost" data-close>Cancel</button>'+actionButton('qsSecurityConfirm',buttonLabel));
  if(switchKeys)bindSwitchSpendingKeys(securityScope(before));
  if(recipient)bindCopy('qsCopyResendRecipient');
  $('#qsSecurityConfirm').onclick=async()=>{
    if(flowBusy||$('#qsSecurityConfirm')?.disabled)return;
    if((switchKeys||method==='setMlDsaOwnerRecovery')&&securityScope(before)!==securityScope()){toast('Your wallet changed. Review this action again.');return;}
    flowBusy=true;
    const operationId=beginWalletOperation('security',title);
    lastTxHashUi='';
    paintActionProgress('security','approval');
    const onStage=ev=>{
      if(walletOperation?.id!==operationId)return;
      const stage=ev?.detail?.stage||ev?.stage;
      const hash=ev?.detail?.txHash||ev?.txHash;
      if(stage==='approval'||stage==='submitted'||stage==='success')paintActionProgress('security',stage,hash);
    };
    window.addEventListener?.('qs:tx-stage',onStage);
    try{
      const result=await getBridge().actions[method](...args);
      if(walletOperation?.id!==operationId)return;
      flowBusy=false;
      if(result===null){updateWalletOperation('error','',new Error('Request cancelled.'));if(!walletOperation?.hidden){toast('Request closed.');go('security');}return;}
      if(method!=='abandonPending'&&!result?.txHash)throw Error('No confirmed receipt was returned. Check Security before trying again.');
      if(method==='setMlDsaOwnerRecovery')mlDsaRecoveryRead=null;
      showCompletion({...securityCompletion(method,args,before,result),txHash:method==='abandonPending'?null:result.txHash,primaryId:'qsReturnSecurity',primaryLabel:'Return to Security',destination:'security'});
      getBridge().actions.refresh();
    }catch(e){
      flowBusy=false;
      paintActionProgress('security','error',lastTxHashUi,e);
    }finally{
      window.removeEventListener?.('qs:tx-stage',onStage);
      if(walletOperation?.id===operationId)flowBusy=false;
      if(typeof applyPendingLiveView==='function')applyPendingLiveView();
    }
  };
}
function backupAction(method) {
  if(!requireFlow())return;
  const s=current();
  if(method==='downloadBackup' && !s?.hasLocalEncryptedWots){
    showFlow('No local vault yet','<p class="m-sub">This browser has no encrypted signing-key vault to download. One-time keys are created when you choose W-OTS+ or Hybrid, or when you restore a matching backup. ECDSA uses your owner wallet and does not need a one-time key vault.</p>',actionButton('qsBackupProtect','Choose protection')+actionButton('qsBackupRestore','I have a backup',false));
    $('#qsBackupProtect').onclick=()=>{closeModal();go('security');};
    $('#qsBackupRestore').onclick=()=>openOnboardingModal('restore');
    return;
  }
  return flowAction(null,async()=>{previousCloseFlow();return getBridge().actions[method]();},result=>{
    if(result)toast(method==='downloadBackup'?'Encrypted backup downloaded. Store it somewhere safe.':'Vault settings updated.');
    go(route);
  });
}
function labelBridgePreview(){
  const h=$('.bgf h3',modal);if(h&&h.textContent==='Bridge completed')h.textContent='Preview complete';
  const hash=$('.bgf .hash',modal);if(hash)hash.hidden=true;
  const eta=$('.bgf .eta',modal);if(eta&&eta.textContent!=='Visual preview - no transaction submitted')eta.textContent='Visual preview - no transaction submitted';
  const mark=$('.qs-success',modal);if(mark)mark.setAttribute('aria-label','QuantumSafe preview');
  const caption=$('.qs-success-caption',modal);if(caption&&caption.textContent!=='QuantumSafe - preview')caption.textContent='QuantumSafe - preview';
}
let bridgePreviewObserver;
const prototypeBatchUpdate=updateBatch;
updateBatch=function(){prototypeBatchUpdate();$('#batchSum .sub')?.remove();};
const prototypeCountUp=typeof countUp==='function'?countUp:null;
countUp=function(el,to,decimals=2,...rest){
  el.textContent=fmt(to,decimals);
  if(lastLiveBalance!==undefined&&lastLiveBalance!==to&&!(typeof reducedMotion!=='undefined'&&reducedMotion.matches))el.animate?.([{opacity:.6},{opacity:1}],{duration:180});
  lastLiveBalance=to;
};
function paintHomeAssetCaption() {
  const caption=$('.tokens>.h-row .sub')||$('.tokens .h-row .sub');
  if(!caption)return;
  const s=current(),stage=uiStage();
  const n=Object.keys(typeof TOKENS==='object'&&TOKENS?TOKENS:s?.tokens||{}).length;
  caption.textContent=typeof helpers().homeAssetCaption==='function'?helpers().homeAssetCaption(s,n):stage==='connect'?'QMS Testnet balances after you connect':stage==='loading'?'Checking QMS Testnet...':stage!=='ready'?'QMS Testnet balances':s?.tokenBalancesLoading?'Refreshing token balances...':s?.tokenError?'Last-known balances - refresh needed':n+' assets · QMS Testnet';
}
const prototypeFitHome=typeof fitHome==='function'?fitHome:null;
if(prototypeFitHome){
  fitHome=function(){
    prototypeFitHome.apply(this,arguments);
    paintHomeAssetCaption();
  };
}
function paintActivityEmpty(list, ctaId='qsActCta', useFilter=true) {
  if(!list)return;
  const s=current(),stage=uiStage();
  const filter=useFilter&&typeof actFilter==='string'?actFilter:'all';
  const rows=Array.isArray(activity)?activity.filter(a=>activityMatchesLiveFilter(a,filter)):[];
  if(rows.length)return;
  const model=(helpers().activityEmptyState||(()=>({title:'No transactions yet',body:'Connect your wallet to see activity.',cta:'Connect wallet',action:'onboard'})))({stage,filter,syncing:!!s?.activitySyncing,error:s?.activityError||'',accountLookupError:s?.accountLookupError||'',accountLookupSlow:!!s?.accountLookupSlow});
  const html='<div class="qs-act-empty">'+ICON.clock.replace('<svg','<svg width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8"')+'<h4>'+esc(model.title)+'</h4><p>'+esc(model.body)+'</p>'+(model.action==='none'||!model.cta?'':actionButton(ctaId,model.cta))+'</div>';
  const renderKey=model.action+'|'+html;
  if(list.__qsActivitySource===renderKey&&list.__qsActivityRendered===list.innerHTML)return;
  list.innerHTML=html;
  list.__qsActivitySource=renderKey;
  list.__qsActivityRendered=list.innerHTML;
  $('#'+ctaId)?.addEventListener('click',()=>{
    if(model.action==='receive'){if(!requireFlow())return;openReceive();}
    else if(model.action==='lookup')retryAccountLookup($('#'+ctaId));
    else if(model.action==='sync')getBridge()?.actions.syncActivity?.().catch(e=>toast(liveError(e)));
    else if(model.action==='filter-all'){actFilter='all';go('activity');}
    else openOnboardingModal();
  });
}
function openCustomTokens(){
  const s=current(),tokens=getBridge()?.actions.listCustomTokens?.()||[];
  const rows=tokens.length?tokens.map((t,i)=>'<div class="sec-row qs-custom-token-row"><span class="tlogo custom letter qs-custom-token-logo" aria-hidden="true">'+esc(String(t.symbol||'?').slice(0,1).toUpperCase())+'</span><div class="t"><b>'+esc(t.symbol)+'</b><small class="mono">'+esc(t.address)+'</small></div><button class="link" data-rm-token="'+i+'">Remove</button></div>').join(''):'<p class="m-sub">No custom tokens on this account yet.</p>';
  showFlow('Custom tokens','<p class="m-sub">Tokens you add stay on this browser for this smart account. Built-in QWAP assets are always listed.</p>'+rows+
    '<label class="field"><span class="field-label">Token contract</span><input class="input mono" id="qsTokenAddr" placeholder="0x…"></label>',
    actionButton('qsTokenAdd','Add token')+actionButton('qsTokenClose','Done',false));
  $$('[data-rm-token]').forEach(b=>b.onclick=()=>{const t=tokens[Number(b.dataset.rmToken)];try{getBridge().actions.removeCustomToken(t.address);toast('Removed '+t.symbol);openCustomTokens();}catch(e){toast(liveError(e));}});
  $('#qsTokenAdd').onclick=()=>flowAction($('#qsTokenAdd'),()=>getBridge().actions.importCustomToken($('#qsTokenAddr').value.trim()),()=>{toast('Token added');openCustomTokens();});
  $('#qsTokenClose').onclick=closeModal;
}
function activityMatchesLiveFilter(item,filter='all'){
  if(helpers().activityMatchesFilter)return helpers().activityMatchesFilter(item,filter);
  if(filter==='all')return true;
  if(filter==='security')return ['deploy','switch','reseed','recovery','session','approval','revoke','security'].includes(item?.raw?.type||item?.type);
  return item?.type===filter;
}
window.__QS_ACTIVITY_MATCH__=activityMatchesLiveFilter;
function activityBatchDetails(item){
  if(item?.raw?.type!=='batch'&&item?.type!=='batch')return '';
  const rows=item.raw?.batch?.rows||item.raw?.recipients||item.raw?.rows||[];
  if(!rows.length)return '<p class="m-sub">Recipient details are not available for this older receipt.</p>';
  return '<section class="qs-batch-receipt"><h4>Recipients <span>'+rows.length+'</span></h4><div class="qs-batch-receipt-rows">'+rows.map(row=>{
    const address=String(row.recipient||row.to||''),symbol=String(row.symbol||row.sym||'QMS');
    return '<div class="qs-batch-receipt-row">'+recipientAvatar(address,'avatar-small')+'<span class="mono" title="'+esc(address)+'">'+esc(shortAddr(address))+'</span><b>'+esc(displayReviewAmt(row.amount??row.amt??'0',6))+' <small>'+esc(symbol)+'</small>'+tokenValueIcons(symbol)+'</b></div>';
  }).join('')+'</div></section>';
}
function paymasterDisplay(s=current()||{}){
  if(helpers().gasPaymasterDisplay)return helpers().gasPaymasterDisplay(s);
  const sponsored=s.isPaymasterSponsored&&s.sponsorSendsEnabled!==false;
  const raw=String(s.paymasterDeposit??'').replace(/\s+QMS$/i,'');
  return {status:sponsored?(s.paymasterPolicy?.allowlisted?'Sponsored (allowlisted)':'Sponsored (eligible)'):'Paid from your smart account',deposit:raw?displayReviewAmt(raw,6)+' QMS':'Not available'};
}
function paintSettingsGasStatus(){
  const value=paymasterDisplay();
  for(const id of ['qsSettingsGasStatus','qsGasStatus']){const node=$('#'+id);if(node)node.textContent=value.status;}
  for(const id of ['qsSettingsGasDeposit','qsGasDeposit']){const node=$('#'+id);if(node)node.textContent=(id==='qsSettingsGasDeposit'?'Paymaster deposit: ':'')+value.deposit;}
}
function savedContacts(){const rows=getBridge()?.actions.listContacts?.()||current()?.contacts||[];return rows.map(c=>({...c,addr:c.addr||c.address}));}
function syncSavedContacts(){
  const rows=savedContacts();
  if(typeof CONTACTS!=='undefined'){CONTACTS.length=0;rows.forEach(c=>CONTACTS.push(c));}
  paintSavedContactSuggestions();return rows;
}
function openSavedContacts(){
  if(!current()?.isConnected)return openOnboardingModal('connect');
  const rows=syncSavedContacts(),scope=current()?.smartAccountAddress||current()?.address;
  showFlow('Saved contacts','<p class="m-sub">Familiar names for Send and Batch send. Saved on this browser for this account.</p><div class="qs-saved-contacts">'+
    (rows.length?rows.map((c,i)=>'<div class="qs-saved-contact">'+recipientAvatar(c.addr,'avatar-small')+'<div class="t"><b>'+esc(c.name)+'</b><small class="mono" title="'+esc(c.addr)+'">'+esc(shortAddr(c.addr))+'</small></div><button type="button" class="link" data-contact-rename="'+i+'">Rename</button><button type="button" class="link" data-del-contact="'+i+'">Delete</button></div>').join(''):'<p class="sub">No saved contacts yet.</p>')+'</div>'+
    '<label class="field"><span class="field-label">Name</span><input class="input" id="qsContactName" maxlength="48" placeholder="Alex" autocomplete="off"></label><label class="field"><span class="field-label">Wallet address</span><input class="input mono" id="qsContactAddr" placeholder="0x..." autocomplete="off" spellcheck="false"></label><div id="qsContactErr" role="alert"></div>',
    actionButton('qsContactClose','Done',false)+actionButton('qsSaveContact','Add contact'));
  $('#qsContactClose').onclick=closeModal;
  $('#qsSaveContact').onclick=()=>{try{getBridge().actions.addContact({name:$('#qsContactName').value.trim(),address:$('#qsContactAddr').value.trim(),expectedAccount:scope});syncSavedContacts();openSavedContacts();toast('Contact saved');}catch(e){$('#qsContactErr').textContent=liveError(e);}};
  $$('[data-contact-rename]',modal).forEach(b=>b.onclick=()=>openRenameContact(rows[Number(b.dataset.contactRename)],scope));
  $$('[data-del-contact]',modal).forEach(b=>b.onclick=()=>{try{getBridge().actions.deleteContact(rows[Number(b.dataset.delContact)].id,scope);syncSavedContacts();openSavedContacts();toast('Contact deleted');}catch(e){$('#qsContactErr').textContent=liveError(e);}});
}
function openRenameContact(contact,scope){
  showFlow('Rename contact','<p class="m-sub mono">'+esc(contact.addr||contact.address)+'</p><label class="field"><span class="field-label">Name</span><input class="input" id="qsRenameContactName" maxlength="48" value="'+esc(contact.name)+'"></label>',actionButton('qsRenameContactBack','Cancel',false)+actionButton('qsRenameContactSave','Save name'));
  $('#qsRenameContactBack').onclick=openSavedContacts;
  $('#qsRenameContactSave').onclick=()=>{try{getBridge().actions.renameContact(contact.id,$('#qsRenameContactName').value.trim(),scope);syncSavedContacts();openSavedContacts();toast('Contact renamed');}catch(e){$('#qsFlowError').textContent=liveError(e);}};
}
function paintSavedContactSuggestions(){
  if(route!=='send'&&route!=='batch')return;
  const view=$('#view');if(!view)return;
  const rows=savedContacts();let list=$('#qsSavedRecipients');
  if(!list){view.insertAdjacentHTML('beforeend','<datalist id="qsSavedRecipients"></datalist>');list=$('#qsSavedRecipients');}
  if(list)list.innerHTML=rows.map(c=>'<option value="'+esc(c.addr)+'" label="'+esc(c.name)+'"></option>').join('');
  $$('#toInput,#rows [data-to]').forEach(input=>input.setAttribute('list','qsSavedRecipients'));
  const chips=$('#contacts'),key=JSON.stringify(rows);
  if(route==='send'&&chips&&chips.dataset.qsContactRows!==key){
    chips.dataset.qsContactRows=key;
    chips.innerHTML=rows.map((c,i)=>'<button type="button" class="chip crow" data-saved-recipient="'+i+'">'+recipientAvatar(c.addr,'avatar-small')+'<span class="ct"><b>'+esc(c.name)+'</b><small class="mono">'+esc(shortAddr(c.addr))+'</small></span></button>').join('');
    $$('[data-saved-recipient]',chips).forEach(button=>button.onclick=()=>{const input=$('#toInput'),contact=rows[Number(button.dataset.savedRecipient)];if(!input||!contact)return;sendState.to=contact.addr;input.value=contact.addr;if(typeof input.dispatchEvent==='function')input.dispatchEvent(new Event('input',{bubbles:true}));});
  }
}
function openRefreshSigningKeys(){
  if(!requireFlow())return;
  confirmSecurity('Refresh signing keys','Prepare a new batch of '+keyBatchSize()+' one-time keys and save its encrypted backup. This updates your signing root on-chain and pays a network fee. Keep your current backup until confirmation.','reseedKeys',[],'Prepare new keys');
}
function openPaymaster(){
  const s=current()||{};
  const gas=paymasterDisplay(s);
  const p=s.paymasterPolicy||{};
  const eligibility=s.isPaymasterSponsored?(p.allowlisted?'Allowlisted':p.sponsorAll?'All accounts':p.sponsorFactoryAccounts&&p.factoryAccount?'Factory accounts':'Eligible'):p.blacklisted?'Blacklisted':'Not sponsored';
  showFlow('Gas & Paymaster',
    '<p class="m-sub">Allowlisted accounts can attach the BasicPaymaster to inner UserOps. Your owner wallet still pays the outer handleOps fee. Creating an account is never sponsored.</p>'+
    '<div class="details"><div class="d"><span>Gas payment</span><b id="qsGasStatus">'+esc(gas.status)+'</b></div><div class="d"><span>Eligibility</span><b>'+esc(eligibility)+'</b></div><div class="d"><span>Allowlist</span><b>'+(p.allowlisted?'This account':'Not listed')+'</b></div><div class="d"><span>Sponsor all / factory</span><b>'+(p.sponsorAll?'All':'Off')+' / '+(p.sponsorFactoryAccounts?'Factory':'Off')+'</b></div><div class="d"><span>Paymaster deposit</span><b id="qsGasDeposit">'+esc(gas.deposit||'—')+'</b></div><div class="d"><span>Use sponsorship when eligible</span><b>'+(s.sponsorSendsEnabled!==false?'On':'Off')+'</b></div><div class="d"><span>Max cost per UserOp</span><b>'+esc(p.maxOpCost||'—')+' '+(p.symbol||s.nativeSymbol||'QMS')+'</b></div><div class="d"><span>Max cost per account</span><b>'+esc(p.maxCostPerAccount||'—')+'</b></div><div class="d"><span>Max ops per account</span><b>'+esc(p.maxOpsPerAccount||'—')+'</b></div><div class="d"><span>Max sponsored gas</span><b>'+esc(p.maxSponsoredGas||'—')+'</b></div><div class="d"><span>This account</span><b>'+esc(p.accountOps||'0')+' ops · '+esc(p.accountSpent||'0')+' spent</b></div></div>'+
    '<label class="field"><span class="field-label">Top up paymaster ('+esc(s.nativeSymbol||'QMS')+')</span><span class="qs-unit-input"><input class="input" id="qsPmAmt" value="0.05" inputmode="decimal"><span>QMS</span></span></label>',
    actionButton('qsPmToggle',s.sponsorSendsEnabled===false?'Turn sponsorship on':'Turn sponsorship off',false)+actionButton('qsPmTop','Top up'));
  $('#qsPmAmt').parentElement?.insertAdjacentHTML?.('afterend','<div class="qs-parity-chips">'+['0.05','0.1','0.2'].map(n=>'<button type="button" data-pm-amount="'+n+'">+'+n+' QMS</button>').join('')+'</div>');
  $$('[data-pm-amount]',modal).forEach(b=>b.onclick=()=>{$('#qsPmAmt').value=b.dataset.pmAmount;});
  $('#qsPmToggle').onclick=()=>{getBridge().actions.setSponsorSendsEnabled(s.sponsorSendsEnabled!==false?false:true);toast('Sponsorship preference saved');openPaymaster();};
  $('#qsPmTop').onclick=()=>flowAction($('#qsPmTop'),()=>getBridge().actions.topUpPaymaster($('#qsPmAmt').value.trim()),()=>{toast('Paymaster top-up submitted');closeModal();});
}
function securityScope(state=current()){
  return helpers().securityAccountScope?.(state)||[state?.activeChainId,String(state?.address||'').toLowerCase(),String(state?.smartAccountAddress||'').toLowerCase()].join(':');
}
let refreshSpendingKeyForm=null;
function openSessionKeys(){
  if(!requireFlow())return;
  const s=current();
  if(!s?.sessionKeysSupported){showFlow('Spending keys','<p class="m-sub">Spending keys are not enabled on this account yet. Planned for v3 contracts.</p>','<button class="btn primary" data-close>Done</button>');return;}
  const scope=securityScope(s),contacts=savedContacts();let recipientMode='any',selectedDuration='1';
  const chips=(kind,values)=>'<div class="qs-sk-chips" role="group" aria-label="'+(kind==='per'?'Per-transfer presets':'Budget presets')+'">'+values.map(value=>'<button type="button" data-sk-amount="'+kind+'" data-value="'+value+'" aria-label="Set '+(kind==='per'?'per transfer':'total budget')+' to '+value+' QMS">'+value+'</button>').join('')+'</div>';
  const amountField=(id,label,value,kind,values)=>'<div class="field"><label class="field-label" for="'+id+'">'+label+'</label><span class="qs-unit-input"><input class="input" id="'+id+'" type="text" inputmode="decimal" value="'+value+'" autocomplete="off" aria-describedby="'+id+'Error"><span>QMS</span></span>'+chips(kind,values)+'<p class="qs-sk-error" id="'+id+'Error" aria-live="polite" hidden></p></div>';
  showFlow('Create spending key','<p class="m-sub">Set limits for native QMS transfers from this tab.</p>'+
    '<div class="qs-session-form">'+amountField('qsSkPer','Per transfer','0.01','per',['0.01','0.05','0.1'])+amountField('qsSkTotal','Total budget','0.05','total',['0.05','0.1','0.5'])+'</div>'+
    '<section class="qs-sk-section"><span class="field-label" id="qsSkDurationLabel">Duration</span><div class="qs-sk-chips qs-sk-duration" role="group" aria-labelledby="qsSkDurationLabel">'+[['1','1h'],['6','6h'],['24','24h'],['168','7d'],['custom','Custom']].map(([value,label])=>'<button type="button" data-sk-duration="'+value+'" aria-pressed="'+(value==='1')+'">'+label+'</button>').join('')+'</div><div class="qs-sk-custom" id="qsSkCustom" hidden><label class="field-label" for="qsSkHours">Custom duration</label><span class="qs-unit-input"><input class="input" id="qsSkHours" type="number" inputmode="decimal" min="0.016667" max="720" step="any" value="1" aria-describedby="qsSkHoursError"><span>hrs</span></span></div><p class="qs-sk-error" id="qsSkHoursError" aria-live="polite" hidden></p></section>'+
    '<section class="qs-sk-section"><span class="field-label" id="qsSkRecipientLabel">Recipient</span><div class="qs-sk-recipient-toggle" role="group" aria-labelledby="qsSkRecipientLabel"><button type="button" id="qsSkAny" aria-pressed="true">Any recipient</button><button type="button" id="qsSkOnly" aria-pressed="false">Only this address</button></div><div class="qs-sk-recipient-fields" id="qsSkToWrap" hidden><label class="visually-hidden" for="qsSkTo">Allowed recipient address</label><input class="input mono" id="qsSkTo" type="text" autocomplete="off" placeholder="0x..." aria-describedby="qsSkToError"><select class="input qs-sk-contact-select" id="qsSkContact" aria-label="Choose a saved contact" '+(!contacts.length?'disabled':'')+'><option value="">'+(contacts.length?'Pick from Saved contacts':'No saved contacts yet')+'</option>'+contacts.map(c=>'<option value="'+esc(c.addr)+'">'+esc(c.name)+' ('+esc(shortAddr(c.addr))+')</option>').join('')+'</select></div><p class="qs-sk-error" id="qsSkToError" aria-live="polite" hidden></p></section>'+
    '<section class="qs-sk-summary" aria-label="Spending key summary"><div class="qs-sk-summary-head"><span class="qs-emoji-badge" aria-hidden="true">&#128273;</span><b>Key limits</b><span class="qs-sk-revocable">Revocable anytime</span></div><p id="qsSkSummary" aria-live="polite"></p></section>'+
    '<p class="qs-sk-note"><span aria-hidden="true">&#9432;</span><span>The secret stays in this tab. Closing it removes local access; revoke on-chain to disable the key. Your owner wallet pays transaction fees.</span></p><p class="qs-sk-reason" id="qsSkReason" role="status"></p>',
    '<button type="button" class="btn ghost" data-close>Cancel</button>'+actionButton('qsSkCreate','Review key'),'qs-square-shell qs-utility-shell qs-spending-shell');
  const per=$('#qsSkPer'),total=$('#qsSkTotal'),hours=$('#qsSkHours'),to=$('#qsSkTo'),button=$('#qsSkCreate');
  per.value='0.01';total.value='0.05';hours.value='1';to.value='';
  const read=()=>({perTx:per.value,total:total.value,hours:hours.value,recipientMode,target:to.value});
  const validate=()=>{
    const state=current();
    const result=helpers().validateSpendingKeyForm?.(read(),{balanceWei:state?.tokens?.QMS?.balanceWei??state?.smartAccountBalanceWei??null,accountAddress:state?.smartAccountAddress})||{valid:false,errors:{},reason:'Wallet tools are still loading. Reopen this form.'};
    const changed=scope!==securityScope(state),unsupported=!state?.sessionKeysSupported;
    for(const [key,id]of [['perTx','qsSkPer'],['total','qsSkTotal'],['hours','qsSkHours'],['target','qsSkTo']]){const message=result.errors[key]||'',error=$('#'+id+'Error');error.textContent=message;error.hidden=!message;$('#'+id).setAttribute('aria-invalid',String(!!message));}
    button.disabled=!result.valid||changed||unsupported;
    const reason=changed?'Your wallet changed. Reopen Create spending key.':unsupported?'Spending keys are no longer enabled on this account.':result.reason;
    $('#qsSkReason').textContent=reason||'Ready to review. Nothing is authorized yet.';$('#qsSkReason').dataset.valid=String(!button.disabled);
    $('#qsSkSummary').textContent=helpers().spendingKeySummary?.(result)||'Choose limits to preview this spending key.';
    $$('.qs-sk-chips [data-sk-amount]',modal).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.value===(b.dataset.skAmount==='per'?per.value:total.value))));
    return {...result,valid:!button.disabled};
  };
  [per,total,hours,to].forEach(input=>input.oninput=validate);
  $$('[data-sk-amount]',modal).forEach(b=>b.onclick=()=>{(b.dataset.skAmount==='per'?per:total).value=b.dataset.value;validate();});
  $$('[data-sk-duration]',modal).forEach(b=>b.onclick=()=>{selectedDuration=b.dataset.skDuration;$('#qsSkCustom').hidden=selectedDuration!=='custom';if(selectedDuration!=='custom')hours.value=selectedDuration;$$('[data-sk-duration]',modal).forEach(chip=>chip.setAttribute('aria-pressed',String(chip.dataset.skDuration===selectedDuration)));validate();});
  const chooseRecipient=mode=>{recipientMode=mode;$('#qsSkToWrap').hidden=mode!=='only';$('#qsSkAny').setAttribute('aria-pressed',String(mode==='any'));$('#qsSkOnly').setAttribute('aria-pressed',String(mode==='only'));validate();};
  $('#qsSkAny').onclick=()=>chooseRecipient('any');$('#qsSkOnly').onclick=()=>chooseRecipient('only');
  $('#qsSkContact').onchange=()=>{if($('#qsSkContact').value){to.value=$('#qsSkContact').value;validate();}};
  refreshSpendingKeyForm=validate;validate();
  button.onclick=()=>{
    try{
      const result=validate();if(!result.valid)return;
      const values=read(),policy=getBridge().actions.buildSessionPolicy({perTx:values.perTx,total:values.total,hours:values.hours,target:recipientMode==='only'?values.target:''});
      confirmSecurity('Authorize spending key',helpers().spendingKeySummary(result)+' Approve with '+(s.validatorLabel||'your active protection')+'.','createSessionKey',[policy,scope],'Authorize key');
    }catch(error){const box=$('#qsFlowError');if(box){box.className='qs-err-box';box.textContent=liveError(error);}}
  };
}
let approvalsRequestedScope='';
let approvalSpenderDraft='';
async function refreshSecurityApprovals(){
  const action=getBridge()?.actions.refreshTokenApprovals;
  if(!action)return;
  const button=$('#qsApprovalsRefresh');if(button){button.disabled=true;button.textContent='Checking...';}
  try{await action($('#qsApprovalSpender')?.value?.trim()||undefined);}catch(error){toast(liveError(error));}
  finally{if(button?.isConnected){button.disabled=uiStage()!=='ready'||!!current()?.accountVerificationPending;button.textContent='Refresh';}}
}
function paintSecurityTools(cards,stage,s){
  const approvals=cards[3];if(!approvals)return;
  const scope=securityScope(s),rows=Array.isArray(s?.tokenApprovals)?s.tokenApprovals:[];
  const status=s?.tokenApprovalsStatus||'idle',error=s?.tokenApprovalsError||'';
  const checkingAccount=!!s?.accountVerificationPending;
  approvals.innerHTML='<div class="h-row"><h3>Token approvals</h3><button type="button" class="link" id="qsApprovalsRefresh" '+(stage!=='ready'||checkingAccount||status==='loading'?'disabled':'')+'>'+(status==='loading'?'Checking...':'Refresh')+'</button></div><p class="sub">Contracts allowed to spend tokens from your smart account.</p>'+
    (error?'<p class="qs-tool-warning" role="alert">'+esc(error)+'</p>':'')+
    (stage!=='ready'?'<p class="sub">Connect and create your smart account to check approvals.</p>':checkingAccount||status==='idle'||status==='loading'?'<p class="sub" role="status">Checking token approvals...</p>':rows.length?'<div class="qs-approval-list">'+rows.map((row,i)=>'<div class="qs-approval-row">'+tlogo(row.token.symbol)+'<div class="t"><b>'+esc(row.token.symbol)+' <span class="qs-allowance">'+esc(row.allowanceLabel)+'</span></b><small>'+esc(row.spenderName||'Contract')+' <span class="mono" title="'+esc(row.spender)+'">'+esc(shortAddr(row.spender))+'</span></small></div><button type="button" class="link" data-revoke-approval="'+i+'">Revoke</button></div>').join('')+'</div>':!error?'<p class="qs-tool-empty">No active token approvals on QMS Testnet.</p>':'');
  approvals.insertAdjacentHTML('beforeend','<label class="qs-parity-field">Check another spender<input class="input mono" id="qsApprovalSpender" placeholder="0x address" spellcheck="false" value="'+esc(approvalSpenderDraft)+'"></label><button type="button" class="link" id="qsApprovalCheck">Check spender</button>');
  const spenderInput=$('#qsApprovalSpender');if(spenderInput)spenderInput.oninput=()=>{approvalSpenderDraft=spenderInput.value;};
  $('#qsApprovalCheck')?.addEventListener('click',refreshSecurityApprovals);
  $('#qsApprovalsRefresh')?.addEventListener('click',refreshSecurityApprovals);
  $$('[data-revoke-approval]',approvals).forEach(button=>button.onclick=()=>{
    const row=rows[Number(button.dataset.revokeApproval)];if(!row||scope!==securityScope())return;
    confirmSecurity('Revoke '+row.token.symbol+' approval','Remove '+(row.spenderName||'contract')+' permission to spend '+row.token.symbol+' from your smart account. Spender: '+row.spender+'. This sets its allowance to zero. Approve with '+(s.validatorLabel||'your active protection')+'.','revokeTokenApproval',[{tokenAddress:row.token.address,spender:row.spender,scope}],'Revoke approval');
  });
  if(stage==='ready'&&!checkingAccount&&status==='idle'&&approvalsRequestedScope!==scope){approvalsRequestedScope=scope;refreshSecurityApprovals();}
  if(!$('#qsSpendingKeysCard'))approvals.insertAdjacentHTML('afterend','<section class="sheet pad qs-security-tool" id="qsSpendingKeysCard"></section><section class="sheet pad qs-security-tool" id="qsRecoveryCard"></section>');
  const spending=$('#qsSpendingKeysCard'),recovery=$('#qsRecoveryCard');
  const model=helpers().spendingKeysView?.(s)||{supported:false,rows:[],copy:'Spending keys are not enabled on this account yet. Planned for v3 contracts.'};
  if(spending){spending.innerHTML='<div class="h-row"><h3>Spending keys</h3>'+(model.supported?'<div class="qs-tool-actions"><button type="button" class="link" id="qsRefreshSpendingKeys">Refresh</button><button type="button" class="link" id="qsCreateSpendingKey">Create key</button></div>':'<span class="tag n">Not enabled</span>')+'</div><p class="sub">'+esc(model.copy)+'</p>'+
    (model.supported?(model.rows.length?model.rows.map((key,i)=>'<div class="qs-spending-row"><div class="t"><b class="mono">'+esc(shortAddr(key.keyAddress))+'</b><small>'+esc(key.status)+' - '+esc(key.perTransfer)+' '+esc(s.nativeSymbol||'QMS')+' per transfer</small><small>Budget '+esc(key.budget)+' '+esc(s.nativeSymbol||'QMS')+' - expires '+esc(new Date(Number(key.validUntil)*1000).toLocaleString())+'</small></div>'+(key.active?'<button type="button" class="link" data-revoke-spending="'+i+'">Revoke</button>':'')+'</div>').join(''):'<p class="qs-tool-empty">No active spending keys in this browser.</p>'):'');
    $('#qsCreateSpendingKey')?.addEventListener('click',openSessionKeys);
    $('#qsRefreshSpendingKeys')?.addEventListener('click',async()=>{
      const button=$('#qsRefreshSpendingKeys');if(button){button.disabled=true;button.textContent='Checking...';}
      try{await getBridge()?.actions.refreshSessionKeys?.();}catch(error){toast(liveError(error));}
      finally{if(button){button.disabled=false;button.textContent='Refresh';}}
    });
    $$('[data-revoke-spending]',spending).forEach(button=>button.onclick=()=>{const key=model.rows[Number(button.dataset.revokeSpending)];if(key)confirmSecurity('Revoke spending key','Disable '+key.keyAddress+' on-chain. Approve with your active protection.','revokeSessionKey',[key.keyAddress,scope],'Revoke key');});
  }
  if(recovery){const r=s?.recoveryState||{};recovery.innerHTML='<div class="h-row"><h3>Recovery</h3><span class="tag '+(r.configured?'p':'n')+'">'+(r.supported?(r.configured?'Configured':'Not set up'):'Not enabled')+'</span></div><p class="sub">'+(r.supported?(r.configured?'Offline recovery is configured. '+esc(String(r.remainingCount??keyBatchSize(s)))+' recovery leaves remain.':'Create and save an offline recovery backup before committing its root.'):stage==='ready'?'Recovery is not enabled on this account.':'Connect your smart account to check recovery support.')+'</p>'+(r.supported?'<button type="button" class="link" id="qsManageRecovery">Manage recovery</button>':'');$('#qsManageRecovery')?.addEventListener('click',openRecovery);}
}
function openMessageSign(){
  const s=current();
  if(s?.protocolVersion===3&&s?.isPq){showFlow('Message signing unavailable','<p class="m-sub">v3 W-OTS+ and Hybrid reserve their one-time keys for transactions. Use ECDSA protection for message signing.</p>',actionButton('qsMsgUnavailableDone','Done'),'qs-square-shell qs-compact-shell');$('#qsMsgUnavailableDone').onclick=closeModal;return;}
  const hash=()=>{try{return getBridge()?.actions.hashEip1271Message?.($('#qsMsg').value)||'';}catch{return '';}};
  showFlow('Sign a message','<p class="m-sub">EIP-1271 personal message (EIP-191). Free, no gas. '+(s?.protocolVersion===3?'v3 W-OTS+ and Hybrid keep their one-time keys for transactions.':'W-OTS+ and Hybrid consume one local one-time key.')+' Verification checks your smart account. Signing does not send a transaction.</p>'+
    '<label class="field"><span class="field-label">Message</span><textarea class="input" id="qsMsg" rows="3">Hello from QuantumSafe</textarea></label>'+
    '<div class="details"><div class="d"><span>EIP-191 hash</span><b class="mono" id="qsMsgHash" style="overflow-wrap:anywhere">'+esc(hash()||'…')+'</b></div></div>'+
    '<label class="field"><span class="field-label">Signature hex</span><textarea class="input mono" id="qsSig" rows="3" placeholder="Sign first, or paste a signature to verify"></textarea></label>'+
    
    '<div id="qsMsgResult"></div>',
    actionButton('qsMsgSign','Sign message')+actionButton('qsMsgVerify','Verify on-chain',false));
  $('#qsMsgHash').parentElement?.insertAdjacentHTML?.('afterend','<div class="qs-parity-chips"><button type="button" id="qsCopyMsgHash">Copy hash</button><button type="button" id="qsCopyMsgSig">Copy signature</button></div>');
  const copyMessage=id=>async()=>{try{const value=id==='qsSig'?$('#qsSig').value:$('#qsMsgHash').textContent;if(!value)return toast('Sign a message first.');await navigator.clipboard.writeText(value);toast('Copied');}catch{toast('Copy unavailable.');}};
  if($('#qsCopyMsgHash'))$('#qsCopyMsgHash').onclick=copyMessage('qsMsgHash');if($('#qsCopyMsgSig'))$('#qsCopyMsgSig').onclick=copyMessage('qsSig');
  const refreshHash=()=>{const el=$('#qsMsgHash');if(el)el.textContent=hash()||'…';};
  $('#qsMsg').addEventListener('input',refreshHash);
  refreshHash();
  $('#qsMsgSign').onclick=()=>flowAction($('#qsMsgSign'),()=>getBridge().actions.signAccountMessage($('#qsMsg').value,!!s.isPq),res=>{$('#qsSig').value=res.signature||res;refreshHash();toast('Message signed');});
  $('#qsMsgVerify').onclick=()=>flowAction($('#qsMsgVerify'),()=>getBridge().actions.verifyAccountMessage($('#qsMsg').value,$('#qsSig').value.trim()),res=>{
    const box=$('#qsMsgResult');box.className=res.valid?'qs-err-box qs-result-valid':'qs-err-box';box.style.background=res.valid?'rgba(80,160,80,.16)':'';box.innerHTML='<span class="qs-message-result-copy">'+esc((res.valid?'Valid':'Invalid')+' · '+(res.magic||'rejected')+' · hash '+(res.hash||hash()))+'</span>';
  });
}
let recPendingScope='',recoveryModalSnapshot=null;
function passwordField(id,label,autocomplete='current-password'){
  return '<label class="field" for="'+id+'"><span class="field-label">'+esc(label)+'</span><span class="qs-password-wrap"><input class="input" id="'+id+'" type="password" autocomplete="'+autocomplete+'"><button type="button" class="qs-password-eye" id="'+id+'Reveal" aria-label="Show '+esc(label.toLowerCase())+'" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button></span></label>';
}
function bindPasswordReveal(id,label='passphrase'){
  const input=$('#'+id),button=$('#'+id+'Reveal');if(!input||!button)return;
  button.onclick=()=>{const reveal=input.type!=='text';input.type=reveal?'text':'password';button.setAttribute('aria-pressed',String(reveal));button.setAttribute('aria-label',(reveal?'Hide ':'Show ')+label);};
}
function openRecovery(tab='setup'){
  const s=current()||{},scope=securityScope(s),r=recoveryModalSnapshot?.scope===scope?recoveryModalSnapshot.state:s.recoveryState||{};
  if(recPendingScope&&recPendingScope!==scope){recPendingRoot='';recPendingScope='';}
  const restore=tab==='restore',used=(r.usedLeaves||[]).map((v,i)=>v?i:null).filter(i=>i!=null);
  const status=!r.supported?'Not enabled':r.configured?'Configured':'Not set up';
  const summary='<dl class="qs-recovery-summary"><div><dt>Status</dt><dd><span class="tag '+(r.configured?'p':'n')+'">'+esc(status)+'</span></dd></div><div><dt>Root</dt><dd class="mono" title="'+esc(r.recoveryRoot||'')+'">'+esc(r.configured?shortAddr(r.recoveryRoot):'Not committed')+'</dd></div><div><dt>Epoch</dt><dd>'+esc(r.configured?String(r.recoveryEpoch):'Not set')+'</dd></div><div><dt>Leaves</dt><dd>'+esc(r.configured?String(r.remainingCount??16)+' / '+keyBatchSize(s)+' remaining':keyBatchSize(s)+' after setup')+'</dd></div></dl>'+(used.length?'<p class="qs-recovery-used">Used leaves: '+esc(used.join(', '))+'</p>':'');
  let body=summary,buttons='<button class="btn ghost" data-close>Done</button>';
  if(r.supported){
    body+='<div class="qs-utility-tabs" role="tablist" aria-label="Recovery actions"><button type="button" role="tab" id="qsRecSetupTab" aria-controls="qsRecoveryPanel" aria-selected="'+String(!restore)+'" tabindex="'+(!restore?'0':'-1')+'">Set up recovery</button><button type="button" role="tab" id="qsRecRestoreTab" aria-controls="qsRecoveryPanel" aria-selected="'+String(restore)+'" tabindex="'+(restore?'0':'-1')+'">Restore / Recover</button></div><section id="qsRecoveryPanel" role="tabpanel" aria-labelledby="'+(restore?'qsRecRestoreTab':'qsRecSetupTab')+'">';
    if(!restore){
      body+='<p class="m-sub">Save an encrypted recovery backup offline, then commit its root on-chain. A conflict never overwrites your current keys.</p>'+passwordField('qsRecPass','Recovery backup passphrase','new-password')+'<p class="qs-field-hint" id="qsRecPassHint" aria-live="polite">Use at least 10 characters for your backup.</p><div class="qs-recovery-steps"><div class="'+(recPendingRoot?'is-done':'is-current')+'"><span>'+(recPendingRoot?'&#10003;':'1')+'</span><div><b>Generate backup</b><small>'+(recPendingRoot?'Backup downloaded. Keep it offline.':'Encrypt and download your recovery file.')+'</small></div></div><div class="'+(recPendingRoot?'is-current':'')+'"><span>2</span><div><b>Commit root</b><small>'+(recPendingRoot?'Ready to confirm in your wallet.':'Available after the backup downloads.')+'</small></div></div></div>'+(r.configured?'<p class="qs-field-hint">Committing a new root replaces the current recovery setup.</p>':'');
      buttons=actionButton('qsRecGen',recPendingRoot?'Generate another backup':'1. Generate backup',!! !recPendingRoot)+actionButton('qsRecCommit','2. Commit root',!!recPendingRoot);
    }else{
      body+='<p class="m-sub">Choose your encrypted recovery JSON. A conflict never overwrites your current keys.</p><div class="qs-recovery-filebox" id="qsRecDrop"><input id="qsRecFile" class="qs-file-input" type="file" accept="application/json,.json" hidden><span class="qs-file-symbol" aria-hidden="true">&#128190;</span><div><b id="qsRecFilename">Choose a recovery backup</b><small>JSON file, up to 5 MB. You can also drop it here.</small></div><button type="button" class="btn ghost" id="qsRecPick">Choose file</button></div>'+passwordField('qsRecUnlock','Backup passphrase')+'<p class="qs-field-hint" id="qsRecRestoreHint" aria-live="polite">Choose your backup, then enter its passphrase.</p>';
      buttons=actionButton('qsRecRun','Recover with backup');
    }
    body+='</section>';
  }else body+='<p class="m-sub">Recovery is not enabled on this account. Connect a supported v2 smart account to configure it.</p>';
  if(r.configured&&s.protocolVersion===3)buttons+='<button type="button" class="btn ghost" id="qsRecClear">Clear recovery</button>';
  showFlow('Emergency recovery',body,buttons,'qs-square-shell qs-compact-shell qs-utility-shell qs-recovery-square');
  $('#qsRecClear')?.addEventListener('click',()=>confirmSecurity('Clear recovery backup','This permanently disables the current recovery backup. Old backups cannot be used after clearing. Your daily signing keys stay active. The account pays network gas.','clearRecoveryRoot',[],'Clear recovery'));
  if(!r.supported)return;
  const setupButton=$('#qsRecSetupTab'),restoreButton=$('#qsRecRestoreTab');
  setupButton.onclick=()=>{if(!flowBusy)openRecovery('setup');};restoreButton.onclick=()=>{if(!flowBusy)openRecovery('restore');};
  for(const button of [setupButton,restoreButton])button.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)||flowBusy)return;e.preventDefault();const next=e.key==='Home'?'setup':e.key==='End'?'restore':restore?'setup':'restore';openRecovery(next);$('#'+(next==='restore'?'qsRecRestoreTab':'qsRecSetupTab'))?.focus?.();};
  const requireRecoveryScope=()=>{if(scope!==securityScope())throw Error('Wallet changed. Open Recovery again for this account.');};
  if(!restore){
    bindPasswordReveal('qsRecPass','recovery backup passphrase');
    const pass=$('#qsRecPass'),generate=$('#qsRecGen'),commit=$('#qsRecCommit'),hint=$('#qsRecPassHint');
    const validate=()=>{generate.disabled=pass.value.length<10;hint.textContent=pass.value.length&&pass.value.length<10?'Use at least 10 characters ('+(10-pass.value.length)+' more needed).':pass.value.length>=10?'Ready to encrypt your recovery backup.':'Use at least 10 characters for your backup.';pass.setAttribute('aria-invalid',String(pass.value.length>0&&pass.value.length<10));};
    validate();commit.disabled=!recPendingRoot;
    generate.onclick=()=>{if(pass.value.length<10)return;return flowAction(generate,()=>{requireRecoveryScope();return getBridge().actions.generateRecoveryBackup(pass.value);},res=>{requireRecoveryScope();if(!res?.recoveryRoot)throw Error('No recovery root was returned. Keep your existing backup.');recPendingRoot=res.recoveryRoot;recPendingScope=scope;toast('Recovery backup downloaded');openRecovery('setup');});};
    pass.oninput=validate;
    commit.onclick=()=>flowAction(commit,()=>{requireRecoveryScope();if(!recPendingRoot||recPendingScope!==scope)throw Error('Generate and download a recovery backup first.');return getBridge().actions.commitRecoveryRoot(recPendingRoot);},result=>{requireRecoveryScope();if(result?.recoveryState){recoveryModalSnapshot={scope,state:result.recoveryState};current().recoveryState=result.recoveryState;}flowBusy=false;recPendingRoot='';recPendingScope='';toast('Recovery root committed');openRecovery('setup');});
  }else{
    bindPasswordReveal('qsRecUnlock','backup passphrase');
    let selectedFile=null;const fileInput=$('#qsRecFile'),pass=$('#qsRecUnlock'),run=$('#qsRecRun'),hint=$('#qsRecRestoreHint');
    const validate=()=>{run.disabled=!selectedFile||!pass.value;hint.textContent=!selectedFile?'Choose your recovery backup JSON first.':!pass.value?'Enter the passphrase for this backup.':'Ready to review recovery with this backup.';};
    const selectFile=file=>{selectedFile=null;if(file&&(!/\.json$/i.test(file.name)||file.size>5*1024*1024)){hint.textContent='Choose a JSON recovery backup smaller than 5 MB.';run.disabled=true;return;}selectedFile=file||null;$('#qsRecFilename').textContent=file?.name||'Choose a recovery backup';validate();};
    $('#qsRecPick').onclick=()=>fileInput.click();fileInput.onchange=()=>selectFile(fileInput.files?.[0]);pass.oninput=validate;
    const drop=$('#qsRecDrop');drop.ondragover=e=>{e.preventDefault();};drop.ondrop=e=>{e.preventDefault();selectFile(e.dataTransfer?.files?.[0]);};
    run.onclick=()=>flowAction(run,async()=>{requireRecoveryScope();if(!selectedFile)throw Error('Choose a recovery backup JSON file first.');let doc;try{doc=JSON.parse(await selectedFile.text());}catch{throw Error('This file is not valid JSON. Choose your encrypted recovery backup.');}requireRecoveryScope();try{return await getBridge().actions.recoverPqRoot(doc,pass.value);}catch(err){if(err?.code==='RESTORE_CONFLICT'||/replace/i.test(err?.message||'')){await getBridge().actions.downloadBackup();throw Error('A different key is already on this browser. Your current vault backup was downloaded. No keys were replaced.');}throw err;}},()=>{toast('Recovery completed. Save the new daily backup.');closeModal();go('security');});
    validate();
  }
}
function migrationWalletCard(address,label,generation,copyId){
  return '<div class="qs-move-wallet"><div class="qs-move-wallet-top">'+recipientAvatar(address,'avatar-small')+'<strong>'+esc(label)+'</strong><span class="qs-move-version">'+esc(generation)+'</span></div><div class="qs-move-address"><code>'+esc(address||'Account unavailable')+'</code>'+copyAddressButton(copyId,address||'')+'</div></div>';
}
function migrationRoute(from,to){
  const s=current(),knownDestination=to&&to.toLowerCase()===String(s?.smartAccountAddress||s?.factoryPredictedAddress||'').toLowerCase();
  return '<section class="qs-move-route" aria-label="Transfer route">'+migrationWalletCard(from,'From your previous account','Previous','qsMigCopyFrom')+'<div class="qs-move-connector"><span aria-hidden="true">&darr;</span><small>QMS Testnet &middot; same network</small></div>'+migrationWalletCard(to,knownDestination?'To your new account':'To selected address',knownDestination&&s?.protocolVersion===3?'v3':'Destination','qsMigCopyTo')+'</section>';
}
function bindMigrationCopies(){bindCopy('qsMigCopyFrom');bindCopy('qsMigCopyTo');}
async function checkPreviousAccountsForMove(){let checked;const identity=walletIdentity();if(current()?.protocolVersion!==2&&getBridge().actions.refreshPreviousFunds){showFlow('Checking previous accounts','<div class="qs-previous-check" role="status"><svg viewBox="0 0 24 24" aria-hidden="true"><circle class="qs-previous-check-ring" cx="12" cy="12" r="9"/><circle class="qs-previous-check-arc" cx="12" cy="12" r="9"/></svg><span>Reading previous account balances&hellip;</span></div><div class="qs-previous-check-track" role="progressbar" aria-label="Checking previous account balances" aria-valuetext="Checking balances"><i></i></div><p class="qs-previous-check-note">No wallet approval is requested.</p>');try{checked=await getBridge().actions.refreshPreviousFunds();}catch(error){toast(liveError(error));closeModal();return;}}if(identity!==walletIdentity()||(current()?.protocolVersion!==2&&getBridge().actions.refreshPreviousFunds&&!overlay.classList.contains('open')))return;if(!checked?.migrationChecked){toast('Previous account check did not finish. Try again.');closeModal();return;}openMigrateFunds(checked);}
function openMigrateFunds(snapshot){
  const s=snapshot?.migrationChecked?{...current(),...snapshot}:current();if(!s)return openOnboardingModal();
  if(s?.protocolVersion===2&&s?.isAccountDeployed)return openV3Upgrade();
  if(!snapshot?.migrationChecked&&getBridge()?.actions.refreshPreviousFunds)return checkPreviousAccountsForMove();
  if(!s.legacyAccountAddress||s.legacyDustOnly){
    showFlow('Previous accounts checked','<p class="m-sub">No QMS is waiting to be moved. Any gas reserve left after a confirmed move stays on the previous account.</p>',actionButton('qsMigCheckedDone','Done'),'qs-square-shell qs-compact-shell');
    $('#qsMigCheckedDone').onclick=closeModal;return;
  }
  const dest=(s.isAccountDeployed?s.smartAccountAddress:'')||s.factoryPredictedAddress||'';
  showFlow('Move QMS to your new account',
    '<p class="m-sub">Two smart accounts, one owner wallet. Review the destination before you move your QMS.</p>'+migrationRoute(s.legacyAccountAddress,dest)+
    '<label class="qs-move-destination" for="qsMigDest">Receiving address<input class="input mono" id="qsMigDest" value="'+esc(dest)+'" spellcheck="false" autocomplete="off"></label>'+
    '<p class="qs-move-note">Only native QMS moves. Other tokens and pending protection switches stay on your previous account.</p>'+
    (s.legacyWotsSeedMissing?'<div class="qs-err-box">Restore the matching W-OTS+ backup before moving QMS from your previous account.</div>':''),
    actionButton('qsMigRestore','Restore backup',false)+actionButton('qsMigGo','Review QMS move'),'qs-square-shell qs-compact-shell qs-move-shell');
  bindMigrationCopies();
  $('#qsMigDest').oninput=()=>{const address=$('#qsMigDest').value.trim(),card=$('#qsMigCopyTo');if(card){card.setAttribute('data-copy-addr',address);const code=card.parentElement?.querySelector('code');if(code)code.textContent=address||'Enter a receiving address';}const route=$('.qs-move-route',modal);if(route){route.innerHTML=migrationRoute(s.legacyAccountAddress,address).replace(/^<section[^>]*>|<\/section>$/g,'');bindMigrationCopies();}};
  $('#qsMigRestore').onclick=()=>openOnboardingModal('restore');
  $('#qsMigGo').disabled=!!s.legacyWotsSeedMissing;
  $('#qsMigGo').onclick=()=>flowAction($('#qsMigGo'),()=>getBridge().actions.previewLegacyMove($('#qsMigDest').value.trim()),plan=>{
    const amount=raw=>helpers().assetBalanceView({balanceWei:BigInt(raw),decimals:18}).display+' QMS';
    const sameAccount=plan.to.toLowerCase()===String(s.smartAccountAddress||'').toLowerCase(),targetBalance=s.tokens?.QMS?.balanceWei;
    const balanceRows=[['Previous account now',amount(plan.balanceWei)],['Left for network gas',amount(plan.reserveWei)]];
    if(sameAccount&&targetBalance!=null)balanceRows.push(['New account after move',amount(BigInt(targetBalance)+BigInt(plan.amountWei))]);
    showFlow('Review QMS move','<p class="m-sub">Check both addresses and the amount. Your previous account signs the move using its active protection.</p>'+migrationRoute(plan.from,plan.to)+
      '<div class="qs-move-amount">'+tlogo('QMS')+'<div><small>You move</small><strong>'+esc(amount(plan.amountWei))+'</strong></div><span class="qs-move-version">QMS Testnet</span></div>'+
      resultSummary(balanceRows,'Before signing')+'<p class="qs-move-note">The network fee is paid from the gas reserve. Other tokens and pending switches stay on your previous account.</p>',actionButton('qsMigBack','Back',false)+actionButton('qsMigConfirm','Confirm QMS move'),'qs-square-shell qs-compact-shell qs-move-shell');
    bindMigrationCopies();$('#qsMigBack').onclick=openMigrateFunds;
    $('#qsMigConfirm').onclick=()=>flowAction($('#qsMigConfirm'),()=>getBridge().actions.rescueLegacyFunds(plan.to,plan),result=>{showCompletion({txHash:result?.txHash,title:'QMS move confirmed',copy:result?.refreshPending?'Your QMS move is confirmed. Balances could not refresh yet; check the receipt in Activity before trying anything again.':'Your QMS move is confirmed. You can check the receipt in Activity.',rows:[['From',plan.from],['To',plan.to],['QMS moved',result?.amountQms!=null?displayReviewAmt(result.amountQms,6)+' QMS':amount(plan.amountWei)]],primaryLabel:'View Activity',destination:'activity'});},error=>{
      if(!['MOVE_REVIEW_CHANGED','MOVE_REVIEW_EXPIRED','MOVE_BALANCE_CHANGED'].includes(error?.code))return false;
      showFlow('Review needs updating','<div class="qs-warn" role="alert">'+esc(error.message)+'</div><p class="m-sub">This attempt did not request a signature or send a transaction. If you already approved a move, check its receipt in Activity first.</p>',actionButton('qsMigActivity','Check Activity',false)+actionButton('qsMigReviewAgain','Review again'),'qs-square-shell qs-compact-shell');
      $('#qsMigActivity').onclick=()=>{closeModal();go('activity');};$('#qsMigReviewAgain').onclick=openMigrateFunds;return true;
    });
  });
}
function noticeIcon(name,tone,id){
  const kind=id==='faucet'?'funds':id==='backup'?'backup':id==='pending'?'timelock':tone==='warn'?'warning':name==='clock'?'timelock':name==='key'?'ecdsa':'pq';
  return emojiBadge(kind,'qs-notice-ic');
}
function bindNoticeAction(id,action){
  const node=$(id);
  if(!node)return;
  node.onclick=()=>{
    if(action==='lookup')retryAccountLookup(node);
    else if(action==='onboard')openOnboardingModal();
    else if(action==='restore')openOnboardingModal('restore');
    else if(action==='security')go('security');
    else if(action==='reseed')openRefreshSigningKeys();
    else if(action==='migrate')openMigrateFunds();
    else if(action==='receive')openReceive();
    else if(action==='deposit')openDepositModal();
    else if(action==='refresh')getBridge()?.actions.refresh?.();
    else if(action==='faucet')window.open(current()?.faucetUrl||'https://faucet.testnet.qms.finance','_blank','noopener,noreferrer');
  };
}
function paintNoticeBanners(){
  const s=current(),view=$('#view');
  if(!view)return;
  let list=(helpers().homeNoticeBanners||(()=>[]))(s||{});
  if(!['home','security'].includes(route))list=list.filter(b=>b.id!=='reseed');
  if(route!=='home')list=list.filter(b=>b.id!=='faucet'&&b.id!=='migrate');
  const sig=[route].concat(list.map(b=>[b.id,b.title,b.body,b.cta,b.secondary,b.tertiary,b.action].join('\0'))).join('|');
  if(!view.dataset)view.dataset={};
  if(view.dataset.qsBanners===sig && $('#qsNoticeStack'))return;
  view.dataset.qsBanners=sig;
  $('#qsNoticeStack')?.remove();
  $('#qsNextStep')?.remove();
  $('#qsMigrateBanner')?.remove();
  $('#qsBalanceError')?.remove();
  if(!list.length)return;
  const cards=list.map((b,i)=>{
    const primaryId=b.id==='migrate'?'qsMigrateOpen':b.id==='faucet'?'qsFaucet':b.id==='balances'?'qsRetryBalances':'qsNoticePrimary'+i;
    const secondaryId=b.id==='faucet'?'qsNextAction':'qsNoticeSecondary'+i;
    const secondary=b.secondary?actionButton(secondaryId,b.secondary,false):'';
    const primary=b.cta?actionButton(primaryId,b.cta):'';
    const deposit=b.tertiary?actionButton('qsNoticeDeposit'+i,b.tertiary,false):'';
    const role=b.tone==='warn'?'alert':'status';
    return '<div class="qs-next-step qs-notice" data-tone="'+esc(b.tone||'info')+'" id="'+(b.id==='migrate'?'qsMigrateBanner':b.id==='faucet'?'qsNextStep':'qsNotice-'+b.id)+'" role="'+role+'">'+
      noticeIcon(b.icon,b.tone,b.id)+
      '<div class="qs-notice-copy"><b>'+esc(b.title)+'</b><p>'+esc(b.body)+'</p></div>'+
      '<div class="qs-notice-actions">'+secondary+deposit+primary+'</div></div>';
  }).join('');
  view.insertAdjacentHTML('afterbegin','<div id="qsNoticeStack" class="qs-notice-stack">'+cards+'</div>');
  list.forEach((b,i)=>{
    const primaryId=b.id==='migrate'?'#qsMigrateOpen':b.id==='faucet'?'#qsFaucet':b.id==='balances'?'#qsRetryBalances':'#qsNoticePrimary'+i;
    const secondaryId=b.id==='faucet'?'#qsNextAction':'#qsNoticeSecondary'+i;
    bindNoticeAction(primaryId,b.action);
    if(b.secondary)bindNoticeAction(secondaryId,b.secondaryAction||'');
    if(b.tertiary)bindNoticeAction('#qsNoticeDeposit'+i,b.tertiaryAction||'');
  });
}
function formatSwapAmt(n,dec){
  if(n==null||n==='')return '';
  if(!Number.isFinite(Number(n))&&!/^-?\d+(\.\d+)?$/.test(String(n).trim()))return '';
  return displayReviewAmt(n,dec);
}
function displayReviewAmt(value,dec){
  return formatCompactTokenAmount(value,dec);
}
function formatCompactTokenAmount(value,dec){
  const cap=Math.min(6,Number(dec)>0&&Number.isFinite(Number(dec))?Number(dec):6);
  const input=String(value??'').trim();
  if(!input)return '0';
  const parsed=parseCompactDecimal(input);
  if(!parsed)return input;
  const {neg,intPart,frac}=parsed;
  if(intPart==='0'&&!/[1-9]/.test(frac))return '0';
  const kept=frac.slice(0,cap);
  if(intPart==='0'&&!/[1-9]/.test(kept))return (neg?'-':'')+'<0.'+'0'.repeat(Math.max(0,cap-1))+'1';
  const trimmed=kept.replace(/0+$/,'');
  return (neg?'-':'')+(trimmed?intPart+'.'+trimmed:intPart);
}
function parseCompactDecimal(raw){
  let s=String(raw).trim(),neg=false;
  if(s.startsWith('-')){neg=true;s=s.slice(1);}
  else if(s.startsWith('+'))s=s.slice(1);
  if(/^\d+(\.\d+)?$/.test(s)){
    const [i,f='']=s.split('.');
    return {neg,intPart:i.replace(/^0+(?=\d)/,'')||'0',frac:f};
  }
  const sci=/^(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(s);
  if(sci)return compactDigitsToDecimal(neg,sci[1],sci[2]||'',Number(sci[3]));
  const n=Number(raw);
  if(!Number.isFinite(n))return null;
  if(n===0)return {neg:false,intPart:'0',frac:''};
  const m=/^([+-])?(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(n.toExponential());
  if(!m)return null;
  return compactDigitsToDecimal(m[1]==='-',m[2],m[3]||'',Number(m[4]));
}
function compactDigitsToDecimal(neg,whole,frac,exp){
  if(!Number.isFinite(exp))return null;
  const digits=whole+frac,point=whole.length+exp;
  if(point<=0)return {neg,intPart:'0',frac:'0'.repeat(-point)+digits};
  if(point>=digits.length)return {neg,intPart:(digits+'0'.repeat(point-digits.length)).replace(/^0+(?=\d)/,'')||'0',frac:''};
  return {neg,intPart:digits.slice(0,point).replace(/^0+(?=\d)/,'')||'0',frac:digits.slice(point)};
}
function tokenChipLabel(btn){
  const el=btn?.querySelector?.('b')||btn?.querySelector?.('span');
  return String(el?.textContent||'').trim();
}
function syncTokenChip(btn,sym){
  if(!btn||!sym)return;
  if(tokenChipLabel(btn)===sym&&btn.querySelector?.('.tlogo'))return;
  const logo=typeof tlogo==='function'?tlogo(sym):'';
  const usesSpan=/\btokpick\b/.test(btn.className||'')||(btn.querySelector?.('span')&&!btn.querySelector?.('b'));
  btn.innerHTML=usesSpan?(logo+'<span>'+esc(sym)+'</span>'):(logo+'<b>'+esc(sym)+'</b><span aria-hidden="true">▾</span>');
}
function onSwapPairChange(){
  const trade=liveSwapTrade();
  if(!trade||route!=='swap')return;
  try{trade.__qsPaintedQuote='';}catch{}
  syncSwapTokenChips(trade);
  paintSwapFormBals(trade);
  if(typeof scheduleLiveSwapQuote==='function')scheduleLiveSwapQuote();
}
function watchSwapState(){
  if(!swapState||swapState.__qsWatched)return;
  try{
    let from=swapState.from,to=swapState.to;
    Object.defineProperty(swapState,'from',{configurable:true,enumerable:true,get(){return from;},set(v){const next=v;if(from===next)return;from=next;onSwapPairChange();}});
    Object.defineProperty(swapState,'to',{configurable:true,enumerable:true,get(){return to;},set(v){const next=v;if(to===next)return;to=next;onSwapPairChange();}});
    Object.defineProperty(swapState,'__qsWatched',{value:true,enumerable:false,configurable:true});
  }catch{}
}
function syncSwapTokenChips(trade){
  if(!trade||!swapState)return;
  syncTokenChip(tradeSwapEl(trade,'swapFrom'),swapState.from);
  syncTokenChip(tradeSwapEl(trade,'swapTo'),swapState.to);
  // Token selection can update in place without remounting the trade screen.
  for(const [id,sym] of [['swapFromEcho',swapState.from],['swapToEcho',swapState.to]]){
    const echo=tradeSwapEl(trade,id);
    if(echo&&echo.dataset?.qsSymbol!==sym){
      echo.innerHTML=typeof tlogo==='function'?tlogo(sym):'';
      if(echo.dataset)echo.dataset.qsSymbol=sym;
    }
  }
  const pair=tradeSwapEl(trade,'swapPair')||trade.querySelector?.('.chart-card h3')||trade.querySelector?.('h3');
  if(pair&&swapState.from&&swapState.to)pair.textContent='QWAP · '+swapState.from+' / '+swapState.to;
}
function swapPairFromActivity(item){
  const title=String(item?.title||'');
  const m=title.match(/Swapped\s+([A-Za-z0-9]+)\s*(?:->|→|to)\s*([A-Za-z0-9]+)/i)
    ||title.match(/Wrapped\s+([A-Za-z0-9]+)\s*(?:->|→)\s*([A-Za-z0-9]+)/i)
    ||title.match(/Unwrapped\s+([A-Za-z0-9]+)\s*(?:->|→)\s*([A-Za-z0-9]+)/i);
  if(m)return {from:m[1].toUpperCase(),to:m[2].toUpperCase(),wrap:/wrap/i.test(title)};
  if(item?.from&&item?.to)return {from:String(item.from).toUpperCase(),to:String(item.to).toUpperCase()};
  return null;
}
function applySwapPairLogos(row,pair,item){
  if(!row||!pair)return;
  const ic=row.querySelector?.('.a-ic, .qs-swap-logos, .activity-assets');
  if(ic){
    ic.className='qs-swap-logos';
    ic.innerHTML=tlogo(pair.from,'qs-swap-logo-a')+tlogo(pair.to,'qs-swap-logo-b');
  }
  const titleEl=row.querySelector?.('.t b');
  if(titleEl)titleEl.textContent=pair.wrap?String(item?.title||titleEl.textContent||'').replace(/\s*->\s*/g,' → '):(pair.from+' → '+pair.to);
  const confirm=row.querySelector?.('.activity-confirmed');
  if(confirm)try{confirm.remove();}catch{confirm.style.display='none';}
  try{row.classList?.add?.('qs-swap-recent-row');}catch{}
}
function swapPreviewRow(sym,delta,before,after){
  const t=current()?.tokens?.[sym]||(typeof TOKENS==='object'&&TOKENS&&TOKENS[sym])||{};
  const d=6;
  // Derive live previews from base units, just like the final Review panel.
  const decimals=Number(t.decimals??18), change=parseCompactDecimal(String(delta));
  const stored=t.balanceExact!=null?parseCompactDecimal(String(t.balanceExact)):null;
  const balance=t.balanceWei!=null?BigInt(t.balanceWei):stored&&stored.frac.length<=decimals?BigInt(stored.intPart+stored.frac.padEnd(decimals,'0')):null;
  if(balance!=null && change && change.frac.length<=decimals){
    const units=BigInt(change.intPart+change.frac.padEnd(decimals,'0'))*(change.neg?-1n:1n);
    before=tokenUnitsText(balance,decimals);
    after=tokenUnitsText(balance+units,decimals);
  }else before=t.balanceExact??before;
  if(Number(after)<0)return '<div class="live-row qs-swap-shortfall" role="status">'+tlogo(sym)+'<div class="live-meta"><b>'+esc(sym)+'</b><small>Available '+esc(displayReviewAmt(before,d))+'</small></div><span class="neg">Insufficient '+esc(sym)+'</span></div>';
  const chg=Number(delta);
  const chgTxt=change?((change.neg?'−':'+')+displayReviewAmt(String(delta).replace(/^[-+]/,''),d)):Number.isFinite(chg)?((chg<0?'−':'+')+displayReviewAmt(Math.abs(chg),d)):'';
  return '<div class="live-row">'+tlogo(sym)+'<div class="live-meta"><b>'+esc(sym)+'</b><small class="qs-live-balances"><span>'+esc(displayReviewAmt(before,d))+'</span><span class="qs-live-arrow" aria-hidden="true">&#8594;</span><span>'+esc(displayReviewAmt(after,d))+'</span></small></div><span class="'+(chg<0?'neg':'pos')+'">'+chgTxt+'</span></div>';
}
function recentSwapRowHtml(item,idx){
  const pair=swapPairFromActivity(item);
  const ic=pair
    ? '<div class="qs-swap-logos" aria-hidden="true">'+tlogo(pair.from,'qs-swap-logo-a')+tlogo(pair.to,'qs-swap-logo-b')+'</div>'
    : '<div class="a-ic swap">'+(typeof ICON==='object'&&ICON?ICON.swap||ICON.clock||'':'')+'</div>';
  const title=pair?(pair.from+' → '+pair.to):esc(item?.title||'Swap');
  const rawSub=String(item?.sub||item?.note||'QMS Testnet');
  const sub=esc(/QWAP/i.test(rawSub)?rawSub:'QWAP · '+rawSub);
  const val=esc(item?.val||'');
  const val2=item?.val2?'<div class="sub pos">'+esc(item.val2)+'</div>':'';
  return '<button type="button" class="act-item qs-swap-recent-row" data-act="'+idx+'">'+ic+'<div class="t"><b>'+title+'</b><small>'+sub+'</small></div><div class="v '+(item?.pos?'pos':'')+'">'+val+val2+'</div></button>';
}
const SWAP_SHADOW_CSS='.qs-swap-logos{position:relative;width:56px;height:40px;flex:none;display:block}.qs-swap-logos .tlogo{position:absolute;top:2px;width:32px;height:32px;border-radius:50%;border:2px solid var(--card,#1d1b19);box-sizing:content-box;overflow:hidden}.qs-swap-logos .qs-swap-logo-a{left:0;z-index:1}.qs-swap-logos .qs-swap-logo-b{left:20px;z-index:2}.qs-swap-recent-list{display:flex;flex-direction:column;gap:4px;margin-top:2px}.qs-swap-recent-row{align-items:center;gap:12px;padding:12px 10px;margin:0;border-radius:16px;border:1px solid var(--line,#2c2826);background:var(--paper,#171513);width:100%;box-sizing:border-box}.qs-swap-recent-row:hover{border-color:var(--pink,#e81899);background:color-mix(in srgb,var(--pink,#e81899) 8%,var(--paper,#171513))}.qs-swap-recent-row .t{min-width:0;flex:1}.qs-swap-recent-row .t b{display:block;white-space:normal;overflow:visible;overflow-wrap:anywhere;line-height:1.35;font-size:15px;letter-spacing:-.03em}.qs-swap-recent-row .t small{display:block;font-size:11px;color:var(--muted,#9a9088);margin-top:2px}.qs-swap-recent-row .v{font-size:12px;font-weight:650;white-space:nowrap;text-align:right}.qs-swap-recent-row .v .sub{font-size:11px;font-weight:600;margin-top:2px}.qs-swap-recent-row .activity-confirmed{display:none}.live-row{display:flex;align-items:center;gap:10px;padding:8px 2px}.live-row .tlogo{width:28px;height:28px;flex:none}.live-row .live-meta{flex:1;min-width:0}.live-row .live-meta b{display:block;font-size:13px}.live-row .live-meta small{display:block;color:var(--muted,#9a9088);font-size:11px}.live-row .live-meta .qs-live-balances{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;margin-top:4px;font-variant-numeric:tabular-nums}.qs-live-balances>span{overflow-wrap:anywhere}.qs-live-arrow{flex:none;opacity:.6}.live-row .neg{color:var(--neg,#c4454a);font-weight:700}.live-row .pos{color:var(--lime,#6fad14);font-weight:700}';
function injectSwapShadowStyles(trade){
  if(!trade||trade.__qsSwapCss)return;
  trade.__qsSwapCss=true;
  try{
    if(typeof document==='undefined'||typeof document.createElement!=='function')return;
    if(trade.querySelector?.('#qsSwapLiveCss'))return;
    const style=document.createElement('style');
    style.id='qsSwapLiveCss';
    style.textContent=SWAP_SHADOW_CSS;
    if(typeof trade.prepend==='function')trade.prepend(style);
    else if(typeof trade.appendChild==='function')trade.appendChild(style);
  }catch{}
}
function paintSwapActivityRows(root){
  if(!root||typeof root.querySelectorAll!=='function')return;
  let rows;
  try{rows=root.querySelectorAll('.act-item');}catch{return;}
  Array.from(rows||[]).forEach(row=>{
    const idx=Number(row.getAttribute?.('data-act')||row.dataset?.act||row.dataset?.activityIndex);
    const item=Number.isFinite(idx)?activity[idx]:null;
    const pair=swapPairFromActivity(item||{title:row.querySelector?.('.t b')?.textContent||''});
    if(!pair)return;
    if(item&&item.type&&item.type!=='swap'&&item.type!=='wrap'&&item.type!=='unwrap')return;
    applySwapPairLogos(row,pair,item||{title:row.querySelector?.('.t b')?.textContent||''});
  });
}
function paintRecentSwaps(trade){
  if(!trade)return;
  injectSwapShadowStyles(trade);
  const liveActs=(()=>{try{const a=getBridge()?.state?.activity;return Array.isArray(a)?a:[];}catch{return [];}})();
  const src=Array.isArray(getBridge()?.state?.activity)?liveActs:activity;
  const swaps=src.filter(a=>a&&(a.type==='swap'||a.type==='wrap'||a.type==='unwrap'||swapPairFromActivity(a)));
  let recent=null;
  try{
    const cards=[...(trade.querySelectorAll?.('aside .card, aside section')||[])];
    recent=cards.find(c=>/Recent swaps/i.test((c.querySelector?.('h3')?.textContent||'')+' '+(c.textContent||'')));
  }catch{}
  if(recent){
    const markup='<div class="h-row"><h3>Recent swaps <small>'+swaps.length+'</small></h3><button type="button" class="qs-swap-all-activity" data-go="activity">View all ↗</button></div>'+(swaps.length?'<div class="qs-swap-recent-list">'+swaps.slice(0,4).map(a=>recentSwapRowHtml(a,src.indexOf(a))).join('')+'</div>':'<div class="empty-state">No swaps recorded for this account yet.</div>');
    if(recent.innerHTML!==markup)recent.innerHTML=markup;
    const all=recent.querySelector?.('[data-go="activity"]');if(all)all.onclick=()=>go('activity');
    recent.querySelectorAll?.('[data-act]').forEach(b=>{
      b.onclick=()=>{const record=src[Number(b.getAttribute('data-act'))];const idx=activity.findIndex(a=>a===record||(record?.txHash&&a.txHash===record.txHash));if(idx>=0&&typeof inspectActivity==='function')inspectActivity(idx);else toast('Activity is syncing. Try again shortly.');};
    });
  }
  paintSwapActivityRows(trade);
}
function liveSwapUsd(amount,token){
  const n=Number(amount)||0;
  const t=token||{};
  if(Number(t.price)>0&&typeof usd==='function')return '≈ '+usd(n*t.price);
  const stable=/^(USDC|USDT)$/i.test(t.sym||'');
  if(stable&&typeof usd==='function')return '≈ '+usd(n);
  return 'Price unavailable';
}
function liveSwapTrade(){
  try{
    const host=(typeof document!=='undefined'&&document.querySelector)?document.querySelector('#exact-trade-root'):null;
    if(host?.shadowRoot)return host.shadowRoot;
  }catch{}
  return typeof $==='function'?($('#exact-trade-root')?.shadowRoot||null):null;
}
function syncLiveSwapAmount(trade){
  const el=tradeSwapEl(trade,'swapAmt');
  const raw=el&&'value' in el?String(el.value):String(swapState?.amt||'');
  if(swapState)swapState.amt=raw;
  return raw;
}
function liveSwapQuoteRequest(){
  return [String(swapState?.from||''),String(swapState?.to||''),String(swapState?.amt||'').trim(),String(swapState?.slippageBps??100),String(!!swapState?.slippageInvalid),walletIdentity()].join('|');
}
function tradeSwapEl(trade,id){return trade?.querySelector?.('#'+id)||trade?.getElementById?.(id)||null;}
function paintSwapProjection(trade,quote){
  if(!trade||!quote)return;
  const preview=tradeSwapEl(trade,'swapLive'),caption=tradeSwapEl(trade,'swapBalanceCaption');
  const from=swapState?.from,to=swapState?.to;
  const f=current()?.tokens?.[from]||TOKENS?.[from],t=current()?.tokens?.[to]||TOKENS?.[to];
  if(!preview||!f||!t)return;
  const input=quote.amountInWei!=null?tokenUnitsText(BigInt(quote.amountInWei),f.decimals??18):String(swapState.amt);
  const minimum=quote.amountOutMin!=null?tokenUnitsText(BigInt(quote.amountOutMin),t.decimals??18):String(quote.minOutNum??quote.outNum??'');
  const blocked=updateSwapReviewBalance(trade);
  if(caption)caption.textContent=blocked?'Quote only · input balance is insufficient.':'Minimum received, before network fees.';
  const markup=swapPreviewRow(from,'-'+input,f.bal??0,Number(f.bal??0)-Number(input))+swapPreviewRow(to,minimum,t.bal??0,Number(t.bal??0)+Number(minimum));
  if(preview.innerHTML!==markup)preview.innerHTML=markup;
}
function refreshSwapProjection(trade){
  if(trade?.__qsLastQuote?.request===liveSwapQuoteRequest())paintSwapProjection(trade,trade.__qsLastQuote.quote);
}
function paintLiveSwapQuoteUi(trade,kind,data){
  if(!trade)return;
  // Cosmetic state follows the real quote lifecycle; no timers or fake prices.
  trade.host?.setAttribute('data-swap-quote',kind==='ok'?'ready':kind);
  const quoteState=tradeSwapEl(trade,'swapQuoteState');
  const quoteStateText={idle:'Enter an amount to get a quote',quoting:'Finding your quote',error:'Quote needs attention',ok:'Quote ready · review before signing'}[kind]||'';
  if(quoteState&&quoteState.textContent!==quoteStateText)quoteState.textContent=quoteStateText;
  if(kind!=='ok'){const routeLabel=tradeSwapEl(trade,'routeTxt');if(routeLabel)routeLabel.textContent=kind==='quoting'?'Checking route':'—';}
  syncSwapTokenChips(trade);
  const output=tradeSwapEl(trade,'swapOut');
  const rate=tradeSwapEl(trade,'rateTxt');
  const min=tradeSwapEl(trade,'minTxt');
  const impact=tradeSwapEl(trade,'impactTxt');
  const usdOut=tradeSwapEl(trade,'swapUsdOut');
  const usdIn=tradeSwapEl(trade,'swapUsdIn');
  const preview=tradeSwapEl(trade,'swapLive');
  const err=tradeSwapEl(trade,'swapErr');
  const fromTok=(typeof TOKENS==='object'&&TOKENS)?TOKENS[swapState?.from]:null;
  const toTok=(typeof TOKENS==='object'&&TOKENS)?TOKENS[swapState?.to]:null;
  const amt=parseFloat(String(swapState?.amt||'').replace(/[^0-9.]/g,''))||0;
  updateSwapReviewBalance(trade);
  if(usdIn)usdIn.textContent=amt>0?liveSwapUsd(amt,fromTok):'≈ $0.00';
  const hideErr=()=>{if(updateSwapReviewBalance(trade))return;if(!err)return;err.textContent='';try{err.classList.remove('show');}catch{}};
  const showErr=(msg)=>{if(updateSwapReviewBalance(trade))return;if(!err)return;paintValidationMessage(err,msg);try{if(msg)err.classList.add('show');else err.classList.remove('show');}catch{}};
  if(kind==='idle'){
    trade.__qsLastQuote=null;
    if(output){output.value='';output.placeholder='0.00';}
    if(rate)rate.textContent='—';
    if(min)min.textContent='—';
    if(impact)impact.textContent='—';
    if(usdOut)usdOut.textContent='≈ $0.00';
    if(preview)preview.textContent='Choose an amount to preview your new balances.';
    hideErr();
    return;
  }
  if(kind==='quoting'){
    trade.__qsLastQuote=null;
    if(output){output.value='';output.placeholder='…';}
    if(rate)rate.textContent='Fetching live QWAP quote…';
    if(min)min.textContent='…';
    if(impact)impact.textContent='…';
    if(preview)preview.textContent='Checking the QMS Testnet pool…';
    hideErr();
    return;
  }
  if(kind==='error'){
    trade.__qsLastQuote=null;
    if(output){output.value='';output.placeholder='—';}
    if(rate)rate.textContent='Quote unavailable';
    if(min)min.textContent='—';
    if(impact)impact.textContent='—';
    if(usdOut)usdOut.textContent='Price unavailable';
    if(preview)preview.textContent='Fix the quote to preview balance changes.';
    showErr(data||'Quote unavailable.');
    return;
  }
  const quote=data||{};
  const outDec=toTok?.dec??toTok?.decimals??4;
  const outStr=formatSwapAmt(quote.outNum,outDec);
  const minStr=formatSwapAmt(quote.minOutNum,outDec);
  if(output){output.value=outStr;output.placeholder='0.00';}
  if(rate)rate.textContent=Number.isFinite(quote.rate)?('1 '+esc(swapState.from)+' = '+formatSwapAmt(quote.rate,Math.min(6,outDec+2))+' '+esc(swapState.to)):'—';
  if(min)min.textContent=minStr?minStr+' '+swapState.to:'—';
  if(impact)impact.textContent=quote.priceImpact==null||!Number.isFinite(quote.priceImpact)?'—':quote.priceImpact.toFixed(2)+'%';
  if(usdOut)usdOut.textContent=liveSwapUsd(quote.outNum,toTok);
  hideErr();
  const routeLabel=quote.mode==='wrap'?'Wrap QMS · 1:1':quote.mode==='unwrap'?'Unwrap WQMS · 1:1':'QWAP';
  const routeEl=tradeSwapEl(trade,'routeTxt');
  if(routeEl)routeEl.textContent=routeLabel;
  trade.querySelectorAll('.drow, .details .d').forEach(row=>{
    const label=row.querySelector('span')?.textContent||'';
    const value=row.querySelector('b');
    if(!value)return;
    if(/Slippage/i.test(label)){row.hidden=quote.mode==='wrap'||quote.mode==='unwrap';value.textContent=(Number(quote.slippageBps??swapState.slippageBps??100)/100)+'% maximum';}
    if(/^Route$/i.test(label.trim()))value.textContent=routeLabel;
  });
  trade.__qsLastQuote={request:liveSwapQuoteRequest(),quote};
  paintSwapProjection(trade,quote);
}
function isLiveAddr(value){
  if(typeof isAddr==='function')return isAddr(value);
  return /^0x[a-fA-F0-9]{40}$/.test(String(value||'').trim());
}
function liveMaxAmount(sym){
  try{
    const fn=getBridge()?.actions.maxAmount;
    if(typeof fn==='function')return String(fn(sym));
  }catch{}
  const t=(typeof TOKENS==='object'&&TOKENS)?TOKENS[sym]:null;
  return t&&t.bal!=null?String(t.bal):'';
}
function validationMessageHtml(message,{owner=false}={}){
  const text=String(message||'');
  if(!/not enough [A-Za-z0-9_]+(?: balance| for the combined batch total)|insufficient (?:funds|balance)|exceeds (?:your .*wallet |the |your )?balance/i.test(text))return esc(text);
  const match=text.match(/not enough ([A-Za-z0-9_]+)(?: balance| for the combined batch total)/i);
  const sym=match?.[1]||(owner?'QMS':'');
  const token=sym?(current()?.tokens?.[sym]||(typeof TOKENS==='object'?TOKENS[sym]:null)):null;
  let available='';
  try{const raw=owner?current()?.ownerBalanceWei:token?.balanceWei;if(raw!=null)available=displayReviewAmt(tokenUnitsText(BigInt(raw),owner?18:Number(token?.decimals??18)),6);else if(token?.balanceExact!=null)available=displayReviewAmt(token.balanceExact,6);}catch{}
  const icon='<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M10.3 4.2a2 2 0 0 1 3.4 0l7.6 13.1a2 2 0 0 1-1.7 3H4.4a2 2 0 0 1-1.7-3L10.3 4.2Z"/><path d="M12 9v4m0 3h.01"/></svg>';
  const title=sym?'Not enough '+sym:'Insufficient balance';
  const detail=(available?'Available'+(owner?' in your connected wallet':'')+': '+available+' '+sym+'. ':'')+'Lower the amount or add '+(sym||'funds')+' to '+(owner?'your connected wallet':'your smart account')+'.';
  return '<span class="qs-balance-notice"><span class="qs-balance-notice-icon" aria-hidden="true">'+(sym?officialTlogo(sym)+icon:icon)+'</span><span class="qs-balance-notice-copy"><b>'+esc(title)+'</b><span>'+esc(detail)+'</span></span></span>';
}
function paintValidationMessage(el,message,options){
  if(!el)return;el.textContent=message||'';
  const markup=validationMessageHtml(message,options);if(markup.includes('class="qs-balance-notice"'))el.innerHTML=markup;
}
function showTradeErr(el,msg){
  if(!el)return;
  paintValidationMessage(el,msg);
  try{if(msg)el.classList.add('show');else el.classList.remove('show');}catch{}
}
function swapReviewTitle(from,to){
  if(from==='QMS'&&to==='WQMS')return 'Wrap QMS';
  if(from==='WQMS'&&to==='QMS')return 'Unwrap WQMS';
  return 'Review swap';
}
function paintSwapFormBals(trade){
  if(!trade||typeof TOKENS!=='object'||!TOKENS)return;
  const fromTok=TOKENS[swapState?.from];
  const toTok=TOKENS[swapState?.to];
  const fromBal=tradeSwapEl(trade,'swapBal');
  const toBal=tradeSwapEl(trade,'swapBalTo');
  if(fromBal&&fromTok)fromBal.textContent=displayReviewAmt(fromTok.bal,fromTok.dec??fromTok.decimals);
  if(toBal&&toTok)toBal.textContent=displayReviewAmt(toTok.bal,toTok.dec??toTok.decimals);
}
function wrapShadowSwapPickers(trade){
  if(!trade)return;
  ['swapFrom','swapTo','flipBtn'].forEach(id=>{
    const btn=tradeSwapEl(trade,id);
    if(!btn||btn.__qsPickWrap)return;
    const prev=btn.onclick;
    if(typeof prev!=='function')return;
    btn.__qsPickWrap=true;
    btn.onclick=function(ev){
      const r=prev.call(this,ev);
      onSwapPairChange();
      return r;
    };
  });
}
let previousSwapMotionPair='';
let swapMarketJob=null;
function cancelSwapMarketHistory(){swapMarketJob?.controller.abort();swapMarketJob=null;}
function bindSwapMarketHistory(trade,force=false){
  const chart=tradeSwapEl(trade,'swapChart');
  if(!trade?.host||!chart||route!=='swap')return;
  const sym=swapState.from;
  let selectedRange=window.__QS_SWAP_MARKET_RANGE__||'1D';if(!['1H','1D','1W','1M','All'].includes(selectedRange))selectedRange='1D';window.__QS_SWAP_MARKET_RANGE__=selectedRange;
  const range=selectedRange,key=[current()?.activeChainId,sym,swapState.to,range].join('|');
  trade.querySelectorAll?.('#swapRanges [data-r]').forEach(button=>{button.setAttribute('aria-pressed',String(button.dataset.r===range));button.classList.toggle('on',button.dataset.r===range);button.onclick=()=>{window.__QS_SWAP_MARKET_RANGE__=button.dataset.r;bindSwapMarketHistory(trade,true);};});
  if(!force&&swapMarketJob?.trade===trade&&swapMarketJob.key===key&&(swapMarketJob.pending||Date.now()-swapMarketJob.at<60000))return;
  const keep=swapMarketJob?.trade===trade&&swapMarketJob.key===key&&swapMarketJob.loaded;
  cancelSwapMarketHistory();
  const job={trade,key,controller:new AbortController(),pending:true,at:Date.now(),loaded:!!keep};swapMarketJob=job;
  const el=id=>tradeSwapEl(trade,id),text=(id,value)=>{const n=el(id);if(n)n.textContent=value;};
  const valid=()=>swapMarketJob===job&&!job.controller.signal.aborted&&trade.host.isConnected!==false&&route==='swap'&&swapState.from===sym&&window.__QS_SWAP_MARKET_RANGE__===range;
  const formatPrice=value=>helpers().formatChartPrice?helpers().formatChartPrice(value):new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumSignificantDigits:6}).format(value);
  text('swapMarketUnit',sym+' price · USD quote units');
  text('swapMarketSource',keep?'Updating QWAP pool history…':'Reading QWAP pool observations…');
  chart.setAttribute?.('aria-busy','true');
  if(!keep){text('swapMarketPrice','—');text('swapMarketChange','—');chart.innerHTML='<div class="qs-swap-chart-loading"><span></span><p>Loading on-chain history</p></div>';}
  const available=Number(current()?.tokens?.[sym]?.price);
  if(available>0){job.walletPrice=available;text('swapMarketPrice',formatPrice(available));text('swapMarketFreshness','Latest available price · updating reserves');}
  const spot=getBridge()?.actions.loadAssetSpot;
  if(typeof spot==='function')Promise.resolve().then(()=>spot(sym,{signal:job.controller.signal})).then(data=>{
    if(!valid()||!(Number(data?.price)>0))return;
    job.spot=data;text('swapMarketPrice',formatPrice(data.price));text('swapMarketFreshness','Pool reserves · '+new Date(data.asOf).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'}));
    if(job.firstHistory>0){const percent=(data.price/job.firstHistory-1)*100;text('swapMarketChange',(percent>0?'+':'')+percent.toFixed(2)+'%');const node=el('swapMarketChange');if(node?.dataset)node.dataset.tone=percent<0?'down':percent>0?'up':'neutral';}
  }).catch(()=>{if(valid())text('swapMarketFreshness',job.walletPrice?'Last available price · reserves unavailable':'Waiting for verified pool history');});
  const fail=()=>{
    if(!valid())return;
    chart.innerHTML='<div class="qs-swap-chart-empty"><b>History unavailable</b><span>No verified pool history was returned for '+esc(sym)+'.</span><button type="button" id="swapChartRetry">Retry history ↻</button></div>';
    if(!job.spot&&!job.walletPrice)text('swapMarketPrice','—');text('swapMarketChange','—');text('swapMarketSource','History unavailable · current price is independent');
    const retry=el('swapChartRetry');if(retry)retry.onclick=()=>bindSwapMarketHistory(trade,true);
  };
  const load=getBridge()?.actions.loadAssetChart;
  if(typeof load!=='function'){fail();job.pending=false;chart.setAttribute?.('aria-busy','false');return;}
  Promise.resolve().then(()=>load(sym,range,{signal:job.controller.signal})).then(data=>{
    if(!valid())return;
    const points=(data?.points||[]).filter(p=>Number.isFinite(p.time)&&Number.isFinite(p.price)&&p.price>0).sort((a,b)=>a.time-b.time);
    if(!points.length)throw new Error('No history');
    const paths=helpers().chartPaths(points),change=helpers().priceChange(points);
    const price=value=>helpers().formatChartPrice?helpers().formatChartPrice(value):new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumSignificantDigits:6}).format(value);
    job.firstHistory=points.length>1?points[0].price:null;
    const latest=job.spot&&Number(job.spot.asOf)>=Number(data.asOf||0)?job.spot.price:change.current;
    const percent=job.firstHistory>0?(latest/job.firstHistory-1)*100:null;
    text('swapMarketPrice',price(latest));if(!job.spot)text('swapMarketFreshness','Latest history observation');
    text('swapMarketChange',percent==null?'One observation':(percent>0?'+':'')+percent.toFixed(2)+'%');
    const delta=el('swapMarketChange');if(delta?.dataset)delta.dataset.tone=percent==null?'neutral':percent<0?'down':percent>0?'up':'neutral';
    chart.innerHTML='<svg viewBox="0 0 520 136" role="img" aria-label="'+esc(sym+' price history in USD quote units from QWAP')+'"><path class="qs-swap-chart-grid" d="M8 12H512M8 68H512M8 124H512"/>'+(paths.area?'<path class="qs-swap-chart-area" d="'+paths.area+'"/>':'')+'<path class="qs-swap-chart-line" d="'+paths.line+'"/>'+(paths.point?'<circle cx="'+paths.point[0]+'" cy="'+paths.point[1]+'" r="3" fill="var(--swap-accent)"/>':'')+'<title>'+esc(sym+' · '+range+' · '+price(change.current)+' · '+points.length+' pool observations')+'</title></svg><div class="qs-swap-chart-times"><span>'+esc(new Date(points[0].time).toLocaleDateString(undefined,{month:'short',day:'numeric'}))+'</span><span>'+esc(new Date(points.at(-1).time).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}))+'</span></div>';
    const stamp=Number(data.asOf);text('swapMarketSource',(data.sampled?'Sampled pool history':'On-chain pool history')+' · '+points.length+' observations'+(Number.isFinite(stamp)?' · '+new Date(stamp).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'}):'')+' · testnet prices');
    job.loaded=true;
  }).catch(error=>{if(!job.controller.signal.aborted)fail();}).finally(()=>{if(valid()){job.pending=false;job.at=Date.now();chart.setAttribute?.('aria-busy','false');}});
}
function bindSwapPresentationMotion(trade){
  if(!trade?.host||!swapState)return;
  const pair=swapState.from+'|'+swapState.to;
  if(previousSwapMotionPair&&previousSwapMotionPair!==pair){
    const reversed=previousSwapMotionPair.split('|').reverse().join('|')===pair;
    trade.host.setAttribute('data-swap-motion',reversed?'flip':'pair');
  }
  previousSwapMotionPair=pair;
  if(trade.__qsMotionBound)return;
  trade.__qsMotionBound=true;
  trade.addEventListener('animationend',event=>{
    if(event.animationName==='qsSwapReceiveIn')trade.host.removeAttribute('data-swap-motion');
  });
}
function bindLiveSwapQuote(trade){
  if(!trade||route!=='swap')return;
  bindSwapMarketHistory(trade);
  bindSwapPresentationMotion(trade);
  watchSwapState();
  syncSwapTokenChips(trade);
  paintSwapFormBals(trade);
  paintRecentSwaps(trade);
  wrapShadowSwapPickers(trade);
  const card=trade.querySelector('.chart-card');
  if(card){
    const title=card.querySelector('h3');
    if(title)title.textContent='QWAP · '+(swapState?.from||'QMS')+' / '+(swapState?.to||'USDC');
    let note=card.querySelector('p.note');
    if(!note){
      try{if(!tradeSwapEl(trade,'swapMarketSource'))card.insertAdjacentHTML('beforeend','<p class="note">On-chain QWAP market history.</p>');}
      catch{}
    }else if(!note.dataset.qsLive){
      if(!tradeSwapEl(trade,'swapMarketSource'))note.textContent='On-chain QWAP market history.';
      try{note.dataset.qsLive='1';}catch{}
    }
  }
  const amtEl=tradeSwapEl(trade,'swapAmt');
  if(amtEl){
    amtEl.oninput=e=>{if(swapState)swapState.amt=e.target.value;scheduleLiveSwapQuote();};
    amtEl.__qsLiveQuote=true;
  }
  if(!trade.__qsQuoteBound){
    trade.__qsQuoteBound=true;
    const onEdit=()=>scheduleLiveSwapQuote();
    trade.addEventListener('input',onEdit);
    trade.addEventListener('change',onEdit);
  }
  scheduleLiveSwapQuote();
}
function bindLiveSwapActions(trade){
  if(!trade||route!=='swap')return;
  bindLiveSwapQuote(trade);
  const max=tradeSwapEl(trade,'swapMax');
  if(max)max.onclick=()=>{
    const input=tradeSwapEl(trade,'swapAmt');
    if(!input)return;
    try{input.value=liveMaxAmount(swapState.from);}catch(e){showTradeErr(tradeSwapEl(trade,'swapErr'),liveError(e));return;}
    if(swapState)swapState.amt=input.value;
    try{input.dispatchEvent(new Event('input',{bubbles:true}));}catch{}
    scheduleLiveSwapQuote();
    toast('Maximum set with a network gas reserve.');
  };
  const review=tradeSwapEl(trade,'reviewSwap');
  if(!review)return;
  const stage=uiStage();
  if(stage!=='ready'){
    review.disabled=false;
    review.textContent={loading:'Check account',connect:'Connect wallet',network:'Switch network',create:'Create account'}[stage]||'Connect wallet';
    review.onclick=()=>openOnboardingModal();
    return;
  }
  updateSwapReviewBalance(trade);
  review.textContent=swapReviewTitle(swapState?.from,swapState?.to);
  review.onclick=()=>{
    const amt=syncLiveSwapAmount(trade);
    const a=parseFloat(String(amt).replace(/[^0-9.]/g,''))||0;
    const err=tradeSwapEl(trade,'swapErr');
    const from=swapState?.from,to=swapState?.to;
    if(!(a>0)){showTradeErr(err,'Enter an amount.');return;}
    if(updateSwapReviewBalance(trade))return;
    if(!from||!to||from===to){showTradeErr(err,'Choose two different assets.');return;}
    showTradeErr(err,'');
    return openPreview({kind:'swap',title:swapReviewTitle(from,to),from,to,amtIn:a});
  };
}
function bindLiveSendActions(){
  if(route!=='send')return;
  syncTokenChip($('#sendTok'),sendState?.sym);
  const stage=uiStage();
  const max=$('#maxBtn');
  if(max)max.onclick=()=>{
    const input=$('#amtInput');
    if(!input)return;
    try{input.value=liveMaxAmount(sendState.sym);}catch(e){showTradeErr($('#amtErr'),liveError(e));return;}
    try{input.dispatchEvent(new Event('input'));}catch{}
    toast('Maximum set with a network gas reserve.');
  };
  const review=$('#reviewSend');
  if(!review)return;
  if(stage!=='ready'){
    review.textContent={loading:'Check account',connect:'Connect wallet',network:'Switch network',create:'Create account'}[stage]||'Connect wallet';
    review.onclick=()=>openOnboardingModal();
    return;
  }
  review.textContent='Review send';
  review.onclick=()=>{
    const to=($('#toInput')?.value||sendState.to||'').trim();
    const amt=$('#amtInput')?.value||sendState.amt||'';
    const a=parseFloat(String(amt).replace(/[^0-9.]/g,''))||0;
    const wrap=$('#toWrap'),toErr=$('#toErr'),amtErr=$('#amtErr');
    const badTo=!isLiveAddr(to);
    try{if(badTo)wrap?.classList.add('bad');else wrap?.classList.remove('bad');}catch{}
    if(toErr){toErr.textContent=badTo?'Enter a valid wallet address.':'';try{if(badTo)toErr.classList.add('show');else toErr.classList.remove('show');}catch{}}
    if(!(a>0)){showTradeErr(amtErr,'Enter an amount.');if(badTo)return;return;}
    showTradeErr(amtErr,'');
    if(badTo)return;
    return openPreview({kind:'send',title:'Review send',to});
  };
}
function bindLiveBatchActions(){
  if(route!=='batch')return;
  const review=$('#reviewBatch');
  if(!review)return;
  const stage=uiStage();
  if(stage!=='ready'){
    review.textContent={loading:'Check account',connect:'Connect wallet',network:'Switch network',create:'Create account'}[stage]||'Connect wallet';
    review.onclick=()=>openOnboardingModal();
    return;
  }
  review.textContent='Review batch';
  review.onclick=()=>{
    const err=$('#batchErr');
    const rows=Array.isArray(batchRows)?batchRows:[];
    const bad=rows.findIndex(r=>!isLiveAddr(r.to)||!((parseFloat(r.amt)||0)>0));
    if(bad>=0){showTradeErr(err,'Recipient '+(bad+1)+' needs a valid address and an amount.');return;}
    showTradeErr(err,'');
    return openPreview({kind:'batch',title:'Review batch send',recipients:rows.map(r=>({...r}))});
  };
}
function scheduleLiveSwapQuote(){
  if(route!=='swap')return;
  const trade=liveSwapTrade();
  if(trade){syncLiveSwapAmount(trade);updateSwapReviewBalance(trade);}
  clearTimeout(liveSwapQuoteTimer);
  if(trade){
    const req=liveSwapQuoteRequest();
    const amt=parseFloat(String(swapState?.amt||'').replace(/[^0-9.]/g,''))||0;
    if(trade.__qsPaintedQuote!==req&&trade.__qsPendingQuote!==req&&amt>0&&swapState?.from&&swapState?.to&&swapState.from!==swapState.to){
      paintLiveSwapQuoteUi(trade,'quoting');
    }
  }
  liveSwapQuoteTimer=setTimeout(()=>{liveSwapQuoteTimer=0;void fetchLiveSwapQuote();},LIVE_SWAP_QUOTE_MS);
}
async function fetchLiveSwapQuote(){
  const trade=liveSwapTrade();
  if(!trade||route!=='swap')return;
  syncLiveSwapAmount(trade);
  const req=liveSwapQuoteRequest();
  if(trade.__qsPaintedQuote===req)return;
  if(trade.__qsPendingQuote===req)return;
  const seq=++liveSwapQuoteSeq;
  trade.__qsPendingQuote=req;
  const amt=parseFloat(String(swapState?.amt||'').replace(/[^0-9.]/g,''))||0;
  const from=swapState?.from,to=swapState?.to;
  if(swapState?.slippageInvalid){paintLiveSwapQuoteUi(trade,'error','Choose slippage from 0.1% to 10%.');trade.__qsPendingQuote='';return;}
  if(!from||!to||from===to||!(amt>0)){
    paintLiveSwapQuoteUi(trade,'idle');
    trade.__qsPaintedQuote=req;
    trade.__qsPendingQuote='';
    return;
  }
  if(uiStage()!=='ready'){
    paintLiveSwapQuoteUi(trade,'error',({loading:'Account is still loading.',connect:'Connect wallet to quote.',network:'Switch to QMS Testnet to quote.',create:'Create your smart account to quote.'}[uiStage()]||'Connect to quote.'));
    trade.__qsPaintedQuote=req;
    trade.__qsPendingQuote='';
    return;
  }
  const quoteFn=getBridge()?.actions.quoteSwap;
  if(typeof quoteFn!=='function'){
    paintLiveSwapQuoteUi(trade,'error','Live quotes are unavailable in this session.');
    trade.__qsPaintedQuote=req;
    trade.__qsPendingQuote='';
    return;
  }
  paintLiveSwapQuoteUi(trade,'quoting');
  try{
    const quote=await quoteFn({fromSym:from,toSym:to,amountStr:String(swapState.amt),slippageBps:Number(swapState.slippageBps??100)});
    if(seq!==liveSwapQuoteSeq||liveSwapQuoteRequest()!==req)return;
    if(!quote){
      paintLiveSwapQuoteUi(trade,'error','Choose two different assets.');
    }else{
      paintLiveSwapQuoteUi(trade,'ok',quote);
    }
    trade.__qsPaintedQuote=req;
  }catch(e){
    if(seq!==liveSwapQuoteSeq||liveSwapQuoteRequest()!==req)return;
    paintLiveSwapQuoteUi(trade,'error',liveError(e));
    trade.__qsPaintedQuote=req;
  }finally{
    if(trade.__qsPendingQuote===req)trade.__qsPendingQuote='';
  }
}
try{
  if(typeof AFTER==='object'&&AFTER){
    if(typeof AFTER.swap==='function'&&!AFTER.swap.__qsLiveQuote){
      const protoSwap=AFTER.swap;
      AFTER.swap=function(){
        protoSwap.apply(this,arguments);
        bindLiveSwapActions(liveSwapTrade());
      };
      AFTER.swap.__qsLiveQuote=true;
    }
    if(typeof AFTER.send==='function'&&!AFTER.send.__qsLiveActions){
      const protoSend=AFTER.send;
      AFTER.send=function(){
        protoSend.apply(this,arguments);
        bindLiveSendActions();
      };
      AFTER.send.__qsLiveActions=true;
    }
    if(typeof AFTER.batch==='function'&&!AFTER.batch.__qsLiveActions){
      const protoBatch=AFTER.batch;
      AFTER.batch=function(){
        protoBatch.apply(this,arguments);
        bindLiveBatchActions();
      };
      AFTER.batch.__qsLiveActions=true;
    }
  }
}catch{}
function bindLiveSettingsTabs(){
  const tabs=$$('.settings-tabs [data-stab]');
  tabs.forEach((button,index)=>{
    const active=button.dataset.stab===demoSettingsTab;
    button.classList.toggle('on',active);
    button.setAttribute('aria-selected',String(active));
    button.tabIndex=active?0:-1;
    if(button.dataset.stab==='demo')button.textContent='About';
    button.onclick=()=>{
      if(!['wallet','security','demo'].includes(button.dataset.stab))return;
      demoSettingsTab=button.dataset.stab;
      go('settings');
      $('.settings-tabs [data-stab="'+demoSettingsTab+'"]').focus();
    };
    button.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
      e.preventDefault();
      const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
      tabs[next].click();
    };
  });
}
let mlDsaRecoveryRead=null;
function bindMlDsaRecovery(stage){
  const root=$('#qsOwnerRecovery');if(!root)return;
  const scope=securityScope(),mode=current()?.activeValidator;
  const key=scope+':'+mode+':'+String(current()?.lastTxHash||'');
  const paint=()=>{
    if($('#qsOwnerRecovery')!==root||scope!==securityScope()||mode!==current()?.activeValidator)return;
    const record=mlDsaRecoveryRead;
    const ready=record?.key===key&&typeof record.enabled==='boolean';
    root.innerHTML='<div class="qs-recovery-row"><span id="qsRecoveryLabel">Allow wallet to recover this key after 24 hours</span><button type="button" id="qsRecoveryToggle" role="switch" aria-labelledby="qsRecoveryLabel" aria-describedby="qsRecoveryWarning" aria-checked="'+(ready&&record.enabled?'true':'false')+'" '+(!ready||stage!=='ready'?'disabled':'')+'>'+(ready?record.enabled?'On':'Off':'Checking')+'</button></div><p id="qsRecoveryWarning">Turning this off is the strongest setting. If you lose your ML-DSA key and backup, nobody can recover it.</p>'+(record?.error?'<p role="status">'+esc(record.error)+'</p><button class="btn ghost" id="qsRetryRecovery">Retry</button>':'');
    $('#qsRecoveryToggle').disabled=!ready||stage!=='ready';
    $('#qsRecoveryToggle').setAttribute('aria-checked',ready&&record.enabled?'true':'false');
    if(ready)$('#qsRecoveryToggle').onclick=()=>{
      if(scope!==securityScope()||mode!==current()?.activeValidator){toast('Your wallet changed. Review this setting again.');return;}
      const enabled=!record.enabled;
      confirmSecurity(enabled?'Enable wallet recovery?':'Disable wallet recovery?',enabled?'Your current signing protection must approve this. Your owner wallet will then be able to propose a new key after 24 hours.':'This is the strongest setting. If you lose your ML-DSA key and backup, nobody can recover it. Any pending key recovery will be cancelled. Your current signing protection must approve this.','setMlDsaOwnerRecovery',[enabled,record.validator,scope],enabled?'Enable recovery':'Disable recovery');
    };
    if($('#qsRetryRecovery'))$('#qsRetryRecovery').onclick=()=>{mlDsaRecoveryRead=null;bindMlDsaRecovery(stage);};
  };
  if(mlDsaRecoveryRead?.key!==key||Date.now()-mlDsaRecoveryRead.at>15000){
    const record={key,at:Date.now()};mlDsaRecoveryRead=record;
    record.job=Promise.resolve().then(()=>{
      if(!getBridge()?.actions.loadMlDsaOwnerRecovery)throw Error('Recovery setting unavailable.');
      return getBridge().actions.loadMlDsaOwnerRecovery(scope);
    }).then(result=>{
      if(typeof result?.enabled!=='boolean'||!result.validator)throw Error('Recovery setting unavailable.');
      Object.assign(record,result);
    }).catch(error=>{record.error=liveError(error);});
  }
  paint();mlDsaRecoveryRead.job?.then(paint);
}
function bindSwitchSpendingKeys(scope){
  const root=$('#qsSwitchKeys'),confirm=$('#qsSecurityConfirm');if(!root||!confirm)return;
  let page=0,rows=[],busy=false,error='',checked=false;
  const revoked=new Set();
  const valid=()=>$('#qsSwitchKeys')===root&&scope===securityScope();
  const paint=()=>{
    if(!valid())return;
    confirm.disabled=busy||!checked||!!error||rows.some(row=>row.readError);
    root.innerHTML='<h3>Spending keys stay active</h3><p>Switching protection does not remove spending keys. Revoke any you no longer need.</p>'+(busy&&checked?'<p role="status">Approve revocation with your current protection.</p>':'')+(!checked?'<p role="status">Checking spending keys...</p>':rows.length?rows.slice(page*3,page*3+3).map((row,i)=>'<div class="qs-spending-reminder-row"><span class="mono" title="'+esc(row.keyAddress)+'">'+esc(shortAddr(row.keyAddress))+'<small>'+esc(row.status)+'</small></span><button type="button" class="btn ghost" id="qsSwitchRevoke'+i+'" '+(busy?'disabled':'')+'>Revoke</button></div>').join(''):'<p>No active spending keys.</p>')+(rows.length>3?'<div class="qs-recovery-row"><button class="btn ghost" id="qsKeysPrev" '+(page===0||busy?'disabled':'')+'>Previous</button><small>Page '+(page+1)+' of '+Math.ceil(rows.length/3)+'</small><button class="btn ghost" id="qsKeysNext" '+((page+1)*3>=rows.length||busy?'disabled':'')+'>Next</button></div>':'')+(error?'<p role="alert">'+esc(error)+'</p>':'')+'<button type="button" class="btn ghost" id="qsSwitchKeysRefresh" '+(busy?'disabled':'')+'>Refresh keys</button>';
    rows.slice(page*3,page*3+3).forEach((row,i)=>{
      $('#qsSwitchRevoke'+i).onclick=async()=>{
        if(!valid()||busy)return;busy=true;error='';paint();
        try{
          const result=await getBridge().actions.revokeSessionKey(row.keyAddress,scope);
          if(!result?.txHash)throw Error('No confirmed receipt. Check Activity before retrying.');
          revoked.add(row.keyAddress.toLowerCase());
          rows=rows.filter(key=>!revoked.has(key.keyAddress.toLowerCase()));
          page=Math.min(page,Math.max(0,Math.ceil(rows.length/3)-1));
        }catch(e){error=liveError(e);}finally{busy=false;paint();}
      };
    });
    if($('#qsKeysPrev'))$('#qsKeysPrev').onclick=()=>{page--;paint();};
    if($('#qsKeysNext'))$('#qsKeysNext').onclick=()=>{page++;paint();};
    $('#qsSwitchKeysRefresh').onclick=load;
  };
  const load=async()=>{
    if(!valid()||busy)return;busy=true;checked=false;error='';paint();
    try{
      if(!getBridge()?.actions.loadSwitchSpendingKeys)throw Error('Spending keys could not be checked. Retry before switching.');
      const snapshot=await getBridge().actions.loadSwitchSpendingKeys(scope);
      if(!snapshot||!Array.isArray(snapshot.keys))throw Error('Spending keys could not be checked. Retry before switching.');
      const model=helpers().spendingKeysView({...current(),sessionKeysSupported:snapshot.supported,sessionKeys:snapshot.keys});
      rows=model.rows.filter(key=>!revoked.has(key.keyAddress.toLowerCase()));page=0;checked=true;
      if(rows.some(key=>key.readError))error='Some spending keys could not be verified. Refresh to retry.';
    }catch(e){error=liveError(e);}finally{busy=false;paint();}
  };
  load();
}
function paintSigningProtectionState(s,stage,cards){
  const reusable=['mldsa','hybrid-mldsa'].includes(s?.activeValidator);
  const unknown=s?.accountGenerationLoading===true||s?.validatorLoading===true;
  const pq=!!s?.isPq||['pq','hybrid'].includes(s?.activeValidator),loading=unknown||s?.keyDataLoading===true||(pq&&(s?.signaturesLeft==null||!Number.isFinite(Number(s.signaturesLeft))));
  const hero=$('.sec-hero'),meter=$('.sh-meter'),count=s?.keysPerBatch||(!unknown?keyBatchSize(s):null);
  if(hero){const title=$('.fv',hero),copy=$('.fs',hero),heading=$('.fk',hero);if(title)title.textContent=unknown?'Checking protection':s?.validatorLabel||'Signing protection';if(copy)copy.textContent=unknown?'Reading your account and protection from QMS Testnet.':reusable?'Reusable post-quantum signing. Protection switches take 24 hours.':pq?'Each signature uses one key. Save a current backup and refresh before the last key.':'Your owner wallet signs. Protection switches take 24 hours.';if(heading)heading.innerHTML=emojiBadge(unknown?'info':reusable?s.activeValidator:s?.activeValidator==='hybrid'?'hybrid':pq?'pq':'ecdsa','qs-emoji-small')+'<span>Signing protection</span>';}
  if(meter){
    if(unknown||pq){meter.innerHTML='<div class="sh-num'+(loading?' qs-key-count-loading':'')+'"><b>'+(loading?'Syncing keys':esc(String(s?.signaturesLeft??0)))+'</b><span>'+(unknown?'Checking account generation':loading?'Reading your signing keys':'of '+count+' left')+'</span></div><div class="leaves'+(loading?' qs-leaves-loading':'')+'">'+Array.from({length:count||8},(_,i)=>'<i class="'+(!loading&&i<Number(s?.signaturesLeft)?'on':'')+'"></i>').join('')+'</div><button class="fbtn" id="reseedBtn" '+(loading||stage!=='ready'?'disabled':'')+'>Refresh signing keys</button>';}
    else if(['mldsa','hybrid-mldsa'].includes(s?.activeValidator)) {
      meter.innerHTML='<p class="qs-keys-guide">Your ML-DSA key is reusable. Messages and transactions do not consume one-time keys.</p>'+actionButton('qsRotateMlDsa','Rotate ML-DSA key',false)+'<div id="qsOwnerRecovery" class="qs-owner-recovery"></div>';
      bindMlDsaRecovery(stage);
      $('#qsRotateMlDsa').disabled=stage!=='ready';
      $('#qsRotateMlDsa').onclick=()=>confirmSecurity('Rotate your ML-DSA key','Save the new encrypted backup first. Your current protection authorizes this rotation. Older keys stop signing after confirmation. The account pays the one-time public-key storage cost.','rotateMlDsaKey',[],'Prepare new key');
    }
    else meter.innerHTML='<p class="qs-keys-guide">ECDSA uses your owner wallet. One-time keys are used by W-OTS+ and Hybrid.</p>';
  }
  const keysCard=cards[1];if(keysCard){const kind=unknown?'loading':reusable?'mldsa':pq?'pq':'ecdsa';if(keysCard.dataset?.qsKeyKind!==kind||!keysCard.querySelector?.('#qsHowKeys')){
    keysCard.innerHTML='<div class="h-row"><h3>How your keys work</h3><span class="tag n">'+(unknown?'Checking protection':reusable?'ML-DSA-44':pq?count+' keys per batch':'ECDSA')+'</span></div><div class="sec-how" id="qsHowKeys"><p>'+(unknown?'Your protection and signing keys are loading.':reusable?'Your ML-DSA-44 key can sign repeatedly. Keep its encrypted backup. Rotate it using your current protection. Wallet recovery is optional and requires a 24-hour delay when enabled.':pq?'Each send, swap or batch uses one signing key. Refresh before your last key and save an encrypted backup.':'ECDSA does not consume one-time keys. Your owner wallet signs. W-OTS+ and Hybrid add one-time signing keys.')+'</p></div>';if(keysCard.dataset)keysCard.dataset.qsKeyKind=kind;
  }}
}
let homePortfolioRefresh=null;
let homePriceChangeJob=null;
function cancelHomePriceChange(){homePriceChangeJob?.controller.abort();homePriceChangeJob=null;}
function bindHomePriceChange(force=false){
 const line=$('#qsPortfolio24h');if(!line)return;
 const state=current(),scope=securityScope(state),tokens=Object.values(state?.tokens||{});
 if(!state?.isConnected||!state?.isAccountDeployed){cancelHomePriceChange();line.hidden=true;return;}
 line.hidden=false;
 const paint=(text,tone='neutral')=>{line.textContent=text;line.dataset.tone=tone;line.title='Price movement of your current holdings over 24 hours. Excludes deposits and withdrawals. QMS Testnet estimates.';};
 if(state.tokenError){cancelHomePriceChange();paint('24h price change unavailable');return;}
 if(state.tokenBalancesLoading){
  if(homePriceChangeJob?.scope!==scope)cancelHomePriceChange();
  paint(homePriceChangeJob?.text||'Loading 24h price change…',homePriceChangeJob?.tone);return;
 }
 const key=scope+JSON.stringify(tokens.map(t=>[t.address,t.balanceWei?.toString(),t.balanceExact,t.price]));
 if(!force&&homePriceChangeJob?.key===key&&Date.now()-homePriceChangeJob.at<60000){paint(homePriceChangeJob.text||'Loading 24h price change…',homePriceChangeJob.tone);return;}
 cancelHomePriceChange();
 const action=getBridge()?.actions.loadPortfolio24h;
 if(typeof action!=='function'){paint('24h price change unavailable');return;}
 const job={key,scope,at:Date.now(),controller:new AbortController()};homePriceChangeJob=job;
 paint('Loading 24h price change…');
 const valid=()=>homePriceChangeJob===job&&route==='home'&&securityScope(current())===scope;
 const timer=setTimeout(()=>{if(!valid())return;job.controller.abort();job.text='24h price change unavailable';paint(job.text);},25000);
 Promise.resolve().then(()=>action({signal:job.controller.signal})).then(result=>{
  if(!valid()||job.controller.signal.aborted)return;
  if(!Number.isFinite(result?.absolute)||!Number.isFinite(result?.percent))throw Error('Missing 24h prices');
  const value=result.absolute,pct=result.percent,sign=value>0?'+':value<0?'−':'',pctSign=pct>0?'+':pct<0?'−':'';
  const amount=Math.abs(value)>0&&Math.abs(value)<.01?'<$0.01':'$'+Math.abs(value).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const percent=Math.abs(pct)>0&&Math.abs(pct)<.01?'<0.01':Math.abs(pct).toFixed(2);
  job.text=sign+amount+' ('+pctSign+percent+'%) · 24h';job.tone=value>0?'gain':value<0?'loss':'neutral';paint(job.text,job.tone);
 }).catch(()=>{if(valid()){job.text='24h price change unavailable';job.tone='neutral';paint(job.text);}}).finally(()=>clearTimeout(timer));
}
function bindHomePortfolio(){
 const button=$('#qsRefreshPortfolio'),note=$('#qsPortfolioEstimate');if(!button)return;
 const state=current(),scope=securityScope(state),tokens=Object.values(state?.tokens||{});
 const ownerLine=$('.portfolio-change');if(ownerLine)ownerLine.hidden=!state?.isConnected;
 if(homePortfolioRefresh&&homePortfolioRefresh.scope!==scope)homePortfolioRefresh=null;
 // Background polling updates balances silently; only an explicit refresh owns this spinner.
 const busy=!!homePortfolioRefresh;
 button.disabled=busy||!state?.isConnected||!state?.isAccountDeployed;
 button.setAttribute?.('aria-busy',String(busy));
 button.setAttribute?.('title',busy?'Refreshing balances and prices':'Refresh balances and prices');
 const missing=tokens.filter(t=>Number(t.bal??t.balanceExact)>0&&!(Number(t.price)>0)).length;
 if(note)note.textContent=homePortfolioRefresh?'Refreshing balances and QWAP prices…':state?.tokenError?'Some balances could not refresh. Try again.':!state?.isConnected?'Connect a wallet to see your asset value.':'USD estimate · QMS Testnet'+(missing?' · '+missing+' unpriced asset'+(missing===1?'':'s'):'');
 button.onclick=async()=>{
   if(button.disabled||homePortfolioRefresh)return;
   const job={scope};homePortfolioRefresh=job;bindHomePortfolio();
   let deadline;
   try{const action=getBridge()?.actions.refreshPortfolio;if(typeof action!=='function')throw Error('Refresh is unavailable in this session.');const result=await Promise.race([action(),new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('Refresh timed out.')),20000);})]);if(homePortfolioRefresh!==job||securityScope(current())!==scope)return;homePortfolioRefresh=null;bindHomePortfolio();if(result?.partial&&note)note.textContent='Partially refreshed · some network reads failed. Try again.';else if(!result?.stale&&note)note.textContent='Updated just now · USD estimate · QMS Testnet';}
   catch(error){if(homePortfolioRefresh===job){homePortfolioRefresh=null;bindHomePortfolio();if(note)note.textContent='Refresh failed. Your last balances are still shown.';}}
   finally{clearTimeout(deadline);}
 };
}
function enhancedLiveView(){
  const s=current(),stage=uiStage(),view=$('#view'),trade=$('#exact-trade-root')?.shadowRoot;
  if(route==='home'){bindHomePortfolio();bindHomePriceChange();}
  paintNoticeBanners();
  bindDappConnect();
  paintSavedContactSuggestions();
  if(route==='home'){
    paintHomeAssetCaption();
    const deposit=$('#addFundsHome');if(deposit)deposit.onclick=()=>openDepositModal();
    paintActivityEmpty($('.recent .act-list')||$('.tokens')?.parentElement?.querySelector('.recent .act-list'),'qsHomeCta',false);
    paintSwapActivityRows(document);
  }
  if(route==='send' && s){
    $('#pasteBtn').onclick=async()=>{try{const value=await navigator.clipboard.readText();$('#toInput').value=value.trim();$('#toInput').dispatchEvent(new Event('input'));toast('Address pasted');}catch{toast('Paste your recipient address into the field.');$('#toInput').focus();}};
    $('#qsSessionKeyWrap')?.remove();
    const native=sendState.sym==='QMS'||sendState.sym===s?.nativeSymbol;
    const pick=helpers().spendingKeysForSend?.(s?.sessionKeys,{isNative:native})||{keys:[],primaryOnly:!native};
    const amt=$('#amtInput');
    if(amt && s?.sessionKeysSupported && (pick.keys.length||pick.primaryOnly)){
      const options=['<option value="">Primary key</option>'].concat(pick.keys.map(k=>'<option value="'+esc(k.keyAddress)+'"'+(sendState.sessionKeyAddress===k.keyAddress?' selected':'')+'>Spending key ('+esc(short(k.keyAddress))+')</option>')).join('');
      const note=pick.primaryOnly?'Spending keys support single native QMS transfers only. Token sends use your primary key.':(sendState.sessionKeyAddress?'This send uses a limited native spending key.':'Use your main security engine, or a temporary spending key.');
      amt.insertAdjacentHTML('afterend','<div class="field" id="qsSessionKeyWrap"><label>Sign with</label><select class="input" id="qsSessionKey" '+(pick.primaryOnly?'disabled':'')+'>'+options+'</select><p class="sub">'+esc(note)+'</p></div>');
      $('#qsSessionKey').value=pick.primaryOnly?'':(sendState.sessionKeyAddress||'');
      $('#qsSessionKey').onchange=()=>{sendState.sessionKeyAddress=$('#qsSessionKey').value||'';};
    }
    bindLiveSendActions();
  }
  if(route==='batch'){$('#batchSum .sub')?.remove();bindLiveBatchActions();}
  if(trade){
    const note=trade.querySelector('.bridge-stage>.note');if(note)note.textContent='Visual preview only · QMS Testnet has no live bridge.';
    if(route==='bridge'){
      const review=trade.querySelector('#reviewBridge');if(review){review.textContent='Preview bridge animation';review.onclick=()=>openPreview({kind:'bridge',from:bridgeState.sym||'QMS',chain:bridgeState.chain||'Base',amtIn:1,amtOut:.999,changes:[]});}
      trade.querySelectorAll('.br-meta div').forEach(e=>{if(e.textContent.includes('Keys after'))e.innerHTML='<small>Signing keys used</small><b>None - preview</b>';else if(e.textContent.includes('Estimated time'))e.innerHTML='<small>Route status</small><b>Visual preview</b>';else if(e.textContent.includes('Bridge fee'))e.innerHTML='<small>Bridge fee</small><b>No live quote</b>';});
    }
    if(route==='swap')bindLiveSwapActions(trade);
  }
  if(route==='activity'){
    paintSwapActivityRows(document);
    const head=$('.page-head');if(head&&!$('#qsSync')){head.insertAdjacentHTML('beforeend',actionButton('qsSync','Sync from chain',false));$('#qsSync').onclick=async()=>{if(!requireFlow())return;const btn=$('#qsSync');btn.disabled=true;btn.textContent='Syncing…';try{await getBridge().actions.syncActivity();toast('Activity synced from QMS Testnet');go('activity');}catch(e){toast(liveError(e));go('activity');}finally{if(btn.isConnected){btn.disabled=false;btn.textContent='Sync from chain';}}};}
    paintActivityEmpty($('#actList'),'qsActCta',true);
    $$('#filters button').forEach(b=>{const prev=b.onclick;b.onclick=function(ev){prev?.call(this,ev);paintActivityEmpty($('#actList'),'qsActCta',true);};});
  }
  $('#acctBtn')?.setAttribute('title','Manage wallet connection');
  $('#acctBtn')?.setAttribute('aria-label',s?.isConnected?'Manage wallet connection':'Connect owner wallet');
  $('#addFundsHome')?.setAttribute('aria-label','Deposit QMS from connected wallet');
  $('.wc-pink')?.setAttribute('title','Manage owner wallet');
  if(route==='security'){
    const cards=$$('.two > section'),card=cards[0];
    const setup=helpers().securitySetupState?.(stage,s);
    const engines=helpers().securityEngines||[];
    paintSigningProtectionState(s,stage,cards);
    if(card){
      if(setup){
        card.innerHTML='<div class="h-row"><h3>Signing protection</h3><span class="tag n">Setup needed</span></div><p class="sub">'+esc(setup.body)+'</p>'+
          engines.map(engine=>securityOptionRow(engine,true)).join('')+
          '<div class="m-actions">'+(setup.cta?actionButton('qsSecuritySetup',setup.cta):'')+'</div>';
        if($('#qsSecuritySetup'))$('#qsSecuritySetup').onclick=()=>stage==='loading'?retryAccountLookup($('#qsSecuritySetup')):openOnboardingModal();
      } else {
        card.innerHTML='<div class="h-row"><h3>Signing protection</h3><span class="tag p">'+esc(s?.isAccountDeployed?s?.validatorLabel:'Not configured')+'</span></div><p class="sub">Your address stays the same. Changes use a 24-hour timelock.</p>'+
          engines.map(engine=>securityOptionRow(engine,false)).join('');
        engines.forEach(engine=>{const button=$('#qsChooseEngine_'+engine.id);if(button)button.onclick=()=>requestSecuritySwitch(engine.id);});
        if(securityPrefill){
          const pre=securityPrefill;securityPrefill='';
          const btn=card.querySelector('[data-real-engine="'+pre+'"]');
          if(btn)btn.click();
        }
        if(s?.pendingValidatorSwitch){const p=s?.pendingValidatorSwitch,when=Number(p.executeAfter)*1000,ready=Date.now()>=when;
          card.insertAdjacentHTML('beforeend','<div class="qs-onb-card">'+emojiBadge('timelock')+'<small>Pending · '+esc(pendingProtectionLabel(p))+'</small><b>'+(ready?'Ready to activate':'Available '+esc(new Date(when).toLocaleString()))+'</b><p class="sub">Your current protection is still active.</p>'+actionButton('qsActivate','Activate switch')+actionButton('qsCancelSwitch','Cancel switch',false)+'</div>');
          $('#qsActivate').disabled=!ready;$('#qsActivate').onclick=()=>confirmSecurity('Activate protection switch','Activate your selected protection. Your token balances stay the same; the account pays network gas.','executePendingSwitch',[],'Activate');
          $('#qsCancelSwitch').onclick=()=>confirmSecurity('Cancel protection switch','Keep your current protection and cancel the pending proposal. Network gas is additional.','cancelPendingSwitch',[],'Cancel proposal');
        }
      }
    }
    if(s?.protocolVersion===3&&s?.v2AccountAddress&&stage==='ready'&&!$('#qsOpenV2')){
      card?.insertAdjacentHTML('beforeend','<div class="qs-onb-card"><h4>Your v2 account</h4><p class="sub">Send remaining tokens or manage its pending protection switch. Both account addresses stay separate.</p>'+actionButton('qsOpenV2','Open v2 account',false)+'</div>');
      $('#qsOpenV2')?.addEventListener('click',()=>flowAction($('#qsOpenV2'),()=>getBridge().actions.selectAccountGeneration(2),()=>{closeModal();go('security');}));
    }
    if(s?.protocolVersion===2&&!s?.accountGenerationLoading&&stage==='ready'&&!$('#qsMoveV3')){
      card?.insertAdjacentHTML('beforeend','<div class="qs-onb-card qs-v3-card"><span class="tag n">Available upgrade</span><h4>Move to v3</h4><p class="sub">64 one-time keys per batch, separate message and transaction signatures, and protection from day one. Your v2 account keeps working. Nothing moves automatically.</p>'+actionButton('qsMoveV3','Review upgrade',false)+'</div>');
      if(s?.v3AccountAddress){$('#qsMoveV3').textContent='Open existing v3 account';$('#qsMoveV3').onclick=()=>flowAction($('#qsMoveV3'),()=>getBridge().actions.selectAccountGeneration(3),()=>{closeModal();go('security');});}else $('#qsMoveV3')?.addEventListener('click',openV3Upgrade);
    }
    engines.forEach(engine=>{const button=$('#qsEngineDetails_'+engine.id);if(button)button.onclick=()=>openSecurityDetails(engine.id);});
    const reseed=$('#reseedBtn');if(reseed){const usesKeys=!!s?.isPq||['pq','hybrid'].includes(s?.activeValidator);const loadingKeys=s?.keyDataLoading||s?.accountGenerationLoading||s?.validatorLoading;reseed.hidden=false;reseed.style.display='';reseed.disabled=stage!=='ready'||!usesKeys||!!loadingKeys;reseed.textContent=usesKeys||loadingKeys?'Refresh signing keys':'Available with W-OTS+';reseed.onclick=openRefreshSigningKeys;}
    const backup=cards[2];if(backup){
      if(setup){
        backup.innerHTML='<div class="h-row"><h3 class="qs-badged-heading">'+emojiBadge('backup')+'<span>Encrypted backup</span></h3><span class="tag n">Setup needed</span></div><p class="sub">'+esc(setup.body)+'</p><div class="m-actions">'+(setup.cta?actionButton('qsSecurityBackupSetup',setup.cta):'')+actionButton('qsRestoreBackup','I have a backup',false)+'</div>';
        if($('#qsSecurityBackupSetup'))$('#qsSecurityBackupSetup').onclick=()=>stage==='loading'?retryAccountLookup($('#qsSecurityBackupSetup')):openOnboardingModal();
        $('#qsRestoreBackup').onclick=()=>openOnboardingModal('restore');
      } else {
        backup.innerHTML='<div class="h-row"><h3 class="qs-badged-heading">'+emojiBadge('backup')+'<span>Encrypted backup</span></h3><span class="tag n">'+(s?.hasLocalEncryptedWots?'Vault on this browser':'No local vault')+'</span></div><p class="sub">Keep the backup file and its passphrase separately. A local vault alone is not an external backup.</p><div class="m-actions">'+actionButton('qsBackup','Download backup')+actionButton('qsRestoreBackup','Restore backup',false)+'</div>';$('#qsBackup').onclick=()=>backupAction('downloadBackup');$('#qsRestoreBackup').onclick=()=>openOnboardingModal('restore');
      }
    }
    // Remove prototype-only revoke controls; they must never claim a real approval was revoked.
    paintSecurityTools(cards,stage,s);
    if(s?.pendingUserOp){
      const host=card||$('#view .two')||view;
      if(host&&!$('#qsPendingOpCard'))host.insertAdjacentHTML('beforeend','<div class="qs-onb-card" id="qsPendingOpCard"><b>Pending transaction</b><p class="sub">Resend the same signed operation, or abandon its local record. Abandoning does not cancel an operation already submitted on-chain.</p>'+actionButton('qsResend','Resend same operation')+actionButton('qsAbandon','Abandon local record',false)+'</div>');
      if($('#qsResend'))$('#qsResend').onclick=()=>confirmSecurity('Resend pending transaction','Resend the same signed operation. Check Activity first to avoid submitting an already confirmed operation.','resendPending',[],'Resend');
      if($('#qsAbandon'))$('#qsAbandon').onclick=()=>confirmSecurity('Abandon local record','This clears the local pending record. It cannot cancel an operation held by a node, and its signing leaf stays spent.','abandonPending',[],'Abandon record');
    }
  }
  if(route==='settings'){
    const content=$('#settingsContent');if(!content)return;
    bindLiveSettingsTabs();
    if(demoSettingsTab==='wallet'){
      content.innerHTML='<section class="sheet pad"><h3>Wallet</h3><div class="sec-row"><div class="t"><b>Saved contacts</b><small>Add, rename or delete saved recipients</small></div><button type="button" class="link" id="qsSettingsContacts" aria-label="Open saved contacts">Open</button></div><div class="sec-row"><div class="t"><b>Custom tokens</b><small>Add or remove ERC-20s for this account</small></div><button type="button" class="link" id="qsSettingsTokens" aria-label="Manage custom tokens">Manage</button></div><div class="sec-row"><div class="t"><b>Gas & Paymaster</b><small id="qsSettingsGasStatus">'+(s?.isPaymasterSponsored?'Allowlisted · '+(s?.sponsorSendsEnabled===false?'preference off':'on'):'Paid from the smart account')+'</small><small id="qsSettingsGasDeposit"></small></div><button type="button" class="link" id="qsSettingsPaymaster" aria-label="Manage gas and paymaster">Paymaster</button></div><div class="sec-row"><div class="t"><b>Previous versions</b><small>'+(s?.needsMigration?'Funds waiting on a retired account':'No leftover previous-generation funds')+'</small></div><button type="button" class="link" id="qsSettingsMigrate" aria-label="View previous account funds">'+(s?.needsMigration?'Move funds':'View')+'</button></div><div class="sec-row"><div class="t"><b>Balance preview</b><small>Always shown before a transfer or swap</small></div><span class="tag p">Always on</span></div><div class="sec-row"><div class="t"><b>Connection</b><small>'+esc(s?.isConnected?short(s?.address):'Not connected')+'</small></div><button type="button" class="link" id="qsSettingsAccount" aria-label="Manage wallet connection">Manage</button></div></section><section class="sheet pad qs-settings-network"><h3>Network</h3><p class="sub">QMS Testnet · 19480. Test tokens have no monetary value. Prices, when available, are indicative.</p><p class="sub">Cross-network bridging is coming soon. Send and swap on QMS Testnet in the meantime.</p></section>';
      content.insertAdjacentHTML('beforeend','<section class="sheet pad qs-dapp-settings"><h3>Connected dApps</h3><p class="sub">Connect your smart account using a WalletConnect link. Every transaction and message needs your approval.</p><button type="button" class="btn ghost" id="qsSettingsDapps">Manage dApps</button></section>');
      $('#qsSettingsDapps').onclick=openDappConnect;
      $('#qsSettingsContacts').onclick=openContacts;$('#qsSettingsAccount').onclick=()=>openOnboardingModal();
      $('#qsSettingsTokens').onclick=openCustomTokens;$('#qsSettingsPaymaster').onclick=openPaymaster;$('#qsSettingsMigrate').onclick=()=>openMigrateFunds();
    }else if(demoSettingsTab==='security'){
      const setup=helpers().securitySetupState?.(stage,s);
      if(setup){
        content.innerHTML='<section class="sheet pad"><h3>Vault & backup</h3><p class="sub">'+esc(setup.body)+'</p><div class="m-actions">'+actionButton('qsSettingsSetup',setup.cta)+actionButton('qsSettingsRestore','I have a backup',false)+'</div></section>';
        $('#qsSettingsSetup').onclick=()=>openOnboardingModal();$('#qsSettingsRestore').onclick=()=>openOnboardingModal('restore');
      } else {
        content.innerHTML='<section class="sheet pad"><h3>Vault & backup</h3><p class="sub">Your encrypted signing seeds stay on this device. Keep an external backup for a new browser or device.</p><div class="sec-row"><div class="t"><b>Encrypted backup</b><small>Includes spent one-time keys</small></div><button type="button" class="link" id="qsSettingsBackup" aria-label="Download encrypted backup">Download</button></div><div class="sec-row"><div class="t"><b>Restore keys</b><small>Use a matching encrypted backup</small></div><button type="button" class="link" id="qsSettingsRestore" aria-label="Restore signing keys">Restore</button></div><div class="sec-row"><div class="t"><b>Vault passphrase</b><small>Update your local vault, then export a fresh backup</small></div><button type="button" class="link" id="qsPassphrase" aria-label="Change vault passphrase">Change</button></div></section><section class="sheet pad"><h3>Device unlock</h3><p class="sub">Add a passkey on a device that supports WebAuthn PRF. Keep your passphrase and backup as a fallback.</p>'+actionButton('qsPasskey','Set up passkey',false)+'</section><section class="sheet pad"><h3>Permissions & recovery</h3><div class="sec-row"><div class="t"><b>Temporary spending keys</b><small>Limited native sends for this tab</small></div><button type="button" class="link" id="qsSettingsSessions" aria-label="Manage temporary spending keys">Manage</button></div><div class="sec-row"><div class="t"><b>Sign a message</b><small>EIP-1271 proof of ownership</small></div><button type="button" class="link" id="qsSettingsSign" aria-label="Sign a message">Sign</button></div><div class="sec-row"><div class="t"><b>Emergency recovery</b><small>'+esc(s?.recoveryState?.configured?'Configured':'Offline PQ recovery leaves')+'</small></div><button type="button" class="link" id="qsSettingsRecovery" aria-label="Open emergency recovery">Open</button></div></section>';
        $('#qsSettingsBackup').onclick=()=>backupAction('downloadBackup');$('#qsSettingsRestore').onclick=()=>openOnboardingModal('restore');$('#qsPassphrase').onclick=()=>backupAction('changePassphrase');$('#qsPasskey').onclick=()=>backupAction('enablePasskey');
        $('#qsSettingsSessions').onclick=openSessionKeys;$('#qsSettingsSign').onclick=openMessageSign;$('#qsSettingsRecovery').onclick=openRecovery;
      }
    }else{
      content.innerHTML='<section class="sheet pad"><h3>QuantumSafe · local wallet</h3><p class="sub">This wallet runs on QMS Testnet. Sends, swaps, and batch transfers use your connected smart account.</p><p class="sub">Never share your vault passphrase or signing seed. QuantumSafe cannot recover a missing encrypted backup for you.</p></section><section class="sheet pad"><h3>Made for your device</h3><p class="sub">Theme preferences stay on this browser. Animations follow your device’s reduced-motion setting.</p></section>';
    }
  }
  if(route==='settings'){paintSettingsGasStatus();if(typeof fitSettings==='function')fitSettings();}
  for(const row of document.querySelectorAll('.act-item[data-activity-index]')){
    const item=activity[Number(row.dataset.activityIndex)],badge=row.querySelector('.activity-confirmed');
    if(!item||!badge)continue;
    const status=item.raw?.success===false?'Reverted':item.raw?.unconfirmed?'Pending':item.txHash?'Confirmed':'Local record';
    badge.title=status;badge.setAttribute('aria-label',status);
    if(status!=='Confirmed'){badge.textContent=status==='Pending'?'...':'!';badge.style.background='var(--pink-soft)';badge.style.color='var(--pink)';}
  }
  // No demo addresses or demo notifications in a live wallet.
  $$('[data-copy]').forEach(b=>b.onclick=async()=>{const value=b.dataset.copy==='1'?s?.smartAccountAddress:b.dataset.copy;if(!value)return openOnboardingModal();try{await navigator.clipboard.writeText(value);toast('Copied');}catch{toast('Copy unavailable. Select the address to copy it.');}});
  const notifications=$('.top [title="Notifications"]');if(notifications)notifications.onclick=openWalletUpdates;
  const network=$('.top .qs-network-chip');if(network)network.onclick=openNetworkDetails;
}
let assetChartController=null;
function assetHistoryLoading(){return '<div class="qs-chart-loading"><div class="qs-chart-guides" aria-hidden="true"><i></i><i></i><i></i></div><span class="qs-chart-loading-label"><i aria-hidden="true"></i>Loading pool history</span></div>';}
inspectAsset=function(sym){
  const token=current()?.tokens?.[sym];if(!token)return;
  assetChartController?.abort();
  const balance=helpers().assetBalanceView(token);
  const usdValue=price=>{const n=Number(balance.exact)*Number(price);return Number.isFinite(n)&&price>0?(n>0&&n<.01?'Less than $0.01':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(n)):Number(balance.exact)===0?'$0.00':'USD estimate unavailable';};
  showFlow('Asset details',
    '<div class="qs-asset-heading">'+tlogo(sym)+'<div><h3>'+esc(token.name||sym)+'</h3><p>QMS Testnet</p></div><span class="tag n">'+esc(sym)+'</span></div>'+
    '<div class="qs-detail-holding"><span class="qs-detail-eyebrow">Your balance</span>'+
    '<button type="button" class="qs-asset-balance" style="--qs-number-length:'+String(balance.display.length)+'" id="qsAssetCopyBalance" title="'+esc(balance.exact+' '+sym)+'" aria-label="Copy exact balance: '+esc(balance.exact+' '+sym)+'"><span>'+esc(balance.display)+'</span><small>'+esc(sym)+'</small></button>'+
    '<p class="qs-asset-valuation"><strong id="qsAssetUsd">'+esc(usdValue(token.price))+'</strong><span>estimated value</span></p></div>'+
    '<section class="qs-asset-market" aria-label="QWAP token price history"><div class="qs-market-toolbar"><span class="qs-detail-eyebrow qs-qwap-market-label"><img src="/brand/qwap.png" width="18" height="18" alt="" draggable="false">Market / QWAP</span><button type="button" class="qs-detail-refresh" id="qsAssetMarketRefresh" aria-label="Refresh asset price and history" title="Refresh price and history"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3A7 7 0 0 0 18 17"/></svg></button></div><div class="qs-market-top"><div><small id="qsAssetMetric">QWAP price</small><strong id="qsAssetPrice"><span class="qs-price-skeleton" aria-label="Loading price"></span></strong><span id="qsAssetChange"></span></div><div class="qs-market-toggle" id="qsAssetMetricToggle" hidden><button type="button" id="qsAssetPriceMode" aria-pressed="true">Price</button><button type="button" id="qsAssetVolumeMode" aria-pressed="false">Volume</button></div></div>'+
    '<p class="qs-market-freshness" id="qsAssetFreshness">'+(token.price>0?'Wallet estimate':'Checking current reserves')+'</p>'+
    '<div class="qs-asset-chart" id="qsAssetChart" role="status" aria-live="polite">'+assetHistoryLoading()+'</div>'+
    '<div class="qs-chart-ranges" role="group" aria-label="Chart range">'+['1H','1D','1W','1M','All'].map(r=>'<button type="button" data-asset-range="'+r+'" aria-pressed="'+String(r==='1D')+'">'+r+'</button>').join('')+'</div>'+
    '<p class="qs-chart-source" id="qsAssetChartSource">Reading QWAP pool events...</p></section><p class="qs-asset-disclaimer"><span aria-hidden="true">&#9675;</span> QMS Testnet &middot; prices are estimates, tokens have no real value.</p>',
    actionButton('qsAssetSend','Send')+actionButton('qsAssetSwap','Swap',false)+actionButton('qsAssetReceive','Receive',false),
    'qs-square-shell qs-asset-square qs-token-detail qs-detail-shell');
  modal.dataset.qsDetailKey='asset:'+sym;
  const chart=$('#qsAssetChart'),viewController=new AbortController(),scope=walletIdentity();assetChartController=viewController;
  let data=null,metric='price',range='1D',activeRequest=null,spotRequest=null,spot=null;
  const isCurrent=()=>!viewController.signal.aborted&&chart.isConnected&&walletIdentity()===scope;
  viewController.signal.addEventListener('abort',()=>{activeRequest?.abort();spotRequest?.abort();},{once:true});
  const formatPrice=value=>helpers().formatChartPrice?helpers().formatChartPrice(value):new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:Math.abs(value)>=1?2:0,maximumFractionDigits:Math.abs(value)>=1?2:6}).format(value);
  const paint=()=>{
    if(!isCurrent()||!data)return;
    const change=helpers().priceChange(data.points),value=$('#qsAssetPrice'),delta=$('#qsAssetChange');
    const latest=spot?.price>0&&Number(spot.asOf)>=Number(data.points.at(-1)?.time||0)?spot.price:change.current;
    const firstPrice=data.points[0]?.price,absolute=latest!=null&&firstPrice>0?latest-firstPrice:change.absolute,percent=firstPrice>0&&latest!=null?(latest/firstPrice-1)*100:change.percent;
    value.textContent=metric==='volume'?formatPrice((data.volumes||[]).reduce((sum,p)=>sum+p.volume,0)):latest!=null?formatPrice(latest):'Unavailable';
    $('#qsAssetMetric').textContent=metric==='volume'?'Selected pool volume':'QWAP price';
    delta.textContent=metric==='volume'?'Real Swap events':absolute==null?'No change data':(absolute>0?'+':absolute<0?'\u2212':'')+formatPrice(Math.abs(absolute))+' ('+(percent>0?'+':'')+Number(percent||0).toFixed(2)+'%)';
    delta.dataset.tone=metric==='volume'||absolute==null||absolute===0?'neutral':absolute>0?'up':'down';
    $('#qsAssetUsd').textContent=usdValue(latest||token.price);
    $('#qsAssetMetricToggle').hidden=!data.volumeAvailable;
    $('#qsAssetPriceMode').setAttribute('aria-pressed',String(metric==='price'));$('#qsAssetVolumeMode').setAttribute('aria-pressed',String(metric==='volume'));
    const color=metric==='volume'?'var(--pink)':change.absolute<0?'var(--red)':'var(--green)';
    if(metric==='volume'){
      const rows=data.volumes,max=Math.max(...rows.map(p=>p.volume),1e-30),w=500/Math.max(rows.length,1);
      chart.innerHTML='<svg viewBox="0 0 520 136" role="img" aria-label="On-chain QWAP pool volume in USD quote units">'+rows.map((p,i)=>'<rect x="'+(10+i*w).toFixed(2)+'" y="'+(126-p.volume/max*112).toFixed(2)+'" width="'+Math.max(2,w-3).toFixed(2)+'" height="'+(p.volume/max*112).toFixed(2)+'" rx="2" fill="var(--pink)" opacity=".65"><title>'+esc(new Date(p.time).toLocaleString()+' \u00b7 '+formatPrice(p.volume))+'</title></rect>').join('')+'</svg>';
    }else{
      const paths=helpers().chartPaths(data.points);
      chart.innerHTML='<svg viewBox="0 0 520 136" role="img" aria-label="'+esc(sym+' QWAP price history in USD quote units')+'"><path d="M0 34H520M0 68H520M0 102H520" stroke="var(--qs-detail-line)" stroke-width="1"/><path d="'+paths.line+'" fill="none" stroke="'+color+'" stroke-width="2.2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>'+(paths.point?'<circle cx="'+paths.point[0]+'" cy="'+paths.point[1]+'" r="3" fill="'+color+'"/>':'')+'</svg>';
    }
    const first=data.points[0],last=data.points.at(-1);if(first&&last)chart.insertAdjacentHTML('beforeend','<div class="qs-chart-times"><span>'+esc(new Date(first.time).toLocaleDateString(undefined,{month:'short',day:'numeric'}))+'</span><span>'+esc(new Date(last.time).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'}))+'</span></div>');
    chart.setAttribute('aria-busy','false');$('#qsAssetChartSource').textContent=(data.sampled?'Sampled on-chain pool history':'On-chain Sync and Swap events')+' \u00b7 QWAP';
  };
  const paintSpot=()=>{if(!isCurrent()||!spot)return;if(data)paint();else{$('#qsAssetPrice').textContent=formatPrice(spot.price);$('#qsAssetUsd').textContent=usdValue(spot.price);}$('#qsAssetFreshness').textContent='Current reserves'+(spot.asOf?' \u00b7 '+new Date(spot.asOf).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'}):'');};
  const loadSpot=async()=>{
    const action=getBridge()?.actions.loadAssetSpot;if(typeof action!=='function')return;
    spotRequest?.abort();const request=new AbortController();spotRequest=request;
    try{const result=await action(sym,{signal:request.signal});if(!isCurrent()||request.signal.aborted||spotRequest!==request||!(result?.price>0))return;spot=result;paintSpot();}
    catch{if(isCurrent()&&!request.signal.aborted&&!spot)$('#qsAssetFreshness').textContent=token.price>0?'Wallet estimate \u00b7 live price unavailable':'Current reserve price unavailable';}
  };
  const load=async selected=>{
    range=selected;metric='price';data=null;activeRequest?.abort();const request=new AbortController();activeRequest=request;
    $$('[data-asset-range]',modal).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.assetRange===range)));
    chart.setAttribute('aria-busy','true');chart.innerHTML=assetHistoryLoading();
    const refresh=$('#qsAssetMarketRefresh');refresh.disabled=true;refresh.setAttribute('aria-busy','true');
    $('#qsAssetPrice').innerHTML=spot?.price>0?esc(formatPrice(spot.price)):token.price>0?esc(formatPrice(token.price)):'<span class="qs-price-skeleton" aria-label="Loading price"></span>';$('#qsAssetChange').textContent='';$('#qsAssetMetricToggle').hidden=true;$('#qsAssetChartSource').textContent='Reading QWAP pool events...';
    try{const result=await getBridge().actions.loadAssetChart(sym,range,{signal:request.signal});if(request.signal.aborted||!isCurrent()||activeRequest!==request)return;data=result;paint();}
    catch(error){if(request.signal.aborted||!isCurrent()||activeRequest!==request)return;chart.setAttribute('aria-busy','false');chart.innerHTML='<div class="qs-chart-empty"><strong>No QWAP price history for this token yet</strong><span>The pool may be new or the network may be busy.</span><button type="button" id="qsAssetHistoryRetry">Retry history <span aria-hidden="true">&#8594;</span></button></div>';$('#qsAssetHistoryRetry').onclick=()=>load(range);$('#qsAssetPrice').textContent=spot?.price>0?formatPrice(spot.price):token.price>0?formatPrice(token.price):'Unavailable';$('#qsAssetChartSource').textContent='Historical data unavailable \u00b7 try another range';}
    finally{if(isCurrent()&&activeRequest===request){refresh.disabled=false;refresh.setAttribute('aria-busy','false');}}
  };
  const close=()=>{viewController.abort();closeModal();};
  $('#qsAssetMarketRefresh').onclick=()=>{loadSpot();load(range);};
  $('#qsAssetCopyBalance').onclick=async()=>{try{await navigator.clipboard.writeText(balance.exact);toast('Exact balance copied');}catch{toast('Copy unavailable. The exact balance is in the tooltip.');}};
  $('#qsAssetSend').onclick=()=>{sendState.sym=sym;close();go('send');};$('#qsAssetSwap').onclick=()=>{swapState.from=sym;if(swapState.to===sym)swapState.to=sym==='QMS'?'USDC':'QMS';close();go('swap');};$('#qsAssetReceive').onclick=()=>{viewController.abort();openReceive();};
  $$('[data-asset-range]',modal).forEach(b=>b.onclick=()=>load(b.dataset.assetRange));
  $('#qsAssetPriceMode').onclick=()=>{metric='price';paint();};$('#qsAssetVolumeMode').onclick=()=>{if(data?.volumeAvailable){metric='volume';paint();}};
  const observer=new MutationObserver(()=>{if(!chart.isConnected||!overlay.classList.contains('open')){viewController.abort();observer.disconnect();}});observer.observe(modal,{childList:true});observer.observe(overlay,{attributes:true,attributeFilter:['class']});
  loadSpot();load('1D');
};

sparkline=function(){return '<span class="qs-live-asset-label">QMS Testnet</span>';};
inspectActivity=function(index){
  const item=activity[index];if(!item)return;
  const raw=item.raw||{};
  const status=raw.success===false?'Reverted':raw.unconfirmed||raw.status==='pending'?'Pending':item.txHash?'Confirmed':'Recorded locally';
  const account=current()?.smartAccountAddress||'';
  const receiptUrl=item.txHash?(getBridge()?.actions.getExplorerTxUrl?.(item.txHash)||('https://testnet.qmsscan.io/tx/'+item.txHash)):'';
  showFlow('Transaction details',
    '<div class="qs-tx-body">'+
      '<div class="qs-receipt-top"><span class="qs-detail-eyebrow">QMS Testnet / Receipt</span><span class="tag n qs-receipt-status" data-status="'+(status==='Confirmed'?'confirmed':status==='Pending'?'pending':status==='Reverted'?'reverted':'local')+'"><span class="qs-receipt-dot" aria-hidden="true"></span>'+esc(status)+'</span></div>'+
      '<div class="qs-receipt-hero">'+(item.val?'<span class="qs-detail-eyebrow">Balance change</span>':'')+'<div class="qs-tx-amount">'+tokenValueIcons(item.val)+esc(item.val||'')+'</div>'+
      (item.val2?'<p class="qs-tx-received pos">'+tokenValueIcons(item.val2)+esc(item.val2)+'</p>':'')+
      '<h3>'+esc(item.title||'Transfer')+'</h3>'+
      '<p class="m-sub">'+esc(item.sub||'QMS Testnet')+'</p></div>'+
      activityBatchDetails(item)+
      '<div class="qs-hash-stack">'+
        hashChip('Smart account',account,'qsCopyTxAcct')+
        hashChip('Receipt',item.txHash,'qsCopyTxHash',receiptUrl)+
        hashChip('UserOp',item.userOpHash,'qsCopyTxUserOp')+
      '</div>'+
      (item.txHash?'':'<p class="m-sub">No on-chain receipt for this record yet.</p>')+
    '</div>',
    (receiptUrl?'<a class="btn ghost" href="'+esc(receiptUrl)+'" target="_blank" rel="noreferrer">QMS Scan</a>':'')+'<button type="button" class="btn primary" data-close>Done</button>',
    'qs-square-shell qs-tx-square qs-detail-shell');
  modal.dataset.qsDetailKey='receipt:'+(item.txHash||item.userOpHash||index);
  bindCopy('qsCopyTxAcct');bindCopy('qsCopyTxHash');bindCopy('qsCopyTxUserOp');
};
window.addEventListener('focus',()=>{if(!overlay.classList.contains('open')&&typeof patchLiveNumbers==='function')patchLiveNumbers();});
let lastLiveIdentity='';
window.addEventListener('qs:bridge-update',()=>{
  paintDiscoveryCard();
  if(pendingOldAccountMove)setTimeout(paintPendingOldAccountMove,0);
  scheduleV3UpgradeNotice();
  const s=current();
  if(overlay.classList.contains('open')&&$('#qsSkCreate')&&refreshSpendingKeyForm)refreshSpendingKeyForm();
  const identity=walletIdentity();
  if(walletOperation?.running&&!walletOperation.hidden&&!operationMatchesCurrent()){walletOperation.hidden=true;finishFlowModal();renderWalletOperation();}
  if(lastLiveIdentity&&lastLiveIdentity!==identity){
    invalidateStaleWork();
    if(!flowBusy&&!connectIntent&&!connectWaiting&&!changingOwner&&overlay.classList.contains('open')){closeModal();toast('Wallet changed. Review details for the current account.');}
  }
  lastLiveIdentity=identity;
  const protectionButton=$('#qsProtectionSwitch');
  if(protectionButton&&overlay.classList.contains('open')){
    const action=helpers().securityProtectionAction?.(s,protectionButton.dataset.engine);
    if(action){protectionButton.disabled=action.disabled;protectionButton.textContent=action.label;}
  }
  if(!flowBusy&&!connectWaiting&&!connectIntent&&!changingOwner&&!overlay.classList.contains('open')&&helpers().shouldShowWelcomeIntro?.(s)){ openOnboardingModal(); }
  if(s?.isAccountDeployed&&s.smartAccountAddress&&connectIntent){connectIntent=false;connectWaiting=false;findingActive=false;go('home');if(overlay.classList.contains('open')&&!flowBusy&&$('#qsFindingRetry'))closeModal();}
  if(connectWaiting&&s?.isConnected){
    connectWaiting=false;
    if(!advanceAfterConnect())openOnboardingModal();
  }else if(connectIntent&&s?.ready&&!s.isConnecting&&!s.isAccountStateLoading){
    openOnboardingModal();
  }
});

function openWalletUpdates(){
  const s=current();
  const pendingTx=!!s?.pendingUserOp;
  const pendingProtection=helpers().securityProtectionAction?.({...s,activeValidator:''},'hybrid')?.label==='Switch pending';
  const historyIcon=emojiBadge('timelock');
  const shieldIcon=emojiBadge('pq');
  const row=(id,label,copy,icon,tone,attention)=>'<button type="button" id="'+id+'" class="qs-update-link"><span class="qs-update-icon '+tone+'">'+icon+'</span><span class="qs-update-copy"><b>'+label+'</b><small>'+copy+'</small>'+(attention?'<span class="qs-update-attention">'+attention+'</span>':'')+'</span><span class="qs-update-arrow" aria-hidden="true">&#8599;</span></button>';
  showFlow('Wallet updates',
    '<div class="qs-update-links">'+
      row('qsUpdatesActivity','Open Activity','Transfers, swaps and transaction receipts.',historyIcon,'qs-update-history',pendingTx?'Transaction pending':'')+
      row('qsUpdatesSecurity','Open Security','Pending operations, signing keys and protection.',shieldIcon,'qs-update-security',pendingProtection?'Protection switch pending':'')+
    '</div>',
    '<button type="button" class="btn primary" data-close>Done</button>',
    'qs-square-shell qs-updates-square');
  $('#qsUpdatesActivity').onclick=()=>{closeModal();go('activity');};
  $('#qsUpdatesSecurity').onclick=()=>{closeModal();go('security');};
}
function openNetworkDetails(){
  showFlow('Network details',
    '<div class="qs-network-identity"><img src="/tokens/qms.png" width="48" height="48" alt=""><div><h3>QMS Testnet</h3><span class="qs-network-status"><i aria-hidden="true"></i>Test network</span></div></div>'+
    '<dl class="qs-network-facts"><div><dt>Chain ID</dt><dd>19480</dd></div><div><dt>Gas token</dt><dd>QMS</dd></div></dl>'+
    '<p class="qs-network-note">Test tokens have no monetary value. Bridge routes are previews.</p>',
    '<button type="button" class="btn primary" data-close>Done</button>',
    'qs-square-shell qs-network-square');
}
function securityStrength(engine){
  return '<span class="qs-strength" role="img" aria-label="Protection level: '+engine.strength+' of 3">'+[1,2,3].map(n=>'<i class="'+(n<=engine.strength?'filled':'')+'"></i>').join('')+'</span>';
}
function securityRating(engine){
  return '<span class="qs-security-rating qs-rating-'+engine.id+'"><span>'+esc(engine.rating)+'</span>'+securityStrength(engine)+'</span>';
}
function pendingProtectionKey(pending){
  const key=String(pending?.targetScheme||pending?.target||'').toLowerCase();
  return ['pq','hybrid','ecdsa'].includes(key)?key:'';
}
function pendingProtectionLabel(pending){
  const key=pendingProtectionKey(pending);
  return key?validatorEngineLabel(key):'protection change';
}
function securityOptionRow(engine,setup){
  const state=helpers().securityProtectionAction?.(current(),engine.id)||{disabled:true,label:'Loading protection'};
  const queued=state.label==='Switch pending';
  const isTarget=queued&&pendingProtectionKey(current()?.pendingValidatorSwitch)===engine.id;
  const status=setup?'<span class="tag n">After setup</span>':current()?.activeValidator===engine.id?'<span class="tag p">Current</span>':'<button type="button" class="link qs-engine-choose'+(queued&&!isTarget?' qs-engine-locked':'')+'" id="qsChooseEngine_'+engine.id+'" data-real-engine="'+engine.id+'" '+(state.disabled?'disabled':'')+' aria-label="'+esc(queued&&!isTarget?'Locked while another protection switch is pending':state.label)+'">'+(queued?(isTarget?'Pending':'Locked'):'Choose')+'</button>';
  return '<div class="sec-row qs-engine-row"><button type="button" class="qs-engine-info" id="qsEngineDetails_'+engine.id+'" aria-haspopup="dialog" aria-label="About '+engine.label+' protection"><span class="qs-engine-heading">'+emojiBadge(engine.id)+'<b>'+engine.label+'</b>'+securityRating(engine)+'</span><small>'+esc(engine.summary)+'</small><span class="qs-engine-more">How it works <span aria-hidden="true">&#8599;</span></span></button>'+status+'</div>';
}
function requestSecuritySwitch(engine){
  const action=helpers().securityProtectionAction?.(current(),engine);
  if(!action||action.disabled){openSecurityDetails(engine);return;}
  confirmSecurity('Switch to '+validatorEngineLabel(engine),'Your current protection remains active for 24 hours. Post-quantum options require an encrypted backup and passphrase. Save the backup before proposing. Return to Security after the wait to activate the switch, or cancel the proposal. Your smart account address stays exactly the same.','switchValidator',[engine],'Prepare & propose');
}
function openSecurityDetails(id){
  const engine=helpers().securityEngines?.find(item=>item.id===id);if(!engine)return;
  const action=helpers().securityProtectionAction?.(current(),id)||{disabled:true,label:'Loading protection'};
  const detail=(label,copy)=>'<div><dt>'+label+'</dt><dd>'+esc(copy)+'</dd></div>';
  showFlow(engine.label+' protection',
    '<div class="qs-protection-intro">'+emojiBadge(id)+'<div class="qs-protection-copy">'+securityRating(engine)+'<p>'+esc(engine.summary)+'</p></div></div>'+
    '<dl class="qs-protection-facts">'+detail('How it signs',engine.signing)+detail('Quantum protection',engine.quantum)+detail('Key & backup needs',engine.backup.replace('16-key',keyBatchSize()+'-key'))+detail('Best for',engine.bestFor)+'</dl>'+
    '<p class="qs-protection-note">'+emojiBadge('timelock','qs-emoji-small')+'<span>Switching takes 24 hours. Your current protection stays active until you activate the change. Your smart account address stays exactly the same.</span></p>'+
    (id==='ecdsa'?'':'<p class="qs-protection-gas">'+emojiBadge('warning','qs-emoji-small')+'<span>Your owner wallet may still be asked to pay network gas.</span></p>'),
    '<button type="button" class="btn ghost" data-close>Close</button>'+actionButton('qsProtectionSwitch',esc(action.label)),
    'qs-square-shell qs-security-square');
  const button=$('#qsProtectionSwitch');button.dataset.engine=id;button.disabled=action.disabled;
  button.onclick=()=>{if(!button.disabled)requestSecuritySwitch(id);};
}
function validatorEngineLabel(engine){return ({pq:'W-OTS+',hybrid:'Hybrid',ecdsa:'ECDSA',mldsa:'ML-DSA (post-quantum)','hybrid-mldsa':'Hybrid ML-DSA + wallet'})[engine]||'Validator';}
function retryAccountLookup(button){
  clearDiscoveryToast();
  if(button){button.disabled=true;button.textContent='Checking account...';}
  try { getBridge().actions.retryAccountLookup(); } catch(e){ if(button){button.disabled=false;button.textContent='Retry';} toast(liveError(e)); }
}

// The prototype's Send and Batch panels share this compact balance preview.
miniRow=function(sym,delta,before,after){return swapPreviewRow(sym,delta,before,after);};
window.qsDisplayAmount=value=>displayReviewAmt(value,6);

function updateSwapReviewBalance(trade){
  const button=tradeSwapEl(trade,'reviewSwap');
  if(!button || uiStage()!=='ready')return '';
  const raw=String(swapState?.amt||'').trim();
  const symbol=swapState?.from;
  const token=current()?.tokens?.[symbol] || (typeof TOKENS==='object'?TOKENS[symbol]:null);
  const check=helpers().swapBalanceError;
  const message=typeof check==='function'?check(raw,token,symbol):'';
  button.disabled=!!message || !(Number(raw)>0) || !!swapState?.slippageInvalid;
  const err=tradeSwapEl(trade,'swapErr');
  if(message){showTradeErr(err,message);if(err?.dataset)err.dataset.balanceError='1';}
  else if(err?.dataset?.balanceError){delete err.dataset.balanceError;showTradeErr(err,'');}
  return message;
}

function tokenUnitsText(value,decimals){
  const neg=value<0n;const digits=(neg?-value:value).toString().padStart(decimals+1,'0');
  const whole=decimals?digits.slice(0,-decimals):digits;
  const fraction=decimals?digits.slice(-decimals).replace(/0+$/,''):'';
  return (neg?'-':'')+whole+(fraction?'.'+fraction:'');
}

function paintDepositProgress(stage,plan,hash,error){
  updateWalletOperation(stage,hash,error,()=>paintDepositProgress(stage,plan,hash,error));
  if(walletOperation?.hidden)return;
  const failed=stage==='error',submitted=!!(hash||walletOperation?.hash);
  const labels={approval:'Approve in your connected wallet',submitted:'Confirming deposit on QMS Testnet',success:'Funds received'};
  showFlow(failed?'Deposit needs attention':submitted?'Depositing QMS':'Confirm deposit in your wallet',
    (failed?'<div class="qs-err-box" role="alert">'+esc(liveError(error))+'</div>':'')+
    flowAssetStrip({sym:'QMS',exactAmount:plan.amount})+
    progressSteps(failed?'error':submitted?'submitted':'approval',labels,submitted?'submitted':'approval')+
    '<p class="m-sub">'+esc(failed?'If you approved it, check your wallet and Activity before trying again.':submitted?'Your deposit is submitted. You can continue using the app while confirmation completes.':'Approve '+displayReviewAmt(plan.amount,6)+' QMS in your connected wallet. You can hide this panel; reject the request in your wallet to stop it before submission.')+'</p><p class="m-sub">Your one-time signing keys are not used.</p>',
    failed?actionButton('qsDepositAgain','Back to deposit')+actionButton('qsDepositActivity','View activity',false):'',
    'qs-square-shell qs-deposit-square');
  if(failed){$('#qsDepositAgain').onclick=()=>openDepositModal();$('#qsDepositActivity').onclick=()=>{closeModal();go('activity');};}
}
function openDepositModal(){
  if(!requireFlow())return;
  const s=current(), identity=walletIdentity(), address=s.smartAccountAddress;
  const balance=s.ownerBalanceWei==null?'Loading balance':displayReviewAmt(tokenUnitsText(BigInt(s.ownerBalanceWei),18),6)+' QMS';
  showFlow('Deposit QMS',
    '<p class="m-sub">Move QMS from your connected wallet to your smart account.</p>'+
    '<div class="qs-deposit-owner">'+ownerChip()+'<small>Wallet balance <b>'+esc(balance)+'</b></small></div>'+
    '<div class="qs-deposit-destination"><small>To your smart account</small><span class="mono">'+esc(shortAddr(address))+'</span>'+copyAddressButton('qsCopyDeposit',address)+'</div>'+
    '<label class="qs-deposit-field" for="qsDepositAmount"><span class="qs-token-field-label">'+officialTlogo('QMS','qs-inline-coin')+'QMS amount</span><input id="qsDepositAmount" class="input" inputmode="decimal" placeholder="0.00" autocomplete="off" aria-describedby="qsDepositError"></label>'+
    '<div class="qs-deposit-chips">'+['0.05','0.1','0.5','Max'].map(a=>'<button type="button" data-deposit-amount="'+a+'">'+a+'</button>').join('')+'</div>'+
    '<div id="qsDepositPreview" class="qs-deposit-preview"><span>Enter an amount to preview your balances.</span></div>'+
    '<p class="qs-deposit-fee">Max leaves 0.0001 QMS for wallet gas. Check the final fee in your wallet.</p>'+
    '<div id="qsDepositError" class="qs-deposit-error" role="status" aria-live="polite"></div>',
    '<button type="button" class="btn ghost" data-close>Cancel</button>'+actionButton('qsDepositSubmit','Deposit QMS'),
    'qs-square-shell qs-deposit-square');
  bindCopy('qsCopyDeposit');
  const input=$('#qsDepositAmount'),button=$('#qsDepositSubmit'),error=$('#qsDepositError'),preview=$('#qsDepositPreview');
  const validate=()=>{
    let plan=null;
    try{
      if(walletIdentity()!==identity)throw Error('Wallet changed. Open Deposit again.');
      plan=helpers().ownerDepositPlan(current(),input.value);
      error.textContent='';input.setAttribute('aria-invalid','false');
      preview.innerHTML='<div><span>Wallet after deposit</span><b>'+esc(displayReviewAmt(plan.ownerAfter,6))+' QMS</b></div><div><span>Smart account after</span><b>'+esc(displayReviewAmt(plan.accountAfter,6))+' QMS</b></div><small>Before the network fee</small>';
    }catch(e){
      paintValidationMessage(error,input.value?liveError(e):'',{owner:true});
      input.setAttribute('aria-invalid',input.value?'true':'false');
      preview.innerHTML='<span>Enter an amount within your wallet balance.</span>';
    }
    button.disabled=!plan||flowBusy;return plan;
  };
  input.oninput=validate;
  $$('[data-deposit-amount]',modal).forEach(chip=>chip.onclick=()=>{
    input.value=chip.dataset.depositAmount==='Max'?helpers().maximumOwnerDeposit(current()?.ownerBalanceWei):chip.dataset.depositAmount;validate();
  });
  button.onclick=async()=>{
    if(flowBusy)return;const plan=validate();if(!plan)return;
    flowBusy=true;
    beginWalletOperation('deposit');
    paintDepositProgress('approval',plan);
    const onStage=ev=>{const detail=ev?.detail||ev;if(detail.kind==='deposit'&&['approval','submitted','success'].includes(detail.stage))paintDepositProgress(detail.stage==='success'?'submitted':detail.stage,plan,detail.txHash);};
    window.addEventListener?.('qs:tx-stage',onStage);
    try{
      const result=await getBridge().actions.depositFromWallet(plan.amount,plan.scope);
      flowBusy=false;
      showCompletion({title:'Deposit confirmed',copy:'QMS has arrived in your smart account. Balances and Activity are refreshing.',
        rows:[['Deposited',displayReviewAmt(plan.amount,6)+' QMS'],['Destination',shortAddr(plan.destination),plan.destination],['Network','QMS Testnet']],
        txHash:result.txHash,primaryId:'qsDepositActivity',primaryLabel:'View activity',destination:'activity'});
    }catch(e){
      flowBusy=false;
      paintDepositProgress('error',plan,walletOperation?.hash,e);
    }finally{window.removeEventListener?.('qs:tx-stage',onStage);flowBusy=false;if(typeof applyPendingLiveView==='function')applyPendingLiveView();}
  };
  validate();
}

// Wallet-side pairing: peer metadata is untrusted and always escaped.
let dappModalKind='',dappPresented='';
function dappSnapshot(){return getBridge()?.actions.dappSnapshot?.()||{setup:{ready:false,message:'Wallet is starting...'},sessions:[],pending:null};}
function dappPeer(meta){return '<div class="qs-dapp-peer"><span class="qs-dapp-avatar">'+(meta.icon?'<img src="'+esc(meta.icon)+'" width="36" height="36" alt="">':esc(meta.name.slice(0,1).toUpperCase()))+'</span><span><b>'+esc(meta.name)+'</b><small title="'+esc(meta.url||meta.domain)+'">'+esc(meta.url||meta.domain)+'</small></span><span class="tag">QMS Testnet</span></div>';}
function bindDappConnect(){const b=$('#qsConnectDapp');if(b){b.onclick=openDappConnect;b.classList.toggle('has-request',!!dappSnapshot().pending);b.textContent=dappSnapshot().pending?'dApp request':'Connect dApp';}}
function dappUiError(e){const n=$('#qsFlowError');if(n)n.textContent=liveError(e);}
function openDappConnect(){
  const snap=dappSnapshot();if(snap.pending)return openDappRequest();
  dappModalKind='connect';
  showFlow('Connect a dApp','<p class="m-sub">Paste the WalletConnect link from a dApp. Share only your smart account address, never your keys.</p>'+
    (!snap.setup.ready?'<div class="qs-warn">'+esc(snap.setup.message)+'</div>':'<label class="qs-dapp-label" for="qsDappUri">WalletConnect link</label><input id="qsDappUri" class="qs-dapp-input" type="text" placeholder="wc:..." autocomplete="off" spellcheck="false"><p class="qs-dapp-hint" id="qsDappUriHint" aria-live="polite">Use a WalletConnect v2 link for QMS Testnet.</p>')+
    '<p class="qs-dapp-hint" id="qsDappNotice" role="status">'+esc(snap.notice||'')+'</p><h3 class="qs-dapp-heading">Connected dApps</h3><div class="qs-dapp-sessions" id="qsDappSessions">'+(snap.sessions.length?snap.sessions.map((app,i)=>'<div class="qs-dapp-session">'+dappPeer(app)+'<button type="button" class="link" data-dapp-disconnect="'+i+'">Disconnect</button></div>').join(''):'<p class="sub">No connected dApps yet.</p>')+'</div>',snap.setup.ready?actionButton('qsDappPair','Connect'):actionButton('qsDappDone','Done',false));
  if($('#qsDappDone'))$('#qsDappDone').onclick=closeModal;
  const input=$('#qsDappUri'),button=$('#qsDappPair');
  if(input&&button){
    button.disabled=true;
    input.oninput=()=>{const ok=input.value.trim().startsWith('wc:');button.disabled=!ok;$('#qsDappUriHint').textContent=input.value&&!ok?'WalletConnect links start with wc:.':'The dApp will ask you to approve the connection.';};
    button.onclick=async()=>{if(!requireFlow())return;button.disabled=true;button.textContent='Connecting...';try{await getBridge().actions.pairDapp(input.value);input.value='';const notice=$('#qsDappNotice');if(notice)notice.textContent='Waiting for the dApp approval request...';}catch(e){dappUiError(e);}finally{if(button.isConnected){button.textContent='Connect';button.disabled=!input.value.trim().startsWith('wc:');}}};
  }
  paintDappSessions(snap);
}
function paintDappSessions(snap){
  const list=$('#qsDappSessions');if(!list)return;
  list.innerHTML=snap.sessions.length?snap.sessions.map((app,i)=>'<div class="qs-dapp-session">'+dappPeer(app)+'<button type="button" class="link" data-dapp-disconnect="'+i+'">Disconnect</button></div>').join(''):'<p class="sub">No connected dApps yet.</p>';
  $$('[data-dapp-disconnect]',modal).forEach(b=>b.onclick=async()=>{b.disabled=true;try{await getBridge().actions.disconnectDapp(snap.sessions[Number(b.dataset.dappDisconnect)].topic);paintDappSessions(dappSnapshot());}catch(e){dappUiError(e);b.disabled=false;}});
}
function openDappRequest(){
  const snap=dappSnapshot(),item=snap.pending;if(!item)return openDappConnect();
  dappModalKind='request';dappPresented=item.kind+':'+item.event.id;
  const s=current();let body=dappPeer(item.metadata),title='Connect to '+item.metadata.name,label='Approve connection';
  if(item.kind==='proposal'){
    const namespaces={...item.event.params.optionalNamespaces,...item.event.params.requiredNamespaces};
    const chains=Object.entries(namespaces).flatMap(([key,n])=>n.chains||(key.includes(':')?[key]:[]));
    const methods=[...new Set(Object.values(namespaces).flatMap(n=>n.methods||[]))];
    body+=resultSummary([['Your smart account',s.smartAccountAddress],['Requested networks',chains.join(', ')||'QMS Testnet'],['Requested methods',methods.join(', ')]],'Awaiting approval')+'<p class="qs-dapp-hint">Only QMS Testnet and supported methods are shared. Connecting never authorizes a transaction. dApp names and URLs are supplied by the dApp, not verified by QuantumSafe.</p>';
  }else if(item.request.kind==='transaction'){
    const tx=item.request;title='Review dApp transaction';label='Confirm transaction';
    
    const valueText=helpers().formatDappQms?.(tx.value)||String(Number(tx.value)/1e18);
    body+=resultSummary([['Target contract',tx.to],['QMS value',valueText+' QMS'],['Exact value (wei)',tx.value.toString()],['Signing with',s.validatorLabel||validatorEngineLabel(s.activeValidator)]],'Awaiting approval')+
      '<label class="qs-dapp-label" for="qsDappCalldata">Exact calldata</label><pre class="qs-dapp-payload" id="qsDappCalldata" tabindex="0">'+esc(tx.data)+'</pre><p class="qs-dapp-hint">'+esc(helpers().dappBalancePreview?.(tx.value)||'QMS value leaves your smart account. Network fees also apply.')+' Contract calls may change token balances or permissions; these effects are not fully simulated. Only confirm if you trust this dApp.</p>';
  }else{
    title='Review dApp message';label='Sign message';
    body+='<label class="qs-dapp-label">Exact message (UTF-8)</label><pre class="qs-dapp-payload" tabindex="0">'+esc(item.request.message)+'</pre><details class="qs-dapp-bytes"><summary>Exact message bytes</summary><pre class="qs-dapp-payload" tabindex="0">'+esc(item.request.payload)+'</pre></details><p class="qs-dapp-hint">Signs as your smart account using EIP-1271. The dApp must support contract-wallet signatures. This can authorize off-chain actions.</p>'+
      (s.activeValidator!=='ecdsa'?'<label class="qs-dapp-consent"><input type="checkbox" id="qsDappLeafConsent">I understand this signature uses one one-time signing key.</label>':'');
  }
  showFlow(title,body,actionButton('qsDappReject','Reject',false)+actionButton('qsDappApprove',label),'qs-square-shell qs-compact-shell qs-dapp-square');
  const reject=async()=>{if(dappSnapshot().busy)return;dappModalKind='';try{await getBridge().actions.rejectDapp();closeModal();dappModalKind='';dappPresented='';if(dappSnapshot().pending)openDappRequest();}catch(e){dappUiError(e);}};
  $('#qsDappReject').onclick=reject;$$('[data-close]',modal).forEach(b=>b.onclick=reject);
  const consent=$('#qsDappLeafConsent'),approve=$('#qsDappApprove');if(consent){approve.disabled=true;consent.onchange=()=>approve.disabled=!consent.checked;}
  approve.onclick=async()=>{
    if(!requireFlow())return;approve.disabled=true;$('#qsDappReject').disabled=true;flowBusy=true;
    approve.textContent=item.kind==='proposal'?'Connecting...':'Confirming...';
    try{const result=await getBridge().actions.approveDapp();flowBusy=false;dappModalKind='';dappPresented='';if(dappSnapshot().pending)openDappRequest();else showCompletion({title:item.kind==='proposal'?'dApp connected':item.request.kind==='transaction'?'Transaction confirmed':'Message signed',copy:item.kind==='proposal'?'You can disconnect this dApp anytime in Settings.':'The response was shared with '+item.metadata.name+'.',rows:[['dApp',item.metadata.name],['Account',shortAddr(s.smartAccountAddress)]],primaryLabel:'Done',txHash:result?.txHash,status:item.kind==='proposal'?'Connected':item.request.kind==='message'?'Signed':'Confirmed'});}
    catch(e){flowBusy=false;if(e.txHash){dappModalKind='';showCompletion({title:'Transaction confirmed',copy:e.message,rows:[['dApp',item.metadata.name]],txHash:e.txHash,primaryLabel:'View Activity',destination:'activity'});return;}dappUiError(e);approve.textContent='Request needs attention';approve.disabled=true;$('#qsDappReject').disabled=false;if(!dappSnapshot().pending)$('#qsDappReject').onclick=()=>{closeModal();dappModalKind='';};}
  };
}
window.addEventListener('qs:dapp-update',()=>{
  bindDappConnect();const snap=dappSnapshot();
  const notice=$('#qsDappNotice');if(notice){notice.textContent=snap.notice||'';paintDappSessions(snap);}
  if(snap.pending&&!snap.busy&&!flowBusy&&(!overlay.classList.contains('open')||dappModalKind==='connect'&&$('#qsDappPair'))){openDappRequest();}
  else if(dappModalKind==='request'&&!snap.busy&&$('#qsDappApprove')&&(!snap.pending||dappPresented!==snap.pending.kind+':'+snap.pending.event.id)&&!flowBusy){dappModalKind='';closeModal();if(snap.pending)openDappRequest();}
});

function openV3Upgrade(){
  const s=current();if(!s?.isConnected||!s?.isAccountDeployed)return openOnboardingModal();
  showFlow('Move to v3','<p class="m-sub">First create a separate v3 account. Then review a QMS transfer from your v2 account. Both steps need your approval. Nothing moves automatically.</p>'+signupProtectionCards()+resultSummary([['Current account',shortAddr(s.smartAccountAddress)],['New address','Different v3 smart account'],['Pending v2 switch','Stays on v2'],['Other tokens','Move separately from v2']],'Review'),actionButton('qsUpgradeCancel','Keep using v2',false)+actionButton('qsUpgradeCreate','Create v3 account'),'qs-square-shell qs-compact-shell');
  $$('[data-signup-mode]',modal).forEach(b=>b.onclick=()=>{signupMode=b.dataset.signupMode;openV3Upgrade();});
  $('#qsUpgradeCancel').onclick=closeModal;
  $('#qsUpgradeCreate').onclick=()=>flowAction($('#qsUpgradeCreate'),()=>getBridge().actions.deployAccount({protection:signupMode,upgradeToV3:true,onStage:(stage,extra)=>{if(stage==='backup')overlay.classList.remove('open');if(stage==='prepared')createPredictedAddress=extra?.accountAddress||'';if(stage==='approval'||stage==='submitted')paintCreateProgress(stage,extra?.txHash);}}),()=>{showFlow('v3 account ready','<p class="m-sub">Your v2 funds have not moved. Review the native QMS transfer next. Your pending v2 protection switch stays on v2.</p>',actionButton('qsUpgradeLater','Later',false)+actionButton('qsUpgradeMove','Review QMS move'),'qs-square-shell qs-compact-shell');$('#qsUpgradeLater').onclick=closeModal;$('#qsUpgradeMove').onclick=openMigrateFunds;});
}


// Compact live-app parity controls. No signing action runs when a screen is opened.
function openDeveloperTools(){
 let manifest;try{manifest=getBridge()?.actions.developerManifest?.();}catch(error){toast(liveError(error));return;}if(!manifest)return toast('Connect your smart account first.');
 const rows=[['Smart account',manifest.account],...Object.entries(manifest.contracts||{}).filter(([,v])=>typeof v==='string'&&v.startsWith('0x'))];
 showFlow('Developer tools','<p class="m-sub">Public account and deployment details. The manifest contains no keys or secrets.</p><div class="qs-developer-addresses">'+rows.map(([label,value],i)=>'<div><span>'+esc(label)+'</span><code title="'+esc(value)+'">'+esc(shortAddr(value))+'</code>'+copyAddressButton('qsDevCopy'+i,value)+'</div>').join('')+'</div><a class="qs-faucet-link" href="https://testnet.qmsscan.io/address/'+esc(manifest.account)+'" target="_blank" rel="noreferrer">View smart account on QMSScan &#8599;</a>',actionButton('qsDevManifest','Download JSON',false)+actionButton('qsDevRecheck','Re-check key records'),'qs-square-shell qs-compact-shell qs-developer-shell');
 rows.forEach((_,i)=>bindCopy('qsDevCopy'+i));
 $('#qsDevManifest').onclick=()=>{const blob=new Blob([JSON.stringify(manifest,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='quantumsafe-public-manifest.json';a.click();URL.revokeObjectURL(url);};
 $('#qsDevRecheck').onclick=()=>flowAction($('#qsDevRecheck'),()=>getBridge().actions.recheckKeyRecords(),()=>toast('Key records checked on QMS Testnet.'));
}
function paintTradeParity(trade){
 if(!trade||!swapState)return;
 const direct=swapState.from==='QMS'&&swapState.to==='WQMS'?'wrap':swapState.from==='WQMS'&&swapState.to==='QMS'?'unwrap':'';
 const title=trade.querySelector('.page-head h1');if(title)title.textContent=direct==='wrap'?'Wrap QMS':direct==='unwrap'?'Unwrap WQMS':'Swap';
 const chart=trade.querySelector('.chart-card');if(chart)chart.hidden=!!direct;
 const sub=trade.querySelector('.page-head .sub');if(sub)sub.textContent=direct?'Direct 1:1 conversion on QMS Testnet.':'Trade tokens on QMS Testnet.';
 const body=trade.querySelector('.form-grid > :first-child');
 const preferencesTarget=trade.querySelector('#qsSwapPreferencesSlot')||body;
 if(body&&!trade.querySelector('#qsSwapPreferences'))preferencesTarget.insertAdjacentHTML('beforeend','<div id="qsSwapPreferences" class="qs-parity-settings"><span>Max slippage <small>Price movement you accept</small></span><div class="qs-parity-chips" role="group" aria-label="Maximum slippage">'+[['50','0.5%'],['100','1%'],['200','2%'],['custom','Custom']].map(([value,label])=>'<button type="button" data-qs-slippage="'+value+'">'+label+'</button>').join('')+'<label class="qs-custom-slippage" id="qsCustomSlippageWrap" hidden><input id="qsCustomSlippage" type="number" min="0.1" max="10" step="0.01" aria-label="Custom slippage percent" aria-describedby="qsSlippageError"><span aria-hidden="true">%</span></label><button type="button" id="qsRefreshSwapQuote" title="Refresh quote">Refresh quote</button></div><p id="qsSlippageError" class="qs-slippage-error" role="alert" hidden>Choose a value from 0.1% to 10%.</p></div>');
 const preferences=trade.querySelector('#qsSwapPreferences');if(!preferences)return;preferences.hidden=!!direct;
 const refresh=()=>{trade.__qsPaintedQuote='';trade.__qsPendingQuote='';scheduleLiveSwapQuote();};
 const custom=trade.querySelector('#qsCustomSlippage'),wrap=trade.querySelector('#qsCustomSlippageWrap'),error=trade.querySelector('#qsSlippageError');
 const isCustom=swapState.slippageCustom===true||![50,100,200].includes(Number(swapState.slippageBps??100));
 if(wrap)wrap.hidden=!isCustom;
 if(custom&&!custom.__qsInitialized){custom.value=String(Number(swapState.slippageBps??100)/100);custom.__qsInitialized=true;}
 const validation=()=>{if(error)error.hidden=!swapState.slippageInvalid;custom?.setAttribute?.('aria-invalid',String(!!swapState.slippageInvalid));updateSwapReviewBalance(trade);};
 trade.querySelectorAll('[data-qs-slippage]').forEach(button=>{
   const selected=button.dataset.qsSlippage==='custom'?isCustom:!isCustom&&Number(button.dataset.qsSlippage)===Number(swapState.slippageBps??100);
   button.setAttribute('aria-pressed',String(selected));
   button.onclick=()=>{swapState.slippageCustom=button.dataset.qsSlippage==='custom';if(swapState.slippageCustom){if(wrap)wrap.hidden=false;paintTradeParity(trade);custom?.focus();return;}swapState.slippageInvalid=false;swapState.slippageBps=Number(button.dataset.qsSlippage);custom?.setCustomValidity?.('');validation();refresh();paintTradeParity(trade);};
 });
 if(custom)custom.oninput=e=>{const n=Number(e.target.value);swapState.slippageCustom=true;swapState.slippageInvalid=!(n>=0.1&&n<=10);e.target.setCustomValidity?.(!swapState.slippageInvalid?'':'Choose slippage from 0.1% to 10%.');if(!swapState.slippageInvalid)swapState.slippageBps=Math.round(n*100);validation();refresh();};
 validation();
 trade.querySelector('#qsRefreshSwapQuote').onclick=refresh;
}
function paintParityTools(){
 const s=current();if(!s)return;
 const head=$('.page-head');
 if(['settings','send','security'].includes(route)&&head&&!$('#qsPersistentFaucet'))head.insertAdjacentHTML('beforeend','<a id="qsPersistentFaucet" class="qs-faucet-link" href="https://faucet.testnet.qms.finance" target="_blank" rel="noreferrer">&#128167; Get test QMS &#8599;</a>');
 if(route==='settings'){
  const content=$('#settingsContent');if(content&&!$('#qsDeveloperTools')){content.insertAdjacentHTML('beforeend','<section class="sheet pad qs-developer-entry"><div class="h-row"><h3>Developer tools</h3><button type="button" class="link" id="qsDeveloperTools" aria-label="Open developer tools">Open</button></div><p class="sub">Public addresses, manifest and on-chain key checks.</p></section>');$('#qsDeveloperTools').onclick=openDeveloperTools;}
 }
 if(route==='security'){
  $$('.tag').forEach(tag=>{if(/(?:16|64) keys per batch/.test(tag.textContent))tag.textContent=tag.textContent.replace(/(?:16|64)(?= keys per batch)/,String(keyBatchSize(s)));});
  const keyCard=$$('.two > section')[1];if(keyCard&&!$('#qsActiveBatch')&&s.isPq)keyCard.insertAdjacentHTML('afterbegin','<p class="qs-key-batch" id="qsActiveBatch">'+(s.activeKeyEpoch?'Batch #'+esc(String(s.activeKeyEpoch)):'Checking current batch')+' <span>'+keyBatchSize(s)+' keys per batch</span></p>');
  const batchLabel=$('#qsActiveBatch');if(batchLabel)batchLabel.innerHTML=(s.activeKeyEpoch?'Batch #'+esc(String(s.activeKeyEpoch)):'Checking current batch')+' <span>'+keyBatchSize(s)+' keys per batch</span>';
  if(keyCard&&!$('#qsGasComparison'))keyCard.insertAdjacentHTML('beforeend','<details class="qs-gas-comparison" id="qsGasComparison"><summary>Compare signing gas budgets</summary><div><span>ECDSA <b>220,000</b></span><span>W-OTS+ <b>'+(s.protocolVersion===3?'3,000,000':'550,000')+'</b></span><span>Hybrid <b>'+(s.protocolVersion===3?'3,000,000':'650,000')+'</b></span></div><small>Configured validation gas limits, not measured fees. Execution and relay gas are extra.</small></details>');
 }
 if(route==='send'){
  const max=$('.send-amount .max')||$('#maxBtn');if(max&&!$('#qsSendPercent'))max.insertAdjacentHTML('beforebegin','<span id="qsSendPercent" class="qs-parity-chips">'+[25,50,75].map(n=>'<button type="button" data-send-percent="'+n+'">'+n+'%</button>').join('')+'</span>');
  const chips=$('#qsSendPercent');if(max?.parentElement&&chips&&typeof document.createElement==='function'&&!max.parentElement.classList.contains('qs-send-quick-actions')){
    const line=max.parentElement,balance=document.createElement('span'),actions=document.createElement('span');
    balance.className='qs-send-balance-label';actions.className='qs-send-quick-actions';line.classList.add('qs-send-balance-row');
    while(line.firstChild&&line.firstChild!==chips)balance.appendChild(line.firstChild);
    actions.append(chips,max);line.append(balance,actions);
  }
  $$('[data-send-percent]').forEach(button=>button.onclick=()=>{try{const value=helpers().portionOfAmount(getBridge().actions.maxAmount(sendState.sym),Number(button.dataset.sendPercent)),input=$('#amtInput');input.value=value;sendState.amt=value;input.dispatchEvent(new Event('input',{bubbles:true}));}catch(error){toast(liveError(error));}});
 }
 if(route==='activity'){
  const filters=$('#filters');if(filters&&!$('#qsUserOpsFilter')){filters.insertAdjacentHTML('beforeend','<button type="button" id="qsUserOpsFilter" data-f="userops">UserOps</button>');$('#qsUserOpsFilter').onclick=()=>{actFilter='userops';go('activity');};}
  $$('#filters button').forEach(b=>b.classList.toggle('on',b.dataset.f===actFilter));
 }
 if(route==='swap')paintTradeParity($('#exact-trade-root')?.shadowRoot);
}
const parityLiveView=enhancedLiveView;
enhancedLiveView=function(){parityLiveView();paintParityTools();};
window.addEventListener('keydown',event=>{if(event.key==='Escape'&&(!flowBusy||!!newAccountPreparation)&&overlay.classList.contains('open'))closeModal();});

window.addEventListener('click',event=>{if(event.target?.closest?.('.nav [data-route]')&&!flowBusy&&overlay.classList.contains('open'))closeModal();},true);

// Bridge is unavailable until a verified cross-network route is ready.
function bridgeComingSoonPage(){
 return '<div class="qs-bridge-page"><div class="page-head"><h1>Bridge</h1></div><section class="qs-bridge-station" aria-labelledby="qsBridgeTitle">'+
  '<header class="qs-bridge-station-head"><span>QUANTUMSAFE / CROSS-NETWORK</span><span class="qs-bridge-status"><i aria-hidden="true"></i>Coming soon</span></header>'+
  '<div class="qs-bridge-station-body"><figure class="qs-bridge-map"><svg viewBox="0 0 480 280" fill="none" aria-hidden="true" focusable="false">'+
  '<g class="qs-bridge-grid"><path d="M20 156 240 36 460 156 240 276 20 156Z"/><path d="m64 132 220 120M108 108l220 120M152 84l220 120M196 60l220 120M64 180 284 60M108 204 328 84M152 228l220-120M196 252l220-120"/></g>'+
  '<path class="qs-bridge-floor" d="m72 180 60 33 60-33-60-33-60 33Zm216 0 60 33 60-33-60-33-60 33Z"/>'+
  '<g class="qs-bridge-origin"><path class="qs-bridge-platform-side" d="m52 140 80 44v17l-80-44v-17Zm80 44 80-44v17l-80 44v-17Z"/><path class="qs-bridge-platform-top" d="m52 140 80-44 80 44-80 44-80-44Z"/><path class="qs-bridge-platform-edge" d="m52 140 80 44 80-44"/>'+
  '<rect class="qs-bridge-source-tile" x="101" y="86" width="62" height="62" rx="18"/><image href="/tokens/qms.png" x="113" y="98" width="38" height="38"/><path class="qs-bridge-tile-line" d="M111 157h42m-32 7h22"/></g>'+
  '<g class="qs-bridge-destination"><path class="qs-bridge-platform-side" d="m268 140 80 44v17l-80-44v-17Zm80 44 80-44v17l-80 44v-17Z"/><path class="qs-bridge-platform-top" d="m268 140 80-44 80 44-80 44-80-44Z"/><path class="qs-bridge-platform-edge" d="m268 140 80 44 80-44"/>'+
  '<rect class="qs-bridge-destination-tile" x="317" y="86" width="62" height="62" rx="18"/><path class="qs-bridge-destination-glyph" d="m348 101 16 9v18l-16 9-16-9v-18l16-9Zm0 0v18m16-9-16 9-16-9m16 9v18"/><path class="qs-bridge-tile-line" d="M327 157h42m-32 7h22"/></g>'+
  '<g class="qs-bridge-track"><path d="M181 119h30m58 0h30M181 130h30m58 0h30"/><path class="qs-bridge-track-accent" d="M181 119h18m82 11h18"/><circle class="qs-bridge-gap" cx="240" cy="125" r="15"/><path class="qs-bridge-gap-slash" d="m235 130 10-10"/></g>'+
  '<path class="qs-bridge-coordinate" d="M23 215v9h16m402 0h16v-9"/></svg><figcaption><div><span class="qs-bridge-source-dot" aria-hidden="true"></span><span><b>QMS Testnet</b><small>Source network</small></span></div><span class="qs-bridge-map-divider" aria-hidden="true"></span><div><span class="qs-bridge-target-dot" aria-hidden="true"></span><span><b>Next network</b><small>To be announced</small></span></div></figcaption></figure>'+
  '<div class="qs-bridge-copy"><h2 id="qsBridgeTitle">Beyond<br> <span>QMS Testnet.</span></h2><p>Cross-network transfers aren’t available yet. Bridging will open when a verified route is ready.</p><div class="qs-bridge-coming-actions"><button type="button" class="btn primary" data-route="swap">Swap on QMS</button><button type="button" class="qs-bridge-home" data-route="home">Back to wallet <span aria-hidden="true">↗</span></button></div></div></div>'+
  '<footer class="qs-bridge-station-foot"><span>'+ICON.bridge+'<span>No bridge route available</span></span><span>Send, receive & swap on QMS Testnet</span></footer></section></div>';
}
if(typeof PAGES!=='undefined'&&typeof AFTER!=='undefined'){
 PAGES.bridge=bridgeComingSoonPage;
 AFTER.bridge=()=>{ $$('[data-route]',$('#view')).forEach(button=>button.onclick=()=>go(button.dataset.route)); };
}

// Leaving an account never deletes its vault, backup records, or on-chain funds.
let pendingOldAccountMove=null,newAccountEscapeSerial=0,newAccountReviewCancel=null,newAccountPreparation=null;
function newAccountEscapeLink(){return '<button type="button" class="qs-new-account-link" id="qsLostAccount">Lost your passphrase or backup? Start a new account</button>';}
function bindNewAccountEscape(){$('#qsLostAccount')?.addEventListener('click',()=>openNewAccountEscape());}
function accountEscapeBalances(detail){return '<div class="qs-account-balances">'+detail.balances.map(row=>'<div><span>'+esc(row.sym)+'</span><b title="'+esc(row.exact)+'">'+esc(displayReviewAmt(row.exact,6))+' '+esc(row.sym)+'</b></div>').join('')+'</div>';}
async function openNewAccountEscape(){
 const s=current();if(!s?.isConnected||!s.isAccountDeployed)return toast('Connect your existing account first.');
 const serial=++newAccountEscapeSerial,scope=securityScope(s);
 showFlow('Start a new account','<div class="qs-flow-loading">Checking your current account and balances...</div>',actionButton('qsNewBack','Go back',false),'qs-square-shell qs-compact-shell');$('#qsNewBack').onclick=closeModal;
 try{
 const detail=await getBridge().actions.accountEscapeDetails();if(serial!==newAccountEscapeSerial||securityScope(current())!==scope||!overlay.classList.contains('open'))return;
 const path=getBridge().actions.oldAccountExitPath(detail),options={owner:s.address,chainId:s.activeChainId,oldAccount:detail.address,acknowledged:false};
 const ecdsa=detail.activeValidator==='ecdsa';
 const alternative=path==='recovery'?'<button type="button" class="link" id="qsNewRecovery">Use emergency recovery</button>':path==='move'?'<p class="qs-field-hint">Create the new account first, then review a QMS transfer from this account. Other tokens can be sent separately. Nothing moves automatically.</p><button type="button" class="link" id="qsNewMove">Create account and review transfer</button>':'';
 const notice=ecdsa?'Your owner wallet can still sign for this ECDSA account. You do not need a quantum-key backup or passphrase to send its funds. Your balances stay here until you approve a transfer.':'Without the backup and passphrase, the one-time keys cannot sign. Funds in a W-OTS+ or Hybrid account stay here unless emergency recovery was set up. A backup found later can still be restored.';
 const acknowledgement=ecdsa?'I understand this creates a separate account and does not transfer my funds.':'I understand I am leaving this account and its funds may stay locked.';
 showFlow('Start a new account',resultSummary([['Old account',shortAddr(detail.address)],['Generation','v'+detail.protocolVersion],['Protection',detail.activeValidator==='pq'?'W-OTS+':detail.activeValidator==='hybrid'?'Hybrid':'ECDSA']],'Current account')+'<code class="qs-old-account-address">'+esc(detail.address)+'</code>'+accountEscapeBalances(detail)+'<div class="qs-leave-warning" data-tone="'+(ecdsa?'info':'warning')+'">'+emojiBadge(ecdsa?'ecdsa':'warning','qs-emoji-small')+'<p>'+notice+'</p></div>'+alternative+'<label class="qs-leave-check"><input type="checkbox" id="qsNewAcknowledge"> <span>'+acknowledgement+'</span></label><p class="qs-field-hint" role="status" id="qsNewReason">Check the box to continue. Your old account will stay in Previous accounts.</p>',actionButton('qsNewBack','Go back',false)+actionButton('qsNewCreate','Create new account'),'qs-square-shell qs-compact-shell qs-leave-shell');
 const gate=()=>{options.acknowledged=!!$('#qsNewAcknowledge').checked;try{getBridge().actions.newAccountGate(options);$('#qsNewReason').textContent='Ready. You will choose protection and review the new address next.';return true;}catch(error){$('#qsNewReason').textContent=liveError(error);return false;}};
 $('#qsNewAcknowledge').onchange=gate;$('#qsNewBack').onclick=()=>{newAccountEscapeSerial++;closeModal();};
 $('#qsNewCreate').onclick=()=>{if(gate())openNewAccountSignup(options,detail,false);};
 if($('#qsNewMove'))$('#qsNewMove').onclick=()=>{if(gate())openNewAccountSignup(options,detail,true);};
 if($('#qsNewRecovery'))$('#qsNewRecovery').onclick=()=>{recoveryModalSnapshot={scope,state:detail.recoveryState};openRecovery('restore');};
 }catch(error){if(serial!==newAccountEscapeSerial)return;showFlow('Check your old account','<div class="qs-err-box" role="alert">'+esc(liveError(error))+'</div>',actionButton('qsNewBack','Go back',false)+actionButton('qsNewRetry','Retry'),'qs-square-shell qs-compact-shell');$('#qsNewBack').onclick=closeModal;$('#qsNewRetry').onclick=openNewAccountEscape;}
}
function clearUnsubmittedWalletOperation(){
 if(walletOperation&&!walletOperation.hash&&!['submitted','attention'].includes(walletOperation.stage)){walletOperation=null;renderWalletOperation();}
}
function paintNewAccountPreparation(job,stage='discovery',progress){
 if(newAccountPreparation!==job||job.controller.signal.aborted)return;
 const checking=stage==='discovery',percent=progress?.total?Math.min(100,Math.max(0,Number(progress.percent)||0)):null;
 if(job.preparationMounted&&$('#qsPreparationMark')){
   const title=$('.m-head h2',modal);if(title)title.textContent=checking?'Finding a fresh account address':'Preparing your new keys';
   $('#qsPreparationTitle').textContent=checking?'Checking previous account records':'Creating your private key batch';
   $('#qsPreparationDescription').textContent=checking?'QMS Testnet returns small batches of records. Successful pages are saved so retries continue from the last check.':'Your old keys stay intact. Next, choose a new passphrase and save your encrypted backup.';
   const bar=$('#qsPreparationProgress'),label=$('#qsPreparationPercent');
   if(bar){bar.hidden=!checking||percent===null;bar.setAttribute('aria-valuenow',String(percent??0));const fill=bar.querySelector?.('i');if(fill)fill.style.width=String(percent??0)+'%';}
   if(label){label.hidden=!checking||percent===null;label.textContent=percent===null?'':percent+'% checked';}
   return;
 }
 showFlow(checking?'Finding a fresh account address':'Preparing your new keys','<div class="qs-account-preparation" role="status" aria-live="polite"><span class="qs-operation-spinner" id="qsPreparationMark" aria-hidden="true"></span><div><b id="qsPreparationTitle">'+(checking?'Checking previous account records':'Creating your private key batch')+'</b><p id="qsPreparationDescription">'+(checking?'QMS Testnet returns small batches of records. Successful pages are saved so retries continue from the last check.':'Your old keys stay intact. Next, choose a new passphrase and save your encrypted backup.')+'</p></div></div><div id="qsPreparationProgress" class="qs-discovery-progress" role="progressbar" aria-label="Account records checked" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+(percent??0)+'"'+(checking&&percent!==null?'':' hidden')+'><i style="width:'+(percent??0)+'%"></i></div><p class="qs-field-hint" id="qsPreparationPercent"'+(checking&&percent!==null?'':' hidden')+'>'+(percent!==null?percent+'% checked':'')+'</p><p class="qs-field-hint">No wallet approval or transaction has been requested.</p>',actionButton('qsNewPreparationCancel','Cancel preparation',false),'qs-square-shell qs-compact-shell');
 job.preparationMounted=true;
 $('#qsNewPreparationCancel').onclick=()=>{job.controller.abort();flowBusy=false;newAccountPreparation=null;closeModal();};
}
function openNewAccountSignup(options,detail,moveFirst){
 clearUnsubmittedWalletOperation();
 showFlow('Choose your new protection','<p class="m-sub">Create a separate v3 account with this owner wallet. Your old account and vault stay intact.</p>'+signupProtectionCards()+'<p class="qs-field-hint">We will calculate a fresh address using the next unused factory salt. Review it before approving creation.</p>',actionButton('qsNewBack','Go back',false)+actionButton('qsNewPrepare',signupMode==='ecdsa'?'Review new account':'Save keys and review'),'qs-square-shell qs-create-square');
 $$('[data-signup-mode]',modal).forEach(button=>button.onclick=()=>{signupMode=button.dataset.signupMode;openNewAccountSignup(options,detail,moveFirst);});
 $('#qsNewBack').onclick=openNewAccountEscape;
 $('#qsNewPrepare').onclick=async()=>{
  if(flowBusy)return;try{getBridge().actions.newAccountGate(options);}catch(error){toast(liveError(error));return;}
  const job={controller:new AbortController(),scope:securityScope(current())};newAccountPreparation=job;flowBusy=true;paintNewAccountPreparation(job);
  try{
   const result=await getBridge().actions.deployAccount({...options,startNew:true,signal:job.controller.signal,protection:signupMode,confirmCreate:prepared=>new Promise((resolve,reject)=>{
    if(job.controller.signal.aborted||newAccountPreparation!==job){reject(Object.assign(Error('Account preparation canceled.'),{code:'NEW_ACCOUNT_CANCELED'}));return;}
    flowBusy=false;
    showFlow('Review new account','<p class="m-sub">Your old funds stay at the previous address. Only account creation will be requested in your owner wallet.</p>'+pinkWalletCard({title:'New v3 account',address:prepared.accountAddress,copyId:'qsNewCopy'})+'<code class="qs-old-account-address">'+esc(prepared.accountAddress)+'</code>'+resultSummary([['Protection',prepared.protection==='pq'?'W-OTS+':prepared.protection==='hybrid'?'Hybrid':'ECDSA'],['Factory salt',prepared.salt],['Old account',shortAddr(options.oldAccount)]],'Before signing'),actionButton('qsNewCancel','Go back',false)+actionButton('qsNewConfirm','Create new account'),'qs-square-shell qs-compact-shell');bindCopy('qsNewCopy');
    const cancel=()=>{newAccountReviewCancel=null;reject(Object.assign(Error('New account creation canceled. Your old account is unchanged.'),{code:'NEW_ACCOUNT_CANCELED'}));};
    newAccountReviewCancel=cancel;$('#qsNewCancel').onclick=cancel;const x=$('.x',modal);if(x)x.onclick=cancel;
    $('#qsNewConfirm').onclick=()=>{try{getBridge().actions.newAccountGate(options);newAccountReviewCancel=null;newAccountPreparation=null;flowBusy=true;beginWalletOperation('create');resolve();}catch(error){toast(liveError(error));cancel();}};
   }),onStage:(stage,extra)=>{
    if(job.controller.signal.aborted)return;
    if(stage==='discovery'||stage==='keygen')paintNewAccountPreparation(job,stage,extra);
    if(stage==='backup')overlay.classList.remove('open');
    if(stage==='prepared')createPredictedAddress=extra?.accountAddress||'';
    if(stage==='approval'||stage==='submitted')paintCreateProgress(stage,extra?.txHash);
   }});
   if(job.controller.signal.aborted)return;
   newAccountPreparation=null;flowBusy=false;if(!result?.accountAddress)throw Error('No new account was created.');updateWalletOperation('success',result.txHash);
   showFlow('Your account is ready',quantumSuccessEmblem()+resultSummary([['New v3 account',shortAddr(result.accountAddress)],['Previous account',shortAddr(options.oldAccount)],['Previous funds','Not moved']],'Confirmed')+'<p class="m-sub">Your old account is saved in Previous accounts. Its vault and backups have not been deleted.</p>',actionButton('qsNewHome','Open new account')+(getBridge().actions.oldAccountExitPath(detail)==='move'?actionButton('qsNewMoveNow','Review QMS transfer',false):''),'qs-square-shell qs-compact-shell qs-result-square');
   const move=async()=>{pendingOldAccountMove={from:options.oldAccount,to:result.accountAddress,owner:options.owner,chainId:options.chainId};closeModal();try{await getBridge().actions.selectPreviousAccount(options.oldAccount);go('send');}catch(error){pendingOldAccountMove=null;toast(liveError(error));}};
   $('#qsNewHome').onclick=()=>{closeModal();go('home');};if($('#qsNewMoveNow'))$('#qsNewMoveNow').onclick=move;
   if(moveFirst)await move();
  }catch(error){
   if((job.controller.signal.aborted&&newAccountPreparation!==job)||(newAccountPreparation&&newAccountPreparation!==job))return;
   newAccountPreparation=null;flowBusy=false;
   if(error.code==='VAULT_CANCELED'||error.code==='NEW_ACCOUNT_CANCELED'){clearUnsubmittedWalletOperation();closeModal();return;}
   if(walletOperation?.kind==='create')updateWalletOperation('error',null,error);
   showFlow('New account needs attention','<div class="qs-err-box" role="alert">'+esc(liveError(error))+'</div>',actionButton('qsNewBack','Go back',false)+actionButton('qsNewRetry','Retry preparation'),'qs-square-shell qs-compact-shell');$('#qsNewBack').onclick=()=>openNewAccountSignup(options,detail,moveFirst);$('#qsNewRetry').onclick=()=>{openNewAccountSignup(options,detail,moveFirst);return $('#qsNewPrepare').onclick();};
  }finally{if(newAccountPreparation===job)newAccountPreparation=null;}
 };
}
async function openPreviousAccounts(){
 const scope=securityScope(current());showFlow('Previous accounts','<div class="qs-flow-loading">Finding accounts for this owner wallet...</div>',actionButton('qsPrevBack','Go back',false),'qs-square-shell qs-compact-shell');$('#qsPrevBack').onclick=closeModal;
 try{const rows=await getBridge().actions.listPreviousAccounts();if(securityScope(current())!==scope||!overlay.classList.contains('open'))return;
 showFlow('Previous accounts','<p class="m-sub">View-only accounts. Restoring a matching backup restores local signing keys. No funds move automatically.</p><div class="qs-previous-list">'+(rows.length?rows.map((row,i)=>'<div class="qs-previous-account"><div><b>'+esc(shortAddr(row.address))+'</b><small>v'+esc(row.protocolVersion||'?')+' &middot; View only &middot; '+esc(displayReviewAmt(row.qmsBalance||'0',6))+' QMS</small></div><button class="link" type="button" id="qsPrevView'+i+'">View balance</button><button class="link" type="button" id="qsPrevRestoreList'+i+'">Restore backup</button></div>').join(''):'<p class="sub">No previous accounts found for this owner.</p>')+'</div>',actionButton('qsPrevBack','Go back',false),'qs-square-shell qs-compact-shell');$('#qsPrevBack').onclick=closeModal;
 rows.forEach((row,i)=>{$('#qsPrevRestoreList'+i)?.addEventListener('click',()=>flowAction($('#qsPrevRestoreList'+i),async()=>{previousCloseFlow();return getBridge().actions.restorePreviousAccount(row.address);},()=>toast('Backup restored. Your new account stays selected.')));});
 rows.forEach((row,i)=>$('#qsPrevView'+i).onclick=async()=>{try{const detail=await getBridge().actions.accountEscapeDetails(row.address);showFlow('Previous account',resultSummary([['Account',shortAddr(row.address)],['Generation','v'+detail.protocolVersion],['Protection',detail.activeValidator==='pq'?'W-OTS+':detail.activeValidator==='hybrid'?'Hybrid':'ECDSA']],'View only')+'<code class="qs-old-account-address">'+esc(row.address)+'</code>'+accountEscapeBalances(detail),actionButton('qsPrevBack','Back',false)+actionButton('qsPrevRestore','Restore backup'),'qs-square-shell qs-compact-shell');$('#qsPrevBack').onclick=openPreviousAccounts;$('#qsPrevRestore').onclick=()=>flowAction($('#qsPrevRestore'),async()=>{previousCloseFlow();return getBridge().actions.restorePreviousAccount(row.address);},()=>{toast('Backup restored. Your new account stays selected.');});}catch(error){toast(liveError(error));}});
 }catch(error){showFlow('Previous accounts','<div class="qs-err-box">'+esc(liveError(error))+'</div>',actionButton('qsPrevBack','Go back',false),'qs-square-shell qs-compact-shell');$('#qsPrevBack').onclick=closeModal;}
}
const escapeLiveView=enhancedLiveView;
function paintPendingOldAccountMove(){const s=current();if(pendingOldAccountMove&&(String(s?.address).toLowerCase()!==String(pendingOldAccountMove.owner).toLowerCase()||Number(s?.activeChainId)!==Number(pendingOldAccountMove.chainId))){pendingOldAccountMove=null;return;}if(pendingOldAccountMove&&s?.smartAccountAddress?.toLowerCase()===pendingOldAccountMove.from.toLowerCase()&&uiStage()==='ready'&&!s.tokenBalancesLoading){const move=pendingOldAccountMove;try{const max=getBridge().actions.maxAmount('QMS');pendingOldAccountMove=null;sendState.sym='QMS';sendState.to=move.to;sendState.amt=max;if(route!=='send')go('send');const to=$('#toInput'),amount=$('#amtInput');if(to){to.value=move.to;to.dispatchEvent(new Event('input',{bubbles:true}));}if(amount){amount.value=max;amount.dispatchEvent(new Event('input',{bubbles:true}));}toast('Review the old account QMS transfer before signing. Other tokens remain in the old account.');}catch{}}}
enhancedLiveView=function(){escapeLiveView();paintPendingOldAccountMove();};
window.addEventListener('qs:start-new-account',()=>{flowBusy=false;clearUnsubmittedWalletOperation();openNewAccountEscape();});

const newAccountCloseModal=closeModal;
closeModal=function(){if(newAccountReviewCancel)newAccountReviewCancel();return newAccountCloseModal();};
const previousAccountOnboarding=openOnboardingModal;
openOnboardingModal=function(preferred){previousAccountOnboarding(preferred);const latest=getBridge()?.actions.newestRecordedAccount?.();if(latest&&latest.toLowerCase()!==String(current()?.smartAccountAddress).toLowerCase()&&$('#qsPreviousAccounts')){const button=$('#qsPreviousAccounts');button.insertAdjacentHTML('afterend','<button type="button" class="link" id="qsReturnNewAccount">Return to new account</button>');$('#qsReturnNewAccount').onclick=()=>flowAction($('#qsReturnNewAccount'),()=>getBridge().actions.selectPreviousAccount(latest),()=>{closeModal();go('home');});}};

// A returning v2 user gets guidance, never an automatic account or funds move.
const v3NoticesShown=new Set();let v3NoticeTimer;
function upgradeNoticeStorage(){try{return typeof sessionStorage!=='undefined'?sessionStorage:null;}catch{return null;}}
function scheduleV3UpgradeNotice(){clearTimeout(v3NoticeTimer);v3NoticeTimer=setTimeout(showV3UpgradeNotice,100);}
function showV3UpgradeNotice(){
 const s=current(),scope=securityScope(s);if(flowBusy||connectIntent||connectWaiting||changingOwner||overlay.classList.contains('open')||v3NoticesShown.has(scope)||!helpers().shouldShowV3UpgradeNotice?.(s,upgradeNoticeStorage()))return false;
 v3NoticesShown.add(scope);helpers().markV3UpgradeNoticeSeen?.(s,upgradeNoticeStorage());
 showFlow('Your v2 account is ready','<div class="qs-upgrade-welcome">'+emojiBadge('hybrid')+'<div><b>Meet QuantumSafe v3</b><p>64 one-time keys per batch and your choice of protection from day one.</p></div></div>'+resultSummary([['Your current account',shortAddr(s.smartAccountAddress)],['Generation','v2'],['Funds','Stay in your current account']],'Ready')+'<p class="m-sub">Review the upgrade in Security. Moving to v3 creates a separate address. Your v2 account stays available, and no funds move automatically.</p>',actionButton('qsV3NoticeLater','Keep using v2',false)+actionButton('qsV3NoticeSecurity','Go to Security'),'qs-square-shell qs-compact-shell');
 $('#qsV3NoticeLater').onclick=closeModal;$('#qsV3NoticeSecurity').onclick=()=>{closeModal();go('security');const cta=$('#qsMoveV3');cta?.focus?.({preventScroll:true});cta?.scrollIntoView?.({block:'nearest',behavior:prefersReducedMotion()?'auto':'smooth'});};return true;
}
const upgradeNoticeClose=closeModal;
closeModal=function(){const closingPreparation=newAccountPreparation&&!newAccountReviewCancel&&!!$('#qsNewPreparationCancel');if(closingPreparation){newAccountPreparation.controller.abort();newAccountPreparation=null;flowBusy=false;}const result=upgradeNoticeClose();scheduleV3UpgradeNotice();return result;};
scheduleV3UpgradeNotice();

// A scoped inline discovery surface. Timers change copy only; progress is real.
let discoveryUiScope='',discoveryUiStarted=0,discoveryUiTimers=[],discoveryFoundScope='',discoverySetupIntent='',discoveryCreateWarn='';
function clearDiscoveryToast(){
 discoveryFoundScope='';
 const t=$('#toast');
 if(!t)return;
 if(String(t.textContent||'')&&!/^Account found/i.test(t.textContent))return;
 t.classList.remove('show');
 t.textContent='';
 if(typeof toast==='function')clearTimeout(toast._t);
}
function discoverySkeleton(){return '<div class="qs-discovery-skeleton" aria-hidden="true"><div class="qs-skeleton-balance"><i></i><b></b><i></i></div><div class="qs-skeleton-assets">'+Array.from({length:3},()=>'<div><i></i><span><b></b><em></em></span><strong></strong></div>').join('')+'</div></div>';}
function paintDiscoveryCard(){
 const s=current(),view=$('#view');if(!view)return;if(!s?.ready||!s.isConnected||!s.isCorrectChain){clearDiscoveryToast();$('#qsAccountDiscovery')?.remove();$('#qsAccountSync')?.remove();view.classList.remove('qs-is-discovering');view.classList.remove('qs-balances-pending');discoveryUiTimers.forEach(clearTimeout);discoveryUiScope='';discoveryCreateWarn='';return;}
 const scope=String(s.address).toLowerCase()+':'+s.activeChainId,found=!!(s.isAccountDeployed&&s.smartAccountAddress);
 if(scope!==discoveryUiScope){if(discoveryUiScope)clearDiscoveryToast();discoveryUiTimers.forEach(clearTimeout);discoveryUiScope=scope;discoveryUiStarted=Date.now();discoverySetupIntent='';discoveryCreateWarn='';discoveryUiTimers=[400,4000].map(ms=>setTimeout(()=>{if(discoveryUiScope===scope)paintDiscoveryCard();},ms));}
 if(found){
  if(s.tokenBalancesLoading&&!s.balancesFromCache)view.classList.add('qs-balances-pending');else view.classList.remove('qs-balances-pending');
  const old=$('#qsAccountDiscovery');if(old){old.remove();view.classList.remove('qs-is-discovering');if(!prefersReducedMotion())view.animate?.([{opacity:.65},{opacity:1}],{duration:220});}
  const foundToast=helpers().accountFoundToast?.(s),toastKey=scope+':'+String(s.smartAccountAddress||'').toLowerCase();
  if(discoveryFoundScope!==toastKey&&foundToast){discoveryFoundScope=toastKey;toast(foundToast);}
  let dot=$('#qsAccountSync');if((s.accountVerificationPending||s.balancesFromCache)&&!dot){const header=$('.topbar')||$('.top');if(header)header.insertAdjacentHTML('beforeend','<span id="qsAccountSync" class="qs-account-sync"><i></i>Syncing...</span>');}else if(!s.accountVerificationPending&&!s.balancesFromCache&&dot)dot.remove();
  return;
 }
 if(discoverySetupIntent===securityScope(s)){$('#qsAccountDiscovery')?.remove();view.classList.remove('qs-is-discovering');return;}
 const elapsed=Date.now()-discoveryUiStarted,rpcFailed=!!(s.accountLookupError&&!s.accountLookupNotFound),notFound=!!s.accountLookupNotFound&&!s.isAccountStateLoading,still=elapsed>=4000&&!notFound&&!rpcFailed,failed=notFound||rpcFailed,slow=elapsed>=6000||s.accountLookupSlow;
 const progress=s.accountScanProgress,total=Number(progress?.total||0),done=Number(progress?.done||0),percent=total>0?Math.max(0,Math.min(99,Math.round(100*Math.max(0,done)/total))):null;
 view.classList.add('qs-is-discovering');let host=$('#qsAccountDiscovery');if(!host){view.insertAdjacentHTML('afterbegin','<section id="qsAccountDiscovery" class="qs-account-discovery" aria-live="polite"></section>');host=$('#qsAccountDiscovery');}
 if(elapsed<400&&!failed&&!still){host.innerHTML=discoverySkeleton();return;}
 const title=failed?"We couldn't find an account for this wallet":still?'Still checking QMS Testnet history...':'Finding your account';
 const subtitle=failed?(notFound?'No account yet. Check your owner wallet, restore a backup, or create a new account.':'QMS Testnet could not finish the lookup. Your funds and keys are unchanged.'):still?(percent==null?'Still checking QMS Testnet history...':'Still checking QMS Testnet history... '+percent+'%'):slow?'Still checking QMS Testnet. The network is a bit slow.':'Looking up '+shortAddr(s.address)+' on QMS Testnet';
 const progressBar=still&&percent!=null?'<div class="qs-discovery-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+percent+'"><i style="width:'+percent+'%"></i></div>':'';
 const warning=still&&discoveryCreateWarn===scope;
 const actions=failed||still?(warning?'<div class="qs-discovery-warn"><p>We are still checking for an existing account. Creating now may make a second account.</p><div class="qs-discovery-actions">'+actionButton('qsDiscoveryCreateCancel','Cancel',false)+actionButton('qsDiscoveryCreateAnyway','Create anyway')+'</div></div>':'<div class="qs-discovery-actions">'+actionButton('qsDiscoveryRetry','Retry')+actionButton('qsDiscoveryBackup','I have a backup',false)+actionButton('qsDiscoveryCreate','Create a new account',false)+'</div>'):'<ol class="qs-discovery-steps"><li class="is-done"><i>&#10003;</i><span>Wallet connected</span></li><li class="is-active"><i>2</i><span>Checking accounts</span></li><li><i>3</i><span>Loading balances</span></li></ol>';
 host.innerHTML='<div class="qs-discovery-card"><span class="qs-discovery-icon '+(failed||still?'is-still':'')+'" aria-hidden="true">&#128269;</span><div class="qs-discovery-copy"><h2>'+title+'</h2><p>'+esc(subtitle)+'</p>'+progressBar+'</div>'+actions+'</div>'+(!failed?discoverySkeleton():'');
 const retry=$('#qsDiscoveryRetry');if(retry)retry.onclick=()=>{discoveryUiScope='';discoveryCreateWarn='';retryAccountLookup(retry);paintDiscoveryCard();};
 const backup=$('#qsDiscoveryBackup');if(backup)backup.onclick=()=>flowAction(backup,()=>getBridge().actions.restoreBackup(),()=>{toast('Backup restored. Checking the account recorded in your backup.');getBridge().actions.retryAccountLookup();});
 const startCreate=()=>{discoverySetupIntent=securityScope(current());discoveryCreateWarn='';getBridge().actions.beginAccountSetup?.();openOnboardingModal('create');};
 const create=$('#qsDiscoveryCreate');if(create)create.onclick=()=>{if(still){discoveryCreateWarn=scope;paintDiscoveryCard();return;}startCreate();};
 const cancel=$('#qsDiscoveryCreateCancel');if(cancel)cancel.onclick=()=>{discoveryCreateWarn='';paintDiscoveryCard();};
 const anyway=$('#qsDiscoveryCreateAnyway');if(anyway)anyway.onclick=startCreate;
}
const discoveryLiveView=enhancedLiveView;enhancedLiveView=function(){discoveryLiveView();paintDiscoveryCard();};
