// Review guards only. These helpers never sign or submit by themselves.
const lower=value=>String(value||'').toLowerCase();
function stale(message,code='MOVE_REVIEW_CHANGED'){return Object.assign(new Error(message),{code});}
export function assertMigrationReview(state,destination,plan,now=Date.now()){
 if(!plan)throw stale('Review the QMS move before confirming.');
 if(lower(plan.owner)!==lower(state.address)||Number(plan.chainId)!==Number(state.activeChainId)||lower(plan.to)!==lower(destination))throw stale('The connected wallet, network or destination changed. Review the move again.');
 const source=state.legacyAccounts?.[0]?.address||state.legacyAccountAddress;
 if(lower(plan.from)!==lower(source))throw stale('The previous account changed or was cleared after a move. Check Activity before starting another move.');
 if(!Number.isFinite(plan.at)||now-plan.at>120000||now<plan.at)throw stale('This review expired after two minutes. Check Activity if you already approved a move, or review the latest balances again.','MOVE_REVIEW_EXPIRED');
}
export async function submitReviewedMigration({getState,destination,plan,readBalance,submit,now=Date.now}){
 assertMigrationReview(getState(),destination,plan,now());
 const balance=await readBalance(plan.from,plan.chainId);
 assertMigrationReview(getState(),destination,plan,now());
 if(balance!==BigInt(plan.balanceWei))throw stale('The previous account balance changed. Check Activity if you already moved QMS, or review the latest balances again.','MOVE_BALANCE_CHANGED');
 return submit(destination);
}
