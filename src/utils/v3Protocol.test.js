import {usesMlDsa} from '../crypto/mlDsa.js';
import vm from 'node:vm';
import {bindRotationDigest} from '../crypto/wots.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {keccak256,encodeAbiParameters,concatHex,sliceHex,size,toHex} from 'viem';
import {accountSigningHash,protocolParameters,signupProtection,supportsAccountMessages} from './v3Protocol.js';
import {QMS_CHAIN_ID,CONTRACT_ADDRESSES,QMS_V2_CONTRACTS,generationForEntryPoint,operationalEntryPoint,generationForValidator} from '../contracts/addresses.js';
import {accountCtx,getPublicClient} from '../contracts/accountService.js';
import {buildBatchFromSeed,signWotsBatchDigest,saltedWotsChain,computeDigits,getMerkleProof} from '../crypto/wots.js';
import {encodeHybridSignature,validatorSwitchConfig} from './hybridValidator.js';
import {selectLeafIndex,markLeafSpent,setSpentLeafStorage,readSpentMap,summarizeSpentLeaves} from './spentLeaves.js';
import {userOpMaxCost} from './paymasterEligibility.js';
const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/v3-wots-foundry.json',import.meta.url)));
const clientFixture=JSON.parse(fs.readFileSync(new URL('./fixtures/v3-client-batch.json',import.meta.url)));
const owner='0x1111111111111111111111111111111111111111', other='0x2222222222222222222222222222222222222222';
const input={protocolVersion:3,chainId:19480,account:owner,entryPoint:CONTRACT_ADDRESSES.entryPoint,hash:'0x'+'ab'.repeat(32)};
function recoverRoot(signature,digest){
 const index=Number(BigInt(sliceHex(signature,0,32))),seed=sliceHex(signature,32,64),digits=computeDigits(digest);
 const ends=digits.map((n,i)=>saltedWotsChain(sliceHex(signature,64+i*32,96+i*32),seed,index,i,n,15-n));
 let root=keccak256(encodeAbiParameters([{type:'bytes32'},{type:'uint256'},{type:'bytes32[67]'}],[seed,BigInt(index),ends]));
 for(let i=0;i<6;i++){const proof=sliceHex(signature,2208+i*32,2240+i*32);root=keccak256(concatHex((index>>i)&1?[proof,root]:[root,proof]));}
 return root;
}
test('v3 hashes match Solidity abi.encode and isolate every signing domain',()=>{
 for(const kind of ['userOp','message']){const expected=keccak256(encodeAbiParameters([{type:'string'},{type:'uint256'},{type:'address'},{type:'address'},{type:'bytes32'}],[kind==='userOp'?'QUANTUMSAFE_USEROP_V3':'QUANTUMSAFE_MESSAGE_V3',19480n,owner,input.entryPoint,input.hash]));assert.equal(accountSigningHash({...input,kind}),expected);}
 const original=accountSigningHash(input);
 for(const patch of [{kind:'message'},{chainId:1},{account:other},{entryPoint:QMS_V2_CONTRACTS.entryPoint},{hash:'0x'+'cd'.repeat(32)}])assert.notEqual(accountSigningHash({...input,...patch}),original);
 assert.equal(accountSigningHash({...input,protocolVersion:2}),input.hash);
});
test('current v3 suite and operational v2 route independently; unknown EntryPoints fail closed',async()=>{
 assert.equal(generationForEntryPoint(19480,CONTRACT_ADDRESSES.entryPoint).protocolVersion,3);
 assert.equal(generationForEntryPoint(19480,QMS_V2_CONTRACTS.entryPoint).protocolVersion,2);
 assert.equal(operationalEntryPoint(19480,QMS_V2_CONTRACTS.entryPoint),true);
 assert.equal(generationForEntryPoint(19480,other),null);
 assert.equal(generationForValidator(19480,QMS_V2_CONTRACTS.hybridValidator).protocolVersion,2);
 const client=getPublicClient(19480),read=client.readContract;
 try{client.readContract=async({functionName,args,address})=>{assert.equal(functionName,'entryPoint');return address===owner?QMS_V2_CONTRACTS.entryPoint:address===other?CONTRACT_ADDRESSES.entryPoint:'0x'+'00'.repeat(20);};
 const old=await accountCtx(owner,19480),next=await accountCtx(other,19480);
 assert.equal(old.addrs.entryPoint,QMS_V2_CONTRACTS.entryPoint);assert.equal(old.keyCount,16);assert.equal(next.keyCount,64);assert.equal(next.depth,6);
 await assert.rejects(accountCtx('0x3333333333333333333333333333333333333333',19480),/identify this account generation/);
 }finally{client.readContract=read;}
});
test('salted chains and full signature reproduce the public Foundry fixture',()=>{
 const ends=fixture.seeds.map((seed,i)=>saltedWotsChain(seed,fixture.publicSeed,63,i,0,15));
 assert.equal(keccak256(encodeAbiParameters([{type:'bytes32'},{type:'uint256'},{type:'bytes32[67]'}],[fixture.publicSeed,63n,ends])),fixture.leaf);
 assert.equal(recoverRoot(fixture.signature,fixture.digest),fixture.root);
 const tampered=sliceHex(fixture.signature,0,100)+'00'+sliceHex(fixture.signature,101).slice(2);assert.notEqual(recoverRoot(tampered,fixture.digest),fixture.root);
 assert.notEqual(saltedWotsChain(fixture.seeds[0],fixture.publicSeed,63,0,0,1),saltedWotsChain(fixture.seeds[0],fixture.publicSeed,62,0,0,1));
});
test('64-key batch, six-node proofs and leaf 63 match the Solidity-verified client vector',()=>{
 const batch=buildBatchFromSeed(clientFixture.seed,owner,1,3);
 assert.equal(batch.otsRoots.length,64);assert.equal(batch.depth,6);assert.equal(batch.merkleRoot,clientFixture.root);
 assert.equal(batch.otsRoots[0],clientFixture.firstLeaf);assert.equal(batch.otsRoots[63],clientFixture.lastLeaf);
 for(let leaf=0;leaf<64;leaf++){let root=batch.otsRoots[leaf];for(const [i,p]of getMerkleProof(batch,leaf).entries())root=keccak256(concatHex((leaf>>i)&1?[p,root]:[root,p]));assert.equal(root,batch.merkleRoot);}
 const sig=signWotsBatchDigest(batch,63,clientFixture.digest);assert.equal(sig,clientFixture.signature);assert.equal(size(sig),2400);assert.equal(recoverRoot(sig,clientFixture.digest),batch.merkleRoot);
 assert.equal(size(encodeHybridSignature('0x'+'11'.repeat(64)+'1b',sig,3)),2465);assert.throws(()=>encodeHybridSignature('0x'+'11'.repeat(64)+'1b',sig,2));
 assert.throws(()=>signWotsBatchDigest(batch,64,clientFixture.digest));
 const legacy=buildBatchFromSeed(clientFixture.seed,owner,2,2);assert.equal(legacy.otsRoots.length,16);assert.equal(size(signWotsBatchDigest(legacy,15,clientFixture.digest)),2304);assert.notEqual(legacy.merkleRoot,batch.merkleRoot);
});
test('64-leaf ledger reserves the final available key and prevents reuse',()=>{
 const used=Array(64).fill(true);used[63]=false;
 assert.throws(()=>selectLeafIndex({onChainUsed:used,reserveLast:true}),{code:'LAST_LEAF_RESERVED'});
 assert.equal(selectLeafIndex({onChainUsed:used,reserveLast:false}).leafIndex,63);
 const storage=new Map();setSpentLeafStorage({getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)});
 const args={chainId:19480,account:owner,validator:CONTRACT_ADDRESSES.hashBasedValidator,epoch:1,leafIndex:63,keyCount:64,userOpHash:input.hash};
 try{markLeafSpent(args);assert.throws(()=>markLeafSpent({...args,userOpHash:'0x'+'cd'.repeat(32)}),{code:'LEAF_REUSE_BLOCKED'});assert.equal(summarizeSpentLeaves(used,readSpentMap(19480,owner,args.validator,1)).remaining,0);}finally{setSpentLeafStorage(null);}
});
test('signup requires a vault for PQ/Hybrid and initializes the selected validator directly',()=>{
 for(const mode of ['ecdsa','pq','hybrid']){const choice=signupProtection(mode),config=validatorSwitchConfig(mode,CONTRACT_ADDRESSES,owner,clientFixture.root);assert.equal(choice.needsVault,mode!=='ecdsa');assert.equal(config.address,CONTRACT_ADDRESSES[mode==='pq'?'hashBasedValidator':mode==='hybrid'?'hybridValidator':'ecdsaValidator']);assert.equal(size(config.initData),mode==='hybrid'?64:32);}
 assert.equal(signupProtection('hybrid').recommended,true);assert.throws(()=>signupProtection('unknown'));assert.deepEqual(protocolParameters(3),{protocolVersion:3,depth:6,keyCount:64});
 assert.equal(supportsAccountMessages(3,'pq'),false);assert.equal(supportsAccountMessages(3,'hybrid'),false);assert.equal(supportsAccountMessages(3,'ecdsa'),true);assert.equal(supportsAccountMessages(2,'pq'),true);
});
test('v3 sponsored prefund includes all three verification gas allowances; v2 unchanged',()=>{
 const op={protocolVersion:3,callGasLimit:100n,verificationGasLimit:200n,preVerificationGas:50n,maxFeePerGas:2n,paymasterAndData:other};assert.equal(userOpMaxCost(op),1500n);assert.equal(userOpMaxCost({...op,protocolVersion:2}),700n);assert.equal(userOpMaxCost({...op,paymasterAndData:'0x'}),700n);
});

