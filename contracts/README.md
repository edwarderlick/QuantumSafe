# QuantumSafe contracts

The live suite is **v3** on **QMS Testnet (19480)**. v2 remains operational for existing accounts (Move to v3 in the wallet). Base Sepolia and Arbitrum Sepolia stay configured as coming soon and are disabled in the frontend.

See the [root README](../README.md) for the wallet UI, network details, and QWAP swap addresses.

## Live QMS v3 addresses

From [deployments/qms-testnet-v3.json](../deployments/qms-testnet-v3.json), matching [addresses.js](../src/contracts/addresses.js). Deployed around block **247152**. Source verified on QMSScan.

| Contract | Address | Explorer |
| :--- | :--- | :--- |
| EntryPoint | `0x80b02DfAd89fBF69B69C4FfCccF218a3aAAd7396` | [QMSScan](https://testnet.qmsscan.io/address/0x80b02DfAd89fBF69B69C4FfCccF218a3aAAd7396) |
| SenderCreator | `0x6947a23C13d6f0222dD5277c724cfBfedebc1b22` | [QMSScan](https://testnet.qmsscan.io/address/0x6947a23C13d6f0222dD5277c724cfBfedebc1b22) |
| ECDSAValidator | `0x69e001645d57Da9E8422c90AC2041bd70Cacce5A` | [QMSScan](https://testnet.qmsscan.io/address/0x69e001645d57Da9E8422c90AC2041bd70Cacce5A) |
| HashBasedValidator | `0xE9fc870D131421e9F32d3cb48BbC397B73F07c65` | [QMSScan](https://testnet.qmsscan.io/address/0xE9fc870D131421e9F32d3cb48BbC397B73F07c65) |
| HybridValidator | `0x35B2Ff179177934c2734b5e2F42F0238d0260044` | [QMSScan](https://testnet.qmsscan.io/address/0x35B2Ff179177934c2734b5e2F42F0238d0260044) |
| AccountFactory | `0x0f3DF29cAa2ceB10f3C5E078962339b0c053EC17` | [QMSScan](https://testnet.qmsscan.io/address/0x0f3DF29cAa2ceB10f3C5E078962339b0c053EC17) |
| BasicPaymaster | `0x4a24C2f1E1bda0F767898749747BDd0c82F15413` | [QMSScan](https://testnet.qmsscan.io/address/0x4a24C2f1E1bda0F767898749747BDd0c82F15413) |

v3 Solidity lives in [v3/](v3/). Do not mix v2 scripts or addresses with the v3 suite.

## v2 (legacy) QMS addresses

Cross-checked against [addresses.js](../src/contracts/addresses.js) and [deployed_addresses.json](deployed_addresses.json). Deployment block: **182588**.

| Contract | Address | Explorer |
| :--- | :--- | :--- |
| EntryPoint | `0x03afbAee23525d3eC11790912ef3C05f41DB7fae` | [QMSScan](https://testnet.qmsscan.io/address/0x03afbAee23525d3eC11790912ef3C05f41DB7fae) |
| SenderCreator | `0xA41aBE550085d5fA6FC45786F5151B4733bD6e27` | [QMSScan](https://testnet.qmsscan.io/address/0xA41aBE550085d5fA6FC45786F5151B4733bD6e27) |
| ECDSAValidator | `0xF8A81767e52DFdBfA96F2e89628b6068a7996567` | [QMSScan](https://testnet.qmsscan.io/address/0xF8A81767e52DFdBfA96F2e89628b6068a7996567) |
| HashBasedValidator | `0x4540148D88a1D7dB5811824b05d4d10132bf406D` | [QMSScan](https://testnet.qmsscan.io/address/0x4540148D88a1D7dB5811824b05d4d10132bf406D) |
| HybridValidator | `0xB24f55907aa5A43e772B1Ea0d3955c802767adE5` | [QMSScan](https://testnet.qmsscan.io/address/0xB24f55907aa5A43e772B1Ea0d3955c802767adE5) |
| AccountFactory | `0x251E9521bE6B4A42A8F424a0778e13f85FE9FB1E` | [QMSScan](https://testnet.qmsscan.io/address/0x251E9521bE6B4A42A8F424a0778e13f85FE9FB1E) |
| BasicPaymaster | `0x027985143467e4B5b9A5F808E98Dea80c14eA5d0` | [QMSScan](https://testnet.qmsscan.io/address/0x027985143467e4B5b9A5F808E98Dea80c14eA5d0) |

Retired v1 QMS suites remain in the frontend previous-generation catalog only for **Move all funds**. A retired account must use its original EntryPoint.

## Roles

| Contract | Role |
| :--- | :--- |
| `QuantumSafeAccount` | Immutable EntryPoint; atomic factory initialization; primary validation, scoped spending keys, single/batch execution, timelocked validator management, and read-only EIP-1271 verification. v3 `VERSION` is the live account; v2 accounts stay `2.0.0-quantum-safe`. |
| `QuantumSafeAccountFactory` | CREATE2 address prediction and atomic deployment. The frontend starts with ECDSA owner init data; later validator changes keep the same address. |
| `EntryPoint` | Custom lightweight ERC-4337 coordinator. This is not the canonical v0.6/v0.7 EntryPoint. |
| `SenderCreator` | EntryPoint-only initCode helper. |
| `ECDSAValidator` | secp256k1 owner signatures (raw digest and EIP-191). |
| `HashBasedValidator` | W-OTS+ Merkle one-time signatures. v3: 64 keys (depth 6). v2: 16 keys (depth 4). |
| `HybridValidator` | ECDSA **and** an unused W-OTS+ leaf. ECDSA is checked first so an invalid owner signature cannot burn a leaf. |
| `BasicPaymaster` | Allowlist-only inner UserOp gas sponsorship. Outer transaction fees stay with the connected wallet. |

## Paymaster defaults

- `sponsorAll = false`; `sponsorFactoryAccounts = false`
- `maxOpCost = 0.001` QMS; `maxSponsoredGas = 1,200,000`
- `maxCostPerAccount = 0.002` QMS; `maxOpsPerAccount = 10`

Depositing funds does not make an account eligible.

## Build and tests

v2 (this directory):

```sh
forge build
forge test
```

v3:

```sh
forge test --root v3
```

Last local run: **75** Foundry tests in this directory (`QuantumSafeTest` 60, `SessionKeysTest` 15) and **93** in `v3/` (`QuantumSafeTest` 60, `V3SecurityTest` 18, `SessionKeysTest` 15).

Compiler settings in `foundry.toml`: Solidity **0.8.24**, **Shanghai**, optimizer **200 runs**, **via IR**.

## Deployment operations

Follow the [QMS redeploy checklist](../docs/redeploy-checklist.md). Run scripts from `contracts/` so Foundry loads gitignored credentials. Never print, log, or commit private keys. A simulation can overwrite address JSON with unbroadcast addresses: back up and restore manifests after dry-runs.

v3 deploy tooling lives under `v3/script/`. Do not broadcast without explicit authorization.
