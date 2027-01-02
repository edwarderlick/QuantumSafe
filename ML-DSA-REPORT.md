# ML-DSA-44 for QuantumSafe v3

Worktree: `ui-redesign-taiko`. Deployed and live-tested on **QMS Testnet, chain 19480**, under Samir's explicit authorization. The frontend now contains the two runtime-verified validator addresses. Master and paymaster settings were not changed. Full addresses, receipts, verification links, test evidence and limits are recorded in the Live deployment section.

## Verifier decision

| | ZKNox ETHDILITHIUM | Fireblocks evm-ml-dsa-verifier |
|---|---|---|
| Reviewed revision | `eb194b8ab6852992c1366ec3ea0b7cc5a8614007` | `cca262b537a5ac2ee55efb427e5c61de0308e566` |
| License | MIT | MIT |
| Published ML-DSA-44 execution gas | 465,544 direct / 475,850 proxy; 805,695 standalone. These are upstream's Osaka benchmarks, not our QMS measurements. | 1,226,311 in upstream's recommended build. |
| Public key | Current stateless verifier accepts a 21,216-byte expanded key in calldata. A separate wire frontend rebuilds it. A legacy SSTORE2 implementation is also present. | Reads an immutable 20,545-byte data contract, including its STOP prefix. No public-key calldata during verification. |
| Standard | The SHAKE-based ML-DSA implementation targets FIPS 204. The separate Keccak-based ETHDILITHIUM variant is not interchangeable with Noble ML-DSA. | Final FIPS 204 ML-DSA-44, pure signing, empty context. |
| QuantumSafe integration evidence | Public-key preparation code was reused with its MIT license. The latest optimized verifier was not independently ported or benchmarked here. | Real Noble signatures pass the vendored verifier and complete v3 UserOps in the Shanghai local EVM. |

**Chosen: Fireblocks.** Its stored-key interface directly fits this account model and meets the requested verification budgets without introducing the larger ZKNox verifier/kernel deployment graph. This is an integration choice, not a claim that Fireblocks is the fastest or audited verifier.

