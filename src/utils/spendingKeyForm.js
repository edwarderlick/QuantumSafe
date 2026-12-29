import {parseUnits,formatUnits,isAddress,getAddress} from 'viem';
import {MAX_SESSION_DURATION,ZERO_ADDRESS,validateSessionPolicy} from './sessionKeys.js';
const same=(a,b)=>String(a||'').toLowerCase()===String(b||'').toLowerCase();
function amount(value,label){
 const text=String(value??'').trim();
 if(!text)throw Error('Enter '+label+'.');
 if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)||((text.split('.')[1]||'').length>18))throw Error('Use a positive QMS amount with at most 18 decimals.');
 const wei=parseUnits(text,18);if(wei<=0n)throw Error(label==='a per-transfer limit'?'Per transfer must be greater than zero.':'Total budget must be greater than zero.');
 if(wei>=2n**256n)throw Error('This amount is too large.');return wei;
}
export function validateSpendingKeyForm(input={},options={}){
 const errors={};let maxPerTx,maxTotal,durationSeconds,allowedTarget=ZERO_ADDRESS;
 try{maxPerTx=amount(input.perTx,'a per-transfer limit');}catch(e){errors.perTx=e.message;}
 try{maxTotal=amount(input.total,'a total budget');}catch(e){errors.total=e.message;}
 if(maxPerTx!=null&&maxTotal!=null&&maxPerTx>maxTotal)errors.perTx='Per transfer cannot be bigger than the total budget.';
 let balanceWei;try{if(options.balanceWei==null)throw Error();balanceWei=BigInt(options.balanceWei);if(balanceWei<0n)throw Error();}catch{errors.balance='Your QMS balance is still loading. Refresh and try again.';}
 if(maxTotal!=null&&balanceWei!=null&&maxTotal>balanceWei)errors.total='Total budget is bigger than your smart account QMS balance.';
 const hours=String(input.hours??'').trim(),n=Number(hours);
 if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(hours)||!Number.isFinite(n)||n*3600<60||n*3600>MAX_SESSION_DURATION)errors.hours='Choose a duration from 1 minute to 30 days.';
 else durationSeconds=Math.floor(n*3600);
 const recipientMode=input.recipientMode||'any';
 if(!['any','only'].includes(recipientMode))errors.target='Choose who this key can send to.';
 if(recipientMode==='only'){
  const target=String(input.target||'').trim();
  if(!isAddress(target,{strict:false})||same(target,ZERO_ADDRESS))errors.target='Enter a valid 0x wallet address.';
  else if(same(target,options.accountAddress))errors.target='Choose an address other than this smart account.';
  else allowedTarget=getAddress(target);
 }
 const first=Object.keys(errors)[0];
 const reason=first==='perTx'?(errors.perTx.includes('bigger')?'Per transfer exceeds the total budget.':'Check the per-transfer amount.'):first==='total'?(errors.total.includes('balance')?'Budget exceeds your smart account balance.':'Check the total budget amount.'):first==='balance'?'Your QMS balance is still loading.':first==='hours'?'Choose a duration from 1 minute to 30 days.':first==='target'?'Check the allowed recipient address.':'';
 if(reason)return {valid:false,errors,reason};
 const nowSeconds=Math.floor(Number(options.nowMs??Date.now())/1000);
 if(!Number.isSafeInteger(nowSeconds)||nowSeconds<0)return {valid:false,errors:{hours:'The device time is unavailable. Try again.'},reason:'The device time is unavailable. Try again.'};
 const policy=validateSessionPolicy({validAfter:nowSeconds,validUntil:nowSeconds+durationSeconds,maxPerTx,maxTotal,allowedTarget},options.accountAddress,nowSeconds);
 return {valid:true,errors:{},reason:'',policy,durationSeconds,recipientMode,perTx:formatUnits(maxPerTx,18),total:formatUnits(maxTotal,18)};
}
export function spendingKeySummary(model,{locale='en-US',timeZone}={}){
 if(!model?.valid||!model.policy)return 'Choose valid limits to preview this spending key.';
 const seconds=model.durationSeconds;
 const unit=seconds%86400===0?['day',seconds/86400]:seconds%3600===0?['hour',seconds/3600]:seconds%60===0?['minute',seconds/60]:['second',seconds];
 const duration=unit[1]+' '+unit[0]+(unit[1]===1?'':'s');
 const opts={hour:'numeric',minute:'2-digit',...(seconds>=86400?{month:'short',day:'numeric'}:{}),...(timeZone?{timeZone}:{})};
 const until=new Intl.DateTimeFormat(locale,opts).format(new Date(model.policy.validUntil*1000));
 const target=model.recipientMode==='only'?'only to '+model.policy.allowedTarget.slice(0,6)+'...'+model.policy.allowedTarget.slice(-4):'to any recipient';
 return 'This key can send up to '+model.perTx+' QMS per transfer, '+model.total+' QMS total, '+target+', for '+duration+' (until '+until+').';
}
