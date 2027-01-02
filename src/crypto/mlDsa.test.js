import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bytesToHex, hexToBytes, keccak256, encodeFunctionData, parseAbi } from 'viem';
import { generateMlDsaKey, signMlDsa, verifyMlDsa, expandMlDsaPublicKey, mlDsaKeyHash, encodeHybridMlDsaSignature } from './mlDsa.js';
import { createEncryptedMlDsaKey, signFromMlDsaVault, exportMlDsaRecords, validateMlDsaRecord, copyMlDsaRecords } from './mlDsaVault.js';
import { setSeedStorage } from './seedStore.js';
import { buildWotsBackup, restoreWotsBackup, unlockWotsSession, lockWotsSession, getSessionPassphrase, changeWotsPassphrase } from './seedSession.js';
import { signupProtection, accountSigningHash, supportsAccountMessages } from '../utils/v3Protocol.js';
import { validatorSwitchConfig, detectValidatorMode, usesWots, signHybridOwner } from '../utils/hybridValidator.js';
import { SECURITY_ENGINES, securityProtectionAction } from '../utils/securityUi.js';
import { factoryTransactionOwner } from '../utils/accountDiscovery.js';

const fixture=JSON.parse(fs.readFileSync(new URL('../../contracts/v3/test/fixtures/mldsa/noble.json',import.meta.url),'utf8'));
const digest=fixture.hash;
const account=fixture.account;
const passphrase='local automated fixture phrase only';
function memoryStore() {const data=new Map();return {getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),data};}

test('Noble public fixtures, expansion and final FIPS 204 signatures match',()=>{
  const key=hexToBytes(fixture.key.publicKey);
  assert.equal(key.length,1312);
  assert.equal(verifyMlDsa(fixture.key.rawSignature,digest,key),true);
  assert.equal(expandMlDsaPublicKey(key),fixture.key.expandedKey);
  assert.equal(mlDsaKeyHash(key),keccak256(fixture.key.expandedKey));
  assert.equal(verifyMlDsa(fixture.key.rawSignature,`0x${'22'.repeat(32)}`,key),false);
  assert.equal(verifyMlDsa(fixture.otherKey.rawSignature,digest,key),false);
});

test('browser keygen signs repeatedly without consuming a one-time key',()=>{
  const key=generateMlDsaKey();
  try {
    for(let i=0;i<3;i++) assert.equal(verifyMlDsa(signMlDsa(digest,key.secretKey),digest,key.publicKey),true);
    assert.throws(()=>signMlDsa('0x12',key.secretKey),/32-byte/);
  } finally {key.secretKey.fill(0);}
});

test('UserOp and message domains cannot be exchanged, including another account or chain',()=>{
  const params={protocolVersion:3,chainId:19480,account,entryPoint:fixture.entryPoint,hash:digest};
  const pub=hexToBytes(fixture.key.publicKey);
  assert.equal(verifyMlDsa(fixture.key.userOpSignature,accountSigningHash(params),pub),true);
  assert.equal(verifyMlDsa(fixture.key.messageSignature,accountSigningHash(params),pub),false);
  assert.equal(verifyMlDsa(fixture.key.userOpSignature,accountSigningHash({...params,kind:'message'}),pub),false);
  assert.equal(verifyMlDsa(fixture.key.userOpSignature,accountSigningHash({...params,chainId:1}),pub),false);
});

