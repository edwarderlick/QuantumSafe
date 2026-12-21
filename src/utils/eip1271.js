import { hashMessage, keccak256, toBytes } from 'viem';
import { markLeafSpent, readSpentMap } from './spentLeaves.js';

export const EIP1271_MAGIC = '0x1626ba7e';
export const EIP1271_INVALID = '0xffffffff';
export const hashEip1271Message = (message) => hashMessage(String(message));
export const isEip1271Valid = (value) => String(value).toLowerCase() === EIP1271_MAGIC;

// Domain-separated ledger identifier: an off-chain message is never a retryable
// UserOp, even if someone later supplies the same digest as a transaction hash.
export function messageSpendId(hash) {
  return keccak256(toBytes(`QuantumSafe:EIP1271:${hash.toLowerCase()}`));
}

export async function signAndSpendMessageLeaf({ hash, spend, sign }) {
  const existing = readSpentMap(spend.chainId, spend.account, spend.validator, spend.epoch);
  if (existing[String(spend.leafIndex)]) throw new Error('This message leaf is already spent. Choose a fresh leaf.');
  markLeafSpent({ ...spend, userOpHash: messageSpendId(hash), purpose: 'eip1271' });
  // Persist first. If signing fails, the leaf stays spent conservatively.
  return sign();
}

export function assertMessageSignature(signature) {
  if (typeof signature !== 'string' || !/^0x(?:[0-9a-f]{2})+$/i.test(signature)) throw new Error('Enter a non-empty signature with complete hex bytes.');
  return signature;
}