test('real primary signing dispatcher wraps v3 only, binds both Hybrid factors, and keeps canonical retry hashes',async()=>{
 const source=fs.readFileSync(new URL('../contracts/accountService.js',import.meta.url),'utf8'),start=source.indexOf('async function signUserOp({'),end=source.indexOf('async function maybeClearPendingAfterNonce',start);
 for(const protocolVersion of [2,3])for(const hybrid of [false,true])for(const rotating of [false,true]){
  const suite=protocolVersion===3?CONTRACT_ADDRESSES:QMS_V2_CONTRACTS,seen={};const root='0x'+'44'.repeat(32),next=rotating?'0x'+'55'.repeat(32):undefined;
  const context={accountCtx:async()=>({addrs:suite,protocolVersion,keyCount:protocolVersion===3?64:16}),accountSigningHash,bindRotationDigest,getPublicClient:()=>({readContract:async()=>owner}),ECDSAValidatorABI:[],signHybridOwner:async args=>{seen.owner=args.userOpHash;return '0x'+'11'.repeat(64)+'1b';},resolveWotsSigningContext:async()=>({seedId:owner,batchNumber:1,merkleRoot:root}),withWotsAccountLock:async(_c,_a,fn)=>fn(),requireSessionSeed:()=>{},getStoredBatch:()=>({merkleRoot:root}),selectWotsLeafForHash:async()=>({leafIndex:protocolVersion===3?63:0,epoch:1,validator:suite.hybridValidator}),markLeafSpent:args=>{seen.spend=args;},signWotsUserOp:(_seed,_batch,_leaf,hash)=>{seen.pq=hash;return protocolVersion===3?clientFixture.signature:'0x'+'00'.repeat(2304);},encodeHybridSignature,wotsRootMismatchError:()=>Error('Mismatch')};
  Object.assign(context,{usesMlDsa});vm.createContext(context);vm.runInContext(source.slice(start,end),context);
  const userOp={};await context.signUserOp({walletClient:{signMessage:async args=>{seen.owner=args.message.raw;return '0x'+'11'.repeat(64)+'1b';}},accountAddress:owner,ownerAddress:owner,isPq:hybrid,hashBasedValidator:hybrid?suite.hybridValidator:undefined,userOp,userOpHash:input.hash,nextKeyCommitment:next,chainId:19480});
  const wrapped=accountSigningHash({...input,protocolVersion,entryPoint:suite.entryPoint});
  assert.equal(seen.owner,hybrid&&protocolVersion===3?bindRotationDigest(wrapped,next):wrapped);
  if(hybrid){assert.equal(seen.pq,wrapped);assert.equal(seen.spend.userOpHash,input.hash);assert.equal(seen.spend.keyCount,protocolVersion===3?64:16);}assert.ok(userOp.signature);
 }
});
import {createRandomEncryptedSeed,buildWotsBackup,sealBackupWalletExtras,lockWotsSession,restoreWotsBackup} from '../crypto/seedSession.js';
import {setSeedStorage,readBatchMeta} from '../crypto/seedStore.js';
import {generatePQKeyBatch,findWotsBatchForRoot,getStoredBatch,cachedTreeMatchesSeed} from '../crypto/wots.js';
test('encrypted v3 backups restore with the salted tree and 64-key format intact',async()=>{
 const storage=()=>{const map=new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k),get length(){return map.size},key:i=>[...map.keys()][i]??null};};
 const first=storage();setSeedStorage(first);setSpentLeafStorage(first);const passphrase='Public un-funded fixture passphrase';
 try{
  await createRandomEncryptedSeed({accountAddress:owner,batchNumber:1,chainId:19480,passphrase,iterations:100000});const initial=generatePQKeyBatch(owner,1,19480,3);
  const doc=await sealBackupWalletExtras(buildWotsBackup({account:owner,candidateIds:[owner],chainId:19480}),passphrase);
  assert.equal(doc.batches[0].protocolVersion,3);assert.equal(readBatchMeta(owner,1,19480).accountSeed,undefined);
  const corrupted={...initial,layers:initial.layers.map(layer=>[...layer])};corrupted.layers[2][0]='0x'+'55'.repeat(32);assert.equal(cachedTreeMatchesSeed(corrupted,initial.accountSeed),false);
  lockWotsSession();const fresh=storage();setSeedStorage(fresh);setSpentLeafStorage(fresh);await restoreWotsBackup({raw:doc,passphrase,accountAddress:owner,chainId:19480});
  const found=findWotsBatchForRoot(initial.merkleRoot,[owner],256,19480);assert.equal(found.batchNumber,1);const restored=getStoredBatch(owner,1,19480,3);assert.equal(restored.merkleRoot,initial.merkleRoot);assert.equal(restored.otsRoots.length,64);assert.throws(()=>getStoredBatch(owner,1,19480,2),/another account generation/);
 }finally{lockWotsSession();setSeedStorage(null);setSpentLeafStorage(null);}
});
