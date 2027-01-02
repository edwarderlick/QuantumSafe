import { generationForValidator, DEFAULT_CHAIN_ID } from '../contracts/addresses.js';
import { concatHex, encodeAbiParameters, isAddress, recoverMessageAddress, size, sliceHex } from 'viem';

const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export const usesWots = (mode) => mode === 'pq' || mode === 'hybrid';
export const validatorLabel = (mode) => mode === 'mldsa' ? 'ML-DSA (post-quantum)' : mode === 'hybrid-mldsa' ? 'Hybrid ML-DSA + wallet' : mode === 'hybrid' ? 'Hybrid (ECDSA + WOTS)' : mode === 'pq' ? 'Winternitz OTS' : 'ECDSA';

export function hybridAvailable(addresses = {}) {
  return !!addresses.hybridValidator && isAddress(addresses.hybridValidator) && !/^0x0{40}$/i.test(addresses.hybridValidator);
}

export function detectValidatorMode(validator, addresses = {}) {
  if (same(validator, addresses.mlDsaValidator)) return 'mldsa';
  if (same(validator, addresses.hybridMlDsaValidator)) return 'hybrid-mldsa';
  if (hybridAvailable(addresses) && same(validator, addresses.hybridValidator)) return 'hybrid';
  if (same(validator, addresses.hashBasedValidator)) return 'pq';
  if (same(validator, addresses.ecdsaValidator)) return 'ecdsa';
  const known = generationForValidator(DEFAULT_CHAIN_ID, validator);
  if (known && known !== addresses) { if (same(validator, known.hybridValidator)) return 'hybrid'; if (same(validator,known.hashBasedValidator)) return 'pq'; if (same(validator,known.ecdsaValidator)) return 'ecdsa'; }
  return 'unknown';
}

function validHex(value) {
  return typeof value === 'string' && /^0x(?:[0-9a-f]{2})*$/i.test(value);
}

// Solidity wire format: r(32) || s(32) || v(1) || Merkle WOTS(2304 or 2336).
export function encodeHybridSignature(ecdsaSig, wotsSig, protocolVersion = 2) {
  if (!validHex(ecdsaSig) || size(ecdsaSig) !== 65) throw new Error('Expected 65-byte ECDSA signature');
  if (!validHex(wotsSig) || !(Number(protocolVersion) === 3 ? [2400,2432] : [2304,2336]).includes(size(wotsSig))) throw new Error('Expected Merkle WOTS signature (2304 or 2336 bytes)');
  if (BigInt(sliceHex(wotsSig, 0, 32)) >= (Number(protocolVersion) === 3 ? 64n : 16n)) throw new Error('Invalid WOTS leaf index');
  return concatHex([ecdsaSig, wotsSig]);
}

export function decodeHybridSignature(signature, protocolVersion = 2) {
  if (!validHex(signature) || !(Number(protocolVersion) === 3 ? [2465,2497] : [2369,2401]).includes(size(signature))) throw new Error('Invalid hybrid signature length');
  const ecdsaSig = sliceHex(signature, 0, 65);
  const wotsSig = sliceHex(signature, 65);
  encodeHybridSignature(ecdsaSig, wotsSig, protocolVersion);
  return { ecdsaSig, wotsSig };
}

// Complete wallet approval and verify its returned signature before revealing a WOTS leaf.
export async function signHybridOwner({ walletClient, ownerAddress, registeredOwner, userOpHash, onBeforeEcdsaSign, actionName = 'action' }) {
  if (!same(ownerAddress, registeredOwner)) throw new Error('Connect the registered Hybrid ECDSA owner wallet.');
  if (typeof onBeforeEcdsaSign === 'function') await onBeforeEcdsaSign(actionName);
  const signature = await walletClient.signMessage({
    account: walletClient.account || ownerAddress,
    message: { raw: userOpHash },
  });
  const signer = await recoverMessageAddress({ message: { raw: userOpHash }, signature });
  if (!same(signer, registeredOwner)) throw new Error('Hybrid ECDSA signature does not match the registered owner.');
  return signature;
}

export function validatorSwitchConfig(mode, addresses, owner, merkleRoot, expandedPublicKey) {
  if (mode === 'mldsa' || mode === 'hybrid-mldsa') {
    const address = addresses[mode === 'mldsa' ? 'mlDsaValidator' : 'hybridMlDsaValidator'];
    if (!address || !isAddress(address) || /^0x0{40}$/i.test(address)) throw new Error('ML-DSA is awaiting deployment on this network.');
    if (!validHex(expandedPublicKey) || size(expandedPublicKey) !== 20544) throw new Error('Prepare and back up your ML-DSA key first.');
    return {address, initData:encodeAbiParameters([{type:'address'},{type:'bytes'}],[owner,expandedPublicKey])};
  }
  if (!['ecdsa', 'pq', 'hybrid'].includes(mode)) throw new Error('Unknown validator mode');
  if (mode === 'hybrid' && !hybridAvailable(addresses)) throw new Error('Hybrid is available on v2 deploy');
  const address = mode === 'hybrid' ? addresses.hybridValidator : mode === 'pq' ? addresses.hashBasedValidator : addresses.ecdsaValidator;
  const initData = mode === 'hybrid'
    ? encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [owner, merkleRoot])
    : mode === 'pq' ? encodeAbiParameters([{ type: 'bytes32' }], [merkleRoot])
    : encodeAbiParameters([{ type: 'address' }], [owner]);
  return { address, initData };
}
