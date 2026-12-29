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
]);

export function securityProtectionAction(state, engine) {
  const option = SECURITY_ENGINES.find(item => item.id === engine);
  if (!option) return { disabled: true, label: 'Unavailable' };
  if (!state?.ready || !state?.isConnected || !state?.isCorrectChain || state?.isAccountStateLoading || state?.accountLookupError || state?.mustCreate || !state?.isAccountDeployed) {
    return { disabled: true, label: 'Complete account setup first' };
  }
  if (state.activeValidator === engine) return { disabled: true, label: 'Current protection' };
  if (getTimelockStatus(state.pendingValidatorSwitch).active) return { disabled: true, label: 'Switch pending' };
  return { disabled: false, label: 'Switch to ' + option.label };
}
