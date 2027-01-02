import { parseAbi } from 'viem';
export const MLDSAValidatorABI = parseAbi([
  'function ownerRecoveryEnabled(address) view returns(bool)',
  'function setOwnerRecoveryEnabled(bool enabled)',
  'event OwnerRecoveryUpdated(address indexed account,bool enabled)',
  'function owners(address) view returns(address)',
  'function publicKeys(address) view returns(address)',
  'function publicKeyHashes(address) view returns(bytes32)',
  'function keyVersions(address) view returns(uint256)',
  'function pendingRotations(address) view returns(bytes32 keyHash,uint64 executeAfter)',
  'function rotateKey(bytes expandedKey)',
  'function proposeKeyRotation(address account,bytes32 keyHash)',
  'function executeKeyRotation(address account,bytes expandedKey)',
  'function cancelKeyRotation(address account)',
]);
