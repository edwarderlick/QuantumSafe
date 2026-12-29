# QuantumSafe v3 contracts report

Status: deployed to QMS Testnet (19480) with Samir approval on 29 December 2026. Smoke test passed. Not independently audited.

Workspace: `D:\QuantumSafe-v3\contracts`. The original project and premium wallet were not edited.
The contracts tree was copied without `.env` files, nested Git metadata, caches, old build outputs,
or historical broadcast/deployment logs. No secrets were read. No RPC, fork, broadcast, commit,
push, deployment, or on-chain transaction was used for this work. Foundry creates ephemeral
signing identities in memory; no private key values are embedded in source, logs, or tests.

## Security changes

| Finding | Implementation and reason |
| --- | --- |
| QS-H1 | Primary account signatures now sign `keccak256(abi.encode("QUANTUMSAFE_USEROP_V3", chainId, account, entryPoint, canonicalUserOpHash))`. EIP-1271 uses the different `QUANTUMSAFE_MESSAGE_V3` purpose over the supplied message hash. Raw and EIP-191 ECDSA recovery operate only on the purpose-specific digest. Session signatures retain their independent session domain. |
| QS-M1 | Retained the existing shared `handleOps`/withdrawal reentrancy guard. Reject zero beneficiary, sender, deposit account and withdrawal destination; undeployed senders; malformed or non-contract paymasters; zero gas limits; gas fields above 120 bits; priority fee above max fee. Verification and postOp calls have gas budgets. Prefund uses maximum fee, is checked after validation, then reserved before execution. Settlement includes measured postOp gas and refunds unused deposit. An insufficient prefund cannot silently undercharge. |
| QS-M3 | Recovery set/replacement and clearing increment the recovery epoch. Every installed recovery root is permanently retired for that account in that validator, so clearing/replacing cannot reset its consumed-leaf history by reinstalling it. Daily roots cannot reuse recovery roots, and recovery roots cannot reuse daily roots. Recovery signatures bind chain, validator, account, recovery epoch, daily epoch and the new root. Added `clearRecoveryRoot()` and its event. |
| QS-M4 | Added shared addressed WOTS+ chaining with a public seed, OTS leaf address, chain index and absolute step address. Independent PRF key and mask outputs are derived for each step; the current value is XOR-masked before keyed hashing. Both HashBasedValidator and HybridValidator use the same code. |
| QS-L1 to QS-L3 | Added deployed-code/zero-address checks for EntryPoint and validators, strict init lengths, leaf and chain bounds, switch-pending/same-validator checks, timestamp bounds and zero transfer targets. Existing switch/init/rotation/recovery/session events are retained; recovery clearing and paymaster sponsorship/blacklist/budget changes now emit explicit events. |

