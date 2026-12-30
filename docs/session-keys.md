# Scoped session keys (roadmap Step 2)

Session grants live in each QuantumSafeAccount. Existing v1 addresses, network
configuration, primary signature formats and the v2 account version are unchanged.
No push, deployment or broadcast was performed.

## Authorization and scope

`addSessionKey` and `revokeSessionKey` use the existing primary-authorized account
flow. Creating a grant under PQ or Hybrid consumes one WOTS leaf. Using a session
never calls the primary validator and consumes no WOTS leaves.

A session accepts only the canonical 132-byte encoding of
`execute(address recipient, uint256 value, bytes(""))`. Self-targets, direct
management calls, executeBatch, non-empty calldata, dirty address bits, alternative
offsets and trailing bytes are rejected. An optional recipient binds the grant to
that address. EIP-1271 does not recognize session signatures because it has no
transfer scope to enforce.

Grants require positive caps, per-transfer <= total, and a valid time window ending
within 30 days. Both window endpoints are inclusive during validation. A key can
only be registered once, preventing a revoked key's old signatures from becoming
valid after re-registration. Revocation takes effect when mined. Existing grants
remain independently bounded by their expiry and budget when the primary
validator changes.

## Signature format

Exactly **89 bytes**: `0x5153534b` (QSSK, 4 bytes), session key address (20 bytes),
ECDSA `r || s || v` (65 bytes). The exact length is disjoint from all three primary
validator formats; primary signatures are not classified by their leading bytes.

The digest is:

```solidity
keccak256(abi.encode("QUANTUMSAFE_SESSION_V1", block.chainid, address(account), userOpHash))
```

The existing `ECDSASignature.check` verifies the named registered key, including
the low-s check and raw/EIP-191 handling. Browser session signing uses raw digest
signing. The canonical EntryPoint UserOperation hash binds nonce and call data.

## Budget accounting

`spent` increases by the native transfer value during valid session validation.
Self-funded operations also reserve
`(callGasLimit + verificationGasLimit + preVerificationGas) * maxFeePerGas` in
`sessionGasReserved`. Their combined amount cannot exceed `maxTotal`. Sponsored
operations do not reserve gas from the account's session budget. This prevents a
session holder from bypassing a transfer cap by spending the account's balance on
fees. Arithmetic is bounded before multiplication and additions.

Reservations are conservative: unused gas allowance is not refunded to the grant,
and a failed recipient execution retains its validation-time spend reservation.
Invalid signatures and scopes write neither counter. EntryPoint nonce protection
prevents successful operation replay.

## Browser integration and v1 fallback

Settings contains the Session Keys card, with primary authorization, on-chain
revocation and local secret clearing through ConfirmDialog / ActionTxModal.
Public metadata is in localStorage; spending secrets are in tab sessionStorage.
Both are scoped by chain ID and smart account. Secrets are never included in PQ
backups or displayed. Closing the tab normally removes its session secrets. Public
entries remain so the owner can still revoke grants after losing a tab secret.
Clearing locally does not revoke on-chain.

Capability detection requires a v2 version **and** `SESSION_KEYS_VERSION() == 1`.
Missing getters on v1 or earlier v2 accounts return unsupported, displaying
“Available on v2 deploy” without calling session management methods.

Native sends can opt into an eligible local session. The selected key remains
selected if it expires or becomes ineligible; sending then stops instead of
falling back to the primary validator. The service re-reads the grant and checks
the fee budget immediately before local signing. An unresolved primary WOTS
UserOp must be resolved before a session send. ERC-20 transfers always use the
primary validator. The connected wallet still submits handleOps and pays its
outer transaction gas.

## Verification

- `forge test` in `contracts/`: **62 passed**, 0 failed, 0 skipped (47 existing + 15 session tests).
- `npm test`: **176 passed**, 0 failed, 0 skipped (157 existing + 19 session tests).
- `npm run build`: successful, **4,146 modules** transformed. Existing dependency annotation and chunk-size warnings remain.

## Files changed for Step 2 (13)

- `contracts/src/core/QuantumSafeAccount.sol`
- `contracts/test/SessionKeys.t.sol`
- `docs/session-keys.md`
- `package.json`
- `src/components/SessionKeysCard.jsx`
- `src/context/WalletContext.jsx`
- `src/contracts/abis.js`
- `src/contracts/accountService.js`
- `src/wallet-flow-ui.js` (live wallet send and settings; former SendTransferPage / SettingsPage)
- `src/utils/sessionKeys.js`
- `src/utils/sessionKeys.test.js`
- `src/utils/v2Account.js`
