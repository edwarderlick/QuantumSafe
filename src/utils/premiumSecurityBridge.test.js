import fs from 'node:fs';
import vm from 'node:vm';
import * as realTokens from './tokens.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readTokenApprovals,submitApprovalRevoke,securityAccountScope,spendingKeysView,assertSpendingKeyAction} from './premiumSecurityBridge.js';
const owner='0x1111111111111111111111111111111111111111',account='0x2222222222222222222222222222222222222222',token='0x3333333333333333333333333333333333333333',spender='0x4444444444444444444444444444444444444444';
const state={ready:true,isConnected:true,isCorrectChain:true,isAccountDeployed:true,address:owner,smartAccountAddress:account,activeChainId:19480};
const tokens=[{address:token,symbol:'USDC',decimals:6},{address:'native',symbol:'QMS',decimals:18}];
test('approval listing checks only ERC20s, filters zero, truncates and recognizes Unlimited',async()=>{
 for(const [allowance,label,count]of [[12345678n,'12.345678',1],[2n**256n-1n,'Unlimited',1],[0n,'',0]]){
  const calls=[];const result=await readTokenApprovals({state,tokens:[...tokens,tokens[0]],spender,client:{readContract:async args=>{calls.push(args);return allowance;}}});
  assert.equal(calls.length,1);assert.equal(calls[0].functionName,'allowance');assert.deepEqual(calls[0].args,[account,spender]);assert.equal(result.rows.length,count);if(count)assert.equal(result.rows[0].allowanceLabel,label);
 }
});
test('failed allowance reads remain an honest warning, not a clean empty result',async()=>{
 const result=await readTokenApprovals({state,tokens,client:{readContract:async()=>{throw Error('offline');}}});assert.equal(result.rows.length,0);assert.match(result.error,/could not be checked/);
});
test('approval revoke is scoped, requires a receipt, and preserves confirmed results after refresh failure',async()=>{
 let calls=0;const scope=securityAccountScope(state),revoke=async args=>{calls++;assert.equal(args.tokenAddress,token);return {txHash:'0xconfirmed'};};
 await assert.rejects(submitApprovalRevoke({getState:()=>({...state,address:spender}),scope,tokenAddress:token,spender,revoke}),/wallet changed/);assert.equal(calls,0);
 const result=await submitApprovalRevoke({getState:()=>state,scope,tokenAddress:token,spender,revoke,refresh:async()=>{throw Error('offline');}});assert.equal(result.txHash,'0xconfirmed');assert.equal(calls,1);
 await assert.rejects(submitApprovalRevoke({getState:()=>state,scope,tokenAddress:token,spender,revoke:async()=>({})}),/No confirmed receipt/);
});
test('spending keys show support honestly and format active policies without exposing secrets',()=>{
 assert.match(spendingKeysView({...state,sessionKeysSupported:false}).copy,/not enabled.*v3/);
 const enabled={...state,sessionKeysSupported:true,sessionKeys:[{keyAddress:spender,active:true,validAfter:1,validUntil:200,maxPerTx:10000000000000000n,maxTotal:50000000000000000n},{active:true,validUntil:50},{active:false,validUntil:200}]};
 const view=spendingKeysView(enabled,100);assert.equal(view.rows.length,1);assert.equal(view.rows[0].perTransfer,'0.01');assert.equal(view.rows[0].budget,'0.05');
 assert.doesNotThrow(()=>assertSpendingKeyAction(enabled,securityAccountScope(enabled)));assert.throws(()=>assertSpendingKeyAction(state),/not enabled/);assert.throws(()=>assertSpendingKeyAction(enabled,'different'),/wallet changed/);
});


test('Security repaint keys change when approvals, spending policies or recovery change',async()=>{
 const {liveSecurityDisplayKey}=await import('./premiumWalletFlow.js');const base=liveSecurityDisplayKey(state);
 for(const change of [{tokenApprovalsStatus:'loading'},{tokenApprovalsStatus:'ready',tokenApprovals:[{token:{address:token},spender,allowanceWei:'1'}]},{sessionKeysSupported:true},{sessionKeys:[{keyAddress:spender,active:true,maxTotal:1n}]},{recoveryState:{supported:true,configured:true}}])assert.notEqual(liveSecurityDisplayKey({...state,...change}),base);
});

function entryApprovalsFixture(clientFactory){
 const source=fs.readFileSync(new URL('../wallet-entry.jsx',import.meta.url),'utf8');
 const names=source.match(/import\s*\{([^}]+)\}\s*from ['"]\.\/utils\/tokens(?:\.js)?['"]/)[1].split(',').map(v=>v.trim());
 const imported=Object.fromEntries(names.map(name=>[name,realTokens[name]]));
 const begin=source.indexOf('async refreshTokenApprovals('),end=source.indexOf('async revokeTokenApproval(',begin);
 assert.ok(begin>=0&&end>begin);const snapshots=[];let snapshot={scope:'',rows:[],status:'idle'};
 const context={...imported,walletRef:{current:state},approvalSequence:{current:0},securityAccountScope,readTokenApprovals,getPublicClient:clientFactory,humanizeUserError:e=>({message:e.message}),setApprovalSnapshot:update=>{snapshot=typeof update==='function'?update(snapshot):update;snapshots.push(snapshot);}};
 const action=vm.runInNewContext('({'+source.slice(begin,end)+'})',context).refreshTokenApprovals;
 return {action,snapshots,get snapshot(){return snapshot;},context};
}
test('real wallet-entry approvals action imports its token helper and reads allowances end to end',async()=>{
 const calls=[];const h=entryApprovalsFixture(()=>({readContract:async args=>{calls.push(args);return 123n;}}));
 const work=h.action();assert.equal(h.snapshots[0].status,'loading');const result=await work;
 assert.equal(typeof h.context.listWalletTokens,'function');assert.ok(calls.length>0);assert.equal(h.snapshot.status,'ready');assert.equal(result.rows.length,calls.length);assert.equal(h.snapshot.error,'');
});
test('real wallet-entry approvals action exits loading on RPC failures and client errors',async()=>{
 const rpc=entryApprovalsFixture(()=>({readContract:async()=>{throw Error('RPC offline');}}));await rpc.action();assert.equal(rpc.snapshot.status,'ready');assert.match(rpc.snapshot.error,/could not be checked/);
 const client=entryApprovalsFixture(()=>{throw Error('RPC setup failed');});await assert.rejects(client.action(),/RPC setup failed/);assert.equal(client.snapshot.status,'error');assert.match(client.snapshot.error,/RPC setup failed/);
});
