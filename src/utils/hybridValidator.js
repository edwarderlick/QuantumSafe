import { concatHex, encodeAbiParameters, isAddress, recoverMessageAddress, size, sliceHex } from 'viem';

const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export const usesWots = (mode) => mode === 'pq' || mode === 'hybrid';
export const validatorLabel = (mode) => mode === 'hybrid' ? 'Hybrid (ECDSA + WOTS)' : mode === 'pq' ? 'Winternitz OTS' : 'ECDSA';

export function hybridAvailable(addresses = {}) {
  return !!addresses.hybridValidator && isAddress(addresses.hybridValidator) && !/^0x0{40}$/i.test(addresses.hybridValidator);
}

export function detectValidatorMode(validator, addresses = {}) {
  if (hybridAvailable(addresses) && same(validator, addresses.hybridValidator)) return 'hybrid';
  if (same(validator, addresses.hashBasedValidator)) return 'pq';
  if (same(validator, addresses.ecdsaValidator)) return 'ecdsa';
  return 'unknown';
}

function validHex(value) {
  return typeof value === 'string' && /^0x(?:[0-9a-f]{2})*$/i.test(value);
}

// Solidity wire format: r(32) || s(32) || v(1) || Merkle WOTS(2304 or 2336).
export function encodeHybridSignature(ecdsaSig, wotsSig) {
  if (!validHex(ecdsaSig) || size(ecdsaSig) !== 65) throw new Error('Expected 65-byte ECDSA signature');
  if (!validHex(wotsSig) || ![2304, 2336].includes(size(wotsSig))) throw new Error('Expected Merkle WOTS signature (2304 or 2336 bytes)');
  if (BigInt(sliceHex(wotsSig, 0, 32)) >= 16n) throw new Error('Invalid WOTS leaf index');
  return concatHex([ecdsaSig, wotsSig]);
}

export function decodeHybridSignature(signature) {
  if (!validHex(signature) || ![2369, 2401].includes(size(signature))) throw new Error('Invalid hybrid signature length');
  const ecdsaSig = sliceHex(signature, 0, 65);
  const wotsSig = sliceHex(signature, 65);
  encodeHybridSignature(ecdsaSig, wotsSig);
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

export function validatorSwitchConfig(mode, addresses, owner, merkleRoot) {
  if (!['ecdsa', 'pq', 'hybrid'].includes(mode)) throw new Error('Unknown validator mode');
  if (mode === 'hybrid' && !hybridAvailable(addresses)) throw new Error('Hybrid is available on v2 deploy');
  const address = mode === 'hybrid' ? addresses.hybridValidator : mode === 'pq' ? addresses.hashBasedValidator : addresses.ecdsaValidator;
  const initData = mode === 'hybrid'
    ? encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [owner, merkleRoot])
    : mode === 'pq' ? encodeAbiParameters([{ type: 'bytes32' }], [merkleRoot])
    : encodeAbiParameters([{ type: 'address' }], [owner]);
  return { address, initData };
}
