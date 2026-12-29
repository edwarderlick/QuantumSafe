import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { encodeFunctionData, encodeEventTopics, encodeAbiParameters, parseAbi } from 'viem';
import { assertUserOpFunds, assertWalletChain, handleOpsGas, nativeCallValue, preflightAccountCall } from './transactionSafety.js';
import { readUserOpOutcome, userOpEvent } from './userOpReceipt.js';

const account = '0x1111111111111111111111111111111111111111';
const oldEp = '0x2222222222222222222222222222222222222222';
const newEp = '0x3333333333333333333333333333333333333333';
const abi = parseAbi(['function execute(address,uint256,bytes)', 'function executeBatch(address[],uint256[],bytes[]) returns (bytes[])']);
const single = (value) => encodeFunctionData({ abi, functionName: 'execute', args: [newEp, value, '0x'] });
const base = { sender: account, callData: single(0n), callGasLimit: 150_000n, verificationGasLimit: 220_000n, preVerificationGas: 60_000n, maxFeePerGas: 1n, paymasterAndData: '0x' };
const client = (balance, deposit = 0n) => ({ getBalance: async () => balance, readContract: async ({ address }) => { assert.equal(address, oldEp); return deposit; } });

describe('shared transaction safety', () => {
  it('counts single and mixed-batch native value', () => {
    assert.equal(nativeCallValue(single(5n)), 5n);
    const batch = encodeFunctionData({ abi, functionName: 'executeBatch', args: [[newEp, oldEp, account], [5n, 0n, 7n], ['0x', '0x1234', '0x']] });
    assert.equal(nativeCallValue(batch), 12n);
    assert.equal(nativeCallValue('0x12345678'), 0n);
    assert.throws(() => nativeCallValue('0xb61d27f6'));
  });
  it('reserves gas after sponsorship falls back to self funding', async () => {
    await assert.rejects(assertUserOpFunds(client(500_000n), { ...base, callData: single(500_000n) }, oldEp), { code: 'ACCOUNT_PREFUND_LOW' });
    await assertUserOpFunds(client(930_000n), { ...base, callData: single(500_000n) }, oldEp);
  });
  it('reads the retired EntryPoint deposit for migration and uses it only for gas', async () => {
    await assertUserOpFunds(client(10n, 430_000n), { ...base, callData: single(10n) }, oldEp);
    await assert.rejects(assertUserOpFunds(client(9n, 1_000_000n), { ...base, callData: single(10n) }, oldEp), { code: 'ACCOUNT_PREFUND_LOW' });
  });
  it('a sponsored call still needs its transfer value but no prefund', async () => {
    const sponsored = { ...base, paymasterAndData: newEp, callData: single(10n) };
    await assertUserOpFunds({ getBalance: async () => 10n, readContract: () => assert.fail('No self-funded deposit read') }, sponsored, oldEp);
    await assert.rejects(assertUserOpFunds(client(9n), sponsored, oldEp), { code: 'ACCOUNT_PREFUND_LOW' });
  });
  it('does not treat an RPC failure as a zero deposit or sufficient balance', async () => {
    await assert.rejects(assertUserOpFunds({ getBalance: async () => { throw new Error('RPC down'); }, readContract: async () => 0n }, base, oldEp), /RPC down/);
  });
  it('sizes the outer transaction for a large Hybrid batch', () => {
    assert.equal(handleOpsGas(base), 3_500_000n);
    const batch = { ...base, callGasLimit: 3_000_000n, verificationGasLimit: 650_000n, preVerificationGas: 100_000n };
    assert.ok(handleOpsGas(batch) > 3_750_000n);
  });
  it('stops if the connected wallet switches networks during the action', async () => {
    await assertWalletChain({ getChainId: async () => 19480 }, 19480);
    await assert.rejects(assertWalletChain({ getChainId: async () => 84532 }, 19480), { code: 'WRONG_NETWORK' });
  });
  it('simulates the exact inner caller and gas and propagates a reverting recipient', async () => {
    let called;
    await preflightAccountCall({ call: async (args) => { called = args; } }, base, oldEp);
    assert.deepEqual(called, { account: oldEp, to: account, data: base.callData, gas: base.callGasLimit });
    await assert.rejects(preflightAccountCall({ call: async () => { throw new Error('recipient rejects value'); } }, base, oldEp), /recipient rejects value/);
  });
});