test('encrypted vault backup, fresh-browser restore, unlock, wrong passphrase and metadata integrity',async()=>{
  const storage=memoryStore();setSeedStorage(storage);
  try {
    const record=await createEncryptedMlDsaKey({account,chainId:19480,passphrase,iterations:100000});
    assert.equal(record.algorithm,'ML-DSA-44');
    assert.equal('secretKey' in record,false);
    assert.equal(storage.data.size,1);
    assert.equal(await validateMlDsaRecord(record,passphrase),true);
    await assert.rejects(()=>validateMlDsaRecord(record,'wrong fixture phrase'),{code:'WRONG_PASSPHRASE'});
    const sig=await signFromMlDsaVault({account,chainId:19480,keyHash:record.keyHash,digest,passphrase});
    assert.equal(verifyMlDsa(sig,digest,hexToBytes(record.publicKey)),true);
    const backup=buildWotsBackup({account,candidateIds:[account],chainId:19480});
    assert.equal(backup.batches.length,0);
    assert.equal(backup.mlDsaKeys.length,1);
    setSeedStorage(memoryStore());lockWotsSession();
    await restoreWotsBackup({raw:backup,accountAddress:account,chainId:19480,passphrase});
    await unlockWotsSession({candidateIds:[account],chainId:19480,passphrase});
    assert.equal(Boolean(getSessionPassphrase()),true);
    assert.equal(exportMlDsaRecords([account],19480).length,1);
    const restored=await signFromMlDsaVault({account,chainId:19480,keyHash:record.keyHash,digest,passphrase:getSessionPassphrase()});
    assert.equal(verifyMlDsa(restored,digest,hexToBytes(record.publicKey)),true);
    await assert.rejects(()=>validateMlDsaRecord({...record,publicKey:fixture.otherKey.publicKey},passphrase),{code:'BAD_BACKUP'});
    await assert.rejects(()=>restoreWotsBackup({raw:backup,accountAddress:account,chainId:1,passphrase}),{code:'BAD_BACKUP'});
    await assert.rejects(()=>changeWotsPassphrase({candidateIds:[account],chainId:19480,currentPassphrase:'wrong fixture phrase',newPassphrase:'next local fixture phrase',iterations:100000}),{code:'WRONG_PASSPHRASE'});
    assert.equal(await validateMlDsaRecord(exportMlDsaRecords([account],19480)[0],passphrase),true);
    await changeWotsPassphrase({candidateIds:[account],chainId:19480,currentPassphrase:passphrase,newPassphrase:'next local fixture phrase',iterations:100000});
    assert.equal(await validateMlDsaRecord(exportMlDsaRecords([account],19480)[0],'next local fixture phrase'),true);
    lockWotsSession();
    await assert.rejects(()=>signFromMlDsaVault({account,chainId:19480,keyHash:record.keyHash,digest,passphrase:getSessionPassphrase()}),{code:'SEED_LOCKED'});
  } finally {lockWotsSession();setSeedStorage(null);}
});

test('new protection options preserve defaults, WOTS classification and deployment gate',()=>{
  assert.equal(signupProtection().mode,'ecdsa');
  assert.equal(signupProtection('hybrid').recommended,true);
  for(const mode of ['mldsa','hybrid-mldsa']) {
    assert.equal(signupProtection(mode).needsVault,true);
    assert.equal(usesWots(mode),false);
    assert.equal(supportsAccountMessages(3,mode),true);
    const option=SECURITY_ENGINES.find(e=>e.id===mode);
    assert.ok(option);
    assert.match(option.summary,/verification gas/);
    assert.equal(securityProtectionAction({},mode).disabled,true);
    assert.throws(()=>validatorSwitchConfig(mode,{},account,null,fixture.key.expandedKey),/awaiting deployment/);
  }
  const addresses={mlDsaValidator:'0x0000000000000000000000000000000000004001',hybridMlDsaValidator:'0x0000000000000000000000000000000000004002'};
  assert.equal(detectValidatorMode(addresses.mlDsaValidator,addresses),'mldsa');
  assert.equal(detectValidatorMode(addresses.hybridMlDsaValidator,addresses),'hybrid-mldsa');
  assert.equal(encodeHybridMlDsaSignature(`0x${'00'.repeat(65)}`,fixture.key.rawSignature).length,2+2485*2);
  assert.throws(()=>encodeHybridMlDsaSignature('0x',fixture.key.rawSignature));
  const initial=validatorSwitchConfig('mldsa',addresses,account,null,fixture.key.expandedKey);
  const factory='0x0000000000000000000000000000000000005001';
  const input=encodeFunctionData({abi:parseAbi(['function createAccount(address validator,bytes initData,uint256 salt) returns(address)']),functionName:'createAccount',args:[initial.address,initial.initData,0n]});
  assert.equal(factoryTransactionOwner({to:factory,input},factory).toLowerCase(),account.toLowerCase());
});

