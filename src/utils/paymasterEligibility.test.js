import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isPaymasterSenderEligible,
  paymasterRejectReason,
  userOpMaxCost,
} from './paymasterEligibility.js';

describe('paymaster eligibility', () => {
  it('rejects factory accounts when sponsorFactoryAccounts is off and they are not allowlisted', () => {
    assert.equal(
      isPaymasterSenderEligible({
        sponsorFactoryAccounts: false,
        isFactoryAccount: true,
        sponsored: false,
      }),
      false
    );
  });

  it('allows an allowlisted account without factory sponsorship', () => {
    assert.equal(
      isPaymasterSenderEligible({
        sponsored: true,
        sponsorFactoryAccounts: false,
        isFactoryAccount: false,
      }),
      true
    );
  });

  it('allows factory accounts only when that flag is on', () => {
    assert.equal(
      isPaymasterSenderEligible({
        sponsorFactoryAccounts: true,
        isFactoryAccount: true,
      }),
      true
    );
    assert.equal(
      isPaymasterSenderEligible({
        sponsorFactoryAccounts: true,
        isFactoryAccount: false,
      }),
      false
    );
  });

  it('blacklists even when sponsorAll is on', () => {
    assert.equal(
      isPaymasterSenderEligible({
        blacklisted: true,
        sponsorAll: true,
        sponsored: true,
        sponsorFactoryAccounts: true,
        isFactoryAccount: true,
      }),
      false
    );
  });

  it('computes maxCost the same way as the paymaster deposit check', () => {
    assert.equal(
      userOpMaxCost({
        callGasLimit: 400000n,
        verificationGasLimit: 300000n,
        preVerificationGas: 60000n,
        maxFeePerGas: 1_001_000_000n,
      }),
      760760000000000n
    );
  });

  it('returns not-eligible before deposit when the sender is not sponsored', () => {
    assert.equal(
      paymasterRejectReason({
        eligible: false,
        gasLimit: 760000n,
        maxSponsoredGas: 1_200_000n,
        maxCost: 760760000000000n,
        maxOpCost: 10n ** 15n,
        accountOps: 0n,
        maxOpsPerAccount: 10n,
        accountSpent: 0n,
        maxCostPerAccount: 2n * 10n ** 15n,
        deposit: 10n ** 16n,
      }),
      'not-eligible'
    );
  });
});
