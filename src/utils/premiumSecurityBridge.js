import {formatUnits,getAddress,isAddress} from 'viem';
import {QWAP,QWAP_APPROVAL_ABI,isQwapSupportedChain} from './qwap.js';
import {formatCompactTokenAmount} from './formatCompactAmount.js';
import {requireReady} from './premiumWalletFlow.js';
export function securityAccountScope(state){return [state?.activeChainId,String(state?.address||'').toLowerCase(),String(state?.smartAccountAddress||'').toLowerCase()].join(':');}
export async function readTokenApprovals({state,client,tokens,spender=QWAP.router}){
  requireReady({...state,ready:true});
  if(!isQwapSupportedChain(state.activeChainId))throw Error('Token approvals are available on QMS Testnet.');
  const checkedSpender=getAddress(spender),seen=new Set();
  const unique=(tokens||[]).filter(token=>{const key=String(token.address||'').toLowerCase();if(!isAddress(key)||seen.has(key))return false;seen.add(key);return true;});
  let failures=0;
  const rows=await Promise.all(unique.map(async token=>{
    try{
      const allowance=BigInt(await client.readContract({address:getAddress(token.address),abi:QWAP_APPROVAL_ABI,functionName:'allowance',args:[state.smartAccountAddress,checkedSpender]}));
      return allowance>0n?{token,spender:checkedSpender,spenderName:checkedSpender.toLowerCase()===QWAP.router.toLowerCase()?'QWAP Router':'Contract',allowanceWei:String(allowance),allowanceLabel:allowance>=2n**255n?'Unlimited':formatCompactTokenAmount(formatUnits(allowance,token.decimals),6)}:null;
    }catch{failures++;return null;}
  }));
  return {scope:securityAccountScope(state),rows:rows.filter(Boolean),error:failures?'Some approvals could not be checked. Refresh to retry.':''};
}
export async function submitApprovalRevoke({getState,scope,tokenAddress,spender,revoke,refresh}){
  const state=getState();requireReady({...state,ready:true});
  if(scope!==securityAccountScope(state))throw Error('Your wallet changed. Review the approval again.');
  const result=await revoke({tokenAddress:getAddress(tokenAddress),spender:getAddress(spender)});
  if(!result?.txHash)throw Error('No confirmed receipt was returned. Check Activity before retrying.');
  if(scope===securityAccountScope(getState()))try{await refresh?.();}catch{/* Revocation is confirmed even if the read refresh fails. */}
  return result;
}
export function spendingKeysView(state,now=Math.floor(Date.now()/1000)){
  if(!state?.sessionKeysSupported)return {supported:false,rows:[],copy:state?.isAccountDeployed?'Spending keys are not enabled on this account yet. Planned for v3 contracts.':'Create your smart account to check spending-key support.'};
  return {supported:true,copy:'Limited native transfers. Authorize and revoke with your active protection.',rows:(state.sessionKeys||[]).filter(key=>key.readError||key.active&&Number(key.validUntil)>now).map(key=>({...key,status:key.readError?'Could not verify':Number(key.validAfter)>now?'Scheduled':'Active',perTransfer:formatCompactTokenAmount(formatUnits(BigInt(key.maxPerTx||0),18),6),budget:formatCompactTokenAmount(formatUnits(BigInt(key.maxTotal||0),18),6)}))};
}
export function assertSpendingKeyAction(state,scope){requireReady({...state,ready:true});if(!state.sessionKeysSupported)throw Error('Spending keys are not enabled on this account.');if(scope&&scope!==securityAccountScope(state))throw Error('Your wallet changed. Review the spending key again.');}
