# Hybrid validator

Hybrid requires ECDSA **and** Merkle Winternitz OTS for every UserOperation.
`HybridValidator` implements the existing `IValidator` interface, so live v1
accounts can use their instant switch and v2 accounts use the existing 24-hour
propose/execute flow. No account, EntryPoint, factory, or live address is changed.

## Configuration and wire format

- Initialization: `abi.encode(address owner, bytes32 merkleRoot)` (exactly 64 bytes).
- Signature: `ECDSA r (32) || s (32) || v (1) || WOTS payload`.
- The WOTS payload is exactly 2304 bytes: uint256 leaf index, 67 bytes32 chain
  elements, then four bytes32 Merkle siblings. A 32-byte next-root commitment
  may follow, making the payload 2336 bytes. Total Hybrid size: 2369 or 2401 bytes.
- ECDSA signs the canonical UserOperation hash, raw or EIP-191 as in the existing
  ECDSA validator. WOTS signs that hash, or `keccak256(abi.encode(userOpHash,
  nextRoot))` when a nonzero next root is present, exactly as in HashBasedValidator.
- Single-key WOTS, partial fields and trailing padding are rejected. Index range
  is 0–15. ECDSA checks run before WOTS verification and state mutation.

`checkSignature` and the account's EIP-1271 `isValidSignature` never consume a
leaf. Stateful validation requires the account caller. Epochs, replay protection,
atomic rotation, last-leaf reserve, root history, and offline recovery use the
existing HashBasedValidator implementation. ECDSA parsing is shared through
`ECDSASignature`; the original ECDSA validator keeps its view ABI and behavior.

## Frontend and deployment preparation

The deploy script emits `hybridValidator` alongside the existing addresses. It
has only been edited; no deployment or broadcast was performed.

The QMS config defaults to `hybridValidator: null`. Set
`VITE_QMS_HYBRID_VALIDATOR` to the deployed Hybrid module address when it is ready.
The Security page otherwise shows a disabled “Available on v2 deploy” option.
Other network enablement flags and all live v1 addresses remain unchanged.

Use a **fresh tree whenever switching between PQ and Hybrid**. The modules have
independent leaf storage; a tree previously revealed in one module must never be
installed in another. The frontend uses the existing globally tracked installed
batch metadata to prepare the next batch and backs it up before switching.

Hybrid signing finishes owner-wallet approval and verifies that signature before
revealing a local WOTS leaf. The spent-leaf ledger is keyed by chain, account,
validator and epoch. It stores the full combined signature; pending UserOps reuse
that exact signature instead of revealing another leaf. Signing reserves a local
leaf even when a transaction does not mine; the existing pending-operation and
abandonment flows remain applicable.

Frontend coverage uses the repository's existing `node --test` runner via
`npm test`; this repository does not configure Vitest.

## Verification

- `forge test` in `contracts/`: 47 passed, 0 failed, 0 skipped (39 existing + 8 Hybrid).
- `npm test`: 157 passed, 0 failed, 0 skipped (139 existing + 18 Hybrid).
- `npm run build`: successful; 4144 modules transformed. Dependency annotation and chunk-size warnings remain.
- `forge build --skip test`: deployment scripts and contracts compile successfully; no script execution or broadcast.

## Changed files (26)

- `contracts/script/Deploy.s.sol`
- `contracts/src/validators/ECDSASignature.sol`
- `contracts/src/validators/ECDSAValidator.sol`
- `contracts/src/validators/HashBasedValidator.sol`
- `contracts/src/validators/HybridValidator.sol`
- `contracts/test/QuantumSafe.t.sol`
- `docs/hybrid-validator.md`
- `package.json`
- `src/components/Layout.jsx`
- `src/components/ReseedFlow.jsx`
- `src/components/WalletModal.jsx`
- `src/components/ui.jsx`
- `src/context/WalletContext.jsx`
- `src/contracts/abis.js`
- `src/contracts/accountService.js`
- `src/contracts/addresses.js`
- `src/pages/CreateAccountPage.jsx`
- `src/pages/DashboardPage.jsx`
- `src/pages/SendTransferPage.jsx`
- `src/pages/SettingsPage.jsx`
- `src/pages/ValidatorSwitchPage.jsx`
- `src/utils/hybridValidator.js`
- `src/utils/hybridValidator.test.js`
- `src/utils/pqState.js`
- `src/utils/v2Account.js`
- `src/utils/walletGates.js`
