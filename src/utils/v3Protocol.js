import { encodeAbiParameters, keccak256 } from 'viem';
export const V3_USEROP_TAG = 'QUANTUMSAFE_USEROP_V3';
export const V3_MESSAGE_TAG = 'QUANTUMSAFE_MESSAGE_V3';
export function protocolParameters(version = 2) {
  if (![1,2,3].includes(Number(version))) throw new Error('Unknown account signing protocol.');
  return { protocolVersion: Number(version), depth: Number(version) === 3 ? 6 : 4, keyCount: Number(version) === 3 ? 64 : 16 };
}
export function accountSigningHash({ protocolVersion = 2, kind = 'userOp', chainId, account, entryPoint, hash }) {
  if (!['userOp','message'].includes(kind)) throw new Error('Unknown signing purpose.');
  if (Number(protocolVersion) !== 3) return hash;
  return keccak256(encodeAbiParameters([{type:'string'},{type:'uint256'},{type:'address'},{type:'address'},{type:'bytes32'}], [kind === 'message' ? V3_MESSAGE_TAG : V3_USEROP_TAG, BigInt(chainId), account, entryPoint, hash]));
}
export function signupProtection(mode = 'ecdsa') {
  if (!['ecdsa','pq','hybrid','mldsa','hybrid-mldsa'].includes(mode)) throw new Error('Choose a supported signing protection.');
  return { mode, needsVault: mode !== 'ecdsa', label: mode === 'mldsa' ? 'ML-DSA (post-quantum)' : mode === 'hybrid-mldsa' ? 'Hybrid ML-DSA + wallet' : mode === 'pq' ? 'W-OTS+' : mode === 'hybrid' ? 'Hybrid' : 'ECDSA', recommended: mode === 'hybrid' };
}
export const supportsAccountMessages = (version, mode) => Number(version) !== 3 || ['ecdsa','mldsa','hybrid-mldsa'].includes(mode);
