import { mustCreateFirst } from './walletGates.js';
import { getTimelockStatus } from './v2Account.js';
import { usesWots } from './hybridValidator.js';

export function mustCreateSecurityAccount(state) {
  return mustCreateFirst(state);
}

export function keyHealthAction(state) {
  if (mustCreateSecurityAccount(state)) return 'create';
  if (state.isV2Account && getTimelockStatus(state.pendingValidatorSwitch).active) return 'pending';
  return usesWots(state.activeValidator) ? 'reseed' : 'enable';
}

export async function createSessionKeyAndRefresh(wallet, policy, onCreated) {
  const result = await wallet.createSessionKeyAction(policy);
  onCreated();
  try {
    await wallet.refreshSessionKeysAction();
    return result;
  } catch {
    // A status-read failure must not turn a mined authorization into a failed transaction.
    return { ...result, sessionRefreshFailed: true };
  }
}

// Presentation levels compare the signing options offered by this wallet.
export const SECURITY_ENGINES = Object.freeze([
  Object.freeze({ id: 'ecdsa', label: 'ECDSA', rating: 'Standard', strength: 1,
    summary: 'Classical signing with your owner wallet.',
    signing: 'Your owner wallet signs the smart-account operation.',
    quantum: 'No. ECDSA is classical signing.',
    backup: 'No additional QuantumSafe key backup. Keep your owner wallet recovery backup safe.',
    bestFor: 'Getting started with familiar wallet approvals.' }),
  Object.freeze({ id: 'pq', label: 'W-OTS+', rating: 'Post-Quantum', strength: 2,
    summary: 'Pure hash-based post-quantum signing.',
    signing: 'One one-time hash key signs the smart-account operation.',
    quantum: 'Yes. Hash-based Winternitz one-time signatures.',
    backup: 'Encrypted backup and passphrase required. Keys come in 16-key batches.',
    bestFor: 'Post-quantum signing with a carefully maintained key backup.' }),
  Object.freeze({ id: 'hybrid', label: 'Hybrid', rating: 'Maximum \u00b7 Recommended', strength: 3,
    summary: 'Dual-layer ECDSA and post-quantum signing.',
    signing: 'Both your owner wallet and one one-time hash key sign the smart-account operation.',
    quantum: 'Yes. Dual-layer ECDSA and hash-based defense.',
    backup: 'Encrypted backup and passphrase required. Keys come in 16-key batches.',
    bestFor: 'Combining owner-wallet authorization with post-quantum signing.' }),
  Object.freeze({ id:'mldsa', label:'ML-DSA (post-quantum)', rating:'Post-Quantum', strength:2,
    summary:'Reusable post-quantum key. About 1.5M verification gas.',
    signing:'Your encrypted ML-DSA-44 key signs. No one-time keys are consumed.',
    quantum:'FIPS 204 ML-DSA-44. Testnet verifier is unaudited.',
    backup:'Encrypted backup and passphrase required. Keep the backup after rotation.',
    bestFor:'Reusable post-quantum signing, including messages.' }),
  Object.freeze({ id:'hybrid-mldsa', label:'Hybrid ML-DSA + wallet', rating:'Dual signature', strength:3,
    summary:'Wallet and reusable key. About 1.6M verification gas.',
    signing:'Both your owner wallet and encrypted ML-DSA-44 key must sign.',
    quantum:'FIPS 204 ML-DSA-44 with ECDSA. Testnet verifier is unaudited.',
    backup:'Encrypted backup and passphrase required, plus your owner wallet backup.',
    bestFor:'Requiring both signatures for operations and messages.' }),
]);

export function securityProtectionAction(state, engine) {
  const option = SECURITY_ENGINES.find(item => item.id === engine);
  if (!option) return { disabled: true, label: 'Unavailable' };
  if (['mldsa','hybrid-mldsa'].includes(engine) && (!state?.mlDsaAvailable || state?.protocolVersion !== 3)) return {disabled:true,label:'Awaiting testnet deployment'};
  if (!state?.ready || !state?.isConnected || !state?.isCorrectChain || state?.isAccountStateLoading || state?.accountLookupError || state?.mustCreate || !state?.isAccountDeployed) {
    return { disabled: true, label: 'Complete account setup first' };
  }
  if (state.activeValidator === engine) return { disabled: true, label: 'Current protection' };
  if (getTimelockStatus(state.pendingValidatorSwitch).active) return { disabled: true, label: 'Switch pending' };
  return { disabled: false, label: 'Switch to ' + option.label };
}
