// Offline, public fixtures only. Ephemeral secret material is never serialized.
import fs from 'node:fs';
import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';
import { bytesToHex, hexToBytes, encodeAbiParameters, keccak256, encodeFunctionData } from 'viem';
import { accountSigningHash } from '../src/utils/v3Protocol.js';
import { expandMlDsaPublicKey } from '../src/crypto/mlDsa.js';

const account = '0x0000000000000000000000000000000000001001';
const entryPoint = '0x0000000000000000000000000000000000002001';
const chainId = 19480;
const hash = `0x${'11'.repeat(32)}`;
const callData = encodeFunctionData({ abi: [{ type:'function', name:'execute', inputs:[{type:'address'},{type:'uint256'},{type:'bytes'}],outputs:[]}], functionName:'execute', args:['0x0000000000000000000000000000000000003001',0n,'0x'] });
const hashForGas = (gas, data=callData, callGas=100000n, preGas=100000n) => {
  const packed = encodeAbiParameters([{type:'address'}, ...Array(1).fill({type:'uint256'}), ...Array(2).fill({type:'bytes32'}), ...Array(5).fill({type:'uint256'}), {type:'bytes32'}],
    [account,0n,keccak256('0x'),keccak256(data),callGas,gas,preGas,1000000000n,1000000000n,keccak256('0x')]);
  return keccak256(encodeAbiParameters([{type:'bytes32'},{type:'address'},{type:'uint256'}],[keccak256(packed),entryPoint,BigInt(chainId)]));
};
const domain = (kind, h=hash) => accountSigningHash({ protocolVersion:3,kind,chainId,account,entryPoint,hash:h });
const recoveryCallData=encodeFunctionData({abi:[{type:'function',name:'execute',inputs:[{type:'address'},{type:'uint256'},{type:'bytes'}],outputs:[]}],functionName:'execute',args:['0x0000000000000000000000000000000000004001',0n,encodeFunctionData({abi:[{type:'function',name:'setOwnerRecoveryEnabled',inputs:[{type:'bool'}],outputs:[]}],functionName:'setOwnerRecoveryEnabled',args:[false]})]});
const generate = (rotationCallData) => {
  const key = ml_dsa44.keygen();
  try {
    const sign = digest => bytesToHex(ml_dsa44.sign(hexToBytes(digest),key.secretKey,{extraEntropy:false}));
    return {publicKey:bytesToHex(key.publicKey), expandedKey:expandMlDsaPublicKey(key.publicKey), rawSignature:sign(hash), recoverySignature:sign(domain('userOp',hashForGas(1500000n,recoveryCallData,200000n))), userOpSignature:sign(domain('userOp')), messageSignature:sign(domain('message')), fullUserOpSignature:sign(domain('userOp',hashForGas(1500000n))), hybridUserOpSignature:sign(domain('userOp',hashForGas(1600000n))), ...(rotationCallData?{rotationSignature:sign(domain('userOp',hashForGas(1500000n,rotationCallData,6000000n,450000n)))}:{})};
  } finally { key.secretKey.fill(0); }
};
const otherKey=generate();
const rotateData=encodeFunctionData({abi:[{type:'function',name:'rotateKey',inputs:[{type:'bytes'}],outputs:[]}],functionName:'rotateKey',args:[otherKey.expandedKey]});
const rotationCallData=encodeFunctionData({abi:[{type:'function',name:'execute',inputs:[{type:'address'},{type:'uint256'},{type:'bytes'}],outputs:[]}],functionName:'execute',args:['0x0000000000000000000000000000000000004001',0n,rotateData]});
const fixture = {generator:'@noble/post-quantum 0.8.2 ml_dsa44, FIPS 204 pure, empty context',account,entryPoint,chainId,hash,callData,recoveryCallData,rotationCallData,rotationOpHash:hashForGas(1500000n,rotationCallData,6000000n,450000n),userOpHash:hashForGas(1500000n),hybridUserOpHash:hashForGas(1600000n),key:generate(rotationCallData),otherKey};
fs.writeFileSync(new URL('../contracts/v3/test/fixtures/mldsa/noble.json',import.meta.url),JSON.stringify(fixture,null,2)+'\n');
console.log('Generated public ML-DSA-44 interoperability fixtures. No secret key or seed was saved.');
