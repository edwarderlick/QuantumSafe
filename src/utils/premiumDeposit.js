import { formatUnits } from 'viem';
import { parseTokenAmount } from './tokens.js';
import { requireReady, reviewScope } from './premiumWalletFlow.js';

// Leave a small buffer for the owner wallet's ordinary native-transfer gas.
export const OWNER_DEPOSIT_GAS_RESERVE = 100000000000000n; // 0.0001 QMS
export function maximumOwnerDeposit(balanceWei, reserveWei = OWNER_DEPOSIT_GAS_RESERVE) {
  if(balanceWei == null)return '0';
  const available=BigInt(balanceWei)-BigInt(reserveWei);
  return formatUnits(available>0n?available:0n,18);
}
export function ownerDepositPlan(state, amount, reserveWei = OWNER_DEPOSIT_GAS_RESERVE) {
  requireReady(state);
  if(!state.smartAccountAddress)throw new Error('Create your smart account before depositing.');
  if(state.ownerBalanceWei == null)throw new Error('Owner wallet balance is loading. Refresh balances.');
  const value=parseTokenAmount(String(amount??''),18), balance=BigInt(state.ownerBalanceWei), reserve=BigInt(reserveWei);
  if(value>balance)throw new Error('Not enough QMS in your connected wallet.');
  if(value+reserve>balance)throw new Error('Leave '+formatUnits(reserve,18)+' QMS in your wallet for gas. Use Max.');
  return {amount:formatUnits(value,18),amountWei:value,ownerAfter:formatUnits(balance-value,18),accountAfter:formatUnits(BigInt(state.tokens?.QMS?.balanceWei??0n)+value,18),destination:state.smartAccountAddress,scope:reviewScope(state)};
}
export async function submitOwnerDeposit({state,amount,scope,depositAction,refresh}) {
  const plan=ownerDepositPlan(state,amount);
  if(scope!==plan.scope)throw new Error('Wallet changed. Open Deposit again to review the current account.');
  const result=await depositAction(plan.amount);
  if(!result?.txHash)throw new Error('No confirmed deposit receipt was returned. Check your wallet and Activity before retrying.');
  await refresh?.();
  return result;
}