Sources: [ZKNox repository and benchmarks](https://github.com/ZKNoxHQ/ETHDILITHIUM), [Fireblocks repository](https://github.com/fireblocks-labs/evm-ml-dsa-verifier), [Noble](https://github.com/paulmillr/noble-post-quantum), [FIPS 204 final](https://csrc.nist.gov/pubs/fips/204/final).

The vendored Solidity retains its MIT license and copyright notices. The three `MCOPY` operations were replaced with byte-exact memory-copy loops for Shanghai. No verification, decoding, NTT, lattice, or SHAKE algorithm was rewritten. The raw Keccak-f helper is unchanged and its code hash is checked by the upstream verifier.

## Compilation and compatibility

- Existing account, factory, ECDSA, HashBased, Hybrid, and paymaster contracts retain **Solidity 0.8.24, Shanghai, via-IR, 200 runs**.
- Only the new Fireblocks verifier is compiled with **Solidity 0.8.30, Shanghai, via-IR, 10,000 runs**. Foundry compilation restrictions isolate these settings.
- Creation-bytecode hashes for `QuantumSafeAccount`, `QuantumSafeAccountFactory`, `ECDSAValidator`, `HashBasedValidator`, and `HybridValidator` were compared with the pre-change artifacts and are **identical**. Existing CREATE2 predictions are preserved.
- Verifier runtime is **24,131 bytes**, leaving **445 bytes** below EIP-170. Helper runtime is **21,622 bytes**. Keep the pinned compiler/settings when producing deployment artifacts.
- Factory and account have no validator allowlist. They already accept deployed module code. No existing account/factory source or validator source needed modification. Paymaster sponsorship eligibility and cost controls remain in place.

## Keys, signatures, and recovery

Noble `@noble/post-quantum` **0.8.2**, `ml_dsa44`, generates the standard **1,312-byte public key** and signs in the browser. The secret key is encrypted using the existing vault's PBKDF2-SHA-256/AES-256-GCM functions. It is never included in a transaction, API request, public fixture, or log. Temporary secret byte arrays used by the integration are cleared after encryption/signing.

Unmodified, MIT-licensed ZKNox JavaScript expands the public key. QuantumSafe only serializes its public outputs into the Fireblocks layout:

`tr (64 bytes) || t1hat (4,096 bytes) || Ahat (16,384 bytes)`

Each account stores that **20,544-byte expanded public key once** in immutable bytecode, with a STOP prefix. The module stores the pointer, expanded-key commitment, recovery owner, and key version. Each UserOp carries only the 2,420-byte signature, or 65-byte ECDSA plus 2,420-byte ML-DSA for hybrid.

The expanded key itself is the committed verification key. Registration does **not** prove on-chain that arbitrary supplied expanded fields came from a particular standard 1,312-byte encoding. The supported browser path derives them from Noble's public key using pinned preparation code. Unlock, restore, and signing derive the public key from the decrypted secret and check its expanded commitment. Custom integrators must use the same trusted preparation path; accepting an untrusted service's pre-expanded blob is unsupported.

The existing account applies `QUANTUMSAFE_USEROP_V3` and `QUANTUMSAFE_MESSAGE_V3`, including chain, account, and EntryPoint, before calling the validator. Both new validators support EIP-1271. Hybrid checks both signatures against that same account-domain digest, with the owner's existing raw/EIP-191 verification convention.

Rotation paths:

1. `rotateKey(expandedKey)` must be called **by the active account**, through its current authenticated protection. Hybrid therefore requires both current factors. Installation clears a pending owner rotation.
2. With owner recovery enabled, the registered wallet owner may call `proposeKeyRotation(account,keyHash)`, wait **24 hours**, then call `executeKeyRotation(account,expandedKey)`. Execution checks the exact commitment and active module. Either the owner or the authenticated account can cancel. Re-proposing restarts the full delay.

Owner recovery defaults to ON, including for pure ML-DSA. A compromised owner is therefore a recovery risk after the delay while this option is enabled. Each account can call `setOwnerRecoveryEnabled(bool)` through its current primary signature to disable or re-enable it. Hybrid requires both current factors. Disabling clears any pending rotation and makes both owner proposal and execution revert with `OwnerRecoveryDisabled`. Both states emit `OwnerRecoveryUpdated`; clearing emits `KeyRotationCancelled`. The inverse storage flag preserves the ON default without changing initialization data, and key installation or reinitialization never resets an opt-out. The preference is scoped to the account in each validator module. When OFF, loss of the ML-DSA key and its backup removes this owner recovery path. The current-key rotation button is in Security; the advanced delayed recovery functions are available in the contract ABI. Existing validator switches in either direction retain the account's unchanged 24-hour timelock. Existing scoped session keys are a separate account-level authorization path and are not checked by primary validators. Switching protection does not automatically revoke them. The switch proposal and final activation reviews now list active or scheduled spending keys, with a one-tap Revoke action that uses current protection. The review discovers remotely created keys from account events, then reads current key state. Incomplete capability/history/key reads block proceeding and offer retry. Three keys per page keep the review compact. Disabling owner recovery does not revoke these separate delegations. Review/revoke existing classical delegations before relying exclusively on the new primary protection.

Backups include encrypted ML-DSA records alongside existing W-OTS+ batches. Older keys remain available locally across rotation. Backup generation uses the final smart-account identity, not temporary preparation aliases. Fresh-browser restore authenticates the encrypted secret against its public key and commitment before writing. Passphrase changes re-encrypt both key types. Discovery uses the existing factory history and encoded recovery owner, so it does not require a local key to find the account.

## Measured gas

Local Foundry Shanghai EVM, final pinned settings, real Noble fixtures:

| Operation | Measured execution gas |
|---|---:|
| Direct optimized verifier | **1,230,702** |
| Verifier including public-key pointer lookup/call overhead | **1,235,459** |
| Full self-funded ML-DSA `EntryPoint.handleOps` call | **1,439,800** |
| Full self-funded Hybrid ML-DSA `EntryPoint.handleOps` call | **1,445,187** |

The full-call figures are measured local execution, not a mined QMS receipt. They exclude the outer transaction's intrinsic/calldata charge. The fixture uses 100,000 execution gas, 100,000 pre-verification gas, one no-value account execution, and the actual 1,500,000 / 1,600,000 verification limits. Different signatures, call data, account warmth, and execution change gas. Public-key installation is separate: bytecode deposit alone costs **4,109,000 gas**, plus constructor, account, and transaction overhead.

Frontend minimum `verificationGasLimit` is **1,500,000** for ML-DSA and **1,600,000** for hybrid. The public key is not re-sent on ordinary operations. Large key-install/switch execution is estimated independently; it is not forced into the old 400,000 switch limit. Rotation allows a larger call budget only for a single call to the active ML-DSA module's `rotateKey` selector. Pre-verification gas accounts for the actual signature and large installation calldata.

Read-only QMS checks on 2027-01-01, sampled block **277183**:

- Chain ID: **19480**; block gas limit: **36,000,000**.
- Sample `eth_gasPrice`: **106,062,282 wei**. This is a snapshot, not a fee promise.
- Deployed paymaster: max sponsored gas **10,000,000**; max operation cost **0.001 QMS**; per-account cost **0.002 QMS**; per-account operations **10**.
- Paymaster accounting includes `callGasLimit + 3 * verificationGasLimit + preVerificationGas`. The test fixtures reserve **4.7M / 5.0M gas**, approximately **0.0004985 / 0.0005303 QMS** at that sampled gas price, within the observed caps.
- Large key installation/rotation, especially a switch authorized by existing W-OTS+, may exceed sponsorship caps. Use self-funded gas or an explicitly approved paymaster policy adjustment. The app must not silently raise sponsorship or monetary caps.

## Validation

- `forge test`: **112 tests passed**, including valid/tampered/wrong-key signatures, both hybrid-factor failures, both domain-replay directions, EIP-1271 for both modes, nonce replay rejection, authenticated current-key rotation, delayed owner rotation, default-on recovery, account-only recovery toggles/events, blocked owner proposal and execution while off, pending rotation clearing, opt-out persistence, a real Noble-signed recovery-disable UserOp, factory creation with either module, switches both ways, existing account/session/paymaster regression tests, and 256-run signature/caller fuzz tests.
- `npm test`: **853 tests passed** across 52 suites.
- `npm run build`: **passed**. Existing bundle-size warnings are non-fatal.
- Browser QA: creation and ML-DSA protection-details dialogs, plus the recovery confirmation and paginated spending-key switch review, at **1440 x 900** and **390 x 844**, light and dark. No internal scrolling in the checked dialogs. The original dashboard structure was preserved. These checks use an empty browser profile, public mock account data, and a disabled submission action.
- Fixtures in `contracts/v3/test/fixtures/mldsa/noble.json` contain only public keys, expanded public keys, hashes, call data, and real Noble signatures. They are interoperability known-answer fixtures, not a claim of NIST certification. The offline generator never writes secret keys or seeds.

Run from the repository root:

```powershell
$env:QS_SKIP_DOTENV='1'
npm run test:v3-solidity
npm test
npm run build
```

`test:v3-solidity` invokes `forge test -vv` in `contracts/v3`. The installed Foundry predates `--no-env`; the wrapper exclusively creates an empty temporary dotenv guard to prevent parent-directory loading and removes it afterward. It refuses to open an existing v3 dotenv file. No private deployment configuration is needed.

## Deploy order, only after Samir authorizes

1. Re-run the checks and build the pinned verifier artifact. Confirm the target RPC reports chain 19480 and inspect the deployment plan and gas estimates.
2. Deploy the **unmodified raw helper runtime** from `src/vendor/fireblocks/f1600_170.hex`. Verify its on-chain code hash is `0x4afb4435879cdf8e50474c7aab2bc3a679caed432550ad6dba64f509309a817b`.
3. Deploy `MLDSA44Verifier(helperAddress)` from its isolated 0.8.30/10,000-run artifact. Check deployed runtime and EIP-170 size against the build artifact.
4. Deploy `MLDSAValidator(verifierAddress)` and `HybridMLDSAValidator(verifierAddress)` using the v3 0.8.24 settings. No EntryPoint, account, factory, or existing validator redeployment is required.
5. Verify constructor bindings and source/license publication. Add the two confirmed addresses to the QMS `mlDsaValidator` and `hybridMlDsaValidator` fields in `src/contracts/addresses.js`. This enables the gated UI choices. Build/review the frontend before publishing it.
6. Review live paymaster fee/gas/deposit policy. Any funding, configuration change, account creation, or smoke-test UserOp is a separate authorized on-chain action. Do not raise caps automatically.
7. After authorization, create isolated test accounts for both options, verify backup/restore and discovery from a fresh browser, exercise an EIP-1271 message and UserOp, and compare mined gas with the local figures before wider testnet use.

## Files changed

- Contracts: `contracts/v3/src/validators/MLDSAValidator.sol`, `HybridMLDSAValidator.sol`; `contracts/v3/src/vendor/fireblocks/` with six upstream Solidity files, MIT license, provenance, and helper runtime; isolated compiler settings in `contracts/v3/foundry.toml`.
- Solidity tests: `contracts/v3/test/MLDSA.t.sol`, `MLDSAVerifier.t.sol`, public `fixtures/mldsa/noble.json`.
- Crypto/vault: `src/crypto/mlDsa.js`, `mlDsaVault.js`, `mlDsa.test.js`, pinned `vendor/zknox/` preparation code/license; extended `seedStore.js`, `seedVault.js`, `seedSession.js`.
- Integration: `src/contracts/mlDsaAbi.js`, `accountService.js`, `addresses.js`; `src/context/WalletContext.jsx`; generic vault copy in `src/components/SeedVaultDialog.jsx`.
- UI/protocol: `src/utils/v3Protocol.js`, `hybridValidator.js`, `v2Account.js`, `securityUi.js`, `walletGates.js`; `src/wallet-entry.jsx`, `wallet-controller.js`, `wallet-flow-ui.js`, and narrowly scoped creation-choice rules in `wallet-flow.css`.
- Tests/harnesses: `src/context/WalletProvider.test.js`, `src/utils/newAccountEscape.test.js`, `premiumWalletUi.test.js`, `securityUi.test.js`, `v3Protocol.test.js`; Noble fixture generator and isolated Foundry test wrapper in `scripts/`; dependency pins and test commands in `package.json` / `package-lock.json`.
- Recovery follow-up: added ABI/service/context/bridge support for signed recovery updates, the Security toggle and warning, scoped on-chain spending-key discovery in `src/utils/spendingKeyReminder.js` with tests, and expanded UI and Foundry coverage. Public Noble fixtures were regenerated with an authenticated recovery-disable call.
- This report. Pre-existing prototype backups/design/QA files and the pre-existing `scripts/build-wallet-html.mjs` worktree state were left alone.

## Known limits

**Unaudited verifier and integration. QMS Testnet only.** These tests demonstrate functional interoperability, not a security audit or certification. No mainnet deployment is proposed. The large verifier has only 445 bytes of EIP-170 headroom, so compiler changes require size and gas revalidation. Expanded-key preparation is a trusted client-side registration step, as described above. JavaScript does not guarantee that garbage-collected internal copies of secret material can be physically erased. Passphrase-backed signing is supported for ML-DSA; the existing W-OTS+ passkey wrapper is not extended to ML-DSA-only vaults in this change. Browser QA covers the changed dialogs at the stated viewports, not every possible viewport, accessibility zoom level, or unmodified application screen. The switch reminder requires an RPC that can return complete account-event history; a bounded adaptive scan fails closed if it cannot. The live evidence below covers fresh burner accounts and an isolated EIP-1193 test wallet, not compatibility with every browser extension or production wallet.

## Live deployment

Completed on 2027-01-02 (Asia/Calcutta). Deployment started on 2027-01-01. Samir authorized QMS Testnet deployment, fresh-burner test transactions and the final branch-only commit/push. The deployer was `0xc3cF7A6fbbf39cb04353fb4ba2F13A76854e1bdf`. Its key was loaded only inside the deploy/funding processes from the existing gitignored v3 setup and held as `QMS_DEPLOYER_PRIVATE_KEY`. No secret value or dotenv contents were emitted or added to source.

### Infrastructure

| Contract | Address | Deployment transaction | Mined gas | Source verification |
|---|---|---|---:|---|
| FireblocksHelper | `0x9d6660799088CBED59C9980598a0Be55176341Af` | [`0x4b0ba99dd8307ad2d075be5cadb6caa8dc5f2546294de417c67ab7fb485aec72`](https://testnet.qmsscan.io/tx/0x4b0ba99dd8307ad2d075be5cadb6caa8dc5f2546294de417c67ab7fb485aec72) | 4716360 | Raw runtime only, no Solidity source |
| MLDSA44Verifier | `0x63C3020B06D5E237E82E3aC13104ee3221f51A41` | [`0x43670eec6cfc342e949f8ea12c59d4a10740bc400b88928f56d405eef2f69994`](https://testnet.qmsscan.io/tx/0x43670eec6cfc342e949f8ea12c59d4a10740bc400b88928f56d405eef2f69994) | 5196454 | [Verified MIT source](https://testnet.qmsscan.io/address/0x63C3020B06D5E237E82E3aC13104ee3221f51A41?tab=contract) |
| MLDSAValidator | `0x576c1cfE3a05BDD6c8b4e788fB3Ed22d19c3B2d7` | [`0x6e19fca8bb65a1cf1dd26fa5c4ac997a283754e7ab5c6acd7b14721056a16303`](https://testnet.qmsscan.io/tx/0x6e19fca8bb65a1cf1dd26fa5c4ac997a283754e7ab5c6acd7b14721056a16303) | 801706 | [Verified MIT source](https://testnet.qmsscan.io/address/0x576c1cfE3a05BDD6c8b4e788fB3Ed22d19c3B2d7?tab=contract) |
| HybridMLDSAValidator | `0x6214ae9781b769f908162B5Bcc014d57EE6Dea01` | [`0xbf836f23dc96f136bc2b4a9000ef7c4438d47f406bfb4bf42f23cc2dca3b98f8`](https://testnet.qmsscan.io/tx/0xbf836f23dc96f136bc2b4a9000ef7c4438d47f406bfb4bf42f23cc2dca3b98f8) | 907841 | [Verified MIT source](https://testnet.qmsscan.io/address/0x6214ae9781b769f908162B5Bcc014d57EE6Dea01?tab=contract) |

All four runtimes matched the exact pinned artifact after patching constructor immutables. Helper runtime: **21,622 bytes**, code hash `0x4afb4435879cdf8e50474c7aab2bc3a679caed432550ad6dba64f509309a817b`. Verifier runtime: **24,131 bytes**, 445 bytes below EIP-170. Validator runtimes: **3,437 / 3,928 bytes**. Compiler profiles are unchanged: verifier 0.8.30, via-IR, Shanghai, 10,000 runs; modules 0.8.24, via-IR, Shanghai, 200 runs.

The helper is a raw tool-generated runtime rather than a Solidity compilation artifact. It was not represented as source-verified on QMSScan. Its byte-for-byte runtime and mandated hash were checked on-chain. [Helper bytecode](https://testnet.qmsscan.io/address/0x9d6660799088CBED59C9980598a0Be55176341Af?tab=contract).

The sender-specific plan was printed before broadcast. At nonce 54, deployer balance was **0.640483597243960648 QMS**. The buffered deployment fee limit was **0.003231728126643636 QMS**. Only the two QMS validator fields were populated in the frontend; no existing address or paymaster setting was changed.

### Burners and funding

| Role | Fresh owner | Smart account | Deployer funding | Funding transaction |
|---|---|---|---:|---|
| ML-DSA | `0x462a8cC49a74858250e457DD53b6F38D11e6579C` | `0xf581aa9A544Fc5Fd8D3FfBfEfae2D30AB826F849` | 0.1 QMS | [`0x3d34492d835bdabb03046bbf7f28d49ddcc94c0798343440b3ddf67048b093e2`](https://testnet.qmsscan.io/tx/0x3d34492d835bdabb03046bbf7f28d49ddcc94c0798343440b3ddf67048b093e2) |
| Hybrid ML-DSA | `0x56DA38561306221defd6d8B7d429Afc98Ec3a774` | `0x2afc0173b2aD55f631056A9A7BD1936128F07244` | 0.1 QMS | [`0x89b4859e427ee0a2b99f48fbb33bebc0dc75845d7f17062ac881e71c0f323307`](https://testnet.qmsscan.io/tx/0x89b4859e427ee0a2b99f48fbb33bebc0dc75845d7f17062ac881e71c0f323307) |

Total deployer-to-burner funding: **0.2 QMS**, below the authorized 0.5 QMS maximum. Each burner owner deposited **0.02 QMS** into its own smart account. No listed Samir account was used. Test owner keys/passphrases and encrypted backups remain in gitignored local scratch files/browser profiles. They are not in this report, manifest, screenshots or commit.

### Live UI transaction receipts

Every transaction below has a successful mined receipt. Every UserOp also has a successful inner `UserOperationEvent`. Each transfer sent **0.0001 QMS** to the other fresh burner owner. All operations used `paymasterAndData = 0x`: no paymaster sponsorship, funding or setting change. Large installation and rotation costs were paid by the test owners/accounts.

| Action | Transaction hash | Receipt gas | Event actualUserOpGasUsed |
|---|---|---:|---:|
| Create ML-DSA account | [`0x02f2f4c80582c7bf0078a6271b453b077f99d8e05267f2205f88bd2b4d1a69a7`](https://testnet.qmsscan.io/tx/0x02f2f4c80582c7bf0078a6271b453b077f99d8e05267f2205f88bd2b4d1a69a7) | 7126404 | n/a |
| Deposit QMS | [`0xecb9a9818b05c48c0fe46aba1229e250c32e64a43f1b05c4384b2ba5eccad907`](https://testnet.qmsscan.io/tx/0xecb9a9818b05c48c0fe46aba1229e250c32e64a43f1b05c4384b2ba5eccad907) | 21062 | n/a |
| ML-DSA transfer | [`0x5091db15bf7f4e090df9e9400dbeb5ef8b245296822324ae7eadcb1618a9966e`](https://testnet.qmsscan.io/tx/0x5091db15bf7f4e090df9e9400dbeb5ef8b245296822324ae7eadcb1618a9966e) | 1412165 | 1420523 |
| Disable owner recovery | [`0xeaefef00fb4cfca688856e72f2bcacad2cedd85900bd30484bf9e862c26a608c`](https://testnet.qmsscan.io/tx/0xeaefef00fb4cfca688856e72f2bcacad2cedd85900bd30484bf9e862c26a608c) | 1373954 | 1400216 |
| Enable owner recovery | [`0xc4ef404cb262c953bba0b2c3f46d89290731d87c97f79f7606c36f39194df376`](https://testnet.qmsscan.io/tx/0xc4ef404cb262c953bba0b2c3f46d89290731d87c97f79f7606c36f39194df376) | 1346024 | 1377122 |
| Rotate ML-DSA key | [`0xca410748dd76637f22b0007bd14f46733bd37ae8dc27c5d855b48d3929deb49d`](https://testnet.qmsscan.io/tx/0xca410748dd76637f22b0007bd14f46733bd37ae8dc27c5d855b48d3929deb49d) | 6134335 | 6223465 |
| ML-DSA transfer after rotation | [`0xcd5e6f8492d13612a8d6733aa6ab0bc004a52ebcbf89dd9b8518ebbfc62f6fe6`](https://testnet.qmsscan.io/tx/0xcd5e6f8492d13612a8d6733aa6ab0bc004a52ebcbf89dd9b8518ebbfc62f6fe6) | 1352722 | 1378060 |
| Create Hybrid ML-DSA account | [`0x62ee707c77b8d35bd3337998f3a0a2f9e5ec1f380042efa5f9eb5c5aa7896795`](https://testnet.qmsscan.io/tx/0x62ee707c77b8d35bd3337998f3a0a2f9e5ec1f380042efa5f9eb5c5aa7896795) | 7126344 | n/a |
| Deposit QMS | [`0x28d08388224960872547d5a38cda8271b1ea7cfb92fe8b7ae597d2ddb43a6b38`](https://testnet.qmsscan.io/tx/0x28d08388224960872547d5a38cda8271b1ea7cfb92fe8b7ae597d2ddb43a6b38) | 21062 | n/a |
| Hybrid ML-DSA transfer | [`0x11b6756714ae011a5b3ec821d6615ce4fbcb4d0b7f5f3624719c09568ddc00a2`](https://testnet.qmsscan.io/tx/0x11b6756714ae011a5b3ec821d6615ce4fbcb4d0b7f5f3624719c09568ddc00a2) | 1423055 | 1430317 |
| ML-DSA transfer after fresh-browser restore | [`0x9178bcebe2a4c76ebb30a0289627ffe59e151c6394cc541c44e4149612b377ba`](https://testnet.qmsscan.io/tx/0x9178bcebe2a4c76ebb30a0289627ffe59e151c6394cc541c44e4149612b377ba) | 1352717 | 1378067 |

### Mined gas versus local execution

| Flow | Local handleOps instrumentation | Mined outer transaction | UserOp event gas |
|---|---:|---:|---:|
| ML-DSA transfer | 1,439,800 | 1412165 | 1420523 |
| Hybrid ML-DSA transfer | 1,445,187 | 1423055 | 1430317 |

The local figure excludes outer intrinsic/calldata gas and uses a different fixture, transfer value, account warmth and fee setup. A mined receipt includes intrinsic gas; the event uses EntryPoint's accounting including pre-verification gas. These are distinct measurements, not a claim of exact equality. Actual verification limits were **1,500,000 / 1,600,000**. No paymaster caps were increased to accommodate them. The public manifest includes call/pre-verification limits, effective gas prices, per-UserOp gas costs, block numbers and nonces.

### Functional evidence

- Pure ML-DSA: real UI creation, encrypted backup, transfer, OFF/ON recovery, key rotation and another transfer all succeeded. Key version is now **2**, and recovery is **ON**.
- OFF emitted `OwnerRecoveryUpdated(account,false)` in [`0xeaefef00fb4cfca688856e72f2bcacad2cedd85900bd30484bf9e862c26a608c`](https://testnet.qmsscan.io/tx/0xeaefef00fb4cfca688856e72f2bcacad2cedd85900bd30484bf9e862c26a608c). A read-only QMS call from its actual burner owner to `proposeKeyRotation` reverted with selector `0xbd84c57a` for `OwnerRecoveryDisabled()`. No failing transaction was broadcast merely to test the rejection.
- Message signing through the UI and a QMS `eth_call` to EIP-1271 returned `0x1626ba7e` for hash `0x687d76f0720b32131327e67341dbfce1723928644aa9d19531a6edfc837f8840`. This is a gas-free verification call, so it has no transaction hash.
- A third empty browser profile discovered `0xf581aa9A544Fc5Fd8D3FfBfEfae2D30AB826F849` while `hasLocalEncryptedKeys = false`. It restored the downloaded post-rotation encrypted JSON through the actual file-picker/passphrase dialogs, then sent the confirmed restore transfer above. No account state or action bridge was mocked.
- Hybrid creation and a real transfer succeeded. Read-only calls to the deployed hybrid validator using that transfer's public digest/signature returned **0** for both factors and **1** for ML-DSA only, ECDSA only, a zero-padded missing owner signature and a padded missing ML-DSA signature.
- Existing v3 ECDSA burner `0xc617f1d0354320ef02db4a6d64dd142bfc07e914` was **skipped**. The earlier v3 smoke script generated its owner key in process memory without persisting it; no usable local signing material was established for this task. It was not switched, funded or otherwise used.

### UI evidence and issues

Real localhost UI tests used headless Edge profiles and a separate localhost EIP-1193 signer restricted to the two generated burners and chain 19480. This exercises the actual UI, encrypted vault, factory and EntryPoint paths, but is not a claim of MetaMask/Rabby extension coverage. Screenshots cover creation choices, Security/recovery and confirmed transactions in dark/light at **1440 x 900** and **390 x 844**, under `artifacts/qa/mldsa-live/`. No plaintext key, seed or passphrase is visible.

Issues found and fixed during live testing:

1. ML-DSA gas-floor logic had been placed in the EntryPoint availability check and referenced undefined signing variables. Moved it into full UserOp preparation; the first failed send stopped before broadcast. Added full-preparation and EntryPoint-check regression coverage.
2. Downloading a locked vault backup attempted to seal wallet extras without unlocking. Added the passphrase-unlock step before export, with a regression test. The real locked-vault export, fresh-profile restore and transfer now pass.
3. The dashboard's reusable-key card fell through to ECDSA text. It now identifies ML-DSA or Hybrid ML-DSA without changing the dashboard layout.

Fresh-owner discovery can take time before the key-setup dialog appears; no fake completion/progress result was introduced. Some shared restore copy still refers to one-time-key records because the backup format also supports W-OTS+. It does not consume an ML-DSA key.

### Final validation and delivery

- `forge test` via isolated wrapper: **112 passed**, 0 failures.
- `npm test`: **853 passed** across 52 suites, 0 failures.
- `npm run build`: **passed**, existing non-fatal bundle-size warnings.
- Public detailed evidence: `deployments/qms-testnet-mldsa.json`.
- Commit and push target: `ui-redesign-taiko` only. The final delivery message supplies the resulting commit hash. Master is not merged or modified.

This remains **unaudited, QMS Testnet only**. No mainnet deployment or production-security claim is made.