describe('UserOperation receipt identity', () => {
  const hash = `0x${'ab'.repeat(32)}`;
  const other = `0x${'cd'.repeat(32)}`;
  function log(opHash = hash, address = newEp, success = true) {
    return { address, topics: encodeEventTopics({ abi: [userOpEvent], eventName: 'UserOperationEvent', args: { userOpHash: opHash, sender: account, paymaster: oldEp } }),
      data: encodeAbiParameters([{ type: 'uint256' }, { type: 'bool' }, { type: 'uint256' }, { type: 'uint256' }], [0n, success, 12n, 15n]) };
  }
  it('accepts the exact hash from the expected EntryPoint', () => {
    const result = readUserOpOutcome({ transactionHash: other, logs: [log()] }, hash, newEp);
    assert.equal(result.found, true); assert.equal(result.success, true);
    assert.equal(result.actualGasCost, 12n); assert.equal(result.actualGasUsed, 15n);
  });
  it('never substitutes another operation when the requested hash is absent', () => {
    assert.equal(readUserOpOutcome({ logs: [log(other)] }, hash, newEp).found, false);
  });
  it('rejects matching event data emitted by another contract', () => {
    assert.equal(readUserOpOutcome({ logs: [log(hash, oldEp)] }, hash, newEp).found, false);
  });
  it('preserves an exact operation failure and ignores malformed logs', () => {
    const result = readUserOpOutcome({ logs: [log(hash, newEp, false)] }, hash, newEp);
    assert.equal(result.found, true); assert.equal(result.success, false);
    assert.equal(readUserOpOutcome({ logs: [{ ...log(), data: '0x' }] }, hash, newEp).found, false);
  });
});


describe('receipt-verified submission reporting',()=>{
 const receipt=JSON.parse(fs.readFileSync(new URL('./fixtures/qms-cancel-switch-receipt.json',import.meta.url),'utf8'));
 const opHash='0x4ea398d3ffa9fe2f980bbc1f0bc66fd3b2e81429d6a0dba7a5448135f86438cb';
 const ep='0x03afbaee23525d3ec11790912ef3c05f41db7fae';
 function harness(resultReceipt){
  const source=fs.readFileSync(new URL('../contracts/accountService.js',import.meta.url),'utf8');
  const start=source.indexOf('async function submitSignedUserOp({'),end=source.indexOf('\n/**',start),events=[];
  const context={accountCtx:async()=>({client:{waitForTransactionReceipt:async()=>resultReceipt},addrs:{entryPoint:ep}}),chainCtx:()=>({client:{waitForTransactionReceipt:async()=>resultReceipt}}),getContractAddresses:()=>({entryPoint:ep}),ensureUserOpCanPay:async()=>{},submitHandleOps:async()=>receipt.transactionHash,
   reportTxStage:(stage)=>events.push(stage),receiptFailed:()=>false,readUserOpOutcome:(...args)=>{events.push('verified');return readUserOpOutcome(...args);},maybeClearPendingAfterNonce:async()=>{throw Error('Confirmation must not wait on another nonce read');},readPendingUserOp:()=>null,clearPendingUserOp:()=>{},failUserOp:()=>{throw Error('Account action reverted');},isUnderpricedFeeError:()=>false,sleep:async()=>{},findLandedUserOp:async()=>({found:false}),};
  vm.createContext(context);vm.runInContext(source.slice(start,end),context);return {events,run:()=>context.submitSignedUserOp({walletClient:{account:{address:account}},userOp:{},userOpHash:opHash,ownerAddress:account,chainId:19480,entryPoint:ep,accountAddress:account})};
 }
 it('accepts the supplied successful cancellation receipt and announces success after verification',async()=>{
  const outcome=readUserOpOutcome(receipt,opHash,ep);assert.equal(outcome.success,true);assert.equal(outcome.txHash,receipt.transactionHash);
  const h=harness(receipt);await h.run();assert.deepEqual(h.events,['verified','success']);
 });
 it('never announces success for a mined transaction with a failed inner operation',async()=>{
  const failed=structuredClone(receipt),log=failed.logs.at(-1);
  log.data=encodeAbiParameters([{type:'uint256'},{type:'bool'},{type:'uint256'},{type:'uint256'}],[1n,false,121442850094n,121442n]);
  const h=harness(failed);await assert.rejects(h.run(),/Account action reverted/);assert.ok(!h.events.includes('success'));
 });
});
