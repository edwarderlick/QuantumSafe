# ZKNox public-key preparation

Source: https://github.com/ZKNoxHQ/ETHDILITHIUM
Pinned revision: `eb194b8ab6852992c1366ec3ea0b7cc5a8614007`
Files: `js/utils_mldsa.js`, `js/ntt_mldsa.js`, copied without algorithm changes.
License: MIT, included in `LICENSE`.

QuantumSafe uses `expandPublicKey` to prepare Noble's standard 1,312-byte ML-DSA-44 public key. `../../mlDsa.js` only serializes the returned public fields into the Fireblocks blob layout. Key generation and signing remain in `@noble/post-quantum`; no custom lattice implementation was written.
