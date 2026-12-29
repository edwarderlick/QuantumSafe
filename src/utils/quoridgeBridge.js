import {createPublicClient, http, fallback, parseAbi, parseUnits, formatUnits, getAddress, isAddress, pad, encodeFunctionData, decodeEventLog, zeroAddress} from 'viem';
export const QUORIDGE = Object.freeze({sourceChain:19480,destinationChain:11155111,router:'0x1350fDFe29562afC1D8d5e6a17A4B12b8BD60376',remoteRouter:'0x1DE0BcF6539d813B756A0515183676691d8a443e',mailbox:'0x5108f248b45d761a6755768b13fd7fD0Dd3ABF5F',remoteMailbox:'0x7A6bcA8c557ebDf320c27252b4C2C42bC0dEa0C0',docs:'https://quoridge.xyz/docs'});
export const QUORIDGE_ABI = parseAbi([
 'function mailbox() view returns (address)','function routers(uint32) view returns (bytes32)',
 'function hook() view returns (address)','function hooks(bytes) view returns (address[])','function hookType() view returns (uint8)',
 'function interchainSecurityModule() view returns (address)','function modulesAndThreshold(bytes) view returns (address[],uint8)',
 'function calculateCurrentLevel() view returns (uint256)','function paused() view returns (bool)',
 'function quoteTransferRemote(uint32,bytes32,uint256) view returns ((address token,uint256 amount)[])',
 'function transferRemote(uint32,bytes32,uint256) payable returns (bytes32)',
 'function processedAt(bytes32) view returns (uint48)',
 'event DispatchId(bytes32 indexed messageId)',
 'event SentTransferRemote(uint32 indexed destination,bytes32 indexed recipient,uint256 amount)'
]);
const equal=(a,b)=>String(a||'').toLowerCase()===String(b||'').toLowerCase();
const hashOk=h=>/^0x[0-9a-f]{64}$/i.test(h||'');
const noContract=code=>!code||code==='0x';
export function bridgeRecipient(value){if(!isAddress(value||'')||equal(value,zeroAddress))throw Error('Enter a valid Sepolia wallet address.');return getAddress(value);}
export function bridgeAmount(value){if(!/^\d+(?:\.\d{1,18})?$/.test(String(value||'')))throw Error('Enter a QMS amount with at most 18 decimals.');const amount=parseUnits(String(value),18);if(amount<=0n)throw Error('Enter an amount greater than zero.');return amount;}
export function bridgeCall({amountWei,deliveryFeeWei,recipient}){return {to:QUORIDGE.router,data:encodeFunctionData({abi:QUORIDGE_ABI,functionName:'transferRemote',args:[QUORIDGE.destinationChain,pad(bridgeRecipient(recipient)),BigInt(amountWei)]}),value:BigInt(amountWei)+BigInt(deliveryFeeWei)};}
export function bridgeClients(){return {source:createPublicClient({transport:http('https://rpc.testnet.qms.finance',{timeout:12000,retryCount:0})}),destination:createPublicClient({transport:fallback(['https://ethereum-sepolia-rpc.publicnode.com','https://sepolia.drpc.org','https://sepolia.gateway.tenderly.co'].map(url=>http(url,{timeout:9000,retryCount:0})))})};}
export function bridgeScope(w){return [String(w?.address||'').toLowerCase(),Number(w?.walletChainId||w?.activeChainId||0)].join(':');}
function ownerReady(w){if(!w?.isConnected||!isAddress(w.address||''))throw Error('Connect your owner wallet first.');if(w.isCorrectChain===false||Number(w.walletChainId||w.activeChainId)!==19480)throw Error('Switch your connected wallet to QMS Testnet.');return getAddress(w.address);}
export function bridgeReceiptMessage(receipt,record){
 if(!equal(receipt.from,record.owner)||!equal(receipt.to,QUORIDGE.router))throw Error('The receipt does not match this owner-wallet bridge transfer.');
 if(receipt.status!=='success')throw Object.assign(Error('The source bridge transaction reverted.'),{reverted:true});
 let messageId,matched=false;
 for(const log of receipt.logs||[]){try{const d=decodeEventLog({abi:QUORIDGE_ABI,data:log.data,topics:log.topics});if(equal(log.address,QUORIDGE.mailbox)&&d.eventName==='DispatchId')messageId=d.args.messageId;if(equal(log.address,QUORIDGE.router)&&d.eventName==='SentTransferRemote'&&Number(d.args.destination)===11155111&&equal(d.args.recipient,pad(record.recipient))&&BigInt(d.args.amount)===BigInt(record.amountWei))matched=true;}catch{}}
 if(!matched||!hashOk(messageId))throw Error('The source receipt is confirmed, but its bridge message could not be verified.');return messageId;
}
export function createQuoridgeBridge({getWallet,getWalletClient,source,destination,storage,onChange=()=>{},now=()=>Date.now()}){
 const quotes=new Map();let serial=0,busy=false;
 const key=owner=>'quantumsafe.quoridge.v1.'+owner.toLowerCase();
 const readOwner=owner=>{if(!isAddress(owner||''))return [];try{return JSON.parse(storage?.getItem(key(owner))||'[]').filter(r=>equal(r.owner,owner)&&hashOk(r.txHash)&&isAddress(r.recipient)&&/^\d+$/.test(r.amountWei)&&['source_pending','awaiting_delivery','delivered','failed'].includes(r.status)).slice(0,100);}catch{return [];}};
 const read=()=>readOwner(getWallet()?.address);
 const write=record=>{const list=readOwner(record.owner).filter(r=>!equal(r.txHash,record.txHash));try{storage?.setItem(key(record.owner),JSON.stringify([record,...list].slice(0,100)));}catch{}onChange(record);};
 const call=(client,address,functionName,args=[])=>client.readContract({address,abi:QUORIDGE_ABI,functionName,args});
 async function limits(){
  const hook=await call(source,QUORIDGE.router,'hook');const hooks=await call(source,hook,'hooks',['0x']);const types=await Promise.all(hooks.map(a=>call(source,a,'hookType')));const send=hooks.filter((_,i)=>Number(types[i])===10);
  const ism=await call(destination,QUORIDGE.remoteRouter,'interchainSecurityModule');const [modules]=await call(destination,ism,'modulesAndThreshold',['0x']);
  async function matching(fn){const reads=await Promise.all(modules.map(async a=>{try{await call(destination,a,fn);return a;}catch{return null;}}));const matches=reads.filter(Boolean);if(matches.length!==1)throw Error('The bridge safety configuration could not be verified.');return matches[0];}
  if(send.length!==1)throw Error('The bridge sending limit could not be verified.');const [receive,pause]=await Promise.all([matching('calculateCurrentLevel'),matching('paused')]);const [a,b,paused]=await Promise.all([call(source,send[0],'calculateCurrentLevel'),call(destination,receive,'calculateCurrentLevel'),call(destination,pause,'paused')]);if(paused)throw Error('Quoridge deliveries are paused. Try again later.');return a<b?a:b;
 }
 async function quote({amount,recipient}){
  const w=getWallet(),owner=ownerReady(w),scope=bridgeScope(w),to=bridgeRecipient(recipient),amountWei=bridgeAmount(amount);
  const [srcId,dstId,code,remoteCode,ownerCode,toCode,srcMailbox,dstMailbox,remote,back,balanceWei,available]=await Promise.all([source.getChainId(),destination.getChainId(),source.getCode({address:QUORIDGE.router}),destination.getCode({address:QUORIDGE.remoteRouter}),source.getCode({address:owner}),destination.getCode({address:to}),call(source,QUORIDGE.router,'mailbox'),call(destination,QUORIDGE.remoteRouter,'mailbox'),call(source,QUORIDGE.router,'routers',[11155111]),call(destination,QUORIDGE.remoteRouter,'routers',[19480]),source.getBalance({address:owner}),limits()]);
  if(srcId!==19480||dstId!==11155111)throw Error('A bridge RPC returned the wrong network.');
  if(noContract(code)||noContract(remoteCode)||!equal(srcMailbox,QUORIDGE.mailbox)||!equal(dstMailbox,QUORIDGE.remoteMailbox)||!equal(remote,pad(QUORIDGE.remoteRouter))||!equal(back,pad(QUORIDGE.router)))throw Error('The Quoridge route does not match its published deployment.');
  if(!noContract(ownerCode)||!noContract(toCode))throw Error('Quoridge currently supports ordinary owner wallets and recipients only. Smart accounts cannot use this route.');
  if(amountWei>available)throw Error('The shared bridge limit has only '+formatUnits(available,18)+' QMS available. Try a smaller amount later.');
  const fees=await call(source,QUORIDGE.router,'quoteTransferRemote',[11155111,pad(to),amountWei]);if(fees.length!==1||!equal(fees[0].token,zeroAddress))throw Error('The bridge delivery fee format is not supported.');
  const deliveryQuoteWei=BigInt(fees[0].amount),deliveryFeeWei=deliveryQuoteWei+(deliveryQuoteWei+9n)/10n;
  const tx=bridgeCall({amountWei,deliveryFeeWei,recipient:to});if(tx.value>=balanceWei)throw Error('Not enough owner-wallet QMS for the amount and delivery fee.');
  const [gas,gasPrice]=await Promise.all([source.estimateGas({account:owner,...tx}),source.getGasPrice()]);const gasLimit=(gas*120n+99n)/100n,maxGasPrice=gasPrice*2n,maxGasFeeWei=gasLimit*maxGasPrice;
  if(tx.value+maxGasFeeWei>balanceWei)throw Error('Leave more owner-wallet QMS for network gas and the bridge delivery fee.');
  if(bridgeScope(getWallet())!==scope)throw Error('Wallet changed. Review this bridge again.');
  const result={id:String(now())+'-'+(++serial),scope,owner,recipient:to,amount:formatUnits(amountWei,18),amountWei,deliveryQuoteWei,deliveryFeeWei,maxGasFeeWei,gas:gasLimit,gasPrice:maxGasPrice,balanceWei,afterWei:balanceWei-tx.value-maxGasFeeWei,availableWei:available,createdAt:now(),...tx};
  quotes.set(result.id,result);for(const [id,q]of quotes)if(now()-q.createdAt>30000)quotes.delete(id);return result;
 }
 async function submit({quoteId,acknowledged=false},onStage=()=>{}){
  if(busy)throw Error('A bridge request is already in progress.');const q=quotes.get(quoteId);if(!q||now()-q.createdAt>30000)throw Error('Bridge quote expired. Review the fees again.');if(!acknowledged)throw Error('Confirm that this is an unaudited third-party testnet bridge.');if(bridgeScope(getWallet())!==q.scope)throw Error('Wallet changed. Review this bridge again.');ownerReady(getWallet());busy=true;let record;
  try{
   const fresh=await quote({amount:q.amount,recipient:q.recipient});if(fresh.deliveryQuoteWei>q.deliveryFeeWei||fresh.gasPrice>q.gasPrice)throw Error('Bridge fees changed. Review the updated quote before signing.');
   const wc=await getWalletClient();if(!wc?.account||!equal(wc.account.address,q.owner)||await wc.getChainId()!==19480)throw Error('The connected wallet changed. Review this bridge again.');
   if(bridgeScope(getWallet())!==q.scope)throw Error('Wallet changed. Review this bridge again.');quotes.delete(quoteId);onStage('approval');
   const txHash=await wc.sendTransaction({account:wc.account,chain:wc.chain,to:q.to,data:q.data,value:q.value,gas:q.gas,gasPrice:q.gasPrice});
   record={owner:q.owner,recipient:q.recipient,amount:q.amount,amountWei:String(q.amountWei),deliveryFee:String(q.deliveryFeeWei),txHash,status:'source_pending',ts:now()};write(record);onStage('submitted',txHash);
   const receipt=await source.waitForTransactionReceipt({hash:txHash,timeout:120000});record.messageId=bridgeReceiptMessage(receipt,record);record.status='awaiting_delivery';write(record);onStage('source_confirmed',txHash);return record;
  }catch(e){if(record){if(e.reverted){record.status='failed';write(record);}e.txHash=record.txHash;}throw e;}finally{busy=false;}
 }
 async function refresh(txHash){const record=read().find(r=>equal(r.txHash,txHash));if(!record)throw Error('This bridge transfer does not belong to the connected owner wallet.');let receipt;try{receipt=await source.getTransactionReceipt({hash:record.txHash});}catch(e){if(e.name==='TransactionReceiptNotFoundError')return record;throw e;}try{record.messageId=bridgeReceiptMessage(receipt,record);}catch(e){if(e.reverted){record.status='failed';write(record);return record;}throw e;}
  const processed=await call(destination,QUORIDGE.remoteMailbox,'processedAt',[record.messageId]);record.status=BigInt(processed)>0n?'delivered':'awaiting_delivery';record.deliveredAt=BigInt(processed)>0n?Number(processed)*1000:null;write(record);return record;
 }
 return {quote,submit,refresh,list:read};
}
