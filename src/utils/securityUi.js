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
