# QuantumSafe v2 contracts

The live suite targets **QMS Testnet (19480)**. Base Sepolia and Arbitrum Sepolia remain configured as coming soon and are disabled in the frontend. See the [root README](../README.md) for wallet UI and vault features.

## Live QMS v2 addresses

Cross-checked against [addresses.js](../src/contracts/addresses.js) and [deployed_addresses.json](deployed_addresses.json). Deployment block: **182588**. RPC: `https://rpc.testnet.qms.finance`.

| Contract | Address | Explorer |
| :--- | :--- | :--- |
| EntryPoint | `0x03afbAee23525d3eC11790912ef3C05f41DB7fae` | [QMSScan](https://testnet.qmsscan.io/address/0x03afbAee23525d3eC11790912ef3C05f41DB7fae) |
| SenderCreator | `0xA41aBE550085d5fA6FC45786F5151B4733bD6e27` | [QMSScan](https://testnet.qmsscan.io/address/0xA41aBE550085d5fA6FC45786F5151B4733bD6e27) |
| ECDSAValidator | `0xF8A81767e52DFdBfA96F2e89628b6068a7996567` | [QMSScan](https://testnet.qmsscan.io/address/0xF8A81767e52DFdBfA96F2e89628b6068a7996567) |
| HashBasedValidator | `0x4540148D88a1D7dB5811824b05d4d10132bf406D` | [QMSScan](https://testnet.qmsscan.io/address/0x4540148D88a1D7dB5811824b05d4d10132bf406D) |
| HybridValidator | `0xB24f55907aa5A43e772B1Ea0d3955c802767adE5` | [QMSScan](https://testnet.qmsscan.io/address/0xB24f55907aa5A43e772B1Ea0d3955c802767adE5) |
| AccountFactory | `0x251E9521bE6B4A42A8F424a0778e13f85FE9FB1E` | [QMSScan](https://testnet.qmsscan.io/address/0x251E9521bE6B4A42A8F424a0778e13f85FE9FB1E) |
| BasicPaymaster | `0x027985143467e4B5b9A5F808E98Dea80c14eA5d0` | [QMSScan](https://testnet.qmsscan.io/address/0x027985143467e4B5b9A5F808E98Dea80c14eA5d0) |
| SampleAccount | `0xDffd04eD14cB4BAa7AF653a7dCED05615cE03af3` | [QMSScan](https://testnet.qmsscan.io/address/0xDffd04eD14cB4BAa7AF653a7dCED05615cE03af3) |

Retired v1 QMS suites remain in the frontend's previous-generation catalog only for **Move all funds**. Every old account must validate through its original EntryPoint. Do not replace retired catalog entries or submit those accounts through the current EntryPoint. Historical L2 manifests are not the active QMS v2 deployment.

## Contracts and authorization

| Contract | Role |
| :--- | :--- |
| `QuantumSafeAccount` | `VERSION = 2.0.0-quantum-safe`, `SESSION_KEYS_VERSION = 1`. Immutable EntryPoint; atomic factory initialization; primary validation, scoped session keys, single/batch execution, timelocked validator management, and read-only EIP-1271 verification. |
| `QuantumSafeAccountFactory` | CREATE2 address prediction and atomic deployment/initialization. The frontend starts with ECDSA owner init data; later validator changes preserve that account address. |
| `EntryPoint` | Custom lightweight ERC-4337 coordinator, nonce/prefund accounting, optional paymaster validation, and execution. `handleOps` and `withdrawTo` reject reentrancy. This is not the canonical v0.6/v0.7 EntryPoint. |
| `SenderCreator` | EntryPoint-only initCode helper; factory calls do not inherit the EntryPoint's caller privileges. |
| `ECDSAValidator` | Registered secp256k1 owner, 65-byte signatures, raw digest and EIP-191 support. |
| `HashBasedValidator` | Winternitz OTS, 16 Merkle leaves per batch, `usedLeaves[account][epoch][index]`, `usedRoots`, atomic next-root rotation, and offline PQ recovery roots/leaves. |
| `HybridValidator` | Inherits WOTS/recovery behavior and requires a registered ECDSA owner **and** valid unused WOTS leaf. ECDSA verifies first, before leaf consumption. WOTS state is independent from the PQ-only module. |
| `BasicPaymaster` | Allowlist-only inner UserOp gas sponsorship with per-op, gas, and per-account caps. Outer transaction fees remain the connected wallet's responsibility. |

## v2 security flows

### Timelocked engine switching

1. Submit a primary-authorized `proposeValidatorSwitch(newValidator, initData)` UserOperation. The account stores the target, init-data hash, and execution time.
2. Wait **24 hours**. `executeValidatorSwitch(newValidator, initData)` must match the stored proposal.
3. `cancelValidatorSwitch()` can cancel it; another proposal replaces it and restarts the delay.

Legacy `setValidator` reverts on v2. The frontend retains instant-switch compatibility for v1 accounts where applicable, while retired-account rescue remains routed to the original suite.

### WOTS and Hybrid

A normal PQ/Hybrid UserOp consumes one leaf. The final unused daily leaf is reserved for rotation and a fresh root cannot reuse an installed `usedRoots` entry. `rotateKey` and its next-root commitment follow the existing atomic rotation flow. Validator `validateSignature` accepts calls from the account only. Installing another WOTS engine requires a fresh tree; do not share exposed secrets across independent validator state.

Hybrid init data is `abi.encode(address owner, bytes32 merkleRoot)` (64 bytes). Its signature is the **65-byte ECDSA prefix plus 2304-byte Merkle WOTS payload**, optionally followed by the 32-byte next-root commitment: exactly **2369 or 2401 bytes**. Both factors authorize the operation; invalid ECDSA cannot burn the PQ leaf.

### Spending/session keys

The primary validator authorizes `addSessionKey` and `revokeSessionKey`. Keys have a time window up to **30 days**, per-transfer and total limits, and an optional recipient lock. Session signatures authorize only the canonical 132-byte native `execute` call. Tokens, batches, self-calls, and management calls are excluded. Self-funded gas is reserved against the total cap. A failed execution can conservatively retain its session spend/gas reservation.

### Atomic batch sends and ERC-20

The ABI is `executeBatch(address[] dest, uint256[] value, bytes[] func)`: matching non-empty arrays and at most **20 calls**, callable by EntryPoint/self. Revert reasons bubble and all sub-call effects roll back on failure. ERC-20 `transfer` calls reject false/malformed returns while accepting no-return tokens. The frontend supports 2-10 recipient rows and preflights balances, transfers, and gas. One PQ/Hybrid batch UserOperation consumes one WOTS leaf across all recipients. A validation-time leaf remains spent if only inner execution fails.

### Offline PQ recovery and EIP-1271

`setRecoveryRoot` installs a separate recovery Merkle tree through the account. `recoverMerkleRoot(account, newRoot, recoverySignature)` uses an unused, domain-bound offline recovery leaf to replace the daily root. The UI exports a distinct encrypted offline recovery backup; ordinary daily-key backups serve a different purpose.

`isValidSignature` staticcalls `checkSignature` and returns `0x1626ba7e` for a valid signature or `0xffffffff` otherwise. View verification does not consume on-chain leaves. The UI marks a PQ/Hybrid leaf locally spent when signing a message, preventing later reuse for a UserOp. Session keys are rejected for EIP-1271 signing.

### Paymaster defaults

- `sponsorAll = false`; `sponsorFactoryAccounts = false`.
- `maxOpCost = 0.001` QMS; `maxSponsoredGas = 1,200,000`.
- `maxCostPerAccount = 0.002` QMS; `maxOpsPerAccount = 10`.

These defaults are owner-configurable. Depositing funds does not make an account eligible. There is no claim of free outer transactions or universal sponsorship.

## Build and tests

From `contracts/`:

```sh
forge build
forge test
```

**75 Foundry tests pass:** `QuantumSafeTest` has 60 and `SessionKeysTest` has 15. They cover creation, ECDSA/PQ/Hybrid UserOps, malformed and replayed signatures, griefing protection, root rotation/reuse, timelock/cancel flows, recovery leaves, EIP-1271 view behavior, mixed atomic batches and rollback, restricted session policies, sponsorship caps, and EntryPoint/SenderCreator guards.

Compiler settings in `foundry.toml`: Solidity **0.8.24**, **Shanghai**, optimizer **200 runs**, and **via IR**.

## Deployment operations

Follow the [v2 QMS redeploy checklist](../docs/redeploy-checklist.md). Run scripts from `contracts/` so Foundry loads the gitignored credentials. Never print, log, or commit private keys or environment-file contents. A simulation can overwrite the address JSON with unbroadcast addresses: back up and restore manifests after dry-runs.

`script/Deploy.s.sol:DeployQuantumSafe` deploys EntryPoint, its SenderCreator, all three validators, factory, BasicPaymaster, and a sample account. Paymaster funding is separate through `script/FundPaymaster.s.sol:FundPaymaster`. Leave retired deposits alone; the old withdrawal script is historical.