test('real frontend UserOp dispatcher signs with the matching encrypted key and both hybrid factors',async()=>{
  setSeedStorage(memoryStore());
  try {
    const record=await createEncryptedMlDsaKey({account,chainId:19480,passphrase,iterations:100000});
    const owner=privateKeyToAccount(generatePrivateKey());
    const addresses={entryPoint:fixture.entryPoint,mlDsaValidator:'0x0000000000000000000000000000000000004001',hybridMlDsaValidator:'0x0000000000000000000000000000000000004002'};
    const source=fs.readFileSync(new URL('../contracts/accountService.js',import.meta.url),'utf8');
    const helperStart=source.indexOf('async function signMlDsaAccountDigest('),helperEnd=source.indexOf('export async function rotateMlDsaAccountKey',helperStart);
    const dispatcherStart=source.indexOf('async function signUserOp({'),dispatcherEnd=source.indexOf('async function maybeClearPendingAfterNonce',dispatcherStart);
    for(const mode of ['mldsa','hybrid-mldsa']) {
      const validator=mode==='mldsa'?addresses.mlDsaValidator:addresses.hybridMlDsaValidator;
      let prepared=0,touched=0;
      const context={accountCtx:async()=>({addrs:addresses,protocolVersion:3,keyCount:64}),accountSigningHash,usesMlDsa:m=>m==='mldsa'||m==='hybrid-mldsa',getPublicClient:()=>({readContract:async r=>r.functionName==='owners'?owner.address:record.keyHash}),getActiveValidator:async()=>validator,MLDSAValidatorABI:[],signHybridOwner,signFromMlDsaVault,mlDsaSession:{getSessionPassphrase:()=>passphrase,touchWotsIdle:()=>touched++},encodeHybridMlDsaSignature};
      vm.createContext(context);vm.runInContext(source.slice(helperStart,helperEnd)+source.slice(dispatcherStart,dispatcherEnd),context);
      const userOp={};
      await context.signUserOp({walletClient:{account:owner,signMessage:args=>owner.signMessage(args)},accountAddress:account,ownerAddress:owner.address,isPq:false,activeMode:mode,userOp,userOpHash:digest,chainId:19480,onBeforeSign:()=>prepared++});
      const wrapped=accountSigningHash({protocolVersion:3,kind:'userOp',chainId:19480,account,entryPoint:addresses.entryPoint,hash:digest});
      const signature=mode==='mldsa'?userOp.signature:'0x'+userOp.signature.slice(2+65*2);
      assert.equal(verifyMlDsa(signature,wrapped,hexToBytes(record.publicKey)),true);
      assert.equal(userOp.signature.length,2+(mode==='mldsa'?2420:2485)*2);
      assert.equal(prepared,1);assert.equal(touched,1);
    }
  } finally {setSeedStorage(null);}
});

test('new-account backup restores without the temporary preparation identity',async()=>{
  setSeedStorage(memoryStore());
  try {
    const temporary='0x0000000000000000000000000000000000009001';
    await createEncryptedMlDsaKey({account:temporary,chainId:19480,passphrase,iterations:100000});
    copyMlDsaRecords(temporary,account,19480);
    const backup=buildWotsBackup({account,candidateIds:[account,temporary],chainId:19480});
    assert.equal(backup.mlDsaKeys.length,1);
    assert.equal(backup.mlDsaKeys[0].account,account);
    setSeedStorage(memoryStore());
    await restoreWotsBackup({raw:backup,accountAddress:account,relatedAddresses:[],chainId:19480,passphrase});
    assert.equal(exportMlDsaRecords([account],19480).length,1);
  } finally {setSeedStorage(null);}
});

