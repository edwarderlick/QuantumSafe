# Fireblocks ML-DSA-44 verifier

Source: https://github.com/fireblocks-labs/evm-ml-dsa-verifier
Pinned revision: `cca262b537a5ac2ee55efb427e5c61de0308e566`
License: MIT, reproduced in `LICENSE`. Copyright notices remain in each source.

QuantumSafe changes are compatibility changes only:

- Pin the verifier entry contract to Solidity 0.8.30. Dependencies accept 0.8.24 so the shared interface can be consumed by existing v3 modules.
- Replace three `MCOPY` operations with byte-exact memory-copy loops, allowing the existing Shanghai EVM target. No lattice, NTT, signature decoding, SHAKE, or verification algorithm was changed.
- Build the verifier separately with via-IR and 10,000 optimizer runs. Existing accounts, factory, validators, and paymaster retain Solidity 0.8.24 and 200 runs.
- The unmodified, code-hash-pinned helper runtime is `f1600_170.hex` beside these sources. It is public executable code, not key material.

Keys use upstream's expanded format: `tr (64) || t1hat (4096) || Ahat (16384)`. A STOP byte is prepended by `MLDSAPublicKey`. The validator commits to this expanded key; it does not claim to prove on-chain that an arbitrary caller's expansion corresponds to a particular 1,312-byte standard encoding. QuantumSafe's browser prepares it from the standard Noble public key using pinned ZKNox expansion code, and validates that relationship when unlocking/restoring/signing.

This is unaudited research code. QMS Testnet only.