The salted chain follows the key/mask construction in [RFC 8391, section 3.1.2](https://www.rfc-editor.org/rfc/rfc8391.html#section-3.1.2).
This is a **custom Keccak-256 parameterization**, with the project's Merkle/leaf compression,
not an RFC XMSS parameter set, a FIPS certification, or a cryptographic audit.
The independent test implementation builds the 32-byte ADRS using integer shifts and compares
against the production chaining library. It also supplies valid signature vectors.

Hybrid atomic rotation now binds the next-root commitment in **both** factors, including the
ECDSA owner factor. Altering the next root cannot retain a valid owner signature.

### Intentional EIP-1271 limitation

ECDSA EIP-1271 message signatures remain supported under the new message domain.
PQ and Hybrid message signatures are explicitly unsupported in this draft: EIP-1271's
read-only check cannot consume an OTS key, so repeated message signing with the same leaf is
unsafe. `supportsMessageSignatures()` exposes this policy, and the account returns the invalid
magic value for unsupported modules. `checkSignature()` on the PQ module is for transaction
simulation only. Never use that view helper as permission to reuse a signing leaf.

## Key batches and wire format

- `MERKLE_DEPTH = 6` and `MAX_KEYS = 1 << MERKLE_DEPTH` are defined in HashBasedValidator.
  Changing depth updates proof types and accepted lengths at compile time; frontend constants
  and persisted backup schemas must change alongside it.
- A batch has **64 keys**, indices 0 through 63. Consumption uses a per-epoch counter rather
  than scanning storage, with the existing per-leaf mapping retained for replay enforcement.
- Exactly the final *unused* leaf is reserved for atomic rotation, regardless of its index.
  That gives 63 ordinary operations followed by a rotation-authorizing operation; index 63
  is exercised as the last key in tests. The final operation can also carry normal calldata.
- PQ payload: `index(32) | publicSeed(32) | 67 OTS elements(2144) | 6 siblings(192)` = **2400 bytes**.
  Optional nonzero next root adds 32 bytes, for 2432 bytes. Other lengths are rejected.
- Hybrid prepends canonical 65-byte ECDSA: **2465 or 2497 bytes**.
- Recovery uses the 2400-byte payload without an atomic next root. Single-key and unsalted v2
  signatures are no longer accepted. This is a breaking version, not a migration of old secrets.
- Leaf commitment: `keccak256(abi.encode(publicSeed, leafIndex, endpoints[67]))`.
  The salt and leaf index are therefore authenticated by the Merkle root.
- Generate independent random OTS secrets and a fresh public seed for every independent batch.
  Never share secret material between daily, recovery, different accounts or different validators.

## Creation and arbitrary contract calls

Factory creation already accepted an initial validator. v3 preserves that API and tests all three
choices at creation, without any initial timelock:

| Initial protection | initData |
| --- | --- |
| ECDSA | `abi.encode(owner)` |
| W-OTS+ | `abi.encode(merkleRoot)` |
| Hybrid | `abi.encode(owner, merkleRoot)` |

CREATE2 prediction and idempotent creation are tested. Every later validator switch on an
existing account still requires proposal, the exact initData commitment, and **24 hours**.
Cancellation remains available. Only one pending proposal may exist at a time.

`execute` and `executeBatch` retain generic contract calls and calldata, without `tx.origin`
or an EOA-only rule. The existing 20-call batch cap and false-return ERC-20 batch protection
remain. Delegated spending keys deliberately remain limited to plain native transfers and
cannot authorize arbitrary contract calls or account management.

## Validation and gas

Final results (2026-12-29, Foundry 1.9.0, Solidity 0.8.24):

| Check | Result | Evidence in contracts/ |
| --- | --- | --- |
| Copied baseline `forge test --offline` | 75 passed, 0 failed | `baseline-tests.txt` |
| Final `forge build --offline --sizes` | PASS, all production runtimes below 24,576 bytes | `build-final.txt` |
| Final `forge test --offline` | **93 passed, 0 failed, 0 skipped**, 3 suites | `tests-final.txt` |
| Five fuzz tests, 256 runs each | **1,280 fuzz cases passed** | `tests-final.txt` |
| Matched-depth gas benchmark, `-vv` | PASS | `gas-v3.txt` |
| `forge fmt --check src test` | PASS, exit 0 | `format-check.txt` |

Build emits compiler/lint warnings, including existing disabled-method mutability,
explicit bounded casts and test timestamp mutation suggestions. These are not test failures.
No claim of a warning-free lint audit is made.

| Module validation, identical digest | Local measured gas |
| --- | ---: |
| ECDSA | **11,891** |
| Salted WOTS+, 16-key batch, test-only depth 4 | **965,349** |
| Salted WOTS+, 64-key batch, production depth 6 | **969,549** |
| Depth-6 increase over depth 4 | **4,200 (about 0.44%)** |

For this fixture, 64-key WOTS+ costs about 81.5 times ECDSA module validation. The
benchmark's whole-test gas number includes local vector generation and deployments and is
**not** the cost of a wallet transaction. Use the call-scope numbers above for this comparison.
Payloads are 2,336 bytes at depth 4 and 2,400 at depth 6; calldata pricing adds further costs.

| Production contract | Runtime bytes |
| --- | ---: |
| EntryPoint | 6,545 |
| ECDSAValidator | 1,294 |
| HashBasedValidator | 8,812 |
| HybridValidator | 10,034 |
| QuantumSafeAccount | 10,931 |
| QuantumSafeAccountFactory | 12,940 |
| BasicPaymaster | 4,681 |

The copied baseline had 75 passing tests. Its still-valid behaviors are preserved, including
rewriting the three old unsalted single-key fixtures as 64-leaf Merkle fixtures.
New tests cover both signature-domain replay directions, account/chain separation, reentrancy,
zero beneficiary, gas/paymaster edge cases and rollback, all 64 leaves with reserved-last-key
rotation, tampering/reuse, recovery replacement/clearing, factory modes, timelocks, generic
contract/batch execution, bounds and security events. Five fuzz tests use 256 runs each for
message separation, malformed signatures, native amounts, addressed chains and WOTS tampering.

Gas comparison uses identical salted implementations with depth 4 and depth 6. The depth-4
contract is test-only and generated from production source by changing just the contract name,
imports and depth. It is not an unsalted v2-versus-salted-v3 comparison. Call-scope measurements
include module validation and state consumption, not deployment, key generation, complete
EntryPoint execution or transaction calldata fees. Digest digits and warm/cold storage affect
actual costs, so these are reproducible local measurements, not network gas estimates.

## Contracts and future deployment order

**This order was executed on QMS Testnet only after Samir approval. Do not redeploy or use another network without new authorization.**

1. `EntryPoint`; its constructor creates the trusted `SenderCreator` helper.
2. `ECDSAValidator`, `HashBasedValidator`, `HybridValidator` (independent deployments).
3. `QuantumSafeAccountFactory(entryPoint)`.
4. Optional `BasicPaymaster(entryPoint, owner, factory)`, with sponsor-all and factory sponsorship
   off by default. Set operator-approved caps/allowlist and fund only after authorization.
5. Create individual `QuantumSafeAccount` instances through the factory using the chosen mode.

`WotsPlus` is a new internal library, inlined into validators; it needs no separate deployment.
`ECDSASignature` is also internal. `IValidator` gains the message-signature capability method.
The custom EntryPoint and interfaces are compiled with Solidity 0.8.24, optimizer 200,
via IR, Shanghai EVM. The account version is `3.0.0-quantum-safe`.

Never deploy `test/bench/HashBasedValidator16.sol` or any test fixture. Copied legacy broadcast
scripts and the old PowerShell deploy helper are disabled reference text in `legacy-reference`.
Their old addresses are not v3 deployments. QMS-only deployment scripts were subsequently added for the authorized deployment below.

## Frontend changes needed later

1. Add a v3 network/deployment manifest only after authorized deployments. Rebuild ABI files and
   CREATE2 predictions; account/factory bytecode changes mean old addresses cannot be reused.
   Existing v2 accounts do not upgrade in place.
2. Add v3 purpose-domain signing using the account's `userOpSigningHash` and `messageSigningHash`.
   Session signatures use their existing separate domain, not the primary UserOp wrapper.
3. Implement the exact addressed key/mask chain, 64-key generation, depth-6 proofs, public-seed
   transport and new signature lengths locally. Do not broadcast secret seeds to the contract's
   `computePublicKeyRoot` eth_call helper. Keep signing keys off RPC and logs.
4. Version encrypted backups for the new salted format. Reject v2 secrets as v3 imports and
   regenerate independent material. Persist public seed, depth, validator, root, epoch and
   leaf consumption metadata; ensure old backups cannot rewind one-time-key state.
5. Update counters/warnings/reserved-last-key UX for 64 keys. Pre-generate a fresh independent
   next batch before the last key is needed. Hybrid's ECDSA factor must bind atomic next roots.
6. Offer ECDSA/W-OTS+/Hybrid during creation while retaining delayed switching afterwards.
   Support recovery clearing and never offer retired roots for reuse.
7. Gate dApp message signing with `supportsMessageSignatures`. Explain that PQ/Hybrid EIP-1271
   signing is unavailable in this draft instead of falling back to owner-only signing.
8. Update estimates/prefund to maximum fee and the paymaster multiplier. The BasicPaymaster
   lifetime sponsorship counter conservatively consumes the reserved maximum per operation,
   whereas EntryPoint charges measured cost and refunds unused deposit. Show those as distinct
   values; GasSponsored is the measured pre-postOp cost, not the final EntryPoint charge.
9. Keep generic execution available for future bridge contracts. This work adds no bridge,
   route, RPC integration or production transfer capability.

## Known limits

- Testnet/local draft only, not independently audited. Passing tests is not a proof of security.
  The custom WOTS+ parameterization and EntryPoint require specialist review before use with value.
- This EntryPoint is the project's custom unpacked-UserOperation implementation, not a drop-in
  replacement for an audited canonical ERC-4337 release. Beneficiary fees remain withdrawable
  deposit credits, not immediate native payouts. Failed postOp reverts the bundle; there is no
  canonical second postOp retry or aggregator/stake/simulation compatibility claim.
- PQ/Hybrid EIP-1271 is unsupported, as explained above. Delegated session keys are classical
  ECDSA capabilities: while active, their scoped transfers are not protected by PQ signatures.
- Recovery rotates the daily PQ root in its validator; it does not replace a Hybrid owner,
  clear sessions, change the active validator or cancel pending switches. Review those separately.
- Root retirement is enforced per account, per validator. Client software must prevent secret
  or tree reuse across different validators/accounts. Commitments alone cannot prove that a
  user supplied 64 independent random secret keys or a usable fresh root.
- Solidity helpers that accept raw OTS seeds must only be used with public test vectors or local
  eth_call contexts. Production key generation belongs in reviewed client-side cryptography.
- No live-chain, bundler, paymaster service, frontend or wallet integration has been changed or
  exercised. Network-specific gas estimates and authorized testnet integration come later.


## Workspace file map

Behavioral contract changes: `src/core/QuantumSafeAccount.sol`, `src/core/EntryPoint.sol`,
`src/factory/QuantumSafeAccountFactory.sol`, `src/validators/HashBasedValidator.sol`,
`src/validators/HybridValidator.sol`, `src/validators/ECDSAValidator.sol`,
`src/interfaces/IValidator.sol`, `src/paymasters/BasicPaymaster.sol`.

New production library: `src/validators/WotsPlus.sol`.
Tests: migrated `test/QuantumSafe.t.sol`, `test/SessionKeys.t.sol`; new `test/V3Security.t.sol`,
plus generated test-only `test/bench/HashBasedValidator16.sol`.
Other Solidity files were formatted without intentional behavior changes.

Offline build settings: `foundry.toml`. Safe local instructions: `README.md` and `script/README.md`.
Reproducible comparison generator: `script/generate-gas-comparator.py`.
Migration notes: `MIGRATION-TESTS.md`. Generated Foundry artifacts remain under `out/` and `cache/`.


## Deployed addresses

Samir authorized QMS Testnet only. Deployment completed on **29 December 2026 (IST)**.
Chain ID: **19480**. RPC: `https://rpc.testnet.qms.finance`. No other network was used.

Public deployer: `0xc3cF7A6fbbf39cb04353fb4ba2F13A76854e1bdf`. Starting balance: **0.066915786533822768 QMS**.
Remaining balance after deployment and smoke test: **0.040486621397607723 QMS**.

Preflight build and all **93 tests passed before any broadcast**. The post-deployment build
and all **93 tests also passed**. Simulation estimated **13,423,586 gas** and
**0.001444701523105632 QMS** in gas fees. It included a 0.02 QMS paymaster
deposit and used a separate 0.01 QMS smoke reserve for the balance check.

| Contract | Address | Creation transaction | Block | QMSScan source |
| --- | --- | --- | ---: | --- |
| EntryPoint | [`0x80b02dfad89fbf69b69c4ffcccf218a3aaad7396`](https://testnet.qmsscan.io/address/0x80b02dfad89fbf69b69c4ffcccf218a3aaad7396) | [`0x1084dd62c5a0eeaceb4b0422c3bad34cd6d8c021002fed35cf2009799bc151dd`](https://testnet.qmsscan.io/tx/0x1084dd62c5a0eeaceb4b0422c3bad34cd6d8c021002fed35cf2009799bc151dd) | 247152 | verified |
| SenderCreator | [`0x6947a23c13d6f0222dd5277c724cfbfedebc1b22`](https://testnet.qmsscan.io/address/0x6947a23c13d6f0222dd5277c724cfbfedebc1b22) | [`0x1084dd62c5a0eeaceb4b0422c3bad34cd6d8c021002fed35cf2009799bc151dd`](https://testnet.qmsscan.io/tx/0x1084dd62c5a0eeaceb4b0422c3bad34cd6d8c021002fed35cf2009799bc151dd) | 247152 | failed |
| ECDSAValidator | [`0x69e001645d57da9e8422c90ac2041bd70cacce5a`](https://testnet.qmsscan.io/address/0x69e001645d57da9e8422c90ac2041bd70cacce5a) | [`0xcdb0abbda9082a822d8bb91df8ecc36c3e70fed3966fbf35491369d92fd3d5b8`](https://testnet.qmsscan.io/tx/0xcdb0abbda9082a822d8bb91df8ecc36c3e70fed3966fbf35491369d92fd3d5b8) | 247154 | failed |
| HashBasedValidator | [`0xe9fc870d131421e9f32d3cb48bbc397b73f07c65`](https://testnet.qmsscan.io/address/0xe9fc870d131421e9f32d3cb48bbc397b73f07c65) | [`0x76839c771daa06858f0e0bfba3fda6b477035ffce906c77c5411278a0835709e`](https://testnet.qmsscan.io/tx/0x76839c771daa06858f0e0bfba3fda6b477035ffce906c77c5411278a0835709e) | 247157 | verified |
| HybridValidator | [`0x35b2ff179177934c2734b5e2f42f0238d0260044`](https://testnet.qmsscan.io/address/0x35b2ff179177934c2734b5e2f42f0238d0260044) | [`0x2712a05c0399e0afcb2b44e3eab06c1fe5aadbb1852c30a335f02254c9160abe`](https://testnet.qmsscan.io/tx/0x2712a05c0399e0afcb2b44e3eab06c1fe5aadbb1852c30a335f02254c9160abe) | 247160 | verified |
| AccountFactory | [`0x0f3df29caa2ceb10f3c5e078962339b0c053ec17`](https://testnet.qmsscan.io/address/0x0f3df29caa2ceb10f3c5e078962339b0c053ec17) | [`0x1298887806da6678d18983786931cf94582c069c311f5ed55ae61236c84a6a9b`](https://testnet.qmsscan.io/tx/0x1298887806da6678d18983786931cf94582c069c311f5ed55ae61236c84a6a9b) | 247162 | verified |
| BasicPaymaster | [`0x4a24c2f1e1bda0f767898749747bdd0c82f15413`](https://testnet.qmsscan.io/address/0x4a24c2f1e1bda0f767898749747bdd0c82f15413) | [`0xceb7c761432b890f67d43c1d639b01e8ad9960bd296502c5fc7df2e380d9634c`](https://testnet.qmsscan.io/tx/0xceb7c761432b890f67d43c1d639b01e8ad9960bd296502c5fc7df2e380d9634c) | 247165 | verified |
| QuantumSafeAccount | [`0x146f16662fba2033b8b4EecF349B8273dFea7135`](https://testnet.qmsscan.io/address/0x146f16662fba2033b8b4EecF349B8273dFea7135) | [`0x0afcf81596fc1e5a3764b4a37a4bb2fe15a17602817aa2eb46a79684b6dd12bf`](https://testnet.qmsscan.io/tx/0x0afcf81596fc1e5a3764b4a37a4bb2fe15a17602817aa2eb46a79684b6dd12bf) | 247183 | verified |

SenderCreator is created internally by EntryPoint's constructor and shares its transaction.
QuantumSafeAccount is the fresh throwaway smoke account, created internally by the factory.
WotsPlus and ECDSASignature are internal libraries and require no deployment.

All **8 runtimes match the local compiled artifacts**, with constructor immutable fields
normalized and separately checked. All **13 receipts** were fetched from QMS RPC and checked.
Factory/account, EntryPoint/SenderCreator, validator depth and paymaster links are verified.
The factory is modular: validators are selected per account, not stored in global validator slots.

### Funding and smoke transactions

| Action | Transaction | Block | Result |
| --- | --- | ---: | --- |
| Paymaster deposit 0.02 QMS | [`0x4c639863ccbd3f934f5764953ee55e238eac70648d5e8c7d34af88fea53bc3cd`](https://testnet.qmsscan.io/tx/0x4c639863ccbd3f934f5764953ee55e238eac70648d5e8c7d34af88fea53bc3cd) | 247168 | Success |
| FundSmokeAccount | [`0xbeda6389829b43a7773c5a63ed9788889587de90290db1e9118f476931696f0d`](https://testnet.qmsscan.io/tx/0xbeda6389829b43a7773c5a63ed9788889587de90290db1e9118f476931696f0d) | 247186 | Success |
| TinyNativeTransferAttemptFailed | [`0xea1844f228fee0cc9333de80685e7ef1b515484f56718887531ca80a09a6cb50`](https://testnet.qmsscan.io/tx/0xea1844f228fee0cc9333de80685e7ef1b515484f56718887531ca80a09a6cb50) | 247188 | Reverted, retained in spend total |
| TinyNativeTransfer | [`0x39cc2b8b3cbb4d8da50ed821e608d28d2c49f7f9e7fcdf95bea8eed0c61969f2`](https://testnet.qmsscan.io/tx/0x39cc2b8b3cbb4d8da50ed821e608d28d2c49f7f9e7fcdf95bea8eed0c61969f2) | 247209 | Success |
| ProposeProtectionSwitch | [`0x802034dbabaef6a7221e096505d2cde3d5feab4ac6d870acf3a887eca3db6175`](https://testnet.qmsscan.io/tx/0x802034dbabaef6a7221e096505d2cde3d5feab4ac6d870acf3a887eca3db6175) | 247211 | Success |
| CancelProtectionSwitch | [`0xa0959533d76ee38243b1a27db457ee1ee5246e93f81530b39a637cf9a22f330e`](https://testnet.qmsscan.io/tx/0xa0959533d76ee38243b1a27db457ee1ee5246e93f81530b39a637cf9a22f330e) | 247212 | Success |

The paymaster deposit is **0.02 QMS**, below the 0.2 QMS limit. `sponsorAll=false` and
`sponsorFactoryAccounts=false` remain unchanged; the smoke account was not allowlisted.
Smoke UserOps were self-funded, so the paymaster deposit remains exactly 0.02 QMS.

Fresh throwaway owner and transfer recipient: `0x8c5B5B00C09EBE8006e2474aaCDB37AafDF92874`.
This is a new ephemeral identity, not Samir's main wallet. Its secret was kept only in memory
and was not written. The tiny native transfer was **0.000001 QMS**, and both its receipt
and successful inner UserOperation event were checked.

A switch to W-OTS+ was proposed. On-chain `executeAfter` equals proposal block time +
**86,400 seconds**. Early activation via a read-only `eth_call` reverted with
`QuantumSafeAccount: validator switch timelocked`. No activation transaction was sent.
The proposal was then cancelled, and the account remains ECDSA with no pending switch.
Final smart-account UserOp nonce: **3**.

The first transfer attempt reverted because Foundry used an outer transaction gas limit of
237,959, below EntryPoint's reserve for the declared call gas. The same signed operation
passed a read-only call with sufficient gas. It was retried with an explicit **1,000,000**
outer gas limit. Already-signed public UserOps completed the test; no owner key recovery or
key persistence was needed. The failed transaction and its gas cost remain recorded above.
Future bundlers/scripts must estimate the complete EntryPoint gas envelope, not multiply
only the measured execution consumption. Production contract code was not changed after deployment.

### Actual costs and test-account limits

- Infrastructure gas: **0.001110921303474675 QMS**.
- Paymaster deposit: **0.02 QMS**.
- Conservative smoke outlay, including 0.005 QMS funding, all outer gas and the failed attempt:
  **0.00531824383274037 QMS**, below 0.1 QMS.
- Total deployer outlay: **0.026429165136215045 QMS**.
- Remaining deployer balance: **0.040486621397607723 QMS**.

The throwaway account still has 0.004855514885804486 QMS and
0.000095726373268669 QMS in its EntryPoint deposit. Its owner holds the
0.000001 QMS test transfer. These are disposable test funds: the ephemeral owner key was
not saved. The deployer also has 0.000047758740926845 QMS in
withdrawable EntryPoint beneficiary credit; no withdrawal was performed.

### Source verification and saved evidence

**6/8 contracts have verified source on QMSScan.**
SenderCreator and ECDSAValidator verification attempts were rate-limited by the explorer;
SenderCreator's v2 source endpoint was also unavailable. These are explorer limitations,
not bytecode/wiring check failures. Per-contract responses are retained in the manifest.
No additional network/provider or paid API credential was used.

Canonical deployment record: `D:\QuantumSafe-v3\deployments\qms-testnet-v3.json`.
Local evidence: `preflight-build.txt`, `preflight-tests.txt`, `simulation-public.json`,
`postdeployment-build.txt`, `postdeployment-tests.txt`, `final-chain-audit.json` and Foundry
public broadcast receipts. Deployment and smoke scripts are restricted to chain 19480.
Both original workspaces were left unchanged; no commit, push, frontend update or mainnet
action occurred. The contracts remain an unaudited testnet draft.
