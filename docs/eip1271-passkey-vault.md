# EIP-1271 messages and passkey vault unlock

Settings now has a Sign & Verify card and optional passkey controls in the Quantum key backup section. Neither feature sends an on-chain transaction. Existing live v1 ECDSA/PQ accounts use their existing `isValidSignature(bytes32,bytes)` ABI. No address, network, backup version, or deployment change is required.

## Message signing

The displayed digest is viem's EIP-191 `hashMessage(message)` over the UTF-8 message, including empty strings and Unicode. ECDSA wallets sign that message with `personal_sign`; PQ signs the digest with the existing Merkle WOTS format; Hybrid concatenates the 65-byte ECDSA signature and WOTS payload. Both factors authorize the displayed digest. The existing validator also supports the prefixed-bytes32 ECDSA form for compatibility.

The card permits editing the message and signature independently. Verify On-Chain calls the account's existing view function through `eth_call`, showing the exact returned magic value. Valid is `0x1626ba7e`; invalid is `0xffffffff`. Malformed hex is checked before RPC submission. Session-key signing is not offered.

PQ/Hybrid signing requires a ConfirmDialog acknowledging one local WOTS leaf. Signing selects a fresh leaf under the existing account lock, respects damaged-ledger and last-leaf reservations, and persists a spent record **before** generating the signature. The ledger stores `purpose: eip1271` with a domain-separated identifier. Transaction retries never reuse message records. This purpose survives backup export/import and merging; no backup version change is needed. If signature generation fails after reservation, the leaf remains spent conservatively.

EIP-1271 verification never updates on-chain used-leaf state. A view signature can be verified repeatedly while its leaf is unused on-chain; local signing still consumes that leaf permanently. Export a fresh backup after signing and retain its spent-leaf record. These are the validator's existing signatures, so only sign messages whose meaning you understand.

The contract's current `staticcall` implementation already satisfies the requested read-only behavior. Five new Foundry tests exercise ECDSA, PQ, Hybrid, malformed/tampered payloads, repeated view checks, already-spent leaves, and granted session-key rejection across all validators. No Solidity production changes were necessary.

## Passkey unlock

Enrollment verifies the master passphrase against an encrypted local seed, then creates a WebAuthn credential with PRF evaluation requested and user verification required. Registration must return `prf.enabled === true`. Enrollment then performs an authentication ceremony to test that PRF output can be recovered before storing a wrapper. Authentication checks `prf.results.first`; `enabled` is registration-only, as specified by the [W3C PRF extension](https://www.w3.org/TR/webauthn-3/#prf-extension).

The 32-byte PRF output feeds HKDF-SHA256 with a fresh random salt and a vault-specific context, deriving a non-extractable AES-256-GCM key. A separate fresh IV and authenticated vault context protect the wrapped master passphrase. Local storage holds only public credential metadata, salts, IV, vault binding, and ciphertext. Plaintext passphrases and PRF output are never persisted. Temporary byte buffers are cleared where possible; JavaScript strings cannot be reliably zeroized.

Wrappers are scoped by account and chain and bound to an encrypted vault slot. Passphrase changes invalidate candidate wrappers before committing re-encrypted keys. A changed vault binding also invalidates a wrapper, including enrollment/unlock races with a passphrase change. Removing a wrapper leaves the encrypted seeds and authenticator credential intact.

The unlock dialog sends the recovered passphrase through the existing vault-unlock function. Passphrase entry always remains available. Backups still use the master passphrase and retain their existing format; passkey wrappers are not exported. Unsupported browsers/authenticators show a passphrase fallback. Authenticators may require two prompts during enrollment.

## Verification

- Foundry: 75 passed, 0 failed, 0 skipped (70 existing + 5 new).
- Node frontend tests: 222 passed, 0 failed, 0 skipped (196 existing + 26 new).
- Production build: passed; 4,152 modules transformed, with Vite's chunk-size advisory.
- PRF tests mock WebAuthn while exercising real Web Crypto HKDF/AES-GCM. A physical Windows Hello/biometric ceremony was not exercised in this environment.

## Step 4 files

- `contracts/test/QuantumSafe.t.sol`
- `src/components/Eip1271Card.jsx`
- `src/components/SeedVaultDialog.jsx`
- `src/context/WalletContext.jsx`
- `src/contracts/accountService.js`
- `src/crypto/passkeyVault.js`
- `src/crypto/passkeyVault.test.js`
- `src/crypto/seedSession.js`
- `src/wallet-flow-ui.js` (live Sign & Verify and passkey settings; former SettingsPage / PasskeyVaultControls)
- `src/utils/eip1271.js`
- `src/utils/eip1271.test.js`
- `src/utils/spentLeaves.js`
- `package.json`
- `docs/eip1271-passkey-vault.md`