test('EntryPoint availability has no signing-state dependency and full preparation applies ML-DSA gas floors',async()=>{
 const source=fs.readFileSync(new URL('../contracts/accountService.js',import.meta.url),'utf8');
 const live=source.slice(source.indexOf('export async function assertEntryPointLive('),source.indexOf('export function isHashFallbackAccount(')).replace('export ','');
 const prepare=source.slice(source.indexOf('async function prepareAndSignUserOp('),source.indexOf('async function submitSignedUserOp('));
 for(const mode of ['mldsa','hybrid-mldsa','ecdsa']){
  const addresses={entryPoint:fixture.entryPoint,ecdsaValidator:'0x0000000000000000000000000000000000004000',mlDsaValidator:'0x0000000000000000000000000000000000004001',hybridMlDsaValidator:'0x0000000000000000000000000000000000004002'};
  const validator=mode==='mldsa'?addresses.mlDsaValidator:mode==='hybrid-mldsa'?addresses.hybridMlDsaValidator:addresses.ecdsaValidator;
  const context={DEFAULT_CHAIN_ID:19480,chainCtx:()=>({addrs:addresses,cfg:{}}),hasCode:async()=>true,accountCtx:async()=>({addrs:addresses,protocolVersion:3}),getActiveValidator:async()=>validator,detectValidatorMode,usesWots,usesMlDsa:m=>['mldsa','hybrid-mldsa'].includes(m),mlDsaVerificationGas:m=>m==='mldsa'?1500000n:1600000n,assertAccountRoute:async()=>{},getAccountEntryPoint:async()=>addresses.entryPoint,readPendingUserOp:()=>null,getNonceOrThrow:async()=>0n,userOpGasFees:async()=>({maxFeePerGas:1n,maxPriorityFeePerGas:1n}),ensureUserOpCanPay:async()=>{},getPublicClient:()=>({}),preflightAccountCall:async()=>{},assertWalletChain:async()=>{},computeUserOpHash:async()=>digest,signUserOp:async({userOp})=>{userOp.signature='0x01';}};
  vm.createContext(context);vm.runInContext(live+prepare,context);await context.assertEntryPointLive();
  const result=await context.prepareAndSignUserOp({accountAddress:account,isPq:false,callData:'0x1234',callGasLimit:100000n,verificationGasLimit:200000n,preVerificationGas:60000n,paymasterAndData:'0x'});
  assert.equal(result.userOp.verificationGasLimit,mode==='mldsa'?1500000n:mode==='hybrid-mldsa'?1600000n:200000n);
  assert.equal(result.userOp.preVerificationGas,mode==='ecdsa'?60000n:99792n);
 }
});

test('exporting a locked ML-DSA backup unlocks before sealing wallet extras',async()=>{
 const source=fs.readFileSync(new URL('../context/WalletContext.jsx',import.meta.url),'utf8');const body=source.slice(source.indexOf('  const backupWotsKeyAction ='),source.indexOf('  const enablePasskeyUnlockAction ='));
 let unlocked=false,downloaded=false;
 const context={requireLiveAccount:()=>{},promptBackupFilename:async()=> 'test-backup.json',backupFileName:()=> 'backup.json',smartAccountAddress:account,activeChainId:19480,wotsIds:()=>[account],MAX_WOTS_BATCH:64,listWotsBatches:()=>[],exportMlDsaRecords:()=>[{keyHash:digest}],isWotsUnlocked:()=>unlocked,ensureWotsPrepared:async purpose=>{assert.equal(purpose,'sign');unlocked=true;},buildWotsBackup:()=>({account}),sealBackupWalletExtras:async doc=>{assert.equal(unlocked,true);return doc;},downloadWotsBackup:()=>{downloaded=true;}};
 vm.createContext(context);await vm.runInContext(body+';backupWotsKeyAction()',context);assert.equal(downloaded,true);
});
