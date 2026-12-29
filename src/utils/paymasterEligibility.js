/** Mirrors BasicPaymaster._isEligible and validatePaymasterUserOp caps (view-only). */

export function isPaymasterSenderEligible({
  blacklisted = false,
  sponsorAll = false,
  sponsored = false,
  sponsorFactoryAccounts = false,
  isFactoryAccount = false,
} = {}) {
  if (blacklisted) return false;
  if (sponsorAll) return true;
  if (sponsored) return true;
  return !!(sponsorFactoryAccounts && isFactoryAccount);
}

export function userOpMaxCost(userOp) {
  const gas =
    BigInt(userOp.callGasLimit) +
    BigInt(userOp.verificationGasLimit) * (userOp.protocolVersion === 3 && userOp.paymasterAndData && userOp.paymasterAndData !== '0x' ? 3n : 1n) +
    BigInt(userOp.preVerificationGas);
  return gas * BigInt(userOp.maxFeePerGas);
}

export function paymasterRejectReason({
  eligible,
  gasLimit,
  maxSponsoredGas,
  maxCost,
  maxOpCost,
  accountOps,
  maxOpsPerAccount,
  accountSpent,
  maxCostPerAccount,
  deposit,
} = {}) {
  if (!eligible) return 'not-eligible';
  if (gasLimit > maxSponsoredGas) return 'gas-cap';
  if (maxCost > maxOpCost) return 'op-cost-cap';
  if (accountOps >= maxOpsPerAccount) return 'ops-cap';
  if (accountSpent > maxCostPerAccount || maxCost > maxCostPerAccount - accountSpent) return 'account-cost-cap';
  if (deposit < maxCost) return 'deposit-low';
  return null;
}
